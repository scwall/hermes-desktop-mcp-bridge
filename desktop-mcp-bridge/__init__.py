"""MCP servers of the user's own computer, used from the conversation they are viewing.

Two halves live in this one package. Where the conversation runs, three agent tools ask the
Desktop window showing the chat (``ctx.request_client``). On the user's computer, plugin RPCs let
that window list and run the tools of the local profile's MCP servers. The user gives tools to an
agent in the window's settings, which keeps the choice on that computer; neither half can widen it.
"""
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import json
import logging
import re
from secrets import token_hex

NAME = re.compile(r'[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,95}')
SCHEMA_ID = re.compile(r'[0-9a-f]{16}')
STATES = ('connected', 'disabled', 'connecting', 'failed', 'lazy', 'configured')
MAX_REPLY_CHARS = 64_000
log = logging.getLogger('desktop-mcp-bridge')


def _is_name(value):
    return isinstance(value, str) and NAME.fullmatch(value) is not None


# --- On the user's computer: the local profile's MCP tools -------------------------------------

def schema_id(description, parameters):
    """Fingerprint of what the user saw when they ticked the tool."""
    canonical = json.dumps({'description': description, 'parameters': parameters},
                           sort_keys=True, separators=(',', ':'))
    return sha256(canonical.encode()).hexdigest()[:16]


def local_tools(server, entries):
    """``{tool: (registry name, row)}`` for one MCP server, from registry entries."""
    from tools.mcp.schema import MCP_TOOL_NAME_PREFIX, sanitize_mcp_name_component
    prefix = f'{MCP_TOOL_NAME_PREFIX}{sanitize_mcp_name_component(server)}__'
    found = {}
    for entry in entries:
        if entry.toolset != f'mcp-{server}' or not entry.name.startswith(prefix):
            continue
        tool = entry.name[len(prefix):]
        if not _is_name(tool) or len(found) >= 256:
            continue
        description = str(entry.schema.get('description') or '')[:600]
        parameters = entry.schema.get('parameters') or {'type': 'object', 'properties': {}}
        found[tool] = (entry.name, {'tool': tool, 'description': description, 'parameters': parameters,
                                    'schema_id': schema_id(description, parameters)})
    return found


class Jobs:
    """Work started by one RPC and collected by a later one. Plugin RPCs run on the thread that reads
    every request of the window, so anything slow has to leave it."""

    def __init__(self):
        self._pool = ThreadPoolExecutor(max_workers=2, thread_name_prefix='desktop-mcp-bridge')
        self._futures = {}

    def start(self, job):
        """The ticket to collect *job*'s result with, or None when too many results wait."""
        if len(self._futures) >= 8:
            return None
        ticket = token_hex(16)
        self._futures[ticket] = self._pool.submit(job)
        return ticket

    def take(self, ticket):
        future = self._futures.get(ticket)
        if future is None:
            return {'status': 'refused', 'reason': 'unknown_ticket'}
        if not future.done():
            return {'status': 'running'}
        del self._futures[ticket]
        try:
            return future.result()
        except Exception:
            return {'status': 'unknown'}  # it started: it may have acted


def _register_executor(ctx):
    from tools.registry import registry
    jobs = Jobs()

    def tools(params, **_context):
        server = params.get('server')
        if not _is_name(server):
            return {'status': 'refused', 'reason': 'server'}
        rows = local_tools(server, registry.get_all_entries())
        return {'status': 'ok', 'tools': [row for _, row in rows.values()]}

    def call(params, **_context):
        server, tool, arguments = params.get('server'), params.get('tool'), params.get('arguments')
        if not _is_name(server) or not _is_name(tool) or not isinstance(arguments, dict):
            return {'status': 'refused', 'reason': 'params'}
        found = local_tools(server, registry.get_all_entries()).get(tool)
        if found is None:
            return {'status': 'refused', 'reason': 'unknown_tool'}
        registry_name, row = found
        if params.get('schema_id') != row['schema_id']:
            return {'status': 'refused', 'reason': 'schema_changed'}

        def run():
            result = ctx.dispatch_tool(registry_name, arguments)
            text = result if isinstance(result, str) else json.dumps(result, ensure_ascii=False, default=str)
            return {'status': 'done', 'text': text[:MAX_REPLY_CHARS], 'truncated': len(text) > MAX_REPLY_CHARS}

        ticket = jobs.start(run)
        return {'status': 'running', 'ticket': ticket} if ticket else {'status': 'refused', 'reason': 'busy'}

    def result(params, **_context):
        return jobs.take(params.get('ticket'))

    ctx.register_rpc('tools', tools)
    ctx.register_rpc('call', call)
    ctx.register_rpc('result', result)


# --- Where the conversation runs: the agent's three tools -----------------------------------------

def _inventory_reply(reply):
    rows = reply.get('servers')
    if reply.get('status') != 'granted' or not isinstance(rows, list) or not 1 <= len(rows) <= 64:
        return None
    for row in rows:
        if not isinstance(row, dict) or set(row) != {'name', 'status', 'tools'}:
            return None
        if not _is_name(row['name']) or row['status'] not in STATES:
            return None
        if type(row['tools']) is not int or not 0 <= row['tools'] <= 256:
            return None
    return {'status': 'granted', 'servers': rows,
            'note': 'Tools the user ticked on their computer for this agent. Partial by design.'}


