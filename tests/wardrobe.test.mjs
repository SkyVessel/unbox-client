import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {database} from './social-database.mjs';
import {wardrobe} from '../cloudflare/wardrobe.mjs';
import social from '../cloudflare/social.mjs';
import {serve} from '../cape-studio/service/worker.mjs';

test('a registered offline wearer and linked Microsoft UUID share one private wardrobe; observers can only fetch the equipped bytes',async()=>{
 const db=database();
 try{
  db.sql.exec(readFileSync(new URL('../cloudflare/wardrobe-schema.sql',import.meta.url),'utf8'));
  const owner=crypto.randomUUID(),offline=crypto.randomUUID().replaceAll('-',''),ms=crypto.randomUUID().replaceAll('-','');
  db.sql.prepare("INSERT INTO people(id,code,token_hash,name,uuid,kind) VALUES(?,?,?,?,?,'unbox')").run(owner,'TESTCODE','fixture-hash','Player',offline);
  db.sql.prepare("INSERT INTO unbox_accounts VALUES('fixture@test.invalid',?,1,'x','y',1,0)").run(owner);
  db.sql.prepare('INSERT INTO unbox_microsoft_links(person_id,microsoft_uuid,microsoft_person_id) VALUES(?,?,?)').run(owner,ms,'verified');
  const a={accountId:owner},b={accountId:crypto.randomUUID()};
  const pixels=Buffer.alloc(512*256*4);pixels.set([255,42,34,255],0);
  const save={name:'My cape',width:512,height:256,kind:'cape',pixels:pixels.toString('base64')};
  assert.equal((await wardrobe(db,{},'save',save)).status,403);
  const id=(await (await wardrobe(db,a,'save',save)).json()).id;
  const publicGet=(uuid,headers={})=>serve(new Request('https://capes/v1/capes/'+uuid,{headers}),{DB:{prepare:()=>({bind:()=>({first:async()=>null})})},FRIENDS:{fetch:req=>social.fetch(req,{DB:db})}});
  assert.equal((await publicGet(offline)).status,404);
  assert.deepEqual((await (await wardrobe(db,b,'list',{})).json()).items,[]);
  for(const op of ['read','equip'])assert.equal((await wardrobe(db,b,op,{id})).status,404);
  assert.equal((await wardrobe(db,a,'equip',{id})).status,200);
  for(const uuid of [offline,ms]){
   const row=await publicGet(uuid);assert.equal(row.status,200);assert.deepEqual(Buffer.from(await row.arrayBuffer()),pixels);
   assert.equal((await publicGet(uuid,{'If-None-Match':row.headers.get('etag')})).status,304);
  }
  // A second registered user's offline UUID must never shadow a linked Minecraft player.
  const other=b.accountId;
  db.sql.prepare("INSERT INTO people(id,code,token_hash,name,uuid,kind) VALUES(?,?,?,?,?,'unbox')").run(other,'OTHERTEST','other-hash','Player',ms);
  db.sql.prepare("INSERT INTO unbox_accounts VALUES('other@test.invalid',?,1,'x','y',1,0)").run(other);
  const otherPixels=Buffer.alloc(64*32*4,112);
  const otherId=(await (await wardrobe(db,b,'save',{name:'Different cape',kind:'cape',width:64,height:32,pixels:otherPixels.toString('base64')})).json()).id;
  await wardrobe(db,b,'equip',{id:otherId});
  assert.deepEqual(Buffer.from(await (await publicGet(ms)).arrayBuffer()),pixels);
  await wardrobe(db,b,'remove',{id});assert.equal((await publicGet(offline)).status,200);
  await wardrobe(db,a,'equip',{id:null});assert.equal((await publicGet(ms)).status,404);
  assert.deepEqual(Buffer.from((await (await wardrobe(db,a,'read',{id})).json()).pixels,'base64'),pixels);
  await wardrobe(db,a,'remove',{id});assert.equal((await wardrobe(db,a,'read',{id})).status,404);
 }finally{db.sql.close()}
});

test('Microsoft-only wearer can use assets and publish just their active cape',async()=>{
 const db=database();
 try{
  const {hash}=await import('../cloudflare/social.mjs');
  const id=crypto.randomUUID(),uuid=crypto.randomUUID().replaceAll('-',''),token='8'.repeat(64);
  db.sql.prepare("INSERT INTO people(id,code,uuid,kind,token_hash,name) VALUES(?,?,?,'microsoft',?,'Solo')").run(id,'MSOWNER',uuid,await hash(token));
  const call=(path,body={})=>social.fetch(new Request('https://friends/v1/'+path,{method:'POST',headers:{Authorization:'Bearer '+token},body:JSON.stringify(body)}),{DB:db});
  const publicGet=()=>serve(new Request('https://capes/v1/capes/'+uuid),{DB:{prepare:()=>({bind:()=>({first:async()=>null})})},FRIENDS:{fetch:r=>social.fetch(r,{DB:db})}});
  assert.equal((await call('assets')).status,200);
  assert.equal((await call('assets/equip',{slot:'logo',item:null})).status,200);
  assert.deepEqual(await (await call('wardrobe/list')).json(),{items:[],equipped:null});
  for(const color of [24,96]){
   const bytes=Buffer.alloc(512*256*4,color);
   const post=await call('wardrobe/wear',{kind:'cape',width:512,height:256,name:'Solo cape',pixels:bytes.toString('base64')});
   assert.equal(post.status,200);
   const lib=await (await call('wardrobe/list')).json();assert.equal(lib.items.length,1);assert.equal(lib.equipped,(await post.json()).id);
   assert.deepEqual(Buffer.from(await (await publicGet()).arrayBuffer()),bytes);
  }
  assert.equal(db.sql.prepare('SELECT COUNT(*) n FROM unbox_accounts').get().n,0);
  assert.equal((await call('wardrobe/equip',{id:null})).status,200);
  assert.equal((await publicGet()).status,404);assert.deepEqual(await (await call('wardrobe/list')).json(),{items:[],equipped:null});
 }finally{db.sql.close()}
});
