import catalogue from './mod-options.json';
export type Account={accountId?:string;unboxId?:string;microsoftUuid?:string|null;cloudSessionExpired?:boolean;provider?:string;needsSignIn?:boolean;skinStatus?:"ready"|"cached"|"unavailable";name:string;type:"local"|"microsoft"|"unbox";uuid?:string;skin?:string;skinModel?:"classic"|"slim"};
export type Profile = { id:string; name:string; version:string; loader:'fabric'|'vanilla'|'neoforge'|'forge'; channel?:'stable'|'beta'|'custom'; loaderVersion?:string; cleanTest?:boolean; icon:string; sharedHost?:string; sharedHostName?:string; sharedHostFace?:string|null; sharedWorld?:string; sharedUpdatedAt?:number };
export type Config = Record<string,boolean|number|string>;
export type State = {profiles:Profile[];selected:string|null;settings:{memory:number;reducedMotion:boolean;reducedTransparency:boolean;minimize:boolean;friendDirectOnly?:boolean};account:Account|null;modules?:Record<string,Config>};
export const defaults:Config = {fps:true,cps:false,coordinates:true,armor:true,crosshair:false,chat:false,sprint:false,zoom:true,minimap:false,ping:false};
for(const tabs of Object.values(catalogue.modules))for(const options of Object.values(tabs))if(Array.isArray(options))for(const o of options)defaults[o.key]=o.kind==='toggle'?o.fallback==='true':o.kind==='slider'?Number(o.fallback):o.fallback;

export const empty:State = {profiles:[],selected:null,settings:{memory:4096,reducedMotion:false,reducedTransparency:false,minimize:true,friendDirectOnly:false},account:null,modules:{}};
export const blocks = ['grass_block', 'stone', 'dirt', 'oak_planks', 'bricks', 'tnt', 'gold_block', 'iron_block', 'cobblestone', 'oak_log', 'sand', 'bookshelf', 'crafting_table', 'diamond_block', 'emerald_block', 'redstone_block', 'lapis_block', 'obsidian', 'netherrack', 'end_stone', 'quartz_block', 'amethyst_block', 'moss_block', 'pumpkin'];
export const blockLabel=(s:string)=>s.replaceAll('_',' ').replace(/\b\w/g,c=>c.toUpperCase());
export const validName=(s:string)=>s.trim().length>0 && s.trim().length<=48;

export const profileVersion=(p:Profile)=>`${p.version}${p.cleanTest?' · Clean Test':p.channel==='beta'?' · Beta':''}`;
