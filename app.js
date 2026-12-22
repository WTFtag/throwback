import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.2/+esm';
import { APP_NAME, NAV_STYLE, SUPABASE_URL, SUPABASE_KEY, LIMITS } from './config.js';

const sb = createClient(SUPABASE_URL, SUPABASE_KEY);
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const COLORS = ['#e1306c', '#3897f0', '#f77737', '#5851db', '#2ba84a', '#c13584', '#fd1d1d', '#405de6'];
const colorOf = id => { let h = 0; for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return COLORS[h % COLORS.length]; };
const ago = t => { const s = (Date.now() - new Date(t)) / 1000; if (s < 60) return 'now'; if (s < 3600) return Math.floor(s / 60) + 'm'; if (s < 86400) return Math.floor(s / 3600) + 'h'; if (s < 604800) return Math.floor(s / 86400) + 'd'; return Math.floor(s / 604800) + 'w'; };
const toast = m => { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove('on'), 2400); };
const HEART = 'M13.2 21.5C8 17.6 2.6 13.4 2.3 8.6 2 5.1 4.6 2.4 7.6 2.6c2.4.1 4 1.9 5.3 4.1 1.1-2.4 3-4.5 5.6-4.4 3.2.1 5.4 3 4.9 6.3-.7 4.6-5.5 8.6-10.2 12.9';

document.body.classList.toggle('nav-classic', NAV_STYLE === 'classic');
$('#ttl').textContent = APP_NAME; $('#ctl').textContent = APP_NAME; document.title = APP_NAME[0].toUpperCase() + APP_NAME.slice(1);

/* ---------- the one filter: Summer '16 (warm, faded, pink-washed) ---------- */
const S16 = (() => { const R = new Uint8ClampedArray(256), G = new Uint8ClampedArray(256), B = new Uint8ClampedArray(256);
  for (let i = 0; i < 256; i++) { const x = i / 255, m = Math.sin(Math.PI * x), y = .10 + x * .84 + .06 * m, sh = (1 - x) ** 2, hi = x * x;
    R[i] = (y + .09 * sh + .07 * m + .06 * hi) * 255; G[i] = (y - .09 * m - .02 * sh) * 255; B[i] = (y + .11 * sh - .11 * hi) * 255; }
  return { R, G, B }; })();
function summer16(canvas) {
  const w = canvas.width, h = canvas.height, x = canvas.getContext('2d'), d = x.getImageData(0, 0, w, h), a = d.data;
  for (let py = 0, i = 0; py < h; py++) { const ny = py / h; for (let px = 0; px < w; px++, i += 4) { const nx = px / w;
    let r = S16.R[a[i]], g = S16.G[a[i + 1]], b = S16.B[a[i + 2]]; const l = .299 * r + .587 * g + .114 * b; r = l + (r - l) * 1.08; g = l + (g - l) * 1.08; b = l + (b - l) * 1.08;
    const lk = Math.max(0, 1 - Math.hypot(nx - 1, ny) / .9) ** 2 * .33; r += (255 - r) * lk; g += (170 - g) * lk; b += (110 - b) * lk;
    const v = 1 - .28 * (Math.hypot(nx - .5, ny - .5) / .707) ** 2.2; a[i] = r * v; a[i + 1] = g * v; a[i + 2] = b * v; } }
  x.putImageData(d, 0, 0); return canvas;
}
function cropSquare(file) {
  return new Promise((res, rej) => { const im = new Image(); im.onload = () => { const s = Math.min(im.width, im.height), c = document.createElement('canvas'); c.width = c.height = Math.min(1080, s);
    c.getContext('2d').drawImage(im, (im.width - s) / 2, (im.height - s) / 2, s, s, 0, 0, c.width, c.height); URL.revokeObjectURL(im.src); res(c); }; im.onerror = rej; im.src = URL.createObjectURL(file); });
}

/* ---------- state ---------- */
const S = { view: 'feed', session: null, me: null, profile: null, circle: { max_members: 30, owner: null }, memberCount: 0,
  posts: [], likes: [], comments: [], songs: [], users: {}, urls: {}, draft: null, profileOf: null, q: '', peek: false, authMode: 'login', loaded: false };
