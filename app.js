import { APP_NAME, NAV_STYLE, SUPABASE_URL, SUPABASE_KEY, LIMITS } from './config.js';
import { openCamera, closeCamera, cameraOpen, usePhoto } from './camera.js';

const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const COLORS = ['#e1306c', '#3897f0', '#f77737', '#5851db', '#2ba84a', '#c13584', '#fd1d1d', '#405de6'];
const colorOf = id => { let h = 0; for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return COLORS[h % COLORS.length]; };
const ago = t => { const s = (Date.now() - new Date(t)) / 1000; if (s < 60) return 'now'; if (s < 3600) return Math.floor(s / 60) + 'm'; if (s < 86400) return Math.floor(s / 3600) + 'h'; if (s < 604800) return Math.floor(s / 86400) + 'd'; return Math.floor(s / 604800) + 'w'; };
const toast = m => { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove('on'), 2400); };
const HEART = 'M13.2 21.5C8 17.6 2.6 13.4 2.3 8.6 2 5.1 4.6 2.4 7.6 2.6c2.4.1 4 1.9 5.3 4.1 1.1-2.4 3-4.5 5.6-4.4 3.2.1 5.4 3 4.9 6.3-.7 4.6-5.5 8.6-10.2 12.9';

document.body.classList.toggle('nav-classic', NAV_STYLE === 'classic');
$('#ttl').textContent = APP_NAME; $('#ctl').textContent = APP_NAME; document.title = APP_NAME[0].toUpperCase() + APP_NAME.slice(1);

/* ---------- state ---------- */
const S = { view: 'feed', session: null, me: null, profile: null, circle: { max_members: 30, owner: null }, memberCount: 0,
  posts: [], likes: [], comments: [], songs: [], users: {}, urls: {}, urlsAt: Date.now(), stories: [], views: [], messages: [], chatWith: null, draft: null, profileOf: null, q: '', peek: false, authMode: 'login', loaded: false };
const isOwner = () => S.me && S.circle.owner === S.me;
const nameOf = id => S.users[id] || 'friend';
const DAY = 864e5, live = t => Date.now() - new Date(t) < DAY;

