"""Read Claude Code's session-scoped public transcript and lifecycle hooks."""

import json
import os
import re
import tempfile
import time
from collections import deque
from pathlib import Path
from typing import Optional

from public_text import display
from reply_state import asks_for_reply, excerpt

HOOK_EVENTS = ['SessionStart', 'SubagentStart', 'SubagentStop', 'PostToolUse', 'PreToolUse',
               'PostToolUseFailure', 'PermissionRequest', 'UserPromptSubmit', 'Stop', 'StopFailure']
_INTERACTIVE = ('AskUserQuestion', 'ExitPlanMode')
_IDENTIFIER = re.compile(r'[A-Za-z0-9][A-Za-z0-9_-]{0,191}')
_TRANSCRIPT_CONTEXT = re.compile(
    r'<(system-reminder|local-command-(?:stdout|stderr|caveat))>.*?(?:</\1>|\Z)', re.DOTALL)
_MAX_DETAIL = 80


def _id(value):
    return value if isinstance(value, str) and _IDENTIFIER.fullmatch(value) else None


def _text(value, limit=4000):
    if not isinstance(value, str):
        return ''
    return ' '.join(''.join(c if c.isprintable() else ' ' for c in value[:limit]).split())


def _state_path(session):
    home = Path(os.environ.get('HERDR_APP_HOME', '~/.config/herdr-app')).expanduser()
    return home / 'data' / 'agent-browser' / 'claude' / (session + '.json')


def _read_state(path):
    try:
        with path.open(encoding='utf8') as stream:
            return json.load(stream)
    except FileNotFoundError:
        return {'agents': {}}


def _project(event, session):
    value = event.get('transcript_path')
    if isinstance(value, str) and value and '\x00' not in value:
        path = Path.home() / value[2:] if value.startswith('~/') else Path(value)
        if (path.is_absolute() and path.name == session + '.jsonl'
                and path.parent.parent.name == 'projects' and '..' not in path.parts):
            return str(path.parent)
    return None


def _event_fields(event, session):
    name = event['hook_event_name']
    agent = _id(event.get('agent_id'))
    if name == 'UserPromptSubmit':
        return agent or session, {'status': 'working'}
    if name in ('Stop', 'StopFailure'):
        return agent or session, {'status': 'done' if name == 'Stop' else 'error'}
    if name in ('SubagentStart', 'SubagentStop'):
        fields = {'kind': _text(event.get('agent_type'), 160),
                  'status': 'working' if name == 'SubagentStart' else 'done'}
        if name == 'SubagentStop':
            fields['final'] = _text(event.get('last_assistant_message'))
        return agent, fields

    tool = event.get('tool_name')
    if name == 'PermissionRequest' or (name == 'PreToolUse' and tool in _INTERACTIVE):
        if _text(tool, 160):
            return agent or session, {'request': _text(tool, 160)}
        return None, {}
    if (name == 'PostToolUseFailure' and _text(tool, 160)) or (name == 'PostToolUse' and tool in _INTERACTIVE):
        return agent or session, {'answered': tool}
    args = event.get('tool_input')
    if not isinstance(args, dict):
        return None, {}
    if name != 'PostToolUse':
        return None, {}
    if tool == 'SubagentHandback':
        return agent, {'report': _text(args.get('message'))}
    response = event.get('tool_response')
    if tool not in ('Agent', 'Task') or not isinstance(response, dict):
        return None, {}
    child = _id(response.get('agentId'))
    if response.get('status') not in ('async_launched', 'completed') or not child or child in (agent, session):
        return None, {}
    status = 'done' if response['status'] == 'completed' else 'working'
    fields = {'parent': agent or session, 'task': _text(args.get('description'), 240),
              'kind': _text(args.get('subagent_type'), 160), 'status': status}
    if status == 'done' and isinstance(response.get('content'), list):
        fields['result'] = _text(' '.join(_text(b.get('text')) for b in response['content']
                                          if isinstance(b, dict) and b.get('type') == 'text'))
    return child, fields


