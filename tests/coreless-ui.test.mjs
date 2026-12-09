import {test} from 'node:test';
import assert from 'node:assert/strict';
import {webkit} from '@playwright/test';

test('Beta Worlds lists local saves without enabling or querying Coreless',async()=>{
 const browser=await webkit.launch();
 try{
  const p=await browser.newPage();
  await p.addInitScript(()=>{
   const profile={id:'p',name:'Test',version:'26.3',loader:'fabric',channel:'beta',icon:'stone'};
   window.ops=[];window.__TAURI_INTERNALS__={invoke:async(cmd,a)=>{
    if(cmd==='bootstrap')return {state:{profiles:[profile],selected:'p',settings:{memory:4096},account:{name:'Tester',accountId:'me',type:'unbox'}}};
    if(cmd==='status')return {busy:false};
    if(cmd==='launch_modes')return {modes:['client'],selected:'client'};
    if(cmd==='profile_worlds')return [{name:'Village',folder:'save',seed:'1234'}];
    if(cmd==='social_status')return {connected:true,self:{id:'me',kind:'unbox'},friends:[],invites:[]};
    if(cmd==='shared_world')window.ops.push(a.op);
    return [];
   }};
  });
  await p.goto(process.env.UNBOX_UI_TEST_URL||'http://127.0.0.1:1420');
  await p.locator('.home-modes').getByText('Mods',{exact:true}).click();
  await p.getByRole('tab',{name:'Worlds'}).click();
  await p.getByRole('button',{name:'Village',exact:true}).click();
  await p.getByRole('button',{name:'Download ZIP'}).waitFor();
  assert.equal(await p.getByText(/coreless/i).count(),0);
  assert.deepEqual(await p.evaluate(()=>window.ops),[]);
 }finally{await browser.close()}
});
