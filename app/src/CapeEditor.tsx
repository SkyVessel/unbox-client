import {useEffect,useRef} from 'react';
import {ArrowLeft,Download,Upload,Undo2,Redo2,Plus,Grid2x2} from 'lucide-react';
import {mountStudio,type CapeDrawing} from './cape/studio.js';
import {call} from './bridge';
import './cape-editor.css';

export function CapeEditor({accountId,initial,saveLabel='Save to wardrobe',onSave,onBack}:{accountId:string;saveLabel?:string;initial?:CapeDrawing;onSave:(name:string,width:number,pixels:Uint8ClampedArray)=>Promise<string>;onBack:()=>void}){
 const ref=useRef<HTMLDivElement>(null),save=useRef(onSave);
 save.current=onSave;
 useEffect(()=>mountStudio(ref.current!,{
  draftKey:'unbox-cape-v1:'+encodeURIComponent(accountId),initial,
  onSave:(name,width,pixels)=>save.current(name,width,pixels),
  onExport:async(name,png)=>{
   const result=await call<{path:string}>('export_cape',{name,png:png.split(',')[1]});
   return 'Downloaded to '+result.path;
  },
 }),[accountId,initial]);
 return <div className="cape-editor" ref={ref}>
 <header className="cape-toolbar"><button className="icon-btn" aria-label="Back to wardrobe" onClick={onBack}><ArrowLeft/></button><input id="project" aria-label="Cape name" maxLength={60} defaultValue="Untitled cape"/>
 <button id="gallery-toggle" aria-expanded="false">Gallery</button><button id="import" title="Import PNG" aria-label="Import PNG"><Upload/></button><button id="export" title="Export PNG" aria-label="Export PNG"><Download/></button><input id="file" hidden type="file" accept="image/png"/>
 <button id="wardrobe-save" className="primary">{saveLabel}</button></header>
 <div id="editor" className="cape-layout"><section className="cape-work">
 <div className="cape-bar"><div id="views" role="radiogroup" aria-label="Cape view">{Object.entries({outer:'Front',lining:'Back',sides:'Sides',model:'3D'}).map(([mode,text])=><button key={mode} role="radio" data-mode={mode}>{text}</button>)}</div>
 <div className="cape-history"><button id="undo" aria-label="Undo"><Undo2/></button><button id="redo" aria-label="Redo"><Redo2/></button><button id="blank" title="New cape" aria-label="New cape"><Plus/></button></div></div>
 <div id="edge-controls" role="group" aria-label="Cape edge" hidden>{['left','right','top','bottom'].map(edge=><button key={edge} data-edge={edge}>{edge}</button>)}</div>
 <div id="sheet"><canvas id="drawing" tabIndex={0} aria-label="Cape drawing canvas"/></div>
 <div className="cape-bar"><div className="tools" role="toolbar" aria-label="Drawing tools"/><div><button id="zoom-out" aria-label="Zoom out">−</button><button id="zoom-fit">Fit</button><button id="zoom-in" aria-label="Zoom in">+</button><button id="grid-btn" aria-pressed="true" aria-label="Grid"><Grid2x2/></button></div></div>
 </section><aside className="cape-palette"><div id="palette" role="group" aria-label="Color swatches"/><div id="sv" tabIndex={0} aria-label="Saturation and brightness"><span/></div>
 <div className="cape-hue"><label htmlFor="hue">Hue<span id="hue-value" aria-hidden="true"/></label>
 <input id="hue" type="range" min="0" max="359"/></div>
 <label className="cape-color"><b id="chip"/><input id="hex" aria-label="Hex color" maxLength={7}/></label>
 <label>Brush<select id="brush"/></label><label>Texture size<select id="size">{[1,2,4,8].map(s=><option key={s} value={s}>{64*s} × {32*s}</option>)}</select></label></aside>
 <footer><output id="draft"/><span id="position"/><span id="size-note" hidden/></footer></div>
 <section id="gallery" hidden><div className="cape-bar"><h2>Gallery</h2><button id="back-editor">Back to editor</button></div><p id="gallery-status" role="status"/><div id="gallery-items"/><button id="more" hidden>Load more</button></section></div>
}
