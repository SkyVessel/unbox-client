import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
import {database} from './social-database.mjs';
import {sharedWorlds} from '../cloudflare/shared-worlds.mjs';

const hash=value=>createHash('sha256').update(value).digest('hex');
const schema=readFileSync(new URL('../cloudflare/shared-worlds.sql',import.meta.url),'utf8');

async function setup(t){
 const db=database();db.sql.exec(schema);t.after(()=>db.sql.close());
 const world=randomUUID(),environment=hash('fabric/26.3');
 const players=Array.from({length:4},()=>({id:randomUUID(),device:randomUUID(),kind:'unbox',uuid:randomUUID().replaceAll('-','')}));
 const data=new Map();let clock=100000,quota=false;
 const info=key=>{
  const bytes=data.get(key);if(!bytes)return null;
  return {key,size:bytes.length,checksums:{sha256:Uint8Array.from(Buffer.from(hash(bytes),'hex')).buffer},httpEtag:'"'+hash(bytes)+'"'};
 };
 const storage={async put(k,bytes){if(quota)throw Error('object quota exceeded');data.set(k,Buffer.from(bytes));return info(k)},async head(k){return info(k)},async get(k){
  if(!data.has(k))return null;
  const r=new Response(data.get(k));return Object.assign(r,info(k));
 }};
 async function send(user,op,b={},upload){
  const p=players[user],path='/v1/shared-worlds/'+(upload?'block/'+world+'/'+hash(upload):op);
  const headers=upload?{'Content-Length':String(upload.length),'X-Unbox-Epoch':String(b.epoch),'X-Unbox-Device':p.device}:{};
  const r=await sharedWorlds(new Request('https://local.invalid'+path,{method:upload?'PUT':'POST',headers,body:upload}),{DB:db,PROFILE_MODS:storage},path,{world,environment,device:p.device,...b},p,clock);
  return {status:r.status,...await r.json()};
 }
 async function prepare(user,parent,epoch,text,final){
  const value=Buffer.from(text);const manifest=Buffer.from(JSON.stringify({format:1,environment,parent,files:[{path:'level.dat',size:value.length,blocks:[hash(value)]}],deleted:[]}));
  for(const bytes of [value,manifest])assert.equal((await send(user,'',{epoch},bytes)).status,200);
  return {value,body:{revision:randomUUID(),manifest:hash(manifest),parent,epoch,final}};
 }
 await send(0,'create',{name:'Failure tests'});
 for(const [i,p] of players.entries())if(i)db.sql.prepare('INSERT INTO shared_world_members VALUES(?,?,?)').run(world,p.id,+(i<3));
 const start=await prepare(0,null,1,'prior saved world',true);
 assert.equal((await send(0,'commit',start.body)).head,start.body.revision);
 const host=await send(0,'presence',{willing:true,cached:start.body.revision});
 assert.equal((await send(0,'begin',{epoch:host.epoch})).status,200);
 return {db,world,players,data,prepare,send,start,host,advance:ms=>clock+=ms,setQuota:value=>quota=value,key:digest=>'shared-worlds/'+world+'/'+digest,
  state:()=>db.sql.prepare('SELECT phase,head,epoch,host FROM shared_worlds WHERE id=?').get(world)};
}

for(const failure of ['deleted','corrupt'])test('a '+failure+' remote block never gets a Saved confirmation and can be repaired',async t=>{
 const f=await setup(t),s=await f.prepare(0,f.start.body.revision,f.host.epoch,'updated inventory',true);
 const h=hash(s.value),key=f.key(h);
 if(failure==='deleted')f.data.delete(key);else f.data.set(key,Buffer.alloc(s.value.length,0x55)); // Same length; receipt survives.
 const commit=await f.send(0,'commit',s.body);
 assert.notEqual(commit.status,200);
 assert.equal(f.state().head,f.start.body.revision);
 const missing=await f.send(0,'missing',{epoch:f.host.epoch,hashes:[h]});assert.deepEqual(missing.missing,[h]);
 f.setQuota(true);await assert.rejects(f.send(0,'',{epoch:f.host.epoch},s.value),/quota/);
 assert.equal(f.state().head,f.start.body.revision);
 f.setQuota(false);assert.equal((await f.send(0,'',{epoch:f.host.epoch},s.value)).status,200);
 assert.equal((await f.send(0,'commit',s.body)).head,s.body.revision);
 assert.deepEqual(f.data.get(key),s.value);
});

test('a lost final response remains verifiable after another writer commits; only a fresh and permitted host takes over',async t=>{
 const f=await setup(t),base=f.start.body.revision;
 await f.send(1,'presence',{willing:true,cached:base});f.advance(20001); // Former candidate is stale.
 await f.send(2,'presence',{willing:true,cached:base});
 await f.send(3,'presence',{willing:true,cached:base}); // Online visitor without permission.
 const finish=await f.prepare(0,base,f.host.epoch,'stored diamond',true);
 await f.send(0,'commit',finish.body); // Simulate caller losing this response.
 const switched=f.state();assert.equal(switched.host,f.players[2].id);
 const again=await f.prepare(2,finish.body.revision,switched.epoch,'retrieved diamond',false);
 assert.equal((await f.send(2,'commit',again.body)).head,again.body.revision);
 assert.equal((await f.send(0,'commit',finish.body)).head,finish.body.revision);
 assert.equal((await f.send(0,'revision',{revision:finish.body.revision})).manifest,finish.body.manifest);
 assert.equal(f.state().head,again.body.revision);
 assert.notEqual((await f.send(0,'commit',{...finish.body,parent:again.body.revision,revision:randomUUID()})).status,200);
 assert.equal(f.state().head,again.body.revision);
});

