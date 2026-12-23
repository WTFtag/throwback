/* Face masks, drawn by us on a canvas. A mask gets a "face": landmark points in canvas pixels
   (MediaPipe face mesh numbering), the head tilt and the face width, and draws around it. */
const TAU = Math.PI * 2;
const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function faceFrom(p) {
  const eyeL = mid(p[33], p[133]), eyeR = mid(p[362], p[263]);
  const w = Math.max(dist(p[234], p[454]), dist(p[10], p[152]) * .75);
  const turn = dist(p[1], p[234]) / Math.max(1, dist(p[1], p[454]));   // 1 = looking straight ahead
  return { p, eyeL, eyeR, w, roll: Math.atan2(eyeR.y - eyeL.y, eyeR.x - eyeL.x),
    sideL: clamp(turn, .55, 1.15), sideR: clamp(1 / turn, .55, 1.15), open: dist(p[13], p[14]) / w };
}
// draw in head space: origin at a landmark, x along the eyes, 1 unit = face width
function at(c, f, o, dx, dy, fn, sx = 1, sy = 1, rot = 0) {
  c.save(); c.translate(o.x, o.y); c.rotate(f.roll); c.scale(f.w, f.w); c.translate(dx, dy); c.rotate(rot); c.scale(sx, sy); fn(c); c.restore();
}
const grad = (c, x0, y0, x1, y1, ...s) => { const g = c.createLinearGradient(x0, y0, x1, y1); s.forEach((k, i) => g.addColorStop(i / (s.length - 1), k)); return g; };
const rad = (c, x, y, r, ...s) => { const g = c.createRadialGradient(x - r * .3, y - r * .35, r * .05, x, y, r); s.forEach((k, i) => g.addColorStop(i / (s.length - 1), k)); return g; };
const oval = (c, x, y, rx, ry, fill, rot = 0) => { c.beginPath(); c.ellipse(x, y, rx, ry, rot, 0, TAU); c.fillStyle = fill; c.fill(); };
const shape = (c, d, fill) => { c.fillStyle = fill; c.fill(d); };
const P = d => typeof Path2D === 'undefined' ? null : new Path2D(d);

const HEART = P('M0 .42C-.32 .2-.5 .02-.5-.18-.5-.36-.38-.46-.25-.46-.13-.46-.04-.38 0-.27 .04-.38 .13-.46 .25-.46 .38-.46 .5-.36 .5-.18 .5 .02 .32 .2 0 .42Z');
const DOG_EAR = P('M.10 .16C.04-.06-.10-.24-.26-.22-.42-.20-.48 .02-.47 .22-.46 .38-.38 .46-.30 .42-.20 .37-.18 .20-.10 .14-.04 .10 .04 .14 .10 .16Z');
const DOG_IN = P('M-.10 .06C-.16-.06-.24-.12-.30-.08-.38-.02-.40 .12-.39 .22-.38 .32-.33 .34-.29 .30-.22 .23-.20 .11-.10 .06Z');
const CAT_EAR = P('M-.19 .16C-.20-.04-.16-.24-.10-.34-.08-.37-.05-.37-.02-.34 .08-.25 .17-.10 .20 .06 .08 .06-.06 .10-.19 .16Z');
const CAT_IN = P('M-.12 .08C-.13-.04-.11-.16-.07-.24 .01-.17 .08-.08 .11 .02 .03 .02-.05 .05-.12 .08Z');
const BUN_EAR = P('M-.10 .20C-.17-.04-.18-.36-.08-.56-.04-.63 .04-.63 .08-.56 .18-.36 .16-.04 .10 .20Z');
const BUN_IN = P('M-.05 .14C-.10-.04-.10-.32-.04-.46-.02-.50 .02-.50 .04-.46 .10-.32 .09-.04 .05 .14Z');
const WING = P('M0 0C.06-.22 .30-.34 .42-.24 .50-.16 .40 .02 .20 .05 .34 .10 .32 .28 .20 .30 .08 .30 .02 .14 0 0Z');

