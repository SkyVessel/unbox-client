// The service brokers WebRTC descriptions. File manifests and bytes travel between peers.
export async function partyRoute(path,db,me,b,now){
 if(!path.startsWith('/v1/party/'))return null;
 const reply=(v,status=200)=>Response.json(v,{status,headers:{'Cache-Control':'no-store'}});
 const op=path.slice(10),cutoff=now-120000;
 if(op==='host'){
  await db.batch([db.prepare('DELETE FROM launcher_party_peers WHERE touched<?').bind(cutoff),
   db.prepare('DELETE FROM launcher_parties WHERE touched<?').bind(cutoff)]);
  const code=crypto.randomUUID().replaceAll('-','').slice(0,16).toUpperCase();
  await db.prepare('INSERT INTO launcher_parties(code,host,touched) VALUES(?,?,?) ON CONFLICT(host) DO UPDATE SET touched=excluded.touched').bind(code,me.id,now).run();
  return reply(await db.prepare('SELECT code,host FROM launcher_parties WHERE host=?').bind(me.id).first());
 }
 const code=b.code;if(typeof code!=='string'||!/^[0-9A-F]{16}$/.test(code))return reply({error:'Invalid party code'},400);
 const room=await db.prepare('SELECT host FROM launcher_parties WHERE code=? AND touched>=?').bind(code,cutoff).first();
 if(!room)return reply({error:'Party closed or code expired'},404);
 const host=room.host===me.id;
 if(op==='join'){
  if(host||typeof b.offer!=='string'||b.offer.length>32768||!b.offer.startsWith('v=0'))return reply({error:'Invalid party offer'},400);
  const row=await db.prepare('INSERT INTO launcher_party_peers(code,guest,offer,touched) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM launcher_party_peers WHERE code=? AND guest=?) OR (SELECT count(*) FROM launcher_party_peers WHERE code=? AND touched>=?)<8 ON CONFLICT(code,guest) DO UPDATE SET offer=excluded.offer,answer=NULL,touched=excluded.touched RETURNING guest').bind(code,me.id,b.offer,now,code,me.id,code,cutoff).first();
  return row?reply({host:room.host}):reply({error:'Party is full'},409);
 }
 if(op==='leave'){
  if(host)await db.batch([db.prepare('DELETE FROM launcher_parties WHERE code=? AND host=?').bind(code,me.id),db.prepare('DELETE FROM launcher_party_peers WHERE code=?').bind(code)]);
  else await db.prepare('DELETE FROM launcher_party_peers WHERE code=? AND guest=?').bind(code,me.id).run();
  return reply({ok:true});
 }
 if(op==='answer'&&host&&typeof b.answer==='string'&&b.answer.length<=32768&&b.answer.startsWith('v=0')){
  await db.prepare('UPDATE launcher_party_peers SET answer=? WHERE code=? AND guest=? AND offer=? AND touched>=?').bind(b.answer,code,b.guest,b.offer,cutoff).run();
  return reply({ok:true});
 }
 if(op!=='poll')return reply({error:'Unknown party action'},400);
 // Polling for a new offer does not require a database write on every request.
 if(host)await db.prepare('UPDATE launcher_parties SET touched=? WHERE code=? AND touched<?').bind(now,code,now-45000).run();
 else {
  const member=await db.prepare('SELECT touched FROM launcher_party_peers WHERE code=? AND guest=? AND touched>=?').bind(code,me.id,cutoff).first();
  if(!member)return reply({error:'Rejoin the party'},403);
  if(member.touched<now-45000)await db.prepare('UPDATE launcher_party_peers SET touched=? WHERE code=? AND guest=?').bind(now,code,me.id).run();
 }
 const members=(await db.prepare('SELECT id,name,face FROM people WHERE id=? OR id IN (SELECT guest FROM launcher_party_peers WHERE code=? AND touched>=?)').bind(room.host,code,cutoff).all()).results;
 const peers=host?(await db.prepare('SELECT guest,offer FROM launcher_party_peers WHERE code=? AND touched>=?').bind(code,cutoff).all()).results:[];
 const answer=host?null:(await db.prepare('SELECT answer FROM launcher_party_peers WHERE code=? AND guest=?').bind(code,me.id).first())?.answer;
 return reply({...room,members,peers,answer});
}
