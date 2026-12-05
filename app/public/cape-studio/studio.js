import { faces, flatPlane, modelPlanes, pickPixel } from "./cape-view.js";
import { setupPalette } from "./palette.js";
import { setupGallery } from "./gallery.js";
const $ = (id) => document.getElementById(id);
const canvas = $("drawing"),
  view = canvas.getContext("2d");
const atlas = document.createElement("canvas"),
  ctx = atlas.getContext("2d", { willReadFrequently: true });
const preview = document.createElement("canvas"),
  previewCtx = preview.getContext("2d", { willReadFrequently: true });
const labels = {
  outer: "Front",
  lining: "Back",
  left: "Left edge",
  right: "Right edge",
  top: "Top edge",
  bottom: "Bottom edge",
};
const icons = {
  pencil: "m4 16-1 5 5-1L20 8l-4-4z M13 7l4 4",
  eraser: "m4 13 9-10 8 7-10 11H8z M7 10l8 7 M11 21h10",
  fill: "m3 12 9-9 8 8-9 9z M4 12h15 M7 2l5 5 M20 15q-4 5 0 6 4-1 0-6",
  pick: "m4 16 10-10 4 4L8 20l-5 1z M13 4l7 7 M17 6l3-3",
  pan: "M4 12l4 4V8q0-2 2-1V4q1-2 3 0v3q2-2 3 0v1q2-2 3 1v5q0 6-5 7h-3z",
  mirror: "M12 2v3m0 3v3m0 3v3m0 3v2 M3 17l5-10v10z M21 17 16 7v10z",
  grid: "M3 3h18v18H3z M9 3v18 M15 3v18 M3 9h18 M3 15h18",
  undo: "m8 4-5 5 5 5 M3 9h10a7 7 0 0 1 6 10",
  redo: "m16 4 5 5-5 5 M21 9H11a7 7 0 0 0-6 10",
  layers: "m3 8 9-5 9 5-9 5z M3 13l9 5 9-5",
  rotate: "M20 9a8 8 0 1 0 0 7 M20 3v6h-6",
  upload: "M12 16V3m-5 5 5-5 5 5 M4 16v5h16v-5",
  download: "M12 3v13m-5-5 5 5 5-5 M4 17v4h16v-4",
};
function icon(name) {
  return (
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' +
    icons[name] +
    '"/></svg>'
  );
}
document
  .querySelectorAll("[data-icon]")
  .forEach((el) => (el.innerHTML = icon(el.dataset.icon)));

let scale = 1,
  mode = "outer",
  edge = "left",
  tool = "pencil",
  color = "#f9d993",
  brush = 1,
  mirror = false,
  grid = true;
let title = "Untitled cape",
  zoom = 1,
  yaw = 0.46,
  pitch = 0.17,
  pan = { x: 0, y: 0 },
  hover = null,
  stroke = null,
  planes = [];
let history = [],
  future = [],
  generation = 0;
