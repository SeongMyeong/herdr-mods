"""Metadata shared by the on-demand history pickers. No transcripts are cached."""
import os
import re

from public_text import display


PAGE_SIZE = 50
SESSION_ID = re.compile(r'[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}', re.I)


def entry(ident, cwd, updated, prompt, branch, title=None, active=False):
    if not isinstance(ident, str) or not SESSION_ID.fullmatch(ident):
        return None
    if not isinstance(cwd, str) or not cwd.startswith('/') or any(ord(ch) < 32 for ch in cwd):
        return None
    if not isinstance(updated, (int, float)):
        return None
    summary = display(prompt, 200)
    if summary.startswith(('<', '# AGENTS.md instructions')):
        summary = ''
    return {'id': ident, 'cwd': cwd, 'available': os.path.isdir(cwd), 'updatedAt': int(updated * 1000),
            'title': display(title, 100), 'prompt': summary, 'branch': display(branch, 100), 'active': active}
