"""Helpers shared by tests that run on macOS, Linux and Windows."""
import os
from pathlib import Path
import sys
import unittest

WINDOWS = os.name == 'nt'
posix_only = unittest.skipIf(WINDOWS, 'relies on POSIX processes, signals or permissions')


def fake_cli(path, script):
    """Write a Python program that starts like an installed CLI and return its path.

    POSIX runs it through a shebang. Windows gets the same kind of .cmd shim
    that npm creates for codex and claude.
    """
    path = Path(path)
    if not WINDOWS:
        path.write_text('#!' + sys.executable + '\n' + script, encoding='utf-8')
        path.chmod(0o700)
        return path
    path.with_name(path.name + '.py').write_text(script, encoding='utf-8')
    shim = path.with_name(path.name + '.cmd')
    shim.write_text('@"%s" "%%~dp0%s.py" %%*\r\n' % (sys.executable, path.name), encoding='utf-8', newline='')
    return shim
