import {useLayoutEffect,useRef,useState} from 'react';
import {SkinObject} from 'skinview3d';
import {CanvasTexture,FrontSide,Group,Mesh,NearestFilter,OrthographicCamera,Raycaster,
 Scene,ShaderMaterial,Vector2,WebGLRenderer} from 'three';
import {parts,region,type Layer,type Model,type Rect} from './skinAtlas';

export type Hit={r:Rect;x:number;y:number;name:string};
type Props={
 atlas:HTMLCanvasElement;model:Model;layer:Layer;grid:boolean;separate:boolean;
 zoom:number;reset:number;onZoom:(value:number)=>void;
 onPaint:(hit:Hit,start:boolean,continuous:boolean)=>void;
};

// Three BoxGeometry groups are +X, -X, +Y, -Y, +Z, -Z in wearer coordinates.
const sides=['Left','Right','Top','Bottom','Front','Back'] as const;
function studio(canvas:HTMLCanvasElement,props:()=>Props,report:(label:string)=>void){
 const renderer=new WebGLRenderer({canvas,alpha:true,antialias:true});
 const scene=new Scene(),camera=new OrthographicCamera(-20,20,20,-20,.1,300);
 camera.position.z=100;
 const pivot=new Group(),skin=new SkinObject();
 scene.add(pivot);pivot.add(skin);skin.position.y=8;
 const objects=[skin.head,skin.body,skin.rightArm,skin.leftArm,skin.rightLeg,skin.leftLeg];
 const texture=new CanvasTexture(props().atlas);
 texture.magFilter=texture.minFilter=NearestFilter;texture.generateMipmaps=false;
 const cursor=new Vector2(-1,-1);
 const materials=[false,true].map(outer=>new ShaderMaterial({
  side:FrontSide,transparent:outer,depthWrite:!outer,
  uniforms:{atlas:{value:texture},cursor:{value:cursor},grid:{value:false},activeLayer:{value:false},outer:{value:outer}},
  vertexShader:`
   varying vec2 st;
   varying float shade;
   void main(){
    st=uv;
    vec3 n=normalize(normalMatrix*normal);
    shade=.76+.24*max(0.,dot(n,normalize(vec3(-.35,.55,1.))));
    gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
   }`,
  fragmentShader:`
   varying vec2 st;
   varying float shade;
   uniform sampler2D atlas;
   uniform vec2 cursor;
   uniform bool grid,activeLayer,outer;
   void main(){
    vec2 pixel=vec2(st.x,1.-st.y)*64.;
    vec2 f=fract(pixel);
    vec2 edge=min(f,1.-f)/max(fwidth(pixel),vec2(.0001));
    float d=min(edge.x,edge.y);
    vec4 color=texture2D(atlas,st);
    if(!outer)color=vec4(mix(vec3(1.),color.rgb,color.a),1.);
    color.rgb*=shade;
    if(grid && d<.52){
     color.rgb=mix(color.rgb,vec3(.27,.20,.35),.29);
     color.a=max(color.a,.25);
    }
    if(activeLayer && all(equal(floor(pixel),cursor))){
     color=vec4(d<1.5?vec3(.39,.16,.62):mix(color.rgb,vec3(.88,.74,1.),.36),1.);
    }
    if(color.a<.001)discard;
    gl_FragColor=color;
   }`
 }));
 const layers=[objects.map(p=>p.innerLayer as Mesh),objects.map(p=>p.outerLayer as Mesh)];
 layers.forEach((meshes,i)=>meshes.forEach(mesh=>{
  const old=mesh.material;
  if(!Array.isArray(old))old.dispose();
  mesh.material=materials[i];
 }));
 let width=1,height=1,yaw=-.38,pitch=.16,zoom=1,dx=0,dy=0,reset=-1;
 let pointer:number|null=null,rotating=false,lastX=0,lastY=0,previous:Hit|null=null;
 const ray=new Raycaster();
 let currentModel:Model|undefined;
 function draw(){
  const limit=Math.max(0,zoom-1)*Math.min(width,height)/2;
  dx=Math.max(-limit,Math.min(limit,dx));
  dy=Math.max(-limit,Math.min(limit,dy));
  const units=(props().separate?46:37)/Math.min(height,width);
  camera.left=-width*units/2;camera.right=-camera.left;
  camera.top=height*units/2;camera.bottom=-camera.top;
  camera.zoom=zoom;camera.updateProjectionMatrix();
  pivot.rotation.set(pitch,yaw,0,'XYZ');
  pivot.position.set(dx*units/zoom,-dy*units/zoom,0);
  renderer.render(scene,camera);
 }
 function clear(){cursor.set(-1,-1);report('')}
 function sync(){
  const p=props();
  if(p.reset!==reset){reset=p.reset;yaw=-.38;pitch=.16;dx=dy=0;clear()}
  if(p.zoom!==zoom){dx*=p.zoom/zoom;dy*=p.zoom/zoom;zoom=p.zoom}
  if(texture.image!==p.atlas){texture.image=p.atlas;texture.needsUpdate=true}
  if(currentModel!==p.model){
   currentModel=p.model;skin.modelType=p.model==='slim'?'slim':'default';
  }
  const gap=p.separate?4:0;
  skin.head.position.y=gap;
  skin.leftArm.position.x=5+gap;skin.rightArm.position.x=-5-gap;
  skin.leftLeg.position.set(2+gap/2,-12-gap,0);
  skin.rightLeg.position.set(-2-gap/2,-12-gap,0);
  skin.setOuterLayerVisible(p.layer==='overlay');
  materials.forEach((m,i)=>{
   const active=i===(p.layer==='overlay'?1:0);
   m.uniforms.activeLayer.value=active;
   m.uniforms.grid.value=active&&p.grid;
  });
  draw();
 }
 const observer=new ResizeObserver(([entry])=>{
  width=Math.max(1,entry.contentRect.width);height=Math.max(1,entry.contentRect.height);
  renderer.setPixelRatio(Math.min(2,window.devicePixelRatio));
  renderer.setSize(width,height,false);draw();
 });
 observer.observe(canvas);
 // Pick against the rendered layer, including transparent outer pixels.
 // Clamp to the selected face at exact UV seams.
 function pick(e:PointerEvent):Hit|null{
  const box=canvas.getBoundingClientRect(),p=props();
  ray.setFromCamera(new Vector2((e.clientX-box.left)*2/width-1,1-(e.clientY-box.top)*2/height),camera);
  const targets=layers[p.layer==='overlay'?1:0];
  const hit=ray.intersectObjects(targets,false)[0];
  if(!hit?.uv||hit.faceIndex==null)return null;
  const part=parts(p.model)[targets.indexOf(hit.object as Mesh)];
  const face=sides[Math.floor(hit.faceIndex/2)];
  const r=region(part,p.layer,face);
  const x=Math.max(0,Math.min(r.w-1,Math.floor(hit.uv.x*64)-r.x));
  const y=Math.max(0,Math.min(r.h-1,Math.floor((1-hit.uv.y)*64)-r.y));
  return {r,x,y,name:part.name+' · '+face};
 }
 function point(e:PointerEvent,start=false){
  const hit=pick(e);
  if(!hit){clear();previous=null;draw();return}
  const {r,x,y}=hit;
  cursor.set(r.x+x,r.y+y);report(hit.name+' · '+(x+1)+', '+(y+1));
  if(pointer!==null){
   const same=previous?.r.x===r.x&&previous.r.y===r.y;
   if(start||!same||previous?.x!==x||previous?.y!==y)props().onPaint(hit,start,same);
   previous=hit;
  }
  draw();
 }
 canvas.onpointerdown=e=>{
  if(pointer!==null||e.button>1)return;
  e.preventDefault();
  rotating=e.button===1;
  if(!rotating&&!pick(e))return;
  pointer=e.pointerId;canvas.setPointerCapture(pointer);
  lastX=e.clientX;lastY=e.clientY;
  if(rotating){canvas.style.cursor='grabbing';clear();draw()}
  else point(e,true);
 };
 canvas.onpointermove=e=>{
  if(pointer!==null&&e.pointerId!==pointer)return;
  if(rotating){
   yaw+=(e.clientX-lastX)*.012;
   pitch=Math.max(-Math.PI/2,Math.min(Math.PI/2,pitch+(e.clientY-lastY)*.012));
   lastX=e.clientX;lastY=e.clientY;draw();
  }else point(e);
 };
 function end(){pointer=null;rotating=false;previous=null;canvas.style.cursor='crosshair'}
 canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=end;
 canvas.onpointerleave=()=>{clear();draw()};
 canvas.onmousedown=e=>e.preventDefault();
 canvas.onauxclick=e=>e.preventDefault();
 function wheel(e:WheelEvent){
  e.preventDefault();
  const rect=canvas.getBoundingClientRect();
  const delta=e.deltaY*(e.deltaMode===1?32:e.deltaMode===2?120:1);
  const next=Math.max(.5,Math.min(10,zoom*Math.exp(-Math.max(-160,Math.min(160,delta))*.0015)));
  const ratio=next/zoom;
  dx=dx*ratio+(e.clientX-rect.left-width/2)*(1-ratio);
  dy=dy*ratio+(e.clientY-rect.top-height/2)*(1-ratio);
  zoom=next;clear();draw();props().onZoom(next);
 }
 canvas.addEventListener('wheel',wheel,{passive:false});
 return {sync,dispose(){
  observer.disconnect();canvas.removeEventListener('wheel',wheel);
  canvas.onpointerdown=canvas.onpointermove=canvas.onpointerleave=null;
  canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=null;
  canvas.onmousedown=canvas.onauxclick=null;
  layers.flat().forEach(m=>m.geometry.dispose());
  materials.forEach(m=>m.dispose());texture.dispose();renderer.dispose();
 }};
}

export function SkinCanvas(props:Props){
 const canvas=useRef<HTMLCanvasElement>(null),latest=useRef(props);
 const instance=useRef<ReturnType<typeof studio>|null>(null);
 const [error,setError]=useState(false),[label,setLabel]=useState('');
 useLayoutEffect(()=>{
  try{instance.current=studio(canvas.current!,()=>latest.current,setLabel)}
  catch{setError(true)}
  return ()=>{instance.current?.dispose();instance.current=null};
 },[]);
 useLayoutEffect(()=>{
  latest.current=props;instance.current?.sync();
 },[props]);
 return <div id="sheet">
  <canvas ref={canvas} aria-label="3D skin painting canvas"/>
  {error?<p role="alert">3D editing requires WebGL. Enable hardware acceleration and reopen the editor.</p>:label&&<span className="skin-hit">{label}</span>}
 </div>;
}
