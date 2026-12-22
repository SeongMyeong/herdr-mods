#!/usr/bin/env python3
"""Agent Conflicts: files more than one agent changed recently (Python 3.9+).

Agent Browser runs it once it finds this folder:
  conflicts.py check '[["t1", "claude", "<session>", "<executable>"], ...]'
  -> {"conflicts": [{"path": ..., "agents": [{"address", "action", "at"}, ...]}, ...]}, newest first
"""

from datetime import datetime, timezone
import json
import os
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'agent-browser'))
import inventory  # noqa: E402 - the changed files Agent Browser already reads for its profile.

# Edits older than this no longer collide: one agent finished long before the other started.
WINDOW_SECONDS = 12 * 3600
AGENT_LIMIT = 24


def _time(value):
    try:
        moment = datetime.fromisoformat(str(value).replace('Z', '+00:00'))
    except ValueError:
        return None
    return moment if moment.tzinfo else moment.replace(tzinfo=timezone.utc)


def session_files(adapter, session, executable=''):
    """The files one session changed, newest first, as the profile lists them."""
    if adapter == 'claude':
        import claude_adapter
        project = claude_adapter._find_project(claude_adapter._read_state(claude_adapter._state_path(session)), session)
        return inventory.claude_files(Path(project) / (session + '.jsonl')) if project is not None else []
    if adapter == 'codex':
        import codex_adapter
        return inventory.codex_files(codex_adapter.rollout_lines(session, executable or 'codex'))
    return []


def conflicts(agents, now=None, read=session_files):
    now = now or datetime.now(timezone.utc)
    touched = {}
    for entry in agents[:AGENT_LIMIT]:
        if not isinstance(entry, list) or len(entry) < 3:
            continue
        address, adapter, session = entry[:3]
        executable = entry[3] if len(entry) > 3 else ''
        if not all(isinstance(v, str) and v for v in (address, adapter, session)):
            continue
        try:
            files = read(adapter, session, executable)
        except Exception:  # noqa: BLE001 - one unreadable session must not hide the others.
            continue
        for file in files:
            at = _time(file.get('at'))
            if at is None or (now - at).total_seconds() > WINDOW_SECONDS:
                continue
            key = os.path.normcase(os.path.normpath(file['path']))
            agents_here = touched.setdefault(key, {'path': file['path'], 'agents': {}})['agents']
            known = agents_here.get(address)
            if known is None or known[0] < at:
                agents_here[address] = (at, {'address': address, 'action': file.get('action', 'update'), 'at': file['at']})
    found = []
    for entry in touched.values():
        if len(entry['agents']) > 1:
            ordered = sorted(entry['agents'].values(), key=lambda pair: pair[0], reverse=True)
            found.append((ordered[0][0], {'path': entry['path'], 'agents': [agent for _, agent in ordered]}))
    found.sort(key=lambda pair: pair[0], reverse=True)
    return {'conflicts': [conflict for _, conflict in found]}


def main(args):
    if args[:1] != ['check'] or len(args) != 2:
        raise ValueError('Usage: conflicts.py check JSON')
    agents = json.loads(args[1])
    if not isinstance(agents, list):
        raise ValueError('에이전트 목록이 올바르지 않습니다.')
    print(json.dumps(conflicts(agents), ensure_ascii=False, separators=(',', ':')))


if __name__ == '__main__':
    try:
        main(sys.argv[1:])
    except (ValueError, OSError) as error:
        print(str(error), file=sys.stderr)
        sys.exit(1)