const isOwner = () => S.me && S.circle.owner === S.me;
const nameOf = id => S.users[id] || 'friend';

/* ---------- season: open March 1 to August 31 ---------- */
const inSeason = (d = new Date()) => d.getMonth() >= 2 && d.getMonth() <= 7;
function season() {
  const now = new Date(), open = inSeason(now);
  $('#closed').classList.toggle('on', !open && !S.peek && !!S.profile);
  $('#peek').hidden = !isOwner();
  if (!open) { const y = now.getMonth() > 7 ? now.getFullYear() + 1 : now.getFullYear(), n = Math.round((new Date(y, 2, 1) - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 864e5);
    $('#cdays').textContent = n; $('#cwhen').textContent = (n === 1 ? 'day' : 'days') + ' until it opens again on March 1, ' + y; }
}
$('#peek').onclick = () => { S.peek = true; season(); toast('Owner preview. Others still see the closed screen.'); };
setInterval(season, 60000);

/* ---------- data ---------- */
async function loadAll() {
  const [c, cnt, p, l, cm, pl, us] = await Promise.all([
    sb.from('circle').select('max_members,owner').eq('id', 1).single(),
    sb.from('profiles').select('id', { count: 'exact', head: true }),
    sb.from('posts').select('id,user_id,image_path,caption,created_at,edited_at').order('created_at', { ascending: false }).limit(300),
    sb.from('likes').select('post_id,user_id,created_at').limit(10000),
    sb.from('comments').select('id,post_id,user_id,body,created_at').order('created_at').limit(5000),
    sb.from('playlist').select('id,user_id,url,title,artist,created_at').order('created_at', { ascending: false }).limit(500),
    sb.from('profiles').select('id,username')
  ]);
  if (c.data) S.circle = c.data;
  S.memberCount = cnt.count ?? S.memberCount;
  S.posts = p.data || []; S.likes = l.data || []; S.comments = cm.data || []; S.songs = pl.data || [];
  (us.data || []).forEach(u => S.users[u.id] = u.username);
  const need = S.posts.map(x => x.image_path).filter(x => !S.urls[x]);
  if (need.length) { const { data } = await sb.storage.from('photos').createSignedUrls(need, 60 * 60 * 6); (data || []).forEach(d => { if (d.signedUrl) S.urls[d.path] = d.signedUrl; }); }
  S.loaded = true; season(); render();
}
let reloadT; const reloadSoon = () => { clearTimeout(reloadT); reloadT = setTimeout(loadAll, 300); };
let channel;
function subscribe() {
  if (channel) return;
  channel = sb.channel('all');
  for (const t of ['posts', 'likes', 'comments', 'playlist']) channel.on('postgres_changes', { event: '*', schema: 'public', table: t }, reloadSoon);
  channel.subscribe();
}

/* ---------- views ---------- */
const avatar = (uid, name, cls = 'av') => `<span class="${cls}" style="background:${colorOf(uid)}">${esc((name || '?')[0].toUpperCase())}</span>`;
const pic = (src, extra = '') => `<div class="pic" ${extra}>${src ? `<img src="${esc(src)}" alt="" decoding="async">` : ''}<span class="heart"><svg viewBox="0 0 26 24"><path d="${HEART}"/></svg></span></div>`;
const capHtml = t => esc(t).replace(/(#[\wа-яіїєґ]+)/gi, '<span class="tag">$1</span>');
const likeCount = p => S.likes.filter(l => l.post_id === p.id).length;
const iLike = p => S.likes.some(l => l.post_id === p.id && l.user_id === S.me);

function postHtml(p) {
  const cs = S.comments.filter(c => c.post_id === p.id), n = likeCount(p), mine = p.user_id === S.me;
  return `<article class="post" data-id="${esc(p.id)}">
   <div class="ph">${avatar(p.user_id, nameOf(p.user_id))}<b data-user="${esc(p.user_id)}">${esc(nameOf(p.user_id))}</b><small>${ago(p.created_at)}</small>${mine ? `<button class="more" data-more aria-label="Post options"><svg class="i" viewBox="0 0 24 24"><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></svg></button>` : ''}</div>
   ${pic(S.urls[p.image_path], 'data-dbl')}
   <div class="acts"><button data-like class="${iLike(p) ? 'liked' : ''}" aria-label="Like"><svg class="i hh" viewBox="0 0 26 24"><path d="${HEART}"/><path class="gl" d="M5 7.4c.6-1.6 1.8-2.4 3.2-2.3"/></svg></button>
   <button data-cm aria-label="Comment"><svg class="i" viewBox="0 0 24 24"><path d="M21 12a8 8 0 01-11.5 7.2L4 20l1-4.5A8 8 0 1121 12z"/></svg></button></div>
   <div class="meta"><p class="likes">${n.toLocaleString()} ${n === 1 ? 'like' : 'likes'}</p>
   ${p.caption ? `<p><span class="u">${esc(nameOf(p.user_id))}</span>${capHtml(p.caption)}${p.edited_at ? ' <span class="edited">· edited</span>' : ''}</p>` : ''}
   ${cs.map(c => `<p><span class="u">${esc(nameOf(c.user_id))}</span>${capHtml(c.body)}</p>`).join('')}
   <form class="cform"><input name="c" maxlength="300" placeholder="Say something…" aria-label="Write a comment" autocomplete="off"><button>Post</button></form></div>
  </article>`;
}
function feedView() {
  const people = [...new Set(S.posts.map(p => p.user_id))].slice(0, 12);
  return `${people.length ? `<div class="stories">${people.map(u => `<div><div class="ring"><i style="background:${colorOf(u)}">${esc(nameOf(u)[0].toUpperCase())}</i></div>${esc(nameOf(u).slice(0, 9))}</div>`).join('')}</div>` : ''}
  ${S.posts.map(postHtml).join('') || `<div class="empty"><h3>Nothing here yet</h3>Be the first to post a photo.<p><button class="btn" data-go="camera">Take a photo</button></p></div>`}`;
}
function exploreView() {
  const q = S.q.toLowerCase(), ps = S.posts.filter(p => !q || nameOf(p.user_id).includes(q) || p.caption.toLowerCase().includes(q));
  return `<div class="search"><input id="q" type="search" placeholder="Search friends and #tags" value="${esc(S.q)}"></div>
  <div class="grid">${ps.map(p => pic(S.urls[p.image_path], `data-open="${esc(p.id)}" tabindex="0" role="button" aria-label="Open post"`)).join('')}</div>${ps.length ? '' : '<div class="empty">Nothing found.</div>'}`;
}
function cameraView() {
  const d = S.draft;
  if (!d) return `<div class="cam-v"><label class="pick" for="snap" tabindex="0"><div><svg viewBox="0 0 24 24"><rect x="3" y="7" width="18" height="13" rx="3"/><path d="M8.5 7l1.2-2.5h4.6L15.5 7"/><circle cx="12" cy="13.5" r="3.6"/></svg><p>Tap to take a photo</p></div></label>
   <div class="empty"><h3>One filter. Summer '16.</h3>Every photo gets the same warm, faded 2016 look.<p><label class="btn grey" for="file" style="display:inline-grid;place-items:center">Choose from gallery</label></p></div></div>`;
  return `<div class="cam-v">${pic(d.img)}<p class="note"><b style="color:#262626">Summer '16</b> filter applied</p>
   <div class="compose"><textarea id="cap" maxlength="500" placeholder="Write a caption… #tbt #2016">${esc(d.cap || '')}</textarea>
   <div style="display:flex;gap:10px;justify-content:space-between"><label class="btn grey" for="snap" style="display:grid;place-items:center">Retake</label><button class="btn" id="share">Share</button></div></div></div>`;
}
function activityView() {
  const mine = new Set(S.posts.filter(p => p.user_id === S.me).map(p => p.id)), byId = Object.fromEntries(S.posts.map(p => [p.id, p]));
  const ev = [...S.likes.filter(l => mine.has(l.post_id) && l.user_id !== S.me).map(l => ({ ...l, kind: 'liked your photo.' })),
    ...S.comments.filter(c => mine.has(c.post_id) && c.user_id !== S.me).map(c => ({ ...c, kind: 'commented: ' + c.body }))].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  if (!ev.length) return `<div class="empty"><svg class="i hh" viewBox="0 0 26 24" style="width:56px;height:56px;color:var(--coral2)"><path d="${HEART}"/></svg><h3>Likes on your photos</h3>When friends like or comment on your photos, you'll see it here.</div>`;
  return `<div class="act">${ev.map(e => `<div>${avatar(e.user_id, nameOf(e.user_id))}<span><b>${esc(nameOf(e.user_id))}</b> ${esc(e.kind)} <small style="color:#999">${ago(e.created_at)}</small></span>${byId[e.post_id] ? `<span class="thumb">${pic(S.urls[byId[e.post_id].image_path])}</span>` : ''}</div>`).join('')}</div>`;
}
function circleHtml() {
  if (!isOwner() || (S.profileOf && S.profileOf !== S.me)) return '';
  const n = S.memberCount, lim = S.circle.max_members;
  return `<section class="circle"><h3>Your friends circle</h3><span>${n} of ${lim} places taken</span><div class="bar2"><i style="width:${Math.min(100, n / lim * 100)}%"></i></div>
   <div class="opts">${LIMITS.map(l => `<button data-limit="${l}" class="${lim === l ? 'on' : ''}">${l} people</button>`).join('')}</div>
   <p class="note" style="text-align:start;padding:8px 0 0">Send friends the link. The first ${lim} to sign up get in; after that, sign-up says the circle is full.</p></section>`;
}
function profileView() {
  const uid = S.profileOf || S.me, ps = S.posts.filter(p => p.user_id === uid), likes = ps.reduce((a, p) => a + likeCount(p), 0);
  return circleHtml() + `<section class="prof">${avatar(uid, nameOf(uid))}<div class="stats"><div><b>${ps.length}</b><span>posts</span></div><div><b>${likes}</b><span>likes</span></div><div><b>2016</b><span>since</span></div></div><h2>${esc(nameOf(uid))}</h2></section>
  ${ps.length ? `<div class="grid">${ps.map(p => pic(S.urls[p.image_path], `data-open="${esc(p.id)}" tabindex="0" role="button" aria-label="Open post"`)).join('')}</div>` : `<div class="empty"><h3>No photos yet</h3>${uid === S.me ? '<button class="btn" data-go="camera">Share your first photo</button>' : ''}</div>`}
  ${uid === S.me ? '<p style="text-align:center;padding:16px"><button class="btn grey" id="signout">Sign out</button></p>' : ''}`;
}
function playlistView() {
  return `<div class="pl-head"><h2>Summer playlist</h2><p>Songs the circle is into right now. Add a link from Spotify, YouTube or Apple Music.</p></div>
  <form class="pl-form" id="plForm"><input id="plTitle" maxlength="120" placeholder="Song" required><div class="row"><input id="plArtist" maxlength="120" placeholder="Artist"></div>
   <div class="row"><input id="plUrl" type="url" maxlength="500" placeholder="https://…" required><button class="btn">Add</button></div></form>
  <div class="pl"><ol>${S.songs.map((s, i) => `<li><span class="num">${i + 1}</span><span class="song"><b>${esc(s.title)}</b><span>${esc(s.artist || 'Unknown artist')} · added by ${esc(nameOf(s.user_id))}</span></span>
   ${/^https:\/\//.test(s.url) ? `<a class="play" href="${esc(s.url)}" target="_blank" rel="noopener noreferrer" aria-label="Play ${esc(s.title)}">▶</a>` : ''}
   ${s.user_id === S.me ? `<button class="rm" data-rmsong="${esc(s.id)}" aria-label="Remove">✕</button>` : ''}</li>`).join('') || '<li><span class="song" style="color:#999">No songs yet. Add the first one.</span></li>'}</ol></div>`;
}
function singleView() { const p = S.posts.find(p => p.id === S.open); return p ? postHtml(p) : '<div class="empty">This post was removed.</div>'; }
function authView() {
  const up = S.authMode === 'signup', join = S.authMode === 'join';
  if (join) return `<form class="auth" id="joinForm"><h2>${esc(APP_NAME)}</h2><p>Pick a username for the circle.</p>
   <input id="uname" maxlength="24" placeholder="username" autocomplete="username" required pattern="[a-z0-9._]{2,24}" autocapitalize="none">
   <p class="note" style="padding:0">Lowercase letters, numbers, dots and underscores.</p><button class="btn">Join the circle</button><p class="err" id="err"></p>
   <button type="button" class="switch" id="signout">Use another account</button></form>`;
  return `<form class="auth" id="authForm"><h2>${esc(APP_NAME)}</h2><p>A private 2016 photo circle.</p>
   <input id="email" type="email" placeholder="Email" autocomplete="email" required>
   <input id="pass" type="password" placeholder="Password" autocomplete="${up ? 'new-password' : 'current-password'}" minlength="6" required>
   <button class="btn">${up ? 'Create account' : 'Log in'}</button><p class="err" id="err"></p>
   <button type="button" class="switch" id="switchMode">${up ? 'Already have an account? Log in' : 'New here? Create an account'}</button></form>`;
}

const VIEWS = { feed: feedView, explore: exploreView, camera: cameraView, activity: activityView, profile: profileView, single: singleView, playlist: playlistView, auth: authView };
let lastHtml = '';
function render() {
  const signedIn = !!S.profile, view = signedIn ? S.view : 'auth';
  $('#nav').hidden = !signedIn; $('#toPlaylist').hidden = !signedIn;
  const f = document.activeElement, fid = f?.id, caret = f?.selectionStart, postId = f?.closest?.('.post')?.dataset.id, cval = f?.name === 'c' ? f.value : null;
  const keep = {}; document.querySelectorAll('#view input[id],#view textarea[id]').forEach(e => keep[e.id] = e.value);
  const html = VIEWS[view]();
  if (html !== lastHtml) {
    lastHtml = html; $('#view').innerHTML = html;
    for (const [id, v] of Object.entries(keep)) { const e = document.getElementById(id); if (e && !e.value && v) e.value = v; }
    if (fid) { const e = document.getElementById(fid); if (e) { e.focus(); try { e.setSelectionRange(caret, caret); } catch {} } }
    if (cval !== null && postId) { const i = document.querySelector(`.post[data-id="${CSS.escape(postId)}"] input[name=c]`); if (i) { i.value = cval; i.focus(); } }
  }
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.v === S.view || (S.view === 'single' && b.dataset.v === 'explore')));
  $('#back').style.display = signedIn && (S.view === 'single' || S.view === 'playlist' || (S.view === 'profile' && S.profileOf && S.profileOf !== S.me)) ? 'grid' : 'none';
}
const go = (v, extra = {}) => { if (v !== S.view) S.prev = S.view; Object.assign(S, { view: v, profileOf: null }, extra); render(); scrollTo(0, 0); };

/* ---------- sheet (edit / delete) ---------- */
function openSheet(html) { $('#sheetIn').innerHTML = html; $('#sheet').hidden = false; $('#sheetIn').querySelector('textarea,button')?.focus(); }
const closeSheet = () => { $('#sheet').hidden = true; $('#sheetIn').innerHTML = ''; };
$('#sheet').addEventListener('click', e => { if (e.target.id === 'sheet' || e.target.closest('[data-close]')) closeSheet(); });
addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#sheet').hidden) closeSheet(); });
function postMenu(id) {
  openSheet(`<h3>Your post</h3><button class="btn" data-edit="${esc(id)}">Edit caption</button><button class="btn danger" data-del="${esc(id)}">Delete post</button><button class="btn grey" data-close>Cancel</button>`);
}
$('#sheetIn').addEventListener('click', async e => {
  const ed = e.target.closest('[data-edit]'), del = e.target.closest('[data-del]'), save = e.target.closest('[data-save]'), sure = e.target.closest('[data-sure]');
  if (ed) { const p = S.posts.find(x => x.id === ed.dataset.edit); openSheet(`<h3>Edit caption</h3><textarea id="editCap" maxlength="500" rows="4">${esc(p?.caption)}</textarea><div class="row"><button class="btn grey" data-close>Cancel</button><button class="btn" data-save="${esc(p?.id)}">Save</button></div><p class="err" id="sErr"></p>`); }
  if (save) { save.disabled = true; const { error } = await sb.from('posts').update({ caption: $('#editCap').value.slice(0, 500) }).eq('id', save.dataset.save);
    if (error) { $('#sErr').textContent = "Couldn't save. Try again."; save.disabled = false; } else { closeSheet(); toast('Caption updated'); loadAll(); } }
  if (del) openSheet(`<h3>Delete this post?</h3><p class="note">The photo, its likes and comments will be gone for everyone.</p><div class="row"><button class="btn grey" data-close>Keep</button><button class="btn danger" data-sure="${esc(del.dataset.del)}">Delete</button></div>`);
  if (sure) { sure.disabled = true; const p = S.posts.find(x => x.id === sure.dataset.sure);
    const { error } = await sb.from('posts').delete().eq('id', sure.dataset.sure);
    if (error) { toast("Couldn't delete the post"); sure.disabled = false; return; }
    if (p) sb.storage.from('photos').remove([p.image_path]);
    closeSheet(); toast('Post deleted'); if (S.view === 'single') go('feed'); loadAll(); }
});

/* ---------- actions ---------- */
async function toggleLike(id, force) {
  const p = S.posts.find(x => x.id === id); if (!p) return;
  const on = iLike(p); if (force && on) return;
  if (on) S.likes = S.likes.filter(l => !(l.post_id === id && l.user_id === S.me)); else S.likes.push({ post_id: id, user_id: S.me, created_at: new Date().toISOString() });
  render();
  const { error } = on ? await sb.from('likes').delete().match({ post_id: id, user_id: S.me }) : await sb.from('likes').insert({ post_id: id });
  if (error) { toast("Couldn't save your like"); loadAll(); }
}
async function addComment(id, body) {
  const { error } = await sb.from('comments').insert({ post_id: id, body });
  if (error) toast("Couldn't post your comment"); else loadAll();
}
async function share() {
  const b = $('#share'); b.disabled = true; b.textContent = 'Sharing…';
  try {
    const blob = await new Promise(r => S.draft.canvas.toBlob(r, 'image/jpeg', .88));
    const path = `${S.me}/${crypto.randomUUID()}.jpg`;
    const up = await sb.storage.from('photos').upload(path, blob, { contentType: 'image/jpeg' }); if (up.error) throw up.error;
    const { error } = await sb.from('posts').insert({ image_path: path, caption: ($('#cap').value || '').slice(0, 500) });
    if (error) { sb.storage.from('photos').remove([path]); throw error; }
    S.draft = null; toast('Shared!'); go('feed'); loadAll();
  } catch (e) { console.error(e); toast(/row-level/.test(e?.message || '') && !inSeason() ? 'Posting opens on March 1.' : "Couldn't share the photo. Try again."); b.disabled = false; b.textContent = 'Share'; }
}

/* ---------- events ---------- */
$('#nav').addEventListener('click', e => { const b = e.target.closest('button'); if (b) go(b.dataset.v); });
$('#toPlaylist').onclick = () => go('playlist');
$('#back').onclick = () => go(S.prev && S.prev !== S.view ? S.prev : 'feed');
const onPick = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try { const c = summer16(await cropSquare(f)); S.draft = { canvas: c, img: c.toDataURL('image/jpeg', .8), cap: $('#cap')?.value || S.draft?.cap || '' }; go('camera'); } catch { toast("That file isn't a photo we can open"); } };
$('#file').addEventListener('change', onPick); $('#snap').addEventListener('change', onPick);
let lastTap = 0;
$('#view').addEventListener('click', async e => {
  const t = e.target;
  if (t.closest('#switchMode')) { S.authMode = S.authMode === 'signup' ? 'login' : 'signup'; return render(); }
  if (t.closest('#signout')) { await sb.auth.signOut(); return; }
  if (t.closest('[data-like]')) return toggleLike(t.closest('.post').dataset.id);
  if (t.closest('[data-cm]')) return t.closest('.post').querySelector('input[name=c]').focus();
  if (t.closest('[data-more]')) return postMenu(t.closest('.post').dataset.id);
  if (t.closest('#share')) return share();
  if (t.closest('[data-go]')) return go(t.closest('[data-go]').dataset.go);
  const rm = t.closest('[data-rmsong]'); if (rm) { const { error } = await sb.from('playlist').delete().eq('id', rm.dataset.rmsong); if (error) toast("Couldn't remove the song"); else loadAll(); return; }
  const lb = t.closest('[data-limit]'); if (lb && isOwner()) { const l = +lb.dataset.limit, { error } = await sb.from('circle').update({ max_members: l }).eq('id', 1);
    if (error) toast(/limit_below/.test(error.message) ? 'More people are already in the circle than that.' : "Couldn't change the limit"); else { S.circle.max_members = l; toast('Circle limit: ' + l + ' people'); render(); } return; }
  const op = t.closest('[data-open]'); if (op) return go('single', { open: op.dataset.open });
  const u = t.closest('[data-user]'); if (u) return go('profile', { profileOf: u.dataset.user });
  const dbl = t.closest('[data-dbl]');
  if (dbl) { const now = Date.now(); if (now - lastTap < 350) { const h = dbl.querySelector('.heart'); h.classList.remove('go'); void h.offsetWidth; h.classList.add('go'); toggleLike(dbl.closest('.post').dataset.id, true); } lastTap = now; }
});
$('#view').addEventListener('keydown', e => { const op = e.target.closest('[data-open]'); if (op && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); op.click(); } });
$('#view').addEventListener('input', e => { if (e.target.id === 'q') { S.q = e.target.value; render(); } if (e.target.id === 'cap' && S.draft) S.draft.cap = e.target.value; });
$('#view').addEventListener('submit', async e => {
  e.preventDefault(); const f = e.target, err = $('#err');
  if (f.classList.contains('cform')) { const i = f.querySelector('input'), v = i.value.trim(); if (!v) return; i.value = ''; return addComment(f.closest('.post').dataset.id, v.slice(0, 300)); }
  if (f.id === 'plForm') { const url = $('#plUrl').value.trim(); if (!/^https:\/\//.test(url)) return toast('Paste a link that starts with https://');
    const { error } = await sb.from('playlist').insert({ title: $('#plTitle').value.trim(), artist: $('#plArtist').value.trim(), url });
    if (error) return toast("Couldn't add the song"); f.reset(); lastHtml = ''; toast('Added to the playlist'); return loadAll(); }
  const btn = f.querySelector('.btn'); btn.disabled = true; err.textContent = '';
  try {
    if (f.id === 'authForm') {
      const email = $('#email').value.trim(), password = $('#pass').value;
      const r = S.authMode === 'signup' ? await sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin } }) : await sb.auth.signInWithPassword({ email, password });
      if (r.error) err.textContent = r.error.message;
      else if (S.authMode === 'signup' && !r.data.session) err.textContent = 'Check your email and tap the link to confirm, then log in.';
    }
    if (f.id === 'joinForm') {
      const username = $('#uname').value.trim().toLowerCase();
      const { error } = await sb.from('profiles').insert({ id: S.me, username });
      if (error) err.textContent = /circle_full/.test(error.message) ? 'Sorry, the circle is full. Ask the owner to make room.' : /duplicate|unique/.test(error.message) ? 'That username is taken.' : "Couldn't join. Try another username.";
      else await afterSignIn();
    }
  } finally { btn.disabled = false; }
});

/* ---------- auth ---------- */
async function afterSignIn() {
  S.me = S.session?.user?.id || null;
  if (!S.me) { S.profile = null; S.authMode = 'login'; season(); return render(); }
  const { data } = await sb.from('profiles').select('id,username').eq('id', S.me).maybeSingle();
  S.profile = data; if (!data) { S.authMode = 'join'; return render(); }
  S.users[data.id] = data.username; subscribe(); await loadAll();
}
sb.auth.onAuthStateChange((_ev, session) => { const was = S.session?.user?.id; S.session = session; if (session?.user?.id !== was) setTimeout(afterSignIn, 0); });
const { data: { session } } = await sb.auth.getSession(); S.session = session; await afterSignIn();
season();
addEventListener('visibilitychange', () => { if (!document.hidden && S.profile) loadAll(); });

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
