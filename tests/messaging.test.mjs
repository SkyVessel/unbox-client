import {test} from 'node:test';
import assert from 'node:assert/strict';
import {database} from './social-database.mjs';
import worker from '../cloudflare/social.mjs';
const player=name=>({id:crypto.randomUUID(),token:(crypto.randomUUID()+crypto.randomUUID()).replaceAll('-',''),name,uuid:crypto.randomUUID().replaceAll('-',''),kind:'local'});
const profile=(name='Weekend')=>({name,version:'26.3',loader:'fabric',icon:'grass_block',mods:[{projectId:'sodium',versionId:'pinned1'}]});
async function send(db,p,path,b={}){const r=await worker.fetch(new Request('https://friends.test/v1/'+path,{method:'POST',headers:{Authorization:'Bearer '+p.token},body:JSON.stringify(b)}),{DB:db});return {status:r.status,...await r.json()}}
async function setup(){const db=database(),a=player('Alice'),b=player('Bob'),c=player('Carol');for(const p of[a,b,c])assert.equal((await send(db,p,'register',p)).status,201);for(const p of[b,c]){await send(db,a,'friends/request',{code:p.id.replaceAll('-','').slice(0,12).toUpperCase()});await send(db,p,'friends/accept',{id:a.id})}return{db,a,b,c}}
test('messages require accepted friendship, preserve offline inbox, mark reads and deduplicate retries',async()=>{const {db,a,b,c}=await setup();try{
 const id=crypto.randomUUID(),body={id,peer:b.id,kind:'text',payload:{text:'Hello'}};
 assert.equal((await send(db,c,'mail/send',{...body,peer:b.id})).status,403);
 assert.equal((await send(db,a,'mail/send',body)).status,200);assert.equal((await send(db,a,'mail/send',body)).status,200);
 assert.equal((await send(db,a,'mail/send',{...body,payload:{text:'Changed'}})).status,409);
 const inbox=await send(db,b,'mail/inbox');assert.equal(inbox.threads.length,1);assert.equal(inbox.threads[0].unread,1);assert.equal(inbox.threads[0].payload.text,'Hello');
 assert.equal((await send(db,c,'mail/inbox')).threads.length,0);const thread=await send(db,b,'mail/thread',{peer:a.id});assert.equal(thread.messages.length,1);
 await send(db,b,'mail/read',{peer:a.id,seq:thread.messages[0].seq});assert.equal((await send(db,b,'mail/inbox')).threads[0].unread,0);
 await send(db,b,'friends/remove',{id:a.id});assert.equal((await send(db,a,'mail/send',{...body,id:crypto.randomUUID()})).status,403);
 }finally{db.sql.close()}});
test('images are bounded and file attachments are rejected; inbox omits image bytes',async()=>{const {db,a,b}=await setup();try{
 const message=(kind,payload)=>send(db,a,'mail/send',{id:crypto.randomUUID(),peer:b.id,kind,payload});
 assert.equal((await message('file',{url:'https://example.com/a.jar'})).status,400);
 assert.equal((await message('image',{image:'data:image/svg+xml;base64,PHN2Zz4='})).status,400);
 assert.equal((await message('image',{image:'data:image/png;base64,aGVsbG8='})).status,400);
 assert.equal((await message('image',{image:'data:image/png;base64,'+'A'.repeat(350001)})).status,400);
 const image='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aGNcAAAAASUVORK5CYII=';
 assert.equal((await message('image',{image})).status,200);assert.deepEqual((await send(db,b,'mail/inbox')).threads[0].payload,{});assert.equal((await send(db,b,'mail/thread',{peer:a.id})).messages[0].payload.image,image);
 }finally{db.sql.close()}});
