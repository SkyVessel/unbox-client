import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {chromium,webkit} from '@playwright/test';
import {mkdirSync} from 'node:fs';

let browser;
const evidence='design/validation/market-stability-2026-11-16';
before(async()=>{mkdirSync(evidence,{recursive:true});browser=await chromium.launch()});
after(async()=>browser?.close());
async function fixture(p){
 await p.route('https://cdn.modrinth.com/**',async route=>{await new Promise(r=>setTimeout(r,80));await route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500"><rect width="800" height="500" fill="#514064"/></svg>'})});
 await p.addInitScript(()=>{
  window.__calls=[];window.__assetDelay=120;window.__assetFailure=false;window.__socialAssets=false;
  window.__account={accountId:'account-a',uuid:'1'.repeat(32),type:'microsoft',name:'Seahub'};
  window.__assets={items:[{id:'unbox-creator-crown',kind:'logo',name:'Crown',resource:null}],features:[],equipment:[{slot:'logo',item:'unbox-creator-crown'}]};
  const hit={project_id:'fixture',slug:'fixture',title:'Long description',author:'Author',description:'A project with a long illustrated description.',downloads:12345,categories:['fabric']};
  window.__TAURI_INTERNALS__={invoke:async(cmd,args={})=>{
   window.__calls.push({cmd,args});
   if(cmd==='bootstrap')return {state:{profiles:[],settings:{memory:4096,reducedMotion:true},account:window.__account}};
   if(cmd==='status')return {busy:false,stage:'Idle'};
   if(cmd==='social_status')return {connected:true,self:{id:window.__account.accountId},friends:[],invites:[],...(window.__socialAssets?{assets:structuredClone(window.__assets)}:{})};
   if(cmd==='save_state')return args.state;
   if(cmd==='auth_refresh_profile')return {account:window.__account};
   if(cmd==='asset_action'){
    await new Promise(r=>setTimeout(r,window.__assetDelay));
    if(window.__assetFailure)throw Error('Asset connection interrupted');
    if(args.op==='redeem')window.__assets.items.push({id:'unbox-fluttering-cash',kind:'logo',name:'Cash',resource:null});
    if(args.op==='equip-logo')window.__assets.equipment=args.value?[{slot:'logo',item:args.value}]:[];
    return structuredClone(window.__assets);
   }
   if(cmd==='catalog_categories')return [];
   if(cmd==='catalog_search')return {total_hits:1,hits:[hit]};
   if(cmd==='catalog_project')return {...hit,body:Array.from({length:24},(_,i)=>`## Section ${i+1}\n\nIllustrated instructions for the project.\n\n![Example ${i}](https://cdn.modrinth.com/data/fixture/${i}.svg)\n\n[Project link](https://modrinth.com/project/fixture)\n`).join('\n'),gallery:[]};
   if(cmd==='community')return {};
   return [];
  }};
 });await p.goto((process.env.UNBOX_UI_TEST_URL||'http://127.0.0.1:1420'));await p.getByRole('button',{name:'Skins',exact:true}).waitFor();
}

test('long project descriptions keep images and scroll position stable across idle status updates',async()=>{
 for(const engine of [webkit,chromium]){
  const b=await engine.launch();try{
   const p=await b.newPage({viewport:{width:1280,height:820}});await fixture(p);
   await p.getByRole('button',{name:'Discover',exact:true}).click();await p.getByRole('button',{name:'View Long description'}).click();
   await p.getByRole('heading',{name:'Section 1',exact:true}).waitFor();
   const layout=p.locator('.project-layout');
   await layout.evaluate(e=>e.scrollTop=e.scrollHeight);await p.waitForTimeout(300);
   await layout.evaluate(e=>e.scrollTop=0);await p.waitForTimeout(250);
   const sample=await p.evaluate(async()=>{
    const layout=document.querySelector('.project-layout'),img=document.querySelector('.project-description img');
    let removedImages=0;const samples=[];
    const observer=new MutationObserver(records=>{for(const r of records)for(const n of r.removedNodes)if(n.nodeType===1)removedImages+=(n.matches('img')?1:0)+n.querySelectorAll('img').length});observer.observe(document.querySelector('.project-description'),{childList:true,subtree:true});
    for(let i=0;i<75;i++){await new Promise(r=>setTimeout(r,40));samples.push({top:layout.scrollTop,height:layout.scrollHeight})}
    observer.disconnect();return {sameImage:img===document.querySelector('.project-description img'),removedImages,maxTop:Math.max(...samples.map(s=>s.top)),minHeight:Math.min(...samples.map(s=>s.height)),maxHeight:Math.max(...samples.map(s=>s.height))};
   });
   assert.equal(sample.sameImage,true,`${engine.name()}: ${JSON.stringify(sample)}`);assert.equal(sample.removedImages,0);assert.ok(sample.maxTop<=1,JSON.stringify(sample));assert.equal(sample.minHeight,sample.maxHeight);
   await p.screenshot({path:`${evidence}/detail-${engine.name()}.png`});await p.close();
  }finally{await b.close()}
 }
});

test('logos survive page navigation, update after actions and stay isolated between accounts',async()=>{
 const p=await browser.newPage();await fixture(p);
 const skins=async()=>{await p.getByRole('button',{name:'Skins',exact:true}).click();await p.getByRole('button',{name:'Logo',exact:true}).click()},home=()=>p.getByRole('button',{name:'Home',exact:true}).click();
 await skins();await p.getByRole('button',{name:'Use Crown logo'}).waitFor();
 for(let i=0;i<3;i++){await home();await skins();await p.getByRole('button',{name:'Use Crown logo'}).waitFor()}
 assert.equal(await p.evaluate(()=>window.__calls.filter(c=>c.cmd==='asset_action'&&c.args.op==='list').length),1);
 assert.equal(await p.getByText('Updating assets…',{exact:true}).count(),0);
 await p.getByRole('button',{name:'Redeem',exact:true}).click();await p.getByLabel('Redemption code',{exact:true}).fill('TEST');await p.getByRole('button',{name:'Redeem code',exact:true}).click();await p.getByRole('button',{name:'Use Cash logo'}).click();
 await p.waitForFunction(()=>document.querySelector('[aria-label="Use Cash logo"]')?.getAttribute('aria-pressed')==='true');
 await home();await skins();assert.equal(await p.getByRole('button',{name:'Use Cash logo'}).getAttribute('aria-pressed'),'true');
 await p.evaluate(()=>{window.__account={...window.__account,accountId:'account-b',uuid:'2'.repeat(32),name:'Other'};window.__assets={items:[],features:[],equipment:[]};window.dispatchEvent(new Event('unbox:profiles-changed'))});
 await p.waitForFunction(()=>document.querySelector('.skin-identity strong')?.textContent==='Other');await p.getByRole('button',{name:'Logo',exact:true}).click();await p.waitForTimeout(250);
 assert.equal(await p.getByRole('button',{name:'Use Cash logo'}).count(),0);assert.equal(await p.getByRole('button',{name:'Use Crown logo'}).count(),0);assert.equal(await p.getByRole('button',{name:'Use Unbox logo'}).getAttribute('aria-pressed'),'true');
 await p.close();
});

test('logo library reuses social assets and receives background changes without a list request',async()=>{
 const p=await browser.newPage();await fixture(p);await p.evaluate(()=>window.__socialAssets=true);
 await p.locator('.account-badge[src$="unbox-creator-crown.svg"]').waitFor();
 await p.getByRole('button',{name:'Skins',exact:true}).click();await p.getByRole('button',{name:'Logo',exact:true}).click();await p.getByRole('button',{name:'Use Crown logo'}).waitFor();
 assert.equal(await p.evaluate(()=>window.__calls.filter(c=>c.cmd==='asset_action').length),0);
 await p.getByRole('button',{name:'Home',exact:true}).click();
 await p.evaluate(()=>{window.__assets={items:[{id:'unbox-fluttering-cash',kind:'logo',name:'Cash',resource:null}],features:[],equipment:[{slot:'logo',item:'unbox-fluttering-cash'}]}});
 await p.locator('.account-badge[src$="unbox-fluttering-cash.svg"]').waitFor();
 await p.evaluate(()=>window.__socialAssets=false);await p.waitForTimeout(1100);
 await p.getByRole('button',{name:'Skins',exact:true}).click();await p.getByRole('button',{name:'Logo',exact:true}).click();await p.getByRole('button',{name:'Use Cash logo'}).waitFor();
 assert.equal(await p.getByRole('button',{name:'Use Crown logo'}).count(),0);assert.equal(await p.evaluate(()=>window.__calls.filter(c=>c.cmd==='asset_action').length),0);
 await p.close();
});

test('logo loads are deduplicated across navigation and a failed first request can retry',async()=>{
 const p=await browser.newPage();await fixture(p);await p.evaluate(()=>{window.__assetDelay=700;window.__assetFailure=true});
 await p.getByRole('button',{name:'Skins',exact:true}).click();await p.getByRole('button',{name:'Logo',exact:true}).click();
 await p.waitForFunction(()=>window.__calls.some(c=>c.cmd==='asset_action'));
 await p.getByRole('button',{name:'Home',exact:true}).click();await p.getByRole('button',{name:'Skins',exact:true}).click();await p.getByRole('button',{name:'Logo',exact:true}).click();
 await p.getByRole('alert').getByText('Asset connection interrupted',{exact:false}).waitFor();
 assert.equal(await p.evaluate(()=>window.__calls.filter(c=>c.cmd==='asset_action').length),1);
 await p.evaluate(()=>{window.__assetFailure=false;window.__assetDelay=100});await p.getByRole('button',{name:'Retry',exact:true}).click();
 await p.getByRole('button',{name:'Use Crown logo'}).waitFor();assert.equal(await p.evaluate(()=>window.__calls.filter(c=>c.cmd==='asset_action').length),2);
 await p.close();
});