function dimensions(s) {
  scale = s;
  atlas.width = 64 * s;
  atlas.height = 32 * s;
  preview.width = atlas.width;
  preview.height = atlas.height;
  $("size").value = s;
}
function rect(face) {
  return faces[face].map((n) => n * scale);
}
function flatFace() {
  return mode === "sides" ? edge : mode;
}
function snap() {
  return {
    s: scale,
    title,
    img: ctx.getImageData(0, 0, atlas.width, atlas.height),
  };
}
function checkpoint() {
  history.push(snap());
  if (history.length > 25) history.shift();
  future = [];
  generation++;
}
function apply(state) {
  dimensions(state.s);
  title = state.title;
  ctx.putImageData(state.img, 0, 0);
  hover = null;
  refresh();
  save();
}
function undo() {
  if (history.length) {
    generation++;
    future.push(snap());
    apply(history.pop());
  }
}
function redo() {
  if (future.length) {
    generation++;
    history.push(snap());
    apply(future.pop());
  }
}
function save() {
  try {
    localStorage.setItem(
      "unbox-cape-v1:"+location.hash.slice(1),
      JSON.stringify({ title, png: atlas.toDataURL() }),
    );
    $("draft").textContent = "Draft saved on this device";
  } catch {
    $("draft").textContent = "Browser storage unavailable · Export to save";
  }
}
function footprint(hit) {
  const [, , w, h] = rect(hit.face),
    offset = Math.floor(brush / 2);
  const x = Math.max(0, hit.x - offset),
    y = Math.max(0, hit.y - offset);
  const width = Math.min(w, hit.x - offset + brush) - x,
    height = Math.min(h, hit.y - offset + brush) - y;
  const cells = [[x, y, width, height]];
  if (mirror && w - x - width !== x)
    cells.push([w - x - width, y, width, height]);
  return cells;
}
function flood(target, hit) {
  const [a, b, w, h] = rect(hit.face),
    img = target.getImageData(a, b, w, h),
    pixels = new Uint32Array(img.data.buffer);
  const rgba = new Uint8Array([
    ...color
      .slice(1)
      .match(/../g)
      .map((n) => parseInt(n, 16)),
    255,
  ]);
  const value = new Uint32Array(rgba.buffer)[0];
  function region(start) {
    const old = pixels[start];
    if (old === value) return;
    const stack = [start];
    pixels[start] = value;
    while (stack.length) {
      const n = stack.pop(),
        col = n % w;
      for (const i of [
        col ? n - 1 : -1,
        col < w - 1 ? n + 1 : -1,
        n - w,
        n + w,
      ]) {
        if (i >= 0 && i < pixels.length && pixels[i] === old) {
          pixels[i] = value;
          stack.push(i);
        }
      }
    }
  }
  region(hit.y * w + hit.x);
  if (mirror) region(hit.y * w + w - 1 - hit.x);
  target.putImageData(img, a, b);
}
function dab(target, hit) {
  if (tool === "fill") {
    flood(target, hit);
    return;
  }
  const [a, b] = rect(hit.face);
  target.fillStyle = color;
  for (const [x, y, w, h] of footprint(hit)) {
    if (tool === "eraser") target.clearRect(a + x, b + y, w, h);
    else target.fillRect(a + x, b + y, w, h);
  }
}
function paintSegment(last, hit) {
  if (!last || last.face !== hit.face) {
    dab(ctx, hit);
    return;
  }
  const dx = hit.x - last.x,
    dy = hit.y - last.y,
    steps = Math.max(Math.abs(dx), Math.abs(dy));
  for (let i = 1; i <= steps; i++)
    dab(ctx, {
      face: hit.face,
      x: last.x + Math.round((dx * i) / steps),
      y: last.y + Math.round((dy * i) / steps),
    });
}
function project() {
  if (mode === "model")
    return modelPlanes(scale, canvas.width, canvas.height, zoom, yaw, pitch);
  return [flatPlane(flatFace(), scale, canvas.width, canvas.height, zoom, pan)];
}
function draw() {
  planes = project();
  view.setTransform(1, 0, 0, 1, 0, 0);
  view.clearRect(0, 0, canvas.width, canvas.height);
  let source = atlas;
  if (hover && tool !== "pan" && tool !== "pick" && !stroke?.orbit) {
    previewCtx.clearRect(0, 0, atlas.width, atlas.height);
    previewCtx.drawImage(atlas, 0, 0);
    dab(previewCtx, hover);
    source = preview;
  }
  for (const p of planes) {
    const [sx, sy, w, h] = rect(p.face);
    view.save();
    view.setTransform(p.a, p.b, p.c, p.d, p.x, p.y);
    view.beginPath();
    view.rect(0, 0, w, h);
    view.clip();
    view.fillStyle = "#e0dce6";
    view.fillRect(0, 0, w, h);
    view.fillStyle = "#cfc9d8";
    for (let y = 0; y < h; y += scale)
      for (let x = ((y / scale) % 2) * scale; x < w; x += 2 * scale)
        view.fillRect(x, y, scale, scale);
    view.imageSmoothingEnabled = false;
    view.drawImage(source, sx, sy, w, h, 0, 0, w, h);
    if (
      mode === "model" &&
      ["right", "left", "bottom", "lining"].includes(p.face)
    ) {
      view.fillStyle = "rgba(42,32,53,.12)";
      view.fillRect(0, 0, w, h);
    }
    const unit = Math.max(Math.hypot(p.a, p.b), Math.hypot(p.c, p.d));
    if (grid && unit >= 3) {
      view.fillStyle = "rgba(61,44,72,.22)";
      for (let x = 0; x < w; x++) view.fillRect(x, 0, 1 / unit, h);
      for (let y = 0; y < h; y++) view.fillRect(0, y, w, 1 / unit);
    }
    if (hover?.face === p.face && tool !== "pan") {
      const cells =
        tool === "fill" || tool === "pick"
          ? [[hover.x, hover.y, 1, 1]]
          : footprint(hover);
      for (const [x, y, cw, ch] of cells) {
        // Stroke in screen space so the outline is visible even on an angled side.
        view.beginPath();
        view.rect(x, y, cw, ch);
        view.save();
        view.resetTransform();
        view.strokeStyle = "#221c28";
        view.lineWidth = 2.5 * devicePixelRatio;
        view.stroke();
        view.strokeStyle = "#fff";
        view.lineWidth = devicePixelRatio;
        view.stroke();
        view.restore();
      }
    }
    view.restore();
  }
  canvas.style.cursor =
    stroke?.orbit || stroke?.pan
      ? "grabbing"
      : tool === "pan" || (mode === "model" && !hover)
        ? "grab"
        : hover
          ? "crosshair"
          : "default";
}
function resizePaper() {
  const box = $("sheet").getBoundingClientRect(),
    dpr = devicePixelRatio;
  if (!box.width || !box.height) return;
  const x = Math.ceil(box.left * dpr),
    y = Math.ceil(box.top * dpr);
  canvas.width = Math.max(1, Math.floor(box.right * dpr) - x);
  canvas.height = Math.max(1, Math.floor(box.bottom * dpr) - y);
  Object.assign(canvas.style, {
    left: x / dpr - box.left + "px",
    top: y / dpr - box.top + "px",
    width: canvas.width / dpr + "px",
    height: canvas.height / dpr + "px",
  });
  draw();
}
function refresh() {
  if (document.activeElement !== $("project")) $("project").value = title;
  $("undo").disabled = !history.length;
  $("redo").disabled = !future.length;
  $("size-note").textContent = atlas.width + " × " + atlas.height + " atlas";
  updateStatus();
  draw();
}
function updateStatus() {
  $("position").textContent = hover
    ? labels[hover.face] + " · " + hover.x + ", " + hover.y
    : mode === "model"
      ? "Drag outside to rotate"
      : labels[flatFace()] + " · " + rect(flatFace()).slice(2).join(" × ");
}
function setZoom(value) {
  zoom = Math.max(1, Math.min(16, value));
  if (zoom === 1) pan = { x: 0, y: 0 };
  hover = null;
  $("zoom-in").disabled = zoom === 16;
  $("zoom-out").disabled = zoom === 1;
  $("zoom-fit").textContent = zoom === 1 ? "Fit" : zoom + "×";
  draw();
  updateStatus();
}
$("zoom-in").onclick = () => setZoom(zoom * 2);
$("zoom-out").onclick = () => setZoom(zoom / 2);
$("zoom-fit").onclick = () => setZoom(1);
$("grid-btn").onclick = () => {
  grid = !grid;
  $("grid-btn").setAttribute("aria-pressed", grid);
  draw();
};
const names = {
  pencil: "Pencil (B)",
  eraser: "Eraser (E)",
  fill: "Fill (G)",
  pick: "Eyedropper (I)",
  pan: "Pan (H)",
  mirror: "Horizontal symmetry (M)",
};
function toolState() {
  for (const b of document.querySelector(".tools").children) {
    const t = b.dataset.tool;
    b.setAttribute("aria-pressed", t === "mirror" ? mirror : t === tool);
    b.title = t === "pan" && mode === "model" ? "Rotate (H)" : names[t];
    b.setAttribute("aria-label", b.title);
    if (t === "pan") b.innerHTML = icon(mode === "model" ? "rotate" : "pan");
  }
  $("brush").disabled = !["pencil", "eraser"].includes(tool);
  draw();
}
function selectTool(t) {
  if (t === "mirror") mirror = !mirror;
  else tool = t;
  toolState();
}
for (const [t, label] of Object.entries(names)) {
  const b = document.createElement("button");
  b.dataset.tool = t;
  b.title = label;
  b.innerHTML = icon(t);
  b.onclick = () => selectTool(t);
  document.querySelector(".tools").append(b);
}
for (let i = 1; i <= 16; i++) $("brush").add(new Option(i + " px", i));
$("brush").onchange = (e) => {
  brush = +e.target.value;
  draw();
};
function switchView(next) {
  mode = next;
  hover = null;
  stroke = null;
  pan = { x: 0, y: 0 };
  setZoom(1);
  for (const [i, b] of Array.from(
    $("views").querySelectorAll("button"),
  ).entries()) {
    const active = b.dataset.mode === mode;
    b.setAttribute("aria-checked", active);
    b.tabIndex = active ? 0 : -1;
    if (active) $("views").style.setProperty("--index", i);
  }
  $("edge-controls").hidden = mode !== "sides";
  for (const b of $("edge-controls").children)
    b.setAttribute("aria-pressed", b.dataset.edge === edge);
  toolState();
  refresh();
}
const viewButtons = Array.from($("views").querySelectorAll("button"));
for (const b of viewButtons) b.onclick = () => switchView(b.dataset.mode);
let viewPointer = null;
function slideView(e) {
  const b = document
    .elementFromPoint(e.clientX, e.clientY)
    ?.closest("#views button");
  if (b && b.dataset.mode !== mode) {
    switchView(b.dataset.mode);
    b.focus({ preventScroll: true });
  }
}
$("views").onpointerdown = (e) => {
  if (e.button !== 0) return;
  viewPointer = e.pointerId;
  $("views").setPointerCapture(e.pointerId);
  slideView(e);
};
$("views").onpointermove = (e) => {
  if (e.pointerId === viewPointer) slideView(e);
};
$("views").onlostpointercapture = () => {
  viewPointer = null;
};
$("views").onkeydown = (e) => {
  if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
  e.preventDefault();
  const i = viewButtons.findIndex((b) => b.dataset.mode === mode);
  const b =
    viewButtons[
      e.key === "Home"
        ? 0
        : e.key === "End"
          ? 3
          : (i + (e.key === "ArrowLeft" ? 3 : 1)) % 4
    ];
  b.click();
  b.focus();
};
for (const b of $("edge-controls").children)
  b.onclick = () => {
    edge = b.dataset.edge;
    switchView("sides");
  };
