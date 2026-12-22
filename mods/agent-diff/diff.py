#!/usr/bin/env python3
"""Agent Diff: what changed in the files an agent edited, read from git (Python 3.9+).

Agent Browser runs it once it finds this folder:
  diff.py stats '["/abs/path", ...]'   lines added and removed per file
  diff.py diff /abs/path                 the file's unified diff against HEAD
"""

import json
import os
import subprocess
import sys

DIFF_LIMIT = 256 * 1024
TEXT_LIMIT = 2 * 1024 * 1024
# Windows: never flash a console window for git.
QUIET = {'creationflags': 0x08000000} if os.name == 'nt' else {}


def git(root, *args, timeout=10):
    return subprocess.run(['git', '-C', root, '-c', 'core.quotePath=false', *args], capture_output=True,
                          timeout=timeout, stdin=subprocess.DEVNULL, **QUIET)


def _folder(path):
    """The nearest folder that still exists: a deleted file's folder may be gone too."""
    folder = os.path.dirname(path)
    while folder and not os.path.isdir(folder):
        parent = os.path.dirname(folder)
        if parent == folder:
            return None
        folder = parent
    return folder or None


def repo_root(path, cache=None):
    folder = _folder(path)
    if folder is None:
        return None
    if cache is not None and folder in cache:
        return cache[folder]
    try:
        result = git(folder, 'rev-parse', '--show-toplevel', timeout=5)
        root = result.stdout.decode('utf-8', 'replace').strip() if result.returncode == 0 else None
    except (OSError, subprocess.SubprocessError):
        root = None
    if cache is not None:
        cache[folder] = root
    return root


def _relative(path, root):
    rel = os.path.relpath(os.path.realpath(path), os.path.realpath(root))
    return rel.replace(os.sep, '/')


def _key(path):
    return os.path.normcase(os.path.realpath(path))


def _text_lines(path):
    """Lines of a new text file, or None for a binary or unreadable one."""
    try:
        with open(path, 'rb') as stream:
            data = stream.read(TEXT_LIMIT)
    except OSError:
        return None
    if b'\0' in data:
        return None
    text = data.decode('utf-8', 'replace')
    return text.splitlines()


def _tracked_changes(root, rels):
    """{relative path: (added, removed)} against HEAD, staged and unstaged together; None for binary."""
    result = git(root, 'diff', '--numstat', '-z', '--no-renames', '--no-ext-diff', 'HEAD', '--', *rels)
    if result.returncode != 0:
        # A repository without a first commit: compare with the index instead.
        result = git(root, 'diff', '--numstat', '-z', '--no-renames', '--no-ext-diff', '--', *rels)
        if result.returncode != 0:
            return {}
    changes = {}
    for record in result.stdout.decode('utf-8', 'replace').split('\0'):
        parts = record.split('\t', 2)
        if len(parts) != 3:
            continue
        added, removed, rel = parts
        changes[rel] = None if added == '-' else (int(added), int(removed))
    return changes


def _untracked(root, rels):
    result = git(root, 'ls-files', '-z', '--others', '--exclude-standard', '--', *rels)
    if result.returncode != 0:
        return set()
    return {rel for rel in result.stdout.decode('utf-8', 'replace').split('\0') if rel}


def stats(paths):
    """Per file: status (modified, untracked, deleted, binary, clean, norepo) and the lines added and removed."""
    cache, by_root, result = {}, {}, {}
    for path in paths[:200]:
        if not isinstance(path, str) or not os.path.isabs(path):
            continue
        root = repo_root(path, cache)
        if root is None:
            result[path] = {'status': 'norepo'}
            continue
        by_root.setdefault(root, []).append(path)
    for root, files in by_root.items():
        rels = {_relative(path, root): path for path in files}
        try:
            changes = _tracked_changes(root, list(rels))
            untracked = _untracked(root, list(rels))
        except (OSError, subprocess.SubprocessError):
            changes, untracked = {}, set()
        for rel, path in rels.items():
            if rel in untracked:
                lines = _text_lines(path)
                result[path] = ({'status': 'binary'} if lines is None else
                                {'status': 'untracked', 'added': len(lines), 'removed': 0})
            elif rel in changes:
                counts = changes[rel]
                if counts is None:
                    result[path] = {'status': 'binary'}
                else:
                    status = 'modified' if os.path.exists(path) else 'deleted'
                    result[path] = {'status': status, 'added': counts[0], 'removed': counts[1]}
            else:
                result[path] = {'status': 'clean'}
    return result


def _new_file_diff(path, rel):
    lines = _text_lines(path)
    if lines is None:
        return {'status': 'binary', 'text': ''}
    head = [f'--- /dev/null', f'+++ b/{rel}', f'@@ -0,0 +1,{len(lines)} @@']
    return {'status': 'untracked', 'text': '\n'.join(head + ['+' + line for line in lines])}


def diff(path):
    """The file's unified diff against HEAD, cut at DIFF_LIMIT."""
    root = repo_root(path)
    if root is None:
        return {'status': 'norepo', 'text': ''}
    rel = _relative(path, root)
    if rel in _untracked(root, [rel]):
        result = _new_file_diff(path, rel)
    else:
        found = git(root, 'diff', '--no-color', '--no-ext-diff', '--no-renames', '-U3', 'HEAD', '--', rel)
        if found.returncode != 0:
            found = git(root, 'diff', '--no-color', '--no-ext-diff', '--no-renames', '-U3', '--', rel)
        text = found.stdout.decode('utf-8', 'replace') if found.returncode == 0 else ''
        if not text.strip():
            result = {'status': 'clean', 'text': ''}
        elif '\nBinary files ' in text or text.startswith('Binary files '):
            result = {'status': 'binary', 'text': ''}
        else:
            result = {'status': 'modified' if os.path.exists(path) else 'deleted', 'text': text}
    truncated = len(result['text'].encode('utf-8')) > DIFF_LIMIT
    if truncated:
        result['text'] = result['text'].encode('utf-8')[:DIFF_LIMIT].decode('utf-8', 'ignore')
        result['text'] = result['text'][:result['text'].rfind('\n')]
    return {**result, 'truncated': truncated, 'repo': root}


def main(args):
    if args[:1] == ['stats'] and len(args) == 2:
        paths = json.loads(args[1])
        if not isinstance(paths, list):
            raise ValueError('파일 목록이 올바르지 않습니다.')
        print(json.dumps(stats(paths), ensure_ascii=False, separators=(',', ':')))
    elif args[:1] == ['diff'] and len(args) == 2 and os.path.isabs(args[1]):
        print(json.dumps(diff(args[1]), ensure_ascii=False, separators=(',', ':')))
    else:
        raise ValueError('Usage: diff.py stats JSON | diff PATH')


if __name__ == '__main__':
    try:
        main(sys.argv[1:])
    except (ValueError, OSError, subprocess.SubprocessError) as error:
        print(str(error), file=sys.stderr)
        sys.exit(1)
