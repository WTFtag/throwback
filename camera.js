/* Live camera with face masks. Everything runs on the phone: frames never leave it until you share. */
import { summer16 } from './filter.js';
import { MASKS, faceFrom, thumb } from './masks.js';

const MP = '/vendor/mediapipe-1.5.0';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ICON = {
  x: '<path d="M5 5l14 14M19 5L5 19"/>',
  flip: '<path d="M4 9a8.5 8.5 0 0115-2.5M20 15a8.5 8.5 0 01-15 2.5"/><path d="M19.5 3v4h-4M4.5 21v-4h4"/>',
  lib: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 16l5-5 4 4 3-3 6 5"/><circle cx="16" cy="9" r="1.3"/>'
};
const svg = k => `<svg class="i" viewBox="0 0 24 24">${ICON[k]}</svg>`;

document.body.insertAdjacentHTML('beforeend', `<div class="cam2" id="cam" role="dialog" aria-label="Camera" hidden>
 <video id="camVid" playsinline muted autoplay></video>
 <div class="c-stage" id="camStage"><div class="c-frame" id="camFrame"><canvas id="camCv"></canvas><img id="camShot" alt="Your photo" hidden>
   <input id="camCap" maxlength="120" placeholder="Add a caption" aria-label="Story caption" autocomplete="off" hidden></div>
   <div class="c-msg" id="camMsg" hidden></div><p class="c-hint" id="camHint" role="status"></p></div>
 <button class="c-x" id="camX" aria-label="Close camera">${svg('x')}</button>
 <div class="c-masks" id="camMasks" role="group" aria-label="Masks"></div>
 <div class="c-panel" id="camPanel"></div></div>`);
const cam = $('#cam'), vid = $('#camVid'), cv = $('#camCv'), ctx = cv.getContext('2d'), panel = $('#camPanel'), hintEl = $('#camHint'), msg = $('#camMsg');
const small = document.createElement('canvas'), sctx = small.getContext('2d', { willReadFrequently: true });

const C = { on: false, mode: 'story', facing: 'user', stream: null, still: null, mask: null, shot: null, pts: null, lost: 0, raf: 0, busy: false, startId: 0 };
let opts = {}, landmarker = null, loading = null, stamp = 0;

/* ---------- face tracking, loaded the first time a mask is picked ---------- */
function loadTracker() {
  return loading ||= (async () => {
    const v = await import(MP + '/vision_bundle.mjs');
    const files = await v.FilesetResolver.forVisionTasks(MP);
    landmarker = await v.FaceLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: MP + '/face_landmarker.task', delegate: 'CPU' }, runningMode: 'VIDEO', numFaces: 3 });
  })().catch(e => { loading = null; throw e; });
}

/* ---------- camera stream ---------- */
function stopStream() { C.stream?.getTracks().forEach(t => t.stop()); C.stream = null; vid.srcObject = null; }
async function startStream() {
  const id = ++C.startId; stopStream(); C.still = null; C.pts = null; msg.hidden = true;
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('unsupported');
    const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: C.facing, width: { ideal: 1920 }, height: { ideal: 1080 } } });
    if (id !== C.startId || !C.on) { s.getTracks().forEach(t => t.stop()); return; }
    C.stream = s; vid.srcObject = s; await vid.play().catch(() => {});
  } catch (e) {
    if (id !== C.startId || !C.on) return;
    console.warn('camera', e);
    msg.innerHTML = `<b>${e.name === 'NotAllowedError' ? 'Camera access is off' : "Can't open the camera here"}</b><span>${e.name === 'NotAllowedError' ? 'Allow the camera for this site in your browser settings, or use a photo. Masks work on photos too.' : 'Use a photo instead. Masks work on photos too.'}</span>
      <label class="btn" for="snap">Take a photo</label><label class="btn ghost2" for="file">Choose from gallery</label>`;
    msg.hidden = false;
  }
}

