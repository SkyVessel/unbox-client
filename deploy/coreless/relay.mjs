// Each allocated port follows one world across host changes.
import net from 'node:net';
import {pathToFileURL} from 'node:url';

function varint(n) {
 const bytes=[];
 do { let next=n&127; n>>>=7; if(n)next|=128; bytes.push(next); } while(n);
 return Buffer.from(bytes);
}
function integer(buf,index) {
 let n=0;
 for(let shift=0;shift<35;shift+=7) {
  if(index===buf.length)return null;
  const byte=buf[index++]; n+=(byte&127)*2**shift;
  if(!(byte&128))return [n,index];
 }
 throw Error('Invalid VarInt');
}
const packet=buf=>Buffer.concat([varint(buf.length),buf]);
function parseHandshake(buf) {
 let offset=0;
 const take=()=>{const parsed=integer(buf,offset);if(!parsed)throw Error('Incomplete handshake');offset=parsed[1];return parsed[0]};
 if(take()!==0)throw Error('Expected handshake');
 const version=take(),len=take();
 if(len>1024||offset+len+2>=buf.length)throw Error('Invalid destination');
 const original=buf.subarray(offset,offset+len).toString();offset+=len+2;
 const state=take();
 if(offset!==buf.length||![1,2,3].includes(state))throw Error('Invalid handshake state');
 return {version,state,suffix:original.includes('\0')?original.slice(original.indexOf('\0')):''};
}
function routedHandshake({version,state,suffix},target) {
 const host=Buffer.from(target+suffix);
 return packet(Buffer.concat([Buffer.from([0]),varint(version),varint(host.length),host,Buffer.from([0x63,0xdd,state])]));
}
function status(client,hello,route,initial) {
 let pending=Buffer.alloc(0),answered=false;
 function respond(chunk) {
  pending=Buffer.concat([pending,chunk]);
  if(!answered&&pending.length>=2){
   if(pending[0]!==1||pending[1]!==0){client.destroy();return}
   const info=Buffer.from(JSON.stringify({version:{name:'Coreless',protocol:hello.version},players:{online:0,max:0},
    description:{text:route.phase==='open'?'Coreless · In session':route.phase==='sleep'?'Coreless · Ready to wake':'Coreless · Waiting for recovery'}}));
   client.write(packet(Buffer.concat([Buffer.from([0]),varint(info.length),info])));
   answered=true;pending=pending.subarray(2);
  }
  if(pending.length>=10){
   if(pending[0]===9&&pending[1]===1)client.end(pending.subarray(0,10));else client.destroy();
  }
 }
 client.on('data',respond);client.on('end',()=>client.end());respond(initial);client.resume();
}
export function gateway(resolve,dial=host=>net.connect(25565,host)) {
 return net.createServer({allowHalfOpen:true},client=>{
  let pending=Buffer.alloc(0),upstream;
  client.setTimeout(10000,()=>client.destroy());client.on('error',()=>client.destroy());
  client.on('close',()=>upstream?.destroy());
  async function first(chunk) {
   try {
    pending=Buffer.concat([pending,chunk]);const frame=integer(pending,0);
    if(!frame)return;
    if(frame[0]>2048)throw Error('Handshake too long');
    const end=frame[0]+frame[1];if(pending.length<end)return;
    client.pause();client.off('data',first);
    const hello=parseHandshake(pending.subarray(frame[1],end)),route=await resolve(client.localPort);
    if(client.destroyed)return;
    if(!route)throw Error('Unknown world');
    if(hello.state===1&&!route.target){status(client,hello,route,pending.subarray(end));return}
    if(!/^([a-z0-9-]+\.)+e4mc\.link$/.test(route.target))throw Error('World offline');
    upstream=dial(route.target);
    upstream.on('error',()=>client.destroy());upstream.on('close',hadError=>{if(hadError)client.destroy();else client.end()});
    upstream.once('connect',()=>{
     client.setTimeout(0);
     upstream.write(routedHandshake(hello,route.target));
     if(pending.length>end)upstream.write(pending.subarray(end));
     pending=Buffer.alloc(0);client.pipe(upstream);upstream.pipe(client);client.resume();
    });
   } catch {client.destroy()}
  }
  client.on('data',first);
 });
}
if(import.meta.url===pathToFileURL(process.argv[1]||'').href) {
 const {CORELESS_COORDINATOR:origin,CORELESS_RELAY_KEY:key}=process.env;
 const first=Number(process.env.CORELESS_FIRST_PORT||30000),last=Number(process.env.CORELESS_LAST_PORT||30999);
 if(!key||!origin||!Number.isInteger(first)||!Number.isInteger(last)||first<1024||last<first||last>65535)
  throw Error('Configure coordinator, relay key and port range');
 const url=new URL(origin);
 if(url.protocol!=='https:'&&!['localhost','127.0.0.1','[::1]'].includes(url.hostname))throw Error('Use HTTPS for the coordinator');
 for(let port=first;port<=last;port++)gateway(async p=>{
  const response=await fetch(new URL('/v1/coreless-relay/'+p,url),{headers:{Authorization:'Bearer '+key},redirect:'error',signal:AbortSignal.timeout(5000)});
  return response.ok?response.json():null;
 }).listen(port,process.env.CORELESS_BIND||'0.0.0.0');
}
