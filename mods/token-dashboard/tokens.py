#!/usr/bin/env python3
"""Token Dashboard's helper: the tokens Claude Code and Codex used on this computer, by project.

Reads the transcripts both keep locally (~/.claude/projects, ~/.codex/sessions) and adds up each
API response's tokens by the git repository its folder belongs to, for today, 7 and 30 days.
The rate-limit windows left come from Herdr's Agent Usage helper (usagebar) when it is installed.
Prints one JSON object. Nothing is sent anywhere.

    tokens.py summary [APP_HOME]
"""
from datetime import datetime
import json
import os
from pathlib import Path
import subprocess
import sys
import time

DAY = 86400
PERIODS = ('today', 'week', 'month')
FIELDS = ('input', 'output', 'cacheRead', 'cacheWrite', 'messages')


def _when(stamp):
    """Seconds since the epoch of an ISO time such as 2026-12-29T02:21:39.284Z, or None."""
    if not isinstance(stamp, str) or not stamp:
        return None
    try:
        return datetime.fromisoformat(stamp.replace('Z', '+00:00')).timestamp()
    except ValueError:
        return None


def _num(value):
    return value if isinstance(value, int) and value > 0 else 0


def _lines(path):
    try:
        with open(path, encoding='utf-8', errors='replace') as f:
            yield from f
    except OSError:
        return


def _recent(root, since, pattern='*.jsonl'):
    try:
        found = list(Path(root).rglob(pattern))
    except OSError:
        return []
    out = []
    for path in found:
        try:
            if path.is_file() and path.stat().st_mtime >= since:
                out.append(path)
        except OSError:
            continue
    return sorted(out)


def claude_usage(root, since):
    """[(time, folder, input, output, cacheRead, cacheWrite)] of every Claude Code response since then.
    A response is written once per streamed part and again when a session is resumed: the last copy counts."""
    seen = {}
    for path in _recent(root, since):
        for line in _lines(path):
            if '"usage"' not in line:
                continue
            try:
                record = json.loads(line)
            except ValueError:
                continue
            message = record.get('message') if isinstance(record, dict) else None
            usage = message.get('usage') if isinstance(message, dict) else None
            if not isinstance(usage, dict) or message.get('model') == '<synthetic>':
                continue
            when = _when(record.get('timestamp'))
            if when is None or when < since:
                continue
            key = (message.get('id'), record.get('requestId')) if message.get('id') else (str(path), when)
            seen[key] = (when, record.get('cwd') or '', _num(usage.get('input_tokens')), _num(usage.get('output_tokens')),
                         _num(usage.get('cache_read_input_tokens')), _num(usage.get('cache_creation_input_tokens')))
    return list(seen.values())


def codex_usage(root, since):
    """The same for Codex: each token_count event carries the session's running total, so a turn is
    the difference from the last one. Input there includes the cached part, which is counted apart."""
    out = []
    for path in _recent(root, since, 'rollout-*.jsonl'):
        folder, last = '', None
        for line in _lines(path):
            if '"session_meta"' not in line and '"turn_context"' not in line and '"token_count"' not in line:
                continue
            try:
                record = json.loads(line)
            except ValueError:
                continue
            payload = record.get('payload') if isinstance(record, dict) else None
            if not isinstance(payload, dict):
                continue
            if record.get('type') in ('session_meta', 'turn_context') and isinstance(payload.get('cwd'), str):
                folder = payload['cwd']
                continue
            info = payload.get('info') if payload.get('type') == 'token_count' else None
            total = info.get('total_token_usage') if isinstance(info, dict) else None
            if not isinstance(total, dict):
                continue
            now = tuple(_num(total.get(k)) for k in
                        ('input_tokens', 'cached_input_tokens', 'output_tokens', 'cache_write_input_tokens'))
            step = now if last is None or any(a < b for a, b in zip(now, last)) else tuple(a - b for a, b in zip(now, last))
            last = now
            when = _when(record.get('timestamp'))
            if when is None or when < since or not any(step):
                continue
            given, cached, output, written = step
            out.append((when, folder, max(given - cached, 0), output, cached, written))
    return out


def project_root(folder, home, cache):
    """The repository a folder belongs to: the nearest folder with .git, a worktree's main repository,
    else the folder itself. A folder that is gone is looked up from what is left of it."""
    if not folder:
        return ''
    if folder in cache:
        return cache[folder]
    start = Path(folder)
    root = None
    for here in (start, *start.parents):
        if here == home.parent or (here != start and here == Path(here.anchor)):
            break
        dot = here / '.git'
        try:
            if dot.is_dir():
                root = here
            elif dot.is_file():
                text = dot.read_text(encoding='utf-8', errors='replace').strip()
                gitdir = text[len('gitdir:'):].strip() if text.startswith('gitdir:') else ''
                marker = gitdir.replace('\\', '/').rfind('/.git/worktrees/')
                root = Path(gitdir[:marker]) if marker > 0 else here
        except OSError:
            root = None
        if root is not None or here == home:
            break
    cache[folder] = str(root or start)
    return cache[folder]