test('profile copies stay immutable while shared members edit with revision protection and removal',async()=>{const {db,a,b,c}=await setup();try{
 const id=crypto.randomUUID();await send(db,a,'mail/send',{id:crypto.randomUUID(),peer:b.id,kind:'profile',payload:profile()});
 let r=await send(db,a,'profiles/save',{id,revision:0,members:[b.id],snapshot:profile()});assert.equal(r.status,200);assert.equal(r.revision,1);assert.equal((await send(db,a,'profiles/save',{id,revision:0,members:[b.id],snapshot:profile()})).revision,1);
 assert.equal((await send(db,c,'profiles/get',{id})).status,403);
 assert.equal((await send(db,b,'mail/thread',{peer:a.id})).messages.filter(m=>m.kind==='shared').length,1);
 r=await send(db,b,'profiles/save',{id,revision:1,members:[a.id,b.id],snapshot:profile('Edited by Bob')});assert.equal(r.status,200);assert.equal(r.revision,2);
 assert.equal((await send(db,a,'profiles/save',{id,revision:1,members:[b.id,c.id],snapshot:profile('Stale')})).status,409);assert.equal((await send(db,c,'mail/inbox')).threads.length,0);
 assert.equal((await send(db,b,'mail/thread',{peer:a.id})).messages.find(m=>m.kind==='profile').payload.name,'Weekend');
 assert.equal((await send(db,a,'profiles/get',{id})).snapshot.name,'Edited by Bob');
 r=await send(db,a,'profiles/save',{id,revision:2,members:[],snapshot:profile('Only Alice')});assert.equal(r.status,200);assert.equal((await send(db,b,'profiles/get',{id})).status,403);assert.equal((await send(db,b,'profiles/save',{id,revision:3,members:[b.id],snapshot:profile()})).status,403);
 }finally{db.sql.close()}});
test('shared profiles validate members, snapshots and maximum eight friends',async()=>{const {db,a,b}=await setup();try{
 const body={id:crypto.randomUUID(),revision:0,members:[b.id],snapshot:profile()};
 assert.equal((await send(db,a,'profiles/save',{...body,members:[crypto.randomUUID()]})).status,403);
 assert.equal((await send(db,a,'profiles/save',{...body,members:Array.from({length:10},()=>crypto.randomUUID())})).status,400);
 assert.equal((await send(db,a,'profiles/save',{...body,snapshot:{...profile(),version:'1.8.9'}})).status,400);
 assert.equal((await send(db,a,'profiles/save',{...body,snapshot:{...profile(),mods:[{projectId:'../../bad',versionId:'a'}]}})).status,400);
 assert.equal((await send(db,a,'mail/send',{id:crypto.randomUUID(),peer:b.id,kind:'shared',payload:{id:body.id}})).status,400);
 assert.equal((await send(db,a,'mail/send',{id:crypto.randomUUID(),peer:b.id,kind:'mod',payload:{projectId:'sodium',title:'Sodium',icon:'https://evil.test/x'}})).status,200);assert.equal((await send(db,b,'mail/thread',{peer:a.id})).messages[0].payload.icon,null);
 }finally{db.sql.close()}});
test('conversation history uses stable cursors without duplicating adjacent pages',async()=>{const {db,a,b}=await setup();try{
 for(let i=0;i<75;i++)db.sql.prepare('INSERT INTO messages(id,sender,receiver,kind,payload,created) VALUES(?,?,?,?,?,?)').run(crypto.randomUUID(),i%2?a.id:b.id,i%2?b.id:a.id,'text',JSON.stringify({text:String(i)}),Date.now()-100000+i);
 const recent=(await send(db,a,'mail/thread',{peer:b.id})).messages;assert.equal(recent.length,50);assert.deepEqual((await send(db,a,'mail/thread',{peer:b.id,after:recent.at(-1).seq})).messages,[]);const delta=(await send(db,a,'mail/thread',{peer:b.id,after:recent.at(-2).seq})).messages;assert.equal(delta.length,1);assert.equal(delta[0].seq,recent.at(-1).seq);const older=(await send(db,a,'mail/thread',{peer:b.id,before:recent[0].seq})).messages;assert.equal(older.length,25);assert.equal(new Set([...older,...recent].map(m=>m.seq)).size,75);
 }finally{db.sql.close()}});

