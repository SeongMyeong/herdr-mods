import importlib.util
import io
import json
import os
from pathlib import Path
import signal
import sys
import tempfile
import unittest
from unittest.mock import patch

MOD = Path(__file__).resolve().parents[1] / 'mods' / 'agent-browser'
sys.path.insert(0, str(MOD))
from support import fake_cli, posix_only


class BridgeTests(unittest.TestCase):
    def setUp(self):
        self.assertIsNotNone(importlib.util.find_spec('bridge'), 'bridge entry point is missing')
        import bridge
        self.bridge = bridge

    def test_session_hook_binds_exact_run(self):
        event = {'hook_event_name': 'SessionStart', 'session_id': 'root-b'}
        env = {'HC_TERMINAL_ID': 't3', 'HERDR_BROWSER_RUN': 'run-b'}
        with patch.dict(os.environ, env, clear=True), patch.object(self.bridge, 'labels_for', return_value={'agent-browser.run':'run-b'}), patch.object(self.bridge, 'label') as label:
            self.bridge.hook('codex', event)
            label.assert_called_once_with('t3', {'session.run-b': json.dumps(['codex','run-b','root-b'],separators=(',',':'))})

    def test_session_hook_outside_herdr_does_nothing(self):
        with patch.dict(os.environ, {}, clear=True), patch.object(self.bridge, 'label') as label:
            self.bridge.hook('codex', {'session_id': 'outside', 'hook_event_name':'SessionStart'})
            label.assert_not_called()

    def test_external_adapter_receives_only_requested_session_and_detail(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = fake_cli(Path(tmp) / 'my adapter', 'import json, sys\nr=json.load(sys.stdin)\nprint(json.dumps({"nodes":[],"detail":[r["session"],r["detail"]]}))\n')
            result = self.bridge.snapshot('external', 'A', 'B', str(path))
            self.assertEqual(result, {'nodes': [], 'detail':['A','B']})

    @posix_only
    def test_sidebar_shells_read_one_table_for_every_agent_and_skip_helpers(self):
        table = '\n'.join(f'{pid} {parent} {group} 501 Wed Dec  9 13:06:59 2026 S {command}'
                          for pid, parent, group, command in [
                              (50, 1, 50, '/bin/zsh'), (60, 50, 60, 'claude'), (70, 60, 70, 'npm run dev'),
                              (71, 60, 71, 'caffeinate -i -t 300'), (72, 60, 72, 'git fsmonitor--daemon run'),
                              (150, 1, 150, '/bin/zsh'), (160, 150, 160, 'claude')])
        terminals = {'t3': {'address': 't3', 'state': 'live', 'pid': 50, 'foreground': {'pid': 60, 'name': 'claude'}},
                     't4': {'address': 't4', 'state': 'live', 'pid': 150, 'foreground': {'pid': 160, 'name': 'claude'}}}
        import processes
        with patch.object(processes.os, 'geteuid', return_value=501), \
                patch.object(processes, 'process_table', return_value=processes.parse_table(table)) as scan, \
                patch.object(processes, 'process_version', side_effect=str), \
                patch.object(self.bridge, 'terminal_for', side_effect=lambda a: terminals[a]):
            result = self.bridge.shells([['t3', 'claude'], ['t4', 'claude'], ['../x', 'claude'], ['t5', '']])
        scan.assert_called_once()
        self.assertEqual(sorted(result), ['t3', 't4'])
        self.assertEqual([(s['pid'], s['label']) for s in result['t3']], [(70, 'npm run dev')])
        self.assertEqual(result['t4'], [])

    @posix_only
    def test_process_list_uses_agent_ancestry_and_only_its_detached_jobs(self):
        terminal = {'address': 't3', 'state': 'live', 'pid': 50,
                    'foreground': {'pid': 60, 'name': 'codex'},
                    'labels': {'agent-browser.run': 'ab' * 12}}
        table = '\n'.join(f'{pid} {parent} {group} 501 Wed Dec  9 13:06:59 2026 S {command}'
                          for pid, parent, group, command in [
                              (50, 1, 50, '/bin/zsh'), (60, 50, 60, 'codex'),
                              (61, 60, 60, '/opt/codex'), (70, 61, 70, 'npm run dev'),
                              (71, 70, 70, 'node vite'), (80, 50, 80, 'node unrelated-in-same-shell'),
                              (90, 1, 90, 'node orphan-from-this-agent'), (91, 90, 90, 'node worker'),
                              (99, 1, 99, 'node other-agent')])
        import processes
        with patch.object(processes.os, 'geteuid', return_value=501), \
                patch.object(processes, 'process_table', return_value=processes.parse_table(table)), \
                patch.object(processes, 'process_version', side_effect=str), \
                patch.object(processes, 'has_run_token', side_effect=lambda pid, token: pid == 90):
            rows = processes.owned_processes(terminal, 'codex')
        self.assertEqual([(row['pid'], row['command']) for row in rows], [
            (70, 'npm run dev'), (71, 'node vite'), (90, 'node orphan-from-this-agent'), (91, 'node worker')])

    @posix_only
    def test_process_list_protects_the_agent_and_launcher_when_wrapped(self):
        import processes
        terminal = {'state': 'live', 'pid': 50, 'foreground': {'pid': 50, 'name': 'npm'},
                    'labels': {'agent-browser.run': 'ab' * 12}}
        table = '\n'.join(f'{pid} {parent} 50 501 Wed Dec  9 13:06:59 2026 S {command}'
                          for pid, parent, command in [(50, 1, 'npm exec @openai/codex'), (60, 50, 'sh -c codex'),
                                                       (70, 60, '/path/to/codex'), (80, 70, 'node vite')])
        with patch.object(processes.os, 'geteuid', return_value=501), \
                patch.object(processes, 'process_table', return_value=processes.parse_table(table)), \
                patch.object(processes, 'process_version', side_effect=str), \
                patch.object(processes, 'has_run_token', return_value=False):
            self.assertEqual([row['pid'] for row in processes.owned_processes(terminal, 'codex')], [80])

    @posix_only
    def test_process_stop_checks_ownership_and_pid_identity_before_signaling(self):
        import processes
        terminal = {'address': 't3', 'state': 'live', 'pid': 50, 'foreground': {'pid': 50, 'name': 'codex'}}
        table = processes.parse_table('50 1 50 501 Wed Dec  9 13:06:59 2026 S codex\n'
                                       '70 50 70 501 Wed Dec  9 13:07:59 2026 S node vite\n'
                                       '71 1 71 501 Wed Dec  9 13:07:59 2026 S node other')
        versions = {70: '100'}
        with patch.object(processes.os, 'geteuid', return_value=501), \
                patch.object(processes, 'process_table', return_value=table), \
                patch.multiple(processes, process_version=versions.get, pidfd_open=None), \
                patch.object(processes, 'signal_process') as send:
            owned, = processes.owned_processes(terminal, 'codex')
            for pid, identity in [(71, owned['identity']), (70, 'old-identity'), (50, owned['identity'])]:
                with self.assertRaises(ValueError):
                    processes.stop_process(terminal, 'codex', pid, identity, False)
            versions[70] = '101'
            with self.assertRaises(ValueError):
                processes.stop_process(terminal, 'codex', 70, owned['identity'], False)
            send.assert_not_called()
            versions[70] = '100'
            processes.stop_process(terminal, 'codex', 70, owned['identity'], False)
            processes.stop_process(terminal, 'codex', 70, owned['identity'], True)
            self.assertEqual([call.args for call in send.call_args_list], [
                (70, '100', signal.SIGTERM, None), (70, '100', signal.SIGKILL, None)])

    def test_windows_process_rows_follow_the_agent_behind_an_npm_shim(self):
        import processes
        rows = [
            {'ProcessId': 50, 'ParentProcessId': 4, 'Name': 'pwsh.exe', 'CommandLine': None, 'CreationDate': 1},
            {'ProcessId': 60, 'ParentProcessId': 50, 'Name': 'cmd.exe', 'CreationDate': 2,
             'CommandLine': 'C:\\Windows\\system32\\cmd.exe /c "C:\\Users\\me\\npm\\codex.cmd"'},
            {'ProcessId': 61, 'ParentProcessId': 60, 'Name': 'codex.exe', 'CreationDate': 3,
             'CommandLine': '"C:\\Program Files\\codex\\codex.exe" --model x'},
            {'ProcessId': 70, 'ParentProcessId': 61, 'Name': 'node.exe', 'CommandLine': 'node vite', 'CreationDate': 4},
            {'ProcessId': 80, 'ParentProcessId': 50, 'Name': 'node.exe', 'CommandLine': 'node other', 'CreationDate': 5},
            {'ProcessId': 'bad'},
        ]
        terminal = {'state': 'live', 'pid': 50, 'foreground': {'pid': 60, 'name': 'codex'}}
        with patch.object(processes, 'WINDOWS', True):
            table = processes.parse_windows_table(json.dumps(rows))
            self.assertEqual(table[61].executable, 'codex')
            self.assertEqual(table[50].command, 'pwsh.exe')
            # A single process arrives from PowerShell as an object, not a list.
            self.assertEqual(list(processes.parse_windows_table(json.dumps(rows[0]))), [50])
            with patch.object(processes, 'process_table', return_value=table), \
                    patch.object(processes, 'process_version', side_effect=str):
                owned = processes.owned_processes(terminal, 'codex.cmd')
            self.assertEqual([(row['pid'], row['command']) for row in owned], [(70, 'node vite')])
            with patch.object(processes, 'process_table', return_value=table), \
                    patch.object(processes, 'process_version', return_value='70'), \
                    patch.object(processes, 'pidfd_open', None), \
                    patch.object(processes, 'signal_process') as send:
                processes.stop_process(terminal, 'codex', 70, owned[0]['identity'], True)
            self.assertIn(send.call_args.args[2], (signal.SIGTERM, getattr(signal, 'SIGKILL', None)))

    def test_claude_started_by_hand_is_linked_from_its_process_registry_and_followed(self):
        with tempfile.TemporaryDirectory() as temp:
            sessions = Path(temp) / 'sessions'
            sessions.mkdir()
            def register(pid, session, owner=None):
                (sessions / ('%d.json' % pid)).write_text(json.dumps({'pid': owner or pid, 'sessionId': session}), encoding='utf-8')
            register(40, 'aaaaaaaa-1111')
            register(41, 'bbbbbbbb-2222', owner=99)
            register(42, 'cccccccc-3333')
            register(43, 'dddddddd-4444')
            terms = {
                't1': {'address': 't1', 'state': 'live', 'labels': {}, 'foreground': {'pid': 40, 'argv': ['claude'], 'name': '2.1.0'}},
                't2': {'address': 't2', 'state': 'live', 'labels': {}, 'foreground': {'pid': 41, 'argv': ['claude']}},
                't3': {'address': 't3', 'state': 'live', 'labels': {}, 'foreground': {'pid': 42, 'argv': ['/bin/zsh']}},
                't4': {'address': 't4', 'state': 'live', 'foreground': {'pid': 43, 'argv': ['/usr/local/bin/claude']},
                       'labels': {'agent-browser.run': 'r', 'agent-browser.session.r': '["claude","r","from-hook"]'}},
                't5': {'address': 't5', 'state': 'exited', 'labels': {}, 'foreground': {'pid': 40, 'argv': ['claude']}},
            }
            with patch.dict(os.environ, {'CLAUDE_CONFIG_DIR': temp}), \
                    patch.object(self.bridge, 'terminal_for', side_effect=lambda a: terms[a]), \
                    patch.object(self.bridge, 'label') as label:
                self.assertEqual(self.bridge.sync_claude(['t1', 't2', 't3', 't4', 't5', 'bad address']), ['t1'])
                label.assert_called_once_with('t1', {'session': '["claude","",' + '"aaaaaaaa-1111",40]'})
                # /clear starts a new session in the same process: the discovered binding follows it.
                terms['t1']['labels'] = {'agent-browser.session': '["claude","","aaaaaaaa-1111",40]'}
                register(40, 'eeeeeeee-5555')
                label.reset_mock()
                self.assertEqual(self.bridge.sync_claude(['t1']), ['t1'])
                label.assert_called_once_with('t1', {'session': '["claude","","eeeeeeee-5555",40]'})
                terms['t1']['labels'] = {'agent-browser.session': '["claude","","eeeeeeee-5555",40]'}
                self.assertEqual(self.bridge.sync_claude(['t1']), [], 'an unchanged binding is not rewritten')
                # A binding the user chose is never replaced.
                terms['t1']['labels'] = {'agent-browser.session': '["claude","","picked"]'}
                self.assertEqual(self.bridge.sync_claude(['t1']), [])

    def test_nested_start_cannot_take_over_parent_or_other_provider(self):
        current = {'agent-browser.run':'abc','agent-browser.session.abc':'["codex","abc","original"]'}
        env = {'HC_TERMINAL_ID':'t3', 'HERDR_BROWSER_RUN':'abc','HERDR_BROWSER_ADAPTER':'codex'}
        with patch.dict(os.environ, env, clear=True), patch.object(self.bridge,'labels_for', return_value=current), patch.object(self.bridge,'label') as label:
            self.bridge.hook('codex', {'hook_event_name':'SessionStart','session_id':'nested','source':'startup'})
            self.bridge.hook('claude', {'hook_event_name':'SessionStart','session_id':'nested-claude'})
            label.assert_not_called()

    def test_claude_preserves_existing_settings_file_and_hook(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'settings with spaces.json'
            path.write_text(json.dumps({'model':'sonnet','hooks':{'SessionStart':[{'hooks':[{'type':'command','command':'echo existing'}]}]}}))
            argv = self.bridge.claude_argv(['claude','--model','other','--settings',str(path),'prompt'])
            self.assertEqual(argv.count('--settings'), 1)
            self.assertEqual(argv[argv.index('--settings')+1], str(path))
            self.assertIn('--plugin-dir', argv)
            self.assertNotIn('sonnet', str(argv))
            self.assertIn('prompt',argv)

    def test_installed_claude_launch_binds_and_reports_without_global_config(self):
        import shutil
        import subprocess
        if not shutil.which('sh'):
            self.skipTest('Claude Code hooks need a POSIX shell, such as Git Bash on Windows')
        with tempfile.TemporaryDirectory(prefix='agent browser smoke ') as tmp:
            root = Path(tmp)
            bin_dir = root / 'bin'
            bin_dir.mkdir()
            labels = root / 'labels.json'
            fake_cli(bin_dir / 'hc', """
import json, os, sys
path = os.environ['TEST_LABELS']
try:
    with open(path) as f: labels=json.load(f)
except FileNotFoundError:
    labels={}
if sys.argv[1]=='get':
    print(json.dumps({'labels':labels}))
else:
    labels.update(dict(v.split('=',1) for v in sys.argv[3:]))
    with open(path,'w') as f: json.dump(labels,f)
""")
            cli = fake_cli(bin_dir / 'sample-claude', """
import json, subprocess, sys
from pathlib import Path
plugin=Path(sys.argv[sys.argv.index('--plugin-dir')+1])
hooks=json.loads((plugin/'hooks/hooks.json').read_text())['hooks']
for name, fields in [('SessionStart',{}),('SubagentStart',{'agent_id':'child','agent_type':'Reviewer'}),
                     ('SubagentStop',{'agent_id':'child','agent_type':'Reviewer','last_assistant_message':'Tests passed'})]:
    record={'session_id':'root-test','hook_event_name':name,**fields}
    subprocess.run(['sh','-c',hooks[name][-1]['hooks'][0]['command']],input=json.dumps(record),
                   text=True,check=True)
""")
            env = dict(os.environ, HERDR_APP_HOME=str(root / 'app'), HC_TERMINAL_ID='t9',
                       TEST_LABELS=str(labels), PATH=str(bin_dir) + os.pathsep + os.environ['PATH'])
            cmd = [sys.executable, str(MOD / 'bridge.py')]
            subprocess.run(cmd+['launch','claude-work','claude',json.dumps([str(cli)]),'aabb0011'],
                           env=env,check=True,capture_output=True)
            bound = json.loads(labels.read_text())
            token = bound['agent-browser.run']
            self.assertEqual(json.loads(bound['agent-browser.session.'+token]), ['claude',token,'root-test'])
            self.assertEqual(bound['agent-browser.profile'],'claude-work')
            self.assertEqual(bound['agent-browser.character'],'aabb0011')
            result = subprocess.run(cmd+['snapshot','claude','root-test','child',''],env=env,
                                    text=True,check=True,capture_output=True)
            data = json.loads(result.stdout)
            self.assertEqual(data['nodes'][0]['status'],'done')
            self.assertIn('Tests passed',str(data['detail']))

    def test_portrait_import_copies_local_image_and_rejects_renamed_and_oversized_files(self):
        import base64
        import subprocess
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            app = root / 'app'
            app.mkdir()
            source = root / 'my image.png'
            png = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=")
            def load():
                return subprocess.run([sys.executable,str(MOD/'bridge.py'),'portrait',str(source)],
                    env=dict(os.environ,HERDR_APP_HOME=str(app)),capture_output=True,text=True,timeout=5)
            source.write_bytes(png)
            result = load()
            self.assertEqual(result.returncode, 0, result.stderr)
            path = json.loads(result.stdout)['path']
            self.assertRegex(path, r'^data/agent-browser/portraits/[a-f0-9]{64}\.png$')
            self.assertEqual((app / path).read_bytes(),png)
            self.assertEqual(json.loads(load().stdout)['path'],path)
            for invalid in [b'<svg/>', png[:22], png + b' '*(5*1024*1024)]:
                source.write_bytes(invalid)
                self.assertNotEqual(load().returncode,0)
            self.assertEqual((app / path).read_bytes(),png)
            source.unlink()
            source.symlink_to(app / path)
            self.assertNotEqual(load().returncode,0)
