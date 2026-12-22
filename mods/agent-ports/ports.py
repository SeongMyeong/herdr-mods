#!/usr/bin/env python3
"""Agent Ports: the TCP ports an agent's shells listen on (Python 3.9+).

Agent Browser runs it once it finds this folder:
  ports.py ports '[pid, ...]'   {pid: [{"port": 5173, "host": "localhost"}, ...]} for each shell and its children
"""

import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'agent-browser'))
import processes  # noqa: E402 - Agent Browser's process table, shared with its shell list.

WINDOWS = os.name == 'nt'
QUIET = {'creationflags': 0x08000000} if WINDOWS else {}
# Addresses a browser on this computer reaches as localhost.
LOCAL = {'*', '0.0.0.0', '127.0.0.1', '::', '::1', '[::]', '[::1]', ''}


def _run(args):
    return subprocess.run(args, capture_output=True, text=True, encoding='utf-8', errors='replace',
                          timeout=10, stdin=subprocess.DEVNULL, **QUIET)


def _split(address):
    """'127.0.0.1:5173', '[::1]:5173', '*:5173' -> (host, port)."""
    host, _, port = address.rpartition(':')
    if not port.isdigit():
        return None
    host = host.strip('[]')
    return ('localhost' if host in LOCAL or host.startswith('%') else host), int(port)


def parse_lsof(text):
    """`lsof -Fpn` output: a p<pid> line, then n<address> lines for that process."""
    found, pid = {}, None
    for line in text.splitlines():
        if line.startswith('p') and line[1:].isdigit():
            pid = int(line[1:])
        elif line.startswith('n') and pid is not None:
            address = _split(line[1:].split('->')[0])
            if address:
                found.setdefault(pid, set()).add(address)
    return found


def parse_ss(text):
    """`ss -ltnpH`: State Recv-Q Send-Q Local Peer Process, with users:(("node",pid=12,fd=3))."""
    found = {}
    for line in text.splitlines():
        parts = line.split()
        if len(parts) < 5:
            continue
        address = _split(parts[3])
        for pid in re.findall(r'pid=(\d+)', line):
            if address:
                found.setdefault(int(pid), set()).add(address)
    return found


def parse_netstat(text):
    """Windows `netstat -ano`: Proto Local Foreign State PID, listening TCP rows only."""
    found = {}
    for line in text.splitlines():
        parts = line.split()
        if len(parts) == 5 and parts[0].upper().startswith('TCP') and parts[3].upper() == 'LISTENING' \
                and parts[4].isdigit():
            address = _split(parts[1])
            if address:
                found.setdefault(int(parts[4]), set()).add(address)
    return found


def listening():
    """{pid: {(host, port)}} for every listening TCP socket this user can see."""
    if WINDOWS:
        return parse_netstat(_run(['netstat', '-ano']).stdout)
    if shutil.which('lsof'):
        return parse_lsof(_run(['lsof', '-nP', '-iTCP', '-sTCP:LISTEN', '-Fpn']).stdout)
    if shutil.which('ss'):
        return parse_ss(_run(['ss', '-ltnpH']).stdout)
    return {}


def family(roots, table):
    """Each root pid with its descendants: a shell's dev server usually runs in a child."""
    children = {}
    for process in table.values():
        children.setdefault(process.parent, []).append(process.pid)
    result = {}
    for root in roots:
        seen, pending = set(), [root]
        while pending:
            pid = pending.pop()
            if pid in seen:
                continue
            seen.add(pid)
            pending.extend(children.get(pid, ()))
        result[root] = seen
    return result


def ports(pids):
    roots = [pid for pid in pids[:200] if isinstance(pid, int) and pid > 1]
    if not roots:
        return {}
    sockets = listening()
    if not sockets:
        return {}
    result = {}
    for root, members in family(roots, processes.process_table()).items():
        found = set()
        for pid in members:
            found |= sockets.get(pid, set())
        # One port bound on IPv4 and IPv6 is still one address in the browser.
        unique = {}
        for host, port in found:
            if port not in unique or host == 'localhost':
                unique[port] = host
        if unique:
            result[str(root)] = [{'port': port, 'host': unique[port]} for port in sorted(unique)]
    return result


def main(args):
    if args[:1] != ['ports'] or len(args) != 2:
        raise ValueError('Usage: ports.py ports JSON')
    pids = json.loads(args[1])
    if not isinstance(pids, list):
        raise ValueError('PID 목록이 올바르지 않습니다.')
    print(json.dumps(ports(pids), separators=(',', ':')))


if __name__ == '__main__':
    try:
        main(sys.argv[1:])
    except (ValueError, OSError, subprocess.SubprocessError) as error:
        print(str(error), file=sys.stderr)
        sys.exit(1)
