import {test} from 'node:test';
import assert from 'node:assert/strict';
import {database} from './social-database.mjs';
import worker,{room} from '../cloudflare/social.mjs';

const player=(name,kind='local')=>({id:crypto.randomUUID(),token:(crypto.randomUUID()+crypto.randomUUID()).replaceAll('-',''),name,uuid:crypto.randomUUID().replaceAll('-',''),kind});
const sampleRoom=()=>({id:crypto.randomUUID(),name:'Friends world',port:25565,probePort:25566,probeToken:'a'.repeat(64),lan:['192.168.1.5'],relay:null,protocol:2});
async function send(db,p,path,b={}){const r=await worker.fetch(new Request('https://friends.test/v1/'+path,{method:'POST',headers:{Authorization:'Bearer '+p.token},body:JSON.stringify(b)}),{DB:db});return {status:r.status,...await r.json()}}
async function register(db,p){assert.equal((await send(db,p,'register',p)).status,201)}
async function befriend(db,a,b){assert.equal((await send(db,a,'friends/request',{code:b.id.replaceAll('-','').slice(0,12).toUpperCase()})).status,200);assert.equal((await send(db,b,'friends/accept',{id:a.id})).status,200)}
test('friends require receiver acceptance, expose only own graph, and removal is bilateral',async()=>{const db=database(),a=player('Alice'),b=player('Bob'),c=player('Carol');try{for(const p of[a,b,c])await register(db,p);await send(db,a,'friends/request',{code:b.id.replaceAll('-','').slice(0,12).toUpperCase()});await send(db,a,'friends/accept',{id:b.id});assert.equal((await send(db,a,'sync',a)).friends[0].accepted,0);assert.equal((await send(db,b,'sync',b)).friends[0].direction,'incoming');assert.equal((await send(db,c,'sync',c)).friends.length,0);await send(db,b,'friends/accept',{id:a.id});assert.equal((await send(db,a,'sync',a)).friends[0].accepted,1);await send(db,b,'friends/remove',{id:a.id});assert.equal((await send(db,a,'sync',a)).friends.length,0)}finally{db.sql.close()}});
test('invites gate authenticated friendship, relay requests, expiry and sender room updates',async()=>{const db=database(),a=player('Alice'),b=player('Bob'),c=player('Carol');try{for(const p of[a,b,c])await register(db,p);await befriend(db,a,b);assert.equal((await send(db,a,'invites/send',{id:b.id,room:sampleRoom()})).status,400);for(const p of[a,b,c]){p.kind='microsoft';db.sql.prepare('UPDATE people SET kind=? WHERE id=?').run(p.kind,p.id)}const r=sampleRoom();assert.equal((await send(db,a,'invites/send',{id:c.id,room:r,joinSecret:'b'.repeat(64)})).status,403);assert.equal((await send(db,a,'invites/send',{id:b.id,room:r,joinSecret:'b'.repeat(64)})).status,200);let invite=(await send(db,b,'sync',b)).invites[0];assert.equal((await send(db,c,'invites/relay',{id:invite.id})).status,404);assert.equal((await send(db,b,'invites/relay',{id:invite.id})).status,200);assert.equal((await send(db,a,'sync',a)).invites[0].relay_requested,1);await send(db,c,'room',{room:{...r,relay:'evil.e4mc.link'}});assert.equal((await send(db,b,'sync',b)).invites[0].room.relay,null);await send(db,a,'room',{room:{...r,relay:'host.e4mc.link'}});assert.equal((await send(db,b,'sync',b)).invites[0].room.relay,'host.e4mc.link');db.sql.prepare('UPDATE invites SET expires=0').run();assert.equal((await send(db,b,'invites/relay',{id:invite.id})).status,404);assert.equal((await send(db,b,'sync',b)).invites.length,0);await worker.scheduled({}, {DB:db});assert.equal(db.sql.prepare('SELECT COUNT(*) AS n FROM invites').get().n,0)}finally{db.sql.close()}});
test('Mojang verification is required, cannot replace another social identity or change UUID',async()=>{const db=database(),p=player('Alice','microsoft'),original=globalThis.fetch;try{assert.equal((await send(db,p,'register',p)).status,401);await send(db,p,'challenge',{id:p.id});globalThis.fetch=async()=>Response.json({id:'f'.repeat(32)});assert.equal((await send(db,p,'register',p)).status,401);globalThis.fetch=async()=>Response.json({id:p.uuid});await register(db,p);assert.equal((await send(db,{...p,token:'b'.repeat(64)},'register',p)).status,409);assert.equal((await send(db,p,'sync',{...p,uuid:'a'.repeat(32)})).status,403)}finally{globalThis.fetch=original;db.sql.close()}});
test('invalid addresses and missing service fail closed',async()=>{assert.throws(()=>room({...sampleRoom(),lan:['8.8.8.8']}));assert.throws(()=>room({...sampleRoom(),relay:'evil.example.com'}));assert.throws(()=>room({...sampleRoom(),port:70000}));assert.equal((await worker.fetch(new Request('https://friends.test/v1/sync',{method:'POST'}),{})).status,503)});
test('Microsoft and local accounts can add each other and exchange private-world invitations',async()=>{
 const db=database(),original=globalThis.fetch;
 try{
  const microsoft=player('MicrosoftPlayer','microsoft');
  await send(db,microsoft,'challenge',{id:microsoft.id});globalThis.fetch=async()=>Response.json({id:microsoft.uuid});await register(db,microsoft);globalThis.fetch=original;
  const unbox=player('OfflineFriend','local');await register(db,unbox);
  for(const [from,to] of [[microsoft,unbox],[unbox,microsoft]]){
   const fromView=await send(db,from,'sync',from),toView=await send(db,to,'sync',to);assert.match(fromView.self.code,/^[A-F0-9]{12}$/);assert.match(toView.self.code,/^[A-F0-9]{12}$/);
   assert.equal((await send(db,from,'friends/request',{code:toView.self.code})).status,200);
   const pending=await send(db,to,'sync',to);assert.equal(pending.friends[0].direction,'incoming');assert.equal(pending.friends[0].kind,from.kind);
   assert.equal((await send(db,to,'friends/accept',{id:from.id})).status,200);
   assert.equal((await send(db,from,'sync',from)).friends[0].accepted,1);
   assert.equal((await send(db,from,'invites/send',{id:to.id,room:sampleRoom(),joinSecret:'b'.repeat(64)})).status,200);
   assert.equal((await send(db,to,'sync',to)).invites[0].sender,from.id);
   assert.equal((await send(db,from,'friends/remove',{id:to.id})).status,200);
  }
 }finally{globalThis.fetch=original;db.sql.close()}
});
test('Minecraft verification uses Workers-compatible manual redirects and rejects redirected responses',async()=>{
 const db=database(),p=player('RedirectTest','microsoft'),original=globalThis.fetch;
 try{
  await send(db,p,'challenge',{id:p.id});
  let calls=0;globalThis.fetch=async(url,options)=>{calls++;assert.equal(options.redirect,'manual');assert.equal(new URL(url).hostname,'sessionserver.mojang.com');return new Response(null,{status:302,headers:{Location:'https://untrusted.example'}})};
  assert.equal((await send(db,p,'register',p)).status,503);assert.equal(calls,1);assert.equal(db.sql.prepare('SELECT COUNT(*) n FROM people').get().n,0);
  globalThis.fetch=async(_url,options)=>{assert.equal(options.redirect,'manual');return Response.json({id:p.uuid})};
  await register(db,p);assert.equal((await send(db,p,'sync',p)).self.kind,'microsoft');
 }finally{globalThis.fetch=original;db.sql.close()}
});

