import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {chromium,webkit} from '@playwright/test';
import {spawn} from 'node:child_process';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
let browser,server;
const evidence='design/validation/desktop-ui-2026-11-16';
before(async()=>{mkdirSync(evidence,{recursive:true});try{await fetch((process.env.UNBOX_UI_TEST_URL||'http://127.0.0.1:1420'))}catch{server=spawn('npm',['run','dev'],{stdio:'ignore'});for(let i=0;i<50;i++){try{await fetch((process.env.UNBOX_UI_TEST_URL||'http://127.0.0.1:1420'));break}catch{await new Promise(r=>setTimeout(r,100))}}}browser=await chromium.launch()});
after(async()=>{await browser?.close();server?.kill()});
async function fixture(p){
 await p.addInitScript(()=>{
  window.__calls=[];window.__job={busy:false,stage:'Idle'};
  window.__state={profiles:Array.from({length:24},(_,i)=>({id:'p'+i,name:'World '+i,version:'26.3',loader:'fabric',icon:['grass_block','stone','diamond_block','tnt','gold_block','oak_log'][i%6]})),selected:'p0',settings:{memory:4096,reducedMotion:false,minimize:false},account:{accountId:'ui-fixture',name:'Seahub',type:'microsoft',uuid:'fixture'},modules:{}};
  window.__state=JSON.parse(localStorage.getItem('refinement-fixture')||'null')||window.__state;
  window.__friends=Array.from({length:12},(_,i)=>({id:'f'+i,name:['SkyVessel','Luna','Milo','Ollie','Nova','Alex','Sage','Finn','River','Kai','Ash','Cleo'][i],face:'/assets/face.png',code:'AABBCCDD'+String(i).padStart(4,'0'),accepted:1,online:i%2===0,kind:'microsoft',direction:'outgoing',state:'In menus'}));
  window.__TAURI_INTERNALS__={invoke:async(cmd,args)=>{window.__calls.push({cmd,args});if(cmd==='bootstrap')return {state:window.__state,dataDirectory:'/fixture'};if(cmd==='status')return window.__job;if(cmd==='read_modules')return {};if(cmd==='social_status')return {connected:true,friends:window.__friends,invites:[],self:{id:'self',code:'ABCDEF123456'}};if(cmd==='save_state'){window.__state=args.state;localStorage.setItem('refinement-fixture',JSON.stringify(args.state));return args.state}if(cmd==='create_profile')return {...args,id:'created'};if(cmd==='community'){if(args.op==='members')return {members:JSON.parse(localStorage.getItem('share-members:'+args.args.profileId)||'[]')};if(args.op==='share'){localStorage.setItem('share-members:'+args.args.profileId,JSON.stringify(args.args.members));return {members:args.args.members}}if(args.op==='inbox')return {threads:[]};if(args.op==='sync')return {profiles:[]};return {}}if(cmd==='news_feed')return [];return []}};
 });await p.goto((process.env.UNBOX_UI_TEST_URL||'http://127.0.0.1:1420'));await p.locator('.top-profiles').waitFor();
}
async function settled(p){await p.evaluate(async()=>{await document.fonts.ready;await Promise.all([...document.images].map(i=>i.decode().catch(()=>{})))});}
async function next(p){await p.getByRole('button',{name:'Next',exact:true}).click()}
test('profile pagination stays inside top bar and follows selected profile across resizing',async()=>{
 const p=await browser.newPage({viewport:{width:1280,height:800}});await fixture(p);await settled(p);
 assert.equal(await p.locator('.hero .profile-rail').count(),0);assert.equal(await p.locator('.topbar .profile-add').count(),1);
 assert.equal(await p.getByLabel('Previous profiles').isDisabled(),true);assert.equal(await p.locator('.topbar .profile-tools').count(),0);assert.equal(await p.locator('.hero-version .profile-tools').count(),1);assert.equal(await p.locator('.hero-version').innerText(),'26.3\nFabric · Java Edition');assert.equal(await p.locator('.profile-pagination small').count(),0);await p.getByLabel('Next profiles').click();assert.equal(await p.evaluate(()=>window.__state.selected),'p0');
 assert.equal(await p.getByLabel('Previous profiles').isDisabled(),false);await p.getByLabel('Previous profiles').click();assert.equal(await p.locator('.profile-item').first().getAttribute('aria-label'),'World 0 · fabric 26.3');await p.getByLabel('Next profiles').click();const nextName=await p.locator('.profile-item').first().getAttribute('aria-label');assert.ok(!nextName.startsWith('World 0 ·'));
 await p.locator('.profile-item').first().click();await p.waitForFunction(()=>window.__state.selected!=='p0');
 for(const [width,height] of [[1000,720],[1280,800],[1920,1080],[3840,2160],[1000,720]]){
  await p.setViewportSize({width,height});await p.waitForTimeout(80);assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.equal(await p.locator('.profile-item.active').count(),1);
  const r=await p.evaluate(()=>{const hero=document.querySelector('.hero').getBoundingClientRect(),launch=document.querySelector('.launch').getBoundingClientRect(),account=document.querySelector('.account').getBoundingClientRect(),bar=document.querySelector('.top-profiles').getBoundingClientRect();return{center:Math.abs((hero.left+hero.width/2)-(launch.left+launch.width/2)),overlap:bar.right>account.left,outline:getComputedStyle(document.querySelector('.profile-item.active')).outlineStyle,bg:getComputedStyle(document.querySelector('.profile-item.active')).backgroundColor}});
  assert.ok(r.center<1);assert.equal(r.overlap,false);assert.equal(r.outline,'none');assert.equal(r.bg,'rgba(0, 0, 0, 0)');
 }
 await p.getByRole('button',{name:'Add friend',exact:true}).click();await p.getByLabel('Friend code').focus();assert.equal(await p.getByLabel('Friend code').evaluate(e=>getComputedStyle(e).outlineStyle),'none');
 await p.screenshot({path:`${evidence}/compact.png`});await p.evaluate(()=>{window.__state.profiles=window.__state.profiles.slice(0,1);window.__state.selected='p0';localStorage.setItem('refinement-fixture',JSON.stringify(window.__state))});await p.reload();await p.locator('.profile-item').waitFor();assert.equal(await p.locator('.profile-pagination').count(),0);await p.close();
});
test('five-step wizard keeps drafts, renders 24 icons and limits sharing to eight and submits membership',async()=>{
 const p=await browser.newPage({viewport:{width:1440,height:900}});await fixture(p);
 await p.getByRole('button',{name:'Create profile',exact:true}).click();assert.equal(await p.getByRole('button',{name:'Next',exact:true}).isDisabled(),true);
 await p.getByLabel('Profile name').fill('Evening with friends');await p.screenshot({path:`${evidence}/name-filled.png`});await next(p);
 await p.getByRole('button',{name:'1.8.9 Beta · unpvp'}).click();await next(p);assert.equal(await p.getByRole('button',{name:'Forge PvP · Classic'}).getAttribute('aria-pressed'),'true');
 await p.getByRole('button',{name:'Back',exact:true}).click();await p.getByRole('button',{name:'26.3 Beta · Client UI'}).click();await next(p);await next(p);
 assert.equal(await p.locator('.block-grid button').count(),24);await settled(p);assert.equal(await p.locator('.block-grid img').evaluateAll(images=>images.filter(i=>!i.naturalWidth).length),0);await p.screenshot({path:`${evidence}/icons.png`});
 await p.getByRole('button',{name:'Amethyst Block',exact:true}).click();await next(p);
 for(let i=0;i<8;i++)await p.locator('.share-friend').nth(i).click();assert.equal(await p.locator('.share-friend').nth(8).isDisabled(),true);assert.equal(await p.locator('.share-friend.active').count(),8);
 await p.locator('.share-friend').nth(0).click();assert.equal(await p.locator('.share-friend').nth(8).isDisabled(),false);await p.locator('.share-friend').nth(8).click();
 assert.equal(await p.locator('.share-friend-list').evaluate(e=>e.scrollHeight>e.clientHeight),true);
 await p.getByRole('button',{name:'Back',exact:true}).click();assert.equal(await p.getByRole('button',{name:'Amethyst Block'}).getAttribute('aria-pressed'),'true');await next(p);assert.equal(await p.locator('.share-friend.active').count(),8);
 await p.locator('.share-friend-list').evaluate(e=>e.scrollTop=0);await p.screenshot({path:`${evidence}/friends.png`});
 await p.getByRole('button',{name:'Confirm',exact:true}).click();await p.locator('.profile-wizard').waitFor({state:'detached'});
 assert.equal(await p.locator('.share-avatar').count(),8);const result=await p.evaluate(()=>({calls:window.__calls,stored:JSON.parse(localStorage.getItem('share-members:created'))}));assert.equal(result.stored.length,8);assert.equal(result.calls.filter(c=>c.cmd==='create_profile').length,1);assert.equal(result.calls.some(c=>c.cmd==='social_action'),false);assert.equal(result.calls.filter(c=>c.cmd==='community'&&c.args.op==='share').length,1);
 await p.locator('.share-avatar').first().hover();await p.waitForTimeout(200);assert.equal(await p.locator('.share-tooltip').first().isVisible(),true);assert.equal(await p.locator('.share-tooltip').first().innerText(),'Luna');const tooltip=await p.locator('.share-tooltip').first().evaluate(e=>{const t=e.getBoundingClientRect(),a=e.parentElement.getBoundingClientRect(),s=getComputedStyle(e);return{center:Math.abs(t.left+t.width/2-a.left-a.width/2),above:t.bottom<a.top,bg:s.backgroundColor,border:s.borderWidth,shadow:s.boxShadow}});assert.ok(tooltip.center<1&&tooltip.above);assert.equal(tooltip.bg,'rgba(0, 0, 0, 0)');assert.equal(tooltip.border,'0px');assert.equal(tooltip.shadow,'none');assert.ok((await p.locator('.share-avatar').first().evaluate(e=>getComputedStyle(e).transform)).includes('-5'));
 await settled(p);await p.screenshot({path:`${evidence}/home-shared.png`});await p.reload();await p.locator('.share-avatar').first().waitFor();assert.equal(await p.locator('.share-avatar').count(),8);await p.close();
});
test('launching uses letter animation, gold progress and plain playing state; reduced motion stops animation',async()=>{
 const p=await browser.newPage({viewport:{width:1280,height:800}});await fixture(p);await p.evaluate(()=>window.__job={busy:true,stage:'Downloading',progress:42,profileId:'p0'});await p.getByRole('button',{name:'launching',exact:true}).waitFor();assert.equal(await p.locator('.launch-letters>span').count(),9);assert.equal(await p.locator('.launch-menu').count(),0);assert.equal(await p.getByLabel('Launch progress').getAttribute('value'),'42');assert.equal(await p.locator('.launch-letters>span').first().evaluate(e=>getComputedStyle(e).animationName),'launch-letter');await p.screenshot({path:`${evidence}/launching.png`});const timing=await p.evaluate(()=>new Promise(resolve=>{const frames=[];let last=performance.now();function tick(now){frames.push(now-last);last=now;if(frames.length<120)requestAnimationFrame(tick);else{frames.shift();frames.sort((a,b)=>a-b);resolve({samples:frames.length,p50:frames[Math.floor(frames.length*.5)],p95:frames[Math.floor(frames.length*.95)],max:frames.at(-1)})}}requestAnimationFrame(tick)}));writeFileSync(`${evidence}/animation-timing.json`,JSON.stringify(timing,null,2));const keyframes=await p.locator('.launch-letters>span').first().evaluate(e=>e.getAnimations()[0].effect.getKeyframes());assert.equal(keyframes[0].transform,keyframes.at(-1).transform);assert.equal(keyframes[0].opacity,keyframes.at(-1).opacity);
 await p.emulateMedia({reducedMotion:'reduce'});assert.equal(await p.locator('.launch-letters>span').first().evaluate(e=>getComputedStyle(e).animationName),'none');await p.evaluate(()=>window.__job={busy:true,stage:'Playing',profileId:'p0'});await p.getByRole('button',{name:'playing',exact:true}).waitFor();assert.equal(await p.locator('.launch-letters').count(),0);assert.equal(await p.locator('.launch-progress').count(),0);await p.close();
});
test('all available icon names are accepted by native create validation',()=>{
 const model=readFileSync('app/src/model.ts','utf8'),native=readFileSync('src-tauri/src/main.rs','utf8');
 const icons=JSON.parse(model.match(/export const blocks = (\[[^;]+\])/)[1].replaceAll("'",'"'));assert.equal(icons.length,24);for(const name of icons){assert.ok(native.includes(`"${name}"`));assert.ok(readFileSync(`app/public/assets/blocks-3d/${name}.svg`,'utf8').includes('<image'))}
});
test('WebKit renders the creation flow without overflow or selection outlines',async()=>{
 const b=await webkit.launch();try{const p=await b.newPage({viewport:{width:1000,height:720}});await fixture(p);await p.getByRole('button',{name:'Create profile',exact:true}).click();await p.getByLabel('Profile name').fill('WebKit check');await next(p);await settled(p);assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);assert.equal(await p.locator('.version-card.active').evaluate(e=>getComputedStyle(e).outlineStyle),'none');await p.screenshot({path:`${evidence}/webkit-version.png`});}finally{await b.close()}
});