function snout(c, f, fill, shine = 'rgba(255,255,255,.55)') {
  at(c, f, f.p[4], 0, .005, c => {
    c.beginPath(); c.moveTo(-.105, -.035); c.bezierCurveTo(-.09, -.085, .09, -.085, .105, -.035); c.bezierCurveTo(.11, .03, .04, .075, 0, .08); c.bezierCurveTo(-.04, .075, -.11, .03, -.105, -.035); c.fillStyle = fill; c.fill();
    oval(c, -.035, -.04, .032, .014, shine, -.25);
  });
}
function whiskers(c, f, color) {
  for (const s of [-1, 1]) for (const k of [-1, 0, 1]) at(c, f, f.p[s < 0 ? 205 : 425], s * .02, .01 + k * .045, c => {
    c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(s * .16, k * .03 - .01, s * .32, k * .075); c.lineWidth = .009; c.lineCap = 'round'; c.strokeStyle = color; c.stroke(); });
}
function blush(c, f, color) { for (const i of [205, 425]) at(c, f, f.p[i], 0, 0, c => { const g = c.createRadialGradient(0, 0, 0, 0, 0, .14); g.addColorStop(0, color); g.addColorStop(1, 'rgba(255,120,150,0)'); oval(c, 0, 0, .14, .11, g); }); }
const pair = (c, f, dx, dy, fn, rot = 0) => { at(c, f, f.p[54], -dx, dy, fn, f.sideL, 1, -rot); at(c, f, f.p[284], dx, dy, fn, -f.sideR, 1, rot); };