def _merge(agent, fields, event, path, actor):
    # prompt_id identifies a resumed turn. Within one turn a delayed launch
    # acknowledgement or repeated start must not reopen a finished worker.
    turns = agent.setdefault('turns', [])
    prompt = _id(event.get('prompt_id'))
    new_turn = prompt and (not turns or prompt != turns[-1])
    if new_turn:
        if prompt in turns:
            return
        for key in ('status', 'pending', 'reply'):
            agent.pop(key, None)
        turns.append(prompt)

    name = event['hook_event_name']
    session = event['session_id']
    request = fields.pop('request', None)
    answered = fields.pop('answered', None)
    if agent.get('status') in ('done', 'error') and name != 'UserPromptSubmit':
        if request or answered:
            return
        if fields.get('status') == 'working':
            fields.pop('status')
    finished = fields.get('status') in ('done', 'error')
    if name == 'Stop' and actor is None:
        final = event.get('last_assistant_message')
        if isinstance(final, str):
            agent['reply'] = asks_for_reply(final)
        else:
            _, agent['reply'] = _reply_state(path, session, actor, agent)
    elif finished or name == 'UserPromptSubmit' or request:
        agent.pop('reply', None)
    if new_turn or finished or name == 'UserPromptSubmit' or request or answered:
        # The transcript can still end with a preceding turn at hook time.
        agent['offset'] = path.stat().st_size if path and path.is_file() else 0
    if name == 'UserPromptSubmit' and actor is None:
        agent['promptOffset'] = agent['offset']
        agent['turnAt'] = int(time.time() * 1000)
    if finished or name == 'UserPromptSubmit':
        agent.pop('pending', None)
    if request or answered:
        pending = agent.setdefault('pending', {})
        call = _id(event.get('tool_use_id'))
        if request:
            if not call:
                call = _matching_call(path, session, actor, request, event.get('tool_input'))
            if call or request not in pending.values():
                pending[call or '?' + request] = request
        else:
            pending.pop(call, None)
            pending.pop('?' + answered, None)
        agent.setdefault('status', 'working')
    if actor and (request or fields.get('status') == 'working'):
        agent['activeAt'] = time.time_ns()
    agent.update((k, v) for k, v in fields.items() if v)


def _lock(stream):
    """Serialize parallel hooks. The lock ends when the stream closes."""
    try:
        import fcntl
    except ImportError:
        import msvcrt
        for _ in range(3):
            try:
                # Waits up to ten seconds per attempt for another hook to finish.
                return msvcrt.locking(stream.fileno(), msvcrt.LK_LOCK, 1)
            except OSError:
                continue
        raise OSError('세션 상태 파일이 사용 중입니다.')
    fcntl.flock(stream, fcntl.LOCK_EX)


def record(event: dict):
    """Persist only the documented fields needed to identify and display work."""
    if not isinstance(event, dict) or event.get('hook_event_name') not in HOOK_EVENTS:
        return
    session = _id(event.get('session_id'))
    if not session:
        return
    project = _project(event, session)
    agent, fields = None, {}
    if event['hook_event_name'] != 'SessionStart':
        agent, fields = _event_fields(event, session)
        if (not agent or (event.get('agent_id') is not None and
                          (not _id(event['agent_id']) or event['agent_id'] == session))):
            return
    elif not project:
        return

    path = _state_path(session)
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    lock = os.open(path.with_suffix('.lock'), os.O_WRONLY | os.O_CREAT, 0o600)
    with os.fdopen(lock, 'w') as stream:
        _lock(stream)
        state = _read_state(path)
        if project:
            state['project'] = project
        if agent:
            actor = None if agent == session else agent
            if event['hook_event_name'] == 'PostToolUseFailure':
                existing = state['agents'].get(actor, {}) if actor else state.get('root', {})
                if fields.get('answered') not in existing.get('pending', {}).values():
                    return
            entry = state['agents'].setdefault(actor, {}) if actor else state.setdefault('root', {})
            transcript = None
            if state.get('project'):
                directory = Path(state['project'])
                if not actor:
                    transcript = directory / (session + '.jsonl')
                else:
                    transcript = next((p for a, p in _transcripts(directory, session) if a == actor), None)
            _merge(entry, fields, event, transcript, actor)
        # Readers always see a complete snapshot, including during parallel hooks.
        with tempfile.NamedTemporaryFile('w', dir=path.parent, delete=False, encoding='utf8') as tmp:
            json.dump(state, tmp, ensure_ascii=False)
        try:
            # Windows can only rename a closed file.
            os.replace(tmp.name, path)
        finally:
            Path(tmp.name).unlink(missing_ok=True)


