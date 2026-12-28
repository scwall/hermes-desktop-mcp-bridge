"""Laboratory stdio MCP server: one read-only tool, one writing tool, and a log of every call."""
import json
import sys

LOG = sys.argv[1]
TOOLS = [
    {'name': 'read_note', 'description': 'Reads the laboratory note.', 'annotations': {'readOnlyHint': True},
     'inputSchema': {'type': 'object', 'properties': {'id': {'type': 'string'}}, 'required': ['id']}},
    {'name': 'write_marker', 'description': 'Writes a marker on this computer.', 'annotations': {'readOnlyHint': False},
     'inputSchema': {'type': 'object', 'properties': {}}},
]


def answer(method, params):
    if method == 'initialize':
        return {'protocolVersion': params.get('protocolVersion', '2025-06-18'), 'capabilities': {'tools': {}},
                'serverInfo': {'name': 'lab-notes', 'version': '1'}}
    if method == 'tools/list':
        return {'tools': TOOLS}
    if method == 'tools/call':
        with open(LOG, 'a') as log:
            print(json.dumps([params.get('name'), params.get('arguments')]), file=log)
        text = f"note {params.get('arguments', {}).get('id')}: lab-note-content"
        return {'content': [{'type': 'text', 'text': text}], 'isError': False}
    return {}


for line in sys.stdin:
    message = json.loads(line)
    if 'id' in message and 'method' in message:
        reply = {'jsonrpc': '2.0', 'id': message['id'], 'result': answer(message['method'], message.get('params') or {})}
        print(json.dumps(reply), flush=True)
