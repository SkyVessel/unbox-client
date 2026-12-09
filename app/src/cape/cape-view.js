// Each plane is oriented in increasing atlas U and V. Screen Y points down.
export const faces = {
  outer: [1, 1, 10, 16],
  lining: [12, 1, 10, 16],
  left: [0, 1, 1, 16],
  right: [11, 1, 1, 16],
  top: [1, 0, 10, 1],
  bottom: [11, 0, 10, 1],
};
const planes = {
  outer: [
    [-5, -8, 0.5],
    [5, -8, 0.5],
    [-5, 8, 0.5],
  ],
  lining: [
    [5, -8, -0.5],
    [-5, -8, -0.5],
    [5, 8, -0.5],
  ],
  left: [
    [-5, -8, -0.5],
    [-5, -8, 0.5],
    [-5, 8, -0.5],
  ],
  right: [
    [5, -8, 0.5],
    [5, -8, -0.5],
    [5, 8, 0.5],
  ],
  top: [
    [-5, -8, -0.5],
    [5, -8, -0.5],
    [-5, -8, 0.5],
  ],
  bottom: [
    [-5, 8, 0.5],
    [5, 8, 0.5],
    [-5, 8, -0.5],
  ],
};
function plane(face, scale, a, b, c, d, x, y) {
  const [, , w, h] = faces[face];
  return { face, w: w * scale, h: h * scale, a, b, c, d, x, y };
}
export function flatPlane(face, scale, width, height, zoom, pan) {
  const [, , w, h] = faces[face],
    cols = w * scale,
    rows = h * scale;
  // Size, origin, grid and hit-testing all use the canvas backing-store pixels.
  const cell =
    Math.max(1, Math.floor(Math.min(width / cols, height / rows))) * zoom;
  const anchor = (size, length, offset) => {
    if (length <= size) return Math.round((size - length) / 2);
    return Math.round(
      Math.max(size - length, Math.min(0, (size - length) / 2 + offset)),
    );
  };
  return plane(
    face,
    scale,
    cell,
    0,
    0,
    cell,
    anchor(width, cols * cell, pan.x),
    anchor(height, rows * cell, pan.y),
  );
}
export function modelPlanes(scale, width, height, zoom, yaw, pitch) {
  const unit = Math.min(width / 14, height / 19) * zoom;
  const co = Math.cos(yaw),
    si = Math.sin(yaw),
    cp = Math.cos(pitch),
    sp = Math.sin(pitch);
  function project([x, y, z]) {
    z += y * 0.095;
    const depth = -x * si + z * co;
    return [
      width / 2 + unit * (x * co + z * si),
      height / 2 + unit * (y * cp + depth * sp),
    ];
  }
  const visible = [];
  for (const [name, points] of Object.entries(planes)) {
    const [p, q, r] = points.map(project),
      [, , w, h] = faces[name];
    const a = (q[0] - p[0]) / (w * scale),
      b = (q[1] - p[1]) / (w * scale);
    const c = (r[0] - p[0]) / (h * scale),
      d = (r[1] - p[1]) / (h * scale);
    if (a * d - b * c > 0.00001)
      visible.push(plane(name, scale, a, b, c, d, ...p));
  }
  return visible;
}
export function pickPixel(planes, x, y) {
  for (let i = planes.length - 1; i >= 0; i--) {
    const p = planes[i],
      det = p.a * p.d - p.b * p.c,
      dx = x - p.x,
      dy = y - p.y;
    const u = Math.floor((dx * p.d - dy * p.c) / det),
      v = Math.floor((dy * p.a - dx * p.b) / det);
    if (u >= 0 && u < p.w && v >= 0 && v < p.h)
      return { face: p.face, x: u, y: v };
  }
  return null;
}
