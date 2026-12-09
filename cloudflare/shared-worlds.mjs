import {requireBlobs} from './profile-blobs.mjs';
import {snapshot as profileSnapshot} from './messaging.mjs';
// A D1 compare-and-swap publishes an immutable R2 manifest only after all its blocks exist.
const reply=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store'}});
const fail=(message,status=409)=>reply({error:message},status);
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v);
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const changed=r=>(r.meta?.changes??r.changes)>0;
const key=(world,digest)=>'shared-worlds/'+world+'/'+digest;
const lease=45000, blockSize=1024*1024;
const hex=buf=>Array.from(new Uint8Array(buf),x=>x.toString(16).padStart(2,'0')).join('');
function member(w,me){return w.member===me.id||w.member===me.sourceId}
function pathOK(path){
 return typeof path==='string'&&path.length<1024&&!/[\\:\x00-\x1f]/.test(path)&&path.split('/').every(p=>p&&p!=='.'&&p!=='..'&&!p.endsWith('.')&&!p.endsWith(' ')&&!/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(p));
}
export function manifestBlocks(m,env,parent){
 if(!m||m.format!==1||m.environment!==env||m.parent!==parent||!Array.isArray(m.files)||!Array.isArray(m.deleted))throw Error('World manifest does not match this session');
 const blocks=new Map(),names=new Set();
 for(const f of m.files){
  if(!pathOK(f.path)||names.has(f.path.toLowerCase())||!Number.isSafeInteger(f.size)||f.size<0||!Array.isArray(f.blocks)||f.blocks.length!==Math.ceil(f.size/blockSize))throw Error('Invalid world file');
  names.add(f.path.toLowerCase());
  for(const [i,h] of f.blocks.entries()){
   const n=Math.min(blockSize,f.size-i*blockSize);
   if(!hash(h)||(blocks.has(h)&&blocks.get(h)!==n))throw Error('Invalid world block');
   blocks.set(h,n);
  }
 }
 if(!m.files.some(f=>f.path==='level.dat'&&f.size>0)||m.deleted.some(p=>!pathOK(p)||names.has(p.toLowerCase())))throw Error('Incomplete world manifest');
 return blocks;
}
const status=w=>({id:w.id,name:w.name,owner:w.owner,ownerUuid:w.owner_uuid,environment:w.environment,head:w.head,saved:w.saved,epoch:w.epoch,phase:w.phase,host:w.host,device:w.device,until:w.until_ms,opened:w.opened,pack:w.pack?JSON.parse(w.pack):null,route:w.route?JSON.parse(w.route):null,canHost:!!w.can_host});
export async function sharedWorlds(request,env,path,b,me,now){
 const db=env.DB,store=env.PROFILE_MODS;
 if(!['microsoft','unbox'].includes(me.kind))return fail('Sign in to use shared worlds',403);
 if(!store)return fail('World storage is unavailable',503);
 const q=(s,...a)=>db.prepare(s).bind(...a);
 const ids=[me.id,me.sourceId||me.id];
 const read='SELECT w.*,a.world enabled,n.number,m.person member,m.can_host FROM shared_worlds w LEFT JOIN coreless_worlds a ON a.world=w.id LEFT JOIN coreless_addresses n ON n.world=w.id JOIN shared_world_members m ON m.world=w.id AND m.person IN (?,?)';
 const op=path.slice('/v1/shared-worlds/'.length);
 const address=w=>!w.enabled?null:b.addressFormat===2&&w.number?`w${w.number}.coreless.localhost:25565`:`${w.id}.coreless.invalid:25565`;
 const phase=w=>w.phase==='open'&&w.until_ms<=now?(w.opened?'recovery':'sleep'):w.phase;
 if(op==='resolve-address'){
  const numbered=Number.isSafeInteger(b.number)&&b.number>0;
  if(!numbered&&!uuid(b.world))return fail('Invalid Coreless address',400);
  const w=await q(read+(numbered?' WHERE n.number=? LIMIT 1':' WHERE a.world=? LIMIT 1'),...ids,numbered?b.number:b.world).first();
  if(!w)return fail('This account has no access to that Coreless world',403);
  return reply({world:w.id,address:address(w),phase:phase(w),canHost:!!w.can_host});
 }
 if(op==='list'&&request.method==='POST'){
  const rows=await q(read+' ORDER BY w.name',...ids).all();
  return reply({worlds:rows.results.map(w=>({...status(w.phase==='open'&&w.until_ms<=now?{...w,phase:w.opened?'recovery':'sleep',route:null}:w),address:address(w),isOwner:w.owner===w.member})),self:me.id,corelessAvailable:true});
 }
 if(op==='create'&&request.method==='POST'){
  if(!uuid(b.world)||!uuid(b.device)||typeof b.name!=='string'||!b.name.trim()||b.name.length>255||!hash(b.environment))return fail('Invalid world',400);
  const pack=b.pack;
  if(pack && (pack.version!=='26.3'||pack.loader!=='fabric'||!Array.isArray(pack.removed)||pack.removed.length>256||pack.removed.some(x=>typeof x!=='string'||x.length>150)||(pack.fabricApi!=null&&!/^[a-zA-Z0-9_-]{1,80}$/.test(pack.fabricApi))))return fail('Invalid pack description',400);
  if(pack?.custom===true){
   try{
    pack.addons=profileSnapshot(pack.addons);
    if(pack.addons.version!==pack.version||pack.addons.loader!==pack.loader)return fail('Incompatible world mods',400);
    await requireBlobs(db,me.id,pack.addons.external);
   }catch(e){return fail(e.message,400)}
  }else if(pack){delete pack.addons}
  const existing=await q('SELECT owner,device FROM shared_worlds WHERE id=?',b.world).first();
  if(existing)return existing.owner===me.id?reply({id:b.world}):fail('World already exists');
  await db.batch([q("INSERT INTO shared_worlds(id,owner,owner_uuid,name,environment,epoch,phase,host,device,until_ms,pack) VALUES(?,?,?,?,?,1,'draft',?,?,?,?)",b.world,me.id,me.uuid,b.name.trim(),b.environment,me.id,b.device,now+lease,pack?JSON.stringify(pack):null),q('INSERT INTO shared_world_members VALUES(?,?,1)',b.world,me.id)]);
  return reply({id:b.world});
 }
 const match=/^block\/([a-f0-9-]{36})\/([0-9a-f]{64})$/.exec(op);
 const world=match?match[1]:b.world;
 if(!uuid(world))return fail('Invalid world ID',400);
 let w=await q(read+' WHERE w.id=? ORDER BY m.can_host DESC LIMIT 1',...ids,world).first();
 if(!w||!member(w,me))return fail('World membership required',403);
 const person=w.member,owner=w.owner===person;
 if(op==='enable-address'){
  if(!owner)return fail('Only the world owner can enable Coreless',403);
  if(!w.head)return fail('Finish the first world save before enabling Coreless');
  await db.batch([q('INSERT OR IGNORE INTO coreless_worlds(world) VALUES(?)',world),q('INSERT INTO coreless_addresses(world) SELECT ? WHERE NOT EXISTS (SELECT 1 FROM coreless_addresses WHERE world=?)',world,world)]);
  w.number=(await q('SELECT number FROM coreless_addresses WHERE world=?',world).first()).number;
  return reply({world,address:address({...w,enabled:world})});
 }
 const device=match?request.headers.get('X-Unbox-Device'):b.device;
 const epoch=match?Number(request.headers.get('X-Unbox-Epoch')):b.epoch;
 const writer=w.host===person&&w.device===device&&w.epoch===epoch;
 if(match){
  const h=match[2],k=key(world,h);
  if(request.method==='GET'){
   if(!w.can_host)return fail('Hosting permission required for world files',403);
   const obj=await store.get(k);return obj?new Response(obj.body,{headers:{'Content-Type':'application/octet-stream','Cache-Control':'no-store'}}):fail('World block is unavailable',404);
  }
  if(request.method!=='PUT'||!writer||!['draft','open','recovery'].includes(w.phase))return fail('World writer changed',403);
  const length=Number(request.headers.get('Content-Length'));
  if(!Number.isSafeInteger(length)||length<1||length>blockSize*4)return fail('Invalid world block length',413);
  const bytes=await request.arrayBuffer();if(bytes.byteLength!==length||hex(await crypto.subtle.digest('SHA-256',bytes))!==h)return fail('World block checksum failed',400);
  // Re-sending identical bytes after a lost acknowledgement is safe.
  await store.put(k,bytes,{sha256:h});
  await q('INSERT OR IGNORE INTO shared_world_blocks VALUES(?,?,?)',world,h,length).run();return reply({ok:true});
 }
 if(request.method!=='POST')return fail('Method not allowed',405);
 if(op==='members'){
  const rows=await q('SELECT m.person,p.name,p.uuid,m.can_host FROM shared_world_members m JOIN people p ON p.id=m.person WHERE m.world=?',world).all();
  return reply({members:rows.results});
 }
 if(op==='removeMember'){
  if(!owner||!uuid(b.person)||b.person===person)return fail('Only the owner may remove another member',403);
  const removed=await q("DELETE FROM shared_world_members WHERE world=? AND person=? AND NOT EXISTS(SELECT 1 FROM shared_worlds WHERE id=? AND host=? AND phase IN ('open','recovery'))",world,b.person,world,b.person).run();
  if(!changed(removed))return fail('Wait for this host to finish saving');
  await q('DELETE FROM shared_world_presence WHERE world=? AND person=?',world,b.person).run();
  return reply({ok:true});
 }
 if(op==='invite'){
  if(!owner||!uuid(b.person)||typeof b.canHost!=='boolean')return fail('Only the owner can invite hosts',403);
  const friend=await q("SELECT p.id FROM people p JOIN friendships f ON (f.sender=p.id AND f.receiver=?) OR (f.receiver=p.id AND f.sender=?) WHERE p.id=? AND p.kind!='local' AND f.accepted=1",person,person,b.person).first();
  if(!friend)return fail('Choose a registered friend',403);
  const updated=await q('INSERT INTO shared_world_members VALUES(?,?,?) ON CONFLICT(world,person) DO UPDATE SET can_host=excluded.can_host WHERE shared_world_members.person<>(SELECT host FROM shared_worlds WHERE id=? AND host IS NOT NULL) OR (SELECT host FROM shared_worlds WHERE id=?) IS NULL',world,b.person,+b.canHost,world,world).run();return changed(updated)?reply({ok:true}):fail('Wait until this device finishes hosting');
 }
 if(!uuid(device))return fail('Invalid device',400);
 if(op==='presence'){
  if(b.environment!==w.environment)return fail('Use a profile with the same version, loader and mods');
  await q('INSERT INTO shared_world_presence VALUES(?,?,?,?,?,?) ON CONFLICT(world,person,device) DO UPDATE SET willing=excluded.willing,cached=excluded.cached,seen=excluded.seen',world,person,device,+(b.willing===true&&!!w.can_host),uuid(b.cached)?b.cached:null,now).run();
  if(b.joined?.world===world && b.joined.epoch===w.epoch && w.phase==='open' && w.route && JSON.parse(w.route).room===b.joined.room){
   await q('INSERT INTO shared_world_links VALUES(?,?,?) ON CONFLICT(world,device) DO UPDATE SET epoch=excluded.epoch WHERE epoch<>excluded.epoch',world,device,w.epoch).run();
  }
  if(w.phase==='open'&&w.until_ms<=now){
   await q("UPDATE shared_worlds SET phase=CASE WHEN opened IS NULL THEN 'sleep' ELSE 'recovery' END,route=NULL,host=CASE WHEN opened IS NULL THEN NULL ELSE host END,device=CASE WHEN opened IS NULL THEN NULL ELSE device END WHERE id=? AND epoch=? AND phase='open' AND until_ms<=?",world,w.epoch,now).run();
  }else if(w.phase==='sleep'&&b.willing===true&&w.can_host){
   await q("UPDATE shared_worlds SET epoch=epoch+1,phase='open',host=?,device=?,opened=NULL,until_ms=?,route=NULL WHERE id=? AND epoch=? AND phase='sleep'",person,device,now+lease,world,w.epoch).run();
  }else if(writer&&w.phase==='open'&&w.until_ms>now){
   await q("UPDATE shared_worlds SET until_ms=? WHERE id=? AND epoch=? AND phase='open' AND device=? AND until_ms>?",now+lease,world,epoch,device,now).run();
  }
  w=await q(read+' WHERE w.id=? LIMIT 1',...ids,world).first();
  const candidate=await q("SELECT p.person,p.device FROM shared_world_presence p JOIN shared_world_members m ON m.world=p.world AND m.person=p.person WHERE p.world=? AND p.willing=1 AND m.can_host=1 AND p.seen>? AND p.device<>coalesce(?, '') ORDER BY (p.cached=?) DESC,EXISTS(SELECT 1 FROM shared_world_links l WHERE l.world=p.world AND l.device=p.device AND l.epoch=?) DESC,p.seen DESC,p.device LIMIT 1",world,now-20000,w.device,w.head,w.epoch).first();
  const members=await q(`SELECT p.id,COALESCE(ms.name,p.name) name,COALESCE(ms.uuid,p.uuid) uuid,COALESCE(ms.kind,p.kind) kind,
   EXISTS(SELECT 1 FROM shared_world_presence a WHERE a.world=m.world AND a.person=m.person AND a.seen>?) online
   FROM shared_world_members m JOIN people p ON p.id=m.person LEFT JOIN unbox_microsoft_links link ON link.person_id=p.id AND link.active_microsoft=1 LEFT JOIN people ms ON ms.id=link.microsoft_person_id WHERE m.world=?`,now-20000,world).all();
  return reply({...status(w),address:address(w),self:person,candidate,members:members.results});
 }
 if(op==='begin'){
  if(!writer||w.phase!=='open'||w.until_ms<=now)return fail('Hosting lease expired');
  const started=await q("UPDATE shared_worlds SET opened=coalesce(opened,?) WHERE id=? AND epoch=? AND device=? AND phase='open' AND until_ms>?",now,world,epoch,device,now).run();
  return changed(started)?reply({ok:true}):fail('Hosting lease expired');
 }
 if(op==='abort'){
  if(!writer||w.phase!=='open')return fail('World writer changed');
  await q("UPDATE shared_worlds SET phase=CASE WHEN opened IS NULL THEN 'sleep' ELSE 'recovery' END,route=NULL,until_ms=0 WHERE id=? AND host=? AND device=? AND epoch=? AND phase='open'",world,person,device,epoch).run();return reply({ok:true});
 }
 if(op==='leave'){
  await q('DELETE FROM shared_world_presence WHERE world=? AND person=? AND device=?',world,person,device).run();return reply({ok:true});
 }
 if(op==='route'){
  if(b.relay && (typeof b.relay!=='string'||b.relay.length>250||!/^([a-z0-9-]+\.)+e4mc\.link$/.test(b.relay)))return fail('Invalid host relay',400);
  if(!writer||w.phase!=='open'||w.until_ms<=now||!uuid(b.room))return fail('Hosting lease expired');
  await q("UPDATE shared_worlds SET route=? WHERE id=? AND epoch=? AND device=? AND phase='open' AND until_ms>?",JSON.stringify({room:b.room,...(b.relay?{relay:b.relay}:{})}),world,epoch,device,now).run();return reply({ok:true});
 }
 if(op==='missing'){
  if(!writer||!Array.isArray(b.hashes)||b.hashes.length>80||!b.hashes.every(hash))return fail('Invalid block query',400);
  if(!b.hashes.length)return reply({missing:[]});
  const rows=await q('SELECT hash FROM shared_world_blocks WHERE world=? AND hash IN ('+b.hashes.map(()=>'?').join(',')+')',world,...b.hashes).all();
  const found=new Set(rows.results.map(r=>r.hash));return reply({missing:b.hashes.filter(h=>!found.has(h))});
 }
 if(op==='recover'){
  if(owner && w.phase==='open' && w.opened!=null && w.until_ms<=now){
   await q("UPDATE shared_worlds SET phase='recovery',route=NULL WHERE id=? AND epoch=? AND head IS ? AND until_ms<=? AND phase='open'",world,w.epoch,w.head,now).run();
   w=await q(read+' WHERE w.id=? LIMIT 1',...ids,world).first();
  }
  if(!owner||w.phase!=='recovery'||!uuid(b.revision)||!w.head||w.head!==b.parent)return fail('Owner confirmation for this recovery point is required',403);
  const prev=await q('SELECT manifest FROM shared_world_revisions WHERE world=? AND id=?',world,w.head).first();
  const out=await db.batch([q("UPDATE shared_worlds SET head=?,saved=?,epoch=epoch+1,host=NULL,device=NULL,until_ms=0,phase='sleep',route=NULL WHERE id=? AND phase='recovery' AND head=? AND epoch=?",b.revision,now,world,w.head,w.epoch),q('INSERT INTO shared_world_revisions SELECT ?,?,?,?,?,?,?,? WHERE changes()=1',world,b.revision,prev.manifest,w.head,w.epoch,device,1,now)]);
  return changed(out[0])?reply({head:b.revision,saved:now}):fail('World changed during recovery');
 }
 if(op==='revision'){
  if(!w.can_host)return fail('Hosting permission required',403);
  const rev=await q('SELECT id,manifest,parent,saved,final FROM shared_world_revisions WHERE world=? AND id=?',world,b.revision).first();return rev?reply(rev):fail('Unknown world version',404);
 }
 if(op!=='commit'||!uuid(b.revision)||!hash(b.manifest)||typeof b.final!=='boolean')return fail('Invalid world operation',400);
 const prior=await q('SELECT * FROM shared_world_revisions WHERE world=? AND id=?',world,b.revision).first();
 if(prior)return prior.device===device&&prior.epoch===epoch&&prior.manifest===b.manifest&&prior.parent===b.parent&&!!prior.final===b.final?reply({head:prior.id,saved:prior.saved}):fail('Conflicting world revision');
 if(!writer||b.parent!==w.head||!['draft','open','recovery'].includes(w.phase)||((w.phase==='recovery'||(w.phase==='open'&&w.until_ms<=now))&&!b.final))return fail('World changed; local progress retained');
 if(w.phase==='draft'&&!b.final)return fail('First snapshot must be complete');
 const manifest=await store.get(key(world,b.manifest));if(!manifest){await q('DELETE FROM shared_world_blocks WHERE world=? AND hash=?',world,b.manifest).run();return fail('World manifest missing')}
 const bytes=await manifest.arrayBuffer();
 if(hex(await crypto.subtle.digest('SHA-256',bytes))!==b.manifest){await q('DELETE FROM shared_world_blocks WHERE world=? AND hash=?',world,b.manifest).run();return fail('World manifest checksum failed')}
 let blocks;try{blocks=manifestBlocks(JSON.parse(new TextDecoder().decode(bytes)),w.environment,w.head)}catch(e){return fail(e.message,400)}
 const all=[...blocks.keys()];
 // Bounded reads per request allow the same commit to resume on Workers Free.
 const check=await q('SELECT manifest,pos FROM shared_world_checks WHERE world=? AND revision=?',world,b.revision).first();
 if(check&&check.manifest!==b.manifest)return fail('Conflicting verification request');
 const pos=check?.pos??0, batch=all.slice(pos,pos+12);
 for(const h of batch){
  const obj=await store.get(key(world,h));const bytes=obj&&await obj.arrayBuffer();
  if(!bytes||bytes.byteLength!==blocks.get(h)||hex(await crypto.subtle.digest('SHA-256',bytes))!==h){
   await q('DELETE FROM shared_world_blocks WHERE world=? AND hash=?',world,h).run();
   return fail('World block missing or corrupt; retry upload. Previous version retained');
  }
 }
 if(pos+batch.length<all.length){
  await q('INSERT INTO shared_world_checks VALUES(?,?,?,?) ON CONFLICT(world,revision) DO UPDATE SET pos=max(pos,excluded.pos) WHERE manifest=excluded.manifest',world,b.revision,b.manifest,pos+batch.length).run();
  return reply({verifying:true,verified:pos+batch.length,total:all.length});
 }
 const next=b.final?await q("SELECT p.person,p.device FROM shared_world_presence p JOIN shared_world_members m ON m.world=p.world AND m.person=p.person WHERE p.world=? AND p.willing=1 AND m.can_host=1 AND p.seen>? AND p.device<>? ORDER BY (p.cached=?) DESC,EXISTS(SELECT 1 FROM shared_world_links l WHERE l.world=p.world AND l.device=p.device AND l.epoch=?) DESC,p.seen DESC,p.device LIMIT 1",world,now-20000,device,w.head,w.epoch).first():null;
 const out=await db.batch([q('UPDATE shared_worlds SET head=?,saved=?,phase=?,host=?,device=?,epoch=?,until_ms=?,opened=?,route=? WHERE id=? AND epoch=? AND host=? AND device=? AND head IS ? AND phase=?',b.revision,now,b.final&&!next?'sleep':'open',b.final?next?.person??null:person,b.final?next?.device??null:device,epoch+(b.final?1:0),now+lease,b.final?null:w.opened,b.final?null:w.route,world,epoch,person,device,b.parent,w.phase),q('INSERT INTO shared_world_revisions SELECT ?,?,?,?,?,?,?,? WHERE changes()=1',world,b.revision,b.manifest,b.parent,epoch,device,+b.final,now)]);
 return changed(out[0])?reply({head:b.revision,saved:now}):fail('World changed; local progress retained');
}
