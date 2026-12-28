<p align="center"><img src="docs/banner.jpg" alt="Hermes carrying a key from a workshop to a distant temple"></p>

<h1 align="center"><img src="docs/logo.png" alt="" width="96"><br>Local MCP</h1>

<p align="center"><b>Your computer's MCP servers, for your Hermes agents that run somewhere else.</b><br>
<a href="README.fr.md">Français</a></p>

My agents live on a NAS. My MCP servers (my browser through Playwriter, my IDE, my work tools) live on the PC I chat from. This plugin lets a remote agent list and call those local MCP tools, through the Hermes Desktop window that shows the conversation. No open port, no daemon, no tunnel.

## How it works

1. **You decide, on your computer.** In Settings ▸ Plugins ▸ Local MCP, each remote agent has a row and each local MCP server a switch. The switch gives every tool of the server; “Details” lets you tick only some.

   ![The Local MCP settings page: one row per agent, one switch per server, tools ticked one by one](docs/settings.png)

2. **The agent asks.** It has three tools: one to see what you gave it, one to read a tool's schema, one to call it.
3. **Your window answers.** The request travels over the connection Hermes Desktop already has with the agent. The window checks your choice, runs the tool on your computer and sends the result back. Anything you did not tick is refused.
4. **You stay in control.** A bar above the composer shows what the agent on screen may call, with “Settings” and “Revoke”.

   ![The bar above the composer: Local MCP: notes (1 tool), Settings, Revoke](docs/composer-bar.png)

The screenshots come from the test laboratory (a test server named `notes` with two tools). The interface follows the language of Hermes Desktop: English is the reference, French is included.

## What it can do, plainly

- It runs MCP tools on your computer on behalf of an agent that runs on another machine. A ticked tool is called without a confirmation on each call, including tools that modify things.
- The result of each call (text, 64,000 characters at most) is sent to that agent and stays in the conversation history, so it also reaches the model provider of that agent.
- It opens no port and starts no service. Requests travel over the connection Hermes Desktop already has. Nothing is served while no window shows that agent.
- It stores your choices in Hermes Desktop's local storage, on your computer only. It reads no credential, sends no telemetry and downloads nothing.
- Nothing is given by default: an agent has no tool until you switch one on, and a tool added to a server later is not given automatically.

Tested on Linux, between two Linux machines, with Hermes 1.1.2. Windows and macOS are untested.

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

The plugin is the `desktop-mcp-bridge/` folder of this repository: `__init__.py` for the agent and for the computer, `desktop/plugin.js` for the window. The tests are not part of the installed package.

On the machine where the agent runs, in every profile that should be able to ask:

```sh
hermes -p <profile> plugins install scwall/hermes-desktop-mcp-bridge/desktop-mcp-bridge --enable
```

On your computer, in the local profile whose MCP servers you share:

```sh
hermes plugins install scwall/hermes-desktop-mcp-bridge/desktop-mcp-bridge --enable
```

Then, in Hermes Desktop on your computer, Ctrl+K ▸ “Reload desktop plugins” and enable “Local MCP” in the plugins. If the entry does not show up, copy the window half by hand:

```sh
mkdir -p ~/.hermes/desktop-plugins/desktop-mcp-bridge
cp ~/.hermes/plugins/desktop-mcp-bridge/desktop/plugin.js ~/.hermes/desktop-plugins/desktop-mcp-bridge/plugin.js
```

The agent's tools only appear in a new conversation.

## Uninstall

`hermes -p <profile> plugins remove desktop-mcp-bridge` on each machine, and delete `~/.hermes/desktop-plugins/desktop-mcp-bridge/` on your computer. The saved choices stay in Hermes Desktop's local storage (key `hermes.plugin.desktop-mcp-bridge.grants`); turning the switches off before uninstalling erases them.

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
