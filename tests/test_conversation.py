import json
import unittest
from unittest.mock import Mock
from gateway.session_context import scoped_current_session_id
from hermes_cli.plugin_rpc import PluginClientRequestError

from plugin_module import plugin

SCHEMA = '0123456789abcdef'


class ConversationTest(unittest.TestCase):
    def setUp(self):
        ctx = self.ctx = Mock()
        plugin.register(ctx)
        self.tools = {call.kwargs['name']: call.kwargs['handler'] for call in ctx.register_tool.call_args_list}
        self.assertEqual(set(self.tools), {'desktop_mcp_inventory', 'desktop_mcp_tools', 'desktop_mcp_call'})
        self.call = {'server': 'local', 'tool': 'read', 'schema_id': SCHEMA, 'arguments': {'path': 'private-argument'}}

    def reply(self, name, value, params=None):
        self.ctx.request_client.reset_mock()
        self.ctx.request_client.side_effect = value if isinstance(value, Exception) else None
        self.ctx.request_client.return_value = value
        return json.loads(self.tools[name](params or {}, session_id='turn', task_id='other'))

    @scoped_current_session_id('chat')
    def test_inventory(self):
        row = dict(name='local', status='connected', tools=2)
        self.ctx.request_client.return_value = dict(status='granted', servers=[row])
        self.assertEqual(json.loads(self.tools['desktop_mcp_inventory']({}))['servers'], [row])
        self.ctx.request_client.assert_called_once_with('chat', 'inventory', {'version': 1}, timeout=30)
        for value in [dict(status='granted', servers=[dict(row, command='private')]), dict(status='granted', servers=[]), None]:
            self.assertEqual(self.reply('desktop_mcp_inventory', value), {'status': 'unavailable'})
        self.assertEqual(self.reply('desktop_mcp_inventory', dict(status='refused', reason='user')),
                         {'status': 'refused', 'reason': 'user'})

    @scoped_current_session_id('')
    def test_tools(self):
        row = dict(tool='read', description='Reads.', read_only=True, schema_id=SCHEMA)
        good = dict(status='ok', server='local', tools=[row])
        self.assertEqual(self.reply('desktop_mcp_tools', good, {'server': 'local'})['tools'], [row])
        self.ctx.request_client.assert_called_once_with('turn', 'tools', {'version': 1, 'server': 'local'}, timeout=30)
        self.reply('desktop_mcp_tools', good, {'server': 'local', 'tool': 'read'})
        self.assertEqual(self.ctx.request_client.call_args.args[2], {'version': 1, 'server': 'local', 'tool': 'read'})
        for bad in [dict(row, command='private'), dict(row, schema_id='short'), dict(row, tool='a b'),
                    dict(row, description='x' * 70_000)]:
            reply = self.reply('desktop_mcp_tools', dict(good, tools=[bad]), {'server': 'local'})
            self.assertEqual(reply, {'status': 'unavailable'})

    @scoped_current_session_id('')
    def test_call(self):
        done = self.reply('desktop_mcp_call', dict(status='done', text='ok', truncated=False), self.call)
        self.assertEqual(done, {'status': 'done', 'text': 'ok', 'truncated': False})
        self.ctx.request_client.assert_called_once_with('turn', 'call', {'version': 1, **self.call}, timeout=130)
        refused = self.reply('desktop_mcp_call', dict(status='refused', reason='not_granted'), self.call)
        self.assertEqual(refused, {'status': 'refused', 'reason': 'not_granted'})

    @scoped_current_session_id('')
    def test_uncertain_call_is_never_replayed(self):
        unknown = {'status': 'unknown', 'replay': 'forbidden'}
        for value in [PluginClientRequestError('gone', 'unanswered'), PluginClientRequestError('threw'),
                      dict(status='unknown'), dict(status='done', text=3), None]:
            with self.assertLogs('desktop-mcp-bridge', 'INFO') as logs:
                self.assertEqual(self.reply('desktop_mcp_call', value, self.call), unknown)
            self.assertEqual(self.ctx.request_client.call_count, 1)
            for secret in ('turn', 'read', 'private-argument'):
                self.assertNotIn(secret, logs.output[0])

    @scoped_current_session_id('')
    def test_no_session(self):
        for name in self.tools:
            self.ctx.request_client.reset_mock()
            self.assertEqual(json.loads(self.tools[name]({'session_id': 'other', **self.call})), {'status': 'unavailable'})
            self.ctx.request_client.assert_not_called()
