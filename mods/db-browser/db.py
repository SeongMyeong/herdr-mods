"""Database access for the Herdr DB Browser.

The view writes one request to a file and starts this helper with its path, so
passwords and long SQL never appear in a process list. SQLite is read with
Python's own module. MySQL/MariaDB, PostgreSQL and Oracle go through their
command-line clients (mysql, psql, sqlplus or sqlcl), which must be installed.
"""
import base64
import csv
import html
import io
import json
import os
from pathlib import Path
import re
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import uuid
import xml.etree.ElementTree as ElementTree

WINDOWS = os.name == 'nt'
QUIET = {'creationflags': 0x08000000} if WINDOWS else {}
ROW_LIMIT = 5000
SERVICE = 'herdr-database'
ENGINES = {'mysql': 'MySQL', 'postgres': 'PostgreSQL', 'oracle': 'Oracle', 'sqlite': 'SQLite'}
INSTALL = {
    'mysql': 'mysql 클라이언트가 필요합니다. macOS: brew install mysql-client · Windows: MySQL Shell/Server 설치',
    'psql': 'psql 클라이언트가 필요합니다. macOS: brew install libpq · Windows: PostgreSQL 설치 프로그램의 Command Line Tools',
    'sqlplus': 'sqlplus 또는 sqlcl이 필요합니다. Oracle Instant Client(SQL*Plus)나 SQLcl을 설치하세요.',
}


class DbError(Exception):
    pass


def compact(value):
    return json.dumps(value, ensure_ascii=False, separators=(',', ':'))


def text(value):
    return value.strip() if isinstance(value, str) else '' if value is None else str(value)


# ---- finding the command-line clients ----

def _extra_dirs():
    if WINDOWS:
        dirs = []
        for base in filter(None, {os.environ.get('ProgramFiles'), os.environ.get('ProgramW6432')}):
            for pattern in ('PostgreSQL/*/bin', 'MySQL/*/bin', 'MariaDB*/bin'):
                dirs.extend(sorted(Path(base).glob(pattern), reverse=True))
        return dirs
    # Homebrew keeps mysql-client and libpq out of PATH ("keg-only").
    names = ('mysql-client', 'libpq', 'mariadb', 'mysql', 'postgresql', 'sqlcl')
    dirs = [Path(prefix) / 'opt' / name / 'bin' for prefix in ('/opt/homebrew', '/usr/local') for name in names]
    dirs += [Path('/opt/homebrew/bin'), Path('/usr/local/bin'), Path('/usr/local/mysql/bin'),
             Path('/Applications/Postgres.app/Contents/Versions/latest/bin'), Path.home() / '.local/bin']
    return dirs


def find_client(*names):
    for name in names:
        found = shutil.which(name)
        if found:
            return found
    path = os.pathsep.join(str(d) for d in _extra_dirs())
    for name in names:
        found = shutil.which(name, path=path)
        if found:
            return found
    return None


def run_client(argv, env=None, stdin=None, timeout=110):
    try:
        # A client with nothing to read must see a closed input, or it could wait for a prompt forever.
        source = {'input': stdin} if stdin is not None else {'stdin': subprocess.DEVNULL}
        return subprocess.run(argv, capture_output=True, text=True, encoding='utf-8', errors='replace',
                              env={**os.environ, **(env or {})}, timeout=timeout, **source, **QUIET)
    except subprocess.TimeoutExpired as error:
        raise DbError(f'{timeout}초 안에 응답이 없어 중단했습니다.') from error
    except OSError as error:
        raise DbError(f'{argv[0]}을(를) 실행할 수 없습니다: {error}') from error


def failure(result, name):
    message = (result.stderr or result.stdout or '').strip()
    return message or f'{name}이(가) 코드 {result.returncode}(으)로 끝났습니다.'


def capped(columns, rows):
    truncated = len(rows) > ROW_LIMIT
    return {'columns': columns, 'rows': rows[:ROW_LIMIT], 'truncated': truncated, 'error': None}


# ---- SQLite ----