def _find_project(state, session):
    if state.get('project'):
        return Path(state['project'])
    config = Path(os.environ.get('CLAUDE_CONFIG_DIR', '~/.claude')).expanduser()
    projects = config / 'projects'
    try:
        matches = [p for p in projects.iterdir() if not p.is_symlink() and
                   ((p / session).is_dir() or (p / (session + '.jsonl')).is_file())]
    except OSError:
        return None
    return matches[0] if len(matches) == 1 else None


def _metadata(path):
    meta = path.with_suffix('.meta.json')
    if not meta.is_symlink() and meta.is_file():
        try:
            with meta.open('rb') as stream:
                value = json.loads(stream.read(65536))
                if isinstance(value, dict):
                    value['mtime'] = os.fstat(stream.fileno()).st_mtime_ns
                    return value
        except (OSError, ValueError):
            pass
    return {}


def _rows(path, session, agent, head=False, minimum=0, metadata=None):
    """Read a bounded window, allowing incomplete last lines and large tool results."""
    if not path or path.is_symlink() or not path.is_file():
        return
    try:
        with path.open('rb') as stream:
            size = stream.seek(0, os.SEEK_END)
            limit = 65536 if head else 1024 * 1024
            offset = 0 if head else max(minimum, size - limit)
            stream.seek(offset)
            data = stream.read(limit)
        if offset > minimum:
            first, sep, data = data.partition(b'\n')
            offset += len(first) + len(sep)
    except OSError:
        return
    for line in data.splitlines(keepends=True):
        start = offset
        offset += len(line)
        try:
            row = json.loads(line)
        except (ValueError, RecursionError):
            continue
        if (not isinstance(row, dict) or row.get('sessionId') != session
                or row.get('agentId') != agent or row.get('isMeta') or row.get('isCompactSummary')
                or (agent is None and row.get('isSidechain'))):
            continue
        role = row.get('type')
        message = row.get('message')
        if role not in ('user', 'assistant') or not isinstance(message, dict) or message.get('role') != role:
            continue
        blocks = message.get('content')
        if isinstance(blocks, str):
            blocks = [{'type': 'text', 'text': blocks}]
        if not isinstance(blocks, list):
            continue
        if metadata is not None and role == 'user':
            metadata.update(cwd=row.get('cwd'), branch=row.get('gitBranch'))
        yield start, role, message, [b for b in blocks if isinstance(b, dict)]


def _messages(path, session, agent, head=False, metadata=None):
    for _, role, _, blocks in _rows(path, session, agent, head, metadata=metadata):
        for block in blocks:
            if block.get('type') == 'text':
                raw = block.get('text')
                if role == 'user' and isinstance(raw, str):
                    raw = _TRANSCRIPT_CONTEXT.sub('', raw)
                body = _text(raw)
                if body:
                    yield role, body
            elif role == 'assistant' and block.get('type') == 'tool_use':
                name = _text(block.get('name'), 160)
                if name == 'SubagentHandback' and isinstance(block.get('input'), dict):
                    body = _text(block['input'].get('message'))
                    if body:
                        yield 'assistant', body
                elif name:
                    yield 'tool', name


