"""An agent's inventory: the shells it is running now and the commands it ran last.

Running shells come from the process tree under the agent (processes.py). Recent
commands come from the agent's own session log: Claude Code's Bash tool calls in
its transcript, Codex's exec_command calls in the rollout named by thread/read.
Everything is read-only and best effort; a part that cannot be read is reported
as an error next to the parts that could.
"""
import json
import os
from pathlib import Path
import re
import shlex

COMMAND_LIMIT = 15
TAIL_BYTES = 4 * 1024 * 1024

# Claude Code runs each Bash call as `zsh -c 'source <snapshot> … && eval '<command>' …'`.
_CLAUDE_EVAL = re.compile(r"""\beval '((?:[^']|'\\'')*)'""")
_INTERNAL_FLAGS = ('daemon', '--bg-pty-host', 'bg-pty-host', 'bg-spare', 'app-server', 'code-mode-host')

# Ordered: the first family whose program appears in the command names the item.
KINDS = [
    ('node', {'node', 'npm', 'npx', 'pnpm', 'yarn', 'bun', 'bunx', 'deno', 'tsx', 'ts-node', 'vite', 'next', 'playwright'}),
    ('python', {'python', 'python3', 'pip', 'pip3', 'uv', 'uvx', 'poetry', 'pytest', 'django-admin', 'uvicorn', 'gunicorn'}),
    ('java', {'java', 'gradle', 'gradlew', './gradlew', 'mvn', 'mvnw', './mvnw', 'kotlin', 'sbt'}),
    ('container', {'docker', 'docker-compose', 'podman', 'kubectl', 'helm'}),
    ('git', {'git', 'gh'}),
    ('build', {'make', 'cargo', 'go', 'cmake', 'swift', 'xcodebuild'}),
    ('search', {'rg', 'grep', 'find', 'fd', 'ls', 'cat', 'head', 'tail', 'sed', 'awk', 'wc', 'jq'}),
]
_ASSIGNMENT = re.compile(r'[A-Za-z_][A-Za-z0-9_]*=')
_SEPARATORS = {'&&', '||', ';', '|', '&'}


def unwrap(command):
    """The command a person typed, without Claude Code's shell wrapper."""
    found = _CLAUDE_EVAL.search(command or '')
    return found.group(1).replace("'\\''", "'") if found else (command or '')


def internal(command):
    """Helpers the agent CLI keeps for itself, not work it was asked to do."""
    try:
        words = shlex.split(command or '')
    except ValueError:
        words = (command or '').split()
    if not words:
        return False
    program = os.path.basename(words[0]).lower()
    if program == 'caffeinate':
        return True
    if program.startswith(('claude', 'codex')):
        return any(flag in word for word in words[1:3] for flag in _INTERNAL_FLAGS)
    return False


def _words(command):
    """Program words of a shell line: skip `cd …`, variable assignments and separators."""
    first = (command or '').strip().splitlines()[0] if (command or '').strip() else ''
    try:
        lexer = shlex.shlex(first, posix=True, punctuation_chars=True)
        lexer.whitespace_split = True
        tokens = list(lexer)
    except ValueError:
        tokens = first.split()
    commands, current = [], []
    for token in tokens:
        if token in _SEPARATORS or set(token) <= set('&|;'):
            if current:
                commands.append(current)
            current = []
            continue
        if not current and _ASSIGNMENT.match(token):
            continue
        current.append(token)
    if current:
        commands.append(current)
    return [c for c in commands if c and c[0] not in ('cd', 'pushd', 'export', 'set', 'source', '.', 'echo', 'true')]


def describe(command):
    """A short name and a family for one command line."""
    text = unwrap(command).strip()
    groups = _words(text)
    if not groups:
        return {'label': text.splitlines()[0][:80] if text else '', 'kind': 'shell'}
    words = groups[0]
    program = os.path.basename(words[0])
    kind = 'shell'
    for family, programs in KINDS:
        if words[0] in programs or program.lower() in programs:
            kind = family
            break
    else:
        if program.endswith(('.sh', '.bash', '.zsh')) or program in ('bash', 'sh', 'zsh'):
            kind = 'script'
    # Keep the words that say what runs: `npm run dev`, `python3 manage.py runserver`.
    args = [w for w in words[1:] if not w.startswith('-')][:2]
    shown = [program] + [os.path.basename(w.rstrip('/')) or w if '/' in w else w for w in args]
    label = ' '.join(shown)
    if len(groups) > 1:
        label += ' …'
    return {'label': label[:80], 'kind': kind}


def running(processes):
    """Owned processes as inventory items, the agent's own helpers set apart."""
    items = []
    for row in processes:
        command = unwrap(row.get('command', ''))
        item = {**row, 'shown': command, **describe(command), 'internal': internal(row.get('command', ''))}
        items.append(item)
    # A shell wrapper and the program it started describe one job: keep the outermost.
    by_pid = {item['pid']: item for item in items}
    for item in items:
        parent = by_pid.get(item.get('parent'))
        if parent and not parent['internal'] and parent['shown'] != parent.get('command') and not item['internal']:
            item['nested'] = True
    return items


def _tail(path):
    try:
        with open(path, 'rb') as stream:
            size = stream.seek(0, os.SEEK_END)
            stream.seek(max(0, size - TAIL_BYTES))
            data = stream.read(TAIL_BYTES)
    except (OSError, TypeError):
        return []
    lines = data.splitlines()
    return lines[1:] if size > TAIL_BYTES else lines