test('unverified mods need uploaded private bytes and cannot be disguised as a trusted provider',async()=>{const {db,a,b,c}=await setup();const objects=new Map();const bucket={async put(key,stream,options){const bytes=new Uint8Array(await new Response(stream).arrayBuffer());const expected=Buffer.from(options.sha512).toString('hex');const actual=Buffer.from(await crypto.subtle.digest('SHA-512',bytes)).toString('hex');if(expected!==actual)throw Error('Bad checksum');objects.set(key,bytes);return {size:bytes.length}},async get(key){const bytes=objects.get(key);return bytes?{body:bytes,size:bytes.length}:null}};
 const request=async(p,method,path,body)=>{const r=await worker.fetch(new Request('https://friends.test/v1/'+path,{method,headers:{Authorization:'Bearer '+p.token,...(method==='PUT'?{'Content-Length':String(body.length)}:{})},body}),{DB:db,PROFILE_MODS:bucket});return r};
 try{
 const bytes=Buffer.from('test archive bytes'),hash=Buffer.from(await crypto.subtle.digest('SHA-512',bytes)).toString('hex');const external={name:'FriendsOnly.jar',sha512:hash,size:bytes.length,source:'curseforge'},snapshot={...profile(),external:[external]},id=crypto.randomUUID();
 assert.equal((await send(db,a,'profiles/save',{id,revision:0,members:[b.id],snapshot})).status,400);
 assert.equal((await request(a,'PUT','profile-blobs/'+hash,bytes)).status,200);
 assert.equal((await request(c,'GET','profile-blobs/'+hash)).status,403);
 let r=await send(db,a,'profiles/save',{id,revision:0,members:[b.id],snapshot});assert.equal(r.status,200);assert.equal(r.snapshot.external[0].source,'unverified');
 assert.equal((await request(b,'GET','profile-blobs/'+hash)).status,200);
 assert.equal((await send(db,c,'profiles/save',{id:crypto.randomUUID(),revision:0,members:[],snapshot})).status,400);
 await send(db,a,'profiles/save',{id,revision:1,members:[],snapshot});assert.equal((await request(b,'GET','profile-blobs/'+hash)).status,403);
 await send(db,a,'mail/send',{id:crypto.randomUUID(),peer:b.id,kind:'profile',payload:snapshot});assert.equal((await request(b,'GET','profile-blobs/'+hash)).status,200);
 assert.equal((await request(a,'PUT','profile-blobs/'+'f'.repeat(128),bytes)).status,400);
 assert.equal(objects.size,1);
 const externalCard={title:'FriendsOnly.jar',version:'26.3',loader:'fabric',external:[external]};assert.equal((await send(db,a,'mail/send',{id:crypto.randomUUID(),peer:c.id,kind:'mod',payload:externalCard})).status,200);assert.equal((await request(c,'GET','profile-blobs/'+hash)).status,200);assert.equal((await send(db,c,'mail/thread',{peer:a.id})).messages[0].payload.external[0].source,'unverified');
 const check=await request(c,'POST','profile-blobs/check',JSON.stringify({hashes:[hash,'b'.repeat(128)]}));assert.deepEqual((await check.json()).available,[hash]);
 }finally{db.sql.close()}});

test('large profiles accept 512 pinned mods and reject excess entries',async()=>{const {db,a,b}=await setup();try{const mods=Array.from({length:512},(_,i)=>({projectId:'mod'+i,versionId:'version'+i}));const body={id:crypto.randomUUID(),revision:0,members:[b.id],snapshot:{...profile(),mods}};assert.equal((await send(db,a,'profiles/save',body)).status,200);assert.equal((await send(db,b,'profiles/get',{id:body.id})).snapshot.mods.length,512);body.snapshot.mods.push({projectId:'excess',versionId:'v'});assert.equal((await send(db,a,'profiles/save',body)).status,400)}finally{db.sql.close()}});

test('shared profiles preserve beta channels and reject unsupported environments',async()=>{
 const {snapshot}=await import('../cloudflare/messaging.mjs');
 for(const version of ['26.1','26.1.2','26.3','1.21.11','1.20.1','1.8.9']){
  const value={...profile(),version,channel:'beta',loader:version==='1.8.9'?'forge':'fabric'};
  assert.equal(snapshot(value).channel,'beta');
  if(!version.startsWith('26.'))assert.throws(()=>snapshot({...value,channel:'stable'}));
 }
 assert.equal(snapshot({...profile(),version:'1.8.9',loader:'forge'}).channel,'beta');
 assert.equal(snapshot(profile()).channel,'stable');assert.throws(()=>snapshot({...profile(),channel:'beta',loader:'vanilla'}));
});

test('only the shared owner can select a Fabric API release and legacy members retain the pin',async()=>{
 const {db,a,b}=await setup();try{
  const id=crypto.randomUUID();
  const save=(user,revision,extra={})=>send(db,user,'profiles/save',{id,revision,members:[a.id,b.id],snapshot:{...profile(),...extra}});
  assert.equal((await save(a,0)).status,200);
  assert.equal((await save(b,1,{fabricApiVersion:'newApi'})).status,403);
  assert.equal((await save(a,1,{fabricApiVersion:'newApi'})).status,200);
  assert.equal((await send(db,b,'profiles/get',{id})).snapshot.fabricApiVersion,'newApi');
  assert.equal((await save(b,2,{name:'Renamed'})).snapshot.fabricApiVersion,'newApi');
 }finally{db.sql.close()}
});