def _config_dir():
    return Path(os.environ.get('CLAUDE_CONFIG_DIR') or '~/.claude').expanduser()


def _alive(pid, started=None):
    """Whether pid is running, and when Claude Code noted its start, is still that process."""
    if os.name == 'nt':
        from processes import windows_start
        return windows_start(pid) is not None
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        pass
    # Claude Code notes the start as `ps -o lstart` prints it in UTC. Any other form isn't compared.
    if not isinstance(started, str) or not re.fullmatch(r'[A-Z][a-z]{2} [A-Z][a-z]{2} +\d+ [\d:]{8} \d{4}', started.strip()):
        return True
    # A file left by a crash or a reboot can name a pid that now belongs to something else.
    import subprocess
    try:
        found = subprocess.run(['ps', '-o', 'lstart=', '-p', str(pid)], capture_output=True, text=True,
                               timeout=3, env={**os.environ, 'LC_ALL': 'C', 'TZ': 'UTC'}).stdout
    except (OSError, subprocess.SubprocessError):
        return True
    return ' '.join(found.split()) == ' '.join(started.split())


def running_sessions():
    """Sessions a live Claude Code process reports in its own registry, mapped to its pid."""
    running = {}
    try:
        files = list((_config_dir() / 'sessions').glob('*.json'))
    except OSError:
        return running
    for path in files:
        try:
            with path.open(encoding='utf-8') as stream:
                data = json.load(stream)
            pid, session = data.get('pid'), _id(data.get('sessionId'))
            if (type(pid) is int and pid > 0 and path.stem == str(pid) and session
                    and _alive(pid, data.get('procStart'))):
                running[session] = pid
        except (OSError, ValueError, AttributeError):
            continue
    return running


def _title(path):
    """The session's title: the newest one a person gave, else the newest automatic one."""
    titles = {}
    try:
        with path.open('rb') as stream:
            size = stream.seek(0, os.SEEK_END)
            stream.seek(0)
            data = stream.read(65536)
            if size > 65536:
                # Claude Code renames a session as it goes: the newest title is near the end.
                stream.seek(max(65536, size - 262144))
                data += b'\n' + stream.read()
    except OSError:
        return None
    for line in data.splitlines():
        if b'"ai-title"' not in line and b'"custom-title"' not in line:
            continue
        try:
            row = json.loads(line)
        except (ValueError, RecursionError):
            continue
        if isinstance(row, dict) and row.get('type') in ('custom-title', 'ai-title'):
            value = row.get('customTitle') if row['type'] == 'custom-title' else row.get('aiTitle')
            if isinstance(value, str) and value.strip():
                titles[row['type']] = value
    # Claude Code keeps naming the session after a /rename: the name a person gave wins.
    return titles.get('custom-title') or titles.get('ai-title')


def _transcript_files():
    """Every parent transcript Claude Code keeps, newest first, with or without this mod's hooks."""
    from session_history import SESSION_ID
    found = {}
    try:
        projects = [p for p in (_config_dir() / 'projects').iterdir() if p.is_dir() and not p.is_symlink()]
    except OSError:
        projects = []
    for project in projects:
        try:
            for path in project.glob('*.jsonl'):
                if SESSION_ID.fullmatch(path.stem) and not path.is_symlink() and path.is_file():
                    found[path.stem] = path
        except OSError:
            continue
    # Sessions recorded by the hooks under another CLAUDE_CONFIG_DIR are still listed.
    for path in _state_path('').parent.glob('*.json'):
        if path.stem in found or not SESSION_ID.fullmatch(path.stem) or path.is_symlink():
            continue
        try:
            project = Path(_read_state(path)['project'])
            transcript = project / (path.stem + '.jsonl')
            if (project.is_absolute() and project.parent.name == 'projects' and not project.is_symlink()
                    and transcript.is_file() and not transcript.is_symlink()):
                found[path.stem] = transcript
        except (ValueError, OSError, KeyError, TypeError):
            continue
    files = []
    for session, path in found.items():
        try:
            files.append((path.stat().st_mtime, session, path))
        except OSError:
            continue
    files.sort(reverse=True)
    return files


