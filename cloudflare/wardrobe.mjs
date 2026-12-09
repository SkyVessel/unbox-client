const response = (value,status=200) => Response.json(value,{status,headers:{'Cache-Control':'no-store'}});
const widths = [64,128,256,512];
function to64(bytes) {
 let result='';
 for(let i=0;i<bytes.length;i+=8192)result+=String.fromCharCode(...bytes.subarray(i,i+8192));
 return btoa(result);
}
async function compress(bytes) {
 return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
}
function pixels(row) {
 return new Blob([new Uint8Array(row.atlas)]).stream().pipeThrough(new DecompressionStream('gzip'));
}
function thumbnail(kind,width,data) {
 const [x,y,w,h]=kind==='cape'?[1,1,10,16]:[8,8,8,8];
 const bytes=new Uint8Array(w*h*4),scale=width/64;
 for(let j=0;j<h;j++)for(let i=0;i<w;i++){
  const at=((y+j)*scale*width+(x+i)*scale)*4;
  bytes.set(data.subarray(at,at+4),(j*w+i)*4);
 }
 return to64(bytes);
}
export async function wardrobe(db,me,op,b) {
 const owner=me.accountId||(me.kind==='microsoft'?me.id:null);
 if(!owner)return response({error:'Sign in with Minecraft or Unbox to use your wardrobe.'},403);
 if(op==='list'){
  const {results}=await db.prepare('SELECT id,kind,name,model,width,height,preview FROM wardrobe_items WHERE owner=? ORDER BY created DESC,id').bind(owner).all();
  const equipped=await db.prepare('SELECT cape FROM wardrobe_equipment WHERE owner=?').bind(owner).first();
  return response({items:results,equipped:equipped?.cape??null});
 }
 const discardOtherWorn=id=>db.prepare("DELETE FROM wardrobe_items WHERE owner=? AND id LIKE 'worn:%' AND id<>?").bind(owner,id||'');
 const selectCape=id=>db.prepare('INSERT INTO wardrobe_equipment(owner,cape) VALUES(?,?) ON CONFLICT(owner) DO UPDATE SET cape=excluded.cape').bind(owner,id);
 if(op==='save'||op==='wear'){
  const {kind,width,height,name,model='classic'}=b;
  if((op==='wear'&&kind!=='cape')||typeof name!=='string'||!name.trim()||name.trim().length>60||
   !(kind==='cape'&&widths.includes(width)&&height===width/2||kind==='skin'&&width===64&&[32,64].includes(height)&&['classic','slim'].includes(model))||
   typeof b.pixels!=='string'||b.pixels.length!==4*Math.ceil(width*height*4/3))return response({error:'Invalid wardrobe item'},400);
  let bytes;try{bytes=Uint8Array.from(atob(b.pixels),c=>c.charCodeAt(0));}catch{return response({error:'Invalid texture'},400)}
  if(bytes.length!==width*height*4)return response({error:'Incomplete texture'},400);
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
  const id=op==='wear'?'worn:'+hash:kind==='cape'?hash:hash+'-'+model;
  const put=db.prepare('INSERT INTO wardrobe_items(owner,id,kind,name,model,width,height,preview,atlas,created) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(owner,id) DO UPDATE SET name=excluded.name')
   .bind(owner,id,kind,name.trim(),kind==='cape'?'cape':model,width,height,thumbnail(kind,width,bytes),await compress(bytes),Date.now());
  if(op==='wear')await db.batch([put,selectCape(id),discardOtherWorn(id)]);else await put.run();
  return response({id});
 }
 if(op==='equip'&&b.id===null){
  await db.batch([selectCape(null),discardOtherWorn(null)]);
  return response({ok:true});
 }
 if(typeof b.id!=='string')return response({error:'Choose an item'},400);
 if(op==='equip'){
  const [written]=await db.batch([db.prepare("INSERT INTO wardrobe_equipment(owner,cape) SELECT owner,id FROM wardrobe_items WHERE owner=? AND id=? AND kind='cape' ON CONFLICT(owner) DO UPDATE SET cape=excluded.cape").bind(owner,b.id),db.prepare("DELETE FROM wardrobe_items WHERE owner=? AND id LIKE 'worn:%' AND id<>? AND EXISTS(SELECT 1 FROM wardrobe_equipment WHERE owner=? AND cape=?)").bind(owner,b.id,owner,b.id)]);
  return (written.meta?.changes??written.changes)?response({ok:true}):response({error:'Cape not in your wardrobe'},404);
 }
 if(op==='remove'){
  await db.batch([db.prepare('UPDATE wardrobe_equipment SET cape=NULL WHERE owner=? AND cape=?').bind(owner,b.id),db.prepare('DELETE FROM wardrobe_items WHERE owner=? AND id=?').bind(owner,b.id)]);
  return response({ok:true});
 }
 if(op==='read'){
  const row=await db.prepare('SELECT atlas,width,height FROM wardrobe_items WHERE owner=? AND id=?').bind(owner,b.id).first();
  return row?response({width:row.width,height:row.height,pixels:to64(new Uint8Array(await new Response(pixels(row)).arrayBuffer()))}):response({error:'Item not found'},404);
 }
 return response({error:'Unknown wardrobe operation'},404);
}
// Old standalone viewers continue to use the cape service. A missing equipment row
// permits its original cape; an explicit unequip must also hide that legacy cape.
export async function equippedCape(db,uuid,request) {
 const row=await db.prepare(`SELECT e.cape,i.atlas,i.width,i.height FROM wardrobe_equipment e
 LEFT JOIN wardrobe_items i ON i.owner=e.owner AND i.id=e.cape
 WHERE e.owner=COALESCE((SELECT person_id FROM unbox_microsoft_links WHERE microsoft_uuid=?),
 (SELECT id FROM people WHERE uuid=? AND kind='microsoft' ORDER BY seen DESC LIMIT 1),
 (SELECT a.person_id FROM unbox_accounts a JOIN people p ON p.id=a.person_id WHERE p.uuid=? AND
 NOT EXISTS(SELECT 1 FROM player_accounts WHERE uuid=?)))`).bind(uuid,uuid,uuid,uuid).first();
 if(!row)return new Response(null,{status:404});
 if(!row.atlas)return new Response(null,{status:204});
 const tag='"'+row.cape+'"',headers={'ETag':tag,'Cache-Control':'public, max-age=20','Content-Type':'application/octet-stream'};
 if(request.headers.get('If-None-Match')===tag)return new Response(null,{status:304,headers});
 headers['Content-Length']=String(row.width*row.height*4);
 return new Response(pixels(row),{headers});
}