test('invalid player proof never falls back to session checks or creates an identity',async()=>{
 const db=database(),p=player('ProofTest','microsoft'),original=globalThis.fetch;
 try{const c=await send(db,p,'challenge',{id:p.id});assert.equal(c.verification,'player-certificate-v2');globalThis.fetch=async()=>{throw Error('Unexpected cloud authentication request')};assert.equal((await send(db,p,'register',{...p,proof:{version:1}})).status,401);assert.equal(db.sql.prepare('SELECT COUNT(*) n FROM people').get().n,0);}finally{globalThis.fetch=original;db.sql.close()}
});

test('world invitations preserve the native loader and reject unknown versions',()=>{
 for(const loader of ['fabric','neoforge'])for(const minecraft of ['26.1','26.1.2','26.3']){const result=room({...sampleRoom(),loader,minecraft});assert.equal(result.loader,loader);assert.equal(result.minecraft,minecraft);}
 assert.throws(()=>room({...sampleRoom(),loader:'converted-fabric',minecraft:'26.1'}));
 assert.throws(()=>room({...sampleRoom(),loader:'fabric',minecraft:'1.21'}));
 assert.equal(room(sampleRoom()).loader,undefined); // Legacy invitations still work with a running game.
});

test('backport invitations preserve exact native pairs without cross-loader substitution',()=>{
 for(const [minecraft,loaders] of [['1.21.11',['fabric','neoforge']],['1.20.1',['fabric','forge','neoforge']]]){
  for(const loader of loaders){const result=room({...sampleRoom(),loader,minecraft});assert.equal(result.loader,loader);assert.equal(result.minecraft,minecraft);}
 }
 for(const [minecraft,loader] of [['1.16.5','neoforge'],['1.21.11','forge'],['26.3','forge'],['1.20.2','fabric'],['1.21.10','neoforge']]){
  assert.throws(()=>room({...sampleRoom(),loader,minecraft}),/Unsupported world environment/);
 }
});