def session_cwd(session):
    """The folder a session was started in, which `claude --resume` needs to find it,
    and whether a live Claude Code process already holds the session."""
    if not _id(session):
        raise ValueError('세션 ID가 올바르지 않습니다.')
    project = _find_project(_read_state(_state_path(session)), session)
    if not project:
        raise ValueError('Claude Code 세션 기록을 찾을 수 없습니다.')
    meta = {}
    for role, _ in _messages(project / (session + '.jsonl'), session, None, True, meta):
        if role == 'user' and isinstance(meta.get('cwd'), str) and os.path.isabs(meta['cwd']):
            return {'cwd': meta['cwd'] if os.path.isdir(meta['cwd']) else None,
                    'active': session in running_sessions()}
    return {'cwd': None, 'active': session in running_sessions()}


def history(cursor):
    """Browse Claude Code's parent sessions, including ones started by hand outside this mod."""
    from session_history import PAGE_SIZE, entry
    offset = int(cursor or '0')
    if offset < 0:
        raise ValueError('잘못된 페이지입니다.')
    files = _transcript_files()
    running = running_sessions()
    sessions = []
    for updated, session, transcript in files[offset:offset + PAGE_SIZE]:
        try:
            meta = {}
            # Slash commands and their output come first in the transcript, before the real request.
            # The folder and branch are the first prompt's: where the session started, where it resumes.
            first, prompt = None, ''
            for role, body in _messages(transcript, session, None, True, meta):
                if role != 'user':
                    continue
                if first is None:
                    first, prompt = dict(meta), body
                if not body.startswith('<'):
                    prompt = body
                    break
            if not prompt:
                continue
            row = entry(session, first.get('cwd'), updated, prompt, first.get('branch'),
                        title=_title(transcript), active=session in running)
            if row:
                sessions.append(row)
        except (ValueError, OSError, KeyError, TypeError):
            continue
    end = offset + PAGE_SIZE
    return {'sessions': sessions, 'cursor': str(end) if end < len(files) else None}


def _matching_call(path, session, agent, tool, args):
    # PermissionRequest omits tool_use_id. Only bind it to a matching open call.
    matches = {}
    for _, role, _, blocks in _rows(path, session, agent):
        for b in blocks:
            if (role == 'assistant' and b.get('type') == 'tool_use'
                    and b.get('name') == tool and b.get('input') == args):
                call = _id(b.get('id'))
                if call:
                    matches[call] = True
            elif role == 'user' and b.get('type') == 'tool_result':
                matches.pop(_id(b.get('tool_use_id')), None)
    return next(reversed(matches), None)


def _reply_state(path, session, actor, entry):
    pending = dict(entry.get('pending', {}))
    reply = entry.get('reply', False)
    offset = entry.get('offset', 0)
    names = {}
    for start, role, message, blocks in _rows(path, session, actor, minimum=0 if pending else offset):
        current = start >= offset
        public = []
        for block in blocks:
            kind = block.get('type')
            if role == 'assistant' and kind == 'tool_use':
                call, name = _id(block.get('id')), block.get('name')
                if call and isinstance(name, str):
                    names[call] = name
                    if current and name in _INTERACTIVE:
                        pending[call] = name
                if current:
                    reply = False
            elif role == 'user' and kind == 'tool_result':
                call = _id(block.get('tool_use_id'))
                pending.pop(call, None)
                if current and call in names:
                    pending.pop('?' + names[call], None)
            elif current and kind == 'text' and isinstance(block.get('text'), str):
                public.append(block['text'])
        if role == 'user' and _TRANSCRIPT_CONTEXT.sub('', ' '.join(public)).strip():
            pending.clear()
            reply = False
        elif role == 'assistant' and public:
            if message.get('stop_reason') == 'end_turn':
                pending.clear()
                reply = actor is None and asks_for_reply('\n'.join(public))
            else:
                reply = False
    return pending, reply


