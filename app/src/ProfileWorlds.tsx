import {useEffect,useState} from 'react';
import {Download, Globe, Copy} from 'lucide-react';
import {call} from './bridge';
import {SharedWorldRows,SharedWorldDetails,useSharedWorlds} from './SharedWorldDetails';
import type {Profile} from './model';
type World={folder:string;name:string;seed:string|null};
export function ProfileWorlds({profile,profiles,busy}:{profile?:Profile;profiles:Profile[];busy:boolean}){
 const [worlds,setWorlds]=useState<World[]>([]),[selected,select]=useState(''),[target,setTarget]=useState('');
 const [pending,setPending]=useState(false),[loading,setLoading]=useState(true),[notice,setNotice]=useState('');
 useEffect(()=>{let live=true;setWorlds([]);select('');setNotice('');setTarget('');setLoading(!!profile);
 if(profile)call<World[]>('profile_worlds',{id:profile.id}).then(rows=>{if(live){setWorlds(rows);select(rows[0]?.folder||'')}}).catch(e=>live&&setNotice(String(e))).finally(()=>live&&setLoading(false));
 return()=>{live=false}},[profile?.id]);
 const shared=useSharedWorlds(profile?.id);
 const sharedWorld=shared.data.worlds.find(w=>w.id===selected);
 const pilot=profile?.version==='26.3'&&profile.loader==='fabric'&&profile.channel==='beta';
 const world=worlds.find(w=>w.folder===selected);
 async function save(destination?:string){if(!world||!profile||pending)return;setPending(true);setNotice('');
 try{setNotice(await call<string>('export_profile_world',{id:profile.id,folder:world.folder,target:destination||null}))}catch(e){setNotice(String(e))}finally{setPending(false)}}
 return <section className="world-library" aria-label="Profile worlds"><div className="world-list">{worlds.map(w=><button key={w.folder} aria-pressed={selected===w.folder} onClick={()=>{select(w.folder);setNotice('')}}><Globe size={19}/>{w.name}</button>)}
 {<SharedWorldRows rows={shared.data.worlds} selected={selected} select={select}/>}
 {!worlds.length&&!shared.data.worlds.length&&<p>{loading?'Loading worlds…':'No worlds in this profile.'}</p>}</div><div className="world-info">{sharedWorld&&<SharedWorldDetails key={sharedWorld.id} w={sharedWorld} state={shared} busy={busy}/>}
 {world&&<><h3>{world.name}</h3><p>Seed <strong>{world.seed??'Unavailable'}</strong></p><button className="secondary" disabled={busy||pending} onClick={()=>void save()}><Download size={16}/>Download ZIP</button><label>Copy to profile<select value={target} disabled={pending} onChange={e=>setTarget(e.target.value)}><option value="">Select profile</option>{profiles.filter(p=>p.id!==profile?.id&&!p.sharedHost).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label><button className="secondary" disabled={!target||busy||pending} onClick={()=>void save(target)}><Copy size={15}/>Copy world</button>{shared.eligible&&pilot&&<button className="secondary" disabled={busy||shared.pending} onClick={()=>void shared.run('share',{folder:world.folder})}>{shared.pending?'Syncing…':'Share world'}</button>}</>}{shared.error&&<p role="alert">{shared.error}</p>}{notice&&<p role="status">{notice}</p>}</div></section>
}