test('badge lookup returns only requested, active, verified player UUIDs',async()=>{
 const db=database(),original=globalThis.fetch;
 try{
  const viewer=player('Viewer','microsoft'),active=player('Active','microsoft'),unrequested=player('Hidden','microsoft'),local=player('Local','local'),stale=player('Stale','microsoft');
  for(const p of [viewer,active,unrequested,stale]){await send(db,p,'challenge',{id:p.id});globalThis.fetch=async()=>Response.json({id:p.uuid});await register(db,p)}
  await register(db,local);globalThis.fetch=original;
  for(const p of [active,unrequested,local,stale])await send(db,p,'sync',{...p,state:'Playing'});
  db.sql.prepare('UPDATE people SET seen=? WHERE id=?').run(Date.now()-100000,stale.id);
  const result=await send(db,viewer,'sync',{...viewer,state:'Playing',players:[active.uuid,local.uuid,stale.uuid,crypto.randomUUID().replaceAll('-','')]});
  assert.deepEqual(result.badges,[active.uuid]);
  assert.equal(result.badges.includes(unrequested.uuid),false);
  assert.equal((await send(db,viewer,'sync',{...viewer,state:'Playing'})).badges.length,0);
  assert.equal((await send(db,viewer,'sync',{...viewer,state:'Playing',players:null})).badges.length,0);
  assert.equal((await send(db,viewer,'sync',{...viewer,state:'Playing',players:Array(2049).fill(active.uuid)})).status,400);
 }finally{globalThis.fetch=original;db.sql.close()}
});

