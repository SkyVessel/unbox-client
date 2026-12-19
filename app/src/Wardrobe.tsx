import {memo,useEffect,useRef,useState} from 'react';
import {LockKeyhole,Pencil,Plus,Trash2} from 'lucide-react';
import {call} from './bridge';
import {usePlus} from './Plus';
import type {Account} from './model';
import type {AccountSnapshot} from './AccountControls';
import './wardrobe.css';

import {capePixels,deleteCape,listCapes,encodePixels,type LocalCape,type CapeSlot} from './localCapes';
import type {CapeDrawing} from './cape/studio.js';
type Model='classic'|'slim';
type Skin={id:string;name:string;png:string;model:Model};
type Item={id:string;name:string;kind:'skin'|'cape';model:Model;width:number;height:number;preview:string};
type Library={items:Item[];equipped:string|null};
type Atlas={width:number;height:number;pixels:string};
type Props={account:Account;onAccount:(a:Account|null)=>Promise<void>;onSignIn:()=>void};

function decode(pixels:string){return Uint8ClampedArray.from(atob(pixels),c=>c.charCodeAt(0))}
function png({width,height,pixels}:Atlas){
 const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
 canvas.getContext('2d')!.putImageData(new ImageData(decode(pixels),width,height),0,0);return canvas.toDataURL('image/png');
}
// The list already contains the outside face. Extrude its edge pixels without fetching the atlas.
const ItemPreview=memo(function ItemPreview({kind,preview}:Pick<Item,'kind'|'preview'>){
 if(kind==='skin')return <img alt="" src={png({width:8,height:8,pixels:preview})}/>;
 const src=png({width:10,height:16,pixels:preview});
 return <span className="cape-model" aria-hidden="true">
  <img alt="" src={src}/><span className="cape-side"><img alt="" src={src}/></span>
  <span className="cape-top"><img alt="" src={src}/></span>
 </span>;
});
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
export function CloudWardrobe(props:Props & {capesOnly?:boolean;onEdit:(drawing:CapeDrawing|null,slot?:CapeSlot,occupied?:boolean)=>void}){
 const {plus,openPlus}=usePlus();
 const {account,onSignIn}=props;const [library,setLibrary]=useState<Library|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [selection,setSelection]=useState('');
 const active=useRef(true);
 useEffect(()=>{active.current=true;return()=>{active.current=false}},[]);
 const scope=account.accountId||account.uuid||account.name;
 const eligible=account.type==='microsoft'||account.type==='unbox';
 const [local,setLocal]=useState<LocalCape[]>([]),[loading,setLoading]=useState(true);
 const refresh=()=>command<Library>(account,'list').then(setLibrary);
 useEffect(()=>{let alive=true;
  const failed=(e:unknown)=>{if(alive)setError(message(e))};
  void Promise.all([
   listCapes(scope).then(rows=>{if(alive)setLocal(rows)}).catch(failed),
   eligible&&command<Library>(account,'list').then(l=>{if(alive)setLibrary(l)}).catch(failed)
  ]).then(()=>{if(alive)setLoading(false)});
  return()=>{alive=false}
 },[scope,eligible]);
 const cloudItems=library?.items||[];
 const localIds=new Set(local.flatMap(c=>c.wornId?[c.id,c.wornId]:[c.id]));
 const items=[...local,...cloudItems.filter(i=>!localIds.has(i.id))];
 const occupied=items.some(item=>item.kind==='cape'),full=!plus&&occupied;
 const localItem=(id:string)=>local.find(c=>c.id===id);
 async function edit(item:Item){
  const saved=localItem(item.id);
  const bytes=saved?await capePixels(scope,item.id):decode((await command<Atlas>(account,'read',{id:item.id})).pixels);
  if(active.current)props.onEdit({name:item.name,width:item.width,bytes},{
   id:item.id,cloud:!saved,wornId:library?.equipped===item.id?item.id:saved?.wornId??(!library?item.id:undefined)
  });
 }
 async function equip(item:Item){
  if(library?.equipped===item.id)await command(account,'equip',{id:null});
  else if(localItem(item.id))await command(account,'wear',{kind:'cape',name:item.name,width:item.width,height:item.height,pixels:encodePixels(await capePixels(scope,item.id))});
  else await command(account,'equip',{id:item.id});
  await refresh();
 }
 async function remove(item:Item){
  const saved=localItem(item.id);
  const remote=cloudItems.find(i=>i.id===item.id||i.id===saved?.wornId&&!localItem(i.id));
  if(remote){await command(account,'remove',{id:remote.id});await refresh()}
  if(localItem(item.id)){await deleteCape(scope,item.id);setLocal(await listCapes(scope))}
 }
 async function run(fn:()=>Promise<void>){setBusy(true);setError('');setNotice('');try{await fn()}catch(e){setError(message(e))}finally{setBusy(false)}}
 const visible=props.capesOnly?items.filter(item=>item.kind==='cape'):items;
 const selected=visible.find(i=>i.id===selection)??visible.find(i=>i.id===library?.equipped)??visible[0];
 return <section className="cloud-wardrobe" aria-label={props.capesOnly?'Capes':'My wardrobe'}>
 <header className="wardrobe-tools"><h2>{props.capesOnly?'Capes':'My wardrobe'}</h2>
  {props.capesOnly&&selected&&<button className="primary" disabled={busy||!eligible||!library} title={eligible?selected.name:"Sign in with Minecraft or Unbox to equip"} onClick={()=>void run(()=>equip(selected))}>{library?.equipped===selected.id?'Unequip':'Equip'}</button>}
 </header>
 {eligible&&!library&&!local.length&&!error&&<p role="status">Loading wardrobe…</p>}
 <div className="wardrobe-grid">
  {visible.map(item=>item.kind==='cape'?
   <article className="catalog-skin wardrobe-cape" key={item.id}>
    {props.capesOnly&&<input type="radio" name="selected-cape" aria-label={'Select '+item.name} disabled={busy} checked={selected?.id===item.id} onChange={()=>setSelection(item.id)}/>}
    <div className="catalog-model"><ItemPreview kind="cape" preview={item.preview}/></div>
    <span className="catalog-name" title={item.name}>{item.name}</span>
    <button className="cape-remove" title="Remove cape" aria-label={'Remove '+item.name} disabled={busy} onClick={()=>void run(()=>remove(item))}><Trash2 size={15}/></button>
    <button className="cape-edit" title="Edit cape" aria-label={'Edit '+item.name} disabled={busy||loading&&!localItem(item.id)} onClick={()=>void run(()=>edit(item))}><Pencil size={15}/></button>
   </article>:
   <article className="wardrobe-item" key={item.id}>
    <ItemPreview kind={item.kind} preview={item.preview}/><strong>{item.name}</strong>
    <div><button className="secondary" disabled={busy||!eligible} onClick={()=>void run(async()=>{
     const atlas=await command<Atlas>(account,'read',{id:item.id});await applySkin(props,{id:item.id,name:item.name,png:png(atlas),model:item.model});setNotice('Skin applied.');
    })}>Apply</button>
    <button className="icon-btn" aria-label={'Remove '+item.name} disabled={busy} onClick={()=>void run(()=>remove(item))}><Trash2 size={15}/></button></div>
   </article>)}
  <button className="wardrobe-create" title={full?'Go Pro for unlimited cape slots':'Create cape'} aria-label={full?'Unlock more cape slots':'Create cape'} disabled={busy||loading} onClick={()=>full?openPlus():props.onEdit(null,undefined,occupied)}>
   {full?<span className="cape-slot-full"><LockKeyhole size={23}/>Go Pro</span>:<Plus size={38} strokeWidth={1.6}/>}
  </button>
 </div>
 {!library&&error&&<button className="secondary" onClick={()=>onSignIn()}>Account settings</button>}{error&&<p className="error" role="alert">{error} <button className="text-button" onClick={()=>void run(async()=>{setLocal(await listCapes(scope));if(eligible)await refresh()})}>Retry</button></p>}{notice&&<p role="status">{notice}</p>}
 </section>
}
