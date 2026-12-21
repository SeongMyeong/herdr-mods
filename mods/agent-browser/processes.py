"""List and signal processes owned by one local Herdr agent."""
from dataclasses import dataclass
import ctypes
from functools import lru_cache
import hashlib
import json
import os
from pathlib import Path
import re
import signal
import subprocess
import sys
import time


WINDOWS = sys.platform == 'win32'
SHELLS = {'ash', 'bash', 'cmd', 'dash', 'fish', 'ksh', 'nu', 'powershell', 'pwsh', 'sh', 'tcsh', 'zsh'}
RUN_TOKEN = re.compile(r'[0-9a-f]{24}')
pidfd_open = getattr(os, 'pidfd_open', None)


def executable_name(path):
    name = os.path.basename(path).lstrip('-').lower()
    if WINDOWS:
        name = re.sub(r'\.(?:exe|cmd|bat)$', '', name.rsplit('\\', 1)[-1])
    return 'claude' if name == 'claude-code' else name


@dataclass(frozen=True)
class Process:
    pid: int
    parent: int
    group: int
    uid: int
    started: str
    command: str
    image: str = ''

    @property
    def executable(self):
        # Windows quotes paths with spaces, so prefer the image name it reports.
        return executable_name(self.image or self.command.split(maxsplit=1)[0])

    @property
    def started_ms(self):
        """Start time in epoch milliseconds, or None when the table's format is unknown."""
        try:
            if self.started.isdigit():
                # Windows FILETIME: 100 ns ticks since 1601.
                return int(int(self.started) / 10000 - 11644473600000)
            return int(time.mktime(time.strptime(self.started, '%a %b %d %H:%M:%S %Y')) * 1000)
        except (ValueError, OverflowError):
            return None

    def describe(self, version):
        key = f'{self.pid}\0{self.uid}\0{self.started}\0{self.command}'.encode()
        identity = f'{version}:{hashlib.sha256(key).hexdigest()}'
        return {'pid': self.pid, 'parent': self.parent, 'command': self.command, 'identity': identity,
                'startedAt': self.started_ms}


def parse_table(text):
    processes = {}
    for line in text.splitlines():
        fields = line.split(maxsplit=10)
        if len(fields) != 11 or fields[9].startswith('Z'):
            continue
        try:
            pid, parent, group, uid = map(int, fields[:4])
        except ValueError:
            continue
        processes[pid] = Process(pid, parent, group, uid, ' '.join(fields[4:9]), fields[10])
    return processes


def parse_windows_table(text):
    """Win32_Process rows. Windows has no process groups, so each PID is its own."""
    rows = json.loads(text or '[]')
    processes = {}
    for row in rows if isinstance(rows, list) else [rows]:
        try:
            pid, parent = int(row['ProcessId']), int(row['ParentProcessId'])
        except (KeyError, TypeError, ValueError):
            continue
        image = row.get('Name') or ''
        processes[pid] = Process(pid, parent, pid, 0, str(row.get('CreationDate') or ''),
                                 row.get('CommandLine') or image, image)
    return processes


def process_table():
    if WINDOWS:
        script = ('[Console]::OutputEncoding=[Text.Encoding]::UTF8;'
                  'Get-CimInstance Win32_Process|Select-Object ProcessId,ParentProcessId,Name,CommandLine,'
                  '@{n="CreationDate";e={if($_.CreationDate){$_.CreationDate.ToFileTimeUtc()}}}'
                  '|ConvertTo-Json -Compress')
        result = subprocess.run(['powershell.exe', '-NoProfile', '-NonInteractive', '-Command', script],
                                capture_output=True, text=True, encoding='utf-8', errors='replace',
                                check=True, timeout=8, creationflags=0x08000000)
        return parse_windows_table(result.stdout)
    result = subprocess.run(['/bin/ps', '-axww', '-o', 'pid=,ppid=,pgid=,uid=,lstart=,stat=,command='],
                            capture_output=True, text=True, errors='replace', check=True, timeout=3,
                            env={**os.environ, 'LC_ALL': 'C'})
    return parse_table(result.stdout)


@lru_cache(maxsize=1)
def libproc():
    return ctypes.CDLL('/usr/lib/libproc.dylib')


def windows_start(pid):
    """Creation time in FILETIME ticks, which differs when Windows reuses a PID."""
    kernel = ctypes.WinDLL('kernel32', use_last_error=True)
    kernel.OpenProcess.restype = ctypes.c_void_p
    handle = kernel.OpenProcess(0x1000, False, pid)  # PROCESS_QUERY_LIMITED_INFORMATION
    if not handle:
        return None
    try:
        times = [ctypes.c_uint64() for _ in range(4)]
        if not kernel.GetProcessTimes(ctypes.c_void_p(handle), *(ctypes.byref(t) for t in times)):
            return None
        return str(times[0].value)
    finally:
        kernel.CloseHandle(ctypes.c_void_p(handle))


def process_version(pid):
    if WINDOWS:
        return windows_start(pid)
    if sys.platform.startswith('linux'):
        try:
            # Field 22 is start time in clock ticks. The executable name may contain spaces.
            fields = Path(f'/proc/{pid}/stat').read_bytes().rsplit(b')', 1)[1].split()
            return fields[19].decode('ascii')
        except (OSError, IndexError):
            return None
    if sys.platform == 'darwin':
        # PROC_PIDUNIQIDENTIFIERINFO carries the kernel's PID version at byte 32.
        data = ctypes.create_string_buffer(56)
        if libproc().proc_pidinfo(pid, 17, ctypes.c_uint64(0), data, len(data)) == len(data):
            return str(int.from_bytes(data[32:36], sys.byteorder))
    return None


