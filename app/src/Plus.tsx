import {createContext,useContext,useEffect,useRef,useState,type ReactNode} from 'react';
import {ArrowUpRight,Infinity as Unlimited,Plus,Sparkles,X} from 'lucide-react';
import {BrandMark} from './BrandMark';
import {useSocial,type Assets,type SocialView} from './Social';
import {call} from './bridge';
import type {Account} from './model';
import './plus.css';

const Membership=createContext({plus:false,eligible:false,openPlus:()=>{}});
export const usePlus=()=>useContext(Membership);

function assetOwner(account:Account|null,self:SocialView['self']){
 if(!account?.accountId||account.needsSignIn||account.cloudSessionExpired)return;
 if(account.type==='microsoft')return account.uuid?.replaceAll('-','').toLowerCase();
 if(account.type!=='unbox')return;
 // A link created on another device can precede a fresh local sign-in.
 const id=account.unboxId?'unbox:'+account.unboxId:account.accountId;
 const linked=self?.kind==='unbox'&&'unbox:'+(self.accountId||self.id)===id?self.microsoftUuid:undefined;
 return (linked||account.microsoftUuid)?.replaceAll('-','').toLowerCase()||id;
}

function activeUntil(owner:string|undefined,assets?:Assets){
 if(!owner||assets?.plusOwner!==owner)return 0;
 return assets.plusUntil&&assets.plusUntil>Date.now()&&assets.features.includes('plus')&&
  assets.items.some(item=>item.kind==='role'&&item.id==='unbox-plus')?assets.plusUntil:0;
}

export function PlusMark({className='logo'}:{className?:string}){
 return <span className={className+' plus-mark'} role="img" aria-label="Unbox Plus"><BrandMark className="plus-box" decorative/><Plus className="plus-sign" strokeWidth={3.6} aria-hidden/></span>;
}
export function PlusBrand(){return usePlus().plus?<PlusMark/>:<BrandMark/>}
export function GoPro(){
 const {plus,openPlus,eligible}=usePlus();
 if(!eligible)return null;
 return <button className={'go-pro'+(plus?' active':'')} aria-label={plus?'Unbox Plus':'Go Pro'} onClick={openPlus}><PlusMark className="pro-icon"/>{plus?'Unbox Plus':'Go Pro'}</button>;
}

export function PlusProvider({account,children}:{account:Account|null;children:ReactNode}){
 const {assets,view}=useSocial(),owner=assetOwner(account,view.self),until=activeUntil(owner,assets);
 const [open,setOpen]=useState(false);
 return <Membership.Provider value={{plus:!!until,eligible:!!owner,openPlus:()=>setOpen(true)}}>
  {children}
  {open&&<Upgrade account={account} owner={owner} until={until} close={()=>setOpen(false)}/>}
 </Membership.Provider>;
}

function Upgrade({account,owner,until,close}:{account:Account|null;owner?:string;until:number;close:()=>void}){
 const {assetAction,assetsBusy}=useSocial();
 const ref=useRef<HTMLDialogElement>(null);
 const [redeeming,setRedeeming]=useState(false),[code,setCode]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const eligible=account&&owner;
 useEffect(()=>{const dialog=ref.current!;dialog.showModal();return ()=>dialog.close()},[]);
 async function purchase(){
  setError('');setNotice('');
  try{await call('open_plus_checkout');setRedeeming(true)}catch(e){setError(String(e))}
 }
 async function redeem(){
  if(!eligible||assetsBusy||!code.trim())return;
  setError('');setNotice('');
  try{
   const result=await assetAction('redeem',code.trim());
   setCode('');setRedeeming(false);
   setNotice(result.duplicate?'This account already redeemed that code.':activeUntil(owner,result)?'Plus activated. Choose Cash in My skins → Logo.':'Code redeemed. Your Plus status is unchanged.');
  }catch(e){setError(String(e))}
 }
 return <dialog className="modal plus-dialog" ref={ref} aria-label="Unbox Plus" onCancel={close}>
  <button className="icon-btn" aria-label="Close Plus" onClick={close}><X size={19}/></button>
  <h2><PlusMark/>Unbox Plus</h2>
  <div className="plus-price"><strong>$2.99</strong> USD for 2 months</div>
  <p>{until?'Active until '+new Date(until).toLocaleString('en-US',{dateStyle:'medium',timeStyle:'short'})+'. New codes extend your time.':'Starts when you redeem your code. No auto-renewal.'}</p>
  <ul>
   <li><Unlimited aria-hidden/>Unlimited cape slots</li>
   <li><Sparkles size={16}/>Cash logo <small>Yours to keep</small></li>
   <li><Sparkles aria-hidden/>Future member perks</li>
  </ul>
  {eligible?<>
   {redeeming?<form onSubmit={e=>{e.preventDefault();void redeem()}}>
    <label htmlFor="plus-code">Redeem for <strong>{account.name}</strong></label>
    <input id="plus-code" autoFocus required autoComplete="off" spellCheck={false} maxLength={100} placeholder="Code from your email" value={code} disabled={assetsBusy} onChange={e=>setCode(e.target.value)}/>
    <button className="primary" disabled={assetsBusy||!code.trim()}>{assetsBusy?'Redeeming…':'Redeem'}</button>
   </form>:<>
    
    <p>Purchases are disabled in this community build.</p>
   </>}
   <button className="plus-link" disabled={assetsBusy} onClick={()=>{setError('');setNotice('');setRedeeming(!redeeming)}}>{redeeming?'Back to offer':'Redeem code'}</button>
  </>:<p className="plus-auth">Sign in with an Unbox account or a Microsoft account that owns Minecraft Java Edition to get Plus.</p>}
  {error&&<p role="alert">{error}</p>}
  {notice&&<p role="status">{notice}</p>}
 </dialog>;
}
