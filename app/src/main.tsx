import {warmMarket,warmSkins} from './catalogCache';
import {PartyFiles,PartyPanel,useParty,type PartyProfile} from './Party';
import {FabricApiUpdate} from './FabricApiUpdate';
import {ProfileWorlds} from './ProfileWorlds';

import {News} from './News';
import {Updates, UpdateIndicator} from './Updates';

import {AccountLogo} from './AccountLogo';
import {GoPro,PlusBrand,PlusProvider} from './Plus';

import {SocialProvider,InvitationNotifications,useSocial} from './Social';
import {Friends} from "./Friends";
import {CommunityProvider,FriendsPage,CommunityNavIcon,community} from './Community';
import {Marketplace} from './Marketplace';
import {ContentList,type ContentProject} from "./ContentList";
import React,{useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {Home,Compass,Settings,Shirt,Plus,Play,Pause,ChevronDown,X,Check,Users,FolderOpen,ArrowUpRight,Info,Leaf,LoaderCircle} from 'lucide-react';
import {call,native,persist,saveModules} from './bridge';
import {defaults,empty,type State,type Profile,type Config} from './model';
import './style.css';
import {GlassProfiles} from './GlassProfiles';
import {BackgroundSettings,useWindowAppearance} from './WindowAppearance';
import {GraphicsApi} from './GraphicsApi';
import {WorldBackups} from './WorldBackups';
import {ProfileWizard,SharedWith} from './ProfileControls';
import {AccountControls} from './AccountControls';
import {SkinFace} from './SkinPreview';
import {SkinManager} from './SkinManager';
import {LaunchModes,type Mode,type ModeSelection} from './LaunchModes';
import './glass.css';
type Job={busy:boolean;stage:string;progress?:number;error?:string;profileId?:string};

function Toggle({value,onChange,label,disabled=false}:{value:boolean;onChange:()=>void;label:string;disabled?:boolean}){return <button type="button" role="switch" aria-label={label} aria-checked={value} disabled={disabled} className={`toggle ${value?'on':''}`} onClick={onChange}><span/></button>}
function Modal({title,action,children,onClose}:{title:string;action?:React.ReactNode;children:React.ReactNode;onClose:()=>void}){const ref=useRef<HTMLDialogElement>(null);useEffect(()=>{const d=ref.current!;d.showModal();const c=(e:Event)=>{e.preventDefault();onClose()};d.addEventListener('cancel',c);return()=>d.removeEventListener('cancel',c)},[]);return <dialog ref={ref} className="modal" aria-label={title}><header><h2>{title}</h2>{action}<button className="icon-btn" aria-label="Close" onClick={onClose}><X size={20}/></button></header>{children}</dialog>}
function App(){
 const [state,setState]=useState<State>(empty),[loaded,setLoaded]=useState(false),[startupError,setStartupError]=useState(''),[page,setPage]=useState('Home'),[tab,setTab]=useState('News'),[wizard,setWizard]=useState(false),[accountOpen,setAccountOpen]=useState(false),[settingsTab,setSettingsTab]=useState('Appearance'),[toast,setToast]=useState(''),[job,setJob]=useState<Job>({busy:false,stage:'Idle'}),[dataDir,setDataDir]=useState(''),[visible,setVisible]=useState(!document.hidden);
 const appearance=useWindowAppearance(state.settings.reducedTransparency);
 const [deleting,setDeleting]=useState<Profile[]|null>(null),[deleteBusy,setDeleteBusy]=useState(false),[recovery,setRecovery]=useState<string[]>([]);
 const [library,setLibrary]=useState(false),[visitedLibrary,setVisitedLibrary]=useState(false),[picker,setPicker]=useState(false);
 const [chatPeer,setChatPeer]=useState('');
 const [market,setMarket]=useState<{id:string;kind:string;entry:number;project?:ContentProject}|null>(null),[marketBusy,setMarketBusy]=useState(false);
 const profile=state.profiles.find(p=>p.id===state.selected);
 const toastTimer=useRef<ReturnType<typeof setTimeout>|null>(null),stateRef=useRef(state);
 stateRef.current=state;
 useEffect(()=>{const open=()=>setAccountOpen(true);window.addEventListener('unbox-open-account',open);return()=>window.removeEventListener('unbox-open-account',open)},[]);
 const accountKey=(account:State['account'])=>account?account.accountId||`${account.type}:${account.uuid||account.name}`:'';
 const party=useParty(loaded?accountKey(state.account):'',profile?.id||'');
 const [partyReview,setPartyReview]=useState<PartyProfile|null>(null);
 const guest=party.state.guest,hostProfile=party.state.manifest;
 const launchParty=async()=>{
  if(!partyReview||party.running)return;
  try{const result=await party.prepare(partyReview);await call('start_game',{id:result.id,expectedMode:result.mode,username:state.account?.name||'Player',memory:state.settings.memory,prepareOnly:false});setPartyReview(null);setJob({busy:true,stage:'Checking files',profileId:result.id,progress:0})}
  catch(e){notify(String(e));setPartyReview(null)}
 };
 const notify=(s:string)=>{setToast(s);if(toastTimer.current)clearTimeout(toastTimer.current);toastTimer.current=setTimeout(()=>setToast(''),6000)};
 const [modes,setModes]=useState<(ModeSelection & {key:string})|null>(null);
 const [savingMode,setSavingMode]=useState(false);
 const profileKey=[profile?.id,profile?.version,profile?.loader,profile?.channel,profile?.sharedHost].join('/');
 const selection=modes?.key===profileKey?modes:null;
 useEffect(()=>{
   let live=true;
   if(profile && native)call<ModeSelection>('launch_modes',{id:profile.id}).then(result=>{
     if(live && result?.modes?.length)setModes({...result,key:profileKey});
   }).catch(e=>{if(live)notify(String(e))});
   return ()=>{live=false};
 },[profileKey]);
 const [modeWarning,setModeWarning]=useState<{key:string;from:Mode;to:Mode}|null>(null);
 const changeMode=async(mode:Mode,confirmFrom?:Mode)=>{
   if(!profile || !selection || selection.selected===mode || savingMode || job.busy)return;
   setSavingMode(true);
   try{
     const result=await call<ModeSelection&{needsBackup?:boolean;backup?:string}>('launch_modes',{id:profile.id,mode,confirmFrom});
     if(stateRef.current.selected!==profile.id)return;
     if(result.needsBackup){setModeWarning({key:profileKey,from:result.selected,to:mode});return}
     if(result.backup)notify('Worlds backed up to '+result.backup);
     if(stateRef.current.selected===profile.id)setModes({...result,key:profileKey});
   }catch(e){notify(String(e))}finally{if(confirmFrom)setModeWarning(null);setSavingMode(false)}
 };
 const boot=()=>{setStartupError('');return call<{state:State;dataDirectory:string;storageError?:string}>('bootstrap').then(r=>{setState({...empty,...r.state});setDataDir(r.dataDirectory);setLoaded(true);if(r.storageError)notify(r.storageError)}).catch(e=>setStartupError(String(e)))};
 useEffect(()=>{
  if(!native||!loaded||!visible||job.busy)return;
  const timer=setTimeout(()=>{warmMarket();if(state.account)warmSkins()},1200);
  return()=>clearTimeout(timer);
 },[loaded,visible,job.busy,!!state.account]);
 useEffect(()=>{const refresh=()=>void boot(),open=(e:Event)=>{setChatPeer((e as CustomEvent<string>).detail);setPage('Friends')};window.addEventListener('unbox:profiles-changed',refresh);window.addEventListener('unbox:open-chat',open);return()=>{window.removeEventListener('unbox:profiles-changed',refresh);window.removeEventListener('unbox:open-chat',open)}},[]);
 useEffect(()=>{void boot();const v=()=>setVisible(!document.hidden);document.addEventListener('visibilitychange',v);return()=>document.removeEventListener('visibilitychange',v)},[]);
 useEffect(()=>{let live=true;const refresh=()=>call<Job>('status').then(j=>{if(live)setJob(j)}).catch(()=>{});void refresh();const timer=setInterval(refresh,1000);return()=>{live=false;clearInterval(timer)}},[]);

 useEffect(()=>{if(!native||!profile)return;const refresh=()=>call<Config>('read_modules',{id:profile.id}).then(c=>setState(s=>({...s,modules:{...s.modules,[profile.id]:{...s.modules?.[profile.id],...c}}}))).catch(e=>notify(String(e)));refresh();window.addEventListener('focus',refresh);return()=>window.removeEventListener('focus',refresh)},[profile?.id]);
 useEffect(()=>{if(native&&job.profileId)void boot()},[job.profileId,job.stage]);
 const update=async(next:State)=>{try{const saved=await persist(next);setState(saved||next)}catch(e){notify(`Could not save: ${String(e)}`)}};
 const launch=async(prepareOnly=false)=>{if(guest&&!prepareOnly){if(!state.account||state.account.needsSignIn){setAccountOpen(true);return}if(hostProfile)setPartyReview(hostProfile);return}if(!profile){setWizard(true);return}if((!state.account||state.account.needsSignIn)&&!prepareOnly){setAccountOpen(true);return}try{await call('start_game',{id:profile.id,username:state.account?.name||'Player',memory:state.settings.memory,prepareOnly,...(selection?{expectedMode:selection.selected}:{})});setJob({busy:true,stage:'Checking files',profileId:profile.id,progress:0})}catch(e){notify(String(e))}};
 const folder=()=>call('open_folder',{id:profile?.id||null}).catch(e=>notify(String(e)));
 if(!loaded)return <div className="loading">{startupError?<div className="startup-error"><h2>Could not open Unbox</h2><p role="alert">{startupError}</p><button className="primary" onClick={()=>void boot()}>Retry</button></div>:<><LoaderCircle className="spin"/> Opening Unbox Community</>}</div>;
 return <SocialProvider key={state.account?.type} accountKey={accountKey(state.account)}><CommunityProvider key={accountKey(state.account)} profiles={state.profiles} busy={job.busy||marketBusy}><PlusProvider account={state.account}><div data-ink={appearance.opaque ? 'black' : appearance.textColor} style={{'--glass-opacity':(100-appearance.transparency)/100,'--background-blur':appearance.blur+'px'} as React.CSSProperties} className={`shell ${state.settings.reducedMotion?'reduced-motion':''} ${state.settings.reducedTransparency?'opaque':''} ${!visible||job.stage==='Playing'?'paused':''}`}>
  {!appearance.opaque && <div className="picture-backdrop" aria-hidden="true">
    <img className="picture-blur" src={appearance.picture.url} alt=""/>
    {page==='Home' && <div className="picture-footer-blur"><img src={appearance.picture.url} alt=""/></div>}<div className="picture-tint"/>
  </div>}
  <div className="topbar" data-tauri-drag-region="deep"><PlusBrand/><span className="brand">UNBOX <span>CLIENT</span></span><div className="glass-tools">{page==='Home'&&!guest&&<FabricApiUpdate profile={profile} mode={selection?.selected} busy={!!job.busy} notify={notify}/>}<UpdateIndicator account={state.account} onlyAvailable onOpen={()=>{if(!marketBusy){setPage('Settings');setSettingsTab('Updates')}}}/><button className="icon-btn" title="Create profile" aria-label="Create profile" onClick={()=>{setPicker(false);setWizard(true)}}><Plus size={20}/></button><SharedWith profile={profile} account={accountKey(state.account)}/><button className="icon-btn" aria-label="Settings" title="Settings" disabled={marketBusy} onClick={()=>{setPicker(false);setSettingsTab('Appearance');setPage('Settings')}}><Settings size={19}/></button></div><button className="account" onClick={()=>setAccountOpen(true)}>{state.account?<><span className="avatar"><SkinFace skin={state.account.skin}/><i/></span><span className="account-name"><AccountLogo className="account-badge"/><strong>{state.account.name}</strong></span><small>{state.account.type==='microsoft'?'Microsoft':state.account.type==='unbox'?'Unbox':'Local'}</small></>:<><Users size={18}/><strong>Sign in</strong></>}<ChevronDown size={15}/></button></div>
  <div className="window-grips" aria-hidden="true">
    <i className="grip-left" data-tauri-drag-region="true"/><i className="grip-right" data-tauri-drag-region="true"/><i className="grip-bottom" data-tauri-drag-region="true"/>
  </div>
  <nav className="rail" aria-label="Main navigation">{[{name:'Home',icon:Home},{name:'Discover',icon:Compass},{name:'Friends',icon:CommunityNavIcon},{name:'Skins',icon:Shirt}].map(n=><button key={n.name} className={`nav-btn ${page===n.name?'selected':''}`} aria-label={n.name} title={n.name} disabled={marketBusy} onClick={()=>{setPicker(false);if(n.name==='Discover')setMarket({id:'',kind:'Mods',entry:Date.now()});setPage(n.name)}}><n.icon size={23}/></button>)}</nav>
  <main key={page} data-tauri-drag-region={page==='Home'?'true':undefined} className="panel" data-page={page}>
  {page==='Home'&&<>
   <section className="hero" aria-label="Launch game"><div className="glass-anchor">{guest?<div className="party-home-profile"><strong>{hostProfile?.version||'Party'}</strong><span>{hostProfile?.name||'Waiting for host…'} · {hostProfile?.loader}</span></div>:<GlassProfiles profiles={state.profiles} selected={profile} open={picker} toggle={setPicker} onSelect={id=>void update({...stateRef.current,selected:id})} onCreate={()=>setWizard(true)} folder={folder} remove={setDeleting} runningId={job.busy?job.profileId:undefined}/>}
     <div className="home-modes" aria-label="Home view"><button aria-label="Home overview" aria-pressed={!library} onClick={()=>{setLibrary(false);setPicker(false)}}>Home</button><button aria-pressed={library} onClick={()=>{if(!library&&tab==='News')setTab('Mods');setVisitedLibrary(true);setLibrary(true);setPicker(false)}}>Mods</button></div></div>
    <div className="launch-center">{!guest&&selection&&<LaunchModes key={profileKey} selection={selection} disabled={job.busy||savingMode||marketBusy} onChange={changeMode}/>}<div className={`launch-group ${job.stage==='Playing'?'playing':''}`}><button className="launch" aria-label={job.stage==='Playing'?'playing':job.busy?'launching':'launch'} disabled={job.busy||savingMode||party.running||(guest&&(!party.state.connected||!hostProfile))} onClick={()=>launch()}>{job.stage==='Playing'?<Pause size={25} fill="currentColor" aria-hidden="true"/>:<Play size={25} fill="currentColor" aria-hidden="true"/>}{job.busy&&job.stage!=='Playing'?<span className="launch-letters" aria-hidden="true">{'launching'.split('').map((letter,i)=><span key={i} style={{animationDelay:`${i*85}ms`}}>{letter}</span>)}</span>:job.stage==='Playing'?'playing':'launch'}</button></div>{job.busy&&job.stage!=='Playing'&&<div className="launch-progress" role="status"><span>{job.stage}</span><progress aria-label="Launch progress" max="100" value={job.progress||0}/></div>}{job.error&&<button className="launch-error" onClick={folder}>{job.error} <FolderOpen size={15}/></button>}</div>
   </section>
   <section className={"home-bottom"+(library?" revealed":"")+(picker?" picking":"")} inert={!library} aria-hidden={!library}><div className="content-area" inert={picker}><div className="tabs" role="tablist" aria-label="Profile content">{(guest?['Mods','Packs','Shaders']:['News','Mods','Packs','Shaders','Worlds']).map(t=><button key={t} role="tab" aria-selected={tab===t} className={tab===t?'active':''} onClick={()=>setTab(t)}>{t}</button>)}{!guest&&tab!=='News'&&tab!=='Worlds'&&<><button className="icon-btn end content-add" disabled={!profile||!!profile.sharedHost} title={profile?.sharedHost?"Friend profile is read-only":`Browse ${tab.toLowerCase()}`} aria-label={`Browse ${tab.toLowerCase()}`} onClick={()=>{if(profile){setMarket({id:profile.id,kind:tab,entry:Date.now()});setPage('Discover')}}}><Plus size={21}/></button><button className="icon-btn content-add" disabled={!profile} title={`Open ${tab.toLowerCase()} folder`} aria-label={`Open ${tab.toLowerCase()} folder`} onClick={()=>call('open_content_folder',{id:profile?.id,kind:tab}).catch(e=>notify(String(e)))}><FolderOpen size={21}/></button></>}</div>
   {!visitedLibrary?null:guest?<PartyFiles profile={hostProfile} kind={['Packs','Shaders'].includes(tab)?tab:'Mods'}/>:tab==='News'?<News/>:tab==='Worlds'?<ProfileWorlds key={profile?.id} profile={profile} profiles={state.profiles} busy={job.busy}/>:<ContentList key={`${profile?.id}-${tab}-${tab==="Mods"?selection?.selected:""}`} id={profile?.id} mode={selection?.selected} offerCapes={!!profile&&(selection?.selected==='fps'||selection?.selected==='own')&&(['1.20.1','1.21.11','26.1','26.1.2','26.2','26.3'].includes(profile.version)&&['fabric','neoforge'].includes(profile.loader)||profile.version==='1.16.5'&&profile.loader==='fabric')} offerViewmodel={profile?.version==='26.2'&&['fabric','neoforge'].includes(profile.loader)} kind={tab} readOnly={!!profile?.sharedHost} busy={!!job.busy&&job.profileId===profile?.id} onCreate={()=>setWizard(true)} onViewProject={project=>{setMarket({id:profile?.id||'',kind:'Mods',entry:Date.now(),project});setPage('Discover')}}/>}
   </div>{visitedLibrary&&<div className="home-social"><Friends/><PartyPanel party={party} account={state.account}/></div>}</section>
  </>}
  {page==='Friends'&&<FriendsPage partyPanel={<PartyPanel party={party} account={state.account}/>} key={accountKey(state.account)} profiles={state.profiles} gameBusy={job.busy} initialPeer={chatPeer} onBusy={setMarketBusy}/>}
  {page==='Discover'&&market&&<Marketplace key={market.entry} profiles={state.profiles} initialId={market.id} initialKind={market.kind} initialProject={market.project} gameBusy={job.busy} onBusy={setMarketBusy} onBack={(id,kind)=>{if(id)void update({...stateRef.current,selected:id});setTab(kind);setVisitedLibrary(true);setLibrary(true);setPage('Home')}}/>}
  {page==='Settings'&&<section className="page-content"><header className="page-header"><h1>SETTINGS</h1><span className="muted"><Check size={15}/> Saved locally</span></header><div className="settings-layout"><nav aria-label="Settings categories">{['Appearance','Game','Accounts','Multiplayer','Storage','Updates','About'].map(t=><button key={t} className={settingsTab===t?'active':''} onClick={()=>setSettingsTab(t)}>{t}</button>)}</nav><div className="settings-body"><h2>{settingsTab}</h2>{settingsTab==='About'&&<><p className="context-note">Unbox uses open-source mods. Review their authors, licenses and the source code for our native ports.</p><button className="secondary" onClick={()=>call('open_licenses').catch(e=>notify(String(e)))}>Third-party licenses &amp; source code <ArrowUpRight size={16}/></button></>}{settingsTab==='Updates'&&<Updates account={state.account} gameBusy={job.busy}/>}{settingsTab==='Game'&&<>{profile&&selection&&<WorldBackups key={profileKey} id={profile.id} busy={!!job.busy||savingMode}/>}{profile&&selection&&<GraphicsApi key={profileKey+selection.selected} id={profile.id} mode={selection.selected} busy={!!job.busy}/>}<label className="setting"><div><strong>Memory</strong><small>Applied on the next launch</small></div><select aria-label="Memory" value={state.settings.memory} onChange={e=>update({...state,settings:{...state.settings,memory:Number(e.target.value)}})}>{[2048,4096,6144,8192,12288,16384].map(m=><option key={m} value={m}>{m/1024} GB</option>)}</select></label><div className="setting"><div><strong>Java runtime</strong><small>Selected for the Minecraft version in your profile</small></div><span className="pill">Java 8 / 17 / 21 / 25</span></div><div className="setting"><div><strong>After launch</strong><small>Minimize the launcher while you play</small></div><Toggle label="Minimize after launch" value={state.settings.minimize} onChange={()=>update({...state,settings:{...state.settings,minimize:!state.settings.minimize}})}/></div><div className="quiet-note"><Leaf size={18}/>Background effects pause while the game runs or the launcher is hidden.</div></>}{settingsTab==='Appearance'&&<><BackgroundSettings appearance={appearance}/><div className="setting"><div><strong>Reduced motion</strong><small>Reduce interface animations</small></div><Toggle label="Reduced motion" value={state.settings.reducedMotion} onChange={()=>update({...state,settings:{...state.settings,reducedMotion:!state.settings.reducedMotion}})}/></div><div className="setting"><div><strong>Reduced transparency</strong><small>Use a solid white panel</small></div><Toggle label="Reduced transparency" value={state.settings.reducedTransparency} onChange={()=>update({...state,settings:{...state.settings,reducedTransparency:!state.settings.reducedTransparency}})}/></div></>}{settingsTab==='Accounts'&&<><div className="setting"><div><strong>{state.account?.name||'Not signed in'}</strong><small>{state.account?.type==='microsoft'?'Microsoft · Java Edition':'Local play & private offline-mode servers'}</small></div><button className="secondary" onClick={()=>setAccountOpen(true)}>{state.account?'Change':'Add'}</button></div><div className="quiet-note"><Info size={18}/>Microsoft authorization opens in your browser. Credentials are protected by your operating system.</div></>}{settingsTab==='Multiplayer'&&<><Friends/><p className="context-note">Invites use your local network first, then a free e4mc relay. Both players need Fabric or NeoForge. Local players can join private worlds; their temporary connection code expires after inactivity. Joining prepares the matching profile automatically. Keep Unbox open while sharing.</p></>}{settingsTab==='Storage'&&<><div className="setting"><div><strong>Unbox data</strong><small className="path">{dataDir}</small></div><button className="secondary" onClick={()=>call('open_folder',{id:null}).catch(e=>notify(String(e)))}><FolderOpen size={17}/>Open folder</button></div><p className="context-note">26.x worlds and resource packs use shared local libraries. Minecraft 1.8.9 keeps separate worlds and packs. Each profile keeps its own mods and configuration.</p></>}</div></div></section>}
  {page==='Skins'&&<section className="page-content skins-page">{!state.account&&<header className="page-header"><h1>SKINS</h1></header>}<div className={state.account?'skins-account':'skins-empty'}>{state.account?<SkinManager key={state.account.accountId||state.account.uuid||state.account.name} account={state.account} onAccount={async account=>{const latest=stateRef.current,next={...latest,account};await persist(next);setState(next)}} onSignIn={()=>setAccountOpen(true)}/>:<><Shirt size={42}/><h2>Sign in to see your skin</h2><button className="primary" onClick={()=>setAccountOpen(true)}>Sign in</button></>}</div></section>}
  </main>
  {wizard&&<ProfileWizard onClose={()=>setWizard(false)} onCreate={async(p,friends)=>{const current=stateRef.current;const next={...current,profiles:[...current.profiles.filter(existing=>existing.id!==p.id),p],selected:p.id,modules:{...current.modules,[p.id]:{...defaults}}};await saveModules(p.id,defaults);const saved=await persist(next);setState(saved||next);setWizard(false);if(friends.length){try{await community('share',{profileId:p.id,members:friends});notify('Shared profile created.')}catch(e){notify('Profile saved locally. Sharing failed: '+String(e)+'. Retry in Share with friends.')}}else notify('Profile created. Launch to download and play.')}}/>}
  {modeWarning&&modeWarning.key===profileKey&&<Modal title="Protect shared worlds" onClose={()=>{if(!savingMode)setModeWarning(null)}}>
    <p className="mode-backup-note">Switching to <strong>{{client:'Client Mods',fps:'FpsBoostOnly',own:'YourOwnMods'}[modeWarning.to]}</strong> changes which mods load. Opening a shared world without its mods can permanently remove blocks or items.</p>
    <p className="mode-backup-note">Unbox will copy all worlds in this save folder to library/mode-backups before switching. Each copy takes extra disk space.</p>
    <footer><button className="secondary" disabled={savingMode} onClick={()=>setModeWarning(null)}>Cancel</button>
    <button className="primary" disabled={savingMode||job.busy} onClick={()=>void changeMode(modeWarning.to,modeWarning.from)}>{savingMode?'Backing up...':'Back up and switch'}</button></footer>
  </Modal>}
  {partyReview&&<Modal title={partyReview.name} onClose={()=>{if(!party.running)setPartyReview(null)}}><p>{partyReview.version} · {partyReview.loader} · {partyReview.mode}</p><PartyFiles profile={partyReview}/><footer><span role="status">{party.progress}</span><button className="primary" disabled={party.running||partyReview!==hostProfile||!party.state.connected} onClick={()=>void launchParty()}>{party.running?'Syncing…':'Sync and launch'}</button></footer></Modal>}
  {accountOpen&&<Modal title="Your account" action={<GoPro/>} onClose={()=>setAccountOpen(false)}><AccountControls account={state.account} onAccount={async (account,close=true)=>{const next={...state,account};await persist(next);setState(next);if(close)setAccountOpen(false)}}/></Modal>}
  {deleting&&<Modal title={deleting.length===1?'Delete profile?':`Delete ${deleting.length} profiles?`} onClose={()=>{if(!deleteBusy)setDeleting(null)}}><p><strong>{deleting.map(p=>p.name).join(', ')}</strong> will be removed from your profiles. Their worlds, mods and settings are kept in Unbox’s <strong>removed</strong> folder. You can undo this.</p><footer><button className="secondary" disabled={deleteBusy} onClick={()=>setDeleting(null)}>Cancel</button><button className="primary destructive" disabled={deleteBusy} onClick={async()=>{
    setDeleteBusy(true);const removed:string[]=[];
    try{for(const p of deleting){const r=await call<{token:string}>('remove_profile',{id:p.id});removed.push(r.token)}}
    catch(e){notify(String(e))}
    finally{if(removed.length){setRecovery(previous=>[...previous,...removed]);await boot()}setDeleting(removed.length===deleting.length?null:deleting.slice(removed.length));setDeleteBusy(false)}
  }}>{deleting.length===1?'Delete profile':`Delete ${deleting.length} profiles`}</button></footer></Modal>}
  {!!recovery.length&&<div className="recovery-toast" role="status">{recovery.length===1?'Profile removed':`${recovery.length} profiles removed`}<button className="secondary" disabled={deleteBusy} onClick={async()=>{
    setDeleteBusy(true);let count=0;try{for(const token of recovery){await call('restore_removed',{token});count++}}catch(e){notify(String(e))}finally{setRecovery(recovery.slice(count));if(count)await boot();setDeleteBusy(false)}
  }}>Undo</button><button className="icon-btn" disabled={deleteBusy} aria-label="Dismiss recovery notice" onClick={()=>setRecovery([])}><X size={16}/></button></div>}
  <InvitationNotifications/>
  {toast&&<div className="toast" role="status"><Info size={17}/>{toast}<button className="icon-btn" aria-label="Dismiss notification" onClick={()=>setToast('')}><X size={16}/></button></div>}
 </div></PlusProvider></CommunityProvider></SocialProvider>
}
createRoot(document.getElementById('root')!).render(<App/>);
