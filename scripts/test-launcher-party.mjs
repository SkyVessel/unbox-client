// Independent launcher renderers, native WebRTC processes and authenticated Worker. Only disk IPC is stubbed.
import {chromium} from '@playwright/test';
import {spawn} from 'node:child_process';
import {createServer,createConnection} from 'node:net';
import {createSocket} from 'node:dgram';
import {once} from 'node:events';
import {mkdtempSync,writeFileSync,appendFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createInterface} from 'node:readline';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import {database} from '../tests/social-database.mjs';
import worker from '../cloudflare/social.mjs';
const db=database(),browser=await chromium.launch(),file=randomBytes(137456),hash=createHash('sha512').update(file).digest('hex');
const manifest={name:'Coast world',version:'26.3',loader:'fabric',mode:'client',channel:'beta',pin:null,files:[{kind:'Mods',name:'custom.jar',size:file.length,hash,managed:false}]};
const children=[];
const fixture=mkdtempSync(join(tmpdir(),'unbox-party-lan-')),gameLog=join(fixture,'launch.log');
writeFileSync(gameLog,'');
const game=createServer(sock=>sock.pipe(sock)),detector=createSocket({type:'udp4',reuseAddr:true});
game.listen(0,process.env.UNBOX_TEST_LAN_FAMILY==='6'?'::1':'127.0.0.1');await once(game,'listening');
detector.bind(4445,'127.0.0.1');await once(detector,'listening');
let endpoint=0,adverts=0;
detector.on('message',(msg,from)=>{const match=/^\[MOTD\]Unbox Party\[\/MOTD\]\[AD\](\d+)\[\/AD\]$/.exec(msg.toString());if(match&&from.address==='127.0.0.1'){endpoint=Number(match[1]);adverts++}});
async function waitUntil(check,ms){const end=Date.now()+ms;while(!check()){if(Date.now()>end)throw Error('LAN discovery timed out');await new Promise(r=>setTimeout(r,100));}}

