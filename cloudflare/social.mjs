import {sharedWorlds} from './shared-worlds.mjs';
import {wardrobe,equippedCape} from './wardrobe.mjs';
import {partyRoute} from './party.mjs';
import {profileBlobs} from './profile-blobs.mjs';
import {messaging} from './messaging.mjs';
import {connectionFeedback} from './connection-feedback.mjs';
import {exchange,transportVersion} from './transport.mjs';
import {platformRoute,ownership,equippedLogos} from './platform.mjs';
import {accountRoute,manageAccount,signedInPerson,cleanupAccounts} from './accounts.mjs';
import {verifyPlayerProof} from './player-proof.mjs';
const reply=(b,s=200)=>Response.json(b,{status:s,headers:{'Cache-Control':'no-store'}});
export const hash=async s=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)))].map(x=>x.toString(16).padStart(2,'0')).join('');
const uuid=s=>typeof s==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(s);
async function body(request){
 const reader=request.body?.getReader();if(!reader)return {};
 const path=new URL(request.url).pathname;
 const limit=['/v1/wardrobe/save','/v1/wardrobe/wear'].includes(path)?710000:['/v1/mail/send','/v1/profiles/save','/v1/shared-worlds/create'].includes(path)?400000:98304;
 let size=0,parts=[];
 while(true){const {done,value}=await reader.read();if(done)break;if((size+=value.length)>limit){await reader.cancel();throw Error('Request too large')}parts.push(value)}
 const bytes=new Uint8Array(size);let offset=0;for(const piece of parts){bytes.set(piece,offset);offset+=piece.length}
 return JSON.parse(new TextDecoder().decode(bytes));
}
function profile(b){if(!/^[A-Za-z0-9_]{1,16}$/.test(b.name||'')||!['microsoft','local','unbox'].includes(b.kind)||!(/^[a-f0-9]{32}$/.test(b.uuid||'')||b.uuid===''))throw Error('Invalid player profile');if(b.face&&!/^data:image\/png;base64,[A-Za-z0-9+/=]{1,4096}$/.test(b.face))throw Error('Invalid face');return [b.name,b.uuid,b.kind,b.face||null]}
async function activeBadges(db,players,now){
 if(players===undefined||players===null)return [];
 if(!Array.isArray(players)||players.length>2048)return null;
 const ids=[...new Set(players.map(id=>typeof id==='string'?id.toLowerCase().replaceAll('-',''):'').filter(id=>/^[a-f0-9]{32}$/.test(id)))],found=[];
 for(let offset=0;offset<ids.length;offset+=80){const chunk=ids.slice(offset,offset+80),marks=chunk.map(()=>'?').join(',');const rows=await db.prepare(`SELECT uuid FROM people WHERE kind='microsoft' AND seen>? AND state IN ('Playing','Hosting') AND uuid IN (${marks})`).bind(now-90000,...chunk).all();for(const row of rows.results)found.push(row.uuid)}
 return [...new Set(found)].sort();
}
export function room(b){if(!b||!uuid(b.id)||typeof b.name!=='string'||b.name.length>80||!Number.isInteger(b.port)||b.port<1||b.port>65535||!Number.isInteger(b.probePort)||b.probePort<1||b.probePort>65535||!/^[a-f0-9]{64}$/.test(b.probeToken||''))throw Error('Invalid world invitation');if(!Array.isArray(b.lan)||b.lan.length>8||!b.lan.every(ip=>/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)&&ip.split('.').every(x=>+x<256)&&(ip.startsWith('10.')||ip.startsWith('192.168.')||(/^172\.(1[6-9]|2\d|3[01])\./.test(ip)))))throw Error('Invalid LAN addresses');if(b.relay&&!/^[a-z0-9.-]{1,200}\.e4mc\.link$/.test(b.relay))throw Error('Invalid relay');if(b.loader!==undefined&&!(b.minecraft==='1.8.9'?['forge']:b.minecraft==='1.20.1'?['fabric','forge','neoforge']:['26.1','26.1.2','26.3','1.21.11'].includes(b.minecraft)?['fabric','neoforge']:[]).includes(b.loader))throw Error('Unsupported world environment');return {...(b.channel==='beta'?{channel:'beta'}:{}),...(b.network===transportVersion?{network:transportVersion}:{}),...(b.loader?{loader:b.loader,minecraft:b.minecraft}:{}),id:b.id,name:b.name,port:b.port,probePort:b.probePort,probeToken:b.probeToken,lan:b.lan,relay:b.relay||null,protocol:b.protocol===2?2:1}}
export default {
 async fetch(request,env){
  if(new URL(request.url).pathname==='/health')return reply({service:'unbox-friends',coreless:1,launcherParty:1,messaging:1,profileSharing:1,configured:!!env.DB,version:2,accountAuth:"minecraft+unbox",unboxAccounts:2,emailVerification:false});
  if(!env.DB)return reply({error:'Friends service is not connected'},503);
  const cape=/^\/v1\/equipped-capes\/([a-f0-9]{32})$/.exec(new URL(request.url).pathname);
  if(cape&&request.method==='GET')return equippedCape(env.DB,cape[1],request);
  try{
   const path=new URL(request.url).pathname;const b=(path.startsWith('/v1/profile-blobs/')||path.startsWith('/v1/shared-worlds/block/'))&&request.method==='PUT'?{}:await body(request);if(path.startsWith('/v1/accounts/')&&request.method==='POST'){const r=await accountRoute(path,b,request,env);if(r)return r;}if(path==='/admin'||path==='/v1/news'||path.startsWith('/v1/admin/')){const response=await platformRoute(request,env,path,b);if(response)return response;}const token=request.headers.get('Authorization')?.replace(/^Bearer /,'')||'';if(!/^[a-f0-9]{64}$/.test(token))return reply({error:'Unauthorized'},401);
   const tokenHash=await hash(token);const db=env.DB,now=Date.now();
   if(path==='/v1/challenge'&&request.method==='POST'){
    if(!uuid(b.id))return reply({error:'Invalid identity'},400);const total=await db.prepare('SELECT COUNT(*) AS n FROM challenges').first();if(total.n>=2000)return reply({error:'Verification capacity reached. Try later.'},429);const nonce=crypto.randomUUID().replaceAll('-','');await db.prepare('INSERT INTO challenges(id,token_hash,nonce,expires) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET token_hash=excluded.token_hash,nonce=excluded.nonce,expires=excluded.expires').bind(b.id,tokenHash,nonce,now+120000).run();return reply({challenge:nonce,verification:"player-certificate-v2"});
   }
   if(path==='/v1/register'&&request.method==='POST'){
    if(!uuid(b.id)||!['microsoft','local'].includes(b.kind))return reply({error:'Invalid identity'},400);const values=profile(b);if(b.kind==='local'){values[0]='OfflinePlayer';values[3]=null;}
    const existing=await db.prepare('SELECT token_hash FROM people WHERE id=?').bind(b.id).first();if(existing)return existing.token_hash===tokenHash?reply({id:b.id}):reply({error:'Identity already exists'},409);
    if(b.kind==='local'&&(!/^[a-f0-9]{32}$/.test(b.uuid)||await db.prepare("SELECT 1 FROM people WHERE uuid=? AND kind IN ('microsoft','local') UNION SELECT 1 FROM player_accounts WHERE uuid=? UNION SELECT 1 FROM unbox_accounts a JOIN people p ON p.id=a.person_id WHERE p.uuid=? LIMIT 1").bind(b.uuid,b.uuid,b.uuid).first()))return reply({error:'Local identity is already in use'},409);
    if(b.kind==='microsoft'){
     const c=await db.prepare('SELECT nonce FROM challenges WHERE id=? AND token_hash=? AND expires>?').bind(b.id,tokenHash,now).first();if(!c)return reply({error:'Account verification expired'},401);
     if(b.proof){
      if(!await verifyPlayerProof(b.proof,{id:b.id,tokenHash,nonce:c.nonce,uuid:b.uuid,now}))return reply({error:'Minecraft player proof was not verified'},401);
     }else{
     const check=await fetch('https://sessionserver.mojang.com/session/minecraft/hasJoined?'+new URLSearchParams({username:b.name,serverId:c.nonce}),{redirect:'manual'});if(check.status===204)return reply({error:'Minecraft session was not verified'},401);if(!check.ok)return reply({error:'Update Unbox to use player certificate verification. Mojang is rejecting cloud session checks.'},503);const p=await check.json();if(p.id!==b.uuid)return reply({error:'Minecraft account does not match'},401);
     }
    }
    if(b.kind==='microsoft'){
     await db.prepare("INSERT OR IGNORE INTO player_accounts(uuid,created) VALUES(?,?)").bind(b.uuid,now).run();
     const canonical=await db.prepare("SELECT id FROM people WHERE kind='microsoft' AND uuid=? ORDER BY seen DESC LIMIT 1").bind(b.uuid).first();
     if(canonical){await db.batch([db.prepare('INSERT INTO account_devices VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET token_hash=excluded.token_hash,created=excluded.created WHERE account_devices.person_id=excluded.person_id').bind(b.id,canonical.id,tokenHash,now),db.prepare('DELETE FROM challenges WHERE id=?').bind(b.id)]);return reply({id:canonical.id},201);}
    }
    const count=await db.prepare('SELECT COUNT(*) AS n FROM people').first();if(count.n>=2000)return reply({error:'Free service registration limit reached'},503);
    await db.prepare('INSERT INTO people(id,code,token_hash,name,uuid,kind,face,seen) VALUES(?,?,?,?,?,?,?,?)').bind(b.id,b.id.replaceAll('-','').slice(0,12).toUpperCase(),tokenHash,...values,now).run();if(b.kind==='microsoft')await db.prepare('DELETE FROM challenges WHERE id=?').bind(b.id).run();return reply({id:b.id},201);
   }
   const me=await signedInPerson(db,tokenHash,now);if(!me)return reply({error:'Sign in to Unbox friends again'},401);
   if(me.kind==='microsoft'||me.microsoftUuid){
    const assetUuid=me.microsoftUuid||me.uuid;
    await db.prepare('INSERT OR IGNORE INTO player_accounts(uuid,created) VALUES(?,?)').bind(assetUuid,now).run();
    const state=await db.prepare('SELECT status FROM player_accounts WHERE uuid=?').bind(assetUuid).first();
    if(state?.status==='suspended')return reply({error:'This platform account is suspended'},403);
   }
   if(path.startsWith('/v1/wardrobe/')&&request.method==='POST')return await wardrobe(db,me,path.slice('/v1/wardrobe/'.length),b);
   if(path.startsWith('/v1/accounts/v2/')&&request.method==='POST')return await manageAccount(db,path.slice('/v1/accounts/v2/'.length),me,b,tokenHash,now);
   if(path==='/v1/connection-feedback')return await connectionFeedback(request,db,me,b,now);
   if(path.startsWith('/v1/assets'))return await platformRoute(request,env,path,b,me);
   if(path.startsWith('/v1/shared-worlds/'))return await sharedWorlds(request,env,path,b,me,now);
   const blob=await profileBlobs(request,env,db,me,b);if(blob)return blob;
   const mutual=async id=>!!await db.prepare('SELECT 1 FROM friendships WHERE accepted=1 AND ((sender=? AND receiver=?) OR (sender=? AND receiver=?))').bind(me.id,id,id,me.id).first();
   const inviteAllowed=async(sender,receiver,roomId)=>{
    const shared=await db.prepare("SELECT EXISTS(SELECT 1 FROM shared_world_members m WHERE m.world=w.id AND m.person=?) permitted FROM shared_worlds w WHERE w.host=? AND w.phase='open' AND w.until_ms>? AND json_extract(w.route,'$.room')=? LIMIT 1").bind(receiver,sender,now,roomId).first();
    return shared?!!shared.permitted:mutual(sender===me.id?receiver:sender);
   };
   if(path.startsWith('/v1/party/') && request.method==='POST')return await partyRoute(path,db,me,b,now);
   const mail=await messaging(request,db,me,b,now,mutual);if(mail)return mail;
   if(path==='/v1/invites'&&request.method==='POST'){
    const invites=await db.prepare('SELECT i.*,p.name AS senderName FROM invites i JOIN people p ON p.id=i.sender WHERE (i.receiver=? OR i.sender=?) AND i.expires>? ORDER BY i.expires DESC LIMIT 100').bind(me.id,me.id,now).all();
    return reply({transport:transportVersion,invites:invites.results.map(i=>({...i,room:JSON.parse(i.room)}))});
   }
   if(path==='/v1/sync'&&request.method==='POST'){
    const values=profile(b);if(me.kind==='local'){values[0]='OfflinePlayer';values[3]=null;}if(b.uuid!==me.uuid||b.kind!==me.kind)return reply({error:'Account identity changed'},403);const state=['Launcher','Playing','Hosting'].includes(b.state)?b.state:'Launcher';
    if(me.accountId&&me.microsoftUuid){
     await db.batch([db.prepare('UPDATE people SET seen=?,state=?,face=? WHERE id=?').bind(now,state,values[3],me.id),db.prepare('UPDATE unbox_microsoft_links SET active_microsoft=? WHERE person_id=?').bind(+(me.kind==='microsoft'),me.id)]);
    }else await db.prepare('UPDATE people SET name=?,face=?,seen=?,state=? WHERE id=?').bind(me.kind==='unbox'?me.name:values[0],values[3],now,state,me.id).run();
    const badges=await activeBadges(db,b.players,now);if(badges===null)return reply({error:'Invalid player list'},400);
    const friends=await db.prepare('SELECT p.id,p.code,coalesce(ms.name,p.name) name,coalesce(ms.uuid,p.uuid) uuid,coalesce(ms.kind,p.kind) kind,p.face,p.seen,p.state,f.sender,f.accepted FROM friendships f JOIN people p ON p.id=CASE WHEN f.sender=? THEN f.receiver ELSE f.sender END LEFT JOIN unbox_microsoft_links ml ON ml.person_id=p.id AND ml.active_microsoft=1 LEFT JOIN people ms ON ms.id=ml.microsoft_person_id WHERE f.sender=? OR f.receiver=? ORDER BY p.seen DESC LIMIT 100').bind(me.id,me.id,me.id).all();
    const invites=await db.prepare('SELECT i.*,p.name AS senderName FROM invites i JOIN people p ON p.id=i.sender WHERE (i.receiver=? OR i.sender=?) AND i.expires>? ORDER BY i.expires DESC LIMIT 100').bind(me.id,me.id,now).all();
    const logos=await equippedLogos(db,[me.uuid,...badges,...friends.results.filter(f=>f.kind==='microsoft').map(f=>f.uuid)],now);
    const playerLogos=Object.fromEntries([me.uuid,...badges].filter(id=>logos[id]).map(id=>[id,logos[id]]));
    const corelessWorlds=b.coreless===1&&me.kind!=='local'?(await db.prepare(
     "SELECT DISTINCT w.id,n.number,w.opened IS NULL starting, CASE WHEN w.phase='open' AND w.until_ms<=? THEN CASE WHEN w.opened IS NULL THEN 'sleep' ELSE 'recovery' END ELSE w.phase END phase FROM shared_world_members m JOIN coreless_worlds c ON c.world=m.world JOIN shared_worlds w ON w.id=c.world LEFT JOIN coreless_addresses n ON n.world=w.id WHERE m.person IN (?,?)"
    ).bind(now,me.id,me.sourceId||me.id).all()).results:undefined;
    return reply({corelessWorlds,protocol:2,inviteClaims:true,invitePolling:true,transport:transportVersion,self:me,playerLogos,assets:me.kind==='microsoft'||me.microsoftUuid?await ownership(db,me.microsoftUuid||me.uuid,now):{items:[],features:[],equipment:[]},badges,friends:friends.results.map(f=>({...f,kind:f.kind==='unbox'&&b.accountProtocol!==2?'local':f.kind,logo:f.kind==='microsoft'?logos[f.uuid]||null:null,online:now-f.seen<90000,direction:f.sender===me.id?'outgoing':'incoming'})),invites:invites.results.map(i=>({...i,room:JSON.parse(i.room)}))});
   }
   if(path==='/v1/friends/request'&&request.method==='POST'){
    if(!/^[A-F0-9]{12}$/.test(b.code||''))return reply({error:'Enter the 12-character friend code'},400);
    const peer=await db.prepare('SELECT coalesce(l.person_id,p.id) id FROM people p LEFT JOIN unbox_microsoft_links l ON l.microsoft_person_id=p.id WHERE p.code=?').bind(b.code).first();if(!peer||peer.id===me.id)return reply({error:peer?'This is your own code':'Friend code not found'},400);
    const count=await db.prepare('SELECT COUNT(*) AS n FROM friendships WHERE sender=? OR receiver=?').bind(me.id,me.id).first();if(count.n>=100)return reply({error:'Friend list is full'},409);
    const capacity=await db.prepare('SELECT COUNT(*) AS n FROM friendships WHERE sender=? OR receiver=?').bind(peer.id,peer.id).first();if(capacity.n>=100)return reply({error:'This friend list is full'},409);
    const reverse=await db.prepare('SELECT accepted FROM friendships WHERE sender=? AND receiver=?').bind(peer.id,me.id).first();if(reverse)return reply({error:'A request from this player already exists. Accept it in your list.'},409);
    await db.prepare('INSERT OR IGNORE INTO friendships(sender,receiver,created) VALUES(?,?,?)').bind(me.id,peer.id,now).run();return reply({ok:true});
   }
   if(path==='/v1/friends/accept'&&request.method==='POST'){
    await db.prepare('UPDATE friendships SET accepted=1 WHERE sender=? AND receiver=?').bind(b.id,me.id).run();return reply({ok:true});
   }
   if(path==='/v1/friends/remove'&&request.method==='POST'){
    await db.batch([db.prepare('DELETE FROM friendships WHERE (sender=? AND receiver=?) OR (sender=? AND receiver=?)').bind(me.id,b.id,b.id,me.id),db.prepare('DELETE FROM invites WHERE (sender=? AND receiver=?) OR (sender=? AND receiver=?)').bind(me.id,b.id,b.id,me.id)]);return reply({ok:true});
   }
   if(path==='/v1/invites/send'&&request.method==='POST'){
    const r=room(b.room);
    if(!await inviteAllowed(me.id,b.id,r.id))return reply({error:'Only approved friends or world members can be invited'},403);
    const sender=await db.prepare('SELECT kind FROM people WHERE id=?').bind(me.id).first();const peer=await db.prepare('SELECT kind FROM people WHERE id=?').bind(b.id).first();if(!['microsoft','local','unbox'].includes(sender.kind)||!['microsoft','local','unbox'].includes(peer.kind))return reply({error:'Choose Microsoft or local play'},400);if(r.protocol!==2||!/^[a-f0-9]{64}$/.test(b.joinSecret||''))return reply({error:'Update Unbox to use verified private invitations'},400);
    // Resending an active grant must not erase a negotiation or a pending relay request.
    // All three statements run in one transaction, including concurrent resend requests.
    // A dismissed/recreated invitation must not outlive the reused host grant. Legacy hosts omit this field.
    if(b.grantExpires!=null&&(!Number.isSafeInteger(b.grantExpires)||b.grantExpires<=now))return reply({error:"Invitation grant expired"},400);
    const expires=b.grantExpires==null?now+300000:Math.min(now+300000,b.grantExpires);
    r.grantUntil=Math.min(now+900000,b.grantExpires??expires);
    await db.batch([
     db.prepare("DELETE FROM invites WHERE sender=? AND receiver=? AND (expires<=? OR join_secret IS NOT ? OR json_extract(room,'$.id') IS NOT ?)").bind(me.id,b.id,now,b.joinSecret,r.id),
     db.prepare("UPDATE invites SET room=json_set(?, '$.transport',json_extract(room,'$.transport')) WHERE sender=? AND receiver=?").bind(JSON.stringify(r),me.id,b.id),
     db.prepare('INSERT INTO invites(id,sender,receiver,room,expires,join_secret) SELECT ?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM invites WHERE sender=? AND receiver=?)').bind(crypto.randomUUID(),me.id,b.id,JSON.stringify(r),expires,b.joinSecret,me.id,b.id)
    ]);return reply({ok:true});
   }
   if(path==='/v1/invites/claim'&&request.method==='POST'){
    const invite=await db.prepare("SELECT sender,json_extract(room,'$.id') AS roomId FROM invites WHERE id=? AND receiver=? AND expires>?").bind(b.id,me.id,now).first();
    if(!invite||!await inviteAllowed(invite.sender,me.id,invite.roomId))return reply({error:'Invitation expired'},404);
    const row=await db.prepare("UPDATE invites SET expires=max(expires,min(?,coalesce(json_extract(room,'$.grantUntil'),expires))) WHERE id=? AND receiver=? AND expires>? RETURNING expires").bind(now+600000,b.id,me.id,now).first();
    return row?reply(row):reply({error:'Invitation expired'},404);
   }
   if(path==='/v1/invites/transport'&&request.method==='POST'){const result=await exchange(db,me,b,now,inviteAllowed);const {status=200,...value}=result;return reply(value,status);}
   if(path==='/v1/invites/relay'&&request.method==='POST'){
    const i=await db.prepare("SELECT sender,json_extract(room,'$.id') AS roomId FROM invites WHERE id=? AND receiver=? AND expires>?").bind(b.id,me.id,now).first();if(!i||!await inviteAllowed(i.sender,me.id,i.roomId))return reply({error:'Invitation expired'},404);
    await db.prepare('UPDATE invites SET relay_requested=1 WHERE id=?').bind(b.id).run();return reply({ok:true});
   }
   if(path==='/v1/room'&&request.method==='POST'){
    if(!b.room){await db.prepare('DELETE FROM invites WHERE sender=?').bind(me.id).run();return reply({ok:true})}const r=room(b.room);await db.prepare("UPDATE invites SET room=json_set(?, '$.transport',json_extract(room,'$.transport'),'$.grantUntil',json_extract(room,'$.grantUntil')) WHERE sender=? AND expires>? AND json_extract(room,'$.id')=?").bind(JSON.stringify(r),me.id,now,r.id).run();return reply({ok:true});
   }
   if(path==='/v1/invites/dismiss'&&request.method==='POST'){await db.prepare('DELETE FROM invites WHERE id=? AND receiver=?').bind(b.id,me.id).run();return reply({ok:true});}
   return reply({error:'Not found'},404);
  }catch(e){return reply({error:e instanceof SyntaxError?'Invalid request':/^(Invalid|Request)/.test(e.message)?e.message:'Friends service unavailable; retry shortly'},400)}
 },
 async scheduled(event,env){if(env.DB){await env.DB.prepare('DELETE FROM connection_feedback WHERE received_at<?').bind(Date.now()-7*86400000).run();await cleanupAccounts(env.DB,Date.now());const cutoff=Date.now()-86400000;await env.DB.batch([env.DB.prepare("DELETE FROM friendships WHERE sender IN (SELECT id FROM people WHERE kind='local' AND seen<?) OR receiver IN (SELECT id FROM people WHERE kind='local' AND seen<?)").bind(cutoff,cutoff),env.DB.prepare("DELETE FROM invites WHERE sender IN (SELECT id FROM people WHERE kind='local' AND seen<?) OR receiver IN (SELECT id FROM people WHERE kind='local' AND seen<?)").bind(cutoff,cutoff),env.DB.prepare("DELETE FROM people WHERE kind='local' AND seen<?").bind(cutoff),env.DB.prepare('DELETE FROM account_devices WHERE created<?').bind(Date.now()-30*86400000)]);await env.DB.batch([env.DB.prepare('DELETE FROM invites WHERE expires<=?').bind(Date.now()),env.DB.prepare('DELETE FROM challenges WHERE expires<=?').bind(Date.now())]);}}
};
