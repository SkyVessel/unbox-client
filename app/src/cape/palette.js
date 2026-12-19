const defaults = [
  "#211e32",
  "#383044",
  "#514465",
  "#715684",
  "#9770aa",
  "#baa0d0",
  "#ebcee3",
  "#fff2df",
  "#43406a",
  "#66638e",
  "#9188af",
  "#cf91ae",
  "#ea9c88",
  "#f7bc87",
  "#f9d993",
  "#fff0bf",
];
const hueNames = [
  "Red", "Orange", "Yellow", "Lime", "Green", "Mint",
  "Cyan", "Azure", "Blue", "Violet", "Magenta", "Pink",
];
function hsv(hex, previousHue) {
  const [r, g, b] = hex.match(/\w\w/g).map((n) => parseInt(n, 16) / 255),
    v = Math.max(r, g, b),
    delta = v - Math.min(r, g, b);
  const h = !delta
    ? previousHue
    : 60 *
      (v === r
        ? (g - b) / delta
        : v === g
          ? 2 + (b - r) / delta
          : 4 + (r - g) / delta);
  return [(h + 360) % 360, v ? delta / v : 0, v];
}
function rgb(h, s, v) {
  const f = (n) => {
    const k = (n + h / 60) % 6;
    return Math.round(255 * v * (1 - s * Math.max(0, Math.min(k, 4 - k, 1))))
      .toString(16)
      .padStart(2, "0");
  };
  return "#" + f(5) + f(3) + f(1);
}
export function setupPalette($, onColor) {
  let colors = [...defaults],
    index = 14,
    h = 0,
    s = 0,
    v = 0;
  try {
    const saved = JSON.parse(localStorage.getItem("unbox-cape-palette"));
    if (
      saved.colors.length === 16 &&
      saved.colors.every((c) => /^#[\da-f]{6}$/i.test(c)) &&
      Number.isInteger(saved.index) &&
      saved.index >= 0 &&
      saved.index < 16
    ) {
      colors = saved.colors;
      index = saved.index;
    }
  } catch {}
  for (let i = 0; i < colors.length; i++) {
    const b = document.createElement("button");
    b.onclick = () => select(i);
    $("palette").append(b);
  }
  function render() {
    const color = colors[index];
    Array.from($("palette").children).forEach((b, i) => {
      b.style.background = colors[i];
      b.setAttribute("aria-pressed", i === index);
      b.setAttribute("aria-label", "Swatch " + (i + 1) + ", " + colors[i]);
      b.title = colors[i];
    });
    $("hex").value = color.toUpperCase();
    $("chip").style.background = color;
    const slider = $("hue");
    slider.value = h;
    const degrees = slider.valueAsNumber;
    const family = hueNames[Math.round(degrees / 30) % hueNames.length];
    const readout = `${family} ${degrees}°`;
    $("hue-value").textContent = readout;
    slider.setAttribute("aria-valuetext", readout);
    slider.closest(".cape-palette").style.setProperty("--hue", h);
    $("sv").firstElementChild.style.left = s * 100 + "%";
    $("sv").firstElementChild.style.top = (1 - v) * 100 + "%";
    try {
      localStorage.setItem(
        "unbox-cape-palette",
        JSON.stringify({ colors, index }),
      );
    } catch {}
    onColor(color);
  }
  function select(i) {
    index = i;
    [h, s, v] = hsv(colors[i], h);
    render();
  }
  function edit(hex) {
    if (!/^#[\da-f]{6}$/i.test(hex)) return;
    colors[index] = hex.toLowerCase();
    select(index);
  }
  function change() {
    colors[index] = rgb(h, s, v);
    render();
  }
  function move(e) {
    const r = $("sv").getBoundingClientRect();
    s = Math.max(0, Math.min(1, (e.clientX - r.x) / r.width));
    v = 1 - Math.max(0, Math.min(1, (e.clientY - r.y) / r.height));
    change();
  }
  $("sv").onpointerdown = (e) => {
    if (e.button === 0) {
      $("sv").setPointerCapture(e.pointerId);
      move(e);
    }
  };
  $("sv").onpointermove = (e) => {
    if ($("sv").hasPointerCapture(e.pointerId)) move(e);
  };
  $("sv").onkeydown = (e) => {
    const delta = {
      ArrowLeft: [-0.01, 0],
      ArrowRight: [0.01, 0],
      ArrowUp: [0, 0.01],
      ArrowDown: [0, -0.01],
    }[e.key];
    if (delta) {
      e.preventDefault();
      s = Math.max(0, Math.min(1, s + delta[0]));
      v = Math.max(0, Math.min(1, v + delta[1]));
      change();
    }
  };
  $("hue").oninput = (e) => {
    h = +e.target.value;
    change();
  };
  $("hex").oninput = (e) => {
    const str = e.target.value.replace(/^#/, "");
    if (/^[\da-f]{6}$/i.test(str)) edit("#" + str);
  };
  $("hex").onblur = () => {
    $("hex").value = colors[index].toUpperCase();
  };
  $("hex").onkeydown = (e) => {
    if (e.key === "Enter") e.target.blur();
  };
  select(index);
  return edit;
}
