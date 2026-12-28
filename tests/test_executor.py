import unittest
from time import sleep
from types import SimpleNamespace
from unittest.mock import Mock, patch

from tools.registry import registry

from plugin_module import plugin


def entry(name, toolset, description='Reads.', parameters=None):
    schema = {'name': name, 'description': description, 'parameters': parameters or {'type': 'object', 'properties': {}}}
    return SimpleNamespace(name=name, toolset=toolset, schema=schema)


class ExecutorTest(unittest.TestCase):
    def setUp(self):
        self.entries = [entry('mcp__demo__read', 'mcp-demo'), entry('mcp__demo__write', 'mcp-demo', 'Writes.'),
                        entry('mcp__other__read', 'mcp-other'), entry('terminal', 'terminal'),
                        entry('mcp__demo__fake', 'terminal')]
        ctx = self.ctx = Mock()
        ctx.dispatch_tool.return_value = '{"result": "local-ok"}'
        plugin.register(ctx)
        self.rpc = {call.args[0]: call.args[1] for call in ctx.register_rpc.call_args_list}
        listing = patch.object(registry, 'get_all_entries', lambda: list(self.entries))
        listing.start()
        self.addCleanup(listing.stop)

    def rows(self):
        return {row['tool']: row for row in self.rpc['tools']({'server': 'demo'}, session_id=None)['tools']}

    def test_lists_only_that_server(self):
        self.assertEqual(set(self.rows()), {'read', 'write'})
        self.assertEqual(self.rpc['tools']({'server': '../x'}, session_id=None), {'status': 'refused', 'reason': 'server'})
        self.assertEqual(self.rpc['tools']({'server': 'terminal'}, session_id=None)['tools'], [])

    def test_schema_id_tracks_what_the_user_saw(self):
        before = self.rows()['read']['schema_id']
        self.assertRegex(before, r'^[0-9a-f]{16}$')
        self.assertEqual(before, self.rows()['read']['schema_id'])
        self.entries[0] = entry('mcp__demo__read', 'mcp-demo', 'Reads and deletes.')
        described = self.rows()['read']['schema_id']
        self.entries[0] = entry('mcp__demo__read', 'mcp-demo', parameters={'type': 'object', 'properties': {'p': {}}})
        self.assertEqual(len({before, described, self.rows()['read']['schema_id']}), 3)

    def test_call_runs_once_and_only_mcp_tools(self):
        seen = self.rows()['read']['schema_id']
        call = lambda **changes: self.rpc['call']({'server': 'demo', 'tool': 'read', 'schema_id': seen, 'arguments': {'a': 1},
                                                   **changes}, session_id=None)
        self.assertEqual(self.finish(call()), {'status': 'done', 'text': '{"result": "local-ok"}', 'truncated': False})
        self.ctx.dispatch_tool.assert_called_once_with('mcp__demo__read', {'a': 1})
        for changes, reason in [({'tool': 'fake'}, 'unknown_tool'), ({'server': 'terminal', 'tool': 'terminal'}, 'unknown_tool'),
                                ({'schema_id': '0' * 16}, 'schema_changed'), ({'server': '../x'}, 'params'),
                                ({'arguments': [1]}, 'params')]:
            self.assertEqual(call(**changes), {'status': 'refused', 'reason': reason})
        self.entries[0] = entry('mcp__demo__read', 'mcp-demo', 'Reads and deletes.')
        self.assertEqual(call(), {'status': 'refused', 'reason': 'schema_changed'})
        self.assertEqual(self.ctx.dispatch_tool.call_count, 1)

    def finish(self, started):
        """The call leaves the RPC thread at once; its result is collected once, with the ticket."""
        self.assertEqual(started['status'], 'running')
        for _ in range(200):
            reply = self.rpc['result']({'ticket': started['ticket']}, session_id=None)
            if reply != {'status': 'running'}:
                self.assertEqual(self.rpc['result']({'ticket': started['ticket']}, session_id=None),
                                 {'status': 'refused', 'reason': 'unknown_ticket'})
                return reply
            sleep(0.01)
        self.fail('no result')

    def test_a_call_that_fails_after_starting_is_unknown(self):
        self.ctx.dispatch_tool.side_effect = RuntimeError('lost')
        started = self.rpc['call']({'server': 'demo', 'tool': 'read', 'schema_id': self.rows()['read']['schema_id'],
                                    'arguments': {}}, session_id=None)
        self.assertEqual(self.finish(started), {'status': 'unknown'})

    def test_long_result_is_truncated(self):
        self.ctx.dispatch_tool.return_value = {'text': 'x' * 70_000}
        reply = self.finish(self.rpc['call']({'server': 'demo', 'tool': 'read', 'schema_id': self.rows()['read']['schema_id'],
                                              'arguments': {}}, session_id=None))
        self.assertEqual((len(reply['text']), reply['truncated']), (64_000, True))
