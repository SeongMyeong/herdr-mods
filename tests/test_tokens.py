import json
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import unittest

MOD = Path(__file__).resolve().parents[1] / 'mods' / 'token-dashboard'
sys.path.insert(0, str(MOD))
import tokens

# Noon today, so a minute ago is always today.
NOW = time.mktime(time.localtime()[:3] + (12, 0, 0, 0, 0, -1))
DAY = 86400


def stamp(seconds_ago):
    return time.strftime('%Y-%m-%dT%H:%M:%S.000Z', time.gmtime(NOW - seconds_ago))


def write_lines(path, records):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(''.join(json.dumps(r) + '\n' for r in records), encoding='utf-8')


def claude(seconds_ago, cwd, mid, request, inp, out, read=0, write=0, model='claude-x'):
    return {'type': 'assistant', 'cwd': cwd, 'timestamp': stamp(seconds_ago), 'requestId': request,
            'message': {'id': mid, 'model': model, 'usage': {'input_tokens': inp, 'output_tokens': out,
                                                             'cache_read_input_tokens': read,
                                                             'cache_creation_input_tokens': write}}}


def codex_count(seconds_ago, given, cached, out):
    return {'timestamp': stamp(seconds_ago), 'type': 'event_msg', 'payload': {'type': 'token_count', 'info': {
        'total_token_usage': {'input_tokens': given, 'cached_input_tokens': cached, 'output_tokens': out}}}}


class TokenTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix='token dashboard ')
        self.addCleanup(temp.cleanup)
        self.home = Path(temp.name).resolve()
        self.shop = self.home / 'work' / 'shop'
        (self.shop / '.git').mkdir(parents=True)
        (self.shop / 'web' / 'src').mkdir(parents=True)
        # A worktree of shop elsewhere counts as shop.
        self.tree = self.home / 'trees' / 'shop-fix'
        self.tree.mkdir(parents=True)
        (self.tree / '.git').write_text(f'gitdir: {self.shop}/.git/worktrees/shop-fix\n')
        self.loose = self.home / 'notes'
        self.loose.mkdir()

    def test_project_root_finds_the_repository_a_worktree_and_a_folder_that_is_gone(self):
        cache = {}
        self.assertEqual(tokens.project_root(str(self.shop / 'web' / 'src'), self.home, cache), str(self.shop))
        self.assertEqual(tokens.project_root(str(self.tree), self.home, cache), str(self.shop))
        self.assertEqual(tokens.project_root(str(self.shop / 'gone' / 'deeper'), self.home, cache), str(self.shop))
        self.assertEqual(tokens.project_root(str(self.loose), self.home, cache), str(self.loose),
                         "a folder outside any repository is its own project")
        self.assertEqual(tokens.project_root('', self.home, cache), '')

    def test_summary_adds_claude_and_codex_tokens_by_project_and_period(self):
        projects = self.home / '.claude' / 'projects'
        write_lines(projects / 'shop' / 'one.jsonl', [
            claude(60, str(self.shop / 'web'), 'm1', 'r1', 3, 10, 100, 20),
            claude(60, str(self.shop / 'web'), 'm1', 'r1', 3, 50, 100, 20),   # the same response, streamed further
            {'type': 'user', 'cwd': str(self.shop), 'timestamp': stamp(60), 'message': {'role': 'user'}},
            claude(3 * DAY, str(self.tree), 'm2', 'r2', 1, 5, 7, 0),
            claude(60, str(self.shop), 'm3', 'r3', 9, 9, model='<synthetic>'),
            claude(40 * DAY, str(self.shop), 'm4', 'r4', 1000, 1000),
            'not json',
        ])
        # A resumed session copies earlier responses: they count once.
        write_lines(projects / 'shop' / 'two.jsonl', [claude(60, str(self.shop / 'web'), 'm1', 'r1', 3, 50, 100, 20)])
        write_lines(self.home / '.codex' / 'sessions' / '2026' / '12' / '01' / 'rollout-a.jsonl', [
            {'timestamp': stamp(20 * DAY), 'type': 'session_meta', 'payload': {'cwd': str(self.loose)}},
            codex_count(20 * DAY, 100, 60, 10),
            codex_count(20 * DAY - 5, 100, 60, 10),     # repeated with no new usage
            codex_count(20 * DAY - 10, 250, 160, 30),
        ])

        s = tokens.summary(home=self.home, now=NOW)
        by_name = {p['name']: p for p in s['projects']}
        self.assertEqual(sorted(by_name), ['notes', 'shop'])
        shop = by_name['shop']
        self.assertEqual(shop['tools'], ['claude'])
        self.assertEqual(shop['periods']['today'], {'input': 3, 'output': 50, 'cacheRead': 100, 'cacheWrite': 20, 'messages': 1})
        self.assertEqual(shop['periods']['week'], {'input': 4, 'output': 55, 'cacheRead': 107, 'cacheWrite': 20, 'messages': 2})
        notes = by_name['notes']
        self.assertEqual(notes['tools'], ['codex'])
        self.assertEqual(notes['periods']['week']['messages'], 0)
        self.assertEqual(notes['periods']['month'], {'input': 90, 'output': 30, 'cacheRead': 160, 'cacheWrite': 0, 'messages': 2},
                         "Codex input counts without its cached part, which is cache read")
        self.assertEqual(s['totals']['month']['output'], 85)
        self.assertEqual(s['limits']['accounts'], [])
        self.assertIn('usagebar', s['limits']['error'])

    def test_limits_reads_the_usage_helpers_windows(self):
        binary = self.home / 'bin' / 'usagebar'
        binary.parent.mkdir()
        binary.write_text('')
        app = self.home / 'app'
        (app / 'mods' / 'agent-usage').mkdir(parents=True)
        (app / 'mods' / 'agent-usage' / 'local.json').write_text(json.dumps({'binary': str(binary), 'configDir': '/cfg'}))
        seen = []

        def run(argv, **_kwargs):
            seen.append(argv)
            report = {'providers': [
                {'label': 'Claude', 'planType': 'Max', 'status': 'ok', 'windows': [
                    {'tag': '5h', 'remainingPercent': 97.4, 'resetIn': '4h 47m'}, {'tag': '7d', 'remainingPercent': 83}]},
                {'label': 'Codex', 'status': 'stale', 'note': 'stale ~5m ago', 'windows': [{'tag': '30d', 'remainingPercent': 98}]},
                {'label': 'Grok', 'status': 'needs-login', 'windows': []},
            ]}
            return subprocess.CompletedProcess(argv, 0, json.dumps(report), '')

        result = tokens.limits(str(app), self.home, run)
        self.assertEqual(seen[0][1:], ['--config-dir', str(Path('/cfg')), 'collect', '--all', '--quotas-only', '--format', 'v1'])
        self.assertIsNone(result['error'])
        self.assertEqual([a['label'] for a in result['accounts']], ['Claude', 'Codex'], "accounts without windows are left out")
        self.assertEqual(result['accounts'][0]['windows'][0], {'tag': '5h', 'left': 97, 'resetIn': '4h 47m'})
        self.assertTrue(result['accounts'][1]['stale'])

        def broken(argv, **_kwargs):
            return subprocess.CompletedProcess(argv, 1, 'oops', '')

        self.assertEqual(tokens.limits(str(app), self.home, broken), {'error': '잔여량을 읽지 못했습니다.', 'accounts': []})


if __name__ == '__main__':
    unittest.main()
