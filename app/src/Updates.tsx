import {useEffect,useState} from 'react';
import {Download,RefreshCw,LoaderCircle} from 'lucide-react';
import {call,native} from './bridge';
import {version as appVersion} from '../../package.json';
const betaAccounts: Record<string, boolean> = {};
import type {Account} from './model';
const canPreview=(account:Account|null)=>account?.type==='microsoft'&&account.needsSignIn===false&&!!account.uuid&&Object.hasOwn(betaAccounts,account.uuid);
type Status={status:string;receiveBeta?:boolean;testingBuild?:boolean;currentVersion?:string;version?:string;notes?:string;error?:string;downloaded?:number;total?:number};
function forAccount(view:Status,account:Account|null):Status{
 return !canPreview(account)&&view.version?.includes('-beta.')?{status:'idle',currentVersion:view.currentVersion}:view;
}
export function Updates({gameBusy,account}:{gameBusy:boolean;account:Account|null}){
 const[raw,setView]=useState<Status>({status:'idle'}),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const view=forAccount(raw,account);
 useEffect(()=>{let live=true;const refresh=()=>{if(native)void call<Status>('update_status').then(v=>{if(live&&v)setView(v)}).catch(()=>{})};refresh();const t=setInterval(refresh,700);return()=>{live=false;clearInterval(t)}},[]);
 const run=async(install=false)=>{if(busy)return;setBusy(true);setError('');try{if(install)await call('install_update');else setView(await call<Status>('check_update'))}catch(e){setError(String(e))}finally{setBusy(false)}};
 const installing=['downloading','installing','restarting'].includes(view.status),message=view.status==='unpublished'?'Updates are not configured for this build.':view.status==='current'?'You’re up to date.':view.status==='available'?`Version ${view.version} is available.`:view.status==='downloading'?'Downloading and verifying update…':view.status==='installing'?'Installing update…':view.status==='restarting'?'Restarting Unbox…':'Check for launcher updates.';
 return <section className="updates" aria-label="Client updates"><div className="setting"><div><strong>Unbox Community {view.currentVersion||appVersion}</strong><small role="status">{message}</small></div><button className="secondary" disabled={!native||busy||installing||view.status==='unpublished'} onClick={()=>void run()}>{busy&&!installing?<LoaderCircle size={17} className="spin"/>:<RefreshCw size={17}/>}Check for updates</button></div>
 {canPreview(account)&&<div className="setting"><div><strong>Receive Beta updates</strong><small id="beta-update-help">Include preview versions when checking for updates. You choose when to install.</small></div><button type="button" role="switch" aria-label="Receive Beta updates" aria-describedby="beta-update-help" aria-checked={!!view.receiveBeta} className={`toggle ${view.receiveBeta?'on':''}`} disabled={!native||busy||installing||view.receiveBeta===undefined} onClick={async()=>{
   setBusy(true);setError('');
   try{const enabled=!view.receiveBeta;await call('set_beta_updates',{enabled});setView(v=>({...v,status:'idle',receiveBeta:enabled}));setView(await call<Status>('check_update'))}
   catch(e){setError(String(e))}finally{setBusy(false)}
 }}><span/></button></div>}
 {view.testingBuild&&<p className="context-note">Testing build</p>}
 {view.status==='available'&&<div className="release-notes"><h3>What’s new</h3><p>{view.notes||'Maintenance updates and fixes.'}</p></div>}
 {view.status==='available'&&<button className="primary" disabled={busy||gameBusy} onClick={()=>void run(true)}><Download size={17}/>Install and restart</button>}
 {installing&&<progress aria-label="Update download progress" max={view.total||undefined} value={view.total?view.downloaded:undefined}/>}
 {gameBusy&&<p className="context-note">You can check while playing. Close Minecraft before installing.</p>}
 {(error||view.error)&&<p className="error" role="alert">{error||view.error}</p>}
 {!native&&<p className="context-note">Open the desktop app to check for updates.</p>}
 <p className="context-note">Updates install only when you choose. Profiles and worlds are kept.</p></section>
}

export function UpdateIndicator({onOpen,onlyAvailable=false,account}:{account:Account|null;onOpen:()=>void;onlyAvailable?:boolean}){
 const[latest,setLatest]=useState<Status>({status:'idle'});
 const available=['available','downloading','installing','restarting'].includes(forAccount(latest,account).status);
 useEffect(()=>{if(!native)return;let live=true;const check=()=>call<Status>('check_update').then(v=>{if(live)setLatest(v)}).catch(()=>{});void check();const refresh=setInterval(()=>void call<Status>('update_status').then(v=>{if(live)setLatest(v)}).catch(()=>{}),2000);const periodic=setInterval(check,3600000);return()=>{live=false;clearInterval(refresh);clearInterval(periodic)}},[account?.type,account?.uuid,account?.needsSignIn]);
 if(onlyAvailable&&!available)return null;
 return <button className={`nav-btn ${available?'update-available':''}`} aria-label={available?'Update available':'Check for updates'} title={available?'Update available':'Check for updates'} onClick={onOpen}>{available?<Download size={22}/>:<RefreshCw size={22}/>}</button>;
}
