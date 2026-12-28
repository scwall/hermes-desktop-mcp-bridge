// The user's local MCP servers, for the agents they choose. The choice is made in Settings ▸ Plugins
// and kept on this computer, per agent: the conversation side can ask, never widen it.
import { host, Badge, Button, Checkbox, COMPOSER_AREAS, ListRow, PALETTE_AREA, Switch, usePluginI18n } from '@hermes/plugin-sdk';
import { createElement as element, useEffect, useLayoutEffect, useState } from 'react';

const ID = 'desktop-mcp-bridge';
const STATES = new Set(['connected', 'disabled', 'connecting', 'failed', 'lazy', 'configured']);
const HINTS = new Map([[true, 'readOnly'], [false, 'modifies'], [null, null]]);  // what the server says of a tool -> text key
// English is the reference; a language without a key falls back to it.
const TEXT = {
  en: {
    title: 'Local MCP',
    palette: 'Local MCP: choose the tools of each agent',
    intro: 'What each agent may call on this computer. The switch gives every tool of the server; “Details” lets you give ' +
      'only some. Changes are saved at once, on this computer.',
    thisComputer: 'this computer',
    loading: 'Reading the agents and the MCP servers of this computer…',
    localError: 'Could not read the MCP servers of this computer. Is the “desktop-mcp-bridge” plugin enabled in its default profile?',
    noServers: 'This computer has no local (stdio) MCP server to share.',
    noAgents: 'No agent from another machine is connected to this computer.',
    noAccess: 'No access to this computer',
    allTools: (server, total) => `${server}: all tools (${total})`,
    someTools: (server, count, total) => `${server}: ${count} of ${total} tools`,
    details: 'Details',
    hide: 'Hide',
    readOnly: 'read-only',
    modifies: 'modifies',
    bar: servers => `Local MCP: ${servers}`,
    barServer: (server, count) => `${server} (${count} ${count === 1 ? 'tool' : 'tools'})`,
    settings: 'Settings',
    revoke: 'Revoke',
  },
  fr: {
    title: 'MCP locaux',
    palette: 'MCP locaux : choisir les outils des agents',
    intro: 'Ce que chaque agent peut appeler sur ce poste. L’interrupteur donne tous les outils du serveur ; « Détail » permet ' +
      'de n’en donner qu’une partie. C’est enregistré tout de suite, sur ce poste.',
    thisComputer: 'ce poste',
    loading: 'Lecture des agents et des MCP de ce poste…',
    localError: 'Lecture des MCP de ce poste impossible. Le plugin « desktop-mcp-bridge » est-il activé dans le profil par défaut de ce poste ?',
    noServers: 'Ce poste n’a aucun serveur MCP local (stdio) à partager.',
    noAgents: 'Aucun agent d’une autre machine n’est connecté à ce poste.',
    noAccess: 'Aucun accès à ce poste',
    allTools: (server, total) => `${server} : tous les outils (${total})`,
    someTools: (server, count, total) => `${server} : ${count} outil(s) sur ${total}`,
    details: 'Détail',
    hide: 'Masquer',
    readOnly: 'lecture seule',
    modifies: 'modifie',
    bar: servers => `MCP locaux : ${servers}`,
    barServer: (server, count) => `${server} (${count} outil(s))`,
    settings: 'Régler',
    revoke: 'Révoquer',
  },
};
const CALL_WAIT_MS = 120000;
const SETTINGS_HREF = `/settings?tab=plugins&plugin=${ID}&ppage=settings`;

const safeName = value => typeof value === 'string' && /^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,95}$/.test(value);
const registryPart = name => String(name).replace(/[^A-Za-z0-9_]/g, '_');
const refused = reason => ({ status: 'refused', reason });
const tickKey = (server, tool) => `${server} ${tool}`;
const agentKey = owner => `${owner.connectionId}|${owner.profile}`;

async function localProfiles() {
  const connections = await host.connections();
  const local = connections.filter(item => item.kind === 'local');
  if (local.length !== 1 || !local[0].id) return [];
  const routes = await host.profileRoutes(local[0].id);
  return routes.filter(route => route.mode === 'local' && route.connectionId === local[0].id &&
    safeName(route.profile) && route.profile === route.targetProfile);
}

