import {useEffect,useRef,useState} from 'react';
import {Check,Download,Plus,Search} from 'lucide-react';
import {useSkinThumbnails} from './SkinPreview';
import {call} from './bridge';

import {skinPage,previewSkin,playerSkins,type SkinEntry,type PublicSkin} from './catalogCache';
const thumbnails=new Map<string,string>();
type Entry=SkinEntry & {player?:PublicSkin};
export type SavedSkin={id:string;name:string;model:'classic'|'slim';created:number;skin:string};
const rowHeight=218;
async function texture(entry:Entry){
 const image=new Image();image.crossOrigin='anonymous';
 if(entry.texture){
  image.src=entry.texture;
  const timeout=setTimeout(()=>image.removeAttribute('src'),6000);
  try{await image.decode();return {image,model:entry.player?.model}}catch{if(entry.player)throw Error('Invalid player skin')}finally{clearTimeout(timeout)}
 }
 const skin=await previewSkin(entry.id);
 image.src=skin.png;await image.decode();
 return {image,model:skin.model};
}
type Props={saved:SavedSkin[];onSaved:(rows:SavedSkin[],origin:DOMRect,newSkin:boolean)=>void};

export function SkinCatalog({saved,onSaved}:Props){
 const [byPlayer,setByPlayer]=useState(false),[player,setPlayer]=useState('');
 const [query,setQuery]=useState(''),[items,setItems]=useState<Entry[]>([]),[after,setAfter]=useState<string|null>(null);
 const [error,setError]=useState(''),[notice,setNotice]=useState(''),[loading,setLoading]=useState(false),[attempt,setAttempt]=useState(0);
 const [thumbs,setThumbs]=useState(()=>new Map(thumbnails)),[added,setAdded]=useState<Set<string>>(new Set()),[adding,setAdding]=useState('');
 const [viewport,setViewport]=useState({width:0,height:0,top:0});
 const list=useRef<HTMLDivElement>(null),generation=useRef(0),paging=useRef(false),addingId=useRef(''),activeQuery=useRef('');
 const renderThumbnail=useSkinThumbnails(),alive=useRef(true);

 const pages=useRef(new Set<string>()),seen=useRef(new Set<string>());
 const columns=Math.max(1,Math.floor(viewport.width/156)),first=Math.max(0,Math.floor(viewport.top/rowHeight)-1);
 const end=Math.min(Math.ceil(items.length/columns),Math.ceil((viewport.top+viewport.height)/rowHeight)+1);
 const visible=items.slice(first*columns,end*columns);
 const visibleKey=visible.map(i=>i.id).join(',');
 const contentHeight=Math.ceil(items.length/columns)*rowHeight;

 // Decode a whole page concurrently. Drawing is synchronous on one paused renderer.
 async function prepare(rows:Entry[],current:()=>boolean){
  const ready=new Set<string>();
  let index=0;
  async function worker(){
   while(current()&&index<rows.length){
    const entry=rows[index++];
    try{
     if(!thumbnails.has(entry.id)){
      const [{SkinViewer},{image,model}]=await Promise.all([import('skinview3d'),texture(entry)]);
      if(!current())return;
      thumbnails.set(entry.id,renderThumbnail(SkinViewer,image,model));
      if(thumbnails.size>160)thumbnails.delete(thumbnails.keys().next().value!);
     }
     ready.add(entry.id);
    }catch{/* A broken texture is not a usable result. */}
   }
  }
  await Promise.all(Array.from({length:Math.min(rows.length,6)},worker));
  if(current())setThumbs(new Map(thumbnails));
  return rows.filter(i=>ready.has(i.id));
 }
 async function load(q:string,cursor:string|null,seq:number){
  if(paging.current)return;
  paging.current=true;setLoading(true);setError('');
  const current=()=>generation.current===seq;
  try{
   for(let skipped=0;;skipped++){
    const data=byPlayer?{items:(await playerSkins(q.toLowerCase())).map(s=>({id:s.id,name:s.name,texture:s.png,player:s})),next:null}:await skinPage(q,cursor);
    if(!current())return;
    const batch=data.items.filter(i=>{
     if(seen.current.has(i.id))return false;
     seen.current.add(i.id);return true;
    });
    const ready=await prepare(batch,current);
    if(!current())return;
    if(cursor)pages.current.add(cursor);
    const next=data.next&&!pages.current.has(data.next)?data.next:null;
    // An empty page adds no scroll distance, so the user is still at the bottom.
    if(!ready.length&&next){
     if(skipped<2){cursor=next;continue}
     setAfter(next);setError('No previews on these pages.');break;
    }
    setItems(old=>cursor?[...old,...ready]:ready);
    setAfter(next);
    break;
   }
  }catch(e){if(current())setError(String(e))}
  finally{if(current()){paging.current=false;setLoading(false)}}
 }
 useEffect(()=>{
  const seq=++generation.current;
  activeQuery.current=byPlayer?player.trim():query.trim();
  pages.current.clear();seen.current.clear();paging.current=false;
  setItems([]);setAfter(null);setNotice('');setError('');
  if(list.current)list.current.scrollTop=0;
  const q=activeQuery.current;
  setLoading(!byPlayer||!!q);
  const timer=byPlayer&&!q?undefined:setTimeout(()=>void load(q,null,seq),!byPlayer&&q?180:0);
  return()=>{clearTimeout(timer);generation.current++};
 },[query,byPlayer,player,attempt]);
 useEffect(()=>{
  alive.current=true;const node=list.current!;
  const measure=()=>setViewport({width:node.clientWidth,height:node.clientHeight,top:node.scrollTop});
  const observer=new ResizeObserver(measure);observer.observe(node);node.addEventListener('scroll',measure,{passive:true});measure();
  return()=>{alive.current=false;observer.disconnect();node.removeEventListener('scroll',measure)};
 },[]);
 // Rebuild only thumbnails evicted while browsing much later pages.
 useEffect(()=>{
  let active=true;
  const missing=visible.filter(i=>!thumbnails.has(i.id));
  if(missing.length)void prepare(missing,()=>active).then(ready=>{
   if(active&&ready.length<missing.length)setItems(old=>old.filter(i=>!missing.includes(i)||ready.includes(i)));
  });
  return()=>{active=false};
 },[visibleKey]);
 function more(){
  if(after&&!loading&&!error)void load(activeQuery.current,after,generation.current);
 }
 async function collect(entry:Entry,button:HTMLButtonElement){
  if(addingId.current||added.has(entry.id))return;
  const origin=button.getBoundingClientRect();addingId.current=entry.id;setAdding(entry.id);setNotice('');
  try{
   const s=entry.player??await previewSkin(entry.id);
   const duplicate=saved.some(i=>i.skin===s.png&&i.model===s.model);
   const rows=duplicate?saved:await call<SavedSkin[]>('skin_library_import',{name:s.name||'MineSkin',pngBase64:s.png.split(',')[1],model:s.model,preserveVariant:true});
   if(!alive.current)return;
   setAdded(old=>new Set(old).add(entry.id));onSaved(rows,origin,!duplicate);
   setNotice(duplicate?'Already in My skins.':'Added to My skins.');
  }catch(e){if(alive.current)setNotice(String(e))}finally{addingId.current='';if(alive.current)setAdding('')}
 }
 return <section className="skin-catalog" data-player={byPlayer}>
 <form className="catalog-tools" onSubmit={e=>{e.preventDefault();if(byPlayer&&query.trim()){setPlayer(query.trim());setAttempt(n=>n+1)}}}>
  <div role="group" aria-label="Search by">{['Keywords','Player ID'].map((label,n)=><button key={label} type="button" aria-pressed={byPlayer===!!n} onClick={()=>{if(byPlayer!==!!n){setByPlayer(!!n);setQuery('');setPlayer('')}}}>{label}</button>)}</div>
  <label className="catalog-search"><Search size={16}/><input type="search" aria-label={byPlayer?'Java name prefix or UUID':'Search public skins'} placeholder={byPlayer?'Java name prefix or UUID':'Search skins'} value={query} onChange={e=>{setQuery(e.target.value);if(byPlayer)setPlayer('')}}/></label>
  {byPlayer&&<button type="submit" className="primary" disabled={!query.trim()||(loading&&player===query.trim())}>Search</button>}
 </form>
 <div className="skin-results" ref={list} tabIndex={0} aria-busy={loading}
  onScroll={e=>{const el=e.currentTarget;if(el.scrollTop>0&&el.scrollTop+el.clientHeight>=el.scrollHeight-1)more()}}
  onWheel={e=>{if(e.deltaY>0&&contentHeight<=viewport.height)more()}}>
 <div className="skin-results-space" style={{height:contentHeight}}>
 <div className="skin-results-grid" style={{transform:'translateY('+first*rowHeight+'px)',gridTemplateColumns:'repeat('+columns+',minmax(0,1fr))'}}>
 {visible.map((i,n)=><article className="catalog-skin" key={i.id}><div className="catalog-model">{thumbs.get(i.id)?<img src={thumbs.get(i.id)} alt=""/>:<i className="catalog-placeholder" aria-hidden="true"/>}</div>
 <span className="catalog-name">{i.name||'Skin '+(first*columns+n+1)}</span>
 <button className="skin-download" aria-label={'Download '+(i.name||'skin')} onClick={async()=>{try{const r=await call<{path:string}>('browse_skins',i.player?{op:'download-player',id:i.player.name,png:i.player.png.split(',')[1]}:{op:'download',id:i.id});setNotice('Downloaded to '+r.path)}catch(e){setNotice(String(e))}}}><Download size={15}/></button>
 <button className="skin-add" aria-label={'Add '+(i.name||'skin')+' to My skins'} aria-pressed={added.has(i.id)} disabled={!!adding||added.has(i.id)} onClick={e=>void collect(i,e.currentTarget)}>{added.has(i.id)?<Check size={18}/>:<Plus size={18}/>}</button></article>)}
 </div></div>{loading&&<p role="status">Loading skins…</p>}{error?<p role="alert">{error} <button onClick={()=>after?void load(activeQuery.current,after,generation.current):setAttempt(n=>n+1)}>Retry</button></p>:!loading&&!items.length&&!after&&<p role="status">{byPlayer&&!player?'Search by the start of a Java player name or enter a UUID.':'No skins found.'}</p>}
 {after&&!error&&!loading&&contentHeight<=viewport.height&&<button className="secondary catalog-more" onClick={more}>Load more</button>}</div>
 {notice&&<output>{notice}</output>}</section>;
}