/* ---------- season: open April 1 to August 31 ---------- */
const inSeason = (d = new Date()) => d.getMonth() >= 3 && d.getMonth() <= 7;
function season() {
  const now = new Date(), open = inSeason(now);
  $('#closed').classList.toggle('on', !open && !S.peek && !!S.profile);
  $('#peek').hidden = !isOwner();
  if (!open) { const y = now.getMonth() > 7 ? now.getFullYear() + 1 : now.getFullYear(), n = Math.round((new Date(y, 3, 1) - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 864e5);
    $('#cdays').textContent = n; $('#cwhen').textContent = (n === 1 ? 'day' : 'days') + ' until it opens again on April 1, ' + y; }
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
    sb.from('profiles').select('id,username'),
    loadStories(), loadMessages()
  ]);
  if (c.data) S.circle = c.data;
  S.memberCount = cnt.count ?? S.memberCount;
  S.posts = p.data || []; S.likes = l.data || []; S.comments = cm.data || []; S.songs = pl.data || [];
  (us.data || []).forEach(u => S.users[u.id] = u.username);
  if (Date.now() - S.urlsAt > 5 * 36e5) { S.urls = {}; S.urlsAt = Date.now(); }   // signed links last 6 hours
  await signStories();
  const need = S.posts.map(x => x.image_path).filter(x => !S.urls[x]);
  if (need.length) { const { data } = await sb.storage.from('photos').createSignedUrls(need, 60 * 60 * 6); (data || []).forEach(d => { if (d.signedUrl) S.urls[d.path] = d.signedUrl; }); }
  S.loaded = true; season(); render();
}
async function loadStories() {
  const [st, vw] = await Promise.all([
    sb.from('stories').select('id,user_id,image_path,caption,created_at').order('created_at').limit(500),
    sb.from('story_views').select('story_id,user_id').limit(10000)
  ]);
  if (st.data) { S.stories = st.data.filter(x => live(x.created_at)); tidyStories(st.data.filter(x => x.user_id === S.me && !live(x.created_at))); }
  if (vw.data) S.views = vw.data;
}
async function signStories() {
  const need = S.stories.map(x => x.image_path).filter(x => !S.urls[x]); if (!need.length) return;
  const { data } = await sb.storage.from('stories').createSignedUrls(need, 60 * 60 * 6); (data || []).forEach(d => { if (d.signedUrl) S.urls[d.path] = d.signedUrl; });
}
async function loadMessages() {
  const { data } = await sb.from('messages').select('id,sender_id,recipient_id,kind,body,image_path,created_at,read_at,opened_at').order('created_at', { ascending: false }).limit(1000);
  if (!data) return;
  S.messages = [...data.reverse(), ...S.messages.filter(m => m.pending)]; tidyPhotos();
}
/* old stories and opened photos are deleted for good by the person who sent them */
const tidied = new Set();
async function tidyStories(old) {
  old = old.filter(x => !tidied.has(x.id)); if (!old.length) return; old.forEach(x => tidied.add(x.id));
  const { error } = await sb.storage.from('stories').remove(old.map(x => x.image_path)); if (!error) await sb.from('stories').delete().in('id', old.map(x => x.id));
}
function tidyPhotos() {
  const done = S.messages.filter(m => m.sender_id === S.me && m.opened_at && Date.now() - new Date(m.opened_at) > 60000 && Date.now() - new Date(m.opened_at) < 30 * DAY && !tidied.has(m.id));
  if (done.length) { done.forEach(m => tidied.add(m.id)); sb.storage.from('direct').remove(done.map(m => m.image_path)); }
}
let msgT, stT;
const messagesSoon = () => { clearTimeout(msgT); msgT = setTimeout(async () => { await loadMessages(); render(); }, 150); };
const storiesSoon = () => { clearTimeout(stT); stT = setTimeout(async () => { await loadStories(); await signStories(); render(); }, 300); };
let reloadT; const reloadSoon = () => { clearTimeout(reloadT); reloadT = setTimeout(loadAll, 300); };
let channel;
function subscribe() {
  if (channel) return;
  channel = sb.channel('all');
  for (const t of ['posts', 'likes', 'comments', 'playlist']) channel.on('postgres_changes', { event: '*', schema: 'public', table: t }, reloadSoon);
  channel.on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, messagesSoon);
  channel.on('postgres_changes', { event: '*', schema: 'public', table: 'stories' }, storiesSoon);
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
/* ---------- stories row ---------- */
const storiesOf = u => S.stories.filter(x => x.user_id === u && live(x.created_at));
const seen = x => x.user_id === S.me || S.views.some(v => v.story_id === x.id && v.user_id === S.me);
function storyPeople() {   // friends with a story: unseen first, then the newest
  const last = u => storiesOf(u).at(-1).created_at;
  return [...new Set(S.stories.filter(x => live(x.created_at) && x.user_id !== S.me).map(x => x.user_id))].sort((a, b) => storiesOf(a).every(seen) - storiesOf(b).every(seen) || (last(a) < last(b) ? 1 : -1));
}
function storyRow() {
  const face = u => `<i style="background:${colorOf(u)}">${esc(nameOf(u)[0].toUpperCase())}</i>`, mine = storiesOf(S.me).length;
  return `<div class="me"><button ${mine ? `data-story="${esc(S.me)}" aria-label="Watch your story"` : 'data-addstory aria-label="Add to your story"'}><span class="ring ${mine ? 'seen' : 'none'}">${face(S.me)}</span>Your story</button><button class="plus" data-addstory aria-label="Add to your story">+</button></div>`
    + storyPeople().map(u => `<div><button data-story="${esc(u)}" aria-label="Watch ${esc(nameOf(u))}'s story"><span class="ring ${storiesOf(u).every(seen) ? 'seen' : ''}">${face(u)}</span>${esc(nameOf(u).slice(0, 9))}</button></div>`).join('');
}
function feedView() {
  return `<div class="stories">${storyRow()}</div>
  ${S.posts.map(postHtml).join('') || `<div class="empty"><h3>Nothing here yet</h3>Be the first to post a photo.<p><button class="btn" data-go="camera">Take a photo</button></p></div>`}`;
}
function exploreView() {
  const q = S.q.toLowerCase(), ps = S.posts.filter(p => !q || nameOf(p.user_id).includes(q) || p.caption.toLowerCase().includes(q));
  return `<div class="search"><input id="q" type="search" placeholder="Search friends and #tags" value="${esc(S.q)}"></div>
  <div class="grid">${ps.map(p => pic(S.urls[p.image_path], `data-open="${esc(p.id)}" tabindex="0" role="button" aria-label="Open post"`)).join('')}</div>${ps.length ? '' : '<div class="empty">Nothing found.</div>'}`;
}
function cameraView() {
  const d = S.draft;
  if (!d) return `<div class="empty"><h3>One filter. Summer '16.</h3>Every photo gets the same warm, faded 2016 look.<p><button class="btn" data-go="camera">Open the camera</button></p></div>`;
  return `<div class="cam-v">${pic(d.img)}<p class="note"><b style="color:#262626">Summer '16</b> filter applied</p>
   <div class="compose"><textarea id="cap" maxlength="500" placeholder="Write a caption… #tbt #2016">${esc(d.cap || '')}</textarea>
   <div style="display:flex;gap:10px;justify-content:space-between"><button class="btn grey" data-retakepost>Retake</button><button class="btn" id="share">Share</button></div></div></div>`;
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
  return circleHtml() + `<section class="prof">${avatar(uid, nameOf(uid))}<div class="stats"><div><b>${ps.length}</b><span>posts</span></div><div><b>${likes}</b><span>likes</span></div><div><b>2016</b><span>since</span></div></div><h2>${esc(nameOf(uid))}</h2>${uid !== S.me ? `<button class="btn msgbtn" data-chat="${esc(uid)}">Message</button>` : ''}</section>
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
/* ---------- direct ---------- */
const partner = m => m.sender_id === S.me ? m.recipient_id : m.sender_id;
const chatOf = u => S.messages.filter(m => partner(m) === u);
const unread = () => S.messages.filter(m => m.recipient_id === S.me && !m.read_at);
const CAMI = '<svg class="i" viewBox="0 0 24 24"><rect x="3" y="7" width="18" height="13" rx="3"/><path d="M8.5 7l1.2-2.5h4.6L15.5 7"/><circle cx="12" cy="13.5" r="3.6"/></svg>';
function snippet(m) {
  const mine = m.sender_id === S.me;
  if (m.kind === 'photo') return mine ? (m.opened_at ? 'Photo opened' : 'Photo sent') : (m.opened_at ? 'Photo opened' : 'New photo');
  return (mine ? 'You: ' : '') + m.body;
}
function directView() {
  const last = {}; for (const m of S.messages) last[partner(m)] = m;
  const ids = Object.keys(S.users).filter(u => u !== S.me).sort((a, b) => (last[b]?.created_at || '').localeCompare(last[a]?.created_at || '') || nameOf(a).localeCompare(nameOf(b)));
  if (!ids.length) return '<div class="empty"><h3>No friends here yet</h3>When friends join the circle, you can message them here.</div>';
  return `<div class="dm">${ids.map(u => { const m = last[u], n = chatOf(u).filter(x => x.recipient_id === S.me && !x.read_at).length;
    return `<div class="dm-row ${n ? 'new' : ''}"><button class="dm-open" data-chat="${esc(u)}">${avatar(u, nameOf(u))}<span class="dm-t"><b>${esc(nameOf(u))}</b><span>${m ? esc(snippet(m)) + ' · ' + ago(m.created_at) : 'Say hi'}</span></span>${n ? `<em aria-label="${n} new">${n}</em>` : ''}</button><button class="dm-cam" data-snapto="${esc(u)}" aria-label="Send ${esc(nameOf(u))} a photo">${CAMI}</button></div>`; }).join('')}</div>`;
}
function logHtml(u) {
  const ms = chatOf(u); let day = '';
  if (!ms.length) return `<div class="empty">${avatar(u, nameOf(u), 'av big')}<h3>${esc(nameOf(u))}</h3>Only the two of you can see this chat. Photos can be opened once.</div>`;
  const lastMine = ms.filter(m => m.sender_id === S.me).at(-1);
  return ms.map(m => { const mine = m.sender_id === S.me, d = new Date(m.created_at), dk = d.toDateString(), sep = dk !== day ? `<p class="day">${dk === new Date().toDateString() ? 'Today' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</p>` : ''; day = dk;
    const inner = m.kind === 'photo' ? (mine || m.opened_at ? `<span class="snap done">${CAMI}${m.opened_at ? 'Opened' : 'Photo sent'}</span>` : `<button class="snap" data-snapopen="${esc(m.id)}">${CAMI}Tap to view</button>`)
      : (m.kind === 'story_reply' ? `<small>${mine ? 'You replied to their story' : 'Replied to your story'}</small>` : '') + `<span class="bub">${esc(m.body)}</span>`;
    return `${sep}<div class="msg ${mine ? 'mine' : ''} ${m.pending ? 'pending' : ''}">${inner}${m === lastMine && !m.pending && m.kind !== 'photo' && m.read_at ? '<small>Seen</small>' : ''}</div>`; }).join('');
}
function chatView() {
  const u = S.chatWith;
  return `<div class="chat"><div class="log" id="log" data-with="${esc(u)}" aria-live="polite">${logHtml(u)}</div>
   <form class="say" id="sayForm"><button type="button" class="dm-cam" data-snapto="${esc(u)}" aria-label="Send a photo">${CAMI}</button><input id="say-${esc(u)}" name="say" maxlength="1000" placeholder="Write a message…" aria-label="Write a message" autocomplete="off" enterkeyhint="send"><button class="sendb">Send</button></form></div>`;
}
const toBottom = () => scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
async function markRead(u) {
  const ids = chatOf(u).filter(m => m.recipient_id === S.me && !m.read_at).map(m => m.id); if (!ids.length || document.hidden || !$('#cam').hidden || $('#closed').classList.contains('on')) return;
  const now = new Date().toISOString(); S.messages.forEach(m => { if (ids.includes(m.id)) m.read_at = now; }); badge();
  await sb.from('messages').update({ read_at: now }).in('id', ids);
}
function badge() { const n = new Set(unread().map(m => m.sender_id)).size, b = $('#dmBadge'); b.hidden = !n; b.textContent = n; $('#toDirect').setAttribute('aria-label', n ? `Messages, ${n} new` : 'Messages'); }
async function sendMessage(to, body, kind = 'text') {
  const m = { id: 'tmp-' + crypto.randomUUID(), sender_id: S.me, recipient_id: to, kind, body, created_at: new Date().toISOString(), pending: true };
  S.messages.push(m); render(); if (S.view === 'chat') toBottom();
  const { data, error } = await sb.from('messages').insert({ recipient_id: to, kind, body }).select('id,sender_id,recipient_id,kind,body,image_path,created_at,read_at,opened_at').single();
  S.messages = S.messages.filter(x => x !== m && x.id !== data?.id); if (data) S.messages.push(data);
  render(); return !error;
}
async function openSnap(id) {
  const m = S.messages.find(x => x.id === id); if (!m || m.busy) return; m.busy = true;
  try {
    const { data, error } = await sb.storage.from('direct').createSignedUrl(m.image_path, 60); if (error) throw error;
    const r = await fetch(data.signedUrl); if (!r.ok) throw new Error('photo ' + r.status);
    const url = URL.createObjectURL(await r.blob());
    showViewer({ user: m.sender_id, items: [{ url, caption: m.body, created_at: m.created_at }], snap: true, done: () => URL.revokeObjectURL(url) });
    m.opened_at = m.read_at = new Date().toISOString(); render();
    await sb.from('messages').update({ opened_at: m.opened_at }).eq('id', id);
  } catch (e) { console.error(e); toast("Couldn't open the photo. Try again."); } finally { m.busy = false; }
}

/* ---------- full-screen viewer for stories and photos ---------- */
const V = { on: false, held: false }, STAY = 5000;
const vPaused = () => V.held || !$('#sheet').hidden || document.hidden || document.activeElement?.id === 'vReply' || !V.ready;
function showViewer(o) {
  document.activeElement?.blur?.(); Object.assign(V, { on: true, held: false, i: 0, queue: [], ...o }); if (o.start) V.i = o.start;
  $('#viewer').hidden = false; document.body.classList.add('noscroll'); vShow(); cancelAnimationFrame(V.raf); V.last = performance.now(); V.raf = requestAnimationFrame(vTick);
}
function closeViewer() { if (!V.on) return; V.on = false; cancelAnimationFrame(V.raf); $('#viewer').hidden = true; $('#vImg').removeAttribute('src'); document.body.classList.remove('noscroll'); V.done?.(); V.done = null; render(); }
function vShow() {
  const it = V.items[V.i], own = !V.snap && V.user === S.me; V.t = 0; V.ready = false;
  $('#vBars').innerHTML = V.items.map((_, k) => `<i><b style="width:${k < V.i ? 100 : 0}%"></b></i>`).join('');
  $('#vWho').innerHTML = `${avatar(V.user, nameOf(V.user))}<b>${esc(nameOf(V.user))}</b><small>${ago(it.created_at)}</small>`;
  $('#vCap').textContent = it.caption || ''; $('#vCap').hidden = !it.caption;
  const im = $('#vImg'); im.onload = () => { V.ready = true; }; im.onerror = () => { if (V.on) { toast("Couldn't load this story"); vGo(1); } }; im.src = it.url || S.urls[it.image_path] || '';
  if (!im.getAttribute('src')) im.onerror();
  $('#vFoot').innerHTML = V.snap ? '<p>This photo can be opened once.</p>' : own ? `<button data-seenby>${seenCount(it)}</button><button data-delstory aria-label="Delete this story">Delete</button>`
    : `<form id="vForm"><input id="vReply" maxlength="1000" placeholder="Reply to ${esc(nameOf(V.user))}…" aria-label="Reply" autocomplete="off" enterkeyhint="send"><button>Send</button></form>`;
  if (!V.snap && !own && !seen(it)) { S.views.push({ story_id: it.id, user_id: S.me }); sb.from('story_views').insert({ story_id: it.id }).then(({ error }) => { if (error) console.warn('seen', error.message); }); }
}
const viewersOf = it => S.views.filter(v => v.story_id === it.id && v.user_id !== S.me).map(v => v.user_id);
const seenCount = it => { const n = viewersOf(it).length; return n ? `Seen by ${n}` : 'No views yet'; };
function vGo(d) {
  if (V.i + d >= 0 && V.i + d < V.items.length) { V.i += d; return vShow(); }
  if (d < 0) { V.t = 0; return; }
  while (V.queue.length) { const u = V.queue.shift(), items = storiesOf(u); if (items.length) { V.user = u; V.items = items; V.i = 0; return vShow(); } }
  closeViewer();
}
function vTick(t) {
  if (!V.on) return; const dt = Math.min(100, t - V.last); V.last = t; if (!vPaused()) V.t += dt;
  const b = $('#vBars').children[V.i]?.firstChild; if (b) b.style.width = Math.min(100, V.t / STAY * 100) + '%';
  V.raf = requestAnimationFrame(vTick); if (V.t >= STAY) { V.t = 0; vGo(1); }
}
function watch(u) {
  const items = storiesOf(u); if (!items.length) return render();
  if (u === S.me) loadStories().then(() => { const b = $('#vFoot [data-seenby]'); if (b && V.on) b.textContent = seenCount(V.items[V.i]); });
  const ppl = storyPeople(), k = ppl.indexOf(u), first = items.findIndex(x => !seen(x));
  showViewer({ user: u, items, start: Math.max(0, first), snap: false, done: null, queue: u === S.me ? [] : ppl.slice(k + 1).filter(p => !storiesOf(p).every(seen)) });
}
{
  const vw = $('#viewer'), tap = $('#vTap'); let downAt = 0;
  tap.addEventListener('pointerdown', () => { V.held = true; downAt = performance.now(); });
  for (const ev of ['pointercancel', 'pointerleave']) tap.addEventListener(ev, () => { V.held = false; });
  tap.addEventListener('pointerup', e => { if (!V.held) return; V.held = false; if (document.activeElement?.id === 'vReply') return document.activeElement.blur(); if (performance.now() - downAt < 300) vGo(e.clientX < tap.getBoundingClientRect().left + tap.clientWidth * .3 ? -1 : 1); });
  vw.addEventListener('click', e => {
    if (e.target.closest('#vX')) return closeViewer();
    const it = V.items?.[V.i];
    if (e.target.closest('[data-seenby]')) { const v = viewersOf(it); openSheet(`<h3>Seen by</h3>${v.map(u => `<div class="who">${avatar(u, nameOf(u))}<b>${esc(nameOf(u))}</b></div>`).join('') || '<p class="note">Nobody has watched this yet.</p>'}<button class="btn grey" data-close>Close</button>`); }
    if (e.target.closest('[data-delstory]')) openSheet(`<h3>Delete this story?</h3><p class="note">It disappears for everyone right away.</p><div class="row"><button class="btn grey" data-close>Keep</button><button class="btn danger" data-surestory="${esc(it.id)}">Delete</button></div>`);
  });
  vw.addEventListener('submit', async e => { e.preventDefault(); const i = $('#vReply'), v = i.value.trim(), to = V.user; if (!v) return; i.value = ''; i.blur(); toast(await sendMessage(to, v, 'story_reply') ? 'Reply sent' : "Couldn't send your reply"); });
  addEventListener('keydown', e => { if (!V.on || !$('#sheet').hidden || e.target.id === 'vReply') return; if (e.key === 'Escape') closeViewer(); if (e.key === 'ArrowRight') vGo(1); if (e.key === 'ArrowLeft') vGo(-1); });
}

/* ---------- taking and sending photos ---------- */
const jpeg = c => new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error('no image')), 'image/jpeg', .88));
const startCamera = (mode, to) => openCamera({ mode, toName: to && nameOf(to), toast, onUse: (what, canvas, caption) => useShot(what, canvas, caption, to) });
async function useShot(what, canvas, caption, to) {
  if (what === 'post') { S.draft = { canvas, img: canvas.toDataURL('image/jpeg', .8), cap: S.draft?.cap || '' }; closeCamera(); return go('camera'); }
  if (what === 'story') {
    const path = `${S.me}/${crypto.randomUUID()}.jpg`;
    try {
      const up = await sb.storage.from('stories').upload(path, await jpeg(canvas), { contentType: 'image/jpeg' }); if (up.error) throw up.error;
      const { error } = await sb.from('stories').insert({ image_path: path, caption: caption.slice(0, 120) }); if (error) { sb.storage.from('stories').remove([path]); throw error; }
      closeCamera(); toast('Added to your story'); go('feed'); storiesSoon();
    } catch (e) { console.error(e); toast(/row-level/.test(e?.message || '') && !inSeason() ? 'Stories open on April 1.' : "Couldn't add your story. Try again."); }
    return;
  }
  if (what === 'chat') { if (await sendPhotos([to], canvas, caption)) { closeCamera(); go('chat', { chatWith: to }); } return; }
  const ids = Object.keys(S.users).filter(u => u !== S.me).sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
  if (!ids.length) return toast('No friends in the circle yet');
  S.sending = { canvas, caption };
  openSheet(`<h3>Send to</h3><div class="pickers">${ids.map(u => `<label class="who">${avatar(u, nameOf(u))}<b>${esc(nameOf(u))}</b><input type="checkbox" value="${esc(u)}"></label>`).join('')}</div><button class="btn" data-sendto>Send</button><button class="btn grey" data-close>Cancel</button>`);
}
async function sendPhotos(ids, canvas, caption) {
  const failed = [];
  try {
    const blob = await jpeg(canvas);
    await Promise.all(ids.map(async to => {
      const path = `${S.me}/${to}/${crypto.randomUUID()}.jpg`, up = await sb.storage.from('direct').upload(path, blob, { contentType: 'image/jpeg' });
      const { error } = up.error ? up : await sb.from('messages').insert({ recipient_id: to, kind: 'photo', image_path: path, body: (caption || '').slice(0, 1000) });
      if (error) { console.error(error); failed.push(to); if (!up.error) sb.storage.from('direct').remove([path]); }
    }));
  } catch (e) { console.error(e); failed.push(...ids); }
  toast(failed.length ? `Couldn't send to ${failed.map(nameOf).join(', ')}. Try again.` : 'Photo sent'); messagesSoon();
  return !failed.length;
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

const VIEWS = { feed: feedView, explore: exploreView, camera: cameraView, activity: activityView, profile: profileView, single: singleView, direct: directView, chat: chatView, playlist: playlistView, auth: authView };
let lastHtml = '';
function render() {
  const signedIn = !!S.profile, view = signedIn ? S.view : 'auth';
  $('#nav').hidden = !signedIn || view === 'chat'; $('#toPlaylist').hidden = $('#toDirect').hidden = !signedIn || view === 'chat'; badge();
  $('#ttl').textContent = signedIn && view === 'chat' ? nameOf(S.chatWith) : signedIn && view === 'direct' ? 'direct' : APP_NAME; $('#ttl').classList.toggle('plain', signedIn && view === 'chat');
  const log = $('#log');
  if (view === 'chat' && log?.dataset.with === S.chatWith) {   // keep the text field and keyboard alone, refresh only the messages
    const h = logHtml(S.chatWith), end = innerHeight + scrollY > document.documentElement.scrollHeight - 120;
    if (h !== S.logHtml) { log.innerHTML = S.logHtml = h; if (end) toBottom(); } $('#back').style.display = 'grid'; markRead(S.chatWith); return;
  }
  const f = document.activeElement, fid = f?.id, caret = f?.selectionStart, postId = f?.closest?.('.post')?.dataset.id, cval = f?.name === 'c' ? f.value : null;
  const keep = {}; document.querySelectorAll('#view input[id],#view textarea[id]').forEach(e => keep[e.id] = e.value);
  const html = VIEWS[view]();
  if (html !== lastHtml) {
    lastHtml = html; $('#view').innerHTML = html;
    for (const [id, v] of Object.entries(keep)) { const e = document.getElementById(id); if (e && !e.value && v) e.value = v; }
    if (fid) { const e = document.getElementById(fid); if (e) { e.focus(); try { e.setSelectionRange(caret, caret); } catch {} } }
    if (cval !== null && postId) { const i = document.querySelector(`.post[data-id="${CSS.escape(postId)}"] input[name=c]`); if (i) { i.value = cval; i.focus(); } }
  }
  if (view === 'chat') { S.logHtml = logHtml(S.chatWith); markRead(S.chatWith); }
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.v === S.view || (S.view === 'single' && b.dataset.v === 'explore')));
  $('#back').style.display = signedIn && (['single', 'playlist', 'direct', 'chat'].includes(S.view) || (S.view === 'profile' && S.profileOf && S.profileOf !== S.me)) ? 'grid' : 'none';
}
const go = (v, extra = {}) => { if (v === 'camera' && !S.draft) return startCamera('post');
  if (v !== S.view) S.prev = S.view; Object.assign(S, { view: v, profileOf: null }, extra); render(); v === 'chat' ? toBottom() : scrollTo({ top: 0, behavior: 'instant' }); };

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
  const story = e.target.closest('[data-surestory]'), sendto = e.target.closest('[data-sendto]');
  if (story) { story.disabled = true; const x = S.stories.find(y => y.id === story.dataset.surestory);
    const { error } = await sb.from('stories').delete().eq('id', story.dataset.surestory);
    if (error) { toast("Couldn't delete the story"); story.disabled = false; return; }
    if (x) sb.storage.from('stories').remove([x.image_path]);
    S.stories = S.stories.filter(y => y !== x); closeSheet(); closeViewer(); toast('Story deleted'); }
  if (sendto) { const ids = [...$('#sheetIn').querySelectorAll('input:checked')].map(i => i.value); if (!ids.length) return toast('Pick at least one friend');
    sendto.disabled = true; sendto.textContent = 'Sending…'; if (await sendPhotos(ids, S.sending.canvas, S.sending.caption)) { S.sending = null; closeSheet(); closeCamera(); } else { sendto.disabled = false; sendto.textContent = 'Send'; } }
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
  } catch (e) { console.error(e); toast(/row-level/.test(e?.message || '') && !inSeason() ? 'Posting opens on April 1.' : "Couldn't share the photo. Try again."); b.disabled = false; b.textContent = 'Share'; }
}