function puppy(c, f, t) {
  pair(c, f, -.02, -.10, c => { shape(c, DOG_EAR, grad(c, 0, -.2, -.3, .4, '#a8683a', '#7a4524', '#5c3218')); shape(c, DOG_IN, grad(c, 0, -.1, -.3, .3, '#e9b48f', '#c98662')); });
  snout(c, f, grad(c, 0, -.08, 0, .08, '#4a3530', '#1d1412'));
  for (const s of [-1, 1]) for (const [x, y] of [[.10, .035], [.145, .02], [.125, .065]]) at(c, f, f.p[164], s * x, y - .03, c => oval(c, 0, 0, .009, .009, 'rgba(70,42,28,.75)'));
  if (f.open > .05) { const L = clamp(f.open * 2.6, .2, .5), wob = Math.sin(t / 160) * .02;
    at(c, f, f.p[14], 0, -.02, c => { c.beginPath(); c.moveTo(-.10, 0); c.bezierCurveTo(-.13, L * .6, -.10 + wob, L, wob, L); c.bezierCurveTo(.10 + wob, L, .13, L * .6, .10, 0); c.closePath(); c.fillStyle = grad(c, 0, 0, 0, L, '#e2566f', '#ff8fa0'); c.fill();
      c.beginPath(); c.moveTo(0, .03); c.quadraticCurveTo(0, L * .5, wob * .7, L * .8); c.lineWidth = .012; c.lineCap = 'round'; c.strokeStyle = 'rgba(180,40,70,.55)'; c.stroke(); }); }
}
function kitty(c, f) {
  pair(c, f, -.03, -.13, c => { shape(c, CAT_EAR, grad(c, 0, -.35, 0, .15, '#4b4560', '#2c2839')); shape(c, CAT_IN, grad(c, 0, -.25, 0, .1, '#ffc2d1', '#f190aa')); });
  blush(c, f, 'rgba(255,120,150,.35)'); whiskers(c, f, 'rgba(40,34,52,.8)');
  at(c, f, f.p[4], 0, .01, c => shape(c, HEART, '#f0718f'), .13, .11);
}
function bunny(c, f, t) {
  const tw = Math.sin(t / 420) * .05;
  pair(c, f, -.14, -.22, c => { shape(c, BUN_EAR, grad(c, 0, -.6, 0, .2, '#ffffff', '#ecdfe2')); shape(c, BUN_IN, grad(c, 0, -.5, 0, .1, '#ffb3c6', '#ffd3dd')); }, .14 + tw);
  blush(c, f, 'rgba(255,120,150,.45)'); whiskers(c, f, 'rgba(255,255,255,.9)');
  at(c, f, f.p[4], 0, .01, c => { oval(c, 0, 0, .05, .036, rad(c, 0, 0, .05, '#ffc4d2', '#f07f9c')); });
}
function flower(c, r, col, core, rot) { c.rotate(rot); for (let i = 0; i < 6; i++) { c.save(); c.rotate(i * TAU / 6); oval(c, 0, -r * .58, r * .36, r * .5, grad(c, 0, -r, 0, 0, col[0], col[1])); c.restore(); } oval(c, 0, 0, r * .27, r * .27, rad(c, 0, 0, r * .27, '#fff1b0', core)); }
const RIM = [54, 103, 67, 109, 10, 338, 297, 332, 284];
const PETALS = [['#fff', '#ffe1ea'], ['#ff9db8', '#e0567f'], ['#ffd9a0', '#ff9a62'], ['#d9c2ff', '#9b78dd'], ['#fff', '#d8ecff']];
function flowers(c, f, t) {
  const pts = [];
  RIM.forEach((i, k) => { pts.push(f.p[i]); if (k < RIM.length - 1) pts.push(mid(f.p[i], f.p[RIM[k + 1]])); });
  const lift = k => -.09 - .06 * Math.sin(Math.PI * k / (pts.length - 1));
  pts.forEach((o, k) => { for (const s of [-1, 1]) at(c, f, o, s * .035, lift(k) + (k % 2 ? -.05 : .045), c => { c.beginPath(); c.moveTo(0, -.075); c.quadraticCurveTo(.045, 0, 0, .075); c.quadraticCurveTo(-.045, 0, 0, -.075); c.fillStyle = k % 2 ? '#5f9a55' : '#7fb56b'; c.fill(); }, 1, 1, s * (.7 + k % 3 * .3)); });
  pts.forEach((o, k) => { const big = k % 2 === 0; at(c, f, o, 0, lift(k) + (big ? 0 : -.025), c => flower(c, big ? .118 : .082, PETALS[k % 5], '#f0a531', k * .7 + Math.sin(t / 900 + k) * .06)); });
  blush(c, f, 'rgba(255,120,140,.38)');
}
function hearts(c, f, t) {
  const b = 1 + .07 * Math.sin(t / 170);
  for (const e of [f.eyeL, f.eyeR]) at(c, f, e, 0, .01, c => { shape(c, HEART, grad(c, 0, -.5, 0, .45, '#ff6f93', '#e0305f')); oval(c, -.23, -.25, .09, .06, 'rgba(255,255,255,.7)', -.6); }, .36 * b, .36 * b);
  for (let i = 0; i < 7; i++) { const q = (t / 2600 + i / 7) % 1, side = i % 2 ? 1 : -1; c.globalAlpha = Math.sin(Math.PI * q) * .95;
    at(c, f, f.p[10], side * (.22 + (i * 37 % 40) / 100) + Math.sin(q * 6 + i) * .04, .35 - q * .85, c => shape(c, HEART, i % 3 ? '#ff7f9f' : '#ffb1c4'), .09 + i % 3 * .025, .09 + i % 3 * .025, side * .2); }
  c.globalAlpha = 1;
}
function shades(c, f) {
  const o = mid(f.eyeL, f.eyeR), half = clamp(dist(f.eyeL, f.eyeR) / f.w / 2, .15, .26);
  for (const [s, i, k] of [[-1, 127, f.sideL], [1, 356, f.sideR]]) { const e = s < 0 ? f.eyeL : f.eyeR; c.beginPath(); const a = Math.cos(f.roll), b = Math.sin(f.roll), d = s * .15 * k * f.w; c.moveTo(e.x + a * d, e.y + b * d); c.lineTo(f.p[i].x, f.p[i].y); c.lineWidth = f.w * .022; c.lineCap = 'round'; c.strokeStyle = '#c9984a'; c.stroke(); }
  at(c, f, o, 0, 0, c => { c.lineCap = 'round'; c.strokeStyle = '#d8a955'; c.lineWidth = .018; c.beginPath(); c.moveTo(-half * .42, -.02); c.quadraticCurveTo(0, -.065, half * .42, -.02); c.stroke();
    c.lineWidth = .013; c.beginPath(); c.moveTo(-half * .6, -.095); c.lineTo(half * .6, -.095); c.stroke(); });
  for (const [e, s, k] of [[f.eyeL, 1, f.sideL], [f.eyeR, -1, f.sideR]]) at(c, f, e, 0, .02, c => {
    c.beginPath(); c.moveTo(-.16, -.10); c.bezierCurveTo(-.06, -.135, .08, -.13, .125, -.10); c.bezierCurveTo(.15, 0, .08, .125, -.03, .135); c.bezierCurveTo(-.14, .13, -.185, 0, -.16, -.10); c.closePath();
    c.fillStyle = grad(c, 0, -.13, 0, .14, 'rgba(70,90,190,.93)', 'rgba(224,86,140,.9)', 'rgba(255,176,96,.86)'); c.fill(); c.lineWidth = .016; c.strokeStyle = '#d8a955'; c.stroke();
    c.save(); c.clip(); c.rotate(.5); c.fillStyle = 'rgba(255,255,255,.22)'; c.fillRect(-.09, -.3, .05, .6); c.fillRect(-.02, -.3, .02, .6); c.restore(); }, s * Math.min(1, k + .1), 1);
}
const BANDS = ['#ff5a6e', '#ff9a4d', '#ffe05c', '#6fd08a', '#58b7f0', '#9a7be0'];
function rainbow(c, f, t) {
  for (const i of [205, 425]) at(c, f, f.p[i], 0, .02, c => { for (let k = 0; k < 5; k++) { const a = k * TAU / 5 + .3, r = .07; c.save(); c.translate(Math.cos(a) * r, Math.sin(a) * r * .7); c.rotate(t / 700 + k); star(c, .02 + .006 * Math.sin(t / 200 + k), k % 2 ? '#fff' : '#ffe27a'); c.restore(); } });
  if (f.open < .05) return;
  const mw = dist(f.p[78], f.p[308]) / f.w * .47, L = 1.5;
  at(c, f, mid(f.p[13], f.p[14]), 0, 0, c => {
    c.globalAlpha = .93; const n = BANDS.length, bw = 2 * mw / n;
    for (let b = 0; b < n; b++) { const edge = (x, y) => x * (1 + y * .55) + Math.sin(y * 7 - t / 140) * .018 * Math.min(1, y * 4); c.beginPath();
      for (let y = 0; y <= L; y += .06) c.lineTo(edge(-mw + b * bw, y), y); for (let y = L; y >= 0; y -= .06) c.lineTo(edge(-mw + (b + 1.04) * bw, y), y); c.closePath(); c.fillStyle = BANDS[b]; c.fill(); }
    c.globalAlpha = 1; for (let i = 0; i < 6; i++) { const q = (t / 1300 + i / 6) % 1; c.save(); c.translate(Math.sin(i * 2.4) * mw * 1.2, q * 1.1); c.rotate(i + t / 500); star(c, .035, '#fff'); c.restore(); } });
}
function star(c, r, col) { c.beginPath(); for (let i = 0; i < 8; i++) { const a = i * TAU / 8, q = i % 2 ? r * .36 : r; c.lineTo(Math.cos(a) * q, Math.sin(a) * q); } c.closePath(); c.fillStyle = col; c.fill(); }
function butterflies(c, f, t) {
  const one = (o, dx, dy, s, rot, col, k) => at(c, f, o, dx, dy, c => { const flap = .72 + .28 * Math.sin(t / 130 + k * 1.9);
    for (const m of [-1, 1]) { c.save(); c.scale(m * flap, 1); shape(c, WING, grad(c, 0, -.3, .3, .3, ...col)); c.lineWidth = .018; c.strokeStyle = 'rgba(30,40,90,.65)'; c.stroke(WING); oval(c, .30, -.17, .035, .03, 'rgba(255,255,255,.75)'); oval(c, .2, .2, .025, .025, 'rgba(255,255,255,.6)'); c.restore(); }
    oval(c, 0, .02, .022, .13, '#2a2f55'); }, s, s, rot);
  const B = ['#9fe0ff', '#4aa3df', '#5a6fd8'], K = ['#ffd0e0', '#ff8fb0', '#c86fc0'];
  one(f.p[54], -.02, -.08, .34, -.5, B, 0); one(f.p[103], -.01, -.16, .27, -.15, K, 1); one(f.p[10], 0, -.17, .38, .1, B, 2); one(f.p[332], .01, -.16, .27, .3, K, 3); one(f.p[284], .02, -.08, .34, .55, B, 4);
  one(f.p[425], .05, -.05, .2, .4, K, 5); blush(c, f, 'rgba(255,130,170,.3)');
}

