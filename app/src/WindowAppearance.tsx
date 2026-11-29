import {useEffect, useRef, useState} from 'react';
import {getCurrentWindow} from '@tauri-apps/api/window';
import {call, native} from './bridge';
import {Check, Plus, X} from 'lucide-react';
import {deleteBackground, listBackgrounds, saveBackground, type GalleryPicture} from './backgroundImage';

const landscapes: GalleryPicture[] = [
  ['alpine-evening', 'Alpine evening'], ['autumn-ravine', 'Autumn ravine'],
  ['underwater-ruins', 'Underwater ruins'], ['coast', 'Coast'], ['lake', 'Lake'], ['valley', 'Valley'],
].map(([id, name]) => ({id, name, url: '/assets/' + id + '.png'}));
const builtInPictures: GalleryPicture[] = [
  {id:'distant-lights', name:'Distant Lights', url:'/assets/distant-lights.jpg'},
  {id:'pocket-realm', name:'Pocket Realm', url:'/assets/pocket-realm.jpg'},
  ...landscapes,
];
const selectedKey = 'unbox-background-picture';
const transparencyKey = 'unbox-window-transparency';
const blurKey = 'unbox-background-blur';
const modeKey = 'unbox-background-mode';

function readNumber(key: string, fallback: number, max: number) {
  const stored = localStorage.getItem(key);
  const value = stored === null ? fallback : Number(stored);
  return Number.isInteger(value) && value >= 0 && value <= max ? value : fallback;
}

