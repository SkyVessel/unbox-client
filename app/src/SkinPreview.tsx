import {useCallback,useEffect,useRef,useState} from 'react';
import type {SkinViewer} from 'skinview3d';
import type {Account} from './model';
export function SkinFace({skin}:{skin?:string}){
 const ref=useRef<HTMLCanvasElement>(null);
 useEffect(()=>{if(!skin||!ref.current)return;const c=ref.current,g=c.getContext('2d')!,image=new Image();let canceled=false;image.onload=()=>{if(canceled)return;g.clearRect(0,0,8,8);g.imageSmoothingEnabled=false;const s=image.width/64;g.drawImage(image,8*s,8*s,8*s,8*s,0,0,8,8);g.drawImage(image,40*s,8*s,8*s,8*s,0,0,8,8)};image.src=skin;return()=>{canceled=true}},[skin]);
 if(!skin)return <img className="skin-face" src="/assets/face.png" alt="Default player face"/>;
 return <canvas className="skin-face" ref={ref} width={8} height={8} aria-label="Player skin face"/>;
}
export function SkinPreview({account}:{account:Account}){
 const canvas=useRef<HTMLCanvasElement>(null),container=useRef<HTMLDivElement>(null);const [error,setError]=useState('');
 useEffect(()=>{setError('');if(!account.skin)return;let disposed=false,cleanup=()=>{};
 import('skinview3d').then(async({SkinViewer})=>{if(disposed||!canvas.current||!container.current)return;const v=new SkinViewer({canvas:canvas.current,width:220,height:280,renderPaused:true});v.pixelRatio=Math.min(window.devicePixelRatio,2);v.zoom=.86;v.controls.enableZoom=false;v.controls.enablePan=false;v.controls.enableDamping=false;v.playerObject.rotation.y=-.3;
 const redraw=()=>v.render();v.controls.addEventListener('change',redraw);const observer=new ResizeObserver(entries=>{const {width,height}=entries[0].contentRect;if(width>0&&height>0){v.setSize(width,height);v.render()}});observer.observe(container.current);cleanup=()=>{observer.disconnect();v.dispose()};
 try{await v.loadSkin(account.skin!,{model:account.skinModel==='slim'?'slim':'default'});if(!disposed)v.render()}catch{if(!disposed)setError('Skin could not be displayed')}
 }).catch(()=>{if(!disposed)setError('Skin renderer unavailable')});return()=>{disposed=true;cleanup()}},[account.skin,account.skinModel]);
 return <div className="live-skin" ref={container}>{account.skin&&!error?<canvas ref={canvas} aria-label={`${account.name}'s Minecraft skin. Drag to rotate.`}/>:error?<span role="status">{error}</span>:<img className="default-player" src="/assets/player-preview.png" alt="Default player skin"/>}</div>
}

// One paused renderer per grid. Cards keep only their rendered image.
export function useSkinThumbnails(){
 const viewer=useRef<SkinViewer|null>(null);
 useEffect(()=>()=>{viewer.current?.dispose();viewer.current=null},[]);
 return useCallback((Viewer:typeof SkinViewer,image:HTMLImageElement,model?:'classic'|'slim')=>{
  const v=viewer.current??=new Viewer({width:144,height:184,pixelRatio:Math.min(devicePixelRatio,2),renderPaused:true,preserveDrawingBuffer:true});
  v.controls.enabled=false;
  v.playerObject.rotation.y=-.34;
  v.loadSkin(image,{model:model==='classic'?'default':model});
  v.render();
  return v.canvas.toDataURL('image/png');
 },[]);
}

export function SavedSkinPreview({skin,model,render}:{skin:string;model:'classic'|'slim';render:ReturnType<typeof useSkinThumbnails>}){
 const ref=useRef<HTMLSpanElement>(null);
 const [src,setSrc]=useState('');
 const [failed,setFailed]=useState(false);
 useEffect(()=>{
  let active=true;
  setSrc('');setFailed(false);
  const observer=new IntersectionObserver(([entry])=>{
   if(!entry.isIntersecting||!active)return;
   observer.disconnect();
   const image=new Image();
   image.src=skin;
   Promise.all([import('skinview3d'),image.decode()]).then(([{SkinViewer}])=>{
    if(active)setSrc(render(SkinViewer,image,model));
   }).catch(()=>{if(active)setFailed(true)});
  },{rootMargin:'160px'});
  observer.observe(ref.current!);
  return()=>{active=false;observer.disconnect()};
 },[skin,model,render]);
 return <span className="saved-skin-preview" ref={ref}>{src?<img src={src} alt=""/>:failed?<SkinFace skin={skin}/>:null}</span>;
}
