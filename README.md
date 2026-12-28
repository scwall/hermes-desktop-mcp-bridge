# Local MCP — your computer's MCP servers for your remote agents

[Français](README.fr.md)

An agent that runs on another machine (a NAS, a server) can list and call the MCP tools installed on the computer you chat from. Everything goes through the Hermes Desktop window that shows the conversation: no open port, no permanent service, no Kanban.

The interface follows the language of Hermes Desktop. English is the reference; French is included.

![The Local MCP settings page](docs/settings.png)

One row per agent, one switch per MCP server of your computer (here a test server with two tools).

## What the agent sees

Three tools, in the `desktop_mcp` toolset:

- `desktop_mcp_inventory`: the servers you gave this agent. With nothing given, it answers `no_grant` at once and the agent sends you to the settings; nothing opens in the conversation.
- `desktop_mcp_tools`: the allowed tools of one server (name, description, read-only or not, fingerprint). With a tool name, it also returns that tool's parameters schema.
- `desktop_mcp_call`: calls an allowed tool.

The agent does not see your computer's servers as tools of its own: Hermes freezes the tool list when a conversation starts.

## Giving tools to an agent

In Hermes Desktop, on your computer: Settings ▸ Plugins ▸ Local MCP (or Ctrl+K, “Local MCP: choose the tools of each agent”). The page lists the agents, one row each, grouped by machine. On each row, one switch per MCP server of your computer gives every tool of that server; “Details” lets you tick only some. Each change is saved at once.

The servers offered are those of the computer's local `default` profile (or its only profile).

- The choice applies to that agent, in all its conversations opened from this computer, for every ticked tool, including those that modify things, with no confirmation on each call.
- It is kept on your computer, in the plugin's Hermes Desktop storage, never on the agent's machine. It survives a restart. Disabling the plugin stops every call without erasing the choice.
- The page lists the agents of the other connected machines, plus the one on screen. Another agent, or the same agent seen from another computer, has nothing until you give it something.
- A “Local MCP: …” bar above the composer recalls what the agent on screen may call, with “Settings” and “Revoke”.
- “read-only” and “modifies” come from the MCP server itself. No label means the server did not say; it does not mean safe.
- If a tool's definition changes after your choice, its call is refused until you give it again. A tool added to the server later is not given automatically.
- A request is only served while the window is open on that agent.

Accepted limit: opening the conversation yourself does not protect you from what the agent does while it runs. If its machine is compromised, or if it follows a rigged instruction read on a web page, it can call the ticked tools as long as a window is open on it. Only tick what you would accept to see called without you.

## What leaves your computer

The names of the servers you gave, the names, descriptions and schemas of the ticked tools, and the result of each call (text, 64,000 characters at most). These stay in the conversation history. Commands, launch arguments, environment variables and unticked servers do not leave.

A call whose answer is lost is reported as `unknown`: it may have run. It is never retried automatically.

## Installation

Clone this repository. The package is unified: `__init__.py` for the agent and for the computer, `desktop/plugin.js` for the window.

On the machine where the agent runs, in every profile that should be able to ask:

```sh
mkdir -p ~/.hermes/profiles/<profile>/plugins/mcp-local
cp {plugin.yaml,__init__.py} ~/.hermes/profiles/<profile>/plugins/mcp-local/
hermes -p <profile> plugins enable mcp-local --no-allow-tool-override
```

On your computer, in the local profile whose MCP servers you share, then for the window:

```sh
mkdir -p ~/.hermes/plugins/mcp-local ~/.hermes/desktop-plugins/mcp-local
cp {plugin.yaml,__init__.py} ~/.hermes/plugins/mcp-local/
hermes plugins enable mcp-local --no-allow-tool-override
cp desktop/plugin.js ~/.hermes/desktop-plugins/mcp-local/plugin.js
```

Then Ctrl+K ▸ “Reload desktop plugins” and enable “Local MCP” in the Hermes Desktop plugins. The agent's tools only appear in a new conversation.

## Uninstall

`hermes -p <profile> plugins remove mcp-local` on each machine, and delete `~/.hermes/desktop-plugins/mcp-local/` on your computer. The saved choices stay in Hermes Desktop's local storage (key `hermes.plugin.mcp-local.grants`); turning the switches off before uninstalling erases them.

## Tests

```sh
python3 -B -m unittest discover -s tests -v
node --test tests/settings.browser.mjs
```

`python3` must be the one of the Hermes environment. The window test expects `ESBUILD_MODULE`, `PLAYWRIGHT_MODULE`, `REACT_NODE_MODULES` and `CHROMIUM_EXECUTABLE`, and uses a simulated SDK: it does not replace a trial in Hermes Desktop.

Laboratory with no real computer and no model (Linux): the installed Hermes Desktop, in an isolated network namespace, with a disposable profile and a test stdio MCP server.

```sh
PLAYWRIGHT_CORE=<playwright-core folder> HERMES_PYTHON=<python of the Hermes environment> bash tests/electron.sh
```

It plays the settings page, the listing, a call, the refusals, the revocation and a reload, and leaves screenshots in `.lab/`. Both halves of the plugin share one profile there and a laboratory RPC stands in for the model: it proves neither the path between two machines nor a call by a real agent.

## License

[MIT](LICENSE)
