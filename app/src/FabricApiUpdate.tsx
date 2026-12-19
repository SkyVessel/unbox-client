import {useEffect,useState} from 'react';
import {Download} from 'lucide-react';
import {call,native} from './bridge';
import type {Profile} from './model';

type Offer={current:string;latest:string;id:string;hostOnly:boolean};
export function FabricApiUpdate({profile,mode,busy,notify}:{profile?:Profile;mode?:string;busy:boolean;notify:(message:string)=>void}){
 const [offer,setOffer]=useState<Offer|null>(null),[working,setWorking]=useState(false);
 const id=profile?.id,isFabric=profile?.loader==='fabric'&&!profile.sharedHost;
 useEffect(()=>{
   let live=true;setOffer(null);
   if(!native||!id||!isFabric||!mode||busy)return;
   const check=()=>call<Offer|null>('fabric_api_update',{id,mode,accept:null})
     .then(v=>{if(live)setOffer(v?.id?v:null)}).catch(()=>{if(live)setOffer(null)});
   void check();
   window.addEventListener('unbox:profiles-changed',check);
   window.addEventListener('focus',check);
   return()=>{live=false;window.removeEventListener('unbox:profiles-changed',check);window.removeEventListener('focus',check)};
 },[id,isFabric,mode,busy]);
 if(!offer)return null;
 const label=offer.hostOnly?'Fabric API update · Waiting for owner':('Update Fabric API to '+offer.latest);
 const update=async()=>{
   setWorking(true);
   try {
     await call('fabric_api_update',{id,mode,accept:offer.id});
     setOffer(null);
     notify(mode==='own'?'Fabric API updated.':'Fabric API will update on next launch.');
     window.dispatchEvent(new Event('unbox:profiles-changed'));
   }catch(e){notify(String(e))}finally{setWorking(false)}
 };
 return <button className="secondary fabric-update" title={offer.current+' → '+offer.latest} disabled={busy||working||offer.hostOnly} onClick={()=>void update()}><Download size={16}/>{label}</button>;
}
