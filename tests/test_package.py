import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from zipfile import ZipFile


ROOT = Path(__file__).resolve().parents[1]


class PackageTests(unittest.TestCase):
    def test_release_contains_every_local_readme_image(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo = Path(tmp)
            for name in ('README.md', 'install.py', 'Herdr에 적용.command', 'scripts/package.py'):
                (repo / name).parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(ROOT / name, repo / name)
            for name in ('docs/images', 'mods/agent-browser'):
                shutil.copytree(ROOT / name, repo / name)
            subprocess.run([sys.executable, str(repo / 'scripts/package.py')], check=True,
                           cwd=repo, stdout=subprocess.PIPE)
            with ZipFile(repo / 'dist/herdr-agent-browser.zip') as archive:
                prefix = 'herdr-agent-browser/'
                readme = archive.read(prefix + 'README.md').decode()
                images = re.findall(r'(?:<img\b[^>]*?src="|!\[[^\]]*\]\()([^")]+)', readme)
                local = [path for path in images if '://' not in path]
                self.assertTrue(local)
                missing = [path for path in local if prefix + path not in archive.namelist()]
                self.assertEqual(missing, [])
                for path in local:
                    self.assertEqual(archive.read(prefix + path), (repo / path).read_bytes())
