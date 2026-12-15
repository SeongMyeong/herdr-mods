import asyncio
import json
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1] / 'mods' / 'agent-browser'))
import bridge
import codex_adapter

A = '019afa0a-dc76-778a-b222-f975dd12ec30'
B = '019afa0a-dc76-778a-b222-f975dd12ec31'


def thread(sid=A, name='결제 확인', cwd='/work'):
    return dict(id=sid, name=name, cwd=cwd, source='vscode')


def terminal(address='t1', title='✳ 결제 확인 | work', cwd='/work', **labels):
    return dict(address=address, title=title, cwd='/shell', state='live',
                foreground=dict(name='codex', pid=21, cwd=cwd),
                labels={'agent-browser.'+k:v for k,v in labels.items()})


class AutoLinkTests(unittest.TestCase):
    def test_scope_to_loaded_visible_roots_and_drop_transcript_content(self):
        async def request(method, params):
            if method == 'thread/loaded/list':
                return {'data':[A, B]}
            self.assertEqual(method,'thread/list')
            self.assertEqual(set(params['includedThreadIds']),{A,B})
            self.assertTrue(params['currentAccountOnly'])
            self.assertTrue(params['useStateDbOnly'])
            return {'data':[dict(thread(),preview='PRIVATE'),dict(thread(B),parentThreadId=A),
                            dict(thread(),id='019afa0a-dc76-778a-b222-f975dd12ec32')]}
        self.assertEqual(asyncio.run(codex_adapter.loaded_roots(request)),
                         [{'id':A,'name':'결제 확인','cwd':'/work'}])

    def sync(self, terms, threads, changed=None):
        calls = {}
        def get(address):
            if address in calls and changed:
                return changed
            calls[address] = True
            return terms[address]
        updates = {}
        with patch.object(bridge, 'terminal_for', get), patch.object(bridge, 'label', updates.__setitem__):
            bridge.sync_codex(list(terms),threads)
        return updates

    def test_matches_title_and_foreground_folder_even_with_multiple_tabs_and_run_tokens(self):
        terms={'t1':terminal(), 't2':terminal('t2','배송 확인 | work',run='ab12')}
        changes = self.sync(terms,[thread(),thread(B,'배송 확인')])
        self.assertEqual(json.loads(changes['t1']['session']),['codex','',A,21])
        self.assertEqual(json.loads(changes['t2']['session.ab12']),['codex','ab12',B,21])
        self.assertNotIn('결제',str(changes))

    def test_does_not_guess_or_rebind_manual_connections(self):
        for term in [terminal(title='오래된 결제 확인 | work'), terminal(cwd='/other'),
                     terminal(title='work'), dict(terminal(),state='exited'),
                     terminal(session=json.dumps(['codex','',B])),
                     dict(terminal(),foreground={'name':'zsh','pid':21,'cwd':'/work'})]:
            self.assertEqual(self.sync({'t1':term},[thread()]),{})
        self.assertEqual(self.sync({'t1':terminal()},[thread(),thread(B)]),{})
        self.assertEqual(self.sync({'t1':terminal(),'t2':terminal('t2')},[thread()]),{})
        self.assertEqual(self.sync({'t1':terminal()},[thread()],terminal(title='다른 세션')), {})
        self.assertEqual(self.sync({'t1':terminal()},[thread()],terminal(session='manual')), {})

    def test_automatic_connection_follows_a_switched_thread_only_once(self):
        old = terminal(session=json.dumps(['codex','',B,21]))
        updated = self.sync({'t1':old},[thread()])
        self.assertEqual(json.loads(updated['t1']['session']),['codex','',A,21])
        self.assertEqual(self.sync({'t1':terminal(**updated['t1'])},[thread()]),{})

    def test_daemon_hook_cannot_overwrite_a_different_terminal(self):
        import os
        for term in [dict(terminal(),state='exited'), terminal(cwd='/other'),
                     terminal(session=json.dumps(['codex','',B]))]:
            with patch.dict(os.environ,{'HC_TERMINAL_ID':'t1'},clear=True), \
                    patch.object(bridge,'terminal_for',return_value=term),patch.object(bridge,'label') as label:
                bridge.hook('codex',{'hook_event_name':'SessionStart','cwd':'/work','session_id':A})
                label.assert_not_called()

    def test_shared_daemon_cannot_reassign_another_character_launch_on_resume(self):
        import os
        env={'HC_TERMINAL_ID':'t1','HERDR_BROWSER_RUN':'abc'}
        labels={'agent-browser.run':'abc'}
        with patch.dict(os.environ,env,clear=True), patch.object(bridge,'labels_for',return_value=labels), \
                patch.object(bridge,'terminal_for',return_value=terminal(run='abc',cwd='/other')), \
                patch.object(bridge,'label') as write:
            bridge.hook('codex',{'source':'resume','hook_event_name':'SessionStart','cwd':'/work','session_id':A})
            write.assert_not_called()

    def test_new_binding_from_a_character_launch_can_follow_the_next_thread(self):
        import os
        env={'HC_TERMINAL_ID':'t1','HERDR_BROWSER_RUN':'abc'}
        labels={'agent-browser.run':'abc'}
        with patch.dict(os.environ,env,clear=True), patch.object(bridge,'labels_for',return_value=labels), \
                patch.object(bridge,'terminal_for',return_value=terminal(run='abc')), \
                patch.object(bridge,'label') as write:
            bridge.hook('codex',{'hook_event_name':'SessionStart','cwd':'/work','session_id':A})
            self.assertEqual(json.loads(write.call_args.args[1]['session.abc']),['codex','abc',A,21])

    def test_attention_header_before_the_thread_name_is_not_part_of_the_name(self):
        for prefix in ['[ ! ]', '[ . ]']:
            term = terminal(title=prefix + ' Approval required | 결제 확인 | work')
            changes = self.sync({'t1':term},[thread(),thread(B,'Approval required')])
            self.assertEqual(json.loads(changes.get('t1',{}).get('session','null')),['codex','',A,21])
            self.assertEqual(self.sync({'t1':term},[thread(B,'work')]),{})
