import {useRef, useState, type CSSProperties} from 'react';

const choices = {
  client: {label:'Client Mods', color:'#e9daf6', title:'Unbox mod pack and integrated settings'},
  fps: {label:'FpsBoostOnly', color:'#f8e7c6', title:'Performance mods and their required dependencies'},
  own: {label:'YourOwnMods', color:'#d8eee7', title:'Start with an empty mod list'},
};
export type Mode = keyof typeof choices;
export type ModeSelection = {modes:Mode[]; selected:Mode};

export function LaunchModes({selection, disabled, onChange}: {
  selection:ModeSelection; disabled:boolean; onChange:(mode:Mode)=>void;
}) {
  const {modes, selected} = selection;
  const [preview,setPreview] = useState<Mode|null>(null);
  const start = useRef<number|null>(null);
  const dragging = useRef(false);
  const current = preview ?? selected;
  return <div className="launch-modes" role="radiogroup" aria-label="Launch mode" data-single={modes.length===1}
    style={{'--count':modes.length,'--current':modes.indexOf(current),'--wash':choices[current].color} as CSSProperties}
    onPointerDown={e=>{if(!disabled && e.button===0){start.current=e.clientX;dragging.current=false}}}
    onPointerMove={e=>{
      if(start.current===null || disabled || (!dragging.current && Math.abs(e.clientX-start.current)<5))return;
      dragging.current=true;
      e.currentTarget.setPointerCapture(e.pointerId);
      const rect=e.currentTarget.getBoundingClientRect();
      const index=Math.floor((e.clientX-rect.left-4)*modes.length/(rect.width-8));
      setPreview(modes[Math.min(modes.length-1,Math.max(0,index))]);
    }}
    onPointerCancel={()=>{start.current=null;dragging.current=false;setPreview(null)}}
    onPointerLeave={()=>{if(!dragging.current)start.current=null}}
    onPointerUp={()=>{start.current=null;if(dragging.current && preview && !disabled)onChange(preview);setPreview(null)}}
    onClickCapture={e=>{if(dragging.current){dragging.current=false;e.stopPropagation()}}}>
    {modes.map((mode,index)=><button key={mode} className="launch-mode" role="radio" aria-checked={mode===selected}
      disabled={disabled} tabIndex={mode===selected?0:-1} title={choices[mode].title} onClick={()=>onChange(mode)}
      onKeyDown={e=>{
        const target={ArrowRight:(index+1)%modes.length,ArrowLeft:(index+modes.length-1)%modes.length,Home:0,End:modes.length-1}[e.key];
        if(target===undefined)return;
        e.preventDefault();
        (e.currentTarget.parentElement?.children[target] as HTMLButtonElement)?.focus();
        onChange(modes[target]);
      }}>
      <img draggable={false} src={'/assets/launch-modes/'+mode+'.svg'} alt=""/>{choices[mode].label}
    </button>)}
  </div>;
}
