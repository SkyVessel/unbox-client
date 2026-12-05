const reply=(v,s=200)=>Response.json(v,{status:s,headers:{'Cache-Control':'no-store'}});
const validHash=s=>typeof s==='string'&&/^[a-f0-9]{128}$/.test(s);
export async function canReadBlob(db,person,hash){
 return !!await db.prepare(`SELECT 1 FROM profile_blob_owners WHERE person=? AND hash=? UNION SELECT 1 FROM collaborative_profiles p,json_each(p.snapshot,'$.external') f WHERE json_extract(f.value,'$.sha512')=? AND EXISTS(SELECT 1 FROM json_each(p.members) WHERE value=?) UNION SELECT 1 FROM messages m,json_each(m.payload,'$.external') f WHERE m.kind IN ('profile','mod') AND (m.sender=? OR m.receiver=?) AND json_extract(f.value,'$.sha512')=? UNION SELECT 1 FROM shared_world_members m JOIN shared_worlds w ON w.id=m.world,json_each(w.pack,'$.addons.external') f WHERE m.person=? AND json_extract(f.value,'$.sha512')=? LIMIT 1`).bind(person,hash,hash,person,person,person,hash,person,hash).first();
}
async function availableBlobs(db,person,hashes){
 if(!hashes.length)return [];
 const result=await db.prepare(`SELECT b.hash,b.size FROM profile_blobs b JOIN json_each(?) requested ON b.hash=requested.value WHERE b.ready=1 AND (EXISTS(SELECT 1 FROM profile_blob_owners o WHERE o.hash=b.hash AND o.person=?) OR EXISTS(SELECT 1 FROM collaborative_profiles p,json_each(p.snapshot,'$.external') f WHERE json_extract(f.value,'$.sha512')=b.hash AND EXISTS(SELECT 1 FROM json_each(p.members) WHERE value=?)) OR EXISTS(SELECT 1 FROM messages m,json_each(m.payload,'$.external') f WHERE m.kind IN ('profile','mod') AND (m.sender=? OR m.receiver=?) AND json_extract(f.value,'$.sha512')=b.hash))`).bind(JSON.stringify(hashes),person,person,person,person).all();return result.results;
}
export async function requireBlobs(db,person,external){const files=external||[];const rows=new Map((await availableBlobs(db,person,files.map(f=>f.sha512))).map(r=>[r.hash,r.size]));if(files.some(f=>rows.get(f.sha512)!==f.size))throw Error('Invalid or unavailable shared mod')}
export async function profileBlobs(request,env,db,me,b){
 const path=new URL(request.url).pathname;if(!path.startsWith('/v1/profile-blobs/'))return null;
 if(!env.PROFILE_MODS)return reply({error:'Shared mod storage is not connected'},503);
 if(path==='/v1/profile-blobs/check'&&request.method==='POST'){
  if(!Array.isArray(b.hashes)||b.hashes.length>512||!b.hashes.every(validHash))return reply({error:'Invalid mod hashes'},400);return reply({available:(await availableBlobs(db,me.id,[...new Set(b.hashes)])).map(r=>r.hash)});
 }
 const hash=path.split('/').at(-1);if(!validHash(hash))return reply({error:'Invalid mod hash'},400);
 if(request.method==='GET'){
  if(!await canReadBlob(db,me.id,hash))return reply({error:'Shared mod access denied'},403);const object=await env.PROFILE_MODS.get(hash);if(!object)return reply({error:'Shared mod unavailable'},404);return new Response(object.body,{headers:{'Content-Type':'application/java-archive','Content-Length':String(object.size),'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
 }
 if(request.method==='PUT'){
  const size=Number(request.headers.get('Content-Length'));if(!Number.isSafeInteger(size)||size<1||size>64*1024*1024)return reply({error:'Mod exceeds the 64 MB sharing limit'},413);
  const owned=await db.prepare('SELECT 1 FROM profile_blob_owners WHERE person=? AND hash=?').bind(me.id,hash).first();
  if(!owned){const quota=await db.prepare('SELECT COALESCE(SUM(b.size),0) bytes FROM profile_blobs b JOIN profile_blob_owners o ON b.hash=o.hash WHERE o.person=?').bind(me.id).first();if(quota.bytes+size>512*1024*1024)return reply({error:'Shared mod storage limit reached'},429)}
  // Reserve capacity atomically before streaming. Pending uploads count toward the cap.
  await db.prepare('INSERT OR IGNORE INTO profile_blobs(hash,size,ready,created) SELECT ?,?,0,? WHERE (SELECT COALESCE(SUM(size),0) FROM profile_blobs)+?<=?').bind(hash,size,Date.now(),size,8*1024*1024*1024).run();
  const reserved=await db.prepare('SELECT size FROM profile_blobs WHERE hash=?').bind(hash).first();if(!reserved)return reply({error:'Shared storage is full'},507);if(reserved.size!==size)return reply({error:'Mod size mismatch'},400);
  try{await env.PROFILE_MODS.put(hash,request.body,{sha512:Uint8Array.from(hash.match(/../g),n=>parseInt(n,16)).buffer,httpMetadata:{contentType:'application/java-archive'}})}catch{return reply({error:'Mod checksum failed. Upload again.'},400)}
  await db.batch([db.prepare('UPDATE profile_blobs SET ready=1 WHERE hash=?').bind(hash),db.prepare('INSERT OR IGNORE INTO profile_blob_owners(hash,person) VALUES(?,?)').bind(hash,me.id)]);return reply({ok:true});
 }
 return reply({error:'Method not allowed'},405);
}