async function readTools(route, server) {
  const reply = await host.requestProfile(route, 'plugin.desktop-mcp-bridge.tools', { server }, 10000);
  if (reply?.status !== 'ok' || !Array.isArray(reply.tools)) throw Error('tools');
  return reply.tools.filter(row => safeName(row.tool) && typeof row.description === 'string' &&
    /^[0-9a-f]{16}$/.test(row.schema_id) && row.parameters && typeof row.parameters === 'object');
}

// Read-only hints come from the server itself; no answer means "unknown", never "safe".
async function readHints(route, server) {
  try {
    const probe = await host.requestProfile(route, 'mcp.servers.test', { profile: route.targetProfile, name: server }, 10000);
    return new Map(probe.tools.filter(row => typeof row.annotations?.readOnlyHint === 'boolean')
      .map(row => [registryPart(row.name), row.annotations.readOnlyHint]));
  } catch {
    return new Map();
  }
}

async function readServers(route) {
  const status = await host.requestProfile(route, 'mcp.servers.status', { profile: route.targetProfile }, 5000);
  const servers = [];
  for (const row of status.servers) {
    if (row.transport !== 'stdio' || !safeName(row.name) || !STATES.has(row.status) || servers.length >= 64) continue;
    const tools = await readTools(route, row.name);
    const hints = row.status === 'connected' ? await readHints(route, row.name) : new Map();
    servers.push({ name: row.name, status: row.status,
      tools: tools.map(tool => ({ ...tool, readOnly: hints.get(tool.tool) ?? null })) });
  }
  return servers;
}

// The agents of other machines, which cannot reach this computer's MCP servers by themselves, and
// the agent on screen.
async function readAgents(focused, thisComputer) {
  const connections = await host.connections();
  const labels = new Map(connections.map(item => [item.id, item.kind === 'local' ? thisComputer : String(item.label ?? item.id)]));
  const remote = new Set(connections.filter(item => item.kind !== 'local').map(item => item.id));
  const agents = new Map();
  const add = owner => agents.set(agentKey(owner),
    { key: agentKey(owner), name: owner.profile, machine: labels.get(owner.connectionId) ?? owner.connectionId });
  for (const route of await host.profileRoutes()) {
    if (remote.has(route.connectionId) && typeof route.profile === 'string' && route.profile) add(route);
  }
  if (focused) add(focused);
  return [...agents.values()];
}

// The local call runs in the background on the computer; its result is collected with a ticket.
async function collect(route, ticket) {
  const deadline = Date.now() + CALL_WAIT_MS;
  while (Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 300));
    const result = await host.requestProfile(route, 'plugin.desktop-mcp-bridge.result', { ticket }, 10000);
    if (result?.status !== 'running') return result;
  }
  return null;
}

// What storage holds is checked like any outside input before it becomes a grant again.
function storedGrants(stored) {
  const grants = new Map();
  for (const [agent, saved] of Object.entries(stored && typeof stored === 'object' ? stored : {})) {
    const route = saved?.route;
    if (route?.mode !== 'local' || !safeName(route.profile) || route.profile !== route.targetProfile ||
        typeof route.connectionId !== 'string' || !Array.isArray(saved.servers)) continue;
    const servers = new Map();
    for (const server of saved.servers) {
      if (!safeName(server?.name) || !STATES.has(server.status) || !Array.isArray(server.tools)) continue;
      const tools = server.tools.filter(row => safeName(row?.tool) && typeof row.description === 'string' &&
        /^[0-9a-f]{16}$/.test(row.schema_id) && row.parameters && typeof row.parameters === 'object' && HINTS.has(row.readOnly));
      if (tools.length) servers.set(server.name, { status: server.status, tools: new Map(tools.map(row => [row.tool, row])) });
    }
    if (servers.size) grants.set(agent, { route, servers });
  }
  return grants;
}

