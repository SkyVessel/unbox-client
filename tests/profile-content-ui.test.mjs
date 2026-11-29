import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chromium,webkit} from '@playwright/test';
import {mkdirSync} from 'node:fs';

const evidence='test-results/desktop-phase-one';
mkdirSync(evidence,{recursive:true});
async function fixture(page){
 await page.route('https://cdn.modrinth.com/**',r=>r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><rect width="48" height="48" rx="9" fill="#8355ba"/><path d="M12 30 24 10 36 30Z" fill="#f9d378"/></svg>'}));
 await page.addInitScript(()=>{
  window.__calls=[];window.__busy=false;window.__removed=null;
  window.__files=[
   {name:'a'.repeat(64)+'.jar',title:'Iris Shaders',icon:'https://cdn.modrinth.com/data/iris/icon.png',projectId:'iris',origin:'host',size:1000000},
   {name:'b'.repeat(64)+'.jar',title:'A very long installed mod name that must stay on one line without pushing either action off the card',icon:'https://cdn.modrinth.com/data/demo/icon.png',origin:'host',size:1500000},
   {name:'appleskin.jar',title:'AppleSkin',modId:'appleskin',officialKey:'appleskin',managed:true,size:5000},
   {name:'sodium.jar',title:'Sodium',icon:'https://cdn.modrinth.com/data/sodium/icon.png',projectId:'sodium',size:2000000},
   {name:'local-unknown-'+'c'.repeat(64)+'.jar',icon:'/missing-mod-icon.png',size:2000},
  ];
  const state={profiles:[{id:'p1',name:'Survival',version:'26.3',loader:'fabric',icon:'grass_block'}],selected:'p1',settings:{memory:4096,reducedMotion:true},account:null};
  window.__TAURI_INTERNALS__={transformCallback:()=>0,invoke:async(cmd,args={})=>{
   window.__calls.push({cmd,args});
   if(cmd==='bootstrap')return{state,dataDirectory:'/fixture'};
   if(cmd==='status')return{busy:window.__busy,profileId:'p1',stage:window.__busy?'Playing':'Idle'};
   if(cmd==='read_modules')return{};
   if(cmd==='save_state'){Object.assign(state,args.state);return args.state}
   if(cmd==='social_status')return{connected:false,friends:[],invites:[]};
   if(cmd==='launch_modes')return {modes:['client','fps','own'],selected:'client'};
   if(cmd==='edit_official_mods'){if(args.action==='remove'){window.__official=window.__files.find(f=>f.officialKey===args.slug);window.__files=window.__files.filter(f=>f!==window.__official)}else if(window.__official){window.__files.push(window.__official)}return}
   if(cmd==='list_content'&&args.kind==='Shaders')return structuredClone(window.__shaders);
   if(cmd==='remove_content'&&args.kind==='Shaders'){window.__shaders=window.__shaders.filter(f=>f.name!==args.name);return {token:'undo-shader'};}
   if(cmd==='list_content')return structuredClone(window.__files);
   if(cmd==='remove_content'){window.__removed=window.__files.find(f=>f.name===args.name);window.__files=window.__files.filter(f=>f.name!==args.name);return{token:'undo-mod'}};
   if(cmd==='restore_removed'){window.__files.push(window.__removed);return{}};
   if(cmd==='catalog_project')return{slug:args.project,title:args.project==='iris'?'Iris Shaders':'Sodium',description:'Project introduction',body:'## About this mod\n\nThe in-client project description.',downloads:12345,gallery:[]};
   if(cmd==='catalog_plan')return{token:'plan',entries:[],provided:[],optional:0,total:0};
   if(cmd==='catalog_search')return{hits:[],total_hits:0};
   if(cmd==='plugin:event|listen')return 1;
   return[];
  }};
 });
 await page.goto((process.env.UNBOX_UI_TEST_URL||'http://127.0.0.1:1420'));
 await page.locator('.home-modes').getByText('Mods').click();
 await page.locator('.installed-mod-row').first().waitFor();
}

for(const [engineName,engine] of Object.entries({chromium,webkit})){
 test(`${engineName}: long shader filenames leave the remove button visible and clickable`,async()=>{
  const browser=await engine.launch();
  try{
   const page=await browser.newPage({viewport:{width:1000,height:700}});
   await fixture(page);
   const filename='ComplementaryUnbound-'+ 'LongShaderPackName'.repeat(5) +'.zip';
   await page.evaluate(name=>window.__shaders=[{name,title:'Complementary Unbound',size:123456}],filename);
   await page.getByRole('tab',{name:'Shaders',exact:true}).click();
   const card=page.locator('.pack-file-row').filter({hasText:filename});
   await card.waitFor();
   const layout=await card.evaluate(el=>{
    const text=el.querySelector('.pack-file-info'),button=el.querySelector('button');
    const t=text.getBoundingClientRect(),b=button.getBoundingClientRect(),r=el.getBoundingClientRect();
    return {gap:b.left-t.right,inside:b.right<=r.right,overflow:text.scrollWidth>text.clientWidth+1};
   });
   assert.ok(layout.gap>=8 && layout.inside && !layout.overflow,JSON.stringify(layout));
   await card.getByRole('button',{name:'Remove '+filename,exact:true}).click();
   await card.waitFor({state:'detached'});
  }finally{await browser.close()}
 });
 test(`${engineName}: installed mods keep icons, one-line names and fixed actions at three window sizes`,async()=>{
  const browser=await engine.launch();try{const page=await browser.newPage();await fixture(page);
   await page.waitForFunction(()=>document.querySelectorAll('.installed-mod-icon>svg').length===1);
   for(const [width,height]of[[1000,720],[1440,900],[1920,1080]]){
    await page.setViewportSize({width,height});await page.evaluate(()=>document.fonts.ready);
    const layout=await page.locator('.installed-mod-row').evaluateAll(rows=>rows.map(row=>{
     const title=row.querySelector('strong'),actions=row.querySelector('.installed-mod-actions'),icon=row.querySelector('.installed-mod-icon');
     const r=row.getBoundingClientRect(),t=title.getBoundingClientRect(),a=actions.getBoundingClientRect(),i=icon.getBoundingClientRect(),css=getComputedStyle(title);
     return{overflow:row.scrollWidth>row.clientWidth+1,height:r.height,iconWidth:i.width,actionWidth:a.width,space:a.left-t.right,right:r.right-a.right,ellipsis:css.textOverflow,whiteSpace:css.whiteSpace,clipped:title.scrollWidth>title.clientWidth};
    }));
    assert.ok(layout.every(r=>!r.overflow&&r.height<=46&&r.iconWidth===30&&r.actionWidth>=54&&r.space>=6&&r.right>=4),JSON.stringify(layout));
    assert.ok(layout.every(r=>r.ellipsis==='ellipsis'&&r.whiteSpace==='nowrap'));
    assert.ok(layout.some(r=>r.clipped));assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    await page.screenshot({path:`${evidence}/mods-${engineName}-${width}.png`});
   }
   const client=page.getByRole('region',{name:'Client Mods list'}), yours=page.getByRole('region',{name:'Your Mods list'});
   assert.equal(await client.locator('.installed-mod-name').allTextContents().then(names=>names.join()),'AppleSkin');
   await page.getByRole('button',{name:'Remove appleskin.jar'}).click();
   await page.getByText('Official mod removed',{exact:true}).waitFor();
   assert.equal(await client.getByText('AppleSkin').count(),0);
   await page.getByRole('button',{name:'Reset official mods'}).click();
   await client.getByText('AppleSkin').waitFor();
   assert.ok(await client.locator('img').evaluate(image=>image.complete && image.naturalWidth>0));
   assert.equal(await yours.getByText('Iris Shaders',{exact:true}).count(),1);
   await page.evaluate(()=>{
    for (let i=0;i<50;i++) for (const managed of [true,false]) window.__files.push({
     name:`scroll-${managed}-${i}.jar`, title:`Example mod ${i}`, managed, size:500
    });
    window.dispatchEvent(new Event('focus'));
   });
   await page.getByText('Example mod 49',{exact:true}).first().waitFor();
   for(const [width,height] of [[1000,720],[1440,900]]) {
    await page.setViewportSize({width,height});
    const c=await client.boundingBox(), y=await yours.boundingBox();
    assert.ok(y.x>=c.x+c.width && Math.abs(y.y-c.y)<2);
    await client.evaluate(el=>{el.scrollTop=100});
    assert.equal(await client.evaluate(el=>el.scrollTop),100);
    assert.equal(await yours.evaluate(el=>el.scrollTop),0);
    assert.ok(await yours.evaluate(el=>el.scrollHeight>el.clientHeight));
   }
   assert.equal(await page.getByRole('button',{name:/^Share /}).count(),0);
   assert.equal(await page.getByRole('button',{name:'Remove '+'a'.repeat(64)+'.jar'}).isDisabled(),true);
   const unavailable=page.getByRole('button',{name:'Details for local-unknown-'+'c'.repeat(64)+'.jar'});
   await unavailable.dispatchEvent('click');await unavailable.focus();await page.keyboard.press('Enter');
   assert.equal(await page.locator('.project-page').count(),0);
   assert.equal(await page.evaluate(()=>window.__calls.filter(c=>c.cmd==='catalog_project').length),0);
   await page.getByRole('button',{name:'Details for Iris Shaders',exact:true}).click();
   await page.getByRole('heading',{name:'About this mod',exact:true}).waitFor();
   assert.equal(await page.evaluate(()=>window.__calls.find(c=>c.cmd==='catalog_project').args.project),'iris');
   assert.equal(await page.locator('.market-header small').innerText(),'12K downloads');
   await page.getByRole('button',{name:'Back to profile',exact:true}).click();
   await page.getByRole('button',{name:'Remove sodium.jar',exact:true}).click();
   await page.getByText('sodium.jar removed',{exact:true}).waitFor();
   assert.deepEqual(await page.evaluate(()=>window.__calls.find(c=>c.cmd==='remove_content').args),{id:'p1',kind:'Mods',name:'sodium.jar'});
   await page.getByRole('button',{name:'Undo',exact:true}).click();await page.getByRole('button',{name:'Remove sodium.jar',exact:true}).waitFor();
   assert.equal(await page.evaluate(()=>window.__calls.find(c=>c.cmd==='restore_removed').args.token),'undo-mod');
   await page.evaluate(()=>window.__busy=true);
   await page.waitForFunction(()=>document.querySelector('button[aria-label="Remove sodium.jar"]')?.disabled);
   await page.getByRole('button',{name:'Discover',exact:true}).click();
   const search=page.getByRole('textbox',{name:'Search Modrinth'});
   const appearance=()=>search.evaluate(input=>[input,input.parentElement].map(node=>{
    const css=getComputedStyle(node);return [css.backgroundColor,css.color,css.boxShadow,css.outlineStyle];
   }));
   const idle=await appearance();
   await search.click();
   assert.deepEqual(await appearance(),idle);
   await search.pressSequentially('sodium');assert.equal(await search.inputValue(),'sodium');
   await search.fill('');
   const brand=page.locator('.market-provider img');await brand.waitFor();
   assert.equal(await brand.getAttribute('src'),'/assets/modrinth.svg');
   await page.waitForFunction(()=>{const i=document.querySelector('.market-provider img');return i?.complete&&i.naturalWidth>0});
   assert.equal(await page.locator('.market-provider').innerText(),'Modrinth');
   await page.screenshot({path:`${evidence}/modrinth-${engineName}.png`});
  }finally{await browser.close()}
 });
}