test('retired email UUID can migrate to local play without inheriting cloud identity or assets',async()=>{
 const db=database(),old=player('OldEmail'),local={...player('RenamedLocal'),uuid:old.uuid};
 try{
  await register(db,old);db.sql.prepare("UPDATE people SET kind='unbox' WHERE id=?").run(old.id);
  await register(db,local);
  const view=await send(db,local,'sync',local);assert.equal(view.self.uuid,old.uuid);assert.equal(view.self.id,local.id);assert.equal(view.self.name,'OfflinePlayer');assert.deepEqual(view.assets.items,[]);assert.deepEqual(view.friends,[]);
  assert.equal((await send(db,old,'sync',{...old,kind:'unbox'})).status,401);
  assert.equal((await send(db,{...player('Duplicate'),uuid:old.uuid},'register',{...player('Duplicate'),uuid:old.uuid})).status,409);
 }finally{db.sql.close()}
});
test('local bearer credentials cannot redeem even when the body claims a verified Microsoft UUID',async()=>{const db=database(),p=player('Local');try{await register(db,p);const r=await send(db,p,'assets/redeem',{code:'A'.repeat(40),kind:'microsoft',uuid:'1'.repeat(32)});assert.equal(r.status,403);assert.equal(db.sql.prepare('SELECT COUNT(*) n FROM asset_grants').get().n,0)}finally{db.sql.close()}});
test('equipped logos reach another account through friends and in-world UUID lookup; expired and revoked assets disappear',async()=>{
 const db=database(),original=globalThis.fetch,a=player('SameName','microsoft'),b=player('SameName','microsoft'),local=player('Local');
 try{
  for(const p of [a,b]){await send(db,p,'challenge',{id:p.id});globalThis.fetch=async()=>Response.json({id:p.uuid});await register(db,p)}globalThis.fetch=original;await register(db,local);await befriend(db,a,b);await befriend(db,local,a);
  for(const id of ['unbox-creator-crown','unbox-fluttering-cash']){db.sql.prepare('INSERT INTO asset_catalog VALUES(?,?,?,?,?,?,?)').run(id,'logo',id,null,1,'[]',Date.now());db.sql.prepare('INSERT INTO asset_grants VALUES(?,?,?,?,?,?,?)').run(id,a.uuid,id,'fixture',Date.now(),null,null)}
  await send(db,a,'sync',{...a,state:'Playing'});assert.equal((await send(db,a,'assets/equip',{slot:'logo',item:'unbox-creator-crown'})).status,200);
  const view=()=>send(db,b,'sync',{...b,state:'Playing',players:[a.uuid]});let v=await view();assert.equal(v.friends[0].logo.id,'unbox-creator-crown');assert.equal(v.playerLogos[a.uuid].id,'unbox-creator-crown');assert.equal(v.playerLogos[b.uuid],undefined);assert.deepEqual(Object.keys(v.friends[0].logo).sort(),['id','name','resource']);assert.equal(v.friends[0].assets,undefined);
  assert.equal((await send(db,local,'sync',local)).friends[0].logo.id,'unbox-creator-crown');
  await send(db,a,'assets/equip',{slot:'logo',item:'unbox-fluttering-cash'});v=await view();assert.equal(v.friends[0].logo.id,'unbox-fluttering-cash');assert.equal(v.playerLogos[a.uuid].id,'unbox-fluttering-cash');
  await send(db,a,'assets/equip',{slot:'logo',item:null});v=await view();assert.equal(v.friends[0].logo,null);assert.deepEqual(v.playerLogos,{});
  await send(db,a,'assets/equip',{slot:'logo',item:'unbox-creator-crown'});db.sql.prepare('UPDATE asset_grants SET expires=1 WHERE item=?').run('unbox-creator-crown');v=await view();assert.equal(v.friends[0].logo,null);assert.deepEqual(v.playerLogos,{});
  db.sql.prepare('UPDATE asset_grants SET expires=NULL,revoked=1').run();v=await view();assert.equal(v.friends[0].logo,null);
  db.sql.prepare('UPDATE asset_grants SET revoked=NULL').run();db.sql.prepare("UPDATE player_accounts SET status='suspended' WHERE uuid=?").run(a.uuid);v=await view();assert.equal(v.friends[0].logo,null);
 }finally{globalThis.fetch=original;db.sql.close()}
});

test('lightweight invitation mailbox is scoped, keeps grants on reads, and follows relay and revocation',async()=>{
 const db=database(),a=player('Host'),b=player('Guest'),c=player('Unrelated');try{
  for(const p of [a,b,c])await register(db,p);await befriend(db,a,b);const world=sampleRoom();
  await send(db,a,'invites/send',{id:b.id,room:world,joinSecret:'c'.repeat(64)});
  const mailbox=await send(db,b,'invites');assert.equal(mailbox.invites.length,1);assert.equal(mailbox.invites[0].join_secret,'c'.repeat(64));assert.equal(mailbox.assets,undefined);assert.equal(mailbox.friends,undefined);
  assert.equal((await send(db,c,'invites')).invites.length,0);
  assert.equal((await send(db,b,'invites')).invites[0].id,mailbox.invites[0].id);
  await send(db,b,'invites/relay',{id:mailbox.invites[0].id});assert.equal((await send(db,a,'invites')).invites[0].relay_requested,1);
  await send(db,a,'room',{room:{...world,relay:'host.e4mc.link'}});assert.equal((await send(db,b,'invites')).invites[0].room.relay,'host.e4mc.link');
  assert.equal((await send(db,b,'sync',b)).invitePolling,true);
  await send(db,a,'room',{room:null});assert.equal((await send(db,b,'invites')).invites.length,0);
 }finally{db.sql.close()}
});

