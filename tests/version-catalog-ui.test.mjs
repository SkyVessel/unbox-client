import {test} from 'node:test';
import assert from 'node:assert/strict';
import {webkit} from '@playwright/test';

test('a custom snapshot creates a personal Fabric profile through the wizard',async()=>{
  const browser=await webkit.launch();
  try{
    const page=await browser.newPage({viewport:{width:1000,height:720}});
    await page.addInitScript(()=>{
      const state={profiles:[],selected:null,settings:{memory:4096,minimize:false},modules:{},account:null};
      window.__TAURI_INTERNALS__={transformCallback:()=>0,invoke:async(cmd,args)=>{
        if(cmd==='bootstrap')return {state,dataDirectory:'/fixture'};
        if(cmd==='game_versions')return {versions:[{id:'1.20.6',kind:'release',fabric:true,neoforge:'20.6.139'},{id:'26.4-snapshot-10',kind:'snapshot',fabric:true,neoforge:null},{id:'fixture-preview',kind:'snapshot',fabric:false,neoforge:null}],cached:false};
        if(cmd==='create_profile'){window.created=args;return {...args,id:'fixture',loaderVersion:'0.20.1'}}
        if(cmd==='graphics_api'){if(args.choice)window.graphicsChoice=args;return args.choice||'default'}
        if(cmd==='save_state')return args.state;
        if(cmd==='launch_modes')return {modes:['own'],selected:'own'};
        if(cmd==='status')return {busy:false,stage:'Idle'};
        if(cmd==='social_status')return {connected:false,friends:[],invites:[]};
        return [];
      }};
    });
    await page.goto(process.env.UNBOX_UI_TEST_URL||'http://127.0.0.1:1420');
    const button=name=>page.getByRole('button',{name,exact:true});
    await button('Create profile').first().click();
    await page.getByLabel('Profile name').fill('Snapshot test');
    await button('Next').click();
    const versions = page.getByRole('group', {name:'Version catalog'});
    const more = versions.getByRole('button', {name:'More versions', exact:true});
    const list = page.locator('.profile-step.step-1');
    const top = async () => (await more.boundingBox()).y;
    const before = await top();
    await list.evaluate(el => {el.scrollTop = el.scrollHeight});
    assert.ok(await list.evaluate(el => el.scrollTop > 0));
    assert.equal(await top(), before);
    await more.click();
    assert.equal(await more.getAttribute('aria-pressed'), 'true');
    assert.equal(await list.evaluate(el => el.scrollTop), 0);
    assert.ok(await button('Next').isDisabled());
    await button('1.20.6 Release').click();
    await button('Next').click();
    const loader = name => page.locator('.loader-option').filter({has:page.getByText(name,{exact:true})});
    await loader('NeoForge').click();
    assert.equal(await loader('NeoForge').getAttribute('aria-pressed'),'true');
    await loader('Vanilla').click();
    assert.equal(await loader('Vanilla').getAttribute('aria-pressed'),'true');
    await button('Back').click();
    await button('Snapshots').click();
    await button('fixture-preview Snapshot').click();
    await button('Next').click();
    assert.ok(await loader('Fabric').isDisabled());
    assert.ok(await loader('NeoForge').isDisabled());
    assert.equal(await loader('Vanilla').getAttribute('aria-pressed'),'true');
    await button('Back').click();
    await button('Snapshots').click();
    await page.getByRole('searchbox').fill('snapshot-10');
    await button('26.4-snapshot-10 Snapshot').click();
    await button('Next').click();
    assert.ok(await page.getByRole('button',{name:/NeoForge/}).isDisabled());
    await button('Next').click();await button('Confirm').click();
    assert.deepEqual(await page.evaluate(()=>[window.created.version,window.created.loader,window.created.channel]),['26.4-snapshot-10','fabric','custom']);
    await page.getByRole('radio',{name:'YourOwnMods'}).waitFor();
    await button('Settings').click();
    await page.getByLabel('Graphics API').selectOption('vulkan');
    assert.deepEqual(await page.evaluate(()=>window.graphicsChoice),{id:'fixture',mode:'own',choice:'vulkan'});
  }finally{await browser.close()}
});
