import {PlusMark,usePlus} from './Plus';
export function AssetMark({className='logo'}:{className?:string}){return <span aria-hidden="true" className={className+' asset-mark'}/>;}
import {useSocial} from './Social';
export type PublicLogo={id:string;name:string;resource:string|null};
export function PlayerLogo({logo,className='logo'}:{logo?:PublicLogo|null;className?:string}){
 const source=logo?logo.resource?.startsWith('https://')?logo.resource:null:null;
 return source?<img className={className} src={source} alt={logo?.name||''}/>:<AssetMark className={className}/>;
}
export function AccountLogo({className='logo'}:{className?:string}){
 const {assets}=useSocial(),selected=assets?.equipment.find(e=>e.slot==='logo')?.item,item=assets?.items.find(i=>i.id===selected&&i.kind==='logo');
 const {plus,eligible}=usePlus();
 if(plus&&!item)return <PlusMark className={className}/>;
 return <PlayerLogo logo={eligible?item:null} className={className}/>;
}
