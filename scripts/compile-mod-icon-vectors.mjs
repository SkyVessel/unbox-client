// Offline SVG -> normalized contour commands. Runtime uses existing Java2D/texture backends.
import {chromium} from '@playwright/test';
import {readFileSync,writeFileSync,mkdirSync,rmSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
const root=path.resolve(import.meta.dirname,'..'),temp=path.join(root,'.cache/mod-icon-vector-compile');mkdirSync(temp,{recursive:true});
const manifest=JSON.parse(readFileSync(path.join(root,'design/mod-icons/manifest.json'),'utf8')),result={};
const browser=await chromium.launch({headless:true}),page=await browser.newPage();
try{
for(const asset of new Set(Object.values(manifest).map(x=>x.asset))){
 const svg=readFileSync(path.join(root,'design/mod-icons/svg',asset+'.svg'),'utf8');
 const png=await page.evaluate(async svg=>{const img=new Image();img.src='data:image/svg+xml;base64,'+btoa(unescape(encodeURIComponent(svg.replace('<svg ','<svg style="color:black" '))));await img.decode();const c=document.createElement('canvas');c.width=c.height=1536;const g=c.getContext('2d');g.fillStyle='white';g.fillRect(0,0,1536,1536);g.drawImage(img,0,0,1536,1536);return c.toDataURL().split(',')[1];},svg);
 const raster=path.join(temp,'mask.png'),pbm=path.join(temp,'mask.pbm'),vector=path.join(temp,'trace.svg');writeFileSync(raster,Buffer.from(png,'base64'));
 execFileSync('magick',[raster,'-colorspace','gray','-threshold','50%',pbm]);execFileSync('potrace',[pbm,'-s','-o',vector,'--opttolerance','0.1']);
 const text=readFileSync(vector,'utf8'),commands=[];
 for(const match of text.matchAll(/<path\s+d="([^"]*)"/g)){
  const tokens=match[1].match(/[A-Za-z]|[-+]?(?:\d*\.\d+|\d+)(?:e[-+]?\d+)?/gi);let i=0,cmd='',x=0,y=0,sx=0,sy=0;
  while(i<tokens.length){if(/^[a-z]$/i.test(tokens[i]))cmd=tokens[i++];const c=cmd.toUpperCase(),rel=cmd!==c;
   if(c==='Z'){commands.push([4]);x=sx;y=sy;continue;}
   const n={M:2,L:2,C:6}[c];if(!n)throw Error('Unsupported trace '+cmd);const nums=tokens.slice(i,i+n).map(Number);i+=n;
   if(rel)for(let j=0;j<n;j+=2){nums[j]+=x;nums[j+1]+=y;}x=nums[n-2];y=nums[n-1];
   if(c==='M'){sx=x;sy=y;cmd=rel?'l':'L';}
   commands.push([{M:0,L:1,C:3}[c],...nums.map((v,j)=>Number((j%2?1-v/15360:v/15360).toFixed(7)))]);
  }
 }
 if(!commands.length)throw Error('Empty geometry '+asset);result[asset]=commands;
}
writeFileSync(path.join(root,'client-mod/src/main/resources/assets/unbox/ui/module-vectors.json'),JSON.stringify(result));
console.log('Compiled',Object.keys(result).length,'scalable icon contours');
}finally{await browser.close();rmSync(temp,{recursive:true,force:true});}