let downloaded=Buffer.alloc(0),reads=0;
try{
 async function player(name){
  const id=randomUUID(),token=randomBytes(32).toString('hex');
  async function req(path,b){
   const r=await worker.fetch(new Request('https://party.test/v1/'+path,{method:'POST',headers:{Authorization:'Bearer '+token},body:JSON.stringify(b)}),{DB:db});const v=await r.json();if(!r.ok)throw Error(v.error);return v;
  }
  await req('register',{id,kind:'local',uuid:randomUUID().replaceAll('-',''),name});
  const page=await browser.newPage();
  const child=spawn('src-tauri/target/debug/examples/party-peer',{stdio:['pipe','pipe','inherit'],env:{...process.env,...(name==='PartyHost'?{UNBOX_TEST_GAME_LOG:gameLog,UNBOX_TEST_GAME_PID:String(process.pid)}:{})}});
  children.push(child);
  const pending=new Map();
  createInterface({input:child.stdout}).on('line',async line=>{
   const m=JSON.parse(line);
   if(m.event){await page.evaluate(v=>window.partyEvents.get(v.key)?.onmessage(v.event),m).catch(()=>{});return}
   const waiter=pending.get(m.id);if(!waiter)return;pending.delete(m.id);
   if(m.error)waiter.reject(Error(m.error));else waiter.resolve(m.value);
  });
  await page.exposeFunction('nativeParty',async(cmd,params)=>{
   if(cmd==='party_rtc'||cmd==='party_rtc_open'){
    if(cmd==='party_rtc_open')params.op='open';
    const id=randomUUID();
    return new Promise((resolve,reject)=>{pending.set(id,{resolve,reject});child.stdin.write(JSON.stringify({...params,id})+'\n')});
   }
   const {op,args}=params;
   if(op==='needed')return [hash];
   if(op==='offer')return manifest;
   if(op==='read'){reads++;assert.equal(args.hash,hash);return file.subarray(args.offset,args.offset+24576).toString('base64')}
   if(op==='offset')return downloaded.length;
   if(op==='append'){assert.equal(args.offset,downloaded.length);downloaded=Buffer.concat([downloaded,Buffer.from(args.data,'base64')]);return downloaded.length}
   if(op==='install'){assert.deepEqual(downloaded,file);return {id:'isolated',mode:'client'}}
   return req('party/'+op,args);
  });
  await page.addInitScript(()=>{
    window.partyEvents=new Map();
    window.__TAURI_INTERNALS__={transformCallback:()=>0,invoke:(cmd,params)=>{
     if(params.events){window.partyEvents.set(params.key,params.events);const {events,...rest}=params;return window.nativeParty(cmd,rest)}
     return window.nativeParty(cmd,params);
    }};
  });
  await page.route('**/party-test-fixture',r=>r.fulfill({contentType:'text/html',body:'<title>Party test</title>'}));
  await page.goto('http://127.0.0.1:1420/party-test-fixture');
  await page.evaluate(async()=>{const runtime=(await import('/@react-refresh')).default;runtime.injectIntoGlobalHook(window);window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>t=>t;window.__vite_plugin_react_preamble_installed__=true;const {PartySession}=await import('/src/Party.tsx');window.party=new PartySession(()=>{})});
  return page;
 }
 const a=await player('PartyHost'),b=await player('PartyGuest');
 const code=await a.evaluate(async()=>{party.select('source');await party.host();return party.state.code});
 await b.evaluate(code=>party.join(code),code);
 try{await b.waitForFunction(()=>party.state.manifest?.files.length===1,null,{timeout:40000})}
 catch(e){for(const p of [a,b])console.log(await p.evaluate(()=>({error:party.error,connected:party.state.connected,members:party.state.members.length,channels:[...party.peers.values()].map(p=>p.channel.readyState)})));throw e}
 assert.equal(reads,0);assert.equal(downloaded.length,0);
 assert.equal(await b.evaluate(()=>party.state.manifest.name),'Coast world');
 assert.deepEqual(await b.evaluate(()=>party.prepare(party.state.manifest)),{id:'isolated',mode:'client'});
 assert.ok(reads>1);assert.equal(adverts,0);
 appendFileSync(gameLog,'    <log4j:Message><![CDATA[Published LAN server on port '+game.address().port+']]></log4j:Message>\n');
 await waitUntil(()=>endpoint,14000);
 const client=createConnection(endpoint,'127.0.0.1'),echo=[];
 const timeout=setTimeout(()=>client.destroy(Error('LAN stream timed out')),18000);
 client.on('data',b=>echo.push(b));const finished=once(client,'end');
 client.end(file);await finished;clearTimeout(timeout);assert.deepEqual(Buffer.concat(echo),file);
 if(process.env.UNBOX_DETECTOR_CP){
  detector.close();const probe=spawn('java',['-cp',process.env.UNBOX_DETECTOR_CP,'PartyLanDiscoveryProbe'],{stdio:'inherit'});assert.equal((await once(probe,'exit'))[0],0);
 }
 // A LAN listener may disappear before the game's shutdown line is flushed.
 // A rejected channel must release the guest TCP socket immediately.
 const retiredPort=game.address().port;
 await new Promise(resolve=>game.close(resolve));
 const refused=createConnection(endpoint,'127.0.0.1');const refusedDone=once(refused,'close');
 const deadline=setTimeout(()=>refused.destroy(Error('Host rejection did not reach guest')),5000);
 try{await refusedDone}finally{clearTimeout(deadline)}
 appendFileSync(gameLog,'[Render thread/INFO]: Unpublishing integrated server (was on port '+retiredPort+')\n');
 await new Promise(r=>setTimeout(r,1700));
 const stale=createConnection(endpoint,'127.0.0.1');assert.equal((await once(stale,'error'))[0].code,'ECONNREFUSED');
 console.log('Published world discovered, full-duplex LAN traffic matched, closed world withdrawn.');
 await b.evaluate(()=>party.stop());await a.evaluate(()=>party.stop());
 console.log('Two real WebRTC peers: code join, metadata-only preview, chunked transfer after Launch, byte-for-byte verification.');
}finally{try{detector.close()}catch{}game.close();rmSync(fixture,{recursive:true,force:true});for(const c of children)c.stdin.end();await browser.close();db.sql.close()}
