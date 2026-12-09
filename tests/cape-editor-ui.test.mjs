import {test} from 'node:test';
import assert from 'node:assert/strict';
import {webkit,chromium} from '@playwright/test';

for(const engine of [webkit,chromium])test(engine.name()+' edits a wearable cape and reuses public catalog pages',async()=>{
 const browser=await engine.launch();
 try {
  const p=await browser.newPage({viewport:engine===webkit?{width:1050,height:680}:{width:800,height:580}}),errors=[];
  p.on('pageerror',e=>errors.push(String(e)));p.setDefaultTimeout(6000);
  await p.addInitScript(()=>{
   const c=document.createElement('canvas');c.width=c.height=64;const skin=c.toDataURL();
   const account={accountId:'test',uuid:'1'.repeat(32),type:'microsoft',name:'Player'};
   let cape=null,equipped=null;window.uploads=0;
   window.calls={mods:0,skins:0};
   window.__TAURI_INTERNALS__={invoke:async(cmd,a={})=>{
    if(cmd==='bootstrap')return {state:{account,profiles:[],settings:{reducedMotion:true}}};
    if(cmd==='save_state')return a.state;
    if(cmd==='status')return {busy:false};
    if(cmd==='social_status')return {connected:false,friends:[],invites:[]};
    if(cmd==='skin_library_list')return Array.from({length:6},(_,i)=>({skin,id:String(i),name:'Long skin name '+i,model:'classic'}));
    if(cmd==='catalog_search'){window.calls.mods++;return {total_hits:1,hits:[{project_id:'demo',title:'Demo mod',downloads:0,categories:[]}]}}
    if(cmd==='browse_skins'){window.calls.skins++;return {items:[],next:null}}
    if(cmd==='export_cape'){window.exported=a.png;return {path:'Downloads/Test-cape.png'}}
    if(cmd==='auth_refresh_profile')return {account};
    if(cmd==='wardrobe'){
     if(a.op==='save')throw Error('Unexpected cloud save');
     if(a.op==='wear'){
      window.uploads++;cape=a.args;window.art=cape.pixels;
      const bytes=Uint8Array.from(atob(cape.pixels),c=>c.charCodeAt(0));
      equipped='worn:'+Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
      return {id:equipped}
     }
     if(a.op==='read')return cape;
     if(a.op==='equip'){equipped=a.args.id;if(!equipped)cape=null}
     if(a.op==='list')return {items:cape?[{...cape,id:equipped,preview:btoa('\0'.repeat(640))}]:[],equipped};
    }
    return [];
   }};
  });
  await p.goto(process.env.UNBOX_UI_TEST_URL||'http://127.0.0.1:1420');
  const button=name=>p.getByRole('button',{name,exact:true});
  await button('Skins').click();await button('Preview Long skin name 5').waitFor();
  const cells=await p.locator('.skin-face-grid button').evaluateAll(bs=>bs.map(b=>({x:b.offsetLeft,y:b.offsetTop,text:b.textContent})));
  assert.equal(cells[3].y,cells[0].y);assert.equal(cells[4].x,cells[0].x);assert.ok(cells[4].y>cells[0].y);assert.ok(cells.every(b=>!b.text));
  await button('My wardrobe').click();await button('Create cape').click();
  await p.locator('#drawing').click();await button('Undo').click();await button('Redo').click();
  await p.getByRole('radio',{name:'Sides'}).click();await p.locator('[data-edge=left]').click();
  await p.getByRole('radio',{name:'3D'}).click();
  if(process.env.UNBOX_TEST_IMAGE_DIR)await p.screenshot({path:process.env.UNBOX_TEST_IMAGE_DIR+'/'+engine.name()+'-cape.png'});
  await p.getByLabel('Cape name').fill('Frost');await button('Save to wardrobe').click();
  await p.getByText('Saved on this device',{exact:true}).waitFor();
  assert.equal(await p.evaluate(()=>window.uploads),0);assert.equal(await button('Publish to gallery').count(),0);
  await button('Export PNG').click();assert.ok(await p.evaluate(()=>window.exported.startsWith('iVBOR')));
  const exported=await p.evaluate(()=>window.exported);
  await p.locator('#file').setInputFiles({name:'Imported.png',mimeType:'image/png',buffer:Buffer.from(exported,'base64')});
  await p.waitForFunction(()=>document.querySelector('#project')?.value==='Imported');
  await button('Gallery').click();await button('Back to editor').click();
  await p.reload();await button('Skins').click();await button('My wardrobe').click();await button('Edit Frost').waitFor();assert.equal(await p.evaluate(()=>window.uploads),0);await button('Equip').click();await button('Unequip').waitFor();assert.equal(await p.evaluate(()=>window.uploads),1);assert.ok(await p.evaluate(()=>atob(window.art).includes(String.fromCharCode(255))));
  await button('Unequip').click();await button('Equip').waitFor();assert.equal(await p.evaluate(()=>window.uploads),1);
  await button('Edit Frost').click();await p.locator('#drawing').waitFor();assert.equal(await p.getByLabel('Cape name').inputValue(),'Frost');
  assert.equal(await p.locator('iframe').count(),0);
  await button('Browse skins').click();await p.getByText('No skins found.').waitFor();
  await button('Discover').click();await button('View Demo mod').waitFor();
  await button('Skins').click();await p.getByText('No skins found.').waitFor();
  await button('Discover').click();await button('View Demo mod').waitFor();
  assert.deepEqual(await p.evaluate(()=>window.calls),{mods:1,skins:1});assert.deepEqual(errors,[]);
 }finally{await browser.close()}
});