function hitAt(e) {
  const r = canvas.getBoundingClientRect();
  return pickPixel(
    planes,
    ((e.clientX - r.left) * canvas.width) / r.width,
    ((e.clientY - r.top) * canvas.height) / r.height,
  );
}
function readColor(hit) {
  const [a, b] = rect(hit.face),
    p = ctx.getImageData(a + hit.x, b + hit.y, 1, 1).data;
  if (p[3])
    editSwatch(
      "#" +
        [...p.slice(0, 3)].map((v) => v.toString(16).padStart(2, "0")).join(""),
    );
}
canvas.oncontextmenu = (e) => e.preventDefault();
canvas.onpointerdown = (e) => {
  if (stroke) return;
  const hit = hitAt(e);
  canvas.focus({ preventScroll: true });
  const orbit =
    mode === "model" &&
    (e.button === 2 || e.button === 1 || e.altKey || tool === "pan" || !hit);
  if (!orbit && e.button !== 0 && e.button !== 1) return;
  if (orbit || tool === "pan" || e.button === 1) {
    stroke = {
      id: e.pointerId,
      orbit,
      pan: !orbit,
      mx: e.clientX,
      my: e.clientY,
    };
    hover = null;
  } else if (hit) {
    hover = hit;
    if (tool === "pick") {
      readColor(hit);
      draw();
      return;
    }
    checkpoint();
    dab(ctx, hit);
    stroke = { id: e.pointerId, last: hit, paint: true };
  } else return;
  canvas.setPointerCapture(e.pointerId);
  draw();
  updateStatus();
};
canvas.onpointermove = (e) => {
  if (stroke && stroke.id !== e.pointerId) return;
  if (stroke?.orbit || stroke?.pan) {
    const dx = e.clientX - stroke.mx,
      dy = e.clientY - stroke.my;
    stroke.mx = e.clientX;
    stroke.my = e.clientY;
    if (stroke.orbit) {
      yaw += dx * 0.012;
      pitch = Math.max(-1.54, Math.min(1.54, pitch + dy * 0.012));
    } else {
      const p = planes[0];
      pan.x = Math.max(
        -Math.max(0, p.w * p.a - canvas.width) / 2,
        Math.min(
          Math.max(0, p.w * p.a - canvas.width) / 2,
          pan.x + dx * devicePixelRatio,
        ),
      );
      pan.y = Math.max(
        -Math.max(0, p.h * p.d - canvas.height) / 2,
        Math.min(
          Math.max(0, p.h * p.d - canvas.height) / 2,
          pan.y + dy * devicePixelRatio,
        ),
      );
    }
  } else {
    hover = hitAt(e);
    if (stroke?.paint && ["pencil", "eraser"].includes(tool)) {
      if (hover) paintSegment(stroke.last, hover);
      stroke.last = hover;
    }
  }
  updateStatus();
  draw();
};
function finishStroke(e) {
  if (!stroke || e.pointerId !== stroke.id) return;
  const changed = stroke.paint;
  stroke = null;
  hover = e.pointerType === "mouse" && e.type === "pointerup" ? hitAt(e) : null;
  if (changed) save();
  refresh();
}
canvas.onpointerup =
  canvas.onpointercancel =
  canvas.onlostpointercapture =
    finishStroke;
