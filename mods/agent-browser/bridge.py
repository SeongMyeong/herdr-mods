"""Small stdlib bridge between a Herdr view, CLI sessions and provider adapters."""
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import socket
import subprocess
import sys

HERE = Path(__file__).resolve()
KEY = 'agent-browser.'


def compact(value):
    return json.dumps(value, ensure_ascii=False, separators=(',', ':'))


WINDOWS = os.name == 'nt'
# Helpers started from Herdr's windowless process must not flash a console.
QUIET = {'creationflags': 0x08000000} if WINDOWS else {}


def hc_binary():
    found = shutil.which('hc')
    if found:
        return found
    if WINDOWS:
        # Herdr's installer links hc.exe here. A running app may predate the PATH update.
        return str(Path(os.environ.get('LOCALAPPDATA') or Path.home() / 'AppData/Local')
                   / 'Programs/herdr-core/hc.exe')
    return str(Path.home() / '.local/bin/hc')


def label(address, values):
    args = [KEY + key + '=' + value for key, value in values.items()]
    subprocess.run([hc_binary(), 'label', address, *args], check=True, timeout=3,
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, **QUIET)


def terminal_for(address):
    proc = subprocess.run([hc_binary(), 'get', address, '--json'], check=True, timeout=3,
                          text=True, encoding='utf-8', capture_output=True, **QUIET)
    result = json.loads(proc.stdout)
    return result.get('terminal', result)


def labels_for(address):
    return terminal_for(address).get('labels') or {}


def codex_target(terminal):
    foreground = terminal.get('foreground') or {}
    if (terminal.get('state') != 'live' or foreground.get('name') != 'codex'
            or not foreground.get('pid') or not foreground.get('cwd')):
        return None
    labels = terminal.get('labels') or {}
    token = labels.get(KEY + 'run', '')
    field = 'session.' + token if token else 'session'
    return foreground['pid'], foreground['cwd'], terminal.get('title') or '', token, field, labels.get(KEY + field)


def _title_matches(title, name):
    # Codex shows "[status glyph] thread name | folder". Never match a
    # substring of another thread's name or the folder suffix.
    # A waiting prompt alternates its indicator ahead of the normal title.
    header, _, body = title.partition(' | ')
    if header.startswith('[') and ']' in header and ' | ' in body:
        title = body
    if title == name or title.startswith(name + ' | '):
        return True
    glyph, space, rest = title.partition(' ')
    return bool(space and glyph and not any(c.isalnum() for c in glyph)
                and (rest == name or rest.startswith(name + ' | ')))


def sync_codex(addresses, threads):
    """Resolve a one-to-one match, then recheck the terminal before labeling."""
    matches = {}
    changed = []
    for address in set(addresses):
        if not re.fullmatch(r't[0-9a-z]+', address):
            continue
        try:
            term = terminal_for(address)
        except (OSError, ValueError, subprocess.SubprocessError):
            continue
        target = codex_target(term)
        if not target or term.get('address') != address:
            continue
        _, cwd, title, *_ = target
        candidates = [t['id'] for t in threads if t['cwd'] == cwd and _title_matches(title, t['name'])]
        if len(candidates) == 1:
            matches.setdefault(candidates[0], []).append((address, target))
    for session, terminals in matches.items():
        if len(terminals) != 1:
            continue
        (address, target), = terminals
        pid, _, _, token, field, old = target
        binding = ['codex', token, session, pid]
        try:
            if old:
                prior = json.loads(old)
                # Three-field bindings include explicit user choices. Only
                # replace a binding previously managed by discovery.
                if (not isinstance(prior, list) or len(prior) != 4 or prior[:2] != binding[:2]
                        or type(prior[3]) is not int or prior == binding):
                    continue
            current = terminal_for(address)
            if current.get('address') != address or codex_target(current) != target:
                continue
            label(address, {field: compact(binding)})
            changed.append(address)
        except (OSError, ValueError, subprocess.SubprocessError):
            continue
    return sorted(changed)


def claude_session(pid):
    """The session a running Claude Code process reports in its own registry file."""
    config = Path(os.environ.get('CLAUDE_CONFIG_DIR') or Path.home() / '.claude').expanduser()
    try:
        with open(config / 'sessions' / ('%d.json' % pid), encoding='utf-8') as stream:
            data = json.load(stream)
    except (OSError, ValueError):
        return None
    session = data.get('sessionId') if isinstance(data, dict) else None
    if data.get('pid') != pid or not isinstance(session, str) or not re.fullmatch(r'[0-9A-Za-z-]{8,80}', session):
        return None
    return session


