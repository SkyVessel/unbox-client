const json=(b,s=200)=>Response.json(b,{status:s,headers:{'Cache-Control':'no-store'}});
const bytes=new TextEncoder();
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
export const digest=async s=>hex(await crypto.subtle.digest('SHA-256',bytes.encode(s)));
const random=()=>hex(crypto.getRandomValues(new Uint8Array(32)));
// Workers currently caps PBKDF2 at 100,000. Explicit development policy; no silent fallback.
// Review the work factor and Free CPU budget before public launch (docs/13).
const iterations=100000;
function email(value){const s=typeof value==='string'?value.trim().toLowerCase():'';if(s.length>254||!/^([^\s@]+)@([^\s@]+\.[^\s@]+)$/.test(s))throw Error('Invalid email address');return s}
async function passwordHash(password,salt,rounds){const key=await crypto.subtle.importKey('raw',bytes.encode(password),'PBKDF2',false,['deriveBits']);return hex(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:Uint8Array.from(salt.match(/../g),s=>parseInt(s,16)),iterations:rounds},key,256))}
function equal(a,b){if(a.length!==b.length)return false;let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0}
export async function accountRoute(path,b,request,env){
 const prefix='/v1/accounts/v2/';
 if(!path.startsWith(prefix))return json({error:'Update Unbox to use the current account service.'},410);
 const op=path.slice(prefix.length);
 if(!['register','login'].includes(op))return null;
 const db=env.DB,now=Date.now(),address=email(b.email),register=op==='register';
 if(typeof b.password!=='string'||b.password.length<12||b.password.length>128||bytes.encode(b.password).length>512)return json({error:'Use a password with 12–128 characters'},400);
 // Reserve limits atomically before expensive password work. IP comes from Cloudflare, not request JSON.
 const buckets=[['auth-ip:'+await digest(request.headers.get('CF-Connecting-IP')||'unknown')+':'+Math.floor(now/900000),20,now+900000],['auth-email:'+await digest(address)+':'+Math.floor(now/900000),10,now+900000],['auth-day:'+Math.floor(now/86400000),1000,now+86400000]];
 for(const [key,limit,expires] of buckets){const r=await db.prepare('INSERT INTO account_limits(key,n,expires) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET n=n+1 WHERE n<? RETURNING n').bind(key,expires,limit).first();if(!r)return json({error:'Too many attempts. Try again in 15 minutes.'},429)}
 let person=await db.prepare('SELECT p.*,a.password_hash,a.password_salt,a.password_iterations,a.email_verified FROM unbox_accounts a JOIN people p ON p.id=a.person_id WHERE a.email=?').bind(address).first();
 if(register&&person)return json({error:'An account already uses this email. Sign in instead.'},409);
 const salt=register?random():(person?.password_salt||'00'.repeat(32));
 const derived=await passwordHash(b.password,salt,person?.password_iterations||iterations);
 if(!register&&(!person||!equal(derived,person.password_hash)))return json({error:'Incorrect email or password'},401);
 const token=random(),tokenHash=await digest(token),expires=now+30*86400000;
 const session=id=>db.prepare('INSERT INTO account_sessions(token_hash,person_id,expires) VALUES(?,?,?)').bind(tokenHash,id,expires);
 if(register){
  const legacyToken=request.headers.get('Authorization')?.replace(/^Bearer /,'');
  let legacy=null;
  if(legacyToken){
   if(!/^[a-f0-9]{64}$/.test(legacyToken))return json({error:'Reconnect your local identity before registering.'},401);
   legacy=await db.prepare("SELECT * FROM people WHERE token_hash=? AND kind='local'").bind(await digest(legacyToken)).first();
   if(!legacy)return json({error:'Reconnect your local identity before registering.'},401);
   if(!/^[A-Za-z0-9_]{1,16}$/.test(b.name||''))return json({error:'Invalid player name'},400);
  }
  if(legacy&&await db.prepare('SELECT 1 FROM unbox_accounts a JOIN people p ON p.id=a.person_id WHERE p.uuid=?').bind(legacy.uuid).first())return json({error:'This player already has an Unbox account. Sign in instead.'},409);
  if(!legacy&&(await db.prepare('SELECT COUNT(*) AS n FROM people').first()).n>=2000)return json({error:'Registration capacity reached'},503);
  const id=legacy?.id||crypto.randomUUID();
  person={id,name:legacy?b.name:'Unbox_'+id.replaceAll('-','').slice(0,8),uuid:legacy?.uuid||crypto.randomUUID().replaceAll('-',''),email_verified:0};
  const statements=[
   legacy?db.prepare("UPDATE people SET name=?,kind='unbox',token_hash=?,seen=? WHERE id=? AND kind='local' AND token_hash=?").bind(person.name,await digest(random()),now,id,legacy.token_hash)
   :db.prepare("INSERT INTO people(id,code,token_hash,name,uuid,kind,seen) VALUES(?,?,?,?,?,'unbox',?)").bind(id,id.replaceAll('-','').slice(0,12).toUpperCase(),await digest(random()),person.name,person.uuid,now),
   db.prepare("INSERT INTO unbox_accounts(email,person_id,created,password_hash,password_salt,password_iterations,email_verified) VALUES(?,(SELECT id FROM people WHERE id=? AND kind='unbox'),?,?,?,?,0)").bind(address,id,now,derived,salt,iterations),session(id)
  ];
  try{await db.batch(statements)}catch(err){if(/constraint/i.test(String(err.cause||err)))return json({error:'This email or player already has an account. Sign in instead.'},409);throw err}
 }else{
  // A returning pre-retirement account may also have a temporary friend identity
  // for that same player. Claim it only with both the password and the device token.
  const token=request.headers.get('Authorization')?.replace(/^Bearer /,'');
  const local=token&&/^[a-f0-9]{64}$/.test(token)?await db.prepare("SELECT id FROM people WHERE kind='local' AND token_hash=? AND uuid=?").bind(await digest(token),person.uuid).first():null;
  if(local)await db.batch([...mergeSocial(db,local.id,person.id),db.prepare("DELETE FROM people WHERE id=? AND kind='local'").bind(local.id),session(person.id)]);
  else await session(person.id).run();
 }
 const link=await db.prepare('SELECT microsoft_uuid FROM unbox_microsoft_links WHERE person_id=?').bind(person.id).first();
 return json({id:person.id,token,expires,account:{accountId:'unbox:'+person.id,unboxId:person.id,name:person.name,uuid:person.uuid,type:'unbox',provider:'Unbox',microsoftUuid:link?.microsoft_uuid||null,emailVerified:person.email_verified===1}},register?201:200);
}
export async function signedInPerson(db,tokenHash,now){
 const person=await db.prepare(`SELECT id,code,uuid,kind,name FROM people WHERE
   (token_hash=? AND kind IN ('microsoft','local')) OR
   (kind='microsoft' AND id IN (SELECT person_id FROM account_devices WHERE token_hash=? AND created>?)) OR
   (kind='unbox' AND id IN (SELECT person_id FROM account_sessions WHERE token_hash=? AND expires>?))`).bind(tokenHash,tokenHash,now-30*86400000,tokenHash,now).first();
 if(!person||person.kind==='local')return person;
 if(person.kind==='unbox')person.accountId=person.id;
 const linked=person.kind==='unbox'
  ?await db.prepare('SELECT microsoft_uuid,microsoft_person_id FROM unbox_microsoft_links WHERE person_id=?').bind(person.id).first()
  :await db.prepare('SELECT l.person_id,p.code,l.microsoft_uuid FROM unbox_microsoft_links l JOIN people p ON p.id=l.person_id WHERE microsoft_uuid=?').bind(person.uuid).first();
 if(linked){person.sourceId=linked.microsoft_person_id||person.id;person.microsoftUuid=linked.microsoft_uuid;if(linked.person_id){person.id=linked.person_id;person.code=linked.code;person.accountId=linked.person_id}}
 return person;
}
function mergeSocial(db,from,to){
 return [
  db.prepare(`INSERT INTO friendships(sender,receiver,accepted,created) SELECT CASE WHEN sender=? THEN ? ELSE sender END,CASE WHEN receiver=? THEN ? ELSE receiver END,accepted,created FROM friendships WHERE (sender=? OR receiver=?) AND sender<>? AND receiver<>? ON CONFLICT DO UPDATE SET accepted=max(friendships.accepted,excluded.accepted)`).bind(from,to,from,to,from,from,to,to),
  db.prepare('DELETE FROM friendships WHERE sender=? OR receiver=?').bind(from,from),
  db.prepare("UPDATE messages SET id=lower(hex(randomblob(16))) WHERE sender=? AND EXISTS(SELECT 1 FROM messages other WHERE other.sender=? AND other.id=messages.id)").bind(from,to),
  db.prepare('UPDATE messages SET sender=? WHERE sender=?').bind(to,from),db.prepare('UPDATE messages SET receiver=? WHERE receiver=?').bind(to,from),
  db.prepare(`INSERT INTO message_reads(person,peer,seq) SELECT CASE WHEN person=? THEN ? ELSE person END,CASE WHEN peer=? THEN ? ELSE peer END,seq FROM message_reads WHERE person=? OR peer=? ON CONFLICT(person,peer) DO UPDATE SET seq=max(seq,excluded.seq)`).bind(from,to,from,to,from,from),
  db.prepare('DELETE FROM message_reads WHERE person=? OR peer=?').bind(from,from),
  db.prepare('UPDATE collaborative_profiles SET owner=? WHERE owner=?').bind(to,from),
  db.prepare('UPDATE shared_worlds SET owner=? WHERE owner=?').bind(to,from),
  db.prepare('UPDATE shared_worlds SET host=? WHERE host=?').bind(to,from),
  db.prepare('INSERT INTO shared_world_members(world,person,can_host) SELECT world,?,can_host FROM shared_world_members WHERE person=? ON CONFLICT(world,person) DO UPDATE SET can_host=max(can_host,excluded.can_host)').bind(to,from),
  db.prepare('DELETE FROM shared_world_members WHERE person=?').bind(from),
  db.prepare('DELETE FROM shared_world_presence WHERE person=?').bind(from),
  db.prepare("UPDATE collaborative_profiles SET members=(SELECT json_group_array(DISTINCT CASE WHEN value=? THEN ? ELSE value END) FROM json_each(members)) WHERE EXISTS(SELECT 1 FROM json_each(members) WHERE value=?)").bind(from,to,from),
  db.prepare('INSERT OR IGNORE INTO profile_blob_owners(hash,person) SELECT hash,? FROM profile_blob_owners WHERE person=?').bind(to,from),
  db.prepare('DELETE FROM profile_blob_owners WHERE person=?').bind(from),
 ];
}
export async function manageAccount(db,path,me,b,tokenHash,now){
 if(path==='logout' && me.kind==='unbox'){await db.prepare('DELETE FROM account_sessions WHERE token_hash=?').bind(tokenHash).run();return json({ok:true})}
 if(path==='rename' && me.kind==='unbox' && /^[A-Za-z0-9_]{1,16}$/.test(b.name||'')){
  await db.prepare('UPDATE people SET name=? WHERE id=?').bind(b.name,me.id).run();return json({name:b.name});
 }
 if(path!=='link'||me.kind!=='microsoft'||typeof b.session!=='string'||!/^[a-f0-9]{64}$/.test(b.session))return json({error:'Select your verified Minecraft account and sign into Unbox to link.'},403);
 const target=await db.prepare("SELECT p.id FROM people p JOIN account_sessions s ON s.person_id=p.id WHERE s.token_hash=? AND s.expires>? AND p.kind='unbox'").bind(await digest(b.session),now).first();
 if(!target)return json({error:'Sign in to your Unbox account again.'},401);
 const prior=await db.prepare('SELECT * FROM unbox_microsoft_links WHERE person_id=? OR microsoft_uuid=?').bind(target.id,me.uuid).all();
 if(prior.results.length)return prior.results.length===1&&prior.results[0].person_id===target.id&&prior.results[0].microsoft_uuid===me.uuid?json({ok:true}):json({error:'One of these accounts is already linked.'},409);
 const from=me.sourceId||me.id,to=target.id;
 // Resolve old and new friendships to the same canonical person. Preserve an acceptance
 // if either existing edge was accepted, including requests stored in reverse order.
 try{await db.batch([
  db.prepare('INSERT INTO unbox_microsoft_links(person_id,microsoft_uuid,microsoft_person_id) VALUES(?,?,?)').bind(to,me.uuid,from),
  db.prepare('INSERT OR IGNORE INTO wardrobe_equipment(owner,cape) SELECT ?,cape FROM wardrobe_equipment WHERE owner=?').bind(to,from),
  db.prepare("INSERT OR IGNORE INTO wardrobe_items(owner,id,kind,name,model,width,height,preview,atlas,created) SELECT ?,id,kind,name,model,width,height,preview,atlas,created FROM wardrobe_items WHERE owner=? AND (id NOT LIKE 'worn:%' OR id=(SELECT cape FROM wardrobe_equipment WHERE owner=?))").bind(to,from,to),
  db.prepare('DELETE FROM wardrobe_items WHERE owner=?').bind(from),
  db.prepare('DELETE FROM wardrobe_equipment WHERE owner=?').bind(from),
  ...mergeSocial(db,from,to),
 ])}catch(err){if(/constraint/i.test(String(err.cause||err)))return json({error:'Account link conflicts with an existing identity or record.'},409);throw err}
 return json({ok:true});
}
export async function cleanupAccounts(db,now){await db.batch([db.prepare('DELETE FROM account_sessions WHERE expires<=?').bind(now),db.prepare('DELETE FROM account_limits WHERE expires<=?').bind(now)])}
