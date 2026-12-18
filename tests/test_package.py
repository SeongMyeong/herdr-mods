import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from zipfile import ZipFile


ROOT = Path(__file__).resolve().parents[1]
READMES = ("README.md", "README.ko.md", "README.ja.md", "README.zh-CN.md")


class PackageTests(unittest.TestCase):
    def test_release_includes_linked_readmes_and_images(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo = Path(tmp)
            for name in (*READMES, 'install.py', 'Herdr에 적용.command', 'install-windows.cmd', 'scripts/package.py'):
                (repo / name).parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(ROOT / name, repo / name)
            for name in ('docs/images', 'mods'):
                shutil.copytree(ROOT / name, repo / name)
            subprocess.run([sys.executable, str(repo / 'scripts/package.py')], check=True,
                           cwd=repo, stdout=subprocess.PIPE)
            with ZipFile(repo / 'dist/herdr-mods.zip') as archive:
                prefix = 'herdr-mods/'
                self.assertIn(prefix + 'mods/file-path/file-location.js',archive.namelist())
                self.assertIn(prefix + 'mods/agent-browser/main.js',archive.namelist())
                self.assertTrue(archive.getinfo(prefix + 'Herdr에 적용.command').external_attr >> 16 & 0o111)
                self.assertFalse(any(n.endswith(('jsconfig.json', '.pyc')) for n in archive.namelist()))
                launcher = archive.read(prefix + 'install-windows.cmd')
                # cmd.exe needs CRLF and reads the file in the console code page.
                self.assertTrue(launcher.isascii())
                self.assertNotIn(b'\n', launcher.replace(b'\r\n', b''))
                self.assertIn(b'install.py --menu --activate', launcher)
                self.assertFalse(any('\\' in n for n in archive.namelist()))
                for name in READMES:
                    with self.subTest(name=name):
                        data = archive.read(prefix + name)
                        self.assertEqual(data, (repo / name).read_bytes())
                        readme = data.decode()
                        links = re.findall(r'(?:href="|\]\()([^")]+)', readme)
                        self.assertTrue(set(READMES) - {name} <= set(links))
                        ids = re.findall(r'<a id="([^"]+)"', readme)
                        self.assertEqual(len(ids), len(set(ids)))
                        for link in links:
                            if link.startswith('#'):
                                self.assertIn(link[1:], ids)
                        images = re.findall(r'(?:<img\b[^>]*?src="|!\[[^\]]*\]\()([^")]+)', readme)
                        local = [path for path in images if '://' not in path]
                        self.assertTrue(local)
                        for path in local:
                            self.assertEqual(archive.read(prefix + path), (repo / path).read_bytes())