export const MASKS = [
  { id: 'puppy', name: 'Puppy', draw: puppy, hint: 'Open your mouth' },
  { id: 'flowers', name: 'Flower crown', draw: flowers },
  { id: 'kitty', name: 'Kitty', draw: kitty },
  { id: 'rainbow', name: 'Rainbow', draw: rainbow, hint: 'Open your mouth' },
  { id: 'shades', name: 'Sunset shades', draw: shades },
  { id: 'butterflies', name: 'Butterflies', draw: butterflies },
  { id: 'hearts', name: 'Heart eyes', draw: hearts },
  { id: 'bunny', name: 'Bunny', draw: bunny }
];

/* little face for the mask picker */
export function thumb(mask, size) {
  const k = document.createElement('canvas'); k.width = k.height = size; const c = k.getContext('2d'), s = size / 100, w = 46 * s, cx = 50 * s, cy = 57 * s;
  const q = (x, y) => ({ x: cx + x * w, y: cy + y * w }), p = [];
  Object.assign(p, { 1: q(0, .06), 4: q(0, .07), 10: q(0, -.55), 13: q(0, .30), 14: q(0, .42), 33: q(-.32, -.1), 133: q(-.12, -.1), 362: q(.12, -.1), 263: q(.32, -.1), 54: q(-.36, -.42), 103: q(-.27, -.49), 67: q(-.18, -.53), 109: q(-.09, -.55),
    338: q(.09, -.55), 297: q(.18, -.53), 332: q(.27, -.49), 284: q(.36, -.42), 78: q(-.15, .36), 308: q(.15, .36), 127: q(-.49, -.1), 356: q(.49, -.1), 152: q(0, .66), 164: q(0, .2), 205: q(-.27, .2), 425: q(.27, .2), 234: q(-.5, 0), 454: q(.5, 0) });
  oval(c, cx, cy + .05 * w, w * .5, w * .61, grad(c, 0, cy - w * .5, 0, cy + w * .6, '#ffe3cd', '#f6c3a4'));
  for (const e of [-.22, .22]) oval(c, cx + e * w, cy - .1 * w, w * .045, w * .06, '#54392f');
  if (mask.hint) oval(c, cx, cy + .36 * w, w * .13, w * .07, '#8c3b46'); else { c.beginPath(); c.arc(cx, cy + .28 * w, w * .13, .2, Math.PI - .2); c.lineWidth = w * .035; c.lineCap = 'round'; c.strokeStyle = '#c4626a'; c.stroke(); }
  mask.draw(c, faceFrom(p), 400); return k;
}
