// Local-only integration check. Provide the Wrangler package and dry-run bundle paths.
import {createRequire} from 'node:module';
import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const require=createRequire(process.env.UNBOX_WRANGLER_PACKAGE||new URL('../node_modules/wrangler/package.json',import.meta.url));
const {Miniflare,convertV4MiniflareOptions}=require('miniflare');
const mf=new Miniflare(convertV4MiniflareOptions({workers:[{name:'friends',modules:true,script:readFileSync(process.env.UNBOX_WORKER_BUNDLE,'utf8'),compatibilityDate:'2026-01-01',d1Databases:{DB:'fixture-db'},r2Buckets:['PROFILE_MODS']}]}));
try{
 const db=await mf.getD1Database('DB');for(const name of ['social-schema.sql','accounts-schema.sql','platform-schema.sql','connection-feedback-schema.sql','messaging-schema.sql']){const sql=readFileSync('cloudflare/'+name,'utf8').replace(/^--.*$/gm,'');for(const query of sql.split(';').map(s=>s.trim()).filter(Boolean))await db.prepare(query).run()}
 const alice={id:crypto.randomUUID(),token:crypto.randomUUID().replaceAll('-','')+crypto.randomUUID().replaceAll('-',''),uuid:crypto.randomUUID().replaceAll('-',''),name:'Alice',kind:'local'},bob={...alice,id:crypto.randomUUID(),token:'b'.repeat(64),uuid:crypto.randomUUID().replaceAll('-',''),name:'Bob'},carol={...alice,id:crypto.randomUUID(),token:'c'.repeat(64),uuid:crypto.randomUUID().replaceAll('-',''),name:'Carol'};
 const request=async(p,path,body,method='POST')=>{const binary=method==='PUT';return mf.dispatchFetch('https://friends.test/v1/'+path,{method,headers:{Authorization:'Bearer '+p.token,...(binary?{'Content-Length':String(body.length)}:{})},body:method==='GET'?undefined:binary?body:JSON.stringify(body)})};
 for(const p of[alice,bob,carol])assert.equal((await request(p,'register',p)).status,201);
 await request(alice,'friends/request',{code:bob.id.replaceAll('-','').slice(0,12).toUpperCase()});await request(bob,'friends/accept',{id:alice.id});
 const bytes=Buffer.from('private external mod test'),hash=Buffer.from(await crypto.subtle.digest('SHA-512',bytes)).toString('hex');let upload=await request(alice,'profile-blobs/'+hash,bytes,'PUT');assert.equal(upload.status,200,await upload.text());
 assert.equal((await request(carol,'profile-blobs/'+hash,undefined,'GET')).status,403);
 const id=crypto.randomUUID(),snapshot={name:'Local test',icon:'grass_block',version:'26.3',loader:'fabric',mods:[],external:[{name:'Private.jar',sha512:hash,size:bytes.length,source:'unverified'}]};
 let result=await request(alice,'profiles/save',{id,revision:0,members:[bob.id],snapshot});assert.equal(result.status,200,await result.text());let data=await request(bob,'profile-blobs/'+hash,undefined,'GET');assert.equal(data.status,200);assert.deepEqual(Buffer.from(await data.arrayBuffer()),bytes);
 await request(alice,'profiles/save',{id,revision:1,members:[],snapshot});assert.equal((await request(bob,'profile-blobs/'+hash,undefined,'GET')).status,403);
 assert.equal((await request(alice,'profile-blobs/'+'f'.repeat(128),bytes,'PUT')).status,400);
 const results={runtime:'Local Cloudflare Worker / D1 / R2 emulator',passed:['streamed upload with SHA-512 validation','private object access','member access','membership revocation','corrupt upload rejection'],productionRequests:0};writeFileSync('design/validation/community-2026-11-16/worker-integration.json',JSON.stringify(results,null,2));console.log(JSON.stringify(results));
}finally{await mf.dispose()}