def _preview(path, session, entry, pending, reply):
    preview = {}
    questions = {}
    # Do not persist prompt text or tool arguments in the hook state. Only
    # inspect the bounded public transcript of the connected parent.
    for start, role, message, blocks in _rows(path, session, None):
        public = ' '.join(b['text'] for b in blocks if b.get('type') == 'text' and isinstance(b.get('text'), str))
        if role == 'user':
            task = display(_TRANSCRIPT_CONTEXT.sub('', public), 160)
            if task:
                preview = {'task': task}
                questions.clear()
            continue
        if start < entry.get('promptOffset', 0):
            preview.clear()
            continue
        for block in blocks:
            if block.get('type') != 'tool_use':
                continue
            tool = display(block.get('name'), 80)
            preview['activity'] = '도구 · ' + tool
            preview.pop('result', None)
            args = block.get('input')
            if tool == 'AskUserQuestion' and isinstance(args, dict) and isinstance(args.get('questions'), list):
                for q in args['questions']:
                    if isinstance(q, dict) and display(q.get('question')):
                        questions[_id(block.get('id'))] = display(q['question'], 200)
                        break
        if public:
            if message.get('stop_reason') == 'end_turn':
                preview.pop('update', None)
                preview['result'] = excerpt(public, question=reply)
            else:
                preview['update'] = display(public, 200)
    if pending:
        call = next(iter(pending))
        tool = display(pending[call], 80)
        preview.pop('result', None)
        if tool == 'AskUserQuestion':
            preview.update(wait='input', reason=questions.get(call, '질문에 대한 답변이 필요합니다.'))
        else:
            preview.update(wait='approval', reason='작업 계획 검토' if tool == 'ExitPlanMode' else tool + ' 사용 승인')
    elif reply:
        preview.update(wait='input', reason=preview.pop('result', ''))
    elif entry.get('turnAt') and entry.get('status') == 'working' and not preview.get('result'):
        preview['turnAt'] = entry['turnAt']
    return preview


def _transcripts(project, session):
    session_dir = project / session
    subagents = session_dir / 'subagents'
    if session_dir.is_symlink() or subagents.is_symlink():
        return
    # Workflow agents can have an extra directory under subagents/.
    for path in sorted(subagents.rglob('agent-*.jsonl')):
        agent = _id(path.stem[6:])
        if agent and agent != session and not path.is_symlink() and path.is_file():
            yield agent, path


def _root_tokens(path, session):
    # The tail used by _rows is not a cumulative total. Only scan for usage
    # when requested, and count the final update for each assistant message.
    if not path or path.is_symlink() or not path.is_file():
        return None
    messages = {}
    try:
        with path.open('rb') as stream:
            for line in stream:
                if b'"usage"' not in line:
                    continue
                try:
                    row = json.loads(line)
                except (ValueError, RecursionError):
                    continue
                if (not isinstance(row, dict) or row.get('sessionId') != session or row.get('agentId')
                        or row.get('isSidechain') or row.get('isMeta') or row.get('isCompactSummary')
                        or row.get('type') != 'assistant'):
                    continue
                message = row.get('message')
                if not isinstance(message, dict) or message.get('role') != 'assistant':
                    continue
                ident, usage = message.get('id'), message.get('usage')
                if not isinstance(ident, str) or not ident or not isinstance(usage, dict):
                    continue
                counts = (usage.get('input_tokens'), usage.get('output_tokens'),
                          usage.get('cache_creation_input_tokens', 0), usage.get('cache_read_input_tokens', 0))
                if all(type(n) is int and n >= 0 for n in counts):
                    messages[ident] = sum(counts)
    except OSError:
        return None
    return sum(messages.values()) if messages else None