canvas.onpointerleave = () => {
  hover = null;
  updateStatus();
  draw();
};
$("undo").onclick = undo;
$("redo").onclick = redo;
$("project").onchange = (e) => {
  title = e.target.value.trim().slice(0, 60) || "Untitled cape";
  e.target.value = title;
  save();
};
$("size").onchange = (e) => {
  checkpoint();
  const copy = document.createElement("canvas");
  copy.width = atlas.width;
  copy.height = atlas.height;
  copy.getContext("2d").drawImage(atlas, 0, 0);
  dimensions(Number(e.target.value));
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(copy, 0, 0, atlas.width, atlas.height);
  hover = null;
  refresh();
  save();
};
$("blank").onclick = () => {
  checkpoint();
  ctx.clearRect(0, 0, atlas.width, atlas.height);
  title = "Untitled cape";
  refresh();
  save();
};
$("export").onclick = () =>
  atlas.toBlob((blob) => {
    if (!blob) return;
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = title.replace(/[^a-z0-9_-]/gi, "-") + "-cape.png";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 5000);
  });
$("import").onclick = () => $("file").click();
async function openPng(blob, name, restore = false) {
  if (!blob || blob.size > 2e6) throw Error("Choose a PNG under 2 MB");
  const header = new DataView(await blob.slice(0, 24).arrayBuffer());
  if (
    header.byteLength < 24 ||
    header.getUint32(0) !== 0x89504e47 ||
    header.getUint32(4) !== 0x0d0a1a0a ||
    header.getUint32(12) !== 0x49484452
  )
    throw Error("Choose a PNG cape texture");
  const w = header.getUint32(16),
    h = header.getUint32(20);
  if (![64, 128, 256, 512].includes(w) || w !== 2 * h)
    throw Error("Use a 64, 128, 256 or 512 px wide, 2:1 PNG");
  const rev = generation,
    img = await createImageBitmap(blob);
  try {
    if (rev !== generation || (restore && generation)) return;
    if (!restore) checkpoint();
    dimensions(w / 64);
    ctx.drawImage(img, 0, 0);
    title = name;
    hover = null;
    refresh();
    if (!restore) save();
  } finally {
    img.close();
  }
}
$("file").onchange = async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  try {
    await openPng(f, f.name.replace(/\.png$/i, ""));
  } catch (err) {
    $("draft").textContent = err.message;
  } finally {
    e.target.value = "";
  }
};

