import importlib.util
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'mods' / 'agent-browser'))
spec = importlib.util.spec_from_file_location('agent_ports', ROOT / 'mods' / 'agent-ports' / 'ports.py')
agent_ports = importlib.util.module_from_spec(spec)
spec.loader.exec_module(agent_ports)
import processes  # noqa: E402


class AgentPortsTests(unittest.TestCase):
    def test_each_platform_listing_maps_pids_to_ports(self):
        lsof = 'p70\nf20\nn*:5173\np71\nn127.0.0.1:9229\nn[::1]:9229\np80\nn192.168.0.5:8080\n'
        self.assertEqual(agent_ports.parse_lsof(lsof), {
            70: {('localhost', 5173)}, 71: {('localhost', 9229)}, 80: {('192.168.0.5', 8080)}})
        ss = ('LISTEN 0 511 *:5173 *:* users:(("node",pid=70,fd=20))\n'
              'LISTEN 0 128 [::1]:9229 [::]:* users:(("node",pid=71,fd=3),("node",pid=72,fd=3))\n')
        self.assertEqual(agent_ports.parse_ss(ss), {
            70: {('localhost', 5173)}, 71: {('localhost', 9229)}, 72: {('localhost', 9229)}})
        netstat = ('  Proto  Local Address          Foreign Address        State           PID\n'
                   '  TCP    0.0.0.0:5173           0.0.0.0:0              LISTENING       70\n'
                   '  TCP    [::]:5173              [::]:0                 LISTENING       70\n'
                   '  TCP    127.0.0.1:50000        127.0.0.1:5173         ESTABLISHED     99\n'
                   '  UDP    0.0.0.0:5353           *:*                                    12\n')
        self.assertEqual(agent_ports.parse_netstat(netstat), {70: {('localhost', 5173)}})

    def test_a_shell_reports_the_ports_of_its_children_once_each(self):
        table = processes.parse_table('\n'.join(
            f'{pid} {parent} {pid} 501 Wed Dec  9 13:06:59 2026 S {command}' for pid, parent, command in [
                (60, 1, 'claude'), (70, 60, 'npm run dev'), (71, 70, 'node vite'), (72, 71, 'esbuild'),
                (80, 60, 'pytest'), (90, 1, 'node other')]))
        sockets = {71: {('localhost', 5173), ('127.0.0.1', 5173)}, 72: {('localhost', 9229)}, 90: {('localhost', 3000)}}
        with patch.object(agent_ports, 'listening', return_value=sockets), \
                patch.object(processes, 'process_table', return_value=table):
            result = agent_ports.ports([70, 80, 'x', 1])
        self.assertEqual(result, {'70': [{'port': 5173, 'host': 'localhost'}, {'port': 9229, 'host': 'localhost'}]})

    def test_nothing_to_ask_skips_the_socket_scan(self):
        with patch.object(agent_ports, 'listening') as scan:
            self.assertEqual(agent_ports.ports([]), {})
        scan.assert_not_called()


if __name__ == '__main__':
    unittest.main()
