import {useEffect,useState} from 'react';
import {call,native} from './bridge';

type Snapshot={name:string;time:number;label:string};
type List={items:Snapshot[];shared:boolean};

export function WorldBackups({id,busy}:{id:string;busy:boolean}){
  const [list,setList]=useState<List|null>(null);
  const [selected,select]=useState('');
  const [confirm,ask]=useState(false);
  const [running,run]=useState(false);
  const [message,report]=useState('');
  const [revision,reload]=useState(0);
  useEffect(()=>{
    let live=true;
    if(native&&!busy)call<List|null>('world_snapshots',{id}).then(result=>{
      if(live){setList(result);select(result?.items[0]?.name??'');ask(false)}
    }).catch(e=>{if(live)report(String(e))});
    return ()=>{live=false};
  },[id,busy,revision]);
  if(!list?.items.length&&!message)return null;
  async function restore(){
    if(busy||running||!confirm||!selected)return;
    run(true);
    try{
      await call('world_snapshots',{id,restore:selected});
      report('Restored. Choose the before-restore backup to undo.');
      reload(n=>n+1);
    }catch(e){report(String(e))}
    finally{ask(false);run(false)}
  }
  return <section className="world-backups">
    <strong>World backups</strong>
    {!!list?.items.length&&<>
      <small>{list.shared?'Shared library • affects all linked profiles':'This profile only'} · All worlds</small>
      <select aria-label="World backup" disabled={busy||running||confirm} value={selected}
        onChange={e=>{select(e.target.value);report('')}}>
        {list.items.map((item,i)=><option key={item.name} value={item.name}>
          {new Date(item.time*1000).toLocaleString()} · {item.label} · #{i+1}
        </option>)}
      </select>
      {confirm?<><small>Replace all current worlds? A copy of the current saves will be kept.</small>
        <div><button className="secondary" disabled={running} onClick={()=>ask(false)}>Cancel</button>
        <button className="primary" disabled={busy||running} onClick={()=>void restore()}>{running?'Restoring...':'Restore all worlds'}</button></div></>
        :<button className="secondary" disabled={busy||running} onClick={()=>ask(true)}>Restore backup</button>}
    </>}
    {message&&<small role="status">{message}</small>}
  </section>
}