test('VoxLink candidates are invitation-scoped, role-bound, idempotent, and preserved on room updates',async()=>{
 const db=database(),host=player('Host'),guest=player('Guest'),stranger=player('Other');
 try{
  for(const p of[host,guest,stranger])await register(db,p);await befriend(db,host,guest);
  const world={...sampleRoom(),network:'voxlink-v1'};
  assert.equal((await send(db,host,'invites/send',{id:guest.id,room:world,joinSecret:'a'.repeat(64)})).status,200);
  const id=(await send(db,guest,'invites')).invites[0].id,attempt=crypto.randomUUID();
  const offer={candidates:[{kind:'udp',host:'1.1.1.1',port:34567,slot:0,range:16}]};
  const request={id,attempt,side:'guest',offer};
  assert.equal((await send(db,stranger,'invites/transport',request)).status,404);
  assert.equal((await send(db,host,'invites/transport',request)).status,404);
  assert.equal((await send(db,guest,'invites/transport',request)).status,200);
  assert.equal((await send(db,host,'invites/transport',{...request,side:'host'})).status,200);
  assert.equal((await send(db,guest,'invites/transport',request)).status,200);
  assert.deepEqual((await send(db,guest,'invites')).invites[0].room.transport.host,offer);
  await send(db,host,'room',{room:{...world,relay:'host.e4mc.link'}});
  assert.deepEqual((await send(db,guest,'invites')).invites[0].room.transport.guest,offer);
  const next={...request,attempt:crypto.randomUUID()};await send(db,guest,'invites/transport',next);
  assert.equal((await send(db,host,'invites/transport',{...request,side:'host'})).status,409);
  assert.equal((await send(db,guest,'invites')).invites[0].room.transport.host,undefined);
  for(const ip of['127.0.0.1','::ffff:127.0.0.1','::ffff:7f00:1','192.168.1.1','169.254.169.254','::1','fc00::1','example.com','999.1.1.1'])assert.equal((await send(db,guest,'invites/transport',{...next,offer:{candidates:[{...offer.candidates[0],host:ip}]}})).status,400,ip);
  await send(db,guest,'friends/remove',{id:host.id});assert.equal((await send(db,guest,'invites/transport',next)).status,404);
 }finally{db.sql.close()}
});

test('VoxLink old-client capability and expired attempts fail closed without removing relay support',async()=>{
 const db=database(),host=player('Host'),guest=player('Guest');try{
  for(const p of[host,guest])await register(db,p);await befriend(db,host,guest);
  let world=sampleRoom();await send(db,host,'invites/send',{id:guest.id,room:world,joinSecret:'a'.repeat(64)});
  let id=(await send(db,guest,'invites')).invites[0].id;let req={id,attempt:crypto.randomUUID(),side:'guest',offer:{candidates:[]}};
  assert.equal((await send(db,guest,'invites/transport',req)).status,409);assert.equal((await send(db,guest,'invites/relay',{id})).status,200);
  world.network='voxlink-v1';await send(db,host,'invites/send',{id:guest.id,room:world,joinSecret:'a'.repeat(64)});id=(await send(db,guest,'invites')).invites[0].id;req.id=id;await send(db,guest,'invites/transport',req);
  db.sql.prepare("UPDATE invites SET room=json_set(room,'$.transport.created',?) WHERE id=?").run(Date.now()-46000,id);
  assert.equal((await send(db,host,'invites/transport',{...req,side:'host'})).status,409);
  db.sql.prepare('UPDATE invites SET expires=? WHERE id=?').run(Date.now()-1,id);assert.equal((await send(db,guest,'invites/transport',req)).status,404);
 }finally{db.sql.close()}
});

