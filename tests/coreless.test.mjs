import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {database} from './social-database.mjs';
import {sharedWorlds} from '../cloudflare/shared-worlds.mjs';

test('a saved Coreless address follows the current authorized host without a TCP relay',async()=>{
 const db=database(),owner=randomUUID(),guest=randomUUID(),device=randomUUID(),second=randomUUID();
 const world=randomUUID(),environment='c'.repeat(64),now=Date.now();
 const command=(op,b={},who=owner,kind='unbox')=>sharedWorlds(new Request('https://example.invalid',{method:'POST'}),
  {DB:db,PROFILE_MODS:{}},'/v1/shared-worlds/'+op,{world,device,environment,...b},{kind,id:who,uuid:who.replaceAll('-','')},now);
 await command('create',{name:'Shared',pack:null});
 assert.equal((await command('enable-address')).status,409);
 db.sql.prepare("UPDATE shared_worlds SET phase='sleep',head=?,host=NULL,device=NULL WHERE id=?").run(randomUUID(),world);
 const address=world+'.coreless.invalid:25565';
 assert.equal((await (await command('enable-address')).json()).address,address);
 assert.equal((await (await command('enable-address')).json()).address,address);
 assert.equal((await command('resolve-address',{},guest,'microsoft')).status,403);
 const short=(await (await command('enable-address',{addressFormat:2})).json()).address;
 assert.equal(short,'w1.coreless.localhost:25565');
 assert.equal((await command('resolve-address',{world:null,number:1},guest,'microsoft')).status,403);
 db.sql.prepare('INSERT INTO shared_world_members VALUES(?,?,1)').run(world,guest);
 assert.equal((await command('resolve-address',{},guest,'local')).status,403);
 assert.equal((await command('enable-address',{},guest)).status,403);
 assert.equal((await (await command('resolve-address',{},guest,'microsoft')).json()).phase,'sleep');
 assert.equal((await (await command('resolve-address',{world:null,number:1,addressFormat:2},guest,'microsoft')).json()).world,world);
 for(const [who,dev] of [[owner,device],[guest,second]]){
  const presence=await (await command('presence',{device:dev,willing:true},who)).json();
  assert.equal(presence.host,who);assert.equal(presence.address,address);
  const room=randomUUID();
  assert.equal((await command('route',{device:dev,epoch:presence.epoch,room},who)).status,200);
  const row=(await (await command('list',{},guest,'microsoft')).json()).worlds[0];
  assert.equal(row.route.room,room);assert.equal(row.address,address);
  assert.equal((await (await command('resolve-address',{},guest,'microsoft')).json()).phase,'open');
  assert.equal((await command('abort',{device:dev,epoch:presence.epoch},who)).status,200);
 }
 db.sql.prepare('DELETE FROM shared_world_members WHERE world=? AND person=?').run(world,guest);
 assert.equal((await command('resolve-address',{},guest,'microsoft')).status,403);
});
