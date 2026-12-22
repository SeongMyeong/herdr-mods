import importlib.util
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

SCRIPT = Path(__file__).resolve().parents[1] / 'mods' / 'agent-diff' / 'diff.py'
spec = importlib.util.spec_from_file_location('agent_diff', SCRIPT)
agent_diff = importlib.util.module_from_spec(spec)
spec.loader.exec_module(agent_diff)


@unittest.skipUnless(shutil.which('git'), 'git is not installed')
class AgentDiffTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.repo = Path(temp.name).resolve() / 'repo'
        self.repo.mkdir()
        self.git('init', '-q')
        for name, text in {'kept.txt': 'a\nb\nc\n', 'changed.txt': 'one\ntwo\n', 'gone.txt': 'x\ny\n'}.items():
            (self.repo / name).write_text(text)
        (self.repo / 'logo.bin').write_bytes(b'\0\1\2')
        self.git('add', '.')
        self.git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', 'base')
        (self.repo / 'changed.txt').write_text('one\nTWO\nthree\n')
        (self.repo / 'gone.txt').unlink()
        (self.repo / 'src').mkdir()
        (self.repo / 'src' / 'new.py').write_text('print(1)\nprint(2)\n')
        (self.repo / 'logo.bin').write_bytes(b'\0\1\2\3')
        self.outside = Path(temp.name).resolve() / 'loose.txt'
        self.outside.write_text('free\n')

    def git(self, *args):
        subprocess.run(['git', '-C', str(self.repo), *args], check=True, capture_output=True)

    def path(self, name):
        return str(self.repo / name)

    def test_stats_count_lines_per_file_with_one_git_call_per_repository(self):
        names = ['changed.txt', 'gone.txt', 'src/new.py', 'kept.txt', 'logo.bin']
        result = agent_diff.stats([self.path(n) for n in names] + [str(self.outside), 'relative.txt'])
        self.assertEqual(result[self.path('changed.txt')], {'status': 'modified', 'added': 2, 'removed': 1})
        self.assertEqual(result[self.path('gone.txt')], {'status': 'deleted', 'added': 0, 'removed': 2})
        self.assertEqual(result[self.path('src/new.py')], {'status': 'untracked', 'added': 2, 'removed': 0})
        self.assertEqual(result[self.path('kept.txt')], {'status': 'clean'})
        self.assertEqual(result[self.path('logo.bin')], {'status': 'binary'})
        self.assertEqual(result[str(self.outside)], {'status': 'norepo'})
        self.assertNotIn('relative.txt', result)

    def test_diff_shows_tracked_new_and_deleted_files(self):
        changed = agent_diff.diff(self.path('changed.txt'))
        self.assertEqual(changed['status'], 'modified')
        self.assertIn('-two', changed['text'])
        self.assertIn('+TWO', changed['text'])
        self.assertFalse(changed['truncated'])
        new = agent_diff.diff(self.path('src/new.py'))
        self.assertEqual(new['status'], 'untracked')
        self.assertIn('@@ -0,0 +1,2 @@\n+print(1)\n+print(2)', new['text'])
        self.assertEqual(agent_diff.diff(self.path('gone.txt'))['status'], 'deleted')
        self.assertEqual(agent_diff.diff(self.path('kept.txt'))['status'], 'clean')
        self.assertEqual(agent_diff.diff(self.path('logo.bin'))['status'], 'binary')
        self.assertEqual(agent_diff.diff(str(self.outside))['status'], 'norepo')

    def test_a_long_diff_is_cut_on_a_line(self):
        (self.repo / 'changed.txt').write_text(''.join(f'line {i}\n' for i in range(40000)))
        result = agent_diff.diff(self.path('changed.txt'))
        self.assertTrue(result['truncated'])
        self.assertLessEqual(len(result['text'].encode()), agent_diff.DIFF_LIMIT)
        self.assertTrue(result['text'].endswith(tuple(f'{i}' for i in range(10))))


if __name__ == '__main__':
    unittest.main()