def sqlite_statements(sql):
    """Split a script into complete statements without a SQL parser."""
    statements, current = [], ''
    for part in re.split(r'(;)', sql):
        current += part
        if part == ';' and sqlite3.complete_statement(current):
            statements.append(current.strip())
            current = ''
    if current.strip():
        statements.append(current.strip())
    return [s for s in statements if s.strip(';').strip()]


def _cell(value):
    if value is None:
        return None
    if isinstance(value, bytes):
        shown = value[:32].hex()
        return f'0x{shown}{"…" if len(value) > 32 else ""}'
    return str(value)


def query_sqlite(conn, statements, transaction):
    file = os.path.expanduser(text(conn.get('file')))
    if not file or not os.path.isfile(file):
        raise DbError('SQLite 파일을 찾을 수 없습니다: ' + (file or '(비어 있음)'))
    try:
        db = sqlite3.connect(file, timeout=10, isolation_level=None)
    except sqlite3.Error as error:
        raise DbError(str(error)) from error
    try:
        columns, rows = [], []
        if transaction:
            db.execute('BEGIN')
        for statement in statements:
            cursor = db.execute(statement)
            if cursor.description:
                columns = [d[0] for d in cursor.description]
                rows = [[_cell(v) for v in row] for row in cursor.fetchmany(ROW_LIMIT + 1)]
        if transaction:
            db.execute('COMMIT')
        return capped(columns, rows)
    except sqlite3.Error as error:
        if db.in_transaction:
            db.execute('ROLLBACK')
        raise DbError(str(error)) from error
    finally:
        db.close()


# ---- MySQL / MariaDB ----

_FIELD = re.compile(r'<field\b([^>]*?)(/>|>(.*?)</field>)', re.S)


def parse_mysql_xml(output):
    """`mysql --xml` prints one <resultset> per statement. Keep the last one that has columns."""
    result = ([], [])
    for block in re.split(r'<resultset\b', output or '')[1:]:
        columns, rows = [], []
        for row in re.findall(r'<row>(.*?)</row>', block, re.S):
            values = {}
            for attrs, closing, body in _FIELD.findall(row):
                name = re.search(r'\bname="([^"]*)"', attrs)
                name = html.unescape(name.group(1)) if name else ''
                if name not in columns:
                    columns.append(name)
                values[name] = None if closing == '/>' or 'xsi:nil="true"' in attrs else html.unescape(body)
            rows.append(values)
        if columns:
            result = (columns, [[row.get(c) for c in columns] for row in rows])
    return result


def query_mysql(conn, password, statements, transaction):
    client = find_client('mysql', 'mariadb')
    if not client:
        raise DbError(INSTALL['mysql'])
    argv = [client, '--xml', '--connect-timeout=10', '--default-character-set=utf8mb4',
            '-h', text(conn.get('host')) or 'localhost', '-P', text(conn.get('port')) or '3306']
    if text(conn.get('user')):
        argv += ['-u', text(conn['user'])]
    if text(conn.get('db')):
        argv += ['-D', text(conn['db'])]
    body = ['START TRANSACTION', *statements, 'COMMIT'] if transaction else statements
    # The client stops at the first error, so a failed transaction never reaches COMMIT.
    result = run_client(argv, env={'MYSQL_PWD': password} if password else None,
                        stdin=';\n'.join(s.rstrip().rstrip(';') for s in body) + ';\n')
    if result.returncode != 0:
        raise DbError(failure(result, 'mysql'))
    return capped(*parse_mysql_xml(result.stdout))


# ---- PostgreSQL ----

def query_postgres(conn, password, statements, transaction):
    client = find_client('psql')
    if not client:
        raise DbError(INSTALL['psql'])
    # psql prints NULL and '' alike in CSV unless NULL gets a marker no value will equal.
    null = 'NULL-' + uuid.uuid4().hex
    body = ['BEGIN', *statements, 'COMMIT'] if transaction else statements
    # One -c sends the text as one request: it stops at the first error and prints the last result.
    argv = [client, '-X', '-q', '--csv', '-v', 'ON_ERROR_STOP=1', '-v', 'SHOW_ALL_RESULTS=off', '-P', 'null=' + null,
            '-h', text(conn.get('host')) or 'localhost', '-p', text(conn.get('port')) or '5432',
            '-d', text(conn.get('db')) or 'postgres']
    if text(conn.get('user')):
        argv += ['-U', text(conn['user'])]
    argv += ['-c', '; '.join(s.rstrip().rstrip(';') for s in body)]
    env = {'PGCONNECT_TIMEOUT': '10', 'PGCLIENTENCODING': 'UTF8'}
    # Without a password, -w fails at once instead of waiting for input that cannot come.
    if password:
        env['PGPASSWORD'] = password
    else:
        argv.insert(1, '-w')
    result = run_client(argv, env=env)
    if result.returncode != 0:
        raise DbError(failure(result, 'psql'))
    rows = list(csv.reader(io.StringIO(result.stdout, newline='')))
    if not rows:
        return capped([], [])
    return capped(rows[0], [[None if v == null else v for v in row] for row in rows[1:]])


