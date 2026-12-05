import {requireBlobs} from './profile-blobs.mjs';
const reply=(v,s=200)=>Response.json(v,{status:s,headers:{'Cache-Control':'no-store'}});
const identifier=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,64}$/.test(v);
export function snapshot(v){
 if(!v||typeof v.name!=='string'||!v.name.trim()||v.name.length>48||!identifier(v.icon)||!['26.3','26.1.2','26.1','1.21.11','1.20.1','1.16.5','1.8.9'].includes(v.version)||!['fabric','neoforge','vanilla','forge'].includes(v.loader)||!Array.isArray(v.mods)||v.mods.length>512)throw Error('Invalid profile');
 if((v.version==='1.16.5'&&v.loader!=='fabric')||(v.version==='1.8.9'?v.loader!=='forge':v.loader==='forge')||(v.loader==='vanilla'&&v.mods.length))throw Error('Invalid loader');
 const channel=v.channel??(v.version==='1.8.9'&&v.loader==='forge'?'beta':'stable');if(!['stable','beta'].includes(channel)||(channel==='stable'&&!v.version.startsWith('26.'))||(channel==='beta'&&(v.loader==='vanilla'||(['1.20.1','1.21.11'].includes(v.version)&&!['fabric','neoforge'].includes(v.loader)))))throw Error('Invalid release channel');
 const seen=new Set();const mods=v.mods.map(m=>{if(!identifier(m.projectId)||!identifier(m.versionId)||seen.has(m.projectId))throw Error('Invalid mod');seen.add(m.projectId);return {projectId:m.projectId,versionId:m.versionId}}).sort((a,b)=>a.projectId.localeCompare(b.projectId));
 const external=v.external||[];if(!Array.isArray(external)||external.length+mods.length>512)throw Error('Invalid external mods');const names=new Set(),hashes=new Set();
 const files=external.map(f=>{if(typeof f.name!=='string'||f.name.length>180||!f.name.endsWith('.jar')||f.name.startsWith('.')||/[\\/:\x00-\x1f<>"|?*]/.test(f.name)||!/^[a-f0-9]{128}$/.test(f.sha512)||!Number.isSafeInteger(f.size)||f.size<1||f.size>64*1024*1024||names.has(f.name.toLowerCase())||hashes.has(f.sha512))throw Error('Invalid external mod');names.add(f.name.toLowerCase());hashes.add(f.sha512);return{name:f.name,sha512:f.sha512,size:f.size,source:'unverified'}}).sort((a,b)=>a.sha512.localeCompare(b.sha512));
 if(v.fabricApiVersion!=null&&(v.loader!=='fabric'||!identifier(v.fabricApiVersion)))throw Error('Invalid Fabric API version');
 if(v.loader==='vanilla'&&files.length)throw Error('Invalid external mods');return {name:v.name.trim(),icon:v.icon,version:v.version,loader:v.loader,channel,mods,...(v.fabricApiVersion?{fabricApiVersion:v.fabricApiVersion}:{}),...(files.length?{external:files}:{})};
}
export function payload(kind,v){
 if(kind==='text'){if(typeof v?.text!=='string'||!v.text.trim()||v.text.length>4000)throw Error('Invalid message');return {text:v.text.trim()}}
 if(kind==='image'){
  const match=/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(v?.image||'');if(!match||v.image.length>350000)throw Error('Invalid image');
  const bytes=atob(match[2]),valid=match[1]==='png'?bytes.startsWith('\x89PNG\r\n\x1a\n'):match[1]==='jpeg'?bytes.startsWith('\xff\xd8\xff'):bytes.startsWith('RIFF')&&bytes.slice(8,12)==='WEBP';if(!valid)throw Error('Invalid image');return {image:v.image};
 }
 if(kind==='profile')return snapshot(v);
 if(kind==='mod'){if(v?.external){if(!Array.isArray(v.external)||v.external.length!==1)throw Error('Invalid external mod');if(typeof v.title!=='string'||!v.title||v.title.length>180)throw Error('Invalid mod title');const p=snapshot({name:'External mod',version:v.version,loader:v.loader,channel:v.channel,icon:'grass_block',mods:[],external:v.external});return{title:v.title,version:p.version,loader:p.loader,channel:p.channel,external:p.external}}if(!identifier(v?.projectId)||typeof v.title!=='string'||v.title.length>160)throw Error('Invalid mod');return {projectId:v.projectId,title:v.title,icon:typeof v.icon==='string'&&/^https:\/\/cdn\.modrinth\.com\//.test(v.icon)?v.icon:null}}
 throw Error('Invalid message type');
}
export async function messaging(request,db,me,b,now,mutual){
 const path=new URL(request.url).pathname;if(!path.startsWith('/v1/mail/')&&!path.startsWith('/v1/profiles/'))return null;
 if(request.method!=='POST')return reply({error:'Method not allowed'},405);
 const insert=(receiver,kind,value,id=crypto.randomUUID())=>db.prepare('INSERT OR IGNORE INTO messages(id,sender,receiver,kind,payload,created) VALUES(?,?,?,?,?,?)').bind(id,me.id,receiver,kind,JSON.stringify(value),now);
 try{
 if(path==='/v1/mail/inbox'){
  const rows=await db.prepare(`SELECT m.seq,m.id,m.sender,m.receiver,m.kind,CASE WHEN m.kind='image' THEN '{}' ELSE m.payload END AS payload,m.created,p.name,p.face,(SELECT COUNT(*) FROM messages n WHERE n.receiver=? AND n.sender=p.id AND n.seq>COALESCE((SELECT seq FROM message_reads WHERE person=? AND peer=p.id),0)) AS unread FROM messages m JOIN people p ON p.id=CASE WHEN m.sender=? THEN m.receiver ELSE m.sender END WHERE m.seq IN (SELECT MAX(seq) FROM messages WHERE sender=? OR receiver=? GROUP BY CASE WHEN sender=? THEN receiver ELSE sender END) ORDER BY m.seq DESC LIMIT 100`).bind(me.id,me.id,me.id,me.id,me.id,me.id).all();return reply({threads:rows.results.map(r=>({...r,payload:JSON.parse(r.payload)}))});
 }
 if(path.startsWith('/v1/mail/')){
  if(!identifier(b.peer)||!await mutual(b.peer))return reply({error:'Choose an accepted friend'},403);
  if(path==='/v1/mail/thread'){
   const before=Number.isSafeInteger(b.before)&&b.before>0?b.before:Number.MAX_SAFE_INTEGER;
   if(Number.isSafeInteger(b.after)&&b.after>=0){const r=await db.prepare('SELECT * FROM messages WHERE ((sender=? AND receiver=?) OR (sender=? AND receiver=?)) AND seq>? ORDER BY seq ASC LIMIT 50').bind(me.id,b.peer,b.peer,me.id,b.after).all();return reply({messages:r.results.map(r=>({...r,payload:JSON.parse(r.payload)}))})}
   const rows=await db.prepare('SELECT * FROM messages WHERE ((sender=? AND receiver=?) OR (sender=? AND receiver=?)) AND seq<? ORDER BY seq DESC LIMIT 50').bind(me.id,b.peer,b.peer,me.id,before).all();return reply({messages:rows.results.reverse().map(r=>({...r,payload:JSON.parse(r.payload)}))});
  }
  if(path==='/v1/mail/read'){
   const last=await db.prepare('SELECT MAX(seq) AS seq FROM messages WHERE sender=? AND receiver=? AND seq<=?').bind(b.peer,me.id,Number.isSafeInteger(b.seq)?b.seq:0).first();await db.prepare('INSERT INTO message_reads(person,peer,seq) VALUES(?,?,?) ON CONFLICT(person,peer) DO UPDATE SET seq=MAX(seq,excluded.seq)').bind(me.id,b.peer,last?.seq||0).run();return reply({ok:true});
  }
  if(path==='/v1/mail/send'){
   if(!identifier(b.id))throw Error('Invalid message id');const v=payload(b.kind,b.payload);if(b.kind==='profile'||b.kind==='mod')await requireBlobs(db,me.id,v.external);
   const previous=await db.prepare('SELECT receiver,kind,payload FROM messages WHERE sender=? AND id=?').bind(me.id,b.id).first();if(previous)return previous.receiver===b.peer&&previous.kind===b.kind&&previous.payload===JSON.stringify(v)?reply({ok:true}):reply({error:'Message id already used'},409);
   const count=await db.prepare('SELECT COUNT(*) AS n FROM messages WHERE sender=? AND created>?').bind(me.id,now-60000).first();if(count.n>=30)return reply({error:'Please wait before sending more messages'},429);
   const usage=await db.prepare('SELECT COALESCE(SUM(length(payload)),0) AS bytes FROM messages WHERE sender=? AND created>?').bind(me.id,now-86400000).first();if(usage.bytes+JSON.stringify(v).length>12*1024*1024)return reply({error:'Daily message limit reached. Try again tomorrow.'},429);
   await insert(b.peer,b.kind,v,b.id).run();return reply({ok:true});
  }
 }
 if(path.startsWith('/v1/profiles/')){
  if(path==='/v1/profiles/list'){const r=await db.prepare('SELECT * FROM collaborative_profiles WHERE EXISTS(SELECT 1 FROM json_each(members) WHERE value=?)').bind(me.id).all();return reply({profiles:r.results.map(r=>({...r,members:JSON.parse(r.members),snapshot:JSON.parse(r.snapshot)}))})}
  if(!identifier(b.id))throw Error('Invalid profile id');const old=await db.prepare('SELECT * FROM collaborative_profiles WHERE id=?').bind(b.id).first();
  if(old&&!JSON.parse(old.members).includes(me.id))return reply({error:'Profile access removed'},403);
  if(path==='/v1/profiles/get'){if(!old)return reply({error:'Profile not found'},404);const participants=await db.prepare('SELECT id,name,face FROM people WHERE id IN (SELECT value FROM json_each(?))').bind(old.members).all();return reply({...old,members:JSON.parse(old.members),snapshot:JSON.parse(old.snapshot),participants:participants.results})}
  if(path==='/v1/profiles/save'){
   if(!Array.isArray(b.members)||b.members.length>9)throw Error('Invalid members');const members=[...new Set([old?.owner||me.id,me.id,...b.members])];if(members.length>9)throw Error('Invalid members');
   for(const id of members)if(id!==me.id&&!(old&&JSON.parse(old.members).includes(id))&&!await mutual(id))return reply({error:'Only accepted friends can be added'},403);
   const value=snapshot(b.snapshot);if(old){const prev=JSON.parse(old.snapshot);if(!value.fabricApiVersion&&prev.fabricApiVersion&&value.version===prev.version&&value.loader===prev.loader)value.fabricApiVersion=prev.fabricApiVersion;if(me.id!==old.owner&&value.fabricApiVersion!==prev.fabricApiVersion)return reply({error:'Only the owner can change Fabric API'},403)}await requireBlobs(db,me.id,value.external);if(old&&b.revision===0&&old.owner===me.id&&old.snapshot===JSON.stringify(value)&&JSON.stringify([...JSON.parse(old.members)].sort())===JSON.stringify([...members].sort()))return reply({id:b.id,revision:old.revision,members,snapshot:value});if(old&&b.revision!==old.revision)return reply({error:'Profile changed on another device. Refresh before saving.'},409);
   const change=crypto.randomUUID(),next=(old?.revision||0)+1;
   if(!old){if(b.revision!==0)return reply({error:'Profile not found'},404);const n=await db.prepare('SELECT COUNT(*) n FROM collaborative_profiles WHERE owner=?').bind(me.id).first();if(n.n>=64)return reply({error:'Shared profile limit reached'},400)}
   const mutations=[old?db.prepare('UPDATE collaborative_profiles SET members=?,snapshot=?,revision=revision+1,updated=?,change_id=? WHERE id=? AND revision=?').bind(JSON.stringify(members),JSON.stringify(value),now,change,b.id,b.revision):db.prepare('INSERT OR IGNORE INTO collaborative_profiles(id,owner,members,revision,snapshot,updated,change_id) VALUES(?,?,?,1,?,?,?)').bind(b.id,me.id,JSON.stringify(members),JSON.stringify(value),now,change)];
   for(const id of members.filter(id=>id!==me.id&&!(old&&JSON.parse(old.members).includes(id))))mutations.push(db.prepare("INSERT INTO messages(id,sender,receiver,kind,payload,created) SELECT ?,?,?, 'shared',?,? FROM collaborative_profiles WHERE id=? AND change_id=?").bind(crypto.randomUUID(),me.id,id,JSON.stringify({id:b.id,title:value.name}),now,b.id,change));
   const results=await db.batch(mutations);if((results[0].meta?.changes??results[0].changes)===0)return reply({error:'Profile changed. Refresh before saving.'},409);
   return reply({id:b.id,revision:(old?.revision||0)+1,members,snapshot:value});
  }
 }
 return reply({error:'Not found'},404);
 }catch(e){return reply({error:/^Invalid/.test(e.message)?e.message:'Messaging unavailable. Retry shortly.'},400)}
}
