import {useEffect,useRef,useState} from 'react';
import {Download,Palette,Trash2} from 'lucide-react';
import {call} from './bridge';
import {SkinFace,SkinPreview} from './SkinPreview';
import type {Account} from './model';
import type {AccountSnapshot} from './AccountControls';
import './wardrobe.css';

type Model='classic'|'slim';
type Skin={id:string;name:string;png:string;model:Model};
type Item={id:string;name:string;kind:'skin'|'cape';model:Model;width:number;height:number;preview:string};
type Library={items:Item[];equipped:string|null};
type Atlas={width:number;height:number;pixels:string};
type Props={account:Account;onAccount:(a:Account|null)=>Promise<void>;onSignIn:()=>void};

function encode(bytes:Uint8ClampedArray|Uint8Array){
 let string='';for(let i=0;i<bytes.length;i+=8192)string+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(string);
}
function decode(pixels:string){return Uint8ClampedArray.from(atob(pixels),c=>c.charCodeAt(0))}
function png({width,height,pixels}:Atlas){
 const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
 canvas.getContext('2d')!.putImageData(new ImageData(decode(pixels),width,height),0,0);return canvas.toDataURL('image/png');
}
async function skinAtlas(src:string):Promise<Atlas>{
 const image=new Image();image.src=src;await image.decode();const canvas=document.createElement('canvas');
 canvas.width=image.width;canvas.height=image.height;const c=canvas.getContext('2d')!;c.drawImage(image,0,0);
 return {width:canvas.width,height:canvas.height,pixels:encode(c.getImageData(0,0,canvas.width,canvas.height).data)};
}
function command<T>(account:Account,op:string,args:Record<string,unknown>={}){
 return call<T>('wardrobe',{accountId:account.accountId,op,args});
}
async function applySkin({account,onAccount}:Props,skin:Skin){
 // Native apply uses Minecraft Services for Microsoft accounts and the selected
 // local player for offline profiles. Both use the normal skin library flow.
 const skins=await call<Array<{id:string;skin:string}>>('skin_library_import',{name:skin.name||'MineSkin',pngBase64:skin.png.split(',')[1],model:skin.model});
 const entry=skins.find(s=>s.skin===skin.png);if(!entry)throw Error('Skin import failed.');
 const result=await call<AccountSnapshot>('skin_library_apply',{accountId:account.accountId,id:entry.id,model:skin.model});
 await onAccount(result.account);
}
function message(e:unknown){return e instanceof Error?e.message:String(e)}
export async function saveWardrobeSkin(account:Account,name:string,src:string,model:Model){
 await command(account,'save',{kind:'skin',name,model,...await skinAtlas(src)});
}
export function SkinCatalog(props:Props){
 const {account}=props;
 const [items,setItems]=useState<Array<{id:string;name:string;texture:string}>>([]),[after,setAfter]=useState<string|null>(null),[query,setQuery]=useState(''),[filter,setFilter]=useState('');
 const [picked,setPicked]=useState<Skin|null>(null),[notice,setNotice]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const current=useRef(0),detail=useRef(0);
 async function load(q:string,after:string|null){
  const seq=++current.current;setBusy(true);setError('');
  try{const data=await call<{items:typeof items;next:string|null}>('browse_skins',{op:'list',id:after,search:q});if(seq!==current.current)return;
   setItems(old=>after?[...old,...data.items.filter(i=>!old.some(o=>o.id===i.id))]:data.items);setAfter(data.next);
  }catch(e){if(seq===current.current)setError(message(e))}finally{if(seq===current.current)setBusy(false)}
 }
 useEffect(()=>{void load(filter,null);return()=>{current.current++;detail.current++}},[filter]);
 async function pick(id:string){
  const seq=++detail.current;setPicked(null);setError('');setNotice('');
  try{const skin=await call<Skin>('browse_skins',{op:'preview',id});if(seq===detail.current)setPicked(skin)}catch(e){if(seq===detail.current)setError(message(e))}
 }
 async function act(fn:()=>Promise<string>){setBusy(true);setError('');setNotice('');try{setNotice(await fn())}catch(e){setError(message(e))}finally{setBusy(false)}}
 return <section className="wardrobe-browser"><div className="wardrobe-column">
  <form className="wardrobe-tools" onSubmit={e=>{e.preventDefault();if(filter===query.trim())void load(filter,null);else setFilter(query.trim())}}>
   <label htmlFor="skin-query">MineSkin</label><input id="skin-query" type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search public skins"/><button className="secondary">Search</button>
  </form>
  <div className="wardrobe-grid">{items.map((i,n)=><button className="wardrobe-tile" key={i.id} aria-label={'Preview '+(i.name||i.id)} aria-pressed={picked?.id===i.id} onClick={()=>void pick(i.id)}><SkinFace skin={i.texture}/><span>{i.name||'Skin '+(n+1)}</span></button>)}</div>
  {!busy&&!items.length&&!error&&<p>No skins found.</p>}{after&&<button className="secondary" disabled={busy} onClick={()=>void load(filter,after)}>Load more</button>}
 </div><aside className="wardrobe-details">
  {picked?<><h3>{picked.name||'MineSkin'}</h3><SkinPreview account={{...account,skin:picked.png,skinModel:picked.model}}/>
   <button className="primary" disabled={busy||account.needsSignIn} onClick={()=>void act(async()=>{await applySkin(props,picked);return 'Skin applied.'})}>{account.type==='microsoft'?'Apply to Minecraft account':'Apply skin'}</button>
   <button className="secondary" disabled={busy} onClick={()=>void act(async()=>{const r=await call<{path:string}>('browse_skins',{op:'download',id:picked.id});return 'Downloaded to '+r.path})}><Download size={15}/>Download PNG</button>
   <button className="secondary" disabled={busy} onClick={()=>void act(async()=>{await saveWardrobeSkin(account,picked.name||'MineSkin',picked.png,picked.model);return 'Saved to your wardrobe.'})}>Save to wardrobe</button>
  </>:<p>Select a skin to preview it.</p>}
  {busy&&<p role="status">Loading…</p>}{notice&&<p role="status">{notice}</p>}{error&&<p className="error" role="alert">{error}</p>}
 </aside></section>
}
export function CloudWardrobe(props:Props){
 const {account,onSignIn}=props;const [library,setLibrary]=useState<Library|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [editor,setEditor]=useState<{item?:Item;atlas?:Atlas}|null>(null);const frame=useRef<HTMLIFrameElement>(null);
 const refresh=()=>command<Library>(account,'list').then(setLibrary);
 useEffect(()=>{let alive=true;command<Library>(account,'list').then(l=>{if(alive)setLibrary(l)}).catch(e=>{if(alive)setError(message(e))});return()=>{alive=false}},[account.accountId]);
 async function run(fn:()=>Promise<void>){setBusy(true);setError('');setNotice('');try{await fn()}catch(e){setError(message(e))}finally{setBusy(false)}}
 useEffect(()=>{
  if(!editor)return;
  const receive=async(e:MessageEvent)=>{
   if(e.source!==frame.current?.contentWindow||e.origin!==location.origin)return;
   const reply=(data:object)=>frame.current?.contentWindow?.postMessage(data,location.origin==='null'?'*':location.origin);
   if(e.data?.type==='unbox:cape-ready'&&editor.item&&editor.atlas)reply({type:'unbox:cape-open',name:editor.item.name,width:editor.atlas.width,bytes:decode(editor.atlas.pixels)});
   if(e.data?.type!=='unbox:cape-save')return;
   try{const {name,width,pixels}=e.data;if(![64,128,256,512].includes(width)||!(pixels instanceof Uint8ClampedArray)||pixels.length!==width*width*2)throw Error('Invalid cape texture');
    await command(account,'save',{kind:'cape',name,width,height:width/2,pixels:encode(pixels)});await refresh();reply({type:'unbox:cape-saved'});
   }catch(err){reply({type:'unbox:cape-saved',error:message(err)})}
  };
  window.addEventListener('message',receive);return()=>window.removeEventListener('message',receive);
 },[account.accountId,editor]);
 return <section className="cloud-wardrobe" aria-label="My wardrobe"><header className="wardrobe-tools"><h2>My wardrobe</h2>
 {library&&<button className="primary" onClick={()=>setEditor({})}><Palette size={16}/>Cape Studio</button>}</header>
 {library&&!library.items.length&&<p>Your wardrobe is empty. Create a cape or save a skin.</p>}
 <div className="wardrobe-grid">{library?.items.map(item=><article className="wardrobe-item" key={item.id}>
  <img alt="" src={png({width:item.kind==='cape'?10:8,height:item.kind==='cape'?16:8,pixels:item.preview})}/><strong>{item.name}</strong>
  <div><button className="secondary" disabled={busy} onClick={()=>void run(async()=>{
   if(item.kind==='cape'){await command(account,'equip',{id:library.equipped===item.id?null:item.id});await refresh()}
   else {const atlas=await command<Atlas>(account,'read',{id:item.id});await applySkin(props,{id:item.id,name:item.name,png:png(atlas),model:item.model});setNotice('Skin applied.')}
  })}>{item.kind==='skin'?'Apply':library.equipped===item.id?'Unequip':'Equip'}</button>
  {item.kind==='cape'&&<button className="text-button" disabled={busy} onClick={()=>void run(async()=>{setEditor({item,atlas:await command<Atlas>(account,'read',{id:item.id})})})}>Edit</button>}
  <button className="icon-btn" aria-label={'Remove '+item.name} disabled={busy} onClick={()=>void run(async()=>{await command(account,'remove',{id:item.id});await refresh()})}><Trash2 size={15}/></button></div>
 </article>)}</div>
 {!library&&error&&<button className="secondary" onClick={()=>onSignIn()}>Account settings</button>}{error&&<p className="error" role="alert">{error} <button className="text-button" onClick={()=>void run(refresh)}>Retry</button></p>}{notice&&<p role="status">{notice}</p>}
 {editor&&<div className="cape-studio-modal" role="dialog" aria-modal="true" aria-label="Cape Studio"><button className="secondary" autoFocus onClick={()=>setEditor(null)}>Back to wardrobe</button><iframe ref={frame} src={'/cape-studio/index.html#'+encodeURIComponent(account.accountId||'')} title="Cape Studio editor"/></div>}
 </section>
}
