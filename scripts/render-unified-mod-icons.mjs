// Offline SVG rasterization. Only these generated textures are loaded by Minecraft.
import {chromium} from '@playwright/test';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import path from 'node:path';
const root=path.resolve(import.meta.dirname,'..');
const manifest=JSON.parse(readFileSync(path.join(root,'design/mod-icons/manifest.json'),'utf8'));
const dest=path.join(root,'client-mod/src/main/resources/assets/unbox/textures/ui');mkdirSync(dest,{recursive:true});
const browser=await chromium.launch({headless:true});const page=await browser.newPage();
for(const id of new Set(Object.values(manifest).map(m=>m.asset))){
 const svg=readFileSync(path.join(root,'design/mod-icons/svg',id+'.svg'),'utf8');
 const data=await page.evaluate(async svg=>{
  const image=new Image();const source=svg.replace('<svg ','<svg style="color:white" ');image.src='data:image/svg+xml;base64,'+btoa(unescape(encodeURIComponent(source)));await image.decode();
  const canvas=document.createElement('canvas');canvas.width=canvas.height=384;canvas.getContext('2d').drawImage(image,0,0,384,384);return canvas.toDataURL('image/png').split(',')[1];
 },svg);
 writeFileSync(path.join(dest,'module-'+id+'.png'),Buffer.from(data,'base64'));
 writeFileSync(path.join(dest,'module-'+id+'.png.mcmeta'),JSON.stringify({texture:{blur:true,clamp:true}}));
}
await page.setViewportSize({width:1200,height:1600});
await page.setContent(`<style>body{background:#e8e8ec;color:#2d2c35;font:14px sans-serif;margin:24px;display:grid;grid-template-columns:repeat(8,1fr);gap:18px}.icon{height:145px;display:flex;align-items:center;flex-direction:column;justify-content:center;gap:12px}svg{width:76px;height:76px;color:#2d2c35}span{text-align:center}</style>`+Object.entries(manifest).map(([id,m])=>`<div class="icon">${readFileSync(path.join(root,'design/mod-icons/svg',m.asset+'.svg'),'utf8').replace(/color="#f5f6f8"/g,'')}<span>${m.title}</span></div>`).join(''));
await page.screenshot({path:path.join(root,'design/mod-icons/svg-contact-sheet.png'),fullPage:true});await browser.close();
console.log('Generated game textures and SVG inspection sheet.');