const row = { display: 'flex', flexWrap: 'wrap', gap: '8px 16px', alignItems: 'center', margin: 0 };
const muted = { opacity: 0.7, fontSize: '12px' };
const firstSentence = text => text.replace(/^[#\s]+/, '').split(/(?<=[.!?])\s/)[0].slice(0, 110);

// The tools of this computer's `default` profile (or its only profile): the one whose MCP servers are shared.
async function readLocal() {
  const routes = await localProfiles();
  const route = routes.find(item => item.profile === 'default') ?? routes[0];
  if (!route) throw Error('no local profile');
  return { route, servers: (await readServers(route)).filter(server => server.tools.length) };
}

function ToolChoices({ agent, server, has, onTool }) {
  const t = usePluginI18n(ID);
  return element('div', { style: { display: 'grid', gap: '6px', padding: '4px 0 8px' } },
    server.tools.map(tool => element('label', { key: tool.tool, style: { display: 'flex', gap: '8px', alignItems: 'center' } },
      element(Checkbox, { 'aria-label': `${agent.name} : ${server.name} ${tool.tool}`, checked: has(tool.tool), style: { borderColor: 'currentColor' },
        onCheckedChange: on => onTool(tool, on === true) }),
      element('code', null, tool.tool),
      tool.readOnly !== null && element(Badge, { variant: 'outline' }, t(HINTS.get(tool.readOnly))),
      element('span', { style: muted }, firstSentence(tool.description)))));
}

// One row per agent: its name, what it has, and one switch per MCP server of this computer.
function AgentRow({ agent, servers, store, version }) {
  const t = usePluginI18n(ID);
  const [open, setOpen] = useState(false);
  const granted = store.grants.get(agent.key)?.servers;
  const has = (server, tool) => granted?.get(server)?.tools.has(tool) ?? false;
  const count = server => server.tools.filter(tool => has(server.name, tool.tool)).length;
  // The agent's choice with one server's tools replaced; saved at once.
  const give = (server, tools) => store.replace(agent.key, server, tools);
  const summary = servers.filter(count).map(server => count(server) === server.tools.length ?
    t('allTools', server.name, server.tools.length) : t('someTools', server.name, count(server), server.tools.length));
  return element(ListRow, {
    title: agent.name, description: summary.join(' · ') || t('noAccess'), wide: open,
    action: element('div', { style: { ...row, justifyContent: 'flex-end' } },
      servers.map(server => element('label', { key: server.name, style: { display: 'flex', gap: '8px', alignItems: 'center' } },
        element('span', null, server.name),
        element(Switch, { 'aria-label': `${agent.name} : ${server.name}`, checked: count(server) === server.tools.length,
          onCheckedChange: on => give(server, on ? server.tools : []) }))),
      element(Button, { variant: 'ghost', size: 'sm', 'aria-expanded': open, onClick: () => setOpen(!open) }, open ? t('hide') : t('details'))),
    below: open && servers.map(server => element('div', { key: server.name },
      servers.length > 1 && element('strong', null, server.name),
      element(ToolChoices, { agent, server, has: tool => has(server.name, tool),
        onTool: (tool, on) => give(server, server.tools.filter(item => item.tool === tool.tool ? on : has(server.name, item.tool))) }))),
  });
}

// Settings ▸ Plugins ▸ MCP locaux: the one place where an agent is given, or loses, local tools.
function SettingsPage({ store }) {
  const t = usePluginI18n(ID);
  const [agents, setAgents] = useState(null);
  const [local, setLocal] = useState(null);  // { route, servers } | { error }
  const [version, setVersion] = useState(0);
  useEffect(() => {
    readAgents(store.focusedOwner(), t('thisComputer')).then(setAgents, error => {
      console.warn('desktop-mcp-bridge: agent list failed:', String(error?.message ?? error).slice(0, 200));
      setAgents([]);
    });
    readLocal().then(found => { store.local = found; setLocal(found); }, error => {
      console.warn('desktop-mcp-bridge: local read failed:', String(error?.message ?? error).slice(0, 200));
      setLocal({ error: true });
    });
    return store.watch(() => setVersion(count => count + 1));
  }, []);

  const message = !agents || !local ? t('loading') : local.error ? t('localError') :
    !local.servers.length ? t('noServers') : !agents.length ? t('noAgents') : null;
  const machines = [...new Set((agents ?? []).map(agent => agent.machine))];
  return element('section', { 'aria-label': t('title'), style: { display: 'grid', gap: '4px' } },
    element('p', { style: { margin: '0 0 8px' } }, t('intro')),
    message ? element('p', { role: 'status', style: muted }, message) : machines.map(machine => element('div', { key: machine },
      element('h3', { style: { margin: '14px 0 2px', fontSize: '12px', letterSpacing: '0.06em', textTransform: 'uppercase', opacity: 0.6 } }, machine),
      agents.filter(agent => agent.machine === machine).map(agent =>
        element(AgentRow, { key: agent.key, agent, servers: local.servers, store, version })))));
}

function GrantBar({ grant, onRevoke }) {
  const t = usePluginI18n(ID);
  const servers = [...grant.servers].map(([name, server]) => t('barServer', name, server.tools.size)).join(', ');
  return element('div', { style: { ...row, gap: '8px', padding: '4px 12px', fontSize: '13px' } },
    element('span', null, t('bar', servers)),
    element(Button, { variant: 'ghost', size: 'sm', onClick: () => host.navigate(SETTINGS_HREF) }, t('settings')),
    element(Button, { variant: 'ghost', size: 'sm', onClick: onRevoke }, t('revoke')));
}

function registerLocal(ctx) {
  const { state } = host;
  ctx.i18n.register(TEXT);
  // agent -> { route, servers: Map(name -> { status, tools: Map(tool -> row) }) }, kept on this computer
  const grants = storedGrants(ctx.storage.get('grants', {}));
  const revoked = new Set();
  const running = new Set();
  // Every open tab keeps its composer mounted: each mounted slot renders the bar of the focused agent.
  const views = new Set();
  const refresh = () => { for (const update of views) update(count => count + 1); };
  const summary = grant => [...grant.servers].map(([name, server]) => ({ name, status: server.status, tools: server.tools.size }));
  // The agent whose chat is focused: requests are only served for that one (windowServesProfile).
  const focusedOwner = () => {
    const owner = state.focusedSessionOwner.get();
    return owner && typeof owner.connectionId === 'string' && typeof owner.profile === 'string' && owner.profile ? owner : null;
  };
  const watchers = new Set();
  const store = {
    grants, focusedOwner,
    local: null,  // { route, servers } read by the settings page
    watch(listener) { watchers.add(listener); return () => watchers.delete(listener); },
    // One server's tools for one agent, replaced; an agent left with nothing loses its entry.
    replace(agent, server, tools) {
      const servers = new Map(grants.get(agent)?.servers);
      tools.length ? servers.set(server.name, { status: server.status, tools: new Map(tools.map(tool => [tool.tool, tool])) }) : servers.delete(server.name);
      store.set(agent, servers.size ? { route: store.local.route, servers } : null);
    },
    // A grant, or null to take everything back from the agent.
    set(agent, grant) {
      grant ? grants.set(agent, grant) : grants.delete(agent);
      grant ? revoked.delete(agent) : revoked.add(agent);
      ctx.storage.set('grants', Object.fromEntries([...grants].map(([key, kept]) => [key, {
        route: kept.route,
        servers: [...kept.servers].map(([name, server]) => ({ name, status: server.status, tools: [...server.tools.values()] })),
      }])));
      refresh();
      for (const listener of watchers) listener();
    },
  };

  function Bar() {
    const [, update] = useState(0);
    useLayoutEffect(() => {
      views.add(update);
      const stops = [state.focusedSessionId, state.focusedSessionOwner].map(atom => atom.listen?.(() => update(count => count + 1)));
      return () => { views.delete(update); stops.forEach(stop => stop?.()); };
    }, []);
    const owner = focusedOwner();
    const grant = owner && grants.get(agentKey(owner));
    return grant ? element(GrantBar, { grant, onRevoke: () => store.set(agentKey(owner), null) }) : null;
  }

  // Short fixed codes only: they tell the conversation side which local check stopped the request.
  function grantFor(request) {
    const owner = focusedOwner();
    const reason = request.payload?.version !== 1 ? 'version' : !request.sessionId ? 'session' :
      !request.windowServesProfile ? 'other_profile' : state.gateway.get() !== 'open' ? 'gateway' : !owner ? 'no_owner' : null;
    if (reason) return { reply: refused(reason) };
    const agent = agentKey(owner);
    const grant = grants.get(agent);
    // Without a grant, a window that does not show the chat leaves the request to another window.
    return grant ? { grant, agent } :
      { reply: !request.windowShowsSession ? request.decline() : refused(revoked.has(agent) ? 'revoked' : 'no_grant') };
  }

  ctx.register({ id: 'bar', area: COMPOSER_AREAS.top, render: Bar });
  ctx.registerSettingsPage({ id: 'settings', title: ctx.i18n.t('title'), icon: 'plug', render: () => element(SettingsPage, { store }) });
  ctx.register({ id: 'settings', area: PALETTE_AREA, data: {
    id: 'desktop-mcp-bridge.settings', label: ctx.i18n.t('palette'), run: () => host.navigate(SETTINGS_HREF),
  } });
  ctx.onDispose(() => {
    watchers.clear();
    grants.clear();  // the saved copy stays: disabling the plugin stops every call, re-enabling restores the choice
    views.clear();
  });

  ctx.onRequest('inventory', request => {
    const { grant, reply } = grantFor(request);
    return grant ? { status: 'granted', servers: summary(grant) } : reply;
  });

  ctx.onRequest('tools', async request => {
    const { grant, agent, reply } = grantFor(request);
    if (!grant) return reply;
    const { server, tool } = request.payload;
    const allowed = grant.servers.get(server);
    if (!allowed || (tool !== undefined && !allowed.tools.has(tool))) return refused('not_granted');
    let current;
    try {
      current = new Map((await readTools(grant.route, server)).map(row => [row.tool, row.schema_id]));
    } catch {
      return refused('local_error');
    }
    if (grants.get(agent) !== grant) return refused('revoked');
    const rows = [];
    for (const [name, row] of allowed.tools) {
      if (tool !== undefined && name !== tool) continue;
      const detail = current.get(name) !== row.schema_id ? { changed: true } : tool !== undefined ? { parameters: row.parameters } : {};
      rows.push({ tool: name, description: row.description, read_only: row.readOnly, schema_id: row.schema_id, ...detail });
    }
    return { status: 'ok', server, tools: rows };
  });

  ctx.onRequest('call', async request => {
    const { grant, reply } = grantFor(request);
    if (!grant) return reply;
    const { server, tool, schema_id, arguments: args } = request.payload;
    const row = grant.servers.get(server)?.tools.get(tool);
    if (!row) return refused('not_granted');
    if (row.schema_id !== schema_id) return refused('schema_changed');
    if (!args || typeof args !== 'object' || Array.isArray(args)) return refused('arguments');
    if (running.has(request.sessionId)) return refused('busy');
    running.add(request.sessionId);
    try {
      // Sent once. Any doubt about what happened locally is reported as unknown, never retried.
      const started = await host.requestProfile(grant.route, 'plugin.desktop-mcp-bridge.call', { server, tool, schema_id, arguments: args }, 10000);
      if (started?.status === 'refused' && typeof started.reason === 'string') return refused(started.reason);
      if (started?.status !== 'running' || typeof started.ticket !== 'string') return { status: 'unknown' };
      const result = await collect(grant.route, started.ticket);
      if (result?.status === 'done' && typeof result.text === 'string') {
        return { status: 'done', text: result.text, truncated: result.truncated === true };
      }
      return { status: 'unknown' };
    } catch {
      return { status: 'unknown' };
    } finally {
      running.delete(request.sessionId);
    }
  });
}

export default {
  id: ID,
  name: 'Local MCP',
  defaultEnabled: false,
  register(ctx) {
    if (typeof window !== 'undefined' && window.__HERMES_UI_SURFACE__ !== 'webapp' && ctx.onRequest && ctx.onDispose &&
        ctx.storage && ctx.i18n?.register && ctx.registerSettingsPage && host.state.focusedSessionOwner && host.navigate &&
        host.connections && host.profileRoutes && host.requestProfile && COMPOSER_AREAS.top) {
      registerLocal(ctx);
    }
  },
};