test('resending a live grant preserves both offers, invitation identity, expiry and pending relay',async()=>{
 const db=database(),host=player('Host'),guest=player('Guest');
 try{
  await register(db,host);await register(db,guest);await befriend(db,host,guest);
  const room={...sampleRoom(),network:'voxlink-v1'},joinSecret='c'.repeat(64),body={id:guest.id,room,joinSecret};
  assert.equal((await send(db,host,'invites/send',body)).status,200);
  const first=(await send(db,guest,'invites')).invites[0],attempt=crypto.randomUUID();
  const offer={candidates:[{kind:'udp',host:'8.8.8.8',port:45000,slot:0,range:0}]};
  for(const [who,side] of [[guest,'guest'],[host,'host']])assert.equal((await send(db,who,'invites/transport',{id:first.id,attempt,side,offer})).status,200);
  assert.equal((await send(db,guest,'invites/relay',{id:first.id})).status,200);
  const before=(await send(db,guest,'invites')).invites[0];
  for(let n=0;n<3;n++)assert.equal((await send(db,host,'invites/send',{...body,room:{...room,name:'Renamed world'}})).status,200);
  const after=(await send(db,guest,'invites')).invites[0];
  assert.equal(after.id,first.id);assert.equal(after.expires,first.expires);assert.equal(after.join_secret,joinSecret);
  assert.deepEqual(after.room.transport,before.room.transport);assert.equal(after.relay_requested,1);assert.equal(after.room.name,'Renamed world');
  assert.equal((await send(db,guest,'invites/relay',{id:first.id})).status,200);
  assert.equal((await send(db,host,'invites/transport',{id:first.id,attempt,side:'host',offer})).status,200);
  assert.equal(db.sql.prepare('SELECT count(*) n FROM invites').get().n,1);
 }finally{db.sql.close()}
});
test('changed room, changed grant, expiry, dismissal and host exit still invalidate invitations',async()=>{
 const db=database(),host=player('Host'),guest=player('Guest');
 try{
  await register(db,host);await register(db,guest);await befriend(db,host,guest);
  let body={id:guest.id,room:{...sampleRoom(),network:'voxlink-v1'},joinSecret:'c'.repeat(64)};
  const invite=async()=>{assert.equal((await send(db,host,'invites/send',body)).status,200);return (await send(db,guest,'invites')).invites[0]};
  let old=await invite();
  for(const reason of ['room','secret','expired','dismiss','exit']){
   if(reason==='room')body={...body,room:{...body.room,id:crypto.randomUUID()}};
   if(reason==='secret')body={...body,joinSecret:'d'.repeat(64)};
   if(reason==='expired')db.sql.prepare('UPDATE invites SET expires=0').run();
   if(reason==='dismiss')await send(db,guest,'invites/dismiss',{id:old.id});
   if(reason==='exit')await send(db,host,'room',{room:null});
   const next=await invite();assert.notEqual(next.id,old.id,reason);
   assert.equal((await send(db,guest,'invites/relay',{id:old.id})).status,404,reason);old=next;
  }
 }finally{db.sql.close()}
});
test('recreated invitations cannot outlive the host grant; legacy senders retain the bounded TTL',async()=>{
 const db=database(),host=player('Host'),guest=player('Guest');
 try{
  await register(db,host);await register(db,guest);await befriend(db,host,guest);
  const grantExpires=Date.now()+60000,body={id:guest.id,room:sampleRoom(),joinSecret:'b'.repeat(64),grantExpires};
  for(let n=0;n<2;n++){
   assert.equal((await send(db,host,'invites/send',body)).status,200);
   const i=(await send(db,guest,'invites')).invites[0];assert.equal(i.expires,grantExpires);
   await send(db,guest,'invites/dismiss',{id:i.id});
  }
  assert.equal((await send(db,host,'invites/send',{...body,grantExpires:0})).status,400);
  const before=Date.now();assert.equal((await send(db,host,'invites/send',{...body,grantExpires:Date.now()+3600000})).status,200);
  const i=(await send(db,guest,'invites')).invites[0];assert.ok(i.expires>=before+300000&&i.expires<=Date.now()+300000);
 }finally{db.sql.close()}
});

test('only the recipient can hold a live invite through relay setup, bounded by the host grant',async()=>{
 const db=database(),host=player('Host'),guest=player('Guest'),other=player('Other');
 try{
  for(const p of [host,guest,other])await register(db,p);
  await befriend(db,host,guest);
  const grantExpires=Date.now()+450000,r=sampleRoom();
  await send(db,host,'invites/send',{id:guest.id,room:r,joinSecret:'b'.repeat(64),grantExpires});
  const old=(await send(db,guest,'invites')).invites[0];
  assert.ok(old.expires<grantExpires);
  assert.equal((await send(db,other,'invites/claim',{id:old.id})).status,404);
  await send(db,host,'room',{room:{...r,relay:'local.e4mc.link'}});
  assert.equal((await send(db,guest,'invites/claim',{id:old.id})).expires,grantExpires);
  assert.equal((await send(db,guest,'invites/relay',{id:old.id})).status,200);
  assert.equal((await send(db,guest,'invites/claim',{id:old.id})).expires,grantExpires);
  db.sql.prepare('UPDATE invites SET expires=0 WHERE id=?').run(old.id);
  assert.equal((await send(db,guest,'invites/claim',{id:old.id})).status,404);
 }finally{db.sql.close()}
});

