/// <reference types="vite/client" />
import {useEffect,useRef,useState} from 'react';
import {Check,ChevronLeft,ChevronRight,LoaderCircle,Users,X} from 'lucide-react';
import {blocks,blockLabel,validName,type Profile} from './model';
import {call} from './bridge';
import {useSocial} from './Social';
import './profile-controls.css';
import {FabricVersions,type CatalogVersion} from './FabricVersions';
import {ProfileSharing} from './Community';

export function Block({name,size=40}:{name:string;size?:number}){
 return <img className="block" alt={blockLabel(name)} width={size} height={size} src={`/assets/blocks-3d/${blocks.includes(name)?name:'grass_block'}.svg`}/>;
}
export function SharedWith({profile}:{profile?:Profile;account:string}){return <ProfileSharing profile={profile}/>}
const versions:readonly {id:string;channel:'stable'|'beta'|'custom'}[]=[
 {id:'26.3',channel:'beta'},{id:'26.2',channel:'custom'},{id:'1.21.11',channel:'beta'},
 {id:'1.20.1',channel:'beta'},{id:'1.16.5',channel:'beta'},{id:'1.8.9',channel:'beta'},
 {id:'26.1.2',channel:'stable'},{id:'26.1',channel:'stable'}
];
// The Linux public beta builds four native engines from this source tree.
const linuxBeta = import.meta.env.VITE_LINUX_BETA === '1';
const steps=['Name','Version','Loader','Icon','Friends'];
const titles=['Profile Name','Minecraft Version','Mod Loader','Profile Icon','Share with friends'];
export function ProfileWizard({onClose,onCreate}:{onClose:()=>void;onCreate:(profile:Profile,friends:string[])=>Promise<void>}){
 const {view}=useSocial();const dialog=useRef<HTMLDialogElement>(null),body=useRef<HTMLDivElement>(null);
 const [step,setStep]=useState(0),[name,setName]=useState(''),[version,setVersion]=useState('26.3'),[channel,setChannel]=useState<'stable'|'beta'|'custom'>('beta'),[cleanTest,setCleanTest]=useState(false),[loader,setLoader]=useState('fabric'),[icon,setIcon]=useState('grass_block'),[friends,setFriends]=useState<string[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [expanded,setExpanded]=useState(false);
 const [entry,setEntry]=useState<CatalogVersion|null>(null);
 const personal=channel==='custom';
 const localOnly=linuxBeta||personal||loader==='vanilla';
 const lastStep=localOnly?3:4;
 const needsVersion=step===1 && expanded && !personal;
 const busyRef=useRef(false);busyRef.current=busy;const created=useRef<Profile|null>(null);
 useEffect(()=>{const el=dialog.current!;el.showModal();const cancel=(e:Event)=>{e.preventDefault();if(!busyRef.current)onClose()};el.addEventListener('cancel',cancel);return()=>el.removeEventListener('cancel',cancel)},[]);
 useEffect(()=>{if(step===0)body.current?.querySelector('input')?.focus();else body.current?.focus()},[step]);
 useEffect(()=>{if(body.current)body.current.scrollTop=0},[step,expanded]);
 const available=(view.friends||[]).filter(f=>f.accepted);const selected=friends.filter(id=>available.some(f=>f.id===id));
 const create=async()=>{if(busyRef.current)return;busyRef.current=true;setBusy(true);setError('');try{const p=created.current||await call<Profile>('create_profile',{name:name.trim(),version,loader,icon,channel,cleanTest});created.current=p;await onCreate(p,localOnly?[]:selected)}catch(e){setError(String(e));setBusy(false);busyRef.current=false}};
 return <dialog ref={dialog} className="modal profile-wizard" aria-label="Create profile"><aside className="wizard-sidebar"><svg className="wizard-contour" viewBox="0 0 150 540" preserveAspectRatio="none" aria-hidden="true"><path d="M0 0H112C74 0 76 38 100 65C125 93 134 110 134 154V386C134 430 110 449 100 475C90 501 87 540 125 540H0Z"/></svg><ol aria-label={`Step ${step+1} of ${lastStep+1}`}>{steps.slice(0,lastStep+1).map((label,i)=><li key={label} className={i===step?'current':i<step?'complete':''} aria-current={i===step?'step':undefined}><b>{i<step?<Check size={14}/>:i+1}</b><span>{label}</span></li>)}</ol></aside><form onSubmit={e=>{e.preventDefault();if(busy||needsVersion)return;if(step===0&&!validName(name))return;step<lastStep?setStep(step+1):void create()}}><header><div><small>Create profile</small><h2>{titles[step]}</h2></div><button type="button" className="icon-btn" aria-label="Close" disabled={busy} onClick={onClose}><X size={21}/></button></header>
 {step===1&&!linuxBeta&&<div className="version-catalog-picker" role="group" aria-label="Version catalog">
   <button type="button" aria-pressed={!expanded} onClick={()=>{setExpanded(false);setEntry(null);if(personal||!version){setVersion('26.3');setChannel('beta');setLoader('fabric')}}}>Unbox versions</button>
   <button type="button" aria-pressed={expanded} onClick={()=>{setExpanded(true);if(!entry){setChannel('beta');setVersion('')}}}>More versions</button>
   {!expanded&&(version==='26.1'||version==='26.1.2')&&<select aria-label="Client channel" value={channel} onChange={e=>setChannel(e.target.value==='beta'?'beta':'stable')}><option value="stable">Stable</option><option value="beta">Beta</option></select>}
 </div>}
 <div className={`profile-step step-${step}`} ref={body} tabIndex={-1}>
 {step===0&&<div className="profile-name-field"><input aria-label="Profile name" autoComplete="off" placeholder="name your profile" maxLength={48} value={name} onChange={e=>setName(e.target.value)}/><small>{name.trim().length}/48</small></div>}
 {step===1&&<>{expanded?<FabricVersions onClear={()=>{setEntry(null);setChannel('beta');setVersion('26.3');setLoader('fabric')}} value={personal?version:''} onSelect={v=>{setEntry(v);setVersion(v.id);setChannel('custom');setLoader(v.fabric?'fabric':v.neoforge?'neoforge':'vanilla');setCleanTest(false)}}/>:<div className="version-grid" aria-label="Minecraft version">{versions.filter(v=>!linuxBeta||['26.3','1.21.11','1.20.1'].includes(v.id)).map(v=><button type="button" className={`version-card ${version===v.id?'active':''}`} aria-pressed={version===v.id} key={v.id} onClick={()=>{setEntry(null);setVersion(v.id);setChannel(v.channel);setCleanTest(false);setLoader(v.id==='1.8.9'?'forge':'fabric')}}><strong>{v.id}</strong>{version===v.id&&<Check size={17}/>}</button>)}</div>}</>}
 {step===2&&<div className="loader-grid">{[{id:'fabric',name:'Fabric',note:'Recommended',enabled:entry?entry.fabric:version!=='1.8.9'},{id:'vanilla',name:'Vanilla',note:'No mods',enabled:!linuxBeta},{id:'forge',name:'Forge',note:version==='1.8.9'?'PvP · Classic':'Integration pending',enabled:!personal&&version==='1.8.9'},{id:'neoforge',name:'NeoForge',note:personal?'Your own mods':'Native client modules',enabled:personal?(entry?!!entry.neoforge:version==='26.2'):linuxBeta?version==='26.3':version.startsWith('26.')||['1.21.11','1.20.1'].includes(version)}].filter(l=>!linuxBeta||l.enabled).map(l=><button type="button" disabled={!l.enabled} key={l.id} className={`loader-option ${loader===l.id?'active':''}`} aria-pressed={loader===l.id} onClick={()=>setLoader(l.id)}>{l.id==='vanilla'?<Block name="grass_block" size={40}/>:<img src={`/assets/${l.id}.png`} alt=""/>}<strong>{l.name}</strong><small>{l.note}</small>{loader===l.id&&<Check className="loader-check" size={16}/>}</button>)}</div>}
 {step===3&&<><div className="block-grid">{blocks.map(b=><button type="button" aria-label={blockLabel(b)} title={blockLabel(b)} aria-pressed={icon===b} className={`inventory-slot ${icon===b?'active':''}`} key={b} onClick={()=>setIcon(b)}><Block name={b} size={48}/></button>)}</div><div className="icon-caption">{blockLabel(icon)}</div></>}
 {step===4&&<><div className="share-step-heading"><span>Choose up to 8 friends</span><strong aria-live="polite">{selected.length}/8</strong></div><div className="share-friend-list" aria-label="Friends to share with">{available.map(f=><button type="button" className={`share-friend ${selected.includes(f.id)?'active':''}`} key={f.id} aria-pressed={selected.includes(f.id)} disabled={!selected.includes(f.id)&&selected.length>=8||busy} onClick={()=>setFriends(selected.includes(f.id)?selected.filter(id=>id!==f.id):[...selected,f.id])}><span className="share-face">{f.face?<img src={f.face} alt=""/>:<Users size={22}/>}</span><span><strong>{f.name}</strong><small>{f.code||f.id}</small></span>{selected.includes(f.id)&&<Check size={19}/>}</button>)}{!available.length&&<div className="share-empty"><Users size={28}/><span>{view.connected?'No friends yet':'Your friends appear here when connected'}</span><small>You can create a profile just for yourself.</small></div>}</div><p className="share-preview-note">Profile settings and mods stay in sync. Imported mods need approval.</p></>}
 {error&&<p className="error" role="alert">{error}</p>}</div><footer><button type="button" className="secondary" disabled={busy||!!created.current} onClick={()=>step?setStep(step-1):onClose()}>{step?<><ChevronLeft size={16}/>Back</>:'Cancel'}</button><button className="primary" disabled={busy||needsVersion||(step===0&&!validName(name))}>{busy?<><LoaderCircle className="spin" size={17}/>Creating</>:step===lastStep?<>Confirm<Check size={17}/></>:<>Next<ChevronRight size={17}/></>}</button></footer></form></dialog>;
}
