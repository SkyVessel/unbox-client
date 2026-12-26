import {useEffect,useState} from 'react';
import {call,native} from './bridge';
import type {Mode} from './LaunchModes';

type Graphics = {choice:string; linux:boolean; vulkan:boolean};

export function GraphicsApi({id,mode,busy}:{id:string;mode:Mode;busy:boolean}){
  const [settings,setSettings]=useState<Graphics|null>(null),[saving,setSaving]=useState(false),[error,setError]=useState('');
  useEffect(()=>{
    if(!native)return;
    let live=true;
    call<Graphics|null>('graphics_api',{id,mode}).then(v=>{if(live)setSettings(v)}).catch(e=>{if(live)setError(String(e))});
    return ()=>{live=false};
  },[id,mode]);
  if(!settings)return error?<p role="alert">{error}</p>:null;
  const {choice,linux,vulkan}=settings;
  return <><label className="setting"><div><strong>Graphics API</strong>
    <small>For this profile and launch mode</small>
    {linux&&<small>{choice==='software'?'Uses the CPU on Mesa. Expect lower frame rates.':
      choice==='vulkan'?'Experimental. Use Vulkan-compatible mods and drivers.':
      vulkan?'If startup fails, try software OpenGL.':'This mod pack requires OpenGL. Vulkan is available in YourOwnMods.'}</small>}
    </div>
    <select aria-label="Graphics API" value={choice} disabled={busy||saving} onChange={async e=>{
      setSaving(true);setError('');
      try{setSettings(await call<Graphics|null>('graphics_api',{id,mode,choice:e.target.value}))}catch(err){setError(String(err))}finally{setSaving(false)}
    }}>
      {choice==='invalid'&&<option value="invalid" disabled>Reset invalid setting</option>}
      <option value="default">Minecraft default</option>
      <option value="opengl">OpenGL</option>
      {vulkan&&<option value="vulkan">Vulkan</option>}
      {linux&&<option value="software">Software OpenGL (Mesa)</option>}
    </select></label>
    {error&&<p role="alert">{error}</p>}</>;
}