def sync_claude(addresses):
    """Link Claude Code started by hand in a terminal, and follow it across /clear and /resume."""
    changed = []
    for address in set(addresses):
        if not re.fullmatch(r't[0-9a-z]+', address):
            continue
        try:
            term = terminal_for(address)
            foreground = term.get('foreground') or {}
            pid = foreground.get('pid')
            argv = foreground.get('argv') or ['']
            program = os.path.basename(str(argv[0])).lower()
            if (term.get('address') != address or term.get('state') != 'live' or type(pid) is not int
                    or program.rsplit('.', 1)[0] != 'claude'):
                continue
            session = claude_session(pid)
            if not session:
                continue
            labels = term.get('labels') or {}
            token = labels.get(KEY + 'run', '')
            field = 'session.' + token if token else 'session'
            binding = ['claude', token, session, pid]
            old = labels.get(KEY + field)
            if old:
                prior = json.loads(old)
                # Leave hook and manual bindings alone: only discovery's own four-field bindings move.
                if (not isinstance(prior, list) or len(prior) != 4 or prior[:2] != binding[:2]
                        or type(prior[3]) is not int or prior == binding):
                    continue
            label(address, {field: compact(binding)})
            changed.append(address)
        except (OSError, ValueError, subprocess.SubprocessError):
            continue
    return sorted(changed)


def app_start():
    """Which run of Herdr this helper serves: the nearest Herdr ancestor and its start time.
    It changes when Herdr or its core restarts, never when a mod or layout reloads."""
    import processes
    table = processes.process_table()
    pid, seen = os.getppid(), set()
    while pid and pid not in seen and pid in table:
        seen.add(pid)
        proc = table[pid]
        if proc.executable.startswith('herdr'):
            return {'id': '%d:%s' % (pid, proc.started)}
        pid = proc.parent
    # Herdr creates its socket when it starts: its age names the run when no ancestor does.
    try:
        sock = Path(os.environ.get('HERDR_APP_HOME') or HERE.parents[2]) / 'herdr-app.sock'
        return {'id': 'sock:%d' % sock.stat().st_mtime_ns}
    except OSError:
        return {'id': None}


def process_action(address, program, stop=None):
    import processes
    if not re.fullmatch(r't[0-9a-z]+', address) or not program:
        raise ValueError('로컬 에이전트 터미널을 선택하세요.')
    terminal = terminal_for(address)
    if terminal.get('address') != address:
        raise ValueError('에이전트 터미널 주소가 변경되었습니다.')
    if stop is None:
        return {'machine': socket.gethostname(), 'processes': processes.owned_processes(terminal, program)}
    pid, identity, mode = stop
    if mode not in ('term', 'kill'):
        raise ValueError('종료 방식이 올바르지 않습니다.')
    processes.stop_process(terminal, program, int(pid), identity, force=mode == 'kill')


def shells(targets):
    """The shells each agent terminal runs now, for the sidebar: one process table for all of them."""
    import inventory
    import processes
    table = processes.process_table()
    result = {}
    for address, program in targets[:24]:
        if not isinstance(address, str) or not re.fullmatch(r't[0-9a-z]+', address) or not program:
            continue
        try:
            terminal = terminal_for(address)
            if terminal.get('address') != address:
                continue
            items = inventory.running(processes.owned_processes(terminal, program, table))
        except (OSError, ValueError, subprocess.SubprocessError):
            continue
        result[address] = [{k: item.get(k) for k in ('pid', 'label', 'kind', 'shown', 'startedAt')}
                           for item in items if not item['internal'] and not item.get('nested')]
    return result


def hook(adapter, event):
    address = os.environ.get('HC_TERMINAL_ID')
    if not address or os.environ.get('HERDR_BROWSER_ADAPTER', adapter) != adapter:
        return
    session = event.get('session_id')
    if not isinstance(session, str) or not session:
        return
    if adapter == 'claude':
        import claude_adapter
        claude_adapter.record(event)
    if event.get('hook_event_name') != 'SessionStart' or event.get('agent_id'):
        return
    # A nested CLI launched via a Codex shell tool inherits its caller's thread ID.
    inside = os.environ.get('CODEX_THREAD_ID')
    if adapter == 'codex' and inside and inside != session:
        return
    token = os.environ.get('HERDR_BROWSER_RUN', '')
    field = 'session.' + token if token else 'session'
    if adapter == 'codex' and (event.get('cwd') or not token):
        # A shared Codex daemon can inherit the *first* client's terminal ID.
        # Ignore stale addresses and leave existing/manual bindings alone.
        target = codex_target(terminal_for(address))
        if not target or target[1] != event.get('cwd') or target[3] != token or target[5]:
            return
        label(address, {field: compact([adapter, token, session, target[0]])})
        return
    if token:
        labels = labels_for(address)
        if labels.get(KEY + 'run') != token:
            return
        if labels.get(KEY + field) and event.get('source', 'startup') == 'startup':
            return
    label(address, {field: compact([adapter, token, session])})


def claude_argv(argv):
    plugin = HERE.parent / 'claude-hooks'
    return [argv[0], '--plugin-dir', str(plugin), *argv[1:]]


