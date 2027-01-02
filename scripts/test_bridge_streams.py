"""Regression tests for bridge flow control and command completion."""
from io import BytesIO
import unittest
from unittest.mock import MagicMock, patch

if __package__:
    from . import linux_bridge as bridge
else:
    import linux_bridge as bridge


class RemoteStreamTests(unittest.TestCase):
    def test_drain_even_when_both_streams_exceed_storage_limit(self):
        out = BytesIO(b'x' * 230000)
        err = BytesIO(b'y' * 110000)
        out.channel = MagicMock()
        out.channel.recv_exit_status.return_value = 17
        result = bridge._read_paramiko_streams(out, err, 313)
        self.assertEqual(result, (b'x' * 313, b'y' * 313, 17))
        self.assertEqual((out.tell(), err.tell()), (230000, 110000))

    def test_nonzero_ssh_command_is_not_success(self):
        client = MagicMock()
        client.exec_command.return_value = (MagicMock(), MagicMock(), MagicMock())
        with patch.object(bridge, 'create_ssh_client', return_value=client), \
             patch.object(bridge, '_read_paramiko_streams', return_value=(b'', b'failed', 7)):
            result = bridge.handle_exec_cmd({'command': 'exit 7'})
        self.assertFalse(result['ok'])
        self.assertEqual(result['exit_code'], 7)
        client.close.assert_called_once()

    def test_incomplete_probe_is_not_a_connection(self):
        with patch.object(bridge, 'run_wsl_command', return_value=(2, 'partial', 'failed')):
            with self.assertRaises(RuntimeError):
                bridge.handle_test({'is_wsl': True})
        client = MagicMock()
        client.exec_command.return_value = (MagicMock(), MagicMock(), MagicMock())
        with patch.object(bridge, 'create_ssh_client', return_value=client), \
             patch.object(bridge, '_read_paramiko_streams', return_value=(b'partial', b'', 2)):
            with self.assertRaises(RuntimeError):
                bridge.handle_test({})
        client.close.assert_called_once()

    def test_stderr_read_failure_propagates(self):
        out = BytesIO()
        out.channel = MagicMock()
        err = MagicMock()
        err.read.side_effect = TimeoutError('read timeout')
        with self.assertRaises(TimeoutError):
            bridge._read_paramiko_streams(out, err)
        out.channel.close.assert_called_once()

class SchedulerPreviewTests(unittest.TestCase):
    def test_directives_are_before_first_shell_statement(self):
        for scheduler, prefix in [('slurm', '#SBATCH'), ('pbs', '#PBS'), ('sge', '#$')]:
            with self.subTest(scheduler=scheduler):
                preview = bridge.handle_hpc_gen_job({
                    'software': 'multiwfn', 'input_file': 'water.fch',
                    'scheduler': scheduler, 'allowed_workdir': '~/work',
                    'cpus': 12, 'max_cpus_safe': 2, 'mem_gb': 16, 'max_mem_gb_safe': 4,
                })
                self.assertTrue(preview['preview_only'])
                self.assertEqual((preview['cpus'], preview['mem_gb']), (2, 4))
                lines = preview['script'].splitlines()
                first = next(i for i, l in enumerate(lines) if l and not l.startswith('#'))
                directives = [i for i, l in enumerate(lines) if l.startswith(prefix)]
                self.assertTrue(directives)
                self.assertLess(max(directives), first)
                self.assertIn('case "$SUBMIT_DIR/" in', lines)
                self.assertIn('mktemp -d', preview['script'])
                if scheduler == 'slurm':
                    self.assertIn('#SBATCH --ntasks=1', lines)
                    self.assertIn('#SBATCH --cpus-per-task=2', lines)