test('a disconnected writer cannot publish a normal checkpoint after its running lease has expired',async t=>{
 const f=await setup(t),s=await f.prepare(0,f.start.body.revision,f.host.epoch,'pending progress',false);
 f.advance(46000);
 assert.notEqual((await f.send(0,'commit',s.body)).status,200);
 assert.equal(f.state().head,f.start.body.revision);
 assert.equal((await f.send(1,'presence',{willing:true})).phase,'recovery');
 assert.notEqual((await f.send(1,'recover',{parent:f.start.body.revision,revision:randomUUID()})).status,200);
});

test('larger manifests resume verification after lost progress responses without publishing a partial head',async t=>{
 const f=await setup(t),epoch=f.host.epoch,files=[];
 for(let i=0;i<30;i++){
  const bytes=Buffer.from('region-piece-'+i);
  assert.equal((await f.send(0,'',{epoch},bytes)).status,200);
  files.push({path:i?'region/'+i+'.mca':'level.dat',size:bytes.length,blocks:[hash(bytes)]});
 }
 const manifest=Buffer.from(JSON.stringify({format:1,environment:hash('fabric/26.3'),parent:f.start.body.revision,files,deleted:[]}));
 assert.equal((await f.send(0,'',{epoch},manifest)).status,200);
 const b={epoch,parent:f.start.body.revision,revision:randomUUID(),manifest:hash(manifest),final:true};
 const first=await f.send(0,'commit',b);assert.equal(first.verifying,true);assert.equal(f.state().head,b.parent);
 const snapshots=()=>f.db.sql.prepare('SELECT count(*) n FROM shared_world_revisions WHERE world=? AND id=?').get(f.world,b.revision).n;
 assert.equal(snapshots(),0);
 for(let attempt=0;attempt<files.length;attempt++){
  const result=await f.send(0,'commit',b);assert.equal(result.status,200);
  if(!result.verifying){assert.equal(result.head,b.revision);break}
  assert.equal(f.state().head,b.parent);
 }
 assert.equal(snapshots(),1);assert.equal(f.state().head,b.revision);
 assert.equal((await f.send(0,'commit',b)).head,b.revision);
});

test('private pack files require prior access to share and a world membership to download',async t=>{
 const {canReadBlob}=await import('../cloudflare/profile-blobs.mjs');
 const db=database();t.after(()=>db.sql.close());
 const actor=randomUUID(),guest=randomUUID(),stranger=randomUUID(),device=randomUUID(),world=randomUUID();
 const f={name:'local.jar',sha512:'a'.repeat(128),size:23,source:'unverified'};
 const pack={version:'26.3',loader:'fabric',removed:[],custom:true,addons:{version:'26.3',loader:'fabric',channel:'beta',name:'Test',icon:'stone',mods:[],external:[f]}};
 const send=(person)=>sharedWorlds(new Request('https://example.invalid',{method:'POST'}),{DB:db,PROFILE_MODS:{}},'/v1/shared-worlds/create',{name:'Test',world,device,pack,environment:'f'.repeat(64)},{kind:'unbox',id:person,uuid:person},10000);
 db.sql.prepare('INSERT INTO profile_blobs VALUES(?,?,1,0)').run(f.sha512,f.size);
 db.sql.prepare('INSERT INTO profile_blob_owners VALUES(?,?)').run(f.sha512,actor);
 assert.equal((await send(stranger)).status,400);
 assert.equal((await send(actor)).status,200);
 assert.equal(await canReadBlob(db,guest,f.sha512),false);
 db.sql.prepare('INSERT INTO shared_world_members VALUES(?,?,0)').run(world,guest);
 assert.equal(await canReadBlob(db,guest,f.sha512),true);
 assert.equal(await canReadBlob(db,stranger,f.sha512),false);
});
test('a host that never opened the restored save can be replaced without recovery',async t=>{
 const f=await setup(t),base=f.start.body.revision;
 await f.send(2,'presence',{willing:true,cached:base});
 const final=await f.prepare(0,base,f.host.epoch,'final intact',true);
 await f.send(0,'commit',final.body);
 const candidate=f.state();assert.equal(candidate.host,f.players[2].id);
 // Candidate lost power while downloading, before begin.
 f.advance(46000);assert.equal((await f.send(1,'presence',{willing:true})).phase,'sleep');
 const next=await f.send(1,'presence',{willing:true});assert.equal(next.host,f.players[1].id);
 assert.equal(next.head,final.body.revision);
 assert.notEqual((await f.send(2,'begin',{epoch:candidate.epoch})).status,200);
});
test('owner can recover an expired open session directly from the Worlds list',async t=>{
 const f=await setup(t);f.advance(46000);
 const listing=await f.send(0,'list');assert.equal(listing.worlds[0].phase,'recovery');
 const revision=randomUUID(),recovered=await f.send(0,'recover',{parent:f.start.body.revision,revision});
 assert.equal(recovered.head,revision);assert.equal(f.state().phase,'sleep');
});
