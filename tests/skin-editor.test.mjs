import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';

const source=readFileSync(new URL('../app/src/skinAtlas.ts',import.meta.url),'utf8');
const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const {parts,faces,region,blank,fill,remap}=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));

for(const model of ['classic','slim']){
 test(model+' skin faces are separate and blank outer layers are transparent',()=>{
  const used=new Set(),pixels=blank(model);
  for(const part of parts(model))for(const layer of ['base','overlay'])for(const face of faces){
   const {x,y,w,h}=region(part,layer,face);
   assert.ok(x>=0&&y>=0&&x+w<=64&&y+h<=64);
   for(let i=x;i<x+w;i++)for(let j=y;j<y+h;j++){
    const p=j*64+i;
    assert(!used.has(p));used.add(p);
    assert.equal(pixels[p],layer==='base'?0xffffffff:0);
   }
  }
 });
}

test('fill is confined to the selected face and respects boundaries',()=>{
 const pixels=blank('classic'),head=region(parts('classic')[0],'base','Front');
 assert.deepEqual(head,{x:8,y:8,w:8,h:8});
 for(let i=8;i<16;i++)pixels[i*64+12]=1;
 fill(pixels,head,8*64+8,2);
 assert.equal(pixels.filter(p=>p===2).length,32);
 assert.equal(pixels[8*64+7],0xffffffff);
 assert.equal(pixels[8*64+13],0xffffffff);
});

test('model switch keeps arm faces and outer layers aligned and leaves the source intact',()=>{
 const data=blank('classic');
 for(const i of [2,3])for(const layer of ['base','overlay'])for(const [k,f] of faces.entries()){
  const r=region(parts('classic')[i],layer,f);
  fill(data,r,r.y*64+r.x,100*i+(layer==='base'?10:20)+k);
 }
 const before=data.slice(),slim=remap(data,'classic','slim');
 assert.deepEqual(data,before);
 assert.equal(slim[20*64+54],0);
 assert.equal(slim[20*64+51],211);
 assert.deepEqual(remap(slim,'slim','classic'),data);
});
