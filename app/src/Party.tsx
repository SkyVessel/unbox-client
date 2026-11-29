import {useEffect,useState} from 'react';
import {Box,Check,Copy,DoorOpen,Plus} from 'lucide-react';
import {call} from './bridge';
import {PartyConnection} from './PartyConnection';
import {SkinFace} from './SkinPreview';
import type {Profile,Account} from './model';

const api=<T,>(op:string,args:Record<string,unknown>={})=>call<T>('party',{op,args});
type FileRow={kind:'Mods'|'Packs'|'Shaders';name:string;hash:string;size:number;managed:boolean};
export type PartyProfile={name:string;version:string;loader:Profile['loader'];mode:string;channel:string;pin:string|null;files:FileRow[]};
type Person={id:string;name:string;face?:string};
type Poll={members:Person[];host:string;peers:{guest:string;offer:string}[];answer?:string};
type Peer={channel:PartyConnection;offer?:string;revision?:string;reading:boolean};
type Session={code:string;host:string;guest:boolean;members:Person[];manifest?:PartyProfile;connected:boolean};
const blank=():Session=>({code:'',host:'',guest:false,members:[],connected:false});
const safeManifest=(m:PartyProfile)=>m && typeof m.name==='string'&&typeof m.version==='string'&&Array.isArray(m.files)&&m.files.length<=512&&m.files.every(e=>['Mods','Packs','Shaders'].includes(e.kind)&&typeof e.name==='string'&&e.name.length<=180&&/^[a-f0-9]{128}$/.test(e.hash)&&Number.isSafeInteger(e.size)&&e.size>0&&e.size<=512*1024*1024);
export class PartySession {
 state=blank();error='';progress='';running=false;profile='';peers=new Map<string,Peer>();
 private leaving:Promise<unknown>=Promise.resolve();private epoch=0;private polling=false;private timer?:ReturnType<typeof setInterval>;private deadline?:ReturnType<typeof setTimeout>;private offered?:PartyProfile;private lastOffer=0;
 private pending?:{resolve:(data:string)=>void;reject:(e:Error)=>void;hash:string;offset:number};
 constructor(private render:()=>void){}
 private update(){this.render()}
 private fail(e:unknown){this.error=String(e).replace(/^Error: /,'');this.update()}
 private reset(){
  this.epoch++;clearTimeout(this.deadline);clearInterval(this.timer);this.timer=undefined;this.polling=false;
  this.pending?.reject(Error('Party connection closed'));this.pending=undefined;
  for(const p of this.peers.values())p.channel.close();this.peers.clear();this.offered=undefined;this.lastOffer=0;
  this.state=blank();this.error='';this.progress='';this.update();
 }
 stop(){const code=this.state.code;this.reset();if(code)this.leaving=api('leave',{code}).catch(()=>{})}
 select(id:string){if(this.profile===id)return;this.profile=id;this.offered=undefined;this.lastOffer=0;
  if(!this.state.guest)for(const p of this.peers.values()){p.revision='';if(p.channel?.readyState==='open')p.channel.send('{"t":"changed"}')}
 }
 async host(){
  this.stop();const seq=this.epoch;
  try{await this.leaving;if(seq!==this.epoch)return;const r=await api<{code:string;host:string}>('host');if(seq!==this.epoch)return;
   this.state={...blank(),...r,connected:true};this.startPolling(seq);
  }catch(e){if(seq===this.epoch){this.fail(e);this.deadline=setTimeout(()=>{if(seq===this.epoch)void this.host()},20000)}}
 }
 private startPolling(seq:number){this.update();void this.poll(seq);this.timer=setInterval(()=>void this.poll(seq),3500)}
 async join(raw:string){
  const code=raw.replace(/[\s-]/g,'').toUpperCase();if(!/^[0-9A-F]{16}$/.test(code)){this.fail('Enter a 16-character party code.');return}
  if(code===this.state.code&&(!this.state.guest||this.state.connected)){this.fail('You are already in this party.');return}
  this.stop();const seq=this.epoch;this.state={...blank(),guest:true,code};this.update();
  try{await this.leaving;if(seq!==this.epoch)return;const p=this.peer('host');this.wire(p,true,seq);
   const offer=await p.channel.open();if(seq!==this.epoch)return;
   const r=await api<{host:string}>('join',{code,offer});if(seq!==this.epoch)return;
   this.state.host=r.host;this.startPolling(seq);this.deadline=setTimeout(()=>{if(seq===this.epoch&&!this.state.connected)this.fail('Could not establish a direct connection. Rejoin using the party code.')},35000);
  }catch(e){if(seq===this.epoch)this.fail(e)}
 }
 private peer(key:string){const p:Peer={channel:new PartyConnection(),reading:false};this.peers.set(key,p);return p}
 private wire(p:Peer,guest:boolean,epoch:number){
  const ch=p.channel;let incoming:PartyProfile|undefined;
  ch.onopen=()=>{if(this.epoch!==epoch)return;if(guest){this.state.connected=true;clearTimeout(this.deadline)}else this.lastOffer=0;this.error='';this.update();void this.poll(epoch)};
  ch.onclose=()=>{if(this.epoch!==epoch)return;if(guest){this.pending?.reject(Error('Connection lost. Rejoin to resume.'));this.pending=undefined;this.state.connected=false;this.fail('Connection closed. Rejoin the party to resume.')}};
  ch.onmessage=async event=>{
   if(this.epoch!==epoch)return;
   try{if(typeof event.data!=='string'||event.data.length>65000)throw Error('Invalid party packet');
    const msg=JSON.parse(event.data);
    if(!guest){
     if(msg.t!=='get'||p.reading||!this.offered?.files.some(e=>!e.managed&&e.hash===msg.hash))return;
     p.reading=true;try{const data=await api<string>('read',{hash:msg.hash,offset:msg.offset});if(ch.readyState==='open')ch.send(JSON.stringify({t:'data',hash:msg.hash,offset:msg.offset,data}))}
     catch{if(ch.readyState==='open')ch.send('{"t":"failed"}')}finally{p.reading=false}return;
    }
    if(msg.t==='changed'){this.state.manifest=undefined;this.update()}
    else if(msg.t==='begin'){incoming={...msg.profile,files:[]}}
    else if(msg.t==='files'&&incoming&&Array.isArray(msg.files)&&incoming.files.length+msg.files.length<=512)incoming.files.push(...msg.files);
    else if(msg.t==='end'&&incoming&&safeManifest(incoming)){this.state.manifest=incoming;incoming=undefined;this.update()}
    else if(msg.t==='data'&&this.pending && msg.hash===this.pending.hash && msg.offset===this.pending.offset && typeof msg.data==='string'){this.pending.resolve(msg.data)}
    else if(msg.t==='failed'){this.pending?.reject(Error('Host files changed or became unavailable.'))}
   }catch(e){this.fail(e);ch.close()}
  };
 }
 private async poll(seq:number){
  if(seq!==this.epoch||this.polling||!this.state.code)return;this.polling=true;
  try{
   const r=await api<Poll>('poll',{code:this.state.code});if(seq!==this.epoch)return;if(!this.state.guest||this.state.connected)this.error='';this.state.members=r.members;this.update();
   if(this.state.guest){
    const peer=this.peers.get('host');if(r.answer&&peer&&!peer.channel.answered)await peer.channel.accept(r.answer);return;
   }
   for(const [key,p] of this.peers){if(!r.peers.some(remote=>remote.guest===key)){p.channel.close();this.peers.delete(key)}}
   for(const remote of r.peers){
    const old=this.peers.get(remote.guest);if(old?.offer===remote.offer)continue;old?.channel.close();
    const peer=this.peer(remote.guest);this.wire(peer,false,seq);
    const answer=await peer.channel.open(remote.offer);
    if(seq!==this.epoch)return;await api('answer',{code:this.state.code,guest:remote.guest,offer:remote.offer,answer});peer.offer=remote.offer;
   }
   const open=[...this.peers.values()].filter(p=>p.channel?.readyState==='open');
   if(!open.length||!this.profile)return;
   const id=this.profile;
   if(!this.offered||Date.now()-this.lastOffer>10000){const m=await api<PartyProfile>('offer',{id});if(seq!==this.epoch||id!==this.profile)return;this.offered=m;this.lastOffer=Date.now()}
   const {files,...header}=this.offered;const revision=JSON.stringify(this.offered);
   for(const p of open){if(p.revision===revision)continue;const ch=p.channel!;ch.send(JSON.stringify({t:'begin',profile:header}));for(let i=0;i<files.length;i+=12)ch.send(JSON.stringify({t:'files',files:files.slice(i,i+12)}));ch.send('{"t":"end"}');p.revision=revision}
   }catch(e){if(seq===this.epoch){if(!this.state.guest && /Party closed or code expired/.test(String(e)))void this.host();else this.fail(e)}}finally{if(seq===this.epoch)this.polling=false}
 }
 async prepare(m:PartyProfile){
  if(this.running||!this.state.guest||!this.state.connected||this.state.manifest!==m)throw Error('Review the host’s current profile before launching.');
  const seq=this.epoch,host=this.state.host,ch=this.peers.get('host')!.channel!;
  const check=()=>{if(seq!==this.epoch||ch.readyState!=='open'||this.state.manifest!==m)throw Error('Party or profile changed. Review the list again.')};
  this.running=true;this.update();
  try{const needed=new Set(await api<string[]>('needed',{manifest:m,host}));check();for(const f of m.files.filter(f=>!f.managed&&needed.has(f.hash))){
    check();let offset=await api<number>('offset',{hash:f.hash,size:f.size});
    while(offset<f.size){check();this.progress=f.name+' · '+Math.floor(100*offset/f.size)+'%';this.update();
     const data=await new Promise<string>((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('Host stopped responding. Retry Launch to resume.')),60000);
      this.pending={hash:f.hash,offset,resolve:v=>{clearTimeout(timer);resolve(v)},reject:e=>{clearTimeout(timer);reject(e)}};
      ch.send(JSON.stringify({t:'get',hash:f.hash,offset}));
     });this.pending=undefined;check();offset=await api<number>('append',{hash:f.hash,size:f.size,offset,data});
    }
   }
   check();const result=await api<{id:string;mode:string}>('install',{manifest:m,host});check();return result;
  }finally{this.pending=undefined;this.running=false;this.progress='';this.update()}
 }
}
export function useParty(account:string,id:string){
 const [,paint]=useState(0);const [session]=useState(()=>new PartySession(()=>paint(v=>v+1)));
 useEffect(()=>{session.select(id)},[session,id]);
 useEffect(()=>{if(account)void session.host();return()=>session.stop()},[session,account]);return session;
}
export function PartyPanel({party,account}:{party:PartySession;account:Account|null|undefined}){
 const [adding,setAdding]=useState(false),[code,setCode]=useState(''),[copied,setCopied]=useState(false);const s=party.state;
 const members=s.members.length?s.members.filter(m=>s.guest||m.id===s.host||party.peers.get(m.id)?.channel?.readyState==='open'):account?[{id:s.guest?'':s.host,name:account.name,face:''}]:[];
 return <section className="party-panel"><header><h3>PARTY</h3>{s.guest&&<button className="icon-btn" title="Leave party" aria-label="Leave party" disabled={party.running} onClick={()=>void party.host()}><DoorOpen size={16}/></button>}<button className="icon-btn" aria-label="Join by party code" disabled={!account||party.running} onClick={()=>setAdding(!adding)}><Plus size={18}/></button></header>
 {members.map(p=><div className="party-member" key={p.id}>{!s.guest&&p.id===s.host&&account?.skin?<SkinFace skin={account.skin}/>:<img src={p.face||'/assets/face.png'} alt="" onError={e=>{e.currentTarget.onerror=null;e.currentTarget.src='/assets/face.png'}}/>}<strong>{!s.guest&&p.id===s.host&&account?account.name:p.name}</strong>{p.id===s.host&&<small>Host</small>}</div>)}
 {adding&&<form onSubmit={e=>{e.preventDefault();if(code.trim()){void party.join(code);setAdding(false)}}}><input autoFocus aria-label="Party code" placeholder="Paste party code" value={code} onChange={e=>setCode(e.target.value)}/><button className="secondary">Join</button></form>}
 {s.code&&<button className="party-code" title="Copy party code" onClick={()=>void navigator.clipboard.writeText(s.code).then(()=>{setCopied(true);setTimeout(()=>setCopied(false),1800)}).catch(()=>setAdding(true))}>{s.code.match(/.{4}/g)?.join(' ')} {copied?<Check size={14}/>:<Copy size={14}/>}</button>}
 {s.guest&&<small>{s.connected?s.manifest?.name||'Waiting for host profile…':'Connecting to host…'}</small>}{party.error&&<small role="status">{party.error} {!s.code&&<button onClick={()=>void party.host()}>Retry</button>}</small>}
 </section>
}
export function PartyFiles({profile,kind}:{profile?:PartyProfile;kind?:string}){
 return <div className="party-files">{!profile?<p>Waiting for the host’s profile…</p>:<>{!kind&&<p>Review the files before launching. Custom mods can run code on your computer.</p>}{(kind?[kind]:['Mods','Packs','Shaders']).map(k=><section key={k}><h4>{k}</h4>{profile.files.filter(f=>f.kind===k).map(f=><details key={f.name}><summary><Box size={14}/> {f.name} <small>{f.managed?'Launcher-managed':(f.size/1048576).toFixed(1)+' MB'}</small></summary><code>SHA-512 {f.hash}</code></details>)}{!profile.files.some(f=>f.kind===k)&&<small>None</small>}</section>)}</>}</div>
}
