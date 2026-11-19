import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
import {webkit,chromium} from '@playwright/test';

for (const engine of [webkit,chromium]) {
  test(engine.name()+': launch modes sit to the left of Launch and switch the visible mod list',async()=>{
    const browser=await engine.launch();
    try {
      const page=await browser.newPage();
      await page.addInitScript(()=>{
        let selected='client';
        const state={profiles:[{id:'p1',name:'Alpine Club',version:'26.3',loader:'fabric',icon:'stone'}],selected:'p1',settings:{memory:4096,reducedMotion:true},account:{name:"ModeTest",type:"local",uuid:"test-account"}};
        window.__TAURI_INTERNALS__={transformCallback:()=>0,invoke:async(cmd,args)=>{
          if(cmd==='start_game'){window.launchArgs=args;return}
          if(cmd==='bootstrap')return {state,dataDirectory:'/fixture'};
          if(cmd==='launch_modes'){if(args.mode)selected=args.mode;return {modes:['client','fps','own'],selected}}
          if(cmd==='list_content')return [{name:selected+'.jar',title:selected+' fixture',size:123}];
          if(cmd==='status')return {busy:false,stage:'Idle'};
          if(cmd==='read_modules')return {};
          if(cmd==='social_status')return {connected:false,friends:[],invites:[]};
          return [];
        }};
      });
      await page.goto(process.env.UNBOX_UI_TEST_URL || 'http://127.0.0.1:1420');
      const group=page.getByRole('radiogroup',{name:'Launch mode'});
      const radio=name=>group.getByRole('radio',{name});
      await group.waitFor();await page.evaluate(()=>document.fonts.ready);
      for(const [width,height] of [[1000,720],[1280,820],[1920,1080]]){
        await page.setViewportSize({width,height});
        const r=await group.boundingBox(),launch=await page.getByRole('button',{name:'launch',exact:true}).boundingBox();
        assert.ok(r.x+r.width<=launch.x-8 && Math.abs(r.y+r.height/2-launch.y-launch.height/2)<1);
        assert.ok(await group.locator('img').evaluateAll(imgs=>imgs.every(i=>i.complete&&i.naturalWidth>0)));
        if(width===1280&&engine===webkit){
          mkdirSync('test-results/launch-modes',{recursive:true});
          await page.locator('.picture-blur').evaluate(image=>image.decode());
          await page.screenshot({path:'test-results/launch-modes/home.png'});
        }
      }
      await radio('FpsBoostOnly').click();
      await page.locator('.home-modes').getByText('Mods').click();
      await page.getByText('fps fixture').waitFor();
      await radio('FpsBoostOnly').press('ArrowRight');
      await page.getByText('own fixture').waitFor();
      const a=await radio('YourOwnMods').boundingBox(), b=await radio('Client Mods').boundingBox();
      await page.mouse.move(a.x+a.width/2,a.y+15);await page.mouse.down();
      await page.mouse.move(b.x+b.width/2,b.y+15,{steps:10});await page.mouse.up();
      await page.getByText('client fixture').waitFor();
      await radio('YourOwnMods').click();
      await page.getByText('own fixture').waitFor();
      await page.getByRole('button',{name:'launch',exact:true}).click();
      assert.deepEqual(await page.evaluate(()=>[window.launchArgs.id,window.launchArgs.expectedMode]),['p1','own']);
    } finally {await browser.close()}
  });
}