def claude_commands(path):
    """Recent Bash calls of the main Claude Code thread, newest first."""
    calls, results = [], {}
    for line in _tail(path):
        if b'"tool_use"' not in line and b'"tool_result"' not in line:
            continue
        try:
            event = json.loads(line)
            content = event['message']['content']
        except (ValueError, TypeError, KeyError, RecursionError):
            continue
        if not isinstance(content, list) or event.get('isSidechain'):
            continue
        for block in content:
            if not isinstance(block, dict):
                continue
            if event.get('type') == 'assistant' and block.get('type') == 'tool_use' and block.get('name') == 'Bash':
                given = block.get('input') or {}
                command = given.get('command')
                if isinstance(command, str) and command.strip():
                    calls.append({'id': block.get('id'), 'command': command[:2000],
                                  'description': str(given.get('description') or '')[:200],
                                  'background': given.get('run_in_background') is True,
                                  'at': event.get('timestamp')})
            elif event.get('type') == 'user' and block.get('type') == 'tool_result':
                results[block.get('tool_use_id')] = 'error' if block.get('is_error') else 'ok'
    out = []
    seen = set()
    for call in reversed(calls):
        if call['id'] in seen:
            continue
        seen.add(call['id'])
        status = results.get(call['id'], 'running')
        if call['background'] and status == 'ok':
            status = 'background'
        out.append({**describe(call['command']), 'command': call['command'], 'description': call['description'],
                    'status': status, 'at': call['at']})
        if len(out) >= COMMAND_LIMIT:
            break
    return out


_CODEX_CMD = re.compile(r'exec_command\(\{\s*cmd\s*:\s*(`(?:[^`\\]|\\.)*`|"(?:[^"\\]|\\.)*"|\'(?:[^\'\\]|\\.)*\')')
_EXIT = re.compile(r'(?:exit(?:ed with)? code|Exit code:?)\s*(-?\d+)', re.I)


def _codex_call(payload):
    """The shell command of one Codex tool call, in either the direct or the scripted form."""
    name, kind = payload.get('name'), payload.get('type')
    if kind == 'function_call' and name in ('exec_command', 'shell', 'shell_command', 'local_shell'):
        try:
            args = json.loads(payload.get('arguments') or '{}')
        except ValueError:
            return None
        command = args.get('cmd') or args.get('command')
        if isinstance(command, list):
            command = command[-1] if command[:2] in (['bash', '-lc'], ['zsh', '-lc'], ['sh', '-c']) else ' '.join(command)
        return command if isinstance(command, str) else None
    if kind == 'custom_tool_call' and name == 'exec':
        found = _CODEX_CMD.search(payload.get('input') or '')
        if found:
            literal = found.group(1)
            return literal[1:-1].replace('\\`', '`').replace('\\"', '"').replace("\\'", "'")
    return None


def codex_commands(lines):
    """Recent shell commands of a Codex thread's rollout lines, newest first."""
    calls, results = [], {}
    for line in lines or []:
        if b'call' not in line:
            continue
        try:
            event = json.loads(line)
            payload = event['payload']
        except (ValueError, TypeError, KeyError, RecursionError):
            continue
        if event.get('type') != 'response_item' or not isinstance(payload, dict):
            continue
        if payload.get('type') in ('function_call_output', 'custom_tool_call_output'):
            output = payload.get('output')
            text = output if isinstance(output, str) else json.dumps(output, ensure_ascii=False)
            code = _EXIT.search(text or '')
            results[payload.get('call_id')] = 'ok' if not code or code.group(1) == '0' else 'error'
            continue
        command = _codex_call(payload)
        if command and command.strip():
            calls.append({'id': payload.get('call_id'), 'command': command[:2000], 'at': event.get('timestamp')})
    out = []
    for call in reversed(calls[-COMMAND_LIMIT:]):
        out.append({**describe(call['command']), 'command': call['command'], 'description': '',
                    'status': results.get(call['id'], 'running'), 'at': call['at']})
    return out


def collect(address, program, adapter, session, executable=''):
    """Everything the profile window shows, each part read on its own."""
    import socket
    result = {'machine': socket.gethostname(), 'processes': [], 'commands': [], 'errors': {}}
    if re.fullmatch(r't[0-9a-z]+', address or '') and program:
        try:
            import bridge
            import processes
            terminal = bridge.terminal_for(address)
            if terminal.get('address') == address:
                result['processes'] = running(processes.owned_processes(terminal, program))
        except Exception as error:  # noqa: BLE001 - one unreadable part must not hide the others.
            result['errors']['processes'] = str(error)[:200] or '프로세스를 읽을 수 없습니다.'
    if session:
        try:
            if adapter == 'claude':
                import claude_adapter
                project = claude_adapter._find_project(claude_adapter._read_state(claude_adapter._state_path(session)), session)
                if project is not None:
                    result['commands'] = claude_commands(Path(project) / (session + '.jsonl'))
            elif adapter == 'codex':
                import codex_adapter
                result['commands'] = codex_commands(codex_adapter.rollout_lines(session, executable or 'codex'))
        except Exception as error:  # noqa: BLE001
            result['errors']['commands'] = str(error)[:200] or '명령 기록을 읽을 수 없습니다.'
    return result
