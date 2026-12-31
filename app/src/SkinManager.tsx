import {lazy,Suspense,useEffect,useRef,useState} from 'react';
import type {SkinSource} from './SkinEditor';
import {Brush,Plus,FolderOpen,Pencil,LoaderCircle,Trash2} from 'lucide-react';
import {call,native} from './bridge';
import type {Account} from './model';
import type {AccountSnapshot} from './AccountControls';
import {SavedSkinPreview,SkinPreview,useSkinThumbnails} from './SkinPreview';
import {CapeLimit,encodePixels,saveCape,type CapeSlot} from './localCapes';
import {usePlus} from './Plus';
import type {CapeDrawing} from './cape/studio.js';
import {CloudWardrobe} from './Wardrobe';
import {SkinCatalog,type SavedSkin} from './SkinCatalog';
import './skin-workspace.css';
import {LogoLibrary} from './LogoLibrary';
import {AccountLogo} from './AccountLogo';
const SkinEditor=lazy(()=>import('./SkinEditor').then(m=>({default:m.SkinEditor})));
const CapeEditor=lazy(()=>import('./CapeEditor').then(m=>({default:m.CapeEditor})));
type Draft={skin:string;name:string;height:number};
export function SkinManager({account,onAccount,onSignIn}:{account:Account;onAccount:(a:Account|null)=>Promise<void>;onSignIn:()=>void}){
 const scope=account.accountId||account.uuid||account.name;
 const key='unbox.skin-tabs.'+scope;
 const {plus,openPlus}=usePlus();
 const [skinDrawing,setSkinDrawing]=useState<SkinSource|null|undefined>();
 const [drawing,setDrawing]=useState<CapeDrawing|null|undefined>();
 const [saveLabel,setSaveLabel]=useState<string>();
 const editing=useRef<{slot?:CapeSlot;occupied:boolean}>({occupied:false});
 function openEditor(initial:CapeDrawing|null,slot?:CapeSlot,occupied=false){
  editing.current={slot,occupied};setDrawing(initial);
  setSaveLabel(slot?.cloud?(slot.wornId?'Update equipped cape':'Save to cloud'):undefined);
 }
 async function saveDrawing(name:string,width:number,pixels:Uint8ClampedArray){
  const editor=editing.current,slot=editor.slot;
  if(slot?.cloud){
   const op=slot.id.startsWith('worn:')?'wear':'save';
   const result=await call<{id:string}>('wardrobe',{accountId:scope,op,args:{
    kind:'cape',name,width,height:width/2,pixels:encodePixels(pixels),replaceId:slot.id
   }});
   editor.slot={id:result.id,cloud:true};
   return op==='wear'?'Equipped cape updated':'Saved in cloud wardrobe';
  }
  try{
   if(!slot&&editor.occupied&&!plus)throw new CapeLimit();
   const saved=await saveCape(scope,name,width,pixels,plus,slot);
   editor.slot={id:saved.id,wornId:slot?.wornId};
   return 'Saved on this device';
  }catch(e){if(e instanceof CapeLimit&&alive.current)openPlus();throw e}
 }
 const renderThumbnail=useSkinThumbnails();
 const [tab,setTab]=useState(()=>sessionStorage.getItem(key)||'My skins'),[category,setCategory]=useState('Skin');
 const [unread,setUnread]=useState(()=>Number(localStorage.getItem(key+'.unread'))||0);
 const [applied,setApplied]=useState(false),applyTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
 const myTab=useRef<HTMLButtonElement>(null);
 function openTab(t:string){setSkinDrawing(undefined);setDrawing(undefined);setTab(t);sessionStorage.setItem(key,t);if(t==='My skins'){setUnread(0);localStorage.removeItem(key+'.unread')}}
 useEffect(()=>{if(tab==='My skins'){setUnread(0);localStorage.removeItem(key+'.unread')}},[key,tab]);
 useEffect(()=>()=>clearTimeout(applyTimer.current),[]);
 function collected(rows:SavedSkin[],origin:DOMRect,isNew:boolean){
  setSaved(rows);if(!isNew)return;
  setUnread(n=>{localStorage.setItem(key+'.unread',String(n+1));return n+1});
  const target=myTab.current;
  if(!target||matchMedia('(prefers-reduced-motion: reduce)').matches||target.closest('.reduce-motion,.reduced-motion'))return;
  const rect=target.getBoundingClientRect(),dot=document.createElement('i');dot.className='skin-collect-dot';
  dot.style.left=origin.x+origin.width/2+'px';dot.style.top=origin.y+origin.height/2+'px';document.body.append(dot);
  const dx=rect.right-origin.x-origin.width/2,dy=rect.top-origin.y-origin.height/2;
  dot.animate([{transform:'translate(0,0)',opacity:1},{transform:'translate('+dx+'px,'+dy+'px) scale(.5)',opacity:0}],{duration:340,easing:'ease-out'}).finished.finally(()=>dot.remove());
 }
 function success(){clearTimeout(applyTimer.current);setApplied(true);applyTimer.current=setTimeout(()=>setApplied(false),2000)}

 const [saved,setSaved]=useState<SavedSkin[]>([]),[selected,setSelected]=useState(''),[draft,setDraft]=useState<Draft|null>(null),[model,setModel]=useState<'classic'|'slim'>('classic'),[busy,setBusy]=useState(false),[loading,setLoading]=useState(native),[error,setError]=useState(''),[notice,setNotice]=useState(''),[rename,setRename]=useState<SavedSkin|null>(null),[renamePlayer,setRenamePlayer]=useState(false),[name,setName]=useState('');
 const input=useRef<HTMLInputElement>(null),alive=useRef(true);useEffect(()=>{alive.current=true;let canceled=false;setLoading(native);setSelected('');setDraft(null);
  const load=async()=>{try{if(!native)return;const initial=await call<SavedSkin[]>('skin_library_list');if(canceled)return;setSaved(initial);let current=account,skins=initial;
   if(account.type==='microsoft'&&!account.needsSignIn){try{const result=await call<AccountSnapshot>('auth_refresh_profile',{accountId:account.accountId});if(canceled)return;if(result.account){current=result.account;await onAccount(current);if(current.skin&& !initial.some(s=>s.skin===current.skin&&s.model===current.skinModel))skins=await call<SavedSkin[]>('skin_library_list')}}catch(e){if(!canceled)setError(`Could not refresh your current skin: ${String(e)}`)}}
   if(canceled)return;if(skins!==initial)setSaved(skins);const active=skins.find(s=>s.skin===current.skin&&s.model===(current.skinModel||'classic'));const display=active||(!current.skin?skins[0]:undefined);setSelected(display?.id||'');setModel(display?.model||current.skinModel||'classic');
  }catch(e){if(!canceled)setError(String(e))}finally{if(!canceled)setLoading(false)}};void load();return()=>{canceled=true;alive.current=false}},[account.accountId]);
 const run=async(fn:()=>Promise<void>)=>{if(busy||loading)return;setBusy(true);setError('');setNotice('');try{await fn()}catch(e){if(alive.current)setError(String(e))}finally{if(alive.current)setBusy(false)}};
 const choose=async(file?:File)=>{if(!file)return;await run(async()=>{if(file.size>1024*1024||!file.name.toLowerCase().endsWith('.png'))throw Error('Choose a PNG under 1 MB.');const skin=await new Promise<string>((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result));r.onerror=()=>reject(Error('Could not read skin'));r.readAsDataURL(file)});const image=new Image();image.src=skin;await image.decode();if(image.width!==64||![32,64].includes(image.height)||account.type==='local'&&image.height!==64)throw Error('Use a 64 × 64 skin (Microsoft also supports 64 × 32).');if(alive.current){setDraft({skin,name:file.name,height:image.height});setModel('classic')}})};
 const chosen=saved.find(s=>s.id===selected);const preview=draft?{skin:draft.skin,skinModel:model}:chosen?{skin:chosen.skin,skinModel:model}:{};
 return <><header className="page-header skins-heading"><h1>SKINS</h1><nav className="wardrobe-tabs" aria-label="Skin and cape library">{['My skins','Browse skins','My wardrobe'].map(t=><button ref={t==='My skins'?myTab:undefined} key={t} aria-pressed={tab===t} onClick={()=>openTab(t)}>{t}{t==='My skins'&&unread>0&&<sup>+{unread}</sup>}</button>)}</nav></header>
 {skinDrawing!==undefined?<Suspense fallback={<p role="status">Opening editor…</p>}>
  <SkinEditor accountId={scope} initial={skinDrawing??undefined} onBack={()=>setSkinDrawing(undefined)}
   onSave={native?async source=>{
    const next=await call<SavedSkin[]>('skin_library_import',{name:source.name,pngBase64:source.skin.split(',')[1],model:source.model,preserveVariant:true});
    setSaved(next);setSelected(next.find(s=>s.skin===source.skin&&s.model===source.model)?.id||'');
    setDraft(null);setModel(source.model);setCategory('Skin');
   }:undefined}/>
 </Suspense>:drawing!==undefined?<Suspense fallback={<p role="status">Opening editor…</p>}><CapeEditor initial={drawing??undefined} accountId={scope} saveLabel={saveLabel} onBack={()=>setDrawing(undefined)} onSave={saveDrawing}/></Suspense>
 :tab==='My wardrobe'?<CloudWardrobe {...{account,onAccount,onSignIn}} onEdit={openEditor}/>:tab==='Browse skins'?<SkinCatalog saved={saved} onSaved={collected}/>:<div className="skin-workspace skin-library-v2"><aside className="skin-rail" aria-label="Skin library">
  <button className="icon-btn" aria-label="Create skin" title="Create skin" disabled={busy||loading} onClick={()=>setSkinDrawing(null)}><Brush size={21}/></button>
  {(draft||chosen||account.skin)&&<button className="icon-btn" aria-label="Edit skin" title="Edit skin" disabled={busy||loading}
   onClick={()=>setSkinDrawing({name:draft?.name||chosen?.name||account.name,skin:draft?.skin||chosen?.skin||account.skin!,model})}><Pencil size={20}/></button>}
  <button className="icon-btn" aria-label="Open skin folder" title="Open skin folder" disabled={!native} onClick={()=>run(async()=>{await call('skin_library_folder')})}><FolderOpen size={21}/></button><button className="icon-btn" aria-label="Import skin" title="Import skin" disabled={!native||busy||loading} onClick={()=>input.current?.click()}><Plus size={23}/></button><input aria-label="Choose PNG skin" ref={input} hidden type="file" accept="image/png,.png" onChange={e=>{void choose(e.target.files?.[0]);e.target.value=''}}/></aside>
 <section className="skin-stage"><header className="skin-identity"><AccountLogo/><strong>{account.name}</strong>{account.type==='local'&&<><span className="offline-mark" title="Local player" aria-label="Local player">N</span><button className="icon-btn" aria-label="Change player name" onClick={()=>{setRenamePlayer(true);setRename(null);setName(account.name)}}><Pencil size={16}/></button></>}</header><SkinPreview account={{...account,...preview}}/>
 {(draft||chosen)&&<fieldset className="skin-arm-control" disabled={busy||loading}><legend>Arm model</legend><span>Classic</span><button type="button" role="switch" aria-label="Slim arms" aria-checked={model==='slim'} className={`toggle ${model==='slim'?'on':''}`} disabled={busy||loading||draft?.height===32||!draft&&!!chosen&&skinHeight(chosen.skin)===32} onClick={()=>setModel(model==='slim'?'classic':'slim')}><span/></button><span>Slim</span></fieldset>}
 {draft?<div className="skin-import"><button className="primary" disabled={busy||loading} onClick={()=>run(async()=>{const next=await call<SavedSkin[]>('skin_library_import',{name:draft.name,pngBase64:draft.skin.split(',')[1],model});setSaved(next);setSelected(next.find(s=>s.skin===draft.skin&&s.model===model)?.id||'');setDraft(null)})}>Save skin</button><button className="text-button" disabled={busy||loading} onClick={()=>setDraft(null)}>Cancel</button></div>:<button className={'primary skin-apply'+(applied?' applied':'')} disabled={!native||busy||loading||!selected||account.needsSignIn} onClick={()=>run(async()=>{const result=await call<AccountSnapshot>('skin_library_apply',{accountId:account.accountId,id:selected,model});await onAccount(result.account);const skins=await call<SavedSkin[]>('skin_library_list');setSaved(skins);setSelected(skins.find(s=>s.skin===result.account?.skin&&s.model===model)?.id||selected);success()})}>{busy&&<LoaderCircle className="spin" size={16}/>}<span>{applied?'Applied':'Apply selected'}</span>{applied&&<i className="apply-rays" aria-hidden="true">{Array.from({length:16},(_,n)=><i key={n} style={{transform:'rotate('+n*22.5+'deg)',left:(50+50*Math.cos(n*Math.PI/8))+'%',top:(50+50*Math.sin(n*Math.PI/8))+'%'}}><b/></i>)}</i>}</button>}
 {loading&&<p className="skin-notice" role="status">Loading current skin…</p>}{account.needsSignIn&&<button className="secondary" onClick={onSignIn}>Sign in again</button>}{error&&<p className="error" role="alert">{error}</p>}{notice&&<p className="skin-notice" role="status">{notice}</p>}
 {(rename||renamePlayer)&&<form className="skin-rename" onSubmit={e=>{e.preventDefault();void run(async()=>{if(rename){setSaved(await call('skin_library_rename',{id:rename.id,name:name.trim()}))}else{const r=await call<AccountSnapshot>('auth_local_rename',{accountId:account.accountId,name:name.trim()});await onAccount(r.account)}setRename(null);setRenamePlayer(false)})}}><label>{rename?'Skin name':'Player name'}<input autoFocus required value={name} maxLength={rename?48:16} pattern={rename?undefined:'[A-Za-z0-9_]{1,16}'} onChange={e=>setName(e.target.value)}/></label><button className="primary" disabled={busy||loading}>Save</button><button type="button" className="text-button" disabled={busy||loading} onClick={()=>{setRename(null);setRenamePlayer(false)}}>Cancel</button></form>}
 </section><section className="skin-assets"><nav aria-label="Asset category">{['Skin','Logo','Cape'].map(t=><button key={t} aria-pressed={category===t} onClick={()=>setCategory(t)}>{t}</button>)}</nav>{category==='Skin'?<><div className="saved-skin-grid" aria-label="Saved skins">{saved.map(s=><button className="skin-choice" key={s.id} disabled={busy||loading} title={s.name} aria-label={`Preview ${s.name}`} aria-pressed={selected===s.id} onClick={()=>{setSelected(s.id);setModel(s.model);setDraft(null)}}><SavedSkinPreview skin={s.skin} model={s.model} render={renderThumbnail}/></button>)}</div>
 {chosen&&<div className="skin-selection-actions"><button className="icon-btn" title="Rename selected skin" aria-label={`Rename ${chosen.name}`} onClick={()=>{setRename(chosen);setName(chosen.name);setRenamePlayer(false)}}><Pencil size={15}/></button><button className="icon-btn" title="Remove selected skin" aria-label={`Remove ${chosen.name}`} disabled={busy||loading} onClick={()=>run(async()=>{setSaved(await call('skin_library_delete',{id:chosen.id}));setSelected('')})}><Trash2 size={15}/></button></div>}{!saved.length&&<p>No saved skins yet.</p>}</>:category==='Logo'?<LogoLibrary account={account}/>:<CloudWardrobe {...{account,onAccount,onSignIn}} capesOnly onEdit={openEditor}/>}</section></div>}</>
}

// PNG IHDR height (validated on import and again by the native backend).
function skinHeight(skin:string){try{const bytes=atob(skin.split(',')[1]);return bytes.charCodeAt(23)}catch{return 64}}