def _empty():
    return {k: 0 for k in FIELDS}


def summarize(rows, now, home, today_start):
    """Rows of (tool, time, folder, input, output, cacheRead, cacheWrite) by project and period."""
    starts = {'today': today_start, 'week': now - 7 * DAY, 'month': now - 30 * DAY}
    projects, totals, roots = {}, {p: _empty() for p in PERIODS}, {}
    for tool, when, folder, *counts in rows:
        root = project_root(folder, home, roots)
        entry = projects.setdefault(root, {'root': root, 'name': Path(root).name or root or '(폴더 없음)', 'last': 0,
                                           'tools': [], 'periods': {p: _empty() for p in PERIODS}})
        entry['last'] = max(entry['last'], when)
        if tool not in entry['tools']:
            entry['tools'].append(tool)
        for period in PERIODS:
            if when < starts[period]:
                continue
            for bucket in (entry['periods'][period], totals[period]):
                for key, value in zip(FIELDS, (*counts, 1)):
                    bucket[key] += value
    listed = sorted(projects.values(), key=lambda p: -p['last'])
    for entry in listed:
        entry['tools'].sort()
    return {'projects': listed, 'totals': totals}


def usagebar_paths(app_home, home):
    binary, config = home / '.local' / 'bin' / 'usagebar', home / '.config' / 'agent-usage'
    if app_home:
        try:
            local = json.loads((Path(app_home) / 'mods' / 'agent-usage' / 'local.json').read_text(encoding='utf-8'))
            binary = Path(local.get('binary') or binary)
            config = Path(local.get('configDir') or config)
        except (OSError, ValueError, AttributeError):
            pass
    if os.name == 'nt' and not binary.suffix and binary.with_suffix('.exe').is_file():
        binary = binary.with_suffix('.exe')
    return binary, config


def limits(app_home, home, run=subprocess.run):
    """Each signed-in account's rate-limit windows, as Herdr's Usage panel shows them: the part left."""
    binary, config = usagebar_paths(app_home, home)
    if not binary.is_file():
        return {'error': '잔여량은 Herdr Agent Usage(usagebar)가 설치되어 있어야 보입니다.', 'accounts': []}
    try:
        done = run([str(binary), '--config-dir', str(config), 'collect', '--all', '--quotas-only', '--format', 'v1'],
                   capture_output=True, text=True, timeout=20, stdin=subprocess.DEVNULL)
        report = json.loads(done.stdout)
    except (OSError, subprocess.SubprocessError, ValueError):
        return {'error': '잔여량을 읽지 못했습니다.', 'accounts': []}
    accounts = []
    for p in report.get('providers') or []:
        if not isinstance(p, dict):
            continue
        windows = [w for w in p.get('windows') or [] if isinstance(w, dict) and isinstance(w.get('remainingPercent'), (int, float))]
        if not windows:
            continue
        accounts.append({
            'label': p.get('label') or p.get('providerId') or '?', 'plan': p.get('planType') or '',
            'account': p.get('accountLabel') or p.get('groupLabel') or '',
            'stale': p.get('status') == 'stale', 'note': p.get('note') or '',
            'windows': [{'tag': w.get('tag') or '', 'left': max(0, min(100, round(w['remainingPercent']))),
                         'resetIn': w.get('resetIn') or ''} for w in windows],
        })
    return {'error': None, 'accounts': accounts}


def summary(app_home=None, home=None, now=None):
    home = Path(home or Path.home())
    now = time.time() if now is None else now
    local = datetime.fromtimestamp(now)
    today_start = local.replace(hour=0, minute=0, second=0, microsecond=0).timestamp()
    since = min(today_start, now - 30 * DAY)
    codex_home = Path(os.environ.get('CODEX_HOME') or home / '.codex')
    rows = [('claude', *r) for r in claude_usage(home / '.claude' / 'projects', since)]
    rows += [('codex', *r) for r in codex_usage(codex_home / 'sessions', since)]
    result = summarize(rows, now, home, today_start)
    result['limits'] = limits(app_home, home)
    result['generatedAt'] = int(now * 1000)
    return result


def main(argv):
    if not argv or argv[0] != 'summary':
        print(__doc__.strip().splitlines()[-1].strip(), file=sys.stderr)
        return 2
    json.dump(summary(argv[1] if len(argv) > 1 else None), sys.stdout, ensure_ascii=False)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