document.addEventListener("keydown", (e) => {
  if (
    $("editor").hidden ||
    /SELECT|INPUT|TEXTAREA/.test(e.target.tagName) ||
    e.altKey ||
    e.defaultPrevented
  )
    return;
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === "z") {
    e.preventDefault();
    e.shiftKey ? redo() : undo();
    return;
  }
  if (e.ctrlKey || e.metaKey) return;
  if (k === "[" || k === "]") {
    brush = Math.min(16, Math.max(1, brush + (k === "]" ? 1 : -1)));
    $("brush").value = brush;
    draw();
    return;
  }
  const t = {
    b: "pencil",
    e: "eraser",
    i: "pick",
    g: "fill",
    h: "pan",
    m: "mirror",
  }[k];
  if (t) selectTool(t);
  if (e.target !== canvas) return;
  const dir = {
    arrowleft: [-1, 0],
    arrowright: [1, 0],
    arrowup: [0, -1],
    arrowdown: [0, 1],
  }[k];
  if (dir) {
    e.preventDefault();
    if (mode === "model") {
      yaw += dir[0] * 0.16;
      pitch = Math.max(-1.54, Math.min(1.54, pitch + dir[1] * 0.16));
      hover = null;
    } else {
      const face = flatFace(),
        [, , w, h] = rect(face);
      hover = {
        face,
        x: Math.max(0, Math.min(w - 1, (hover?.x ?? 0) + dir[0])),
        y: Math.max(0, Math.min(h - 1, (hover?.y ?? 0) + dir[1])),
      };
    }
    updateStatus();
    draw();
  }
  if (k === " " && hover && tool !== "pan") {
    e.preventDefault();
    if (tool === "pick") readColor(hover);
    else {
      checkpoint();
      dab(ctx, hover);
      save();
      refresh();
    }
  }
});
dimensions(1);
switchView("outer");
const editSwatch = setupPalette((c) => {
  color = c;
  draw();
});
new ResizeObserver(resizePaper).observe($("sheet"));
window.addEventListener("resize", resizePaper);
setupGallery({
  snapshot: () => ({
    title,
    pixels: ctx.getImageData(0, 0, atlas.width, atlas.height).data,
  }),
  open: (name, width, bytes) => {
    checkpoint();
    dimensions(width / 64);
    ctx.putImageData(
      new ImageData(new Uint8ClampedArray(bytes), width, width / 2),
      0,
      0,
    );
    title = name;
    switchView("outer");
    save();
  },
  resize: resizePaper,
});
// The embedded editor sends artwork only to its owning launcher window.
const launcherOrigin=location.origin==="null"?"*":location.origin;
$("wardrobe-save").onclick=()=>{
  if(window.parent===window)return;
  $("wardrobe-save").disabled=true;
  window.parent.postMessage({type:"unbox:cape-save",name:title,width:atlas.width,pixels:ctx.getImageData(0,0,atlas.width,atlas.height).data},launcherOrigin);
};
window.addEventListener("message",e=>{
  if(e.source!==window.parent||e.origin!==location.origin)return;
  if(e.data?.type==="unbox:cape-saved"){
    $("wardrobe-save").disabled=false;$("draft").textContent=e.data.error||"Saved to your wardrobe";
  }
  if(e.data?.type==="unbox:cape-open"){
    const {width,bytes,name}=e.data;
    if(![64,128,256,512].includes(width)||bytes?.length!==width*width*2)return;
    dimensions(width/64);ctx.putImageData(new ImageData(new Uint8ClampedArray(bytes),width,width/2),0,0);
    title=name;$("project").value=name;switchView("outer");save();
  }
});
async function restoreDraft(){
 try {
   const data=JSON.parse(localStorage.getItem("unbox-cape-v1:"+location.hash.slice(1)));
   if(!data?.png?.startsWith("data:image/png;base64,"))return;
   const bytes=Uint8Array.from(atob(data.png.split(",")[1]),c=>c.charCodeAt(0));
   await openPng(new Blob([bytes],{type:"image/png"}),String(data.title||"Untitled cape"),true);
 }catch{$("draft").textContent="Saved draft could not be opened";}
}
restoreDraft().finally(()=>window.parent.postMessage({type:"unbox:cape-ready"},launcherOrigin));
