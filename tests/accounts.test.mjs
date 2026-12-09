import {test} from 'node:test';
import assert from 'node:assert/strict';
import {database} from './social-database.mjs';
import {signedInPerson} from '../cloudflare/accounts.mjs';
import worker from '../cloudflare/social.mjs';
import {hash} from '../cloudflare/social.mjs';
const send=(db,path,body={},token='a'.repeat(64))=>worker.fetch(new Request('https://test/v1/'+path,{method:'POST',headers:{Authorization:'Bearer '+token},body:JSON.stringify(body)}),{DB:db});
test('all old email endpoints are retired and cannot create or authenticate an account',async()=>{const db=database();try{for(const endpoint of ['register','login','profile','code','verify']){const r=await send(db,'accounts/'+endpoint,{email:'old@example.com',password:'test-password'});assert.equal(r.status,410)}assert.equal(db.sql.prepare('SELECT COUNT(*) n FROM people').get().n,0)}finally{db.sql.close()}});
test('local signaling never stores the player name or skin and expires with its relationships',async()=>{const db=database();try{const p={id:crypto.randomUUID(),name:'PrivateName',uuid:crypto.randomUUID().replaceAll('-',''),kind:'local',face:'data:image/png;base64,AAAA'};assert.equal((await send(db,'register',p)).status,201);await send(db,'sync',p);const saved=db.sql.prepare('SELECT * FROM people').get();assert.equal(saved.name,'OfflinePlayer');assert.equal(saved.face,null);assert.equal((await send(db,'assets')).status,403);db.sql.prepare('UPDATE people SET seen=0').run();await worker.scheduled({}, {DB:db});assert.equal(db.sql.prepare('SELECT COUNT(*) n FROM people').get().n,0)}finally{db.sql.close()}});
test('a second verified device resolves to the original account after fresh ownership proof',async()=>{const db=database(),original=globalThis.fetch;try{const id=crypto.randomUUID(),uuid=crypto.randomUUID().replaceAll('-',''),token='b'.repeat(64);db.sql.prepare("INSERT INTO people(id,code,token_hash,name,uuid,kind,seen) VALUES(?,?,?,?,?,'microsoft',?)").run(id,'ABCDEF123456',await hash('a'.repeat(64)),'Owner',uuid,Date.now());const next={id:crypto.randomUUID(),name:'Owner',uuid,kind:'microsoft'};await send(db,'challenge',{id:next.id},token);globalThis.fetch=async()=>Response.json({id:uuid});assert.equal((await send(db,'register',next,token)).status,201);const response=await send(db,'sync',next,token);assert.equal(response.status,200);assert.equal((await response.json()).self.id,id);assert.equal(db.sql.prepare('SELECT COUNT(*) n FROM people').get().n,1)}finally{globalThis.fetch=original;db.sql.close()}});
test('local registration cannot reuse a verified Minecraft UUID',async()=>{const db=database();try{const uuid=crypto.randomUUID().replaceAll('-','');db.sql.prepare('INSERT INTO player_accounts(uuid,created) VALUES(?,?)').run(uuid,Date.now());const r=await send(db,'register',{id:crypto.randomUUID(),name:'FakeOwner',uuid,kind:'local'});assert.equal(r.status,409);assert.equal(db.sql.prepare('SELECT COUNT(*) n FROM people').get().n,0)}finally{db.sql.close()}});

const accountAction=(db,action,body={},token)=>worker.fetch(new Request('https://test/v1/accounts/v2/'+action,{method:'POST',headers:token?{Authorization:'Bearer '+token}:{},body:JSON.stringify(body)}),{DB:db});
const offline=()=>({id:crypto.randomUUID(),name:'ExistingPlayer',uuid:crypto.randomUUID().replaceAll('-',''),kind:'local'});
const password='correct horse battery 24';
const asUnbox=cloud=>({name:cloud.account.name,uuid:cloud.account.uuid,kind:'unbox',accountProtocol:2});

test('opting in retains the local player UUID, friend code and friendships on another device',async()=>{
 const db=database(),p=offline(),friend=offline(),old='1'.repeat(64),other='2'.repeat(64),email='Original@Example.org';
 try{
  assert.equal((await send(db,'register',p,old)).status,201);
  assert.equal((await send(db,'register',friend,other)).status,201);
  const code=p.id.replaceAll('-','').slice(0,12).toUpperCase();
  await send(db,'friends/request',{code},other);await send(db,'friends/accept',{id:friend.id},old);
  const register=await accountAction(db,'register',{email,password,name:p.name},old);
  assert.equal(register.status,201);const cloud=await register.json();assert.equal(cloud.id,p.id);assert.equal(cloud.account.uuid,p.uuid);
  assert.equal((await send(db,'sync',p,old)).status,401);
  const login=await accountAction(db,'login',{email:email.toLowerCase(),password});
  assert.equal(login.status,200);const next=await login.json();assert.notEqual(next.token,cloud.token);
  let view=await (await send(db,'sync',asUnbox(next),next.token)).json();assert.equal(view.self.code,code);assert.equal(view.self.accountId,p.id);assert.equal(view.friends[0].id,friend.id);
  db.sql.prepare('UPDATE people SET seen=0 WHERE id=?').run(p.id);await worker.scheduled({}, {DB:db});
  assert.equal(db.sql.prepare('SELECT count(*) n FROM friendships').get().n,1);
  assert.equal((await accountAction(db,'register',{email,password,name:p.name})).status,409);
  assert.equal((await accountAction(db,'login',{email,password:'wrong password value'})).status,401);
  assert.equal((await accountAction(db,'logout',{},cloud.token)).status,200);
  assert.equal((await send(db,'sync',asUnbox(cloud),cloud.token)).status,401);assert.equal((await send(db,'sync',asUnbox(next),next.token)).status,200);
  const imposter={...offline(),uuid:p.uuid};assert.equal((await send(db,'register',imposter,'3'.repeat(64))).status,409);
 }finally{db.sql.close()}
});