def _root_model(path):
    """The model and effort of the session's latest reply, from the end of its transcript."""
    try:
        with open(path, 'rb') as stream:
            size = stream.seek(0, os.SEEK_END)
            stream.seek(max(0, size - 1024 * 1024))
            lines = stream.read(1024 * 1024).splitlines()
    except (OSError, TypeError):
        return None
    for line in reversed(lines):
        if b'"assistant"' not in line or b'"model"' not in line:
            continue
        try:
            event = json.loads(line)
            if event.get('type') != 'assistant' or event.get('isSidechain'):
                continue
            ident = event['message'].get('model')
        except (ValueError, TypeError, KeyError, AttributeError, RecursionError):
            continue
        # Claude Code labels its own local notices "<synthetic>"; they name no model.
        if isinstance(ident, str) and ident and not ident.startswith('<'):
            model = {'id': ident[:80]}
            effort = event.get('effort')
            if isinstance(effort, str) and effort:
                model['effort'] = effort[:20]
            return model
    return None


def snapshot(session: str, detail: Optional[str] = None, usage=True) -> dict:
    """Return children for this session and public activity for the selected id."""
    result = {'nodes': [], 'detail': []}
    if not _id(session):
        return result
    state = _read_state(_state_path(session))
    project = _find_project(state, session)
    agents = state['agents']
    paths = {}
    if project is not None:
        for agent, path in _transcripts(project, session):
            paths[agent] = path
            entry = agents.setdefault(agent, {})
            meta = _metadata(path)
            task = _text(meta.get('description'), 240)
            if not task and not entry.get('task'):
                task = next((v[:240] for role, v in _messages(path, session, agent, True)
                             if role == 'user'), '')
            if task:
                entry['task'] = task
            entry['parent'] = _id(meta.get('parentAgentId')) or entry.get('parent') or session
            entry['kind'] = _text(meta.get('agentType'), 160) or entry.get('kind')
            if meta.get('finished') is True and meta['mtime'] >= entry.get('activeAt', 0):
                entry['status'] = 'done'

    root_path = project / (session + '.jsonl') if project else None
    if usage and not detail:
        total = _root_tokens(root_path, session)
        if total is not None:
            result['totalTokens'] = total
    root = state.get('root', {})
    pending, reply = _reply_state(root_path, session, None, root)
    if pending or reply:
        result['rootStatus'] = 'blocked'
    if not detail:
        model = _root_model(root_path) if root_path else None
        if model:
            result['model'] = model
        preview = _preview(root_path, session, root, pending, reply)
        if preview:
            result['preview'] = preview
        if root_path:
            # The terminal header's file navigator: the latest files this session wrote, cheaply.
            from inventory import claude_files
            result['files'] = [{k: f[k] for k in ('path', 'action', 'created', 'exists')}
                               for f in claude_files(root_path, limit=20)]
    for agent, entry in agents.items():
        status = entry.get('status', 'unknown')
        if status not in ('done', 'error') and any(_reply_state(paths.get(agent), session, agent, entry)):
            status = 'blocked'
        result['nodes'].append({'id': agent, 'parent': entry.get('parent', session),
                                'title': entry.get('task') or entry.get('kind') or agent,
                                'status': status})
    if not detail or (detail != session and detail not in agents):
        return result
    entry = agents.get(detail, {})
    path = paths.get(detail)
    if detail == session:
        path = root_path
    messages = deque(maxlen=_MAX_DETAIL)
    if path:
        agent = None if detail == session else detail
        messages.extend(_messages(path, session, agent))
    for key in ('report', 'result', 'final'):
        body = entry.get(key)
        if body and ('assistant', body) not in messages:
            messages.append(('assistant', body))
    labels = {'user': '요청', 'assistant': 'Claude', 'tool': '도구'}
    if entry.get('task'):
        result['detail'].append('작업 · ' + entry['task'])
    result['detail'].extend(f'{labels[role]} · {body}' for role, body in messages)
    return result
