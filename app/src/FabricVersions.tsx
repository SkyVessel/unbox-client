import {useEffect,useState} from 'react';
import {call} from './bridge';

export type CatalogVersion={id:string;kind:string;fabric:boolean;neoforge?:string|null};
type Catalog={versions:CatalogVersion[];cached:boolean};
export function FabricVersions({value,onSelect,onClear}:{value:string;onSelect:(version:CatalogVersion)=>void;onClear:()=>void}){
  const [catalog,setCatalog]=useState<Catalog|null>(null);
  const [kind,setKind]=useState('release'),[query,setQuery]=useState(''),[error,setError]=useState('');
  const [attempt,setAttempt]=useState(0);
  useEffect(()=>{
    let active=true;
    setError('');
    call<Catalog>('game_versions').then(result=>{if(active)setCatalog(result)}).catch(e=>{if(active)setError(String(e))});
    return ()=>{active=false};
  },[attempt]);
  const visible=catalog?.versions.filter(v=>v.kind===kind && v.id.includes(query.trim().toLowerCase()))||[];
  return <section className="fabric-versions" aria-label="More versions">
    <div className="catalog-toolbar">{['release','snapshot'].map(k=><button type="button" key={k} aria-pressed={kind===k} onClick={()=>{if(k!==kind){setKind(k);setQuery('');onClear()}}}>{k==='release'?'Releases':'Snapshots'}</button>)}<input type="search" aria-label="Find Minecraft version" placeholder="Find version" value={query} onChange={e=>{setQuery(e.target.value);if(value&&!value.includes(e.target.value.trim().toLowerCase()))onClear()}}/></div>
    {error?<p role="alert">{error} <button type="button" onClick={()=>setAttempt(n=>n+1)}>Retry</button></p>:!catalog?<p role="status">Loading Minecraft versions…</p>:<>
    {catalog.cached&&<small>Showing saved versions</small>}
    {visible.length?<div className="version-grid">{visible.map(v=><button key={v.id} type="button" className={'version-card '+(value===v.id?'active':'')} aria-pressed={value===v.id} onClick={()=>onSelect(v)}><strong>{v.id}</strong><small>{v.kind==='release'?'Release':'Snapshot'}</small></button>)}</div>:<p>No matching versions</p>}
    </>}
  </section>;
}