/* ---------- events ---------- */
$('#nav').addEventListener('click', e => { const b = e.target.closest('button'); if (b) go(b.dataset.v); });
$('#toPlaylist').onclick = () => go('playlist');
$('#toDirect').onclick = () => go('direct');
$('#back').onclick = () => S.view === 'chat' ? go('direct') : S.view === 'direct' ? go('feed') : go(S.prev && S.prev !== S.view ? S.prev : 'feed');
const onPick = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try { await usePhoto(f); } catch { toast("That file isn't a photo we can open"); } };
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
  if (t.closest('[data-retakepost]')) return startCamera('post');
  if (t.closest('[data-addstory]')) return startCamera('story');
  const st = t.closest('[data-story]'); if (st) return watch(st.dataset.story);
  const ch = t.closest('[data-chat]'); if (ch) return go('chat', { chatWith: ch.dataset.chat });
  const sn = t.closest('[data-snapto]'); if (sn) return startCamera('chat', sn.dataset.snapto);
  const so = t.closest('[data-snapopen]'); if (so) return openSnap(so.dataset.snapopen);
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
  if (f.id === 'sayForm') { const i = f.elements.say, v = i.value.trim(), to = S.chatWith; if (!v) return; i.value = ''; i.focus();
    if (!await sendMessage(to, v)) { toast("Couldn't send. Try again."); if (S.view === 'chat' && S.chatWith === to && !i.value) i.value = v; } return; }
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
  if (!S.me) { closeViewer(); if (cameraOpen()) closeCamera(); Object.assign(S, { profile: null, view: 'feed', stories: [], views: [], messages: [], posts: [], draft: null, chatWith: null }); S.authMode = 'login'; season(); return render(); }
  const { data } = await sb.from('profiles').select('id,username').eq('id', S.me).maybeSingle();
  S.profile = data; if (!data) { S.authMode = 'join'; return render(); }
  S.users[data.id] = data.username; subscribe(); await loadAll();
}
sb.auth.onAuthStateChange((_ev, session) => { const was = S.session?.user?.id; S.session = session; if (session?.user?.id !== was) setTimeout(afterSignIn, 0); });
const { data: { session } } = await sb.auth.getSession(); S.session = session; await afterSignIn();
season();
addEventListener('visibilitychange', () => { if (!document.hidden && S.profile) loadAll(); });

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

// keep the message box above the phone's keyboard
if (window.visualViewport) { const kb = () => document.documentElement.style.setProperty('--kb', Math.max(0, innerHeight - visualViewport.height - visualViewport.offsetTop) + 'px'); visualViewport.addEventListener('resize', kb); visualViewport.addEventListener('scroll', kb); }