# ---- Oracle ----

def oracle_target(conn):
    host, port = text(conn.get('host')), text(conn.get('port')) or '1521'
    if text(conn.get('service')):
        return f'//{host}:{port}/{text(conn["service"])}'
    if text(conn.get('sid')):
        return f'{host}:{port}:{text(conn["sid"])}'
    raise DbError('Oracle 연결에 서비스 이름이나 SID가 필요합니다.')


def oracle_error(output):
    lines = (output or '').splitlines()
    for index, line in enumerate(lines):
        if re.match(r'(ORA-\d+|SP2-\d+|ERROR at line)', line.strip()):
            return ' '.join(part.strip() for part in lines[index:index + 2]).strip()
    return None


def query_oracle(conn, password, statements, transaction):
    sqlplus = find_client('sqlplus')
    client = sqlplus or find_client('sqlcl', 'sql')
    if not client:
        raise DbError(INSTALL['sqlplus'])
    quoted = '"' + (password or '').replace('"', '""') + '"'
    commit = 'SET AUTOCOMMIT OFF' if transaction else 'SET AUTOCOMMIT ON'
    setup = (['SET MARKUP CSV ON QUOTE ON', 'SET HEADING ON', 'SET FEEDBACK OFF', commit, 'SET LONG 1000000']
             if sqlplus else ['SET SQLFORMAT CSV', 'SET FEEDBACK OFF', commit])
    body = [*statements, 'COMMIT'] if transaction else statements
    script = '\n'.join(['WHENEVER SQLERROR EXIT ROLLBACK', 'WHENEVER OSERROR EXIT ROLLBACK',
                        f'CONNECT {text(conn.get("user"))}/{quoted}@{oracle_target(conn)}', *setup,
                        *(s.rstrip().rstrip(';') + ';' for s in body), 'EXIT'])
    # The login lives in a private script file, not in the arguments. SQLcl also misreads
    # Korean text fed through standard input.
    handle, name = tempfile.mkstemp(prefix='herdr-db-', suffix='.sql')
    try:
        with os.fdopen(handle, 'w', encoding='utf-8') as stream:
            stream.write(script + '\n')
        argv = [client, '-S', '/nolog', '@' + name] if sqlplus else [client, '-S', '-noupdates', '-nohistory', '/nolog', '@' + name]
        result = run_client(argv, env={'NLS_LANG': os.environ.get('NLS_LANG') or 'AMERICAN_AMERICA.AL32UTF8'})
    finally:
        try:
            os.unlink(name)
        except OSError:
            pass
    error = oracle_error(result.stdout) or (failure(result, 'sqlplus') if result.returncode != 0 else None)
    if error:
        raise DbError(error)
    rows = [row for row in csv.reader(io.StringIO(result.stdout, newline='')) if row]
    if not rows:
        return capped([], [])
    # Oracle stores '' as NULL, so an empty field is always NULL.
    return capped(rows[0], [[v if v != '' else None for v in row] for row in rows[1:]])