def launch(profile_id, adapter, argv, character=''):
    if not isinstance(argv, list) or not argv or not all(isinstance(a, str) for a in argv):
        raise ValueError('실행 명령 형식이 올바르지 않습니다.')
    if adapter == 'claude':
        # Claude Code runs hooks in a POSIX shell, including Git Bash on Windows,
        # where forward slashes survive quoting and Python still accepts them.
        os.environ['HERDR_BROWSER_BRIDGE'] = HERE.as_posix()
        os.environ['HERDR_BROWSER_PYTHON'] = Path(sys.executable).as_posix()
        argv = claude_argv(argv)
    token = secrets.token_hex(12)
    os.environ['HERDR_BROWSER_RUN'] = token
    os.environ['HERDR_BROWSER_ADAPTER'] = adapter
    address = os.environ.get('HC_TERMINAL_ID')
    if address:
        try:
            labels = {'profile': profile_id, 'run': token, 'session': ''}
            if re.fullmatch('[a-f0-9]{1,64}', character):
                labels['character'] = character
            label(address, labels)
        except (OSError, subprocess.SubprocessError):
            print('Herdr 세션을 자동 연결하지 못했습니다. 사이드바에서 연결할 수 있습니다.', file=sys.stderr)
    binary = argv[0]
    if not os.path.dirname(binary) and not shutil.which(binary):
        candidate = Path.home() / '.local' / 'bin' / binary
        if os.access(candidate, os.X_OK):
            binary = str(candidate)
    if not WINDOWS:
        os.execvp(binary, argv)
    # Windows has no exec: the "replaced" process would detach from the terminal.
    # Stay as the parent, and resolve npm's .cmd shims that CreateProcess won't find.
    try:
        sys.exit(subprocess.run([shutil.which(binary) or binary, *argv[1:]]).returncode)
    except KeyboardInterrupt:
        sys.exit(130)


def snapshot(adapter, session, detail, executable='', usage=False):
    if not session:
        raise ValueError('세션 ID가 필요합니다.')
    if adapter == 'external':
        if not os.path.isabs(executable):
            raise ValueError('어댑터 실행 파일의 절대 경로를 입력하세요.')
        request = {'version': 1, 'session': session, 'detail': detail}
        result = subprocess.run([executable], input=compact(request), text=True, encoding='utf-8',
                                capture_output=True, timeout=9, check=False, **QUIET)
        if result.returncode:
            raise ValueError('외부 어댑터가 종료되었습니다 (코드 %s).' % result.returncode)
        data = json.loads(result.stdout)
    elif adapter == 'codex':
        import codex_adapter
        data = codex_adapter.snapshot(session, detail, executable=executable or 'codex', usage=usage)
    elif adapter == 'claude':
        import claude_adapter
        data = claude_adapter.snapshot(session, detail, usage=usage)
    else:
        raise ValueError('등록되지 않은 어댑터입니다.')
    if not isinstance(data, dict) or not isinstance(data.get('nodes'), list) or not isinstance(data.get('detail'), list):
        raise ValueError('어댑터 응답에는 nodes와 detail 배열이 필요합니다.')
    return data


def history(adapter, executable='', cursor=''):
    if adapter == 'codex':
        import codex_adapter
        return codex_adapter.history(executable or 'codex', cursor)
    if adapter == 'claude':
        import claude_adapter
        return claude_adapter.history(cursor)
    raise ValueError('세션 기록을 지원하지 않는 어댑터입니다.')


def main(args):
    if WINDOWS:
        # Herdr and the CLIs exchange UTF-8, not the console's legacy code page.
        for stream in (sys.stdin, sys.stdout, sys.stderr):
            stream.reconfigure(encoding='utf-8', errors='replace')
    os.environ.setdefault('HERDR_APP_HOME', str(HERE.parents[2]))
    action, *args = args
    if action == 'hook':
        hook(args[0], json.load(sys.stdin))
    elif action == 'launch':
        launch(args[0], args[1], json.loads(args[2]), args[3] if len(args) > 3 else '')
    elif action == 'portrait':
        from portrait import import_portrait
        print(compact(import_portrait(args[0])))
    elif action == 'snapshot':
        usage = 'local' if args[0] == 'codex' and args[4:] == ['local-usage'] else args[4:] == ['usage']
        print(compact(snapshot(args[0], args[1], args[2] or None, args[3], usage)))
    elif action == 'history':
        print(compact(history(*args)))
    elif action == 'app-start':
        print(compact(app_start()))
    elif action == 'session-cwd':
        if args[0] != 'claude':
            raise ValueError('세션 폴더를 찾을 수 없는 어댑터입니다.')
        import claude_adapter
        print(compact(claude_adapter.session_cwd(args[1])))
    elif action == 'sync-codex':
        import codex_adapter
        print(compact(sync_codex(args[1:], codex_adapter.live_sessions(args[0]))))
    elif action == 'sync-claude':
        print(compact(sync_claude(args)))
    elif action == 'agent-profile':
        import inventory
        print(compact(inventory.collect(*args[:5])))
    elif action == 'shells':
        print(compact(shells(json.loads(args[0]))))
    elif action == 'process-list':
        print(compact(process_action(*args)))
    elif action == 'process-stop':
        process_action(args[0], args[1], stop=args[2:])
    else:
        raise ValueError('Unknown command: ' + action)


if __name__ == '__main__':
    try:
        main(sys.argv[1:])
    except (ValueError, OSError, RuntimeError, subprocess.SubprocessError) as error:
        print(str(error), file=sys.stderr)
        # A monitoring hook must never interrupt the agent's own session.
        sys.exit(0 if sys.argv[1:2] == ['hook'] else 1)
