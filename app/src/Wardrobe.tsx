import {lazy,Suspense,useEffect,useState} from 'react';
import {Pencil,Plus,Trash2} from 'lucide-react';
import {call} from './bridge';
import type {Account} from './model';
import type {AccountSnapshot} from './AccountControls';
import './wardrobe.css';

import {saveCape,capePixels,deleteCape,listCapes,encodePixels,type LocalCape} from './localCapes';
import type {CapeDrawing} from './cape/studio.js';
const CapeEditor=lazy(()=>import('./CapeEditor').then(m=>({default:m.CapeEditor})));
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
export function CloudWardrobe(props:Props & {capesOnly?:boolean}){
 const {account,onSignIn}=props;const [library,setLibrary]=useState<Library|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [drawing,setDrawing]=useState<CapeDrawing|null|undefined>();
 const scope=account.accountId||account.uuid||account.name;
 const eligible=account.type==='microsoft'||account.type==='unbox';
 const [local,setLocal]=useState<LocalCape[]>([]);
 const refresh=()=>command<Library>(account,'list').then(setLibrary);
 useEffect(()=>{let alive=true;listCapes(scope).then(rows=>{if(alive)setLocal(rows)}).catch(e=>{if(alive)setError(message(e))});
  if(eligible)command<Library>(account,'list').then(l=>{if(alive)setLibrary(l)}).catch(e=>{if(alive)setError(message(e))});
  return()=>{alive=false}
 },[scope,eligible]);
 const cloudItems=library?.items||[],items=[...local,...cloudItems.filter(i=>!local.some(c=>c.id===i.id))];
 const localItem=(id:string)=>local.find(c=>c.id===id);
 async function edit(item:Item){
  const bytes=localItem(item.id)?await capePixels(scope,item.id):decode((await command<Atlas>(account,'read',{id:item.id})).pixels);
  setDrawing({name:item.name,width:item.width,bytes});
 }
 async function equip(item:Item){
  if(library?.equipped===item.id)await command(account,'equip',{id:null});
  else if(localItem(item.id))await command(account,'wear',{kind:'cape',name:item.name,width:item.width,height:item.height,pixels:encodePixels(await capePixels(scope,item.id))});
  else await command(account,'equip',{id:item.id});
  await refresh();
 }
 async function remove(item:Item){
  if(cloudItems.some(i=>i.id===item.id)){await command(account,'remove',{id:item.id});await refresh()}
  if(localItem(item.id)){await deleteCape(scope,item.id);setLocal(await listCapes(scope))}
 }
 async function run(fn:()=>Promise<void>){setBusy(true);setError('');setNotice('');try{await fn()}catch(e){setError(message(e))}finally{setBusy(false)}}
 if(drawing!==undefined)return <Suspense fallback={<p role="status">Opening editor…</p>}><CapeEditor initial={drawing??undefined} accountId={account.accountId||account.uuid||account.name} onBack={()=>setDrawing(undefined)} onSave={async(name,width,pixels)=>{await saveCape(scope,name,width,pixels);setLocal(await listCapes(scope))}}/></Suspense>;
 return <section className="cloud-wardrobe" aria-label="My wardrobe"><header className="wardrobe-tools"><h2>{props.capesOnly?'Capes':'My wardrobe'}</h2>{!props.capesOnly&&<button className="primary" onClick={()=>setDrawing(null)}><Plus size={16}/>Create cape</button>}</header>
 {eligible&&!library&&!local.length&&!error&&<p role="status">Loading wardrobe…</p>}
 {(library||!eligible)&&!items.some(i=>!props.capesOnly||i.kind==='cape')&&<p>{props.capesOnly?'No capes yet.':'Your wardrobe is empty.'}</p>}
 <div className="wardrobe-grid">{items.filter(i=>!props.capesOnly||i.kind==='cape').map(item=><article className="wardrobe-item" key={item.id}>
  <img alt="" src={png({width:item.kind==='cape'?10:8,height:item.kind==='cape'?16:8,pixels:item.preview})}/><strong>{item.name}</strong>
  <div><button className="secondary" disabled={busy||!eligible} title={eligible?undefined:"Sign in with Minecraft or Unbox to equip"} onClick={()=>void run(async()=>{
   if(item.kind==='cape')await equip(item);
   else {const atlas=await command<Atlas>(account,'read',{id:item.id});await applySkin(props,{id:item.id,name:item.name,png:png(atlas),model:item.model});setNotice('Skin applied.')}
  })}>{item.kind==='skin'?'Apply':library?.equipped===item.id?'Unequip':'Equip'}</button>
  {item.kind==='cape'&&!props.capesOnly&&<button className="icon-btn" title="Edit cape" aria-label={'Edit '+item.name} disabled={busy} onClick={()=>void run(()=>edit(item))}><Pencil size={15}/></button>}
  <button className="icon-btn" aria-label={'Remove '+item.name} disabled={busy} onClick={()=>void run(()=>remove(item))}><Trash2 size={15}/></button></div>
 </article>)}</div>
 {!library&&error&&<button className="secondary" onClick={()=>onSignIn()}>Account settings</button>}{error&&<p className="error" role="alert">{error} <button className="text-button" onClick={()=>void run(async()=>{setLocal(await listCapes(scope));if(eligible)await refresh()})}>Retry</button></p>}{notice&&<p role="status">{notice}</p>}
 </section>
}