def query(request):
    conn = request.get('conn')
    if not isinstance(conn, dict):
        raise DbError('연결 정보가 없습니다.')
    transaction = bool(request.get('transaction'))
    statements = request.get('statements')
    if not isinstance(statements, list):
        sql = text(request.get('sql'))
        statements = sqlite_statements(sql) if conn.get('engine') == 'sqlite' else [sql]
    statements = [s for s in statements if isinstance(s, str) and s.strip()]
    if not statements:
        raise DbError('실행할 SQL이 없습니다.')
    password = request.get('password') if isinstance(request.get('password'), str) else ''
    engine = conn.get('engine')
    if engine == 'sqlite':
        return query_sqlite(conn, statements, transaction)
    if engine == 'mysql':
        return query_mysql(conn, password, statements, transaction)
    if engine == 'postgres':
        return query_postgres(conn, password, statements, transaction)
    if engine == 'oracle':
        return query_oracle(conn, password, statements, transaction)
    raise DbError('지원하지 않는 데이터베이스입니다: ' + text(engine))


# ---- saved passwords: the system's own store on each platform ----

def _dpapi(data, protect):
    import ctypes
    from ctypes import wintypes

    class Blob(ctypes.Structure):
        _fields_ = [('size', wintypes.DWORD), ('data', ctypes.POINTER(ctypes.c_char))]

    source = Blob(len(data), ctypes.cast(ctypes.create_string_buffer(data, len(data)), ctypes.POINTER(ctypes.c_char)))
    out = Blob()
    crypt = ctypes.WinDLL('crypt32', use_last_error=True)
    call = crypt.CryptProtectData if protect else crypt.CryptUnprotectData
    if not call(ctypes.byref(source), None, None, None, None, 0, ctypes.byref(out)):
        raise OSError(ctypes.get_last_error(), 'DPAPI')
    try:
        return ctypes.string_at(out.data, out.size)
    finally:
        ctypes.WinDLL('kernel32').LocalFree(out.data)


def _vault():
    return Path(os.environ['HERDR_APP_HOME']) / 'data' / 'db-browser' / 'passwords.json'


def _vault_read():
    try:
        data = json.loads(_vault().read_text(encoding='utf-8'))
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def _vault_write(data):
    path = _vault()
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix('.tmp')
    temp.write_text(json.dumps(data), encoding='utf-8')
    os.replace(temp, path)


def password(action, ident, secret=''):
    """Returns the saved password for `load`, else whether the store accepted the change."""
    if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_.:-]{0,119}', ident or ''):
        raise DbError('연결 ID가 올바르지 않습니다.')
    try:
        if sys.platform == 'darwin':
            if action == 'save':
                return subprocess.run(['security', 'add-generic-password', '-U', '-a', ident, '-s', SERVICE, '-w', secret],
                                      capture_output=True, timeout=10).returncode == 0
            if action == 'forget':
                subprocess.run(['security', 'delete-generic-password', '-a', ident, '-s', SERVICE], capture_output=True, timeout=10)
                return True
            found = subprocess.run(['security', 'find-generic-password', '-a', ident, '-s', SERVICE, '-w'],
                                   capture_output=True, text=True, timeout=10)
            return found.stdout.rstrip('\n') if found.returncode == 0 else None
        if WINDOWS:
            vault = _vault_read()
            if action == 'save':
                vault[ident] = base64.b64encode(_dpapi(secret.encode('utf-8'), True)).decode('ascii')
                _vault_write(vault)
                return True
            if action == 'forget':
                if vault.pop(ident, None) is not None:
                    _vault_write(vault)
                return True
            return _dpapi(base64.b64decode(vault[ident]), False).decode('utf-8') if ident in vault else None
        tool = shutil.which('secret-tool')
        if not tool:
            return None if action == 'load' else False
        if action == 'save':
            return subprocess.run([tool, 'store', '--label=Herdr DB Browser', 'service', SERVICE, 'account', ident],
                                  input=secret, text=True, capture_output=True, timeout=10).returncode == 0
        if action == 'forget':
            subprocess.run([tool, 'clear', 'service', SERVICE, 'account', ident], capture_output=True, timeout=10)
            return True
        found = subprocess.run([tool, 'lookup', 'service', SERVICE, 'account', ident], capture_output=True, text=True, timeout=10)
        return found.stdout if found.returncode == 0 and found.stdout else None
    except (OSError, ValueError, subprocess.SubprocessError):
        return None if action == 'load' else False


# ---- IntelliJ data sources ----

