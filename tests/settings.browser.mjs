import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
const require = createRequire(import.meta.url);
const { build } = require(process.env.ESBUILD_MODULE ?? 'esbuild');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE ?? 'playwright');

const ID = { session_list: 'a'.repeat(16), reset: 'b'.repeat(16), execute: 'c'.repeat(16) };

test('tools are given to an agent in Settings, kept on the computer, and nothing is asked in the chat', async t => {
  const bundle = await build({
    stdin: { resolveDir: process.cwd(), contents: `
      import React from 'react'; import {createRoot} from 'react-dom/client';
      import plugin from './desktop-mcp-bridge/desktop/plugin.js';
      import {flushSync} from 'react-dom';
      window.handlers={};
      const mount=(tag,render)=>flushSync(()=>createRoot(document.querySelector(tag)).render(React.createElement(render)));
      const translate=(key,...args)=>{const text=window.bundles[window.lang]?.[key]??window.bundles.en[key]??key;return typeof text==='function'?text(...args):text};
      window.translate=translate;
      plugin.register({i18n:{register(bundles){window.bundles=bundles},t:translate},storage:{get:(key,fallback)=>key in store?JSON.parse(store[key]):fallback,set:(key,value)=>{store[key]=JSON.stringify(value)}},
        onDispose(){},onRequest(name,fn){handlers[name]=fn},
        registerSettingsPage(page){window.openSettings=()=>mount('#settings',page.render)},
        register(item){
          if(item.area==='palette') window.palette=item.data;
          if(item.id==='bar') for(const tag of ['aside','main']) mount(tag,item.render);
        }});
    ` }, bundle:true, write:false, nodePaths:[process.env.REACT_NODE_MODULES],
    define:{'process.env.NODE_ENV':'"production"'}, plugins:[{name:'desktop',setup(b){
      b.onResolve({filter:/^@hermes\/plugin-sdk$/},()=>({path:'sdk',namespace:'fixture'}));
      // The app's own controls, reduced to their roles and labels.
      b.onLoad({filter:/.*/,namespace:'fixture'},()=>({resolveDir:process.cwd(),contents:`
        import {createElement as h} from 'react';
        export const host=window.fixture, COMPOSER_AREAS={top:'top'}, PALETTE_AREA='palette';
        export const usePluginI18n=()=>window.translate;
        export const Button=({variant,size,...props})=>h('button',{type:'button',...props});
        export const Badge=({variant,...props})=>h('span',props);
        export const Switch=({checked,onCheckedChange,...props})=>h('button',{type:'button',role:'switch','aria-checked':checked,onClick:()=>onCheckedChange(!checked),...props});
        export const Checkbox=({checked,onCheckedChange,...props})=>h('input',{type:'checkbox',checked,onChange:event=>onCheckedChange(event.target.checked),...props});
        export const ListRow=({title,description,action,below,wide})=>h('div',{role:'row','aria-label':title},h('b',null,title),h('p',null,description),action,below);
      `}));
    }}],
  });
  const browser = await chromium.launch({chromiumSandbox:true, executablePath:process.env.CHROMIUM_EXECUTABLE});
  t.after(()=>browser.close());
  const errors=[];
  // A window of the app: `store` is what the plugin's storage holds when it starts.
  const open=async(store,lang='en')=>{
    const page = await browser.newPage();
    page.setDefaultTimeout(2500);
    page.on('pageerror',e=>errors.push(e.message));
    await page.setContent('<aside></aside><main></main><div id="settings"></div>');  // two mounted composers, and the settings page
    await page.evaluate(([ids,store,lang])=>{
      window.lang=lang; window.store=store; window.owner={connectionId:'nas',profile:'dev'};
      window.calls=[]; window.went=[]; window.mode='normal'; window.ids={...ids};
      window.ask=(name,payload={},extra={})=>handlers[name]({signal:new AbortController().signal,sessionId:'origin',
        windowServesProfile:true,windowShowsSession:true,payload:{version:1,...payload},decline:()=>'declined',...extra});
      window.emit=[]; const listen=fn=>{emit.push(fn);return ()=>{}};
      const tool=(name,description)=>({tool:name,description,parameters:{type:'object',properties:{}},schema_id:ids[name]});
      const routes=[{connectionId:'pc',profile:'default',targetProfile:'default',mode:'local'},{connectionId:'pc',profile:'games',targetProfile:'games',mode:'local'},
        {connectionId:'nas',profile:'dev',targetProfile:'dev',mode:'remote'},{connectionId:'nas',profile:'ops',targetProfile:'ops',mode:'remote'}];
      window.fixture={state:{focusedSessionId:{get:()=>'origin',listen},gateway:{get:()=>'open',listen},focusedSessionOwner:{get:()=>window.owner,listen}},
        navigate:href=>went.push(href),
        connections:async()=>[{id:'nas',kind:'remote',label:'NAS'},{id:'pc',kind:'local',label:'This device'}],
        profileRoutes:async id=>routes.filter(route=>!id||route.connectionId===id),
        requestProfile:async (route,method,params)=>{
          calls.push([route.connectionId,route.profile,method,params]);
          if(method==='mcp.servers.status') return {servers:[{name:'playwriter',transport:'stdio',status:'connected',tools:3,args:['private']},
            {name:'hidden',transport:'http',status:'connected',tools:3}]};
          if(method==='plugin.desktop-mcp-bridge.tools') return {status:'ok',tools:['session_list','reset','execute'].map(name=>({...tool(name,name+' does.'),schema_id:window.ids[name]}))};
          if(method==='mcp.servers.test') return {tools:[{name:'session_list',annotations:{readOnlyHint:true}},{name:'execute',annotations:{readOnlyHint:false}}]};
          if(method==='plugin.desktop-mcp-bridge.call') return {status:'running',ticket:'t'+calls.length};
          if(mode==='error') throw Error('private-error');
          if(mode==='slow') await new Promise(resolve=>{window.release=resolve});
          return {status:'done',text:'local-ok',truncated:false};
        }};
    }, [ID,store,lang]);
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    return page;
  };
  const asker=page=>(name,payload,extra)=>page.evaluate(([n,p,e])=>window.ask(n,p,e),[name,payload,extra]);
  const page=await open({});
  const ask=asker(page), main=page.locator('main'), settings=page.locator('#settings');
  const localCalls=()=>page.evaluate(()=>calls.filter(call=>call[2]==='plugin.desktop-mcp-bridge.call'));
  const call=(changes,extra)=>ask('call',{server:'playwriter',tool:'session_list',schema_id:ID.session_list,arguments:{a:1},...changes},extra);

  // Nothing is reachable before the user chooses, and the chat shows no panel: the agent gets an immediate answer.
  assert.deepEqual(await ask('inventory'),{status:'refused',reason:'no_grant'});
  assert.deepEqual(await call(),{status:'refused',reason:'no_grant'});
  assert.equal(await ask('tools',{server:'playwriter'},{windowShowsSession:false}),'declined');
  assert.deepEqual(await ask('inventory',{version:2}),{status:'refused',reason:'version'});
  assert.equal((await main.innerText()).trim(),'');

  // Settings ▸ Plugins ▸ MCP locaux: remote agents only, the one on screen first, this computer's default profile.
  await page.evaluate(()=>{window.palette.run()});
  assert.deepEqual(await page.evaluate(()=>went),['/settings?tab=plugins&plugin=desktop-mcp-bridge&ppage=settings']);
  await page.evaluate(()=>{window.openSettings()});
  const dev=settings.getByRole('row',{name:'dev'}), ops=settings.getByRole('row',{name:'ops'});
  await dev.getByText('No access to this computer').waitFor();
  assert.deepEqual(await settings.getByRole('row').evaluateAll(rows=>rows.map(row=>row.getAttribute('aria-label'))),['dev','ops']);
  assert.deepEqual(await settings.getByRole('heading').allInnerTexts(),['NAS']);
  assert.doesNotMatch(await settings.innerText(),/hidden|private|games|Profil de ce poste/);
  // « Détail » gives part of a server; every change is saved at once.
  await dev.getByRole('button',{name:'Details'}).click();
  const text=await dev.innerText();
  assert.match(text,/session_list\s*read-only[\s\S]*reset\s*reset does\.[\s\S]*execute\s*modifies/);
  await dev.getByRole('checkbox',{name:'dev : playwriter session_list'}).check();
  await dev.getByRole('checkbox',{name:'dev : playwriter reset'}).check();
  await dev.getByText('playwriter: 2 of 3 tools').waitFor();
  assert.equal(await dev.getByRole('switch',{name:'dev : playwriter'}).getAttribute('aria-checked'),'false');
  const granted={status:'granted',servers:[{name:'playwriter',status:'connected',tools:2}]};
  assert.deepEqual(await ask('inventory'),granted);
  await main.getByText('Local MCP: playwriter (2 tools)').waitFor();
  await page.locator('aside').getByText('Local MCP: playwriter (2 tools)').waitFor();
  assert.deepEqual(await localCalls(),[]);

  const listed=await ask('tools',{server:'playwriter'});
  assert.deepEqual(listed.tools.map(row=>[row.tool,row.read_only,row.schema_id,'parameters' in row]),
    [['session_list',true,ID.session_list,false],['reset',null,ID.reset,false]]);
  assert.deepEqual(Object.keys((await ask('tools',{server:'playwriter',tool:'reset'})).tools[0]).sort(),
    ['description','parameters','read_only','schema_id','tool']);
  assert.deepEqual(await ask('tools',{server:'playwriter',tool:'execute'}),{status:'refused',reason:'not_granted'});
  assert.deepEqual(await ask('tools',{server:'hidden'}),{status:'refused',reason:'not_granted'});

  assert.deepEqual(await call(),{status:'done',text:'local-ok',truncated:false});
  assert.deepEqual(await localCalls(),[['pc','default','plugin.desktop-mcp-bridge.call',{server:'playwriter',tool:'session_list',schema_id:ID.session_list,arguments:{a:1}}]]);
  for(const [changes,extra,reason] of [[{tool:'execute',schema_id:ID.execute},{},'not_granted'],[{schema_id:ID.reset},{},'schema_changed'],
      [{arguments:[1]},{},'arguments'],[{},{windowServesProfile:false},'other_profile'],[{version:2},{},'version']]) {
    assert.deepEqual(await call(changes,extra),{status:'refused',reason});
  }
  assert.equal((await localCalls()).length,1);

  // One call at a time per chat; a lost answer is unknown, and is not sent again.
  await page.evaluate(()=>{window.mode='slow'});
  const slow=call();
  await page.waitForFunction(()=>window.release);
  assert.deepEqual(await call(),{status:'refused',reason:'busy'});
  await page.evaluate(()=>{window.release()});
  assert.equal((await slow).status,'done');
  await page.evaluate(()=>{window.mode='error'});
  assert.deepEqual(await call(),{status:'unknown'});
  assert.equal((await localCalls()).length,3);
  await page.evaluate(()=>{window.mode='normal'});

  // A tool whose definition changed since the choice is flagged; the grant keeps the fingerprint the user saw.
  await page.evaluate(()=>{window.ids.reset='d'.repeat(16)});
  assert.deepEqual((await ask('tools',{server:'playwriter',tool:'reset'})).tools[0].changed,true);

  // The choice belongs to the agent: its other chats have it, another agent or an unknown owner does not.
  assert.equal((await call({},{sessionId:'other'})).status,'done');
  assert.equal((await call({},{windowShowsSession:false})).status,'done');
  await page.evaluate(()=>{window.owner={connectionId:'nas',profile:'ops'}; for(const fn of emit) fn()});
  await main.getByText('Revoke').waitFor({state:'hidden'});
  assert.deepEqual(await call(),{status:'refused',reason:'no_grant'});
  await page.evaluate(()=>{window.owner=null; for(const fn of emit) fn()});
  assert.deepEqual(await call(),{status:'refused',reason:'no_owner'});
  await page.evaluate(()=>{window.owner={connectionId:'nas',profile:'dev'}; for(const fn of emit) fn()});
  assert.equal((await localCalls()).length,5);

  // Each agent has its own row; the switch gives a whole server, and takes it back.
  await ops.getByText('No access to this computer').waitFor();
  await ops.getByRole('switch',{name:'ops : playwriter'}).click();
  await ops.getByText('playwriter: all tools (3)').waitFor();
  assert.deepEqual(Object.keys(JSON.parse(await page.evaluate(()=>window.store.grants))).sort(),['nas|dev','nas|ops']);
  await ops.getByRole('switch',{name:'ops : playwriter'}).click();
  await ops.getByText('No access to this computer').waitFor();
  await dev.getByText('playwriter: 2 of 3 tools').waitFor();

  // It survives a restart of the app; a tampered copy grants nothing.
  const kept=await page.evaluate(()=>window.store);
  assert.deepEqual(Object.keys(JSON.parse(kept.grants)),['nas|dev']);
  assert.doesNotMatch(kept.grants,/execute|hidden|private/);
  const later=await open(kept,'fr');  // and it reads in the app's language
  await later.locator('main').getByText('MCP locaux : playwriter (2 outil(s))').waitFor();
  await later.locator('main').getByRole('button',{name:'Révoquer'}).waitFor();
  assert.deepEqual(await asker(later)('inventory'),granted);
  assert.equal((await asker(later)('call',{server:'playwriter',tool:'session_list',schema_id:ID.session_list,arguments:{}})).status,'done');
  assert.deepEqual(await asker(later)('call',{server:'playwriter',tool:'execute',schema_id:ID.execute,arguments:{}}),{status:'refused',reason:'not_granted'});
  const forged=JSON.parse(kept.grants);
  forged['nas|dev'].route={connectionId:'nas',profile:'dev',targetProfile:'dev',mode:'remote'};
  const tampered=await open({grants:JSON.stringify(forged)});
  assert.deepEqual(await asker(tampered)('call',{server:'playwriter',tool:'session_list',schema_id:ID.session_list,arguments:{}}),{status:'refused',reason:'no_grant'});

  // Taking it back: from the bar of the chat, or from Settings.
  await main.getByRole('button',{name:'Settings'}).click();
  assert.equal((await page.evaluate(()=>went)).length,2);
  await main.getByRole('button',{name:'Revoke'}).click();
  assert.deepEqual(await call(),{status:'refused',reason:'revoked'});
  assert.deepEqual(await ask('tools',{server:'playwriter'}),{status:'refused',reason:'revoked'});
  assert.deepEqual(await page.evaluate(()=>JSON.parse(window.store.grants)),{});
  await later.locator('#settings').evaluate(()=>window.openSettings());
  const laterDev=later.locator('#settings').getByRole('row',{name:'dev'});
  await laterDev.getByText('playwriter : 2 outil(s) sur 3').waitFor();
  await laterDev.getByRole('switch',{name:'dev : playwriter'}).click();   // on: everything
  await laterDev.getByText('playwriter : tous les outils (3)').waitFor();
  assert.equal((await asker(later)('call',{server:'playwriter',tool:'execute',schema_id:ID.execute,arguments:{}})).status,'done');
  await laterDev.getByRole('switch',{name:'dev : playwriter'}).click();   // off: nothing
  assert.deepEqual(await asker(later)('inventory'),{status:'refused',reason:'revoked'});
  assert.equal((await localCalls()).length,5);
  assert.deepEqual(errors,[]);
});
