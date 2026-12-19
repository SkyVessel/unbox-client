import {useEffect,useState} from 'react';
import {call,native} from './bridge';
import type {Mode} from './LaunchModes';
export function GraphicsApi({id,mode,busy}:{id:string;mode:Mode;busy:boolean}){
  const [value,setValue]=useState<string|null>(null),[saving,setSaving]=useState(false),[error,setError]=useState('');
  useEffect(()=>{
    if(!native)return;
    let live=true;
    call<string|null>('graphics_api',{id,mode}).then(v=>{if(live)setValue(v)}).catch(e=>{if(live)setError(String(e))});
    return ()=>{live=false};
  },[id,mode]);
  if(error && value==null)return <p role="alert">{error}</p>;
  if(value==null)return null;
  return <><label className="setting"><div><strong>Graphics API</strong><small>For this profile and launch mode</small></div>
    <select aria-label="Graphics API" value={value} disabled={busy||saving} onChange={async e=>{
      setSaving(true);setError('');
      try{setValue(await call<string|null>('graphics_api',{id,mode,choice:e.target.value}))}catch(err){setError(String(err))}finally{setSaving(false)}
    }}><option value="default">Minecraft default</option><option value="opengl">OpenGL</option><option value="vulkan">Vulkan</option></select></label>
    {error&&<p role="alert">{error}</p>}</>;
}