/* ---------- drawing ---------- */
const SIZE = { story: [720, 1280], post: [900, 900] }, FULL = { story: [1080, 1920], post: [1080, 1080] };
const shapeOf = () => C.mode === 'post' ? 'post' : 'story';
function source() {
  if (C.still) return { el: C.still, w: C.still.width, h: C.still.height, flip: false };
  if (C.stream && vid.videoWidth && vid.readyState >= 2) return { el: vid, w: vid.videoWidth, h: vid.videoHeight, flip: C.facing === 'user' };
}
function cover(c, s, W, H) {
  const k = Math.max(W / s.w, H / s.h), w = s.w * k, h = s.h * k;
  c.save(); if (s.flip) { c.translate(W, 0); c.scale(-1, 1); } c.drawImage(s.el, (W - w) / 2, (H - h) / 2, w, h); c.restore();
}
function track(s, W, H) {
  if (!landmarker) return;
  const k = 480 / Math.max(W, H); small.width = Math.round(W * k); small.height = Math.round(H * k); cover(sctx, s, small.width, small.height);
  stamp = Math.max(stamp + 1, performance.now());
  const faces = landmarker.detectForVideo(small, stamp).faceLandmarks || [];
  if (!faces.length) { if (++C.lost > 4) C.pts = null; return; }
  C.lost = 0;
  // points are 0..1; follow quick moves at once and smooth out the jitter when still
  C.pts = faces.map(f => { const old = C.pts?.find(o => Math.hypot(o[1].x - f[1].x, o[1].y - f[1].y) < .12);
    if (!old) return f.map(p => ({ x: p.x, y: p.y }));
    const move = Math.hypot(old[1].x - f[1].x, old[1].y - f[1].y), a = Math.min(1, .45 + move * 60);
    return f.map((p, i) => ({ x: old[i].x + (p.x - old[i].x) * a, y: old[i].y + (p.y - old[i].y) * a })); });
}
function paint(c, s, W, H, t) {
  cover(c, s, W, H);
  if (C.mask && C.pts) for (const f of C.pts) { c.save(); C.mask.draw(c, faceFrom(f.map(p => ({ x: p.x * W, y: p.y * H }))), t); c.restore(); }
}
function loop(t) {
  if (!C.on) return;
  C.raf = requestAnimationFrame(loop);
  const s = source(); if (!s || C.shot) return;
  const [W, H] = SIZE[shapeOf()]; if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  if (C.mask) try { track(s, W, H); } catch (e) { console.warn('tracking', e); }
  paint(ctx, s, W, H, t); C.t = t;
  hint(!C.mask ? '' : !landmarker ? 'Loading masks…' : !C.pts ? 'Find a face' : C.mask.hint && !C.pts.some(f => faceFrom(f.map(p => ({ x: p.x * W, y: p.y * H }))).open > .05) ? C.mask.hint : '');
}
const hint = h => { if (C.hint !== h) { C.hint = h; hintEl.textContent = h; } };

async function snapPhoto() {
  const s = source(); if (!s || C.shot || C.busy) return;
  C.busy = true;
  try {
    const [W, H] = FULL[shapeOf()], k = document.createElement('canvas'); k.width = W; k.height = H;
    paint(k.getContext('2d', { willReadFrequently: true }), s, W, H, C.t || 0); hint('');
    cam.classList.remove('flash'); void cam.offsetWidth; cam.classList.add('flash');
    summer16(k); C.shot = k; $('#camShot').src = k.toDataURL('image/jpeg', .85);
    if (!C.still) stopStream();
    draw();
  } finally { C.busy = false; }
}