test('active long transfers retain the same invite across successive host grants and guest claims',async()=>{
 const db=database(),host=player('Host'),guest=player('Guest'),realNow=Date.now;
 try{
  await register(db,host);await register(db,guest);await befriend(db,host,guest);
  const start=realNow();let clock=start;Date.now=()=>clock;
  const body={id:guest.id,room:sampleRoom(),joinSecret:'f'.repeat(64)};
  let cap=start+900000;
  await send(db,host,'invites/send',{...body,grantExpires:cap});
  const invite=(await send(db,guest,'invites')).invites[0];
  for(let minutes=0;minutes<=46;minutes+=2){
   clock=start+minutes*60000;
   if(clock+600000>cap+120000){
    cap=clock+600000;
    assert.equal((await send(db,host,'invites/send',{...body,grantExpires:cap})).status,200);
   }
   assert.ok((await send(db,guest,'invites/claim',{id:invite.id})).expires>clock);
   assert.equal((await send(db,guest,'invites')).invites[0].id,invite.id);
  }
  clock+=11*60000;
  assert.equal((await send(db,guest,'invites/claim',{id:invite.id})).status,404);
 }finally{Date.now=realNow;db.sql.close();}
});

test('launcher party signals go only to the host and the intended guest and expire',async()=>{
 const db=database(),host=player('Host'),guest=player('Guest'),other=player('Other');
 try{
  for(const p of [host,guest,other])await register(db,p);
  const {code}=await send(db,host,'party/host');assert.match(code,/^[0-9A-F]{16}$/);
  assert.equal((await send(db,other,'party/poll',{code})).status,403);
  const offer='v=0\r\no=guest';await send(db,guest,'party/join',{code,offer});
  const snapshot=await send(db,host,'party/poll',{code});assert.equal(snapshot.peers[0].offer,offer);
  const answer='v=0\r\no=host';await send(db,host,'party/answer',{code,guest:guest.id,offer,answer});
  const reply=await send(db,guest,'party/poll',{code});assert.equal(reply.answer,answer);assert.deepEqual(reply.peers,[]);
  await send(db,host,'party/leave',{code});assert.equal((await send(db,guest,'party/poll',{code})).status,404);
 }finally{db.sql.close()}
});

test('shared world guests retain the invitation, direct negotiation and relay after the owner leaves',async t=>{
 const db=database();t.after(()=>db.sql.close());
 const host=player('Host'),guest=player('Guest'),owner=player('Owner');
 for(const p of [host,guest,owner])await register(db,p);
 const world=crypto.randomUUID(),room={...sampleRoom(),network:'voxlink-v1'};
 db.sql.prepare("INSERT INTO shared_worlds(id,name,owner,owner_uuid,environment,phase,host,until_ms,route) VALUES(?,'World',?,?,'pack','open',?,?,?)").run(world,owner.id,owner.uuid,host.id,Date.now()+45000,JSON.stringify({room:room.id}));
 db.sql.prepare('INSERT INTO shared_world_members VALUES(?,?,0)').run(world,guest.id);
 assert.equal((await send(db,host,'invites/send',{id:guest.id,room,joinSecret:'7'.repeat(64)})).status,200);
 const id=(await send(db,guest,'invites')).invites[0].id;
 assert.equal((await send(db,guest,'invites/claim',{id})).status,200);
 const offer={id,attempt:crypto.randomUUID(),side:'guest',offer:{candidates:[]}};
 assert.equal((await send(db,guest,'invites/transport',offer)).status,200);
 assert.equal((await send(db,host,'invites/transport',{...offer,side:'host'})).status,200);
 assert.equal((await send(db,guest,'invites/relay',{id})).status,200);
 db.sql.prepare('DELETE FROM shared_world_members WHERE person=?').run(guest.id);
 assert.equal((await send(db,guest,'invites/claim',{id})).status,404);
 assert.equal((await send(db,guest,'invites/transport',offer)).status,404);
 assert.equal((await send(db,guest,'invites/relay',{id})).status,404);
});
