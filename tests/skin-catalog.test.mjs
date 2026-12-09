import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chromium,webkit} from '@playwright/test';

for(const engine of [chromium,webkit])test(engine.name()+' browses full-body previews, pages and collects once',async()=>{
 const browser=await engine.launch();
 try {
  const p=await browser.newPage({viewport:{width:1100,height:740}});p.setDefaultTimeout(10000);
  await p.addInitScript(()=>{
   const canvas=document.createElement('canvas');canvas.width=canvas.height=64;const g=canvas.getContext('2d');g.fillStyle='#ae7370';g.fillRect(0,0,64,64);
   const png=canvas.toDataURL(),account={accountId:'fixture',type:'unbox',name:'Player',uuid:'1'.repeat(32)},saved=[];
   window.pages=[];window.__TAURI_INTERNALS__={invoke:async(cmd,a)=>{
    if(cmd==='bootstrap')return {state:{account,profiles:[],settings:{reducedMotion:true}}};
    if(cmd==='save_state')return a.state;if(cmd==='status')return {busy:false};
    if(cmd==='social_status')return {connected:false,friends:[],invites:[]};
    if(cmd==='skin_library_list')return saved;
    if(cmd==='skin_library_import'){saved.push({id:'owned',skin:png,model:'classic',name:a.name});return saved}
    if(cmd==='browse_skins'){
     if(a.op==='preview')return {id:a.id,png,name:'Sample',model:'classic'};
     window.pages.push([a.search,a.id]);const offset=Number(a.id||0);
     return {items:Array.from({length:a.search?1:36},(_,i)=>({id:String(i+offset),name:'Skin '+(i+offset),texture:png})),next:!a.search&&offset===0?'36':null};
    }
    return [];
   }};
  });
  await p.goto(process.env.UNBOX_UI_TEST_URL||'http://127.0.0.1:1420');
  await p.getByRole('button',{name:'Skins',exact:true}).click();
  await p.getByRole('button',{name:'Browse skins'}).click();
  await p.locator('.catalog-model img').first().waitFor();
  await p.locator('article').first().hover();
  await p.getByRole('button',{name:'Add Skin 0 to My skins',exact:true}).click();
  await p.locator('.wardrobe-tabs sup').filter({hasText:'+1'}).waitFor();
  await p.locator('.skin-results').evaluate(el=>el.scrollTop=el.scrollHeight);
  await p.waitForFunction(()=>window.pages.some(([,id])=>id==='36'));
  assert.ok(await p.locator('article').count()<72);
  await p.getByRole('searchbox').fill('Forest');await p.waitForFunction(()=>window.pages.some(([q])=>q==='Forest'));
  await p.getByRole('button',{name:/^My skins/}).click();assert.equal(await p.locator('.wardrobe-tabs sup').count(),0);
  await p.getByRole('button',{name:'Preview Sample'}).waitFor();
 }finally{await browser.close()}
});