/* ---------- interface ---------- */
function draw() {
  const shot = !!C.shot;
  cam.dataset.mode = shapeOf(); cam.classList.toggle('shot', shot);
  $('#camShot').hidden = !shot; $('#camCap').hidden = !(shot && C.mode === 'story'); $('#camMasks').hidden = shot;
  $('#camX').setAttribute('aria-label', shot ? 'Discard photo' : 'Close camera');
  if (shot) {
    panel.innerHTML = `<div class="c-send">${C.mode === 'chat' ? `<button class="btn" data-use="chat">Send to ${esc(opts.toName)}</button>`
      : C.mode === 'post' ? '<button class="btn grey" data-use="send">Send to…</button><button class="btn" data-use="post">Next</button>'
        : '<button class="btn grey" data-use="send">Send to…</button><button class="btn" data-use="story">Your story</button>'}</div><button class="c-re" data-retake>Retake</button>`;
    return;
  }
  panel.innerHTML = `<div class="c-row"><label class="c-ic" for="file" aria-label="Choose from gallery" role="button" tabindex="0">${svg('lib')}</label>
    <button class="c-shut" id="camShut" aria-label="Take photo"><i></i></button>
    <button class="c-ic" id="camFlip" aria-label="${C.still ? 'Back to camera' : 'Switch camera'}">${svg('flip')}</button></div>
    ${C.mode === 'chat' ? `<div class="c-tabs"><span>To ${esc(opts.toName)}</span></div>` : `<div class="c-tabs"><button data-mode="post" class="${C.mode === 'post' ? 'on' : ''}">Photo</button><button data-mode="story" class="${C.mode === 'story' ? 'on' : ''}">Story</button></div>`}`;
}
function drawMasks() {
  const box = $('#camMasks');
  if (!box.childElementCount) {
    box.innerHTML = `<button data-mask="" aria-label="No mask"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><path d="M6.5 17.5l11-11"/></svg></button>` + MASKS.map(m => `<button data-mask="${m.id}" aria-label="${m.name}"></button>`).join('');
    MASKS.forEach(m => box.querySelector(`[data-mask="${m.id}"]`).append(thumb(m, 128)));
  }
  box.querySelectorAll('button').forEach(b => { const on = b.dataset.mask === (C.mask?.id || ''); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
}
function retake() { C.shot = null; $('#camCap').value = ''; draw(); if (!C.still) startStream(); }

export function openCamera(o) {
  opts = o; Object.assign(C, { on: true, mode: o.mode, shot: null, still: null, pts: null, busy: false, hint: null }); hint('');
  $('#camCap').value = ''; cam.hidden = false; document.body.classList.add('noscroll'); draw(); drawMasks();
  cancelAnimationFrame(C.raf); C.raf = requestAnimationFrame(loop); startStream();
}
export function closeCamera() { C.on = false; C.startId++; cancelAnimationFrame(C.raf); stopStream(); C.still = C.shot = C.pts = null; cam.hidden = true; document.body.classList.remove('noscroll'); }
export const cameraOpen = () => C.on;
/* a photo from the gallery takes the place of the live picture, so masks work on it too */
export async function usePhoto(file) {
  const im = new Image(), url = URL.createObjectURL(file); im.src = url;
  try { await im.decode(); } finally { URL.revokeObjectURL(url); }
  const k = Math.min(1, 2048 / Math.max(im.width, im.height)), c = document.createElement('canvas'); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
  if (!C.on) return; C.startId++; stopStream(); C.still = c; C.shot = C.pts = null; msg.hidden = true; draw();
}

cam.addEventListener('click', async e => {
  const t = e.target;
  if (t.closest('#camX')) return C.shot ? retake() : closeCamera();
  if (t.closest('[data-retake]')) return retake();
  if (t.closest('#camShut')) return snapPhoto();
  if (t.closest('#camFlip')) { if (!C.still) C.facing = C.facing === 'user' ? 'environment' : 'user'; await startStream(); return draw(); }
  const m = t.closest('button[data-mode]'); if (m) { C.mode = m.dataset.mode; C.pts = null; return draw(); }
  const k = t.closest('[data-mask]');
  if (k) { C.mask = MASKS.find(x => x.id === k.dataset.mask) || null; C.pts = null; drawMasks(); k.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
    if (C.mask) loadTracker().catch(err => { console.error(err); C.mask = null; drawMasks(); opts.toast?.("Couldn't load the masks. Check your connection."); }); return; }
  const u = t.closest('[data-use]');
  if (u && !C.busy) { C.busy = true; u.disabled = true; try { await opts.onUse(u.dataset.use, C.shot, $('#camCap').value.trim()); } finally { C.busy = false; u.disabled = false; } }
});
addEventListener('keydown', e => { if (e.key === 'Escape' && C.on && $('#sheet').hidden) C.shot ? retake() : closeCamera(); });
document.addEventListener('visibilitychange', () => { if (!C.on || C.shot || C.still) return; if (document.hidden) { C.startId++; stopStream(); } else startStream(); });