export function useWindowAppearance(reduced: boolean) {
  const [transparency, setTransparency] = useState(() => readNumber(transparencyKey, 59, 100));
  const [blur, setBlur] = useState(() => readNumber(blurKey, 14, 32));
  const [textColor, setTextColor] = useState<'black'|'white'>(() => localStorage.getItem('unbox-text-color') === 'white' ? 'white' : 'black');
  const [source, setSource] = useState<'image'|'desktop'>(() => localStorage.getItem(modeKey) === 'desktop' ? 'desktop' : 'image');
  const [imports, setImports] = useState<GalleryPicture[]>([]);
  const [selected, setSelected] = useState(() => localStorage.getItem(selectedKey) ?? builtInPictures[0].id);
  const picture = [...builtInPictures, ...imports].find(p => p.id === selected) ?? builtInPictures[0];
  const urls = useRef(new Set<string>());
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [blurError, setBlurError] = useState('');
  const [systemReduced, setSystemReduced] = useState(() => matchMedia('(prefers-reduced-transparency: reduce)').matches);
  const [fullscreen, setFullscreen] = useState(false);

  useEffect(() => {
    if (!native) return;
    let live = true;
    let sequence = 0;
    let unlisten: (() => void) | undefined;
    async function watch() {
      const win = getCurrentWindow();
      const refresh = async () => {
        const request = ++sequence;
        const value = await win.isFullscreen();
        if (live && request === sequence) setFullscreen(value);
      };
      const stop = await win.onResized(() => { void refresh().catch(() => {}); });
      if (!live) { stop(); return; }
      unlisten = stop;
      await refresh();
    }
    void watch().catch(() => {});
    return () => { live = false; unlisten?.(); };
  }, []);

  useEffect(() => {
    const query = matchMedia('(prefers-reduced-transparency: reduce)');
    const update = () => setSystemReduced(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    let live = true;
    const owned = urls.current;
    listBackgrounds().then(entries => {
      if (!live) return;
      if (localStorage.getItem(selectedKey) === null && entries.some(entry => entry.id === 'background')) {
        setSelected('background');
      }
      setImports(entries.map(({id, image}) => {
        const url = URL.createObjectURL(new Blob([image.bytes], {type: image.type}));
        owned.add(url);
        return {id, name: image.name, url};
      }));
    }).catch(() => {
      if (live) setError('Could not load your wallpaper gallery.');
    }).finally(() => { if (live) setBusy(false); });
    return () => {
      live = false;
      owned.forEach(url => URL.revokeObjectURL(url));
      owned.clear();
    };
  }, []);

  const opaque = reduced || systemReduced;
  const desktopRadius = source === 'desktop' && !fullscreen && !opaque && transparency > 0 ? blur : 0;
  useEffect(() => {
    if (!native) return;
    let live = true;
    const frame = requestAnimationFrame(() => {
      void call('set_desktop_blur', {radius: desktopRadius})
        .then(() => { if (live) setBlurError(''); })
        .catch(() => { if (live) setBlurError('Desktop blur is unavailable on this system.'); });
    });
    return () => { live = false; cancelAnimationFrame(frame); };
  }, [desktopRadius]);

  function changeSource(next: 'image'|'desktop') {
    setSource(next);
    localStorage.setItem(modeKey, next);
  }

  function selectPicture(id: string) {
    setSelected(id);
    localStorage.setItem(selectedKey, id);
    changeSource('image');
  }

  async function removePicture(item: GalleryPicture) {
    setBusy(true);
    setError('');
    try {
      await deleteBackground(item.id);
      if (selected === item.id) {
        setSelected(builtInPictures[0].id);
        localStorage.setItem(selectedKey, builtInPictures[0].id);
      }
      setImports(current => current.filter(p => p.id !== item.id));
      URL.revokeObjectURL(item.url);
      urls.current.delete(item.url);
    } catch {
      setError('Could not remove this wallpaper.');
    } finally {
      setBusy(false);
    }
  }

  async function importImage(file: File) {
    if (busy) return;
    setBusy(true);
    setError('');
    let url = '';
    try {
      if (!['image/jpeg','image/png','image/webp'].includes(file.type)) throw Error('Choose a PNG, JPEG or WebP image.');
      url = URL.createObjectURL(file);
      const image = new Image();
      image.src = url;
      try { await image.decode(); } catch { throw Error('This image could not be opened.'); }
      const id = Date.now().toString(36) + '-' + crypto.randomUUID();
      await saveBackground(id, {name: file.name, type: file.type, bytes: await file.arrayBuffer()});
      const item = {id, name: file.name, url};
      urls.current.add(url);
      setImports(current => [...current, item]);
      selectPicture(id);
      url = '';
    } catch (reason) {
      setError(reason instanceof Error && reason.name === 'Error' ? reason.message : 'Could not save this image to local storage.');
    } finally {
      if (url) URL.revokeObjectURL(url);
      setBusy(false);
    }
  }

  return {transparency, blur, textColor,
    changeTextColor(value: 'black'|'white') { setTextColor(value); localStorage.setItem('unbox-text-color', value); },
    source, picture, imports, selectPicture, removePicture, fullscreen, opaque, error, blurError, busy, changeSource, importImage,
    changeTransparency(value: number) { setTransparency(value); localStorage.setItem(transparencyKey, String(value)); },
    changeBlur(value: number) { setBlur(value); localStorage.setItem(blurKey, String(value)); }};
}

type Appearance = ReturnType<typeof useWindowAppearance>;

export function BackgroundSettings({appearance: a}: {appearance: Appearance}) {
  const input = useRef<HTMLInputElement>(null);
  const isImage = a.source === 'image';
  return <>
    <div className="setting"><div><label htmlFor="background-source"><strong>Background</strong></label>
      {isImage && <small className="background-filename" title={a.picture?.name}>{a.picture?.name}</small>}</div>
      <div className="background-actions">
        <select id="background-source" value={a.source} disabled={a.busy} onChange={e => a.changeSource(e.target.value as 'desktop'|'image')}>
          <option value="desktop">Desktop</option><option value="image" disabled={!a.picture}>Image</option>
        </select>
      </div>
    </div>
    <section className="wallpaper-gallery" aria-label="Wallpaper gallery">
      {[{label: 'Built-in wallpapers', pictures: builtInPictures}, {label: 'Imported wallpapers', pictures: a.imports}].map(({label, pictures}, row) =>
        <div className="wallpaper-group" key={label}>
          <h3>{label}</h3>
          <div className="wallpaper-strip" role="group" aria-label={label}>
            {pictures.map(p => <div className="wallpaper-tile" key={p.id}>
              <button type="button" className="wallpaper-select" title={p.name} aria-label={`Use ${p.name}`}
                aria-pressed={isImage && a.picture.id === p.id} disabled={a.busy} onClick={() => a.selectPicture(p.id)}>
                <img src={p.url} alt="" loading="lazy"/>
                <span>{p.name}</span>
                {isImage && a.picture.id === p.id && <Check className="wallpaper-check" size={16}/>}
              </button>
              {row === 1 && <button type="button" className="wallpaper-remove" title="Remove wallpaper"
                aria-label={`Remove ${p.name}`} disabled={a.busy} onClick={() => void a.removePicture(p)}><X size={14}/></button>}
            </div>)}
            {row === 1 && <button type="button" className="wallpaper-import" disabled={a.busy} onClick={() => input.current?.click()}><Plus size={19}/>Import image</button>}
          </div>
        </div>)}
      <input hidden ref={input} type="file" accept="image/png,image/jpeg,image/webp" aria-label="Import background image" onChange={event => {
        const file = event.currentTarget.files?.[0]; event.currentTarget.value = ''; if (file) void a.importImage(file);
      }}/>
    </section>
    <div className="setting"><div><label htmlFor="background-text-color"><strong>Text color</strong></label>
      <small>Choose a color to contrast with your background.</small></div>
      <select id="background-text-color" value={a.textColor} onChange={event => a.changeTextColor(event.target.value as 'black'|'white')}>
        <option value="black">Black</option><option value="white">White</option>
      </select>
    </div>
    {a.error && <p role="alert" className="error">{a.error}</p>}
    <div className="setting"><div><label htmlFor="window-transparency"><strong>{isImage ? 'Image visibility' : 'Window transparency'}</strong></label>
      <small>{a.opaque ? 'Reduced transparency is on.' : isImage ? 'Show more of the image through the white panel.' : 'Applies in windowed mode. Full screen stays white.'}</small></div>
      <div className="transparency-control"><input id="window-transparency" type="range" min="0" max="100" value={a.transparency}
        aria-valuetext={a.transparency + '%'} disabled={a.opaque} onChange={e => a.changeTransparency(e.currentTarget.valueAsNumber)}/>
        <output htmlFor="window-transparency">{a.transparency}%</output></div></div>
    <div className="setting"><div><label htmlFor="background-blur"><strong>Background blur</strong></label>
      <small>{isImage ? 'Adds softness across the image. The Home footer has extra blur.' : 'Softens the desktop behind the window.'}</small></div>
      <div className="transparency-control"><input id="background-blur" type="range" min="0" max="32" value={a.blur} disabled={a.opaque}
        aria-valuetext={a.blur + ' pixels'} onChange={e => a.changeBlur(e.currentTarget.valueAsNumber)}/>
        <output htmlFor="background-blur">{a.blur} px</output></div></div>
    {!isImage && a.blurError && <p className="error" role="status">{a.blurError}</p>}
  </>;
}
