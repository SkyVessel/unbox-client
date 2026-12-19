import {useEffect,useRef,useState} from 'react';
import {Check,ExternalLink,LoaderCircle,LogOut,Pencil} from 'lucide-react';
import {call,native} from './bridge';
import type {Account} from './model';
import {SkinFace} from './SkinPreview';
export type AccountSnapshot={accounts:Account[];account:Account|null;storageError?:string|null};
type Info={configured:boolean;socialConfigured?:boolean;provider?:string};
type Device={id:string;code:string;interval:number;expiresIn:number;url:string;provider?:string};
export function AccountControls({account,onAccount}:{account:Account|null;onAccount:(a:Account|null,close?:boolean)=>Promise<void>}){
 const [info,setInfo]=useState<Info|null>(null),[accounts,setAccounts]=useState<Account[]>([]),[device,setDevice]=useState<Device|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[name,setName]=useState(account?.type==='local'?account.name:''),[copied,setCopied]=useState(false),[remaining,setRemaining]=useState(0),[message,setMessage]=useState('Waiting for authorization');
 const [renaming,setRenaming]=useState<string|null>(null),[playerName,setPlayerName]=useState(''),[storageError,setStorageError]=useState('');
 const [cloudMode,setCloudMode]=useState<'register'|'login'|null>(null),[email,setEmail]=useState(''),[password,setPassword]=useState('');
 const alive=useRef(true),onAccountRef=useRef(onAccount),deadline=useRef(0);onAccountRef.current=onAccount;
 const apply=async(s:AccountSnapshot,close=false)=>{setAccounts(s.accounts);setStorageError(s.storageError||'');await onAccountRef.current(s.account,close)};
 useEffect(()=>{alive.current=true;if(native){Promise.all([call<Info>('auth_info'),call<AccountSnapshot>('auth_accounts')]).then(async([i,s])=>{if(!alive.current)return;setInfo(i);await apply(s)}).catch(e=>{if(alive.current)setError(String(e))});}else setInfo({configured:false});return()=>{alive.current=false;if(native)void call('auth_cancel').catch(()=>{})}},[]);
 useEffect(()=>{
  if(!device)return;let stopped=false,timer:ReturnType<typeof setTimeout>;
  const poll=async()=>{try{const r=await call<AccountSnapshot&{status:string;interval?:number;message?:string}>('auth_poll',{id:device.id});if(stopped||!alive.current)return;if(r.status==='complete'){setDevice(null);await apply(r,true);return;}setMessage(r.message||'Waiting for authorization');timer=setTimeout(poll,(r.interval||device.interval)*1000);}catch(e){if(!stopped&&alive.current){setError(String(e));setDevice(null);}}};
  timer=setTimeout(poll,device.interval*1000);const tick=setInterval(()=>{const seconds=Math.max(0,Math.ceil((deadline.current-Date.now())/1000));setRemaining(seconds);if(!seconds){stopped=true;clearTimeout(timer);setDevice(null);setError('Sign-in code expired. Start again.');void call('auth_cancel').catch(()=>{})}},1000);
  return()=>{stopped=true;clearTimeout(timer);clearInterval(tick)};
 },[device]);
 const run=async(fn:()=>Promise<void>)=>{if(busy)return;setError('');setBusy(true);try{await fn()}catch(e){if(alive.current)setError(String(e))}finally{if(alive.current)setBusy(false)}};
 const cloudSubmit=async()=>{
  if(!cloudMode)return;
  const result=await call<AccountSnapshot>('auth_unbox_password',{mode:cloudMode,email:email.trim(),password});
  setPassword('');setCloudMode(null);await apply(result);
 };
 const beginMicrosoft=async()=>{setCopied(false);setMessage('Waiting for authorization');const d=await call<Device>('auth_begin');if(alive.current){deadline.current=Date.now()+d.expiresIn*1000;setRemaining(d.expiresIn);setDevice(d);await call('auth_open');}};
 return <div className="account-options">
  <>
  {!device&&accounts.length>0&&<div className="saved-accounts" aria-label="Saved accounts">{accounts.map(a=><div className={`saved-account ${a.accountId===account?.accountId?'selected':''}`} key={a.accountId}>
   <button className="account-choice" disabled={busy} aria-label={`Use ${a.name} · ${a.provider}`} onClick={()=>run(async()=>{if(a.type==='microsoft'&&a.needsSignIn)await beginMicrosoft();else await apply(await call<AccountSnapshot>('auth_select',{accountId:a.accountId}),true)})}><span className="avatar"><SkinFace skin={a.skin}/></span><span><strong>{a.name}</strong><small>{a.needsSignIn?'Sign in again':a.provider||'Microsoft · Java Edition'}</small></span>{a.accountId===account?.accountId&&<Check size={17}/>}</button>
   {(a.type==='local'||a.type==='unbox')&&<button className="icon-btn" disabled={busy} aria-label={`Rename ${a.name}`} title="Change player name" onClick={()=>{setRenaming(a.accountId||null);setPlayerName(a.name);setError('')}}><Pencil size={16}/></button>}
   <button className="icon-btn remove-account" disabled={busy} aria-label={`Remove ${a.name} · ${a.provider}`} title="Remove account from this device" onClick={()=>run(async()=>apply(await call<AccountSnapshot>('auth_sign_out',{accountId:a.accountId})))}><LogOut size={17}/></button>
  </div>)}</div>}
  {renaming&&<form className="unbox-signin" aria-label="Change player name" onSubmit={e=>{e.preventDefault();void run(async()=>{await apply(await call<AccountSnapshot>('auth_local_rename',{accountId:renaming,name:playerName.trim()}));setRenaming(null)})}}><label>Player name<input autoFocus required pattern="[A-Za-z0-9_]{1,16}" minLength={1} maxLength={16} value={playerName} disabled={busy} onChange={e=>setPlayerName(e.target.value)}/></label><small>Names can be shared. Your account, friends and worlds stay the same.</small><button type="submit" className="primary" disabled={busy}>Save name</button><button type="button" className="text-button" disabled={busy} onClick={()=>setRenaming(null)}>Cancel</button></form>}
  {device?<section className="device-signin" aria-label="Microsoft authorization"><small>{device.provider||info?.provider}</small><p>Enter this code on Microsoft's website.</p><button className="device-code" aria-label="Copy sign-in code" onClick={()=>run(async()=>{await navigator.clipboard.writeText(device.code);setCopied(true)})}>{device.code}</button><small>{copied?'Copied':'Click to copy'} · Expires in {Math.floor(remaining/60)}:{String(remaining%60).padStart(2,'0')}</small><button className="primary" disabled={busy} onClick={()=>run(async()=>{await call('auth_open')})}>Open Microsoft <ExternalLink size={16}/></button><p role="status"><LoaderCircle className="spin" size={16}/>{message}</p><button className="secondary" disabled={busy} onClick={()=>run(async()=>{await call('auth_cancel');setDevice(null)})}>Cancel sign-in</button></section>:<button className="primary microsoft-signin" disabled={!native||!info?.configured||busy} onClick={()=>run(beginMicrosoft)}>{busy?<LoaderCircle className="spin" size={18}/>:<span className="ms-mark"/>}Sign in with Microsoft</button>}
  {!device&&native&&info?.configured&&<div className="account-provider"><small>{info.provider} · Secure account storage</small></div>}
  {!native&&<p className="context-note">Microsoft sign-in is available in the desktop app.</p>}
  {native&&info&&!info.configured&&<p className="context-note">Microsoft sign-in is not configured for this build.</p>}
  {!device&&native&&info?.socialConfigured&&(cloudMode?<form className="unbox-signin" aria-label="Unbox account" onSubmit={e=>{e.preventDefault();void run(cloudSubmit)}}>
   <strong>{cloudMode==='register'?'Create Unbox account':'Sign in to Unbox'}</strong>
   {cloudMode==='register'&&account?.type==='local'&&<small>Your current player {account.name} will keep their worlds and friends.</small>}
   <label>Email<input autoFocus required type="email" autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)}/></label>
   <label>Password<input required type="password" autoComplete={cloudMode==='register'?'new-password':'current-password'} minLength={12} maxLength={128} value={password} onChange={e=>setPassword(e.target.value)}/></label>
   <button className="primary" disabled={busy}>{cloudMode==='register'?'Create account':'Sign in'}</button>
   <button type="button" className="text-button" disabled={busy} onClick={()=>{setPassword('');setCloudMode(null)}}>Cancel</button>
  </form>:<div className="unbox-entry">
   <button className="secondary" disabled={busy} onClick={()=>{setError('');setCloudMode('login')}}>Sign in to Unbox</button>
   {account?.type!=='unbox'&&<button className="text-button" disabled={busy} onClick={()=>{setError('');setCloudMode('register')}}>Create Unbox account</button>}
   {account?.type==='microsoft'&&accounts.filter(a=>a.type==='unbox'&&a.unboxId&&!a.microsoftUuid).map(a=><button key={a.unboxId} className="secondary" disabled={busy} onClick={()=>run(async()=>apply(await call<AccountSnapshot>('auth_unbox_link',{unboxId:a.unboxId})))}>Link {account.name} to {a.name}’s Unbox account</button>)}
   {account?.cloudSessionExpired&&<small>Sign in again for friends and wardrobe. Local play is available.</small>}
   {account?.microsoftUuid&&<small>Linked to Minecraft</small>}
  </div>)}
  {error&&<p className="error" role="alert">{error}</p>}
  {storageError&&<div className="context-note" role="status"><p>{storageError}</p><button className="text-button" disabled={busy} onClick={()=>run(async()=>apply(await call<AccountSnapshot>('auth_accounts')))}>Retry secure storage</button></div>}
  {!device&&<details className="local-account"><summary>Local play</summary><p>Singleplayer and private Unbox worlds. Local profiles and skins stay on this device.</p><label>Player name<input placeholder="Player" value={name} maxLength={16} onChange={e=>setName(e.target.value)}/></label><button className="secondary" disabled={busy||!/^[A-Za-z0-9_]{1,16}$/.test(name)} onClick={()=>run(async()=>{if(native)await apply(await call<AccountSnapshot>('auth_local',{name}),true);else await onAccount({name,type:'local'})})}>Use local account</button></details>}
 </>
 </div>
}
