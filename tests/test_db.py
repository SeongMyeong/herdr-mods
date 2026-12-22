import json
import os
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

MOD = Path(__file__).resolve().parents[1] / 'mods' / 'db-browser'
sys.path.insert(0, str(MOD))
import db
from support import fake_cli

# A stand-in client: records how it was started, then prints what the test asked for.
RECORDER = '''import json, os, sys
with open(os.environ["FAKE_LOG"], "w", encoding="utf-8") as log:
    json.dump({"argv": sys.argv[1:], "stdin": sys.stdin.read(),
               "env": {k: os.environ.get(k) for k in ("MYSQL_PWD", "PGPASSWORD", "PGCONNECT_TIMEOUT")}}, log)
script = next((a[1:] for a in sys.argv[1:] if a.startswith("@")), None)
if script:
    with open(os.environ["FAKE_LOG"] + ".sql", "w", encoding="utf-8") as copy:
        copy.write(open(script, encoding="utf-8").read())
out = open(os.environ["FAKE_OUT"], encoding="utf-8").read()
null = next((a[5:] for a in sys.argv[1:] if a.startswith("null=")), "")
sys.stdout.reconfigure(encoding="utf-8")
sys.stdout.write(out.replace("<NULL>", null))
sys.stderr.write(os.environ.get("FAKE_ERR", ""))
sys.exit(int(os.environ.get("FAKE_CODE", "0")))
'''


class DbTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix='db browser ')
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        self.bin = self.root / 'bin'
        self.bin.mkdir()
        self.log = self.root / 'log.json'

    def fake(self, name, output, code=0, error=''):
        fake_cli(self.bin / name, RECORDER)
        (self.root / 'out.txt').write_text(output, encoding='utf-8')
        return patch.dict(os.environ, {'PATH': str(self.bin), 'FAKE_LOG': str(self.log), 'FAKE_OUT': str(self.root / 'out.txt'),
                                       'FAKE_CODE': str(code), 'FAKE_ERR': error}), patch.object(db, '_extra_dirs', return_value=[])

    def sqlite_file(self):
        path = self.root / 'app.db'
        con = sqlite3.connect(path)
        con.executescript("CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT, data BLOB);"
                          "INSERT INTO t VALUES (1, '한글; semi', x'00ff'), (2, NULL, NULL), (3, '', x'');"
                          "CREATE VIEW v AS SELECT id FROM t;")
        con.close()
        return {'engine': 'sqlite', 'file': str(path)}

    def test_sqlite_reads_values_as_text_and_keeps_null_apart_from_empty(self):
        conn = self.sqlite_file()
        result = db.query({'conn': conn, 'sql': "SELECT 1; SELECT id, name, data FROM t ORDER BY id;"})
        self.assertEqual(result, {'columns': ['id', 'name', 'data'], 'truncated': False, 'error': None,
                                  'rows': [['1', '한글; semi', '0x00ff'], ['2', None, None], ['3', '', '0x']]})
        self.assertEqual(db.query({'conn': conn, 'sql': "UPDATE t SET name = 'a;b' WHERE id = 2"})['columns'], [])
        self.assertEqual(db.query({'conn': conn, 'sql': 'SELECT name FROM t WHERE id = 2'})['rows'], [['a;b']])
        with patch.object(db, 'ROW_LIMIT', 2):
            capped = db.query({'conn': conn, 'sql': 'SELECT id FROM t'})
        self.assertEqual((len(capped['rows']), capped['truncated']), (2, True))

    def test_sqlite_transaction_applies_all_changes_or_none(self):
        conn = self.sqlite_file()
        with self.assertRaises(db.DbError):
            db.query({'conn': conn, 'transaction': True,
                      'statements': ["UPDATE t SET name = 'changed' WHERE id = 1", "INSERT INTO t (id) VALUES (1)"]})
        self.assertEqual(db.query({'conn': conn, 'sql': 'SELECT name FROM t WHERE id = 1'})['rows'], [['한글; semi']])
        db.query({'conn': conn, 'transaction': True,
                  'statements': ["UPDATE t SET name = 'changed' WHERE id = 1", "DELETE FROM t WHERE id = 3"]})
        self.assertEqual(db.query({'conn': conn, 'sql': 'SELECT id, name FROM t ORDER BY id'})['rows'], [['1', 'changed'], ['2', None]])

    def test_sqlite_never_creates_a_database_for_a_mistyped_path(self):
        missing = self.root / 'typo.db'
        for request in [{'conn': {'engine': 'sqlite', 'file': str(missing)}, 'sql': 'SELECT 1'},
                        {'conn': {'engine': 'sqlite', 'file': ''}, 'sql': 'SELECT 1'},
                        {'conn': self.sqlite_file(), 'sql': '  ;  '}, {'conn': {'engine': 'db2'}, 'sql': 'SELECT 1'},
                        {'sql': 'SELECT 1'}]:
            with self.subTest(request=request), self.assertRaises(db.DbError):
                db.query(request)
        self.assertFalse(missing.exists())

    def test_mysql_gets_the_password_by_environment_and_sql_by_stdin(self):
        xml = ('<?xml version="1.0"?>\n<resultset statement="SELECT 1" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">\n'
               '<row><field name="x">1</field></row></resultset>\n<?xml version="1.0"?>\n'
               '<resultset statement="s" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">\n'
               '  <row>\n\t<field name="id">1</field>\n\t<field name="na&lt;me">a &amp; &lt;b&gt;\nline</field>\n\t<field name="n" xsi:nil="true" />\n'
               '\t<field name="e"></field>\n  </row>\n  <row><field name="id">2</field><field name="na&lt;me">한글</field>'
               '<field name="n" xsi:nil="true" /><field name="e">x</field></row>\n</resultset>\n')
        env, dirs = self.fake('mysql', xml)
        with env, dirs:
            result = db.query({'conn': {'engine': 'mysql', 'host': 'db.local', 'port': '3307', 'user': 'me', 'db': 'shop'},
                               'password': 'p w"1', 'transaction': True, 'statements': ['UPDATE a SET b = 1;', 'DELETE FROM a']})
        self.assertEqual(result['columns'], ['id', 'na<me', 'n', 'e'])
        self.assertEqual(result['rows'], [['1', 'a & <b>\nline', None, ''], ['2', '한글', None, 'x']])
        seen = json.loads(self.log.read_text(encoding='utf-8'))
        self.assertEqual(seen['env']['MYSQL_PWD'], 'p w"1')
        self.assertNotIn('p w"1', ' '.join(seen['argv']))
        self.assertEqual(seen['argv'][-8:], ['-h', 'db.local', '-P', '3307', '-u', 'me', '-D', 'shop'])
        self.assertEqual(seen['stdin'].split(), 'START TRANSACTION; UPDATE a SET b = 1; DELETE FROM a; COMMIT;'.split())

    def test_client_errors_and_missing_clients_come_back_as_readable_text(self):
        env, dirs = self.fake('mysql', '', code=1, error="ERROR 1045 (28000): Access denied for user 'me'\n")
        with env, dirs:
            with self.assertRaisesRegex(db.DbError, 'ERROR 1045'):
                db.query({'conn': {'engine': 'mysql', 'host': 'h'}, 'sql': 'SELECT 1'})
            with self.assertRaisesRegex(db.DbError, 'psql'):
                db.query({'conn': {'engine': 'postgres', 'host': 'h'}, 'sql': 'SELECT 1'})
            with self.assertRaisesRegex(db.DbError, 'sqlplus'):
                db.query({'conn': {'engine': 'oracle', 'host': 'h', 'service': 'X'}, 'sql': 'SELECT 1 FROM dual'})
            self.assertEqual(db.clients(), {'mysql': True, 'postgres': False, 'oracle': False, 'sqlite': True})
            self.assertEqual(db.handle({'action': 'query', 'conn': {'engine': 'mysql', 'host': 'h'}, 'sql': 'x'})['error'],
                             "ERROR 1045 (28000): Access denied for user 'me'")

    def test_postgres_marks_null_apart_from_empty_and_sends_one_request(self):
        env, dirs = self.fake('psql', 'id,name,note\n1,<NULL>,"a,b\n""c"""\n2,,한글\n')
        with env, dirs:
            result = db.query({'conn': {'engine': 'postgres', 'host': 'pg', 'port': '5433', 'user': 'me', 'db': None},
                               'password': 'secret', 'sql': 'SELECT * FROM t'})
            self.assertEqual(result['columns'], ['id', 'name', 'note'])
            self.assertEqual(result['rows'], [['1', None, 'a,b\n"c"'], ['2', '', '한글']])
            seen = json.loads(self.log.read_text(encoding='utf-8'))
            self.assertEqual(seen['env'], {'MYSQL_PWD': None, 'PGPASSWORD': 'secret', 'PGCONNECT_TIMEOUT': '10'})
            self.assertNotIn('secret', ' '.join(seen['argv']))
            self.assertIn('ON_ERROR_STOP=1', seen['argv'])
            self.assertEqual(seen['argv'][seen['argv'].index('-d') + 1], 'postgres')
            self.assertEqual(seen['argv'][-2:], ['-c', 'SELECT * FROM t'])
            self.assertNotIn('-w', seen['argv'])
            db.query({'conn': {'engine': 'postgres', 'host': 'pg'}, 'transaction': True, 'statements': ['A;', 'B']})
            seen = json.loads(self.log.read_text(encoding='utf-8'))
            self.assertEqual(seen['argv'][-1].split(), 'BEGIN; A; B; COMMIT'.split())
            self.assertIn('-w', seen['argv'], 'no password: fail at once instead of waiting for input')
        (self.root / 'out.txt').write_text('a\n', encoding='utf-8')
        with env, dirs:
            self.assertEqual(db.query({'conn': {'engine': 'postgres', 'host': 'pg'}, 'sql': 'SELECT a FROM empty'})['columns'], ['a'])

    def test_oracle_logs_in_from_a_private_script_and_reads_errors_from_output(self):
        env, dirs = self.fake('sqlplus', '"ID","NAME"\n1,"한글"\n2,\n')
        with env, dirs:
            result = db.query({'conn': {'engine': 'oracle', 'host': 'ora', 'port': '1522', 'user': 'scott', 'sid': 'XE'},
                               'password': 'ti"ger', 'transaction': True, 'statements': ['UPDATE t SET a = 1']})
            self.assertEqual((result['columns'], result['rows']), (['ID', 'NAME'], [['1', '한글'], ['2', None]]))
            seen = json.loads(self.log.read_text(encoding='utf-8'))
            self.assertEqual(seen['argv'][:2], ['-S', '/nolog'])
            # The whole password: a random temp file name can contain any short piece of it.
            self.assertNotIn('ti"ger', ' '.join(seen['argv']))
            script = Path(str(self.log) + '.sql').read_text(encoding='utf-8')
            self.assertIn('CONNECT scott/"ti""ger"@ora:1522:XE', script)
            self.assertIn('SET AUTOCOMMIT OFF', script)
            self.assertEqual(script.split('\n')[-5:], ['SET LONG 1000000', 'UPDATE t SET a = 1;', 'COMMIT;', 'EXIT', ''])
            self.assertFalse(Path(seen['argv'][2][1:]).exists(), 'the script with the login is removed')
        (self.root / 'out.txt').write_text('ERROR:\nORA-01017: invalid username/password; logon denied\n\nSP2-0640: Not connected\n', encoding='utf-8')
        with env, dirs, self.assertRaisesRegex(db.DbError, 'ORA-01017'):
            db.query({'conn': {'engine': 'oracle', 'host': 'ora', 'service': 'XEPDB1'}, 'sql': 'SELECT 1 FROM dual'})
        self.assertEqual(db.oracle_target({'host': 'h', 'service': 'S'}), '//h:1521/S')
        with self.assertRaises(db.DbError):
            db.oracle_target({'host': 'h'})

    def test_request_file_is_deleted_before_anything_else_happens(self):
        conn = self.sqlite_file()
        for body in [json.dumps({'action': 'query', 'conn': conn, 'sql': 'SELECT COUNT(*) FROM t', 'password': 'secret'}),
                     '{broken', json.dumps([1]), json.dumps({'action': 'nope'})]:
            request = self.root / 'request.json'
            request.write_text(body, encoding='utf-8')
            result = subprocess.run([sys.executable, str(MOD / 'db.py'), str(request)], capture_output=True, text=True,
                                    encoding='utf-8', env={**os.environ, 'HERDR_APP_HOME': str(self.root)})
            self.assertFalse(request.exists(), body)
            reply = json.loads(result.stdout)
            self.assertEqual(result.returncode != 0, bool(reply.get('error')), result.stdout)
        self.assertEqual(reply['columns'], [])
        missing = subprocess.run([sys.executable, str(MOD / 'db.py'), str(self.root / 'absent.json')], capture_output=True, text=True, encoding='utf-8')
        self.assertTrue(json.loads(missing.stdout)['error'])

    def test_jdbc_urls_map_to_connections_and_unknown_engines_are_skipped(self):
        self.assertEqual(db.jdbc_target('jdbc:mysql://db:3307/shop?useSSL=false'), {'engine': 'mysql', 'host': 'db', 'port': '3307', 'database': 'shop'})
        self.assertEqual(db.jdbc_target('jdbc:mariadb://db'), {'engine': 'mysql', 'host': 'db', 'port': '3306', 'database': None})
        self.assertEqual(db.jdbc_target('jdbc:postgresql://pg/app'), {'engine': 'postgres', 'host': 'pg', 'port': '5432', 'database': 'app'})
        self.assertEqual(db.jdbc_target('jdbc:oracle:thin:@//ora:1522/XEPDB1'),
                         {'engine': 'oracle', 'host': 'ora', 'port': '1522', 'database': 'XEPDB1', 'mode': 'service'})
        self.assertEqual(db.jdbc_target('jdbc:oracle:thin:@ora:1521:XE')['mode'], 'sid')
        self.assertEqual(db.jdbc_target('jdbc:sqlite:$PROJECT_DIR$/data/app.db', '/work'), {'engine': 'sqlite', 'file': '/work/data/app.db'})
        for other in ('jdbc:sqlserver://x', 'jdbc:sqlite::memory:', '', None):
            self.assertIsNone(db.jdbc_target(other))

    def test_intellij_sources_merge_shared_and_local_files_from_the_project_above(self):
        idea = self.root / 'project/.idea'
        idea.mkdir(parents=True)
        (idea / 'dataSources.xml').write_text('''<?xml version="1.0" encoding="UTF-8"?>
<project version="4"><component name="DataSourceManagerImpl">
  <data-source source="LOCAL" name="shop &amp; co" uuid="11-aa"><driver-ref>mysql.8</driver-ref>
    <jdbc-url>jdbc:mysql://localhost:3306/shop</jdbc-url></data-source>
  <data-source name="lake" uuid="22-bb"><jdbc-url>jdbc:snowflake://x</jdbc-url></data-source>
  <data-source name="local file" uuid="33-cc"><jdbc-url>jdbc:sqlite:$PROJECT_DIR$/app.db</jdbc-url></data-source>
</component></project>''', encoding='utf-8')
        (idea / 'dataSources.local.xml').write_text('''<project><component name="dataSourceStorageLocal">
  <data-source name="shop &amp; co" uuid="11-aa"><user-name>root</user-name></data-source></component></project>''', encoding='utf-8')
        nested = self.root / 'project/services/api'
        nested.mkdir(parents=True)
        found = db.idea_sources(str(nested))
        self.assertEqual(Path(found['root']), self.root / 'project')
        self.assertEqual(found['skipped'], ['lake'])
        self.assertEqual(found['sources'], [
            {'id': 'idea-33-cc', 'name': 'local file', 'user': None, 'engine': 'sqlite', 'file': str(self.root / 'project') + '/app.db'},
            {'id': 'idea-11-aa', 'name': 'shop & co', 'user': 'root', 'engine': 'mysql', 'host': 'localhost', 'port': '3306', 'database': 'shop'}])
        self.assertEqual(db.idea_sources(str(self.root / 'bin')), {'root': None, 'sources': []})

    def test_passwords_never_use_an_id_that_could_reach_another_command_line(self):
        for ident in ('', 'a b', '-a', '../x', 'x' * 121):
            with self.subTest(ident=ident), self.assertRaises(db.DbError):
                db.password('load', ident)


if __name__ == '__main__':
    unittest.main()
