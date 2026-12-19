import {call} from './bridge';
import type {Hit} from './ProjectDetails';

export type SkinEntry={id:string;name:string|null;texture:string|null};
type Search={kind:string;query:string;category:string;sort:string;offset:number;versionFilter:string;loaderFilter:string};
export const defaultSearch:Search={kind:'Mods',query:'',category:'',sort:'relevance',offset:0,versionFilter:'',loaderFilter:''};

// Public catalog pages only. Navigation and prefetch share the same in-flight request.
function cached<T>(fetchPage:(key:string)=>Promise<T>){
 const pages=new Map<string,{until:number;result:Promise<T>}>();
 return (key:string)=>{
  const previous=pages.get(key);
  if(previous&&previous.until>Date.now())return previous.result;
  const result=fetchPage(key).catch(error=>{if(pages.get(key)?.result===result)pages.delete(key);throw error});
  pages.delete(key);pages.set(key,{until:Date.now()+180_000,result});
  if(pages.size>48)pages.delete(pages.keys().next().value!);
  return result;
 };
}
const mods=cached(key=>call<{hits:Hit[];total_hits:number}>('catalog_search',{id:'',...JSON.parse(key)}));
export const marketPage=(search:Search)=>mods(JSON.stringify(search));
export const marketCategories=cached(kind=>call<{name:string;header?:string}[]>('catalog_categories',{kind}));
const skins=cached(key=>{const [search,id]=JSON.parse(key);return call<{items:SkinEntry[];next:string|null}>('browse_skins',{op:'list',search,id})});
export const skinPage=(query='',after:string|null=null)=>skins(JSON.stringify([query,after]));
export function warmMarket(){void marketPage(defaultSearch).catch(()=>{});void marketCategories('Mods').catch(()=>{})}
export function warmSkins(){void skinPage().catch(()=>{})}

export type PublicSkin={id:string;name:string;png:string;model:'classic'|'slim'};
export const previewSkin=cached(id=>call<PublicSkin>('browse_skins',{op:'preview',id}));
export const playerSkins=cached(search=>call<PublicSkin[]>('browse_skins',{op:'players',search}));
