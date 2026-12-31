// Run npm run build, then npx playwright test tests/skin-paint.spec.mjs
import {test,expect} from '@playwright/test';
import {existsSync} from 'node:fs';

test.use({launchOptions:{channel:process.env.UNBOX_TEST_BROWSER,args:['--enable-unsafe-swiftshader']}});

test('paint through the 3D viewport without marking the skin while navigating',async({page})=>{
 await page.route('**/*',route=>{
  const url=new URL(route.request().url());
  const path='dist'+(url.pathname==='/'?'/index.html':url.pathname);
  return url.hostname==='localhost'&&existsSync(path)?route.fulfill({path}):route.abort();
 });
 await page.addInitScript(()=>localStorage.setItem('unbox-preview',JSON.stringify({
  profiles:[],selected:null,account:{name:'Preview',accountId:'preview',type:'local'},settings:{memory:4096},modules:{}
 })));
 await page.goto('http://localhost/');
 await page.getByTitle('Skins',{exact:true}).click();
 await page.getByLabel('Create skin').click();
 const canvas=page.getByLabel('3D skin painting canvas');
 await expect(canvas).toBeVisible();
 const b=await canvas.boundingBox(),x=b.x+b.width/2,y=b.y+b.height/2;
 const mouse=page.mouse;
 const draft=()=>page.evaluate(()=>localStorage.getItem('unbox-skin-v1:preview'));
 async function pixel(u,v){
  return page.evaluate(async([u,v])=>{
   const img=new Image();
   img.src=JSON.parse(localStorage.getItem('unbox-skin-v1:preview')).skin;
   await img.decode();
   const ctx=document.createElement('canvas').getContext('2d');
   ctx.drawImage(img,0,0);
   return Array.from(ctx.getImageData(u,v,1,1).data);
  },[u,v]);
 }
 await page.fill('#hex','#ff1122');
 await mouse.click(x,y);
 await expect.poll(draft).toBeTruthy();
 const original=await draft();
 const label=page.locator('.skin-hit');
 await expect(label).toContainText('Front');
 const coords=async()=> (await label.innerText()).split('·').pop().split(',').map(n=>Number(n)-1);
 const [fx,fy]=await coords();
 expect(await pixel(20+fx,20+fy)).toEqual([255,17,34,255]);
 await mouse.down({button:'middle'});
 await mouse.move(x+262,y,{steps:5});
 await mouse.up({button:'middle'});
 await mouse.move(x,y);
 await expect(label).toContainText('Back');
 await mouse.wheel(0,-120);
 await expect(page.getByLabel('Reset view')).toHaveText(/%/);
 await page.fill('#hex','#334477');
 await mouse.click(x,y);
 const [bx,by]=await coords();
 await expect.poll(()=>pixel(32+bx,20+by)).toEqual([51,68,119,255]);
 await page.getByRole('button',{name:'Undo'}).click();
 await expect.poll(draft).toEqual(original);
});
