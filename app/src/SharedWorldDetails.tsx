import {useCallback,useEffect,useState} from 'react';
import {Globe,Play,Users} from 'lucide-react';
import {call} from './bridge';
import {UnverifiedMods} from './Community';
import {useSocial} from './Social';
type Report={status:string;detail?:unknown};
type SharedWorld={sourceFolder?:string;allowHost?:boolean;address?:string|null;id:string;name:string;phase:string;owner:string;isOwner?:boolean;head:string|null;saved:number|null;opened:number|null;canHost:boolean;retry:boolean;localCopies?:number[];review?:{name:string;size:number;sha512:string;source:'unverified'}[];last?:Report};
type List={corelessAvailable?:boolean;worlds:SharedWorld[];self:string;local?:{world:string;report:Report}};
const request=<T,>(op:string,args:Record<string,unknown>={})=>call<T>('shared_world',{op,args});
const stamp=(t:number)=>new Date(t).toLocaleString();
export function useSharedWorlds(profile:string|undefined){
 const {view}=useSocial(),self=view.self?.id;
 const eligible=view.connected&&['microsoft','unbox'].includes(view.self?.kind||'');
 const [data,setData]=useState<List>({worlds:[],self:''}),[error,setError]=useState(''),[pending,setPending]=useState(false);
 const [revision,setRevision]=useState(0);const refresh=useCallback(()=>setRevision(n=>n+1),[]);
 useEffect(()=>{setData({worlds:[],self:''});setError('')},[profile,eligible,self]);
 useEffect(()=>{let live=true,busy=false;
  if(!eligible||!profile)return;
  async function sync(){if(busy)return;busy=true;try{const rows=await request<List>('list',{profile});if(live&&rows&&Array.isArray(rows.worlds)){setData(rows);setError('')}}catch(e){if(live)setError(String(e))}finally{busy=false}}
  void sync();const timer=setInterval(sync,3500);return()=>{live=false;clearInterval(timer)};
 },[profile,eligible,self,revision]);
 async function run(op:string,args:Record<string,unknown>){if(pending)return;setPending(true);setError('');try{const result=await request<{folder?:string;world?:string;address?:string}>(op,{...args,profile});refresh();return result}catch(e){setError(String(e))}finally{setPending(false)}}
 return {eligible,data,error,pending,run,friends:view.friends.filter(f=>f.accepted===1&&f.kind!=='local')};
}
export function SharedWorldRows({rows,selected,select}:{rows:SharedWorld[];selected:string;select:(id:string)=>void}){
 return <>{rows.map(w=><button key={w.id} aria-pressed={selected===w.id} onClick={()=>select(w.id)}><Users size={18}/>{w.name}{w.address&&<small>Coreless</small>}</button>)}</>
}
export function SharedWorldDetails({w,state,busy}:{w:SharedWorld;state:ReturnType<typeof useSharedWorlds>;busy:boolean}){
 const allow=!!w.allowHost;
 const [friend,setFriend]=useState(''),[canHost,setCanHost]=useState(false),[confirm,setConfirm]=useState(false),[copy,setCopy]=useState(''),[review,setReview]=useState(false);
 const [copied,setCopied]=useState('');
 const local=state.data.local?.world===w.id?state.data.local.report:null,owner=w.isOwner??(w.owner===state.data.self);
 const [members,setMembers]=useState<{person:string;name:string;can_host:number}[]>([]),[managing,setManaging]=useState(false);
 useEffect(()=>{let live=true;if(managing)request<{members:typeof members}>('members',{world:w.id}).then(v=>{if(live)setMembers(v.members)}).catch(()=>{});return()=>{live=false}},[managing,w.id,state.pending]);
 const disabled=state.pending;
 const run=(op:string,args:Record<string,unknown>={})=>state.run(op,{world:w.id,...args});
 return <><h3><Globe size={18}/> {w.name}</h3>
 <p role="status">{local?.status||(w.phase==='recovery'?'Recovery required':w.phase==='open'?(w.opened?'Online':'Host is starting'):w.phase==='sleep'?'Ready to play':'Syncing…')}</p>
 {w.address?<div className="world-coreless"><label>Coreless server address<input readOnly value={w.address} onFocus={e=>e.target.select()}/></label><button className="secondary" onClick={async()=>{try{await navigator.clipboard.writeText(w.address!);setCopied('Copied')}catch{setCopied('Select and copy the address above.')}}}>{copied||'Copy address'}</button><small>Use in Unbox multiplayer · 26.3 Fabric Beta · Client Mods</small></div>:owner&&<button className="secondary" disabled={disabled||busy||!w.head||!state.data.corelessAvailable} onClick={()=>void run('enable-address')}>Enable Coreless</button>}
 {w.saved&&<p>Saved {stamp(w.saved)}</p>}
 {w.last?.status==='Shared world paused'&&<p role="alert">{String(w.last.detail)}</p>}
 {typeof local?.detail==='string'&&<p role="alert">{local.detail}</p>}
 {local?.status==='Game paused: save failed'&&<button className="secondary" onClick={()=>void run('retryGameSave')}>Retry save</button>}
 {!local&&w.localCopies?.map(epoch=><button key={epoch} className="secondary" disabled={disabled||busy} onClick={()=>void run('localCopy',{epoch}).then(v=>{if(v?.folder)setCopy(v.folder)})}>Keep local copy · session {epoch}</button>)}
 {copy&&<p role="status">Recovered to {copy} in this profile.</p>}
 {w.retry&&!local&&<button className="secondary" disabled={disabled} onClick={()=>void run('retry')}>Retry pending save</button>}
 {w.phase==='recovery'?<><p>Progress after {w.saved?stamp(w.saved):'the last save'} is unconfirmed. The end of the missing interval is unknown. The previous host may still have a newer copy.</p>
 {local&&<button className="secondary" disabled={disabled} onClick={()=>void run('stop')}>Leave shared world</button>}{owner&&(confirm?<><p>Resume from this saved point? The previous history will be retained.</p><button className="secondary" disabled={disabled} onClick={()=>{setConfirm(false);void run('recover',{parent:w.head})}}>Confirm recovery</button><button className="secondary" onClick={()=>setConfirm(false)}>Cancel</button></>:<button className="secondary" onClick={()=>setConfirm(true)}>Review recovery</button>)}</>:
 local?<button className="secondary" disabled={disabled} onClick={()=>void run('stop')}>Leave shared world</button>:
 <>{w.canHost&&<label className="world-check"><input type="checkbox" checked={allow} disabled={disabled} onChange={e=>void run('deviceHost',{willing:e.target.checked})}/>Allow this device to host</label>}
 <button className="secondary" disabled={disabled||busy||!w.head} onClick={()=>w.review?.length?setReview(true):void run('play',{willing:allow})}><Play size={16}/>Play</button></>}
 {review&&w.review&&<UnverifiedMods files={w.review} busy={disabled} onClose={()=>setReview(false)} onAccept={async()=>{await call('community',{op:'approve',args:{hashes:w.review!.map(f=>f.sha512)}});setReview(false);await run('play',{willing:allow})}}/>}
 {owner&&<><label>Invite a friend<select value={friend} onChange={e=>setFriend(e.target.value)}><option value="">Select friend</option>{state.friends.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
 <label className="world-check"><input type="checkbox" checked={canHost} onChange={e=>setCanHost(e.target.checked)}/>Allow this friend to host</label>
 <button className="secondary" disabled={!friend||disabled} onClick={()=>void run('invite',{person:friend,canHost})}>Share with friend</button>
 <button className="secondary" aria-expanded={managing} onClick={()=>setManaging(v=>!v)}>Manage members</button>
 {managing&&members.filter(m=>m.person!==w.owner).map(m=><div key={m.person}><strong>{m.name}</strong>
 <label className="world-check"><input type="checkbox" checked={!!m.can_host} disabled={disabled} onChange={e=>void run('invite',{person:m.person,canHost:e.target.checked})}/>Can host</label>
 <button className="secondary" disabled={disabled} onClick={()=>void run('removeMember',{person:m.person})}>Remove member</button></div>)}</>}
 </>
}