def _tools_reply(reply):
    rows = reply.get('tools')
    if reply.get('status') != 'ok' or not _is_name(reply.get('server')) or not isinstance(rows, list) or len(rows) > 256:
        return None
    for row in rows:
        if not isinstance(row, dict) or not {'tool', 'description', 'read_only', 'schema_id'} <= set(row):
            return None
        if set(row) - {'tool', 'description', 'read_only', 'schema_id', 'parameters', 'changed'}:
            return None
        if not _is_name(row['tool']) or not isinstance(row['description'], str):
            return None
        if row['read_only'] not in (True, False, None) or not isinstance(row['schema_id'], str):
            return None
        if SCHEMA_ID.fullmatch(row['schema_id']) is None or not isinstance(row.get('parameters', {}), dict):
            return None
    return {'status': 'ok', 'server': reply['server'], 'tools': rows}


def _call_reply(reply):
    if reply.get('status') != 'done' or not isinstance(reply.get('text'), str) or len(reply['text']) > MAX_REPLY_CHARS:
        return None
    return {'status': 'done', 'text': reply['text'], 'truncated': reply.get('truncated') is True}


def _register_conversation(ctx):
    from gateway.session_context import bound_session_env
    from hermes_cli.plugin_rpc import PluginClientRequestError

    def ask(kind, payload, check, session_id, timeout, *, may_have_run=False):
        """One question to the window showing this chat. Never repeated: a tool may have run."""
        # The dispatcher supplies session_id; the model only controls the payload.
        session = session_id if isinstance(session_id, str) and session_id else bound_session_env('HERMES_SESSION_ID')
        lost = {'status': 'unknown', 'replay': 'forbidden'} if may_have_run else {'status': 'unavailable'}
        if not session:
            result, step = {'status': 'unavailable'}, 'no_session'
        else:
            try:
                reply = ctx.request_client(session, kind, {'version': 1, **payload}, timeout=timeout)
            except PluginClientRequestError as error:
                result, step = lost, f'client_{error.reason}'
            else:
                reason = reply.get('reason') if isinstance(reply, dict) else None
                if isinstance(reason, str) and re.fullmatch(r'[a-z_]{1,16}', reason):
                    result, step = {'status': 'refused', 'reason': reason}, reason
                else:
                    checked = check(reply) if isinstance(reply, dict) else None
                    oversized = checked is not None and len(json.dumps(checked)) > MAX_REPLY_CHARS + 2_000
                    result, step = (lost, 'bad_reply') if checked is None or oversized else (checked, 'ok')
        log.info('%s %s (%s)', kind, result['status'], step)  # no tool name, no argument
        return json.dumps(result, ensure_ascii=False)

    def inventory(params, session_id=None, **_context):
        return ask('inventory', {}, _inventory_reply, session_id, 30)

    def tools(params, session_id=None, **_context):
        payload = {'server': params.get('server')}
        if params.get('tool') is not None:
            payload['tool'] = params['tool']
        return ask('tools', payload, _tools_reply, session_id, 30)

    def call(params, session_id=None, **_context):
        payload = {key: params.get(key) for key in ('server', 'tool', 'schema_id', 'arguments')}
        return ask('call', payload, _call_reply, session_id, 130, may_have_run=True)

    text = {'type': 'string'}
    definitions = (
        ('desktop_mcp_inventory', inventory, {}, [],
         'Call this first whenever the user asks about, or wants to use, the MCP servers or tools of the computer '
         'they are chatting from ("this computer", "my PC", "ce poste"). It is the only way to reach them: do not '
         'read their configuration through a shell instead. Returns the servers they allowed for this agent. '
         'On refused/no_grant or refused/revoked, nothing is allowed: tell the user to tick the tools for this agent '
         'in Hermes Desktop on that computer, Settings > Plugins > Local MCP, then stop.'),
        ('desktop_mcp_tools', tools, {'server': text, 'tool': text}, ['server'],
         'List the allowed tools of one server from desktop_mcp_inventory (name, description, read_only, schema_id). '
         'Pass tool to also get that tool\'s parameters schema.'),
        ('desktop_mcp_call', call, {'server': text, 'tool': text, 'schema_id': text, 'arguments': {'type': 'object'}},
         ['server', 'tool', 'schema_id', 'arguments'],
         'Run one allowed tool on the user\'s computer, with the schema_id from desktop_mcp_tools. It acts on their '
         'machine. Status "unknown" means it may have run: never retry it yourself, tell the user.'),
    )
    for name, handler, properties, required, description in definitions:
        ctx.register_tool(name=name, toolset='desktop_mcp', handler=handler, schema={
            'name': name, 'description': description,
            'parameters': {'type': 'object', 'properties': properties, 'required': required,
                           'additionalProperties': False}})


def register(ctx):
    if hasattr(ctx, 'register_tool') and hasattr(ctx, 'request_client'):
        _register_conversation(ctx)
    if hasattr(ctx, 'register_rpc') and hasattr(ctx, 'dispatch_tool'):
        _register_executor(ctx)
