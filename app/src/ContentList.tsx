import {useEffect,useRef,useState} from 'react';
import {Box,Puzzle,Image,Sun,Upload,LoaderCircle,Trash2,Undo2,Lock,Eye} from 'lucide-react';
import {listen} from '@tauri-apps/api/event';
import {call,native} from './bridge';
import iconManifest from '../../design/mod-icons/manifest.json';
import './content-list.css';
type Entry={officialKey?:string;requiredBy?:string;managed?:boolean;modId?:string;projectId?:string;versionId?:string;name:string;title?:string;size:number;icon?:string;embeddedIcon?:string;origin?:'host'|'yours';source?:string};
export type ContentProject={projectId:string;title:string;icon?:string};
function ModIcon({entry}: {entry: Entry}) {
 const known = entry.modId && Object.hasOwn(iconManifest, entry.modId)
   ? iconManifest[entry.modId as keyof typeof iconManifest].asset : undefined;
 const sources = [entry.embeddedIcon, entry.icon, known && `/assets/mod-icons/${known}.svg`].filter(Boolean);
 const [index, setIndex] = useState(0);
 return <span className="installed-mod-icon">{sources[index]
   ? <img src={sources[index]} alt="" onError={() => setIndex(i => i + 1)}/>
   : <Puzzle size={18}/>}</span>;
}
export function ContentList({id,kind,busy,mode,readOnly=false,offerViewmodel=false,offerCapes=false,onCreate,onViewProject}:{id?:string;kind:string;mode?:string;busy:boolean;readOnly?:boolean;offerViewmodel?:boolean;offerCapes?:boolean;onCreate:()=>void;onViewProject:(project:ContentProject)=>void}){
 const root=useRef<HTMLDivElement>(null),importing=useRef(false);const [items,setItems]=useState<Entry[]>([]),[hover,setHover]=useState(false),[working,setWorking]=useState(false),[message,setMessage]=useState(''),[errors,setErrors]=useState<string[]>([]);
 useEffect(()=>{let live=true;setItems([]);setMessage('');setErrors([]);const refresh=()=>id&&call<Entry[]>('list_content',{id,kind}).then(v=>{if(live)setItems(v)}).catch(e=>{if(live)setErrors([String(e)])});void refresh();const focus=()=>void refresh();window.addEventListener('focus',focus);
 const unlisteners: (()=>void)[]=[];
 if(native&&id&&!readOnly){const within=(position:{x:number;y:number})=>{const r=root.current?.getBoundingClientRect();const x=position.x/devicePixelRatio,y=position.y/devicePixelRatio;return !!r&&x>=r.left&&x<=r.right&&y>=r.top&&y<=r.bottom};
 const attach=async()=>{for(const event of ['tauri://drag-enter','tauri://drag-over','tauri://drag-leave','tauri://drag-drop']){const off=await listen<{paths:string[];position:{x:number;y:number}}>(event,async({payload})=>{if(!live)return;if(event.endsWith('leave')){setHover(false);return}const inside=within(payload.position);setHover(inside&&!busy);if(!event.endsWith('drop'))return;setHover(false);if(!inside||importing.current)return;if(busy){setErrors(['Close this profile’s game before importing files.']);return}importing.current=true;setWorking(true);setErrors([]);try{const r=await call<{imported:string[];rejected:{name:string;reason:string}[]}>('import_content',{id,kind,paths:payload.paths});if(live){setMessage(r.imported.length?`${r.imported.length} file${r.imported.length===1?'':'s'} added`:'');setErrors(r.rejected.map(f=>`${f.name}: ${f.reason}`));await refresh()}}catch(e){if(live)setErrors([String(e)])}finally{importing.current=false;if(live)setWorking(false)}});if(!live)off();else unlisteners.push(off)}};attach().catch(e=>{if(live)setErrors([String(e)])});}
 return()=>{live=false;window.removeEventListener('focus',focus);unlisteners.forEach(f=>f())};},[id,kind,busy,readOnly]);
 const [removed,setRemoved]=useState<{token:string;name:string}|null>(null);
 const remove=async(name:string)=>{setWorking(true);setErrors([]);try{const r=await call<{token:string}>('remove_content',{id,kind,name});setRemoved({...r,name});setItems(await call<Entry[]>('list_content',{id,kind}));setMessage('')}catch(e){setErrors([String(e)])}finally{setWorking(false)}};
 const undo=async()=>{if(!removed)return;setWorking(true);try{await call('restore_removed',{token:removed.token});setRemoved(null);setItems(await call<Entry[]>('list_content',{id,kind}))}catch(e){setErrors([String(e)])}finally{setWorking(false)}};
 const editOfficial=async(slug?:string)=>{
   setWorking(true);setErrors([]);setMessage('');
   try {
     await call('edit_official_mods',{id,mode,action:slug?'remove':'reset',slug:slug??null});
     setItems(await call<Entry[]>('list_content',{id,kind}));
     setMessage(slug?'Official mod removed':'Official mod list restored');
   }catch(e){setErrors([String(e)])}finally{setWorking(false)}
 };
 const installExtra=async(capes=false)=>{
   setWorking(true);setErrors([]);
   try {const result=await call<{path?:string}|null>(capes?'install_unbox_capes':'install_viewmodel',capes?{id,download:mode==='own'}:{id});setItems(await call<Entry[]>('list_content',{id,kind}));setMessage(result?.path?'Downloaded to '+result.path:capes?'Unbox Capes installed':'Viewmodel installed')}
   catch(e){setErrors([String(e)])}finally{setWorking(false)}
 };
 const mods = kind === 'Mods';
 const Icon = kind === 'Packs' ? Image : Sun;
 const hostItems = items.filter(item => item.origin === 'host');
 const groups = mods
   ? [{label:'Client Mods', entries:items.filter(item => item.managed && item.origin !== 'host')},
      {label:'Your Mods', entries:items.filter(item => !item.managed || item.origin === 'host')}]
   : [...(hostItems.length ? [{label:'From host', entries:hostItems}] : []),
      {label:'Yours', entries:items.filter(item => item.origin !== 'host')}];
 return <div ref={root} className={`content-drop ${kind==='Mods'?'installed-mods':''} ${hover?'drag-over':''}`} aria-label={`${kind} file list`} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();if(!native)setErrors(['Open the desktop app to import files.'])}}>
 {mods&&offerCapes&&!readOnly&&!items.some(i=>i.modId==='unbox_capes'||i.name==='unbox-capes.jar')&&<button className="secondary" disabled={busy||working} onClick={()=>void installExtra(true)}>{mode==='own'?'Download Unbox Capes':'Add Unbox Capes'}</button>}
 {mods&&offerViewmodel&&!readOnly&&!items.some(item=>item.modId==='unbox_viewmodel')&&<button className="secondary" disabled={busy||working} onClick={()=>void installExtra()}>Add Unbox Viewmodel</button>}
 {readOnly&&<p className="content-readonly"><Lock size={13}/>Managed by your friend · Read-only</p>}
 {(items.length || (id && mods)) ? <div className={mods ? 'installed-mod-groups' : hostItems.length ? 'content-origins' : 'pack-file-groups'}>
  {groups.map(({label, entries}) => <section key={label} aria-label={label}>
   <header className="origin-title"><strong>{label}</strong><small>{entries.length}</small>{label==='Client Mods'&&id&&!readOnly&&(mode==='client'||mode==='fps')&&<button className="reset-official" disabled={busy||working} onClick={()=>void editOfficial()} title="Restore this mode’s official mods"><Undo2 size={14}/>Reset official mods</button>}</header>
   <div className="file-grid" role={mods ? 'region' : undefined} aria-label={mods ? label + ' list' : undefined} tabIndex={mods ? 0 : undefined}>
   {mods && !entries.length && <small className="mod-list-empty">{label === 'Client Mods' ? 'No client mods installed' : readOnly ? 'No shared mods' : 'Drop .jar mods here'}</small>}
   {entries.map(f=>{
  const title=f.title?.trim()||f.name,locked=readOnly||f.origin==='host'||!!(f.managed&&(!f.officialKey||f.requiredBy));
  return <article className={`file-card ${kind==='Mods'?'installed-mod-row':'pack-file-row'}`} key={f.name}>
   {kind==='Mods'?<><ModIcon key={JSON.stringify([f.icon,f.embeddedIcon,f.modId])} entry={f}/><strong className="installed-mod-name" title={title}>{title}</strong><div className="installed-mod-actions">
    <button className="icon-btn" aria-label={`Details for ${title}`} aria-disabled={!f.projectId} title={f.projectId?'View mod details':'No project details available'} onClick={()=>{if(f.projectId)onViewProject({projectId:f.projectId,title,icon:f.icon})}}><Eye size={17}/></button>
    <button className="icon-btn file-remove" disabled={locked||busy||working} title={readOnly||f.origin==='host'?'Required by host':f.requiredBy||(!f.officialKey&&f.managed?'Required by Unbox Client':busy?'Close this profile’s game first':'Remove mod')} aria-label={`Remove ${f.name}`} onClick={()=>f.officialKey?void editOfficial(f.officialKey):void remove(f.name)}><Trash2 size={17}/></button>
   </div></>:<>{f.icon?<img src={f.icon} alt=""/>:<Icon size={32}/>}<div className="pack-file-info"><strong title={title}>{title}</strong>{f.title&&<small title={f.name}>{f.name}</small>}<small>{f.source||'Your library'} · {(f.size/1048576).toFixed(1)} MB</small></div>{locked?<span className="pill">Required</span>:<button className="icon-btn file-remove" disabled={busy||working} title={busy?"Close this profile’s game first":"Remove file"} aria-label={`Remove ${f.name}`} onClick={()=>f.officialKey?void editOfficial(f.officialKey):void remove(f.name)}><Trash2 size={17}/></button>}</>}
  </article>
 })}</div></section>)}</div>:<div className="empty-state"><Box size={30}/><h3>{readOnly?'Your friend manages this content':id?`Drop ${kind==='Mods'?'.jar mods':'.zip packs'} here`:'Create your first profile'}</h3>{!id&&<button className="secondary" onClick={onCreate}>Create profile</button>}{kind==='Shaders'&&id&&<small>A compatible shader loader is required.</small>}</div>}

 {removed&&<div className="removed-notice" role="status"><span>{removed.name} removed</span><button className="secondary" disabled={working||busy} onClick={()=>void undo()}><Undo2 size={15}/>Undo</button></div>}{hover&&<div className="drop-overlay"><Upload size={28}/>Drop to add</div>}{working&&<span className="import-status" role="status"><LoaderCircle className="spin" size={15}/>Updating…</span>}{message&&<span className="import-status" role="status">{message}</span>}{errors.length>0&&<div className="import-errors" role="alert">{errors.map((e,i)=><p key={i}>{e}</p>)}</div>}
 </div>
}
