// Drives the disposable Hermes Desktop: real SDK, real gateway, real stdio MCP server, no model.
const {chromium}=require(process.env.PLAYWRIGHT_CORE);
const fs=require('node:fs');
const assert=require('node:assert/strict');
(async()=>{
 let b;
 for(let i=0;i<30&&!b;i++) {
  await new Promise(resolve=>setTimeout(resolve,500));
  b=await chromium.connectOverCDP('http://127.0.0.1:49734',{timeout:2000}).catch(()=>null);
 }
 if(!b)throw Error('Desktop unreachable');
 await new Promise(resolve=>setTimeout(resolve,11000));
 const pages=b.contexts()[0].pages();
 if(pages.length!==1)throw Error('expected exactly one window');
 const page=pages[0];
 const step=text=>console.log('ok —',text);
 page.on('console',message=>{if(message.text().includes('desktop-mcp-bridge'))console.log('fenêtre:',message.text().slice(0,300))});
 try {
  // A first-run profile usually opens on onboarding; when it does not, the chat is already there.
  const skip=page.getByText(/^(Skip setup|I'll choose a provider later)$/);  // wording differs between app builds
  if(await skip.waitFor({timeout:8000}).then(()=>true,()=>false)) {
    await skip.click({timeout:2000});
    await skip.waitFor({state:'hidden',timeout:3000});
    await page.locator('[data-slot=dialog-overlay]:visible').first().waitFor({state:'hidden',timeout:3000});
  }
  const classic=page.getByText('Switch back to classic',{exact:true});if(await classic.isVisible())await classic.click({timeout:2000});
  // A new chat of the same agent, shown in the window; the agent tools are then asked for that chat.
  const newChat=async previous=>{
    await page.keyboard.press('Control+n');await page.waitForTimeout(800);
    await page.getByRole('textbox',{name:/goal|message|ask/i}).or(page.getByPlaceholder(/goal|message|ask/i)).last().click({timeout:6000});  // the composer, not the sidebar search
    await page.keyboard.type('Test local de session sans fournisseur');await page.keyboard.press('Enter');
    await page.waitForFunction(previous=>{const now=window.__mcpLocalLab?.state.focusedSessionId.get();return now&&now!==previous},previous,{timeout:8000});
    const session=await page.evaluate(()=>window.__mcpLocalLab.state.focusedSessionId.get());
    await page.evaluate(session=>{window.labSession=session},session);
    return session;
  };
  const session=await newChat(null);
  step('the window shows a chat and the Desktop plugin is loaded');

  // The model's place: ask the conversation-side tool through the laboratory RPC, for this chat.
  const install=()=>page.evaluate(async()=>{
    const host=window.__mcpLocalLab;
    const local=(await host.connections()).find(item=>item.kind==='local');
    const route=(await host.profileRoutes(local.id)).find(item=>item.mode==='local');
    window.agent=async(tool,args={})=>{
      const {ticket}=await host.requestProfile(route,'plugin.desktop-mcp-bridge.lab',{tool,arguments:args,session:window.labSession},10000);
      for(;;){
        await new Promise(resolve=>setTimeout(resolve,250));
        const result=await host.requestProfile(route,'plugin.desktop-mcp-bridge.lab_result',{ticket},10000);
        if(result.status!=='running')return result;
      }
    };
  });
  await install();
  const agent=(tool,args)=>page.evaluate(([tool,args])=>window.agent(tool,args),[tool,args]);
  const calls=()=>fs.existsSync('notes.log')?fs.readFileSync('notes.log','utf8').trim().split('\n').map(JSON.parse):[];

  assert.deepEqual(await agent('desktop_mcp_call',{server:'notes',tool:'read_note',schema_id:'0'.repeat(16),arguments:{id:'a'}}),
    {status:'refused',reason:'no_grant'});
  step('with nothing given, a call is refused (no_grant)');

  assert.deepEqual(await agent('desktop_mcp_inventory'),{status:'refused',reason:'no_grant'});
  assert.equal(await page.getByRole('region',{name:'Local MCP'}).count(),0);
  step('with nothing given, the inventory is refused at once and nothing opens in the chat');

  // Settings ▸ Plugins ▸ Local MCP, then back to the chat.
  const panel=page.getByRole('region',{name:'Local MCP'}).first();
  const give=async()=>{
    const chat=page.url();
    await page.evaluate(()=>window.__mcpLocalLab.navigate('/settings?tab=plugins&plugin=desktop-mcp-bridge&ppage=settings'));
    await panel.getByRole('button',{name:'Details'}).first().click({timeout:20000});
    await panel.getByRole('checkbox',{name:'default : notes read_note'}).check({timeout:4000});
    await panel.getByText('notes: 1 of 2 tools').waitFor({timeout:4000});
    const shown=await panel.innerText();
    await page.screenshot({path:process.env.LAB_SHOTS+'/reglages.png'});
    await page.evaluate(chat=>window.__mcpLocalLab.navigate(new URL(chat).hash.slice(1)||new URL(chat).pathname),chat);
    return shown;
  };
  const shown=await give();
  assert.match(shown,/THIS COMPUTER\s+default/i);
  assert.match(shown,/read_note\s*read-only/);
  assert.match(shown,/write_marker\s*modifies/);
  step('Settings ▸ Plugins ▸ Local MCP lists the tools of the local stdio server, with the server’s own hints');
  assert.deepEqual(await agent('desktop_mcp_inventory'),
    {status:'granted',servers:[{name:'notes',status:'connected',tools:1}],
     note:'Tools the user ticked on their computer for this agent. Partial by design.'});
  step('once ticked, the inventory tool reports the grant: notes, 1 tool');
  await page.getByText('Local MCP: notes (1 tool)').first().waitFor({timeout:3000});
  await page.screenshot({path:process.env.LAB_SHOTS+'/barre.png'});

  const listed=await agent('desktop_mcp_tools',{server:'notes',tool:'read_note'});
  assert.equal(listed.status,'ok');
  assert.deepEqual(listed.tools.map(row=>[row.tool,row.read_only]),[['read_note',true]]);
  assert.deepEqual(Object.keys(listed.tools[0].parameters.properties),['id']);
  step('the listing tool returns read_note, read-only, with its schema');

  assert.deepEqual(calls(),[]);
  const done=await agent('desktop_mcp_call',{server:'notes',tool:'read_note',schema_id:listed.tools[0].schema_id,arguments:{id:'a'}});
  assert.equal(done.status,'done');
  assert.match(done.text,/note a: lab-note-content/);
  assert.deepEqual(calls(),[['read_note',{id:'a'}]]);
  step('the call goes window → local Python → MCP server and back: '+done.text.slice(0,80));

  assert.deepEqual(await agent('desktop_mcp_call',{server:'notes',tool:'write_marker',schema_id:listed.tools[0].schema_id,arguments:{}}),
    {status:'refused',reason:'not_granted'});
  assert.deepEqual(await agent('desktop_mcp_call',{server:'notes',tool:'read_note',schema_id:'0'.repeat(16),arguments:{id:'a'}}),
    {status:'refused',reason:'schema_changed'});
  assert.equal(calls().length,1);
  step('unticked tool and changed fingerprint: refused, the MCP server received nothing');

  const second=await newChat(session);
  assert.notEqual(second,session);
  assert.equal((await agent('desktop_mcp_inventory')).status,'granted');
  assert.equal((await agent('desktop_mcp_call',{server:'notes',tool:'read_note',schema_id:listed.tools[0].schema_id,arguments:{id:'b'}})).status,'done');
  assert.deepEqual(calls()[1],['read_note',{id:'b'}]);
  step('another chat of the same agent has the grant without being asked again');

  await page.getByRole('button',{name:'Revoke'}).first().click({timeout:2000});
  assert.deepEqual(await agent('desktop_mcp_call',{server:'notes',tool:'read_note',schema_id:listed.tools[0].schema_id,arguments:{id:'a'}}),
    {status:'refused',reason:'revoked'});
  assert.equal(calls().length,2);
  step('after “Revoke”, the same call is refused (revoked)');

  // Granted again, then the window restarts: the choice was kept on the computer, not in memory.
  await give();
  await page.reload();
  await page.getByText('Local MCP: notes (1 tool)').first().waitFor({timeout:25000});
  step('after a window reload, the grant is still there (kept on the computer)');
  await page.getByRole('button',{name:'Revoke'}).first().click({timeout:2000});
  await page.reload();await page.waitForTimeout(12000);
  assert.equal(await page.getByText('Local MCP: notes').count(),0);
  step('the revocation also holds after a reload');
  fs.writeFileSync('assertions.passed','ok');
 } catch(error) {
  await page.screenshot({path:process.env.LAB_SHOTS+'/echec.png'}).catch(()=>{});
  console.error('Window:',(await page.locator('body').innerText().catch(()=>'')).replace(/\s+/g,' ').slice(0,500));
  throw error;
 } finally {
  await b.close();
 }
})().catch(error=>{console.error(String(error.stack||error).slice(0,1500));process.exit(1)});
