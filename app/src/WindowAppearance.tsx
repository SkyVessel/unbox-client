import {useEffect, useRef, useState} from 'react';
import {getCurrentWindow} from '@tauri-apps/api/window';
import {call, native} from './bridge';
import {backgroundImage} from './backgroundImage';

const defaultPicture = {url: '/assets/alpine-evening.png', name: 'Alpine evening'};
const transparencyKey = 'unbox-window-transparency';
const blurKey = 'unbox-background-blur';
const modeKey = 'unbox-background-mode';

function readNumber(key: string, fallback: number, max: number) {
  const stored = localStorage.getItem(key);
  const value = stored === null ? fallback : Number(stored);
  return Number.isInteger(value) && value >= 0 && value <= max ? value : fallback;
}

export function useWindowAppearance(reduced: boolean) {
  const [transparency, setTransparency] = useState(() => readNumber(transparencyKey, 26, 100));
  const [blur, setBlur] = useState(() => readNumber(blurKey, 16, 32));
  const [textColor, setTextColor] = useState<'black'|'white'>(() => localStorage.getItem('unbox-text-color') === 'white' ? 'white' : 'black');
  const [source, setSource] = useState<'image'|'desktop'>(() => localStorage.getItem(modeKey) === 'desktop' ? 'desktop' : 'image');
  const [picture, setPicture] = useState(defaultPicture);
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
    backgroundImage().then(saved => {
      if (!live) return;
      if (saved) setPicture({url: URL.createObjectURL(new Blob([saved.bytes], {type: saved.type})), name: saved.name});
    }).catch(() => {
      if (live) { setError('Could not load your background image.'); }
    }).finally(() => { if (live) setBusy(false); });
    return () => { live = false; };
  }, []);
  useEffect(() => () => { if (picture.url.startsWith('blob:')) URL.revokeObjectURL(picture.url); }, [picture]);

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
      await backgroundImage({name: file.name, type: file.type, bytes: await file.arrayBuffer()});
      setPicture({name: file.name, url});
      url = '';
      changeSource('image');
    } catch (reason) {
      setError(reason instanceof Error && reason.name === 'Error' ? reason.message : 'Could not save this image to local storage.');
    } finally {
      if (url) URL.revokeObjectURL(url);
      setBusy(false);
    }
  }

  return {transparency, blur, textColor,
    changeTextColor(value: 'black'|'white') { setTextColor(value); localStorage.setItem('unbox-text-color', value); },
    source, picture, fullscreen, opaque, error, blurError, busy, changeSource, importImage,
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
        <button type="button" className="secondary" disabled={a.busy} onClick={() => input.current?.click()}>Import image</button>
        <input hidden ref={input} type="file" accept="image/png,image/jpeg,image/webp" aria-label="Import background image" onChange={event => {
          const file = event.currentTarget.files?.[0]; event.currentTarget.value = ''; if (file) void a.importImage(file);
        }}/>
      </div>
    </div>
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
