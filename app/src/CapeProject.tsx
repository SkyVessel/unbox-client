import {useState} from 'react';
import {Check, Download, Pin} from 'lucide-react';
import {call} from './bridge';
import {Dialog} from './Community';
import type {Profile} from './model';
import builds from './cape/builds.json';

const files:Record<string,Record<string,string>>=builds;
export const capeVersions=Object.keys(files);
const loaderNames:Record<string,string>={fabric:'Fabric',neoforge:'NeoForge',forge:'Forge'};
const versionsFor=(loader:string)=>capeVersions.filter(version=>!loader||files[version][loader]);
const shared=capeVersions.filter(v=>files[v].fabric&&files[v].neoforge);
const single=capeVersions.filter(v=>Object.keys(files[v]).length===1);
const cover='/assets/unbox-cape.png';

export function matchesCape(query:string,category:string,version:string,loader:string){
 const term=query.toLowerCase().replace(/[\s_-]+/g,'');
 return 'unboxcapes'.includes(term)&&(!category||category==='decoration')&&
  versionsFor(loader).some(v=>!version||v===version);
}

type Props={profile?:Profile;versionFilter:string;loaderFilter:string};
export function CapeProject(props:Props){
 const [open,setOpen]=useState(false);
 return <>
  <article className="market-row cape-project">
   <div className="market-icon"><img src={cover} alt=""/></div>
   <div className="market-row-copy">
    <button className="market-row-title" aria-label="View Unbox Cape" onClick={()=>setOpen(true)}><h2>Unbox Cape</h2></button>
    <p>Fabric &amp; NeoForge · {shared.join(', ')}</p>
    <div className="market-row-meta">{single.map(v=><span key={v}>{loaderNames[Object.keys(files[v])[0]]} · {v}</span>)}</div>
   </div>
   <div className="market-row-actions"><span className="market-downloads"><Pin size={13}/>Pinned</span>
    <div><button className="primary" aria-label="Download Unbox Cape" onClick={()=>setOpen(true)}><Download size={16}/>Download</button></div>
   </div>
  </article>
  {open&&<CapeDownload {...props} onClose={()=>setOpen(false)}/>}
 </>;
}

function CapeDownload({profile,versionFilter,loaderFilter,onClose}:Props&{onClose:()=>void}){
 const preferred=versionFilter||profile?.version||'';
 const available=versionsFor(loaderFilter);
 const [version,setVersion]=useState(available.includes(preferred)?preferred:available[0]);
 const [loader,setLoader]=useState(loaderFilter||profile?.loader||'');
 const choices=Object.keys(files[version]);
 const selected=choices.includes(loader)?loader:choices[0];
 const [busy,setBusy]=useState(false),[path,setPath]=useState(''),[error,setError]=useState('');
 function reset(){setPath('');setError('')}
 async function save(){
  setBusy(true);reset();
  try{const result=await call<{path:string}>('download_unbox_capes',{version,loader:selected});setPath(result.path)}
  catch(e){setError(String(e))}
  finally{setBusy(false)}
 }
 return <Dialog title="Unbox Cape" onClose={onClose} busy={busy}>
  <div className="cape-download">
   <div className="cape-summary"><img src={cover} alt=""/><p>See custom Unbox capes in game. Save the JAR to Downloads, then place it in your game’s mods folder.</p></div>
   <fieldset disabled={busy}><legend>Minecraft version</legend><div>{capeVersions.map(v=><button key={v} aria-pressed={v===version} onClick={()=>{reset();setVersion(v)}}>{v}</button>)}</div></fieldset>
   <fieldset disabled={busy}><legend>Mod loader</legend><div>{choices.map(id=><button key={id} aria-pressed={id===selected} onClick={()=>{reset();setLoader(id)}}>{loaderNames[id]}</button>)}</div></fieldset>
   {error&&<p className="error" role="alert">{error}</p>}
   {path&&<p role="status">Saved to {path}</p>}
   <footer><span>{files[version][selected]}</span>{path?<button className="primary" onClick={onClose}><Check size={16}/>Done</button>:<button className="primary" disabled={busy} onClick={()=>void save()}><Download size={16}/>{busy?'Saving…':'Download JAR'}</button>}</footer>
  </div>
 </Dialog>;
}