test('one-to-one linking shares friends, paid asset grants and the private wardrobe owner while keeping both game UUIDs',async()=>{
 const db=database(),p=offline(),ms1=offline(),ms2=offline(),friend=offline(),old='1'.repeat(64),token1='5'.repeat(64),token2='6'.repeat(64),other='4'.repeat(64);
 try{
  for(const [ms,token] of [[ms1,token1],[ms2,token2]]){
   ms.kind='microsoft';db.sql.prepare("INSERT INTO people(id,code,token_hash,name,uuid,kind,seen) VALUES(?,?,?,?,?,'microsoft',?)").run(ms.id,ms.id.slice(-12).toUpperCase(),await hash(token),'Verified',ms.uuid,Date.now());
  }
  await send(db,'register',p,old);await send(db,'register',friend,other);
  const cloud=await (await accountAction(db,'register',{email:'first@example.org',password,name:p.name},old)).json();
  const second=await (await accountAction(db,'register',{email:'second@example.org',password})).json();
  db.sql.prepare('INSERT INTO friendships VALUES(?,?,1,0)').run(ms1.id,friend.id);
  db.sql.prepare('INSERT INTO friendships VALUES(?,?,0,0)').run(friend.id,p.id);
  const at=Date.now();db.sql.prepare("INSERT INTO asset_catalog VALUES('original','logo','Crown',NULL,1,'[]',?)").run(at);
  db.sql.prepare("INSERT INTO asset_grants VALUES(?,?,'original','existing',?,NULL,NULL)").run(crypto.randomUUID(),ms1.uuid,at);
  db.sql.prepare('INSERT INTO collaborative_profiles(id,owner,members,snapshot,updated) VALUES(?,?,?,?,?)').run('test-profile',ms1.id,JSON.stringify([ms1.id,friend.id]),'{}',at);
  db.sql.prepare('INSERT INTO shared_worlds(id,name,owner,owner_uuid,environment) VALUES(?,?,?,?,?)').run('owned-world','Home',ms1.id,ms1.uuid,'pack');
  db.sql.prepare('INSERT INTO shared_world_members VALUES(?,?,1)').run('owned-world',ms1.id);
  const worn=await (await send(db,'wardrobe/wear',{kind:'cape',width:64,height:32,name:'Before linking',pixels:Buffer.alloc(64*32*4,32).toString('base64')},token1)).json();
  assert.ok(worn.id.startsWith('worn:'));
  assert.equal((await accountAction(db,'link',{session:cloud.token},other)).status,403);
  assert.equal((await accountAction(db,'link',{session:cloud.token},token1)).status,200);
  assert.equal((await accountAction(db,'link',{session:cloud.token},token1)).status,200);
  assert.equal((await accountAction(db,'link',{session:cloud.token},token2)).status,409);
  assert.equal((await accountAction(db,'link',{session:second.token},token1)).status,409);
  const world=db.sql.prepare('SELECT owner,owner_uuid FROM shared_worlds').get();assert.equal(world.owner,p.id);assert.equal(world.owner_uuid,ms1.uuid);
  assert.equal(db.sql.prepare('SELECT person FROM shared_world_members').get().person,p.id);
  const profile=db.sql.prepare('SELECT owner,members FROM collaborative_profiles').get();assert.equal(profile.owner,p.id);assert.deepEqual(JSON.parse(profile.members),[p.id,friend.id]);
  for(const [identity,token,uuid] of [[ms1,token1,ms1.uuid],[asUnbox(cloud),cloud.token,p.uuid]]){
   const access=await signedInPerson(db,await hash(token),Date.now());assert.equal(access.id,p.id);assert.equal(access.sourceId,ms1.id);
   const view=await (await send(db,'sync',identity,token)).json();assert.equal(view.self.id,p.id);assert.equal(view.self.accountId,cloud.id);assert.equal(view.self.uuid,uuid);assert.equal(view.friends.length,1);assert.equal(view.friends[0].accepted,1);assert.equal(view.assets.items[0].id,'original');
   const wardrobe=await (await send(db,'wardrobe/list',{},token)).json();assert.equal(wardrobe.equipped,worn.id);assert.equal(wardrobe.items.length,1);
   const assets=await (await send(db,'assets',{},token)).json();assert.equal(assets.items[0].id,'original');
  }
  const again=await (await accountAction(db,'login',{email:'first@example.org',password})).json();assert.equal(again.account.microsoftUuid,ms1.uuid);
 }finally{db.sql.close()}
});
