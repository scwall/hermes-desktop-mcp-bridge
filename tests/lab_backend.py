"""Laboratory only: stands in for the model. Installed as the plugin's __init__ in a disposable profile,
it loads the real plugin (copied beside it as backend.py) and adds one RPC that calls an agent tool
for a given chat, exactly as the dispatcher would."""
import json
import os
from pathlib import Path

from . import backend


def register(ctx):
    if os.getenv('HERMES_HOME') != str(Path.home() / '.hermes') or os.getenv('MCP_LOCAL_LAB') != '1':
        return
    handlers = {}

    class Recording:
        def __getattr__(self, name):
            return getattr(ctx, name)

        def register_tool(self, **tool):
            handlers[tool['name']] = tool['handler']
            return ctx.register_tool(**tool)

    backend.register(Recording())

    jobs = backend.Jobs()

    def ask(params, **_context):
        handler, arguments, session = handlers[params['tool']], params.get('arguments') or {}, params['session']
        return {'ticket': jobs.start(lambda: json.loads(handler(arguments, session_id=session)))}

    ctx.register_rpc('lab', ask)
    ctx.register_rpc('lab_result', lambda params, **_context: jobs.take(params['ticket']))
