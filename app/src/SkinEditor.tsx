import {useEffect,useMemo,useRef,useState} from 'react';
import {ArrowLeft,Download,Upload,Undo2,Redo2,Plus,Grid2x2,Pencil,Eraser,PaintBucket,Pipette,FlipHorizontal2} from 'lucide-react';
import {inferModelType,loadSkinToCanvas} from 'skinview-utils';
import {setupPalette} from './cape/palette.js';
import {SkinCanvas,type Hit} from './SkinCanvas';
import {call,native} from './bridge';
import {blank,fill,remap,type Layer,type Model} from './skinAtlas';
import './cape-editor.css';
import './skin-editor.css';

export type SkinSource={skin:string;name:string;model:Model};
type Drawing={data:Uint32Array;model:Model;name:string};
type Props={accountId:string;initial?:SkinSource;onBack:()=>void;onSave?:(skin:SkinSource)=>Promise<void>};
const tools={Pencil,Eraser,Fill:PaintBucket,Picker:Pipette};
type Tool=keyof typeof tools;
const fresh=(model:Model):Drawing=>({model,data:blank(model),name:'Untitled skin'});

function texture(data:Uint32Array){
 const c=document.createElement('canvas');
 c.width=c.height=64;
 c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(data.buffer as ArrayBuffer),64,64),0,0);
 return c;
}
async function decode(skin:string,name:string,model?:Model):Promise<Drawing>{
 if(!skin.startsWith('data:image/png;base64,iVBORw0KGgo'))throw Error('Choose a PNG skin');
 const head=atob(skin.split(',')[1].slice(0,32));
 const header=new DataView(Uint8Array.from(head,c=>c.charCodeAt(0)).buffer);
 if(header.getUint32(16)!==64||![32,64].includes(header.getUint32(20)))throw Error('Choose a 64 × 64 or 64 × 32 skin');
 const img=new Image();img.src=skin;await img.decode();
 const c=document.createElement('canvas');c.width=c.height=64;
 if(img.height===32)loadSkinToCanvas(c,img);
 else c.getContext('2d')!.drawImage(img,0,0);
 const data=new Uint32Array(c.getContext('2d')!.getImageData(0,0,64,64).data.buffer);
 return {data,name:name.replace(/\.png$/i,'').slice(0,48),model:img.height===32?'classic':model??(inferModelType(c)==='slim'?'slim':'classic')};
}

