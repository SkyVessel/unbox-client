import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
import {webkit} from '@playwright/test';

test('Glass Home, background import, reduced transparency and persisted appearance', async () => {
  const browser = await webkit.launch();
  try {
    const page = await browser.newPage({viewport:{width:1280,height:820}});
    await page.goto(process.env.UNBOX_UI_TEST_URL || 'http://127.0.0.1:1420');
    await page.evaluate(() => {
      localStorage.setItem('unbox-preview', JSON.stringify({
        profiles:[{id:'duel', name:'Duel Club', version:'1.8.9', loader:'forge', channel:'beta', icon:'stone'}],
        selected:'duel', settings:{memory:4096, reducedMotion:false, reducedTransparency:false}, account:null
      }));
    });
    await page.reload();
    await page.locator('.version-details').getByText('UnPvP · Forge').waitFor();
    const output='test-results/desktop-phase-one';
    mkdirSync(output,{recursive:true});
    for (const [width,height] of [[1000,720],[1280,820],[1920,1080]]) {
      await page.setViewportSize({width,height});
      await page.evaluate(async () => {await document.fonts.ready;await document.querySelector('.picture-blur').decode();});
      await page.screenshot({path:output+'/home-'+width+'.png', animations:'disabled'});
      assert.equal(await page.getByRole('button',{name:'launch',exact:true}).isVisible(),true);
    }
    async function appearance(){
      await page.getByRole('button',{name:'Settings',exact:true}).click();
      await page.getByRole('button',{name:'Appearance',exact:true}).click();
    }
    // The previous app stored its only imported picture under this key.
    await page.evaluate(async () => {
      const bytes = await fetch('/assets/coast.png').then(r=>r.arrayBuffer());
      await new Promise((resolve,reject)=>{
        const request=indexedDB.open('unbox-appearance',1);
        request.onsuccess=()=>{
          const db=request.result, tx=db.transaction('images','readwrite');
          tx.objectStore('images').put({name:'original.png',type:'image/png',bytes},'background');
          tx.oncomplete=()=>{db.close();resolve()};
          tx.onabort=()=>reject(tx.error);
        };
      });
    });
    await page.reload();await appearance();
    const imported = page.getByRole('group',{name:'Imported wallpapers'});
    const builtIn = page.getByRole('group',{name:'Built-in wallpapers'});
    const selected = () => page.locator('.wallpaper-select[aria-pressed=true]').getAttribute('aria-label');
    await imported.getByRole('button',{name:'Use original.png'}).waitFor();
    assert.equal(await selected(),'Use original.png');
    assert.equal(await builtIn.getByRole('button',{name:/Remove/}).count(),0);
    await page.getByLabel('Import background image').setInputFiles('app/public/assets/coast.png');
    await imported.getByRole('button',{name:'Use coast.png'}).waitFor();
    assert.equal(await selected(),'Use coast.png');
    await page.getByLabel('Text color').selectOption('white');
    await page.reload();await appearance();
    assert.equal(await page.getByLabel('Text color').inputValue(),'white');
    await imported.getByRole('button',{name:'Use coast.png'}).waitFor();
    assert.equal(await selected(),'Use coast.png');
    await builtIn.getByRole('button',{name:'Use Autumn ravine'}).click();
    await imported.getByRole('button',{name:'Use original.png'}).click();
    await imported.getByRole('button',{name:'Remove coast.png'}).click();
    await page.reload();await appearance();
    await imported.getByRole('button',{name:'Use original.png'}).waitFor();
    assert.equal(await selected(),'Use original.png');
    assert.equal(await imported.getByRole('button',{name:'Use coast.png'}).count(),0);
    await page.getByLabel('Text color').selectOption('black');
    await page.setViewportSize({width:1280,height:820});
    await page.screenshot({path:output+'/gallery.png'});
    await imported.getByRole('button',{name:'Remove original.png'}).click();
    await page.reload();await appearance();
    await page.waitForFunction(()=>!document.querySelector('#background-source').disabled);
    assert.equal(await selected(),'Use Distant Lights');
    assert.equal(await imported.getByRole('button',{name:/^Use /}).count(),0);
    await page.getByRole('switch',{name:'Reduced transparency'}).click();
    assert.equal(await page.locator('.picture-backdrop').count(),0);
    assert.equal(await page.getByLabel('Background blur').isDisabled(),true);
    await page.getByRole('switch',{name:'Reduced transparency'}).click();
    await page.getByLabel('Background',{exact:true}).selectOption('desktop');
    assert.equal(await page.locator('.picture-backdrop').count(),0);
  } finally { await browser.close(); }
});
