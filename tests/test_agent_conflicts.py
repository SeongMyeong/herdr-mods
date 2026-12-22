from datetime import datetime, timezone
import importlib.util
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('agent_conflicts', ROOT / 'mods' / 'agent-conflicts' / 'conflicts.py')
agent_conflicts = importlib.util.module_from_spec(spec)
spec.loader.exec_module(agent_conflicts)

NOW = datetime(2026, 12, 22, 12, 0, tzinfo=timezone.utc)


def edit(path, at, action='update'):
    return {'path': path, 'action': action, 'at': at}


class AgentConflictsTests(unittest.TestCase):
    def test_files_changed_by_two_agents_recently_are_conflicts_newest_first(self):
        sessions = {
            'a': [edit('/work/api.ts', '2026-12-22T11:50:00.000Z'), edit('/work/old.ts', '2026-12-21T20:00:00.000Z'),
                  edit('/work/db.ts', '2026-12-22T09:00:00Z', 'create')],
            'b': [edit('/work/api.ts', '2026-12-22T11:55:00.000Z'), edit('/work/db.ts', '2026-12-22T10:00:00Z'),
                  edit('/work/old.ts', '2026-12-22T11:00:00Z'), edit('/work/only-b.ts', '2026-12-22T11:00:00Z')],
            'c': [edit('/work/db.ts', '2026-12-21T01:00:00Z')],
        }
        reads = []

        def read(adapter, session, executable):
            reads.append((adapter, session, executable))
            if session == 'broken':
                raise OSError('gone')
            return sessions[session]

        agents = [['t1', 'claude', 'a'], ['t2', 'codex', 'b', '/opt/codex'], ['t3', 'claude', 'c'],
                  ['t4', 'claude', 'broken'], ['t5', '', 'x'], 'junk']
        result = agent_conflicts.conflicts(agents, NOW, read)['conflicts']
        self.assertEqual([c['path'] for c in result], ['/work/api.ts', '/work/db.ts'],
                         "old.ts: t1's edit is outside the window; db.ts: t3's too")
        self.assertEqual([a['address'] for a in result[0]['agents']], ['t2', 't1'])
        self.assertEqual(result[1]['agents'][1], {'address': 't1', 'action': 'create', 'at': '2026-12-22T09:00:00Z'})
        self.assertIn(('codex', 'b', '/opt/codex'), reads)
        self.assertNotIn(('', 'x', ''), reads)

    def test_one_agent_alone_never_conflicts_with_itself(self):
        files = [edit('/work/a.ts', '2026-12-22T11:00:00Z'), edit('/work/a.ts', '2026-12-22T11:30:00Z')]
        result = agent_conflicts.conflicts([['t1', 'claude', 'a']], NOW, lambda *_: files)
        self.assertEqual(result, {'conflicts': []})


if __name__ == '__main__':
    unittest.main()
