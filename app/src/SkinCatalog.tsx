import {useEffect,useRef,useState} from 'react';
import {Check,Download,Plus,Search} from 'lucide-react';
import type {SkinViewer} from 'skinview3d';
import {call} from './bridge';

import {skinPage,type SkinEntry as Entry} from './catalogCache';
const thumbnails=new Map<string,string>();
type Skin={id:string;name:string;png:string;model:'classic'|'slim'};
export type SavedSkin={id:string;name:string;model:'classic'|'slim';created:number;skin:string};
const rowHeight=218;
const preview=(id:string)=>call<Skin>('browse_skins',{op:'preview',id});
type Props={saved:SavedSkin[];onSaved:(rows:SavedSkin[],origin:DOMRect,newSkin:boolean)=>void};

export function SkinCatalog({saved,onSaved}:Props){
 const [query,setQuery]=useState(''),[items,setItems]=useState<Entry[]>([]),[after,setAfter]=useState<string|null>(null);
 const [error,setError]=useState(''),[notice,setNotice]=useState(''),[loading,setLoading]=useState(false),[attempt,setAttempt]=useState(0);
 const [thumbs,setThumbs]=useState(()=>new Map(thumbnails)),[added,setAdded]=useState<Set<string>>(new Set()),[adding,setAdding]=useState('');
 const [viewport,setViewport]=useState({width:0,height:0,top:0});
 const list=useRef<HTMLDivElement>(null),generation=useRef(0),paging=useRef(false),addingId=useRef(''),activeQuery=useRef('');
 const viewer=useRef<SkinViewer|null>(null),alive=useRef(true),queue=useRef(Promise.resolve());

 const columns=Math.max(1,Math.floor(viewport.width/156)),first=Math.max(0,Math.floor(viewport.top/rowHeight)-2);
 const end=Math.min(Math.ceil(items.length/columns),Math.ceil((viewport.top+viewport.height)/rowHeight)+2);
 const visible=items.slice(first*columns,end*columns);
 const visibleKey=visible.map(i=>i.id).join(',');
 async function load(q:string,cursor:string|null,seq:number){
  paging.current=true;setLoading(true);setError('');
  try{
   const data=await skinPage(q,cursor);
   if(seq!==generation.current)return;
   setItems(old=>cursor?[...old,...data.items.filter(i=>!old.some(o=>o.id===i.id))]:data.items);
   setAfter(data.next===cursor?null:data.next);
  }catch(e){if(seq===generation.current)setError(String(e))}
  finally{if(seq===generation.current){paging.current=false;setLoading(false)}}
 }
 useEffect(()=>{
  const seq=++generation.current;activeQuery.current=query.trim();setItems([]);setAfter(null);setError('');setLoading(true);
  if(list.current)list.current.scrollTop=0;
  const timer=query.trim()?setTimeout(()=>void load(query.trim(),null,seq),180):undefined;
  if(!timer)void load('',null,seq);
  return()=>{clearTimeout(timer);generation.current++};
 },[query,attempt]);
 useEffect(()=>{
  alive.current=true;const node=list.current!;
  const measure=()=>setViewport({width:node.clientWidth,height:node.clientHeight,top:node.scrollTop});
  const observer=new ResizeObserver(measure);observer.observe(node);node.addEventListener('scroll',measure,{passive:true});measure();
  return()=>{alive.current=false;observer.disconnect();node.removeEventListener('scroll',measure);viewer.current?.dispose();viewer.current=null};
 },[]);
 useEffect(()=>{
  if(after&&!error&&!paging.current&&end*columns>=items.length)void load(activeQuery.current,after,generation.current);
 },[after,end,columns,items.length,error]);
 useEffect(()=>{
  let current=true;
  // One paused renderer serves the viewport. Cards keep only bounded, static images.
  queue.current=queue.current.then(async()=>{
   for(const entry of visible){
    if(!current)return;
    if(thumbnails.has(entry.id))continue;
    try{
     const {SkinViewer}=await import('skinview3d');if(!current)return;
     const v=viewer.current??=new SkinViewer({width:144,height:184,pixelRatio:Math.min(devicePixelRatio,2),renderPaused:true,preserveDrawingBuffer:true});
     v.controls.enabled=false;v.playerObject.rotation.y=-.34;
     if(entry.texture){try{await v.loadSkin(entry.texture)}catch{if(!current)return;await v.loadSkin((await preview(entry.id)).png)}}
     else await v.loadSkin((await preview(entry.id)).png);
     if(!current)return;v.render();
     thumbnails.set(entry.id,v.canvas.toDataURL('image/png'));
     if(thumbnails.size>160)thumbnails.delete(thumbnails.keys().next().value!);
     setThumbs(new Map(thumbnails));
    }catch{if(current)setThumbs(old=>new Map(old).set(entry.id,''))}
   }
  });
  return()=>{current=false};
 },[visibleKey]);
 async function collect(entry:Entry,button:HTMLButtonElement){
  if(addingId.current||added.has(entry.id))return;
  const origin=button.getBoundingClientRect();addingId.current=entry.id;setAdding(entry.id);setNotice('');
  try{
   const s=await preview(entry.id);
   const duplicate=saved.some(i=>i.skin===s.png);
   const rows=duplicate?saved:await call<SavedSkin[]>('skin_library_import',{name:s.name||'MineSkin',pngBase64:s.png.split(',')[1],model:s.model});
   if(!alive.current)return;
   setAdded(old=>new Set(old).add(entry.id));onSaved(rows,origin,!duplicate);
   setNotice(duplicate?'Already in My skins.':'Added to My skins.');
  }catch(e){if(alive.current)setNotice(String(e))}finally{addingId.current='';if(alive.current)setAdding('')}
 }
 return <section className="skin-catalog"><label className="catalog-search"><Search size={16}/><input type="search" aria-label="Search public skins" placeholder="Search skins" value={query} onChange={e=>setQuery(e.target.value)}/></label>
 <div className="skin-results" ref={list}><div className="skin-results-space" style={{height:Math.ceil(items.length/columns)*rowHeight}}>
 <div className="skin-results-grid" style={{transform:'translateY('+first*rowHeight+'px)',gridTemplateColumns:'repeat('+columns+',minmax(0,1fr))'}}>
 {visible.map((i,n)=><article className="catalog-skin" key={i.id}><div className="catalog-model">{thumbs.get(i.id)?<img src={thumbs.get(i.id)} alt=""/>:thumbs.get(i.id)===''?<small>Preview unavailable</small>:<i className="catalog-placeholder" aria-hidden="true"/>}</div>
 <span className="catalog-name">{i.name||'Skin '+(first*columns+n+1)}</span>
 <button className="skin-download" aria-label={'Download '+(i.name||'skin')} onClick={async()=>{try{const r=await call<{path:string}>('browse_skins',{op:'download',id:i.id});setNotice('Downloaded to '+r.path)}catch(e){setNotice(String(e))}}}><Download size={15}/></button>
 <button className="skin-add" aria-label={'Add '+(i.name||'skin')+' to My skins'} aria-pressed={added.has(i.id)} disabled={!!adding||added.has(i.id)} onClick={e=>void collect(i,e.currentTarget)}>{added.has(i.id)?<Check size={18}/>:<Plus size={18}/>}</button></article>)}
 </div></div>{loading&&<p role="status">Loading skins…</p>}{error?<p role="alert">{error} <button onClick={()=>after?void load(activeQuery.current,after,generation.current):setAttempt(n=>n+1)}>Retry</button></p>:!loading&&!items.length&&<p>No skins found.</p>}</div>
 {notice&&<output>{notice}</output>}</section>;
}
