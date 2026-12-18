import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'mods' / 'agent-browser'))
import inventory
import processes


WRAPPED = ("/bin/zsh -c source /Users/me/.claude/shell-snapshots/snapshot-zsh-abc.sh 2>/dev/null || true && "
           "\\builtin setopt NO_EXTENDED_GLOB 2>/dev/null || true && eval 'cd /work/app && PORT=3001 npm run dev "
           "-- --host; echo '\\''done'\\''' \\< /dev/null && pwd -P >| /tmp/claude-1-cwd")


class InventoryTests(unittest.TestCase):
    def test_claude_shell_wrapper_is_unwrapped_and_named_by_what_runs(self):
        self.assertEqual(inventory.unwrap(WRAPPED), "cd /work/app && PORT=3001 npm run dev -- --host; echo 'done'")
        self.assertEqual(inventory.describe(WRAPPED), {'label': 'npm run dev', 'kind': 'node'})
        self.assertEqual(inventory.describe('python3 /srv/app/manage.py runserver 0:8000'),
                         {'label': 'python3 manage.py runserver', 'kind': 'python'})
        self.assertEqual(inventory.describe('./scripts/deploy.sh --dry-run prod')['kind'], 'script')
        self.assertEqual(inventory.describe('./gradlew bootRun')['kind'], 'java')
        self.assertEqual(inventory.describe('docker compose up -d')['label'], 'docker compose up')
        self.assertEqual(inventory.describe('echo "unclosed')['kind'], 'shell')
        self.assertEqual(inventory.describe(''), {'label': '', 'kind': 'shell'})

    def test_agent_cli_helpers_are_internal_and_wrapped_children_fold_into_their_job(self):
        for command in ('caffeinate -i -t 300', 'claude daemon run --origin transient',
                        'claude bg-pty-host --bg-pty-host /tmp/x.sock', '/opt/codex app-server --listen unix://'):
            self.assertTrue(inventory.internal(command), command)
        for command in ('npm run dev', 'claude --print hi', WRAPPED):
            self.assertFalse(inventory.internal(command), command)
        items = inventory.running([
            {'pid': 10, 'parent': 1, 'command': WRAPPED, 'identity': 'a'},
            {'pid': 11, 'parent': 10, 'command': 'node /work/app/node_modules/.bin/vite', 'identity': 'b'},
            {'pid': 12, 'parent': 1, 'command': 'caffeinate -i -t 300', 'identity': 'c'},
        ])
        self.assertEqual([(i['pid'], i['label'], i['internal'], i.get('nested', False)) for i in items],
                         [(10, 'npm run dev', False, False), (11, 'node vite', False, True), (12, 'caffeinate 300', True, False)])

    def test_claude_commands_come_from_main_thread_bash_calls_newest_first(self):
        def use(ident, command, background=False, sidechain=False, description=''):
            return {'type': 'assistant', 'isSidechain': sidechain, 'timestamp': '2026-12-18T01:00:00Z',
                    'message': {'content': [{'type': 'tool_use', 'id': ident, 'name': 'Bash',
                                             'input': {'command': command, 'description': description,
                                                       'run_in_background': background}}]}}
        def result(ident, error=False):
            return {'type': 'user', 'message': {'content': [{'type': 'tool_result', 'tool_use_id': ident, 'is_error': error}]}}
        lines = [use('a', 'git status', description='Check the tree'), result('a'),
                 use('b', 'pytest -q'), result('b', error=True),
                 use('c', 'npm run dev', background=True), result('c'),
                 use('d', 'rm -rf /', sidechain=True),
                 {'type': 'assistant', 'message': {'content': [{'type': 'tool_use', 'id': 'e', 'name': 'Read', 'input': {}}]}},
                 use('f', 'sleep 100')]
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / 'session.jsonl'
            path.write_text(''.join(json.dumps(line) + '\n' for line in lines) + '{broken', encoding='utf-8')
            found = inventory.claude_commands(path)
        self.assertEqual([(c['command'], c['status']) for c in found],
                         [('sleep 100', 'running'), ('npm run dev', 'background'), ('pytest -q', 'error'), ('git status', 'ok')])
        self.assertEqual(found[-1]['description'], 'Check the tree')
        self.assertEqual(inventory.claude_commands(Path('/nonexistent/x.jsonl')), [])

    def test_codex_commands_cover_direct_and_scripted_calls_with_exit_codes(self):
        def item(payload):
            return json.dumps({'type': 'response_item', 'timestamp': '2026-12-18T01:00:00Z', 'payload': payload}).encode()
        lines = [
            item({'type': 'function_call', 'name': 'exec_command', 'call_id': '1', 'arguments': json.dumps({'cmd': 'ls -la'})}),
            item({'type': 'function_call_output', 'call_id': '1', 'output': 'Process exited with code 0'}),
            item({'type': 'function_call', 'name': 'shell', 'call_id': '2', 'arguments': json.dumps({'command': ['bash', '-lc', 'make test']})}),
            item({'type': 'function_call_output', 'call_id': '2', 'output': 'Exit code: 2'}),
            item({'type': 'custom_tool_call', 'name': 'exec', 'call_id': '3',
                  'input': 'text((await tools.exec_command({cmd:`rg -n \\`x\\` src`,max_output_tokens:400})).output)'}),
            item({'type': 'function_call', 'name': 'wait', 'call_id': '4', 'arguments': '{}'}),
            b'not json "call"',
        ]
        found = inventory.codex_commands(lines)
        self.assertEqual([(c['command'], c['status'], c['kind']) for c in found],
                         [('rg -n `x` src', 'running', 'search'), ('make test', 'error', 'build'), ('ls -la', 'ok', 'search')])

    def test_collect_reports_each_unreadable_part_on_its_own(self):
        with patch('bridge.terminal_for', side_effect=OSError('herdr-core is not running')), \
                patch.object(inventory, 'claude_commands', return_value=[{'command': 'x'}]), \
                patch('claude_adapter._find_project', return_value=Path('/p')):
            result = inventory.collect('t3', 'claude', 'claude', 'session-1')
        self.assertEqual(result['errors'], {'processes': 'herdr-core is not running'})
        self.assertEqual(result['commands'], [{'command': 'x'}])
        quiet = inventory.collect('ssh/t4', 'claude', 'claude', '')
        self.assertEqual((quiet['processes'], quiet['commands'], quiet['errors']), ([], [], {}))

    def test_process_rows_carry_their_parent_and_start_time(self):
        row = processes.Process(70, 60, 70, 501, 'Wed Dec 9 13:06:59 2026', 'node vite')
        described = row.describe('v1')
        self.assertEqual((described['parent'], described['command']), (60, 'node vite'))
        self.assertIsInstance(described['startedAt'], int)
        self.assertEqual(processes.Process(1, 0, 1, 0, '133000000000000000', 'x').started_ms, 1655526400000)
        self.assertIsNone(processes.Process(1, 0, 1, 0, 'later', 'x').started_ms)


if __name__ == '__main__':
    unittest.main()
