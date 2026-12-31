export type Model = 'classic' | 'slim';
export type Layer = 'base' | 'overlay';
export const faces = ['Front','Back','Left','Right','Top','Bottom'] as const;
export type Face = typeof faces[number];
export type Rect = {x:number;y:number;w:number;h:number};
export type Part = {name:string;width:number;height:number;depth:number;base:[number,number];overlay:[number,number]};

export function parts(model:Model):Part[] {
 const arm=model==='slim'?3:4;
 return [
  {name:'Head',width:8,height:8,depth:8,base:[0,0],overlay:[32,0]},
  {name:'Body',width:8,height:12,depth:4,base:[16,16],overlay:[16,32]},
  {name:'Right arm',width:arm,height:12,depth:4,base:[40,16],overlay:[40,32]},
  {name:'Left arm',width:arm,height:12,depth:4,base:[32,48],overlay:[48,48]},
  {name:'Right leg',width:4,height:12,depth:4,base:[0,16],overlay:[0,32]},
  {name:'Left leg',width:4,height:12,depth:4,base:[16,48],overlay:[0,48]},
 ];
}

// Coordinates in the 64 x 64 Java skin. Left and right are the wearer's.
export function region(part:Part,layer:Layer,face:Face):Rect {
 const [u,v]=part[layer],{width:w,height:h,depth:d}=part;
 switch(face){
  case 'Top':return {x:u+d,y:v,w,h:d};
  case 'Bottom':return {x:u+d+w,y:v,w,h:d};
  case 'Right':return {x:u,y:v+d,w:d,h};
  case 'Front':return {x:u+d,y:v+d,w,h};
  case 'Left':return {x:u+d+w,y:v+d,w:d,h};
  case 'Back':return {x:u+d*2+w,y:v+d,w,h};
 }
}

export function blank(model:Model){
 const data=new Uint32Array(4096);
 for(const part of parts(model))for(const face of faces){
  const {x,y,w,h}=region(part,'base',face);
  for(let i=0;i<h;i++)data.fill(0xffffffff,(y+i)*64+x,(y+i)*64+x+w);
 }
 return data;
}

// Move each arm face separately so changing models doesn't shift the seams.
export function remap(data:Uint32Array,from:Model,to:Model){
 const next=data.slice(),source=parts(from),target=parts(to);
 for(const index of [2,3])for(const layer of ['base','overlay'] as const){
  const [u,v]=source[index][layer];
  for(let y=v;y<v+16;y++)next.fill(0,y*64+u,y*64+u+16);
  for(const face of faces){
   const a=region(source[index],layer,face),b=region(target[index],layer,face);
   for(let y=0;y<b.h;y++)for(let x=0;x<b.w;x++)
    next[(b.y+y)*64+b.x+x]=data[(a.y+y)*64+a.x+Math.round(x*(a.w-1)/(b.w-1))];
  }
 }
 return next;
}

export function fill(data:Uint32Array,r:Rect,start:number,color:number){
 const old=data[start];
 if(old===color)return;
 const todo=[start];
 while(todo.length){
  const p=todo.pop()!,x=p%64,y=Math.floor(p/64);
  if(x<r.x||x>=r.x+r.w||y<r.y||y>=r.y+r.h||data[p]!==old)continue;
  data[p]=color;
  todo.push(p-1,p+1,p-64,p+64);
 }
}