def jdbc_target(url, project=''):
    """The parts of a JDBC URL this browser can open, or None for another engine."""
    url = text(url)
    found = re.match(r'jdbc:(mysql|mariadb|postgresql)://([^/:?;,]+)(?::(\d+))?(?:/([^?;]*))?', url, re.I)
    if found:
        engine = 'postgres' if found.group(1).lower() == 'postgresql' else 'mysql'
        return {'engine': engine, 'host': found.group(2), 'port': found.group(3) or ('5432' if engine == 'postgres' else '3306'),
                'database': found.group(4) or None}
    found = re.match(r'jdbc:oracle:thin:@(?://)?([^:/?;]+)(?::(\d+))?([/:])([^?;]+)?', url, re.I)
    if found:
        return {'engine': 'oracle', 'host': found.group(1), 'port': found.group(2) or '1521',
                'database': found.group(4) or None, 'mode': 'service' if found.group(3) == '/' else 'sid'}
    found = re.match(r'jdbc:sqlite:(.+)', url, re.I)
    if found and not found.group(1).startswith(':'):
        return {'engine': 'sqlite', 'file': found.group(1).replace('$PROJECT_DIR$', project).split('?')[0]}
    return None


def idea_sources(folder):
    """Data sources of the IntelliJ project that holds this folder, in the browser's own shape."""
    start = Path(os.path.expanduser(text(folder)))
    for root in (start, *start.parents):
        idea = root / '.idea'
        files = [idea / 'dataSources.xml', idea / 'dataSources.local.xml']
        if files[0].is_file():
            break
    else:
        return {'root': None, 'sources': []}
    merged = {}
    for file in files:
        try:
            tree = ElementTree.parse(file)
        except (OSError, ElementTree.ParseError):
            continue
        for node in tree.iter('data-source'):
            ident = node.get('uuid') or node.get('name')
            if not ident:
                continue
            entry = merged.setdefault(ident, {'name': node.get('name') or ident, 'url': None, 'user': None})
            entry['name'] = node.get('name') or entry['name']
            entry['url'] = (node.findtext('jdbc-url') or '').strip() or entry['url']
            entry['user'] = (node.findtext('user-name') or '').strip() or entry['user']
    sources, skipped = [], []
    for ident, entry in merged.items():
        target = jdbc_target(entry['url'], str(root))
        if not target:
            skipped.append(entry['name'])
            continue
        sources.append({'id': 'idea-' + re.sub(r'[^A-Za-z0-9_.-]', '-', ident)[:80], 'name': entry['name'],
                        'user': entry['user'], **target})
    return {'root': str(root), 'sources': sorted(sources, key=lambda s: s['name'].lower()), 'skipped': sorted(skipped)}


def clients():
    return {'mysql': bool(find_client('mysql', 'mariadb')), 'postgres': bool(find_client('psql')),
            'oracle': bool(find_client('sqlplus', 'sqlcl', 'sql')), 'sqlite': True}


def handle(request):
    action = request.get('action')
    if action == 'query':
        try:
            return query(request)
        except DbError as error:
            return {'columns': [], 'rows': [], 'error': str(error)}
    if action == 'password':
        return {'value': password(text(request.get('op')), text(request.get('id')), request.get('password') or '')}
    if action == 'idea':
        return idea_sources(request.get('folder'))
    if action == 'clients':
        return clients()
    raise DbError('Unknown action: ' + text(action))


def main(args):
    if WINDOWS:
        for stream in (sys.stdout, sys.stderr):
            stream.reconfigure(encoding='utf-8', errors='replace')
    os.environ.setdefault('HERDR_APP_HOME', str(Path(__file__).resolve().parents[2]))
    path = Path(args[0])
    try:
        request = json.loads(path.read_text(encoding='utf-8'))
    finally:
        # The request can hold a password: it must not outlive this read.
        try:
            path.unlink()
        except OSError:
            pass
    if not isinstance(request, dict):
        raise DbError('요청 형식이 올바르지 않습니다.')
    print(compact(handle(request)))


if __name__ == '__main__':
    try:
        main(sys.argv[1:])
    except (DbError, ValueError, OSError, IndexError) as error:
        print(compact({'columns': [], 'rows': [], 'error': str(error) or type(error).__name__}))
        sys.exit(1)