export function SkinEditor({accountId,initial,onBack,onSave}:Props){
 const key='unbox-skin-v1:'+encodeURIComponent(accountId);
 const root=useRef<HTMLDivElement>(null),file=useRef<HTMLInputElement>(null);
 const [doc,setDoc]=useState(()=>fresh('classic')), [busy,setBusy]=useState(true);
 const [status,setStatus]=useState('');
 const [layer,setLayer]=useState<Layer>('base');
 const [separate,setSeparate]=useState(false),[reset,setReset]=useState(0);
 function fit(){setZoom(1);setReset(n=>n+1)}
 const [mirror,setMirror]=useState(false);
 const [grid,setGrid]=useState(true), [zoom,setZoom]=useState(1), [brush,setBrush]=useState(1);
 const [tool,setTool]=useState<Tool>('Pencil');
 const history=useRef<Drawing[]>([]),future=useRef<Drawing[]>([]);
 const color=useRef('#211e32'),pick=useRef<(hex:string)=>void>(()=>{});
 const singleClick=useRef(false);
 const stroke=useRef<{x:number;y:number}|null>(null);
 const [draft,setDraft]=useState<SkinSource>();
 const atlas=useMemo(()=>texture(doc.data),[doc.data]);
 const pending=useRef<Drawing|undefined>(undefined);
 function flushDraft(){
  if(!pending.current)return;
  const {name,model,data}=pending.current;
  try{
   localStorage.setItem(key,JSON.stringify({name,model,skin:texture(data).toDataURL()}));
   pending.current=undefined;
  }catch{setStatus('Draft unavailable. Export a PNG before leaving.')}
 }
 useEffect(()=>{
  if(!pending.current)return;
  const timer=setTimeout(flushDraft,180);
  return ()=>clearTimeout(timer);
 },[doc]);
 useEffect(()=>{
  window.addEventListener('pagehide',flushDraft);
  return ()=>{window.removeEventListener('pagehide',flushDraft);flushDraft()};
 },[key]);
 useEffect(()=>{
  const el=root.current!,palette=el.querySelector('#palette')!;
  palette.replaceChildren();
  pick.current=setupPalette(id=>el.querySelector<HTMLElement>('#'+id)!,hex=>{color.current=hex});
 },[]);
 useEffect(()=>{
  let live=true;
  async function start(){
   try{
    let raw:string|null=null;
   try{raw=localStorage.getItem(key)}catch{/* Draft storage can be unavailable. */}
    if(raw&&live){try{setDraft(JSON.parse(raw))}catch{setStatus("Saved draft could not be opened")}}
    if(initial){
     const loaded=await decode(initial.skin,initial.name,initial.model);
     if(live)setDoc(loaded);
    }
   }catch(e){if(live)setStatus(String(e))}
   finally{if(live)setBusy(false)}
  }
  void start();return ()=>{live=false};
 },[initial,key]);
 function change(next:Drawing,remember=true){
  if(remember){history.current=[...history.current.slice(-63),doc];future.current=[]}
  setDoc(next);setStatus('');
  pending.current=next;
 }
 function undo(redo=false){
  const from=redo?future:history,to=redo?history:future;
  const next=from.current.pop();if(!next)return;
  to.current.push(doc);change(next,false);
 }
 useEffect(()=>{
  const handler=(e:KeyboardEvent)=>{
   if(!(e.ctrlKey||e.metaKey)||e.target instanceof HTMLInputElement)return;
   if(['z','y'].includes(e.key.toLowerCase())){e.preventDefault();undo(e.shiftKey||e.key.toLowerCase()==='y')}
  };
  window.addEventListener('keydown',handler);
  return ()=>window.removeEventListener('keydown',handler);
 });
 async function load(source:SkinSource|File){
  setBusy(true);
  try{
   let next:Drawing;
   if(source instanceof File){
    if(source.size>1048576)throw Error('Choose a PNG under 1 MB');
    const url=await new Promise<string>((resolve,reject)=>{
     const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(Error('Cannot read skin'));reader.readAsDataURL(source);
    });
    next=await decode(url,source.name);
   }else next=await decode(source.skin,source.name,source.model);
   change(next);setLayer('base');fit();setDraft(undefined);
  }catch(e){setStatus(String(e))}finally{setBusy(false)}
 }
 async function save(library:boolean){
  const name=doc.name.trim()||'Untitled skin',skin=atlas.toDataURL();
  setBusy(true);
  try{
   if(library&&onSave){await onSave({name,skin,model:doc.model});setStatus('Saved to My skins')}
   else if(native){
    const result=await call<{path:string}>('export_skin',{name,png:skin.split(',')[1]});
    setStatus('Downloaded to '+result.path);
   }else{
    const a=document.createElement('a');a.href=skin;a.download=name+'.png';a.click();setStatus('PNG exported');
   }
  }catch(e){setStatus(String(e))}finally{setBusy(false)}
 }
 function paint({r,x,y}:Hit,start:boolean,continuous:boolean){
  if(start)singleClick.current=tool==='Fill'||tool==='Picker';
  if(busy||(!start&&singleClick.current))return;
  const p=(r.y+y)*64+r.x+x;
  if(tool==='Picker'){
   const rgb=atlas.getContext('2d')!.getImageData(r.x+x,r.y+y,1,1).data;
   if(!rgb[3])return;
   pick.current('#'+Array.from(rgb.slice(0,3),n=>n.toString(16).padStart(2,'0')).join(''));setTool('Pencil');return;
  }
  const data=doc.data.slice(),hex=color.current;
  const ink=tool==='Eraser'?(layer==='base'?0xffffffff:0):new Uint32Array(new Uint8Array([1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)).concat(255)).buffer)[0];
  if(tool==='Fill'){
   fill(data,r,p,ink);
   if(mirror)fill(data,r,p+r.w-1-2*x,ink);
  }
  else{
   const last=continuous&&stroke.current?stroke.current:{x,y};
   const steps=Math.max(1,Math.abs(last.x-x),Math.abs(last.y-y));
   for(let i=0;i<=steps;i++){
    const u=Math.round(last.x+(x-last.x)*i/steps)-Math.floor(brush/2);
    const v=Math.round(last.y+(y-last.y)*i/steps)-Math.floor(brush/2);
    for(let a=Math.max(0,u);a<Math.min(r.w,u+brush);a++)
     for(let b=Math.max(0,v);b<Math.min(r.h,v+brush);b++){
      const row=(r.y+b)*64+r.x;
      data[row+a]=ink;
      if(mirror)data[row+r.w-1-a]=ink;
     }
   }
   stroke.current={x,y};
  }
  change({...doc,data},start);
 }

 return <div className="cape-editor skin-editor" ref={root}>
  <header className="cape-toolbar">
   <button aria-label="Back to My skins" onClick={onBack}><ArrowLeft/></button>
   <input id="project" aria-label="Skin name" maxLength={48} value={doc.name} onChange={e=>change({...doc,name:e.target.value},false)}/>
   {draft&&<button disabled={busy} onClick={()=>void load(draft)}>Restore draft</button>}
   <button aria-label="Import PNG" title="Import PNG" disabled={busy} onClick={()=>file.current?.click()}><Upload/></button>
   <input ref={file} type="file" hidden accept="image/png" onChange={e=>{const f=e.target.files?.[0];if(f)void load(f);e.target.value=''}}/>
   <button aria-label="Export PNG" title="Export PNG" disabled={busy} onClick={()=>void save(false)}><Download/></button>
   {onSave&&<button className="primary" disabled={busy} onClick={()=>void save(true)}>Save to My skins</button>}
  </header>
  <div className="cape-layout">
   <section className="cape-work">
    <div className="cape-bar">
     <div id="views">
      {(['base','overlay'] as const).map(l=><button key={l} aria-pressed={layer===l} onClick={()=>setLayer(l)}>{l==='base'?'Base':'Outer layer'}</button>)}
      <button aria-pressed={separate} onClick={()=>{setSeparate(!separate);fit()}}>Separate parts</button>
     </div>
     <div className="cape-history">
      <button aria-label="Undo" disabled={!history.current.length} onClick={()=>undo()}><Undo2/></button>
      <button aria-label="Redo" disabled={!future.current.length} onClick={()=>undo(true)}><Redo2/></button>
      <button aria-label="New skin" title="New skin" disabled={busy} onClick={()=>{change(fresh(doc.model));fit();setLayer('base')}}><Plus/></button>
     </div>
    </div>
    <SkinCanvas atlas={atlas} model={doc.model} layer={layer} grid={grid} separate={separate}
     zoom={zoom} reset={reset} onZoom={setZoom} onPaint={paint}/>
    <div className="cape-bar">
     <div className="tools" role="toolbar" aria-label="Drawing tools">{(Object.keys(tools) as Tool[]).map(t=>{
      const Icon=tools[t];return <button key={t} aria-label={t} title={t} aria-pressed={tool===t} onClick={()=>setTool(t)}><Icon/></button>;
     })}<button title="Mirror on this face" aria-label="Mirror" aria-pressed={mirror} onClick={()=>setMirror(!mirror)}><FlipHorizontal2/></button></div>
     <div><button aria-label="Zoom out" disabled={zoom<=.5} onClick={()=>setZoom(Math.max(.5,zoom/1.4))}>−</button>
      <button title="Reset view" aria-label="Reset view" onClick={fit}>{zoom===1?'Fit':Math.round(zoom*100)+'%'}</button>
      <button aria-label="Zoom in" disabled={zoom>=10} onClick={()=>setZoom(Math.min(10,zoom*1.4))}>+</button>
      <button aria-label="Grid" aria-pressed={grid} onClick={()=>setGrid(!grid)}><Grid2x2/></button></div>
    </div>
   </section>
   <aside className="cape-palette">
    <div id="palette" role="group" aria-label="Color swatches"/><div id="sv" tabIndex={0} aria-label="Saturation and brightness"><span/></div>
    <div className="cape-hue"><label htmlFor="hue">Hue<span id="hue-value" aria-hidden="true"/></label>
    <input id="hue" type="range" min="0" max="359"/></div>
    <label className="cape-color"><b id="chip"/><input id="hex" aria-label="Hex color" maxLength={7}/></label>
    <label>Brush<select disabled={tool==='Fill'||tool==='Picker'} value={brush} onChange={e=>setBrush(+e.target.value)}>{[1,2,3,4,5,6,7,8].map(s=><option key={s} value={s}>{s} px</option>)}</select></label>
    <label>Arm model<select value={doc.model} onChange={e=>{const model=e.target.value as Model;change({...doc,model,data:remap(doc.data,doc.model,model)})}}>
     <option value="classic">Classic</option><option value="slim">Slim</option>
    </select></label>
   </aside>
   <footer><output role="status">{status||'Left click to paint · Middle drag to rotate · Scroll to zoom'}</output><span>64 × 64 PNG</span></footer>
  </div>
 </div>;
}
