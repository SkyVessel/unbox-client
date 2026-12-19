import {useEffect, useRef, useState} from 'react';
import {Check, ChevronDown, FolderOpen, ListChecks, Square, SquareCheck, LockKeyhole, Plus, Trash2} from 'lucide-react';
import {Block} from './ProfileControls';
import {profileDragType} from './Community';
import {profileVersion, type Profile} from './model';

function runtime(profile: Profile) {
  const loader = {neoforge:'NeoForge', forge:'Forge', fabric:'Fabric', vanilla:'Vanilla'}[profile.loader];
  return profile.version === '1.8.9' && profile.loader === 'forge' ? 'UnPvP · Forge' : loader;
}

type Props = {
  profiles: Profile[]; selected?: Profile; open: boolean; toggle: (value: boolean) => void;
  onSelect: (id: string) => void; onCreate: () => void; folder: () => void; remove: (items: Profile[]) => void; runningId?: string;
};
export function GlassProfiles({profiles,selected,open,toggle,onSelect,onCreate,folder,remove,runningId}: Props) {
  const group = useRef<HTMLDivElement>(null), trigger = useRef<HTMLButtonElement>(null), list = useRef<HTMLDivElement>(null);
  const [edges,setEdges] = useState({top:false,bottom:false});
  const [checked,setChecked]=useState<string[]|null>(null);
  useEffect(()=>{if(!open)setChecked(null)},[open]);
  const chosen=profiles.filter(p=>p.id!==runningId&&checked?.includes(p.id));
  function updateEdges() {
    const el = list.current;
    if (el) setEdges({top:el.scrollTop > 2, bottom:el.scrollHeight - el.clientHeight - el.scrollTop > 2});
  }
  useEffect(() => {
    if (!open) return;
    const target = list.current!;
    const selectedItem = target.querySelector<HTMLButtonElement>('[aria-pressed="true"]') || target.querySelector('button');
    selectedItem?.focus({preventScroll:true});
    if (selectedItem) target.scrollTop = selectedItem.offsetTop - target.clientHeight / 2 + selectedItem.offsetHeight / 2;
    const observer = new ResizeObserver(updateEdges);
    observer.observe(target); updateEdges();
    function outside(e:PointerEvent) {if (!group.current?.contains(e.target as Node)) toggle(false)}
    function escape(e:KeyboardEvent) {if(e.key==='Escape'){toggle(false);trigger.current?.focus()}}
    document.addEventListener('pointerdown',outside);document.addEventListener('keydown',escape);
    return () => {observer.disconnect();document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape)};
  },[open,toggle,profiles.length]);
  return <div className="glass-profiles" ref={group}>
    <div className={'profile-flyout'+(open?' expanded':'')} inert={!open} aria-hidden={!open} id="profile-options">
      <button className="picker-create" onClick={()=>{toggle(false);onCreate()}}><Plus size={18}/> Create profile</button>
      <div className="picker-window" data-top={edges.top} data-bottom={edges.bottom}>
        <div className="picker-scroll" aria-label="Profiles" ref={list} onScroll={updateEdges}>
          {profiles.map(p=><button key={p.id} className="picker-item" aria-label={`${p.name} · ${p.loader} ${profileVersion(p)}`} aria-pressed={checked ? checked.includes(p.id) : selected?.id===p.id} disabled={!!checked && p.id===runningId}
            draggable={!checked&&!p.sharedHost&&p.channel!=='custom'} onDragStart={e=>{e.dataTransfer.setData(profileDragType,p.id);e.dataTransfer.effectAllowed='copy'}}
            onClick={()=>{if(checked){setChecked(checked.includes(p.id)?checked.filter(id=>id!==p.id):[...checked,p.id]);return}onSelect(p.id);toggle(false);trigger.current?.focus()}}>
            <Block name={p.icon} size={32}/><span><strong>{p.name}</strong><small>{profileVersion(p)} · {runtime(p)}</small></span>
            {p.sharedHost && (p.sharedHostFace ? <img className="picker-owner" src={p.sharedHostFace} alt={p.sharedHostName || 'Host'}/> : <LockKeyhole size={13}/>)} {checked ? checked.includes(p.id)?<SquareCheck size={16}/>:<Square size={16}/> : selected?.id===p.id&&<Check size={16}/>}
          </button>)}
        </div>
      </div>
      {selected&&<div className="picker-tools"><button className="secondary" aria-pressed={!!checked} onClick={()=>setChecked(checked?null:[])}><ListChecks size={16}/> {checked?'Done':'Manage'}</button>{checked?<button className="secondary destructive" disabled={!chosen.length} onClick={()=>{toggle(false);remove(chosen)}}><Trash2 size={16}/> Delete selected ({chosen.length})</button>:<><button className="icon-btn" title="Open profile folder" aria-label="Open profile folder" onClick={folder}><FolderOpen size={16}/></button><button className="icon-btn" title="Delete profile" aria-label="Delete profile" disabled={selected.id===runningId} onClick={()=>{toggle(false);remove([selected])}}><Trash2 size={16}/></button></>}</div>}
    </div>
    <button className={'version-trigger'+(!selected?' empty':'')} ref={trigger} aria-label="Switch profile" aria-expanded={open} aria-controls="profile-options" onClick={()=>toggle(!open)}>
      <strong key={selected?.version}>{selected?.version||'Profiles'}</strong><ChevronDown size={24}/>
    </button>
    <div className="version-details" key={selected?.id}>{selected?<><b>{selected.name}</b><span>{runtime(selected)}{selected.channel==='beta'&&selected.version!=='1.8.9'?' · Beta':''}</span></>:<button onClick={onCreate}>Create your first profile</button>}</div>
  </div>;
}