def signal_process(pid, version, signum, descriptor):
    if descriptor is not None:
        signal.pidfd_send_signal(descriptor, signum)
    elif sys.platform == 'darwin':
        # Darwin's signal API checks both PID and generation before delivering the signal.
        token = (ctypes.c_uint32 * 8)()
        token[5], token[7] = pid, int(version)
        error = libproc().proc_signal_with_audittoken(token, signum)
        if error:
            raise OSError(error, os.strerror(error))
    else:
        if process_version(pid) != version:
            raise ProcessLookupError('프로세스가 종료되었거나 실행 정보가 변경되었습니다.')
        # On Windows every signal number ends the process with TerminateProcess.
        os.kill(pid, signum)


def has_run_token(pid, token):
    marker = f'HERDR_BROWSER_RUN={token}'.encode()
    if sys.platform.startswith('linux'):
        try:
            return marker in Path(f'/proc/{pid}/environ').read_bytes().split(b'\0')
        except OSError:
            return False
    if sys.platform == 'darwin':
        libc = ctypes.CDLL(None)
        # KERN_PROCARGS2 is argc, the executable path, padding, argv, then envp.
        mib = (ctypes.c_int * 3)(1, 49, pid)
        buffer = ctypes.create_string_buffer(os.sysconf('SC_ARG_MAX'))
        length = ctypes.c_size_t(len(buffer))
        if libc.sysctl(mib, 3, buffer, ctypes.byref(length), None, 0) != 0:
            return False
        data = ctypes.string_at(buffer, length.value)
        argc = int.from_bytes(data[:4], sys.byteorder)
        _, separator, tail = data[4:].partition(b'\0')
        env = tail.lstrip(b'\0').split(b'\0')[argc:] if separator and argc else ()
        return marker in env
    return False


def owned_processes(terminal, program, by_pid=None):
    if terminal['state'] != 'live':
        return []
    by_pid = process_table() if by_pid is None else by_pid
    # Windows rows carry no owner. Ancestry from the terminal still scopes the list.
    uid = 0 if WINDOWS else os.geteuid()
    terminal_root = by_pid.get(terminal.get('pid'))
    if not terminal_root or terminal_root.uid != uid:
        return []
    agent = executable_name(program)
    token = (terminal.get('labels') or {}).get('agent-browser.run', '')
    tracked = RUN_TOKEN.fullmatch(token)
    children = {}
    for process in by_pid.values():
        if process.uid == uid and process.pid > 1:
            children.setdefault(process.parent, []).append(process)

    def reaches_root(process):
        seen = set()
        while process and process.pid not in seen and process.uid == uid:
            if process.pid == terminal_root.pid:
                return True
            seen.add(process.pid)
            process = by_pid.get(process.parent)
        return False

    scope = terminal_root
    if scope.executable in SHELLS:
        foreground = terminal.get('foreground') or {}
        candidate = by_pid.get(foreground.get('pid'))
        if not candidate or candidate.pid == scope.pid or not reaches_root(candidate):
            return []
        scope = candidate
    frontier = [scope]
    visited = set()
    while frontier:
        candidates = [process for process in frontier if process.executable == agent]
        if len(candidates) > 1:
            return []
        if candidates:
            root, = candidates
            break
        visited.update(process.pid for process in frontier)
        frontier = [child for process in frontier for child in children.get(process.pid, ()) if child.pid not in visited]
    else:
        return []

    protected = {root.pid, terminal_root.pid}
    pending = list(children.get(root.pid, ()))
    if tracked:
        orphans = children.get(1, ()) if sys.platform == 'darwin' else by_pid.values()
        pending.extend(proc for proc in orphans if proc.uid == uid and proc.pid > 1 and not reaches_root(proc)
                       and has_run_token(proc.pid, token))
    rows = []
    seen = protected
    while pending:
        process = pending.pop()
        if process.pid in seen:
            continue
        seen.add(process.pid)
        pending.extend(children.get(process.pid, ()))
        if process.group == root.group and process.executable == agent:
            # CLI wrappers can start the actual agent in the same process group.
            continue
        version = process_version(process.pid)
        if version is not None:
            rows.append(process.describe(version))
    return sorted(rows, key=lambda row: row['pid'])


def stop_process(terminal, program, pid, identity, force):
    if pid <= 1:
        raise ValueError('프로세스가 종료되었거나 실행 정보가 변경되었습니다.')
    descriptor = pidfd_open(pid) if pidfd_open else None
    try:
        if not any(row['pid'] == pid and row['identity'] == identity for row in owned_processes(terminal, program)):
            raise ValueError('프로세스가 종료되었거나 실행 정보가 변경되었습니다.')
        version, _, _ = identity.partition(':')
        # Windows defines no SIGKILL, and its SIGTERM is already a forced stop.
        signum = signal.SIGKILL if force and hasattr(signal, 'SIGKILL') else signal.SIGTERM
        signal_process(pid, version, signum, descriptor)
    finally:
        if descriptor is not None:
            os.close(descriptor)
