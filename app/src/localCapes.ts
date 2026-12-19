// One database per launcher identity. Listing thumbnails never reads full atlases.
export type LocalCape={id:string;wornId?:string;name:string;kind:'cape';model:'classic';width:number;height:number;preview:string};
export function encodePixels(bytes:Uint8ClampedArray){
 let s='';for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(s);
}
async function store(account:string){
 return new Promise<IDBDatabase>((resolve,reject)=>{
  const request=indexedDB.open('unbox.capes.'+account,1);
  request.onupgradeneeded=()=>{request.result.createObjectStore('items',{keyPath:'id'});request.result.createObjectStore('pixels')};
  request.onerror=()=>reject(request.error);request.onsuccess=()=>resolve(request.result);
 });
}
async function read<T>(account:string,table:string,op:(store:IDBObjectStore)=>IDBRequest<T>){
 const db=await store(account);
 try{return await new Promise<T>((resolve,reject)=>{
  const request=op(db.transaction(table).objectStore(table));
  request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
 })}finally{db.close()}
}
async function write(account:string,fn:(items:IDBObjectStore,pixels:IDBObjectStore,abort:(error:Error)=>void)=>void){
 const db=await store(account);
 try{await new Promise<void>((resolve,reject)=>{
  const tx=db.transaction(['items','pixels'],'readwrite');
  let failure:Error|undefined;
  tx.oncomplete=()=>resolve();tx.onabort=()=>reject(failure||tx.error||Error('Could not save local cape'));
  fn(tx.objectStore('items'),tx.objectStore('pixels'),error=>{failure=error;tx.abort()});
 })}finally{db.close()}
}
export const listCapes=(account:string):Promise<LocalCape[]>=>read(account,'items',s=>s.getAll());
export async function capePixels(account:string,id:string):Promise<Uint8ClampedArray>{
 const bytes=await read(account,'pixels',s=>s.get(id));if(!bytes)throw Error('Local cape was removed.');return bytes;
}
export class CapeLimit extends Error{
 constructor(){super('One cape slot is included. Go Pro for unlimited capes.')}
}
export type CapeSlot={id:string;cloud?:boolean;wornId?:string};
export async function saveCape(account:string,name:string,width:number,bytes:Uint8ClampedArray,plus:boolean,slot?:CapeSlot){
 const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',new Uint8Array(bytes)));
 const id='worn:'+Array.from(digest,b=>b.toString(16).padStart(2,'0')).join('');
 const scale=width/64,face=new Uint8ClampedArray(10*16*4);
 for(let y=0;y<16;y++)for(let x=0;x<10;x++){
  const offset=((1+y)*scale*width+(1+x)*scale)*4;
  face.set(bytes.subarray(offset,offset+4),(y*10+x)*4);
 }
 const item:LocalCape={id,name,kind:'cape',model:'classic',width,height:width/2,preview:encodePixels(face)};
 // Read keys and replace both records in the same transaction, even across windows.
 await write(account,(items,pixels,abort)=>{
  const keys=items.getAllKeys();
  keys.onsuccess=()=>{
   if(slot&&!keys.result.includes(slot.id))return abort(Error('Cape changed. Reopen the wardrobe.'));
   if(!slot&&!plus&&keys.result.length&&!keys.result.includes(id))return abort(new CapeLimit());
   if(slot&&slot.id!==id){
    if(keys.result.includes(id))return abort(Error('This design is already saved.'));
    items.delete(slot.id);pixels.delete(slot.id);
   }
   // The equipped copy stays unchanged until the player chooses Equip again.
   if(slot?.wornId&&slot.wornId!==id)item.wornId=slot.wornId;
   items.put(item);pixels.put(bytes,id);
  };
 });
 return item;
}
export const deleteCape=(account:string,id:string)=>write(account,(items,pixels)=>{items.delete(id);pixels.delete(id)});
