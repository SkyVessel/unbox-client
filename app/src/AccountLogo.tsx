export function AssetMark({className='logo'}:{className?:string}){return <span aria-hidden="true" className={className+' asset-mark'}/>;}
import {useSocial} from './Social';
export type PublicLogo={id:string;name:string;resource:string|null};
export function PlayerLogo({logo,className='logo'}:{logo?:PublicLogo|null;className?:string}){
 const source=logo?['unbox-creator-crown','unbox-fluttering-cash'].includes(logo.id)?`/assets/logos/${logo.id}.svg`:logo.resource?.startsWith('https://')?logo.resource:null:null;
 return source?<img className={className} src={source} alt={logo?.name||''}/>:<AssetMark className={className}/>;
}
export function AccountLogo({microsoft,className='logo'}:{microsoft:boolean;className?:string}){
 const {assets,view}=useSocial(),selected=assets?.equipment.find(e=>e.slot==='logo')?.item,item=assets?.items.find(i=>i.id===selected&&i.kind==='logo');
 return <PlayerLogo logo={microsoft||view.self?.accountId?item:null} className={className}/>;
}
