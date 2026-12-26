// Kotatsu Club: the whole site's behaviour.
// Data lives in Supabase (see supabase/schema.sql); anime facts come from AniList.
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.2/+esm';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const okHttps = s => /^https:\/\/[^\s"'<>]+$/.test(String(s || ''));
const keyOk = k => /^[A-Za-z0-9-]{1,40}$/.test(String(k));
const ms = t => new Date(t).getTime();
// Lean mode: while the club is small, Membership, supporters, polls, ideas, badges, member uploads and extra chat rooms are hidden (data is kept). Remove class="lean" from <body> to bring them back.
const LEAN = document.body.classList.contains('lean');

// AniList: straight from the browser, or through the club's own relay when that is blocked
let alDirectBad = false;
async function al(query, variables = {}){
  const opts = { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ query, variables }) };
  if (!alDirectBad) {
    try { const r = await fetch('https://graphql.anilist.co', opts); if (r.ok) { const j = await r.json(); if (j?.data) return j.data; } else if (r.status !== 404) alDirectBad = true; } catch { alDirectBad = true; }
  }
  const base = window.KC_CONFIG?.supabaseUrl;
  if (!/^https:\/\//.test(base || '')) return null;
  try { const r = await fetch(base + '/functions/v1/anilist', opts); if (r.ok) return (await r.json())?.data || null; } catch {}
  return null;
}
// Cover pictures: if AniList's picture server is blocked, try an image relay, then show a coloured tile
document.addEventListener('error', e => {
  const im = e.target; if (!(im instanceof HTMLImageElement)) return;
  const src = im.getAttribute('src') || '';
  if (!im.dataset.retry && /^https:\/\/s4\.anilist\.co\//.test(src)) { im.dataset.retry = '1'; im.src = 'https://wsrv.nl/?url=' + encodeURIComponent(src); return; }
  if (im.dataset.retry !== '2') { im.dataset.retry = '2'; im.removeAttribute('src'); im.classList.add('noimg'); }
}, true);

const ROOMS = [
  { id: 'general', name: 'general', topic: 'Hang out, say hi, plan watch parties.' },
  { id: 'seasonal', name: 'this-season', topic: 'Weekly episodes as they air. Keep spoilers to the newest episode.' },
  { id: 'recs', name: 'recommendations', topic: 'Ask for a show, give a show. Tell people why.' },
  { id: 'spoilers', name: 'spoilers', topic: 'Anything goes here. Name the show and episode first.' },
  { id: 'members', name: 'members', topic: 'For club members. Thanks for keeping the kotatsu warm!' }
].filter(r => !LEAN || r.id === 'general');
// A conversation starter for #general, a new one every day
const QOTD = ['What was the first anime you ever loved?', 'Which opening song lives in your head rent free?', 'Sub or dub, and why?', 'Which anime would you show someone who has never watched one?', 'Best anime food you wish you could eat?', 'Which side character deserves their own show?', 'What are you watching this week?', 'Which anime made you cry the most?', 'Best fight scene you have ever seen?', 'Which anime world would you live in?', 'Underrated show everyone should try?', 'What is your comfort rewatch?', 'Manga first or anime first?', 'Which villain was actually right?', 'Best anime of this season so far?', 'Which ending hurt the most?', 'Pick a show for the next Friday party and sell it in one line.', 'What genre do you never watch, and should we change your mind?', 'Which anime has the best soundtrack?', 'Your top three of all time, go!', 'Which studio never misses for you?', 'What anime got you through a hard time?', 'Short series or long series?', 'Which isekai is actually worth it?', 'Best movie-length anime?', 'Which character would be your best friend?', 'What show did you drop and then come back to?', 'Which anime has the coziest vibe?'];
const qotd = () => QOTD[Math.floor((Date.now() - new Date().getTimezoneOffset() * 6e4) / 864e5) % QOTD.length];
const PAL = ['#FF7A90', '#7CC7FF', '#FFC56B', '#9BE38F', '#C9A3FF'], PALN = ['Sakura', 'Sky', 'Sunset', 'Matcha', 'Lavender'];
const PAL2 = ['#F5C542', '#FF9EC7', '#6EE7C8', '#B9E6FF'], PAL2N = ['Gold', 'Rose', 'Mint', 'Ice'];
const REACTS = ['😂', '😭', '🔥', '😱', '❤️'];
const CHIP = '<span class="chip"><svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" fill="currentColor"/></svg>Supporter</span>';
const hash = s => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
const col = s => PAL[hash(s) % PAL.length];

// The club's own featured videos (files in video/). Empty for now: only member uploads.
const SHOWS = [];

// ---------- state ----------
const S = {
  me: null, email: '', owner: false, banned: false,
  roles: {}, profiles: {}, msgs: {}, anime: [], likes: [], videos: [], vlikes: [], vcomments: [],
  events: [], rsvps: [], reports: [], claims: [], payLink: '', mediaBase: '', subs: {}, subLink: '', portalLink: '',
  eps: [], ulist: [], polls: [], pvotes: [], wvotes: [], sugs: [], svotes: [], replyTo: null,
  room: 'general', peers: [], roomCount: {}, profFilled: false, loaded: false
};
const TV = { show: 0, part: 0, key: null };
let sb = null, lobby = null, curView = '';
let seen = {}; try { seen = JSON.parse(localStorage.getItem('kc-seen') || '{}') || {}; } catch {}

const prof = id => S.profiles[id] || {};
const isSup = id => !!S.roles[id]?.supporter;
const isCreator = id => { const r = S.subs[id]; return !!r && ['active', 'trialing', 'past_due'].includes(r.status) && (!r.current_period_end || ms(r.current_period_end) > Date.now() - 3 * 864e5); };
const canUpload = () => !!S.me && (S.owner || isCreator(S.me));
const isMem = id => !!id && (!!S.roles[id]?.admin || isCreator(id)); // members' room, double vote, perks
const perks = id => isSup(id) || isMem(id);
const CCHIP = '<span class="chip creator">Member</span>';
const nameOf = id => prof(id).nick || (id === S.me ? 'You' : 'Fan');
const colOf = id => { const c = prof(id).color; return (PAL.includes(c) || (perks(id) && PAL2.includes(c))) ? c : col(id); };
const setStatus = t => { $('status').textContent = t || ''; };
// Dates are always in English, like the rest of the site: "Fri 25 Dec, 20:00"
const fmtDate = (t, tz) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: tz }).formatToParts(new Date(t)).map(x => [x.type, x.value])); return `${p.weekday} ${p.day} ${p.month}, ${p.hour}:${p.minute}`; };
const fmtTime = t => { const d = new Date(t), today = new Date().toDateString() === d.toDateString(); return (today ? '' : d.toLocaleDateString('en-GB', { month: 'short', day: 'numeric' }) + ' ') + d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); };
const needSignIn = what => { if (S.me) return false; setStatus(`Sign in to ${what}.`); openAuth('in'); return true; };

function fail(err){
  const m = String(err?.message || err || '');
  if (/Slow down/i.test(m)) setStatus('Slow down a little: one message every couple of seconds.');
  else if (err?.code === '23505') setStatus('That is already there.');
  else if (err?.code === '42501' || /row-level security/i.test(m)) setStatus(S.banned ? 'Your account can’t post right now. Contact the owner.' : 'You aren’t allowed to do that.');
  else if (/fetch|network/i.test(m)) setStatus('Can’t reach the club right now. Check your connection and try again.');
  else setStatus('That didn’t work. Try again in a moment.');
  console.warn(err);
}

// ---------- views / routing ----------
const VIEWS = ['watch', 'chat', 'shelf', 'club', 'membership', 'me', 'owner'];
const ALIAS = { theater: 'watch', talk: 'chat', members: 'me', support: 'membership', join: 'membership', rules: 'me', top: 'watch', manga: 'watch' };
function showView(v){
  if (!VIEWS.includes(v) || (v === 'owner' && !S.owner) || (LEAN && v === 'membership')) v = 'watch';
  curView = v;
  for (const el of document.querySelectorAll('[data-view]')) el.hidden = el.dataset.view !== v;
  for (const a of document.querySelectorAll('[data-tab]')) { if (a.dataset.tab === v) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); }
  if (v === 'chat') { drawMsgs.stick = true; drawMsgs(); }
  if (v === 'club' && S.loaded) drawClub();
  drawTabs();
  scrollTo(0, 0);
}
function route(){
  const h = decodeURIComponent(location.hash.slice(1));
  const m = /^watch-([A-Za-z0-9-]{1,40})$/.exec(h);
  if (m) { showView('watch'); watchKey(m[1]); return; }
  const pm = /^party-([0-9a-f-]{36})$/.exec(h);
  if (pm) { showView('watch'); if (S.loaded) openEvent(pm[1]); else S.wantParty = pm[1]; return; }
  const hs = /^(support|rules)$/.test(h) ? h : h === 'manga' ? 'clubManga' : '';
  showView(ALIAS[h] || h || 'watch');
  if (hs) $(hs)?.scrollIntoView();
}
addEventListener('hashchange', route);

// ---------- chat ----------
// Automatic "Watch party" posts disappear from chat once that party is over or cancelled
const partyPost = /^🎉 Watch party: .*Join on the Watch tab!$/su;
const stale = m => S.loaded && partyPost.test(m.body || '') && !S.events.some(ev => ev.user_id === m.user_id && evStart(ev) + 3 * 3600e3 > Date.now() && m.body.startsWith('🎉 Watch party: ' + ev.title));
function unread(r){ const l = S.msgs[r]; if (!l) return 0; const t = seen[r] || 0; return t ? l.filter(m => ms(m.created_at) > t && m.user_id !== S.me && !stale(m)).length : 0; }
function markSeen(){
  const l = S.msgs[S.room]; if (!l || curView !== 'chat') return;
  const last = l.length ? ms(l[l.length - 1].created_at) : Date.now();
  if ((seen[S.room] || 0) < last) { seen[S.room] = last; try { localStorage.setItem('kc-seen', JSON.stringify(seen)); } catch {} }
}
function drawTabs(){
  const tot = ROOMS.reduce((n, r) => n + (curView === 'chat' && r.id === S.room ? 0 : unread(r.id)), 0);
  $('chatBadge').hidden = !tot; $('chatBadge').textContent = tot > 99 ? '99+' : tot;
  $('tabs').innerHTML = ROOMS.map(r => { const u = r.id === S.room ? 0 : unread(r.id); return `<button type="button" role="tab" data-room="${r.id}" aria-selected="${r.id === S.room}">${r.id === 'members' ? '★' : '#'} ${r.name}${u ? `<span class="unread" aria-label="${u} new">${u > 99 ? '99+' : u}</span>` : ''}${S.roomCount[r.id] ? ` · ${S.roomCount[r.id]}` : ''}</button>`; }).join('');
  const r = ROOMS.find(x => x.id === S.room);
  $('topic').innerHTML = esc(r.topic) + (r.id === 'general' ? `<span class="qotd"><b>Question of the day:</b> ${esc(qotd())} <button class="rep" type="button" id="qAns">Answer it</button></span>` : '');
  const locked = r.id === 'members' && !isMem(S.me);
  $('msg').placeholder = !S.me ? 'Sign in to chat' : locked ? 'Only members can post here' : 'Message #' + r.name;
}
function drawMsgs(){
  const box = $('msgs'), list = S.msgs[S.room];
  const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
  if (S.room === 'members' && !isMem(S.me)) { box.innerHTML = '<li class="empty lockroom"><b>★ #members is for club members</b><span>Members get this room, a badge, extra colours and a double vote on the Friday show, for €2/month.</span><a class="btn sm" href="#membership">See membership</a></li>'; return; }
  if (!list) { box.innerHTML = `<li class="empty">${sb ? 'Loading the chat…' : 'The chat isn’t connected yet.'}</li>`; return; }
  markSeen();
  const shown = list.filter(m => !stale(m));
  if (!shown.length) { box.innerHTML = '<li class="empty">No messages yet. Say hi and start the conversation.</li>'; return; }
  box.innerHTML = shown.map(m => {
    const host = m.is_host, n = host ? 'Kotatsu Host' : nameOf(m.user_id), c = host ? '#FFD66B' : colOf(m.user_id);
    const canDel = S.me && (m.user_id === S.me || S.owner);
    const mine = mentionsMe(m) || (m.reply_to && Object.values(S.msgs).flat().some(x => x.id === m.reply_to && x.user_id === S.me && m.user_id !== S.me));
    return `<li${mine ? ' class="tome"' : ''}><div class="av" aria-hidden="true" style="background:${c}">${esc(n[0].toUpperCase())}</div><div style="flex:1;min-width:0"><div class="who">${host ? `<b>${esc(n)}</b>` : `<button class="nm" type="button" data-prof="${esc(m.user_id)}">${esc(n)}</button>${isSup(m.user_id) ? CHIP : ''}${isCreator(m.user_id) ? CCHIP : ''}`}<time datetime="${esc(m.created_at)}">${esc(fmtTime(m.created_at))}</time>${S.me && !S.banned ? `<button class="rep" type="button" data-reply="${esc(m.id)}">Reply</button>` : ''}${canDel ? `<button class="del" type="button" data-del="${esc(m.id)}" aria-label="Delete message">Delete</button>` : ''}${S.me && m.user_id !== S.me && !host ? `<button class="rep" type="button" data-report="message:${esc(m.id)}" data-what="${esc('Message: ' + m.body.slice(0, 80))}">Report</button>` : ''}</div>${quoteHtml(m)}${m.spoiler ? `<details class="sp"><summary>Spoiler, tap to show</summary><p class="txt">${bodyHtml(m.body)}</p></details>` : `<p class="txt">${bodyHtml(m.body)}</p>`}${m.video_key && keyOk(m.video_key) ? `<button class="watchbtn" type="button" data-watch="${esc(m.video_key)}">▶ Watch now</button>` : ''}</div></li>`;
  }).join('');
  if (atBottom || drawMsgs.stick) { box.scrollTop = box.scrollHeight; drawMsgs.stick = false; }
}
async function loadRoom(r){
  const { data, error } = await sb.from('messages').select('*').eq('room', r).order('created_at', { ascending: false }).limit(200);
  if (error) return fail(error);
  S.msgs[r] = data.reverse();
  if (r === S.room) drawMsgs(); drawTabs();
}
function onMessage(p){
  if (p.eventType === 'INSERT') {
    const m = p.new, l = S.msgs[m.room]; if (!l) return;
    if (!l.some(x => x.id === m.id)) { l.push(m); if (l.length > 300) l.shift(); }
    if (m.room === S.room) drawMsgs(); drawTabs();
  } else if (p.eventType === 'DELETE') {
    for (const r of ROOMS) { const l = S.msgs[r.id]; if (l) S.msgs[r.id] = l.filter(x => x.id !== p.old.id); }
    drawMsgs(); drawTabs();
  }
}
async function post(room, body, extra = {}){
  const { error } = await sb.from('messages').insert({ room, body: body.slice(0, 1000), user_id: S.me, ...extra });
  if (error) throw error;
  loadRoom(room);
}
$('tabs').addEventListener('click', e => { const b = e.target.closest('[data-room]'); if (!b) return; S.room = b.dataset.room; drawTabs(); drawMsgs.stick = true; drawMsgs(); track(); });
$('tabs').addEventListener('keydown', e => {
  if (!/Arrow(Left|Right)/.test(e.key)) return;
  const i = ROOMS.findIndex(r => r.id === S.room), n = (i + (e.key === 'ArrowRight' ? 1 : -1) + ROOMS.length) % ROOMS.length;
  S.room = ROOMS[n].id; drawTabs(); drawMsgs.stick = true; drawMsgs(); track(); $('tabs').querySelector(`[data-room="${S.room}"]`).focus();
});
$('sendForm').addEventListener('submit', async e => {
  e.preventDefault();
  const text = $('msg').value.trim(); if (!text) return;
  if (!sb) return setStatus('The chat isn’t connected yet.');
  if (needSignIn('chat')) return;
  if (S.room === 'members' && !isMem(S.me)) return setStatus('Only members can post in #members.');
  if (text === S.lastText && Date.now() - (S.lastSent || 0) < 30000) return setStatus('You just sent that.');
  const spoiler = $('spoil').checked;
  $('msg').value = ''; $('spoil').checked = false; drawMsgs.stick = true;
  const extra = { ...(spoiler ? { spoiler: true } : {}), ...(S.replyTo ? { reply_to: S.replyTo } : {}) };
  try { await post(S.room, text, extra); S.lastText = text; S.lastSent = Date.now(); S.replyTo = null; drawReplyBar(); setStatus(''); }
  catch (err) { $('msg').value = text; fail(err); }
});
$('topic').addEventListener('click', e => { if (e.target.id !== 'qAns') return; if (needSignIn('answer')) return; $('msg').placeholder = 'Your answer to today’s question'; $('msg').focus(); });
$('msgs').addEventListener('click', async e => {
  const b = e.target.closest('[data-del]'); if (!b || !sb) return;
  const { error } = await sb.from('messages').delete().eq('id', +b.dataset.del);
  if (error) fail(error);
});

// ---------- library (shelf) ----------
function aniLine(a){
  const bits = [];
  if (Number.isFinite(a.score)) bits.push(`★ ${(a.score / 10).toFixed(1)}`);
  if (Number.isFinite(a.episodes)) bits.push(`${a.episodes} eps`);
  if (Number.isFinite(a.year)) bits.push(String(a.year));
  const link = Number.isInteger(a.anilist_id) ? ` · <a href="https://anilist.co/anime/${a.anilist_id}" target="_blank" rel="noopener">AniList</a>` : '';
  return bits.length || link ? `<span class="ani">${esc(bits.join(' · '))}${link}</span>` : '';
}
const coverOk = u => /^https:\/\/s4\.anilist\.co\/[^\s"'<>()]+$/.test(String(u || ''));
const ST = { Watching: 'w', Finished: 'f', 'Want to watch': 't' };
function shelfRows(){
  const count = {}, mine = new Set();
  for (const l of S.likes) { count[l.anime_id] = (count[l.anime_id] || 0) + 1; if (l.user_id === S.me) mine.add(l.anime_id); }
  return S.anime.map(a => ({ ...a, n: count[a.id] || 0, liked: mine.has(a.id), at: ms(a.created_at) }));
}
function drawShelf(){
  const all = shelfRows();
  const q = $('sq').value.trim().toLowerCase(), g = $('sg').value, st = $('sst').value, sort = $('ss').value;
  $('nAnime').textContent = all.length;
  const rows = all.filter(a => (!q || a.title.toLowerCase().includes(q)) && (!g || a.genre === g) && (!st || a.status === st))
    .sort((x, y) => sort === 'new' ? y.at - x.at : sort === 'az' ? x.title.localeCompare(y.title) : sort === 'score' ? ((y.score ?? -1) - (x.score ?? -1) || y.n - x.n) : (y.n - x.n || y.at - x.at));
  S.shelfRows = rows;
  if (!S.loaded) { $('list').innerHTML = `<li class="empty">${sb ? 'Loading the library…' : 'The library isn’t connected yet.'}</li>`; return; }
  if (all.length && !rows.length) { $('list').innerHTML = '<li class="empty">Nothing in the library matches that.</li>'; return; }
  if (!rows.length) { $('list').innerHTML = '<li class="empty">The library is empty. Press “＋ Add anime” and put the first one on the shelf.</li>'; return; }
  $('list').innerHTML = rows.map(a => `<li data-row="${esc(a.id)}"${a.id === S.picked ? ' class="pick"' : ''}><button class="tile" type="button" data-open="${esc(a.id)}"><span class="cv">${coverOk(a.cover_url) ? `<img alt="" src="${esc(a.cover_url)}" loading="lazy">` : `<span class="ph" aria-hidden="true" style="background:${col(a.title)}">${esc(a.title[0].toUpperCase())}</span>`}${Number.isFinite(a.score) ? `<span class="sc">★ ${(a.score / 10).toFixed(1)}</span>` : ''}</span><b>${esc(a.title)}</b><small>♥ ${a.n}${a.liked ? ' · you liked it' : ''}</small></button></li>`).join('');
  if ($('adlg').open && S.openId) drawDetail(S.openId);
}
const OFF = {};
function detailOfficial(a){
  const id = a.anilist_id; if (!Number.isInteger(id)) return '';
  if (OFF[id] === undefined) {
    OFF[id] = null;
    al('query($id:Int){Media(id:$id){externalLinks{site url type language}}}', { id }).then(d => { OFF[id] = d?.Media?.externalLinks || []; if ($('adlg').open && S.openId) drawDetail(S.openId); });
    return '<span class="note">Looking up official sites…</span>';
  }
  return OFF[id] ? (officialLinks({ externalLinks: OFF[id] }) || '<span class="note">AniList lists no official streaming site for this one.</span>') : '';
}
function drawDetail(id){
  const a = shelfRows().find(x => x.id === id); if (!a) { $('adlg').close(); return; }
  const t = encodeURIComponent(a.title), mineRow = S.me && (a.user_id === S.me || S.owner);
  $('abody').innerHTML = `<div class="adet">${coverOk(a.cover_url) ? `<img alt="${esc(a.title)} cover" src="${esc(a.cover_url)}">` : `<div class="ph" aria-hidden="true" style="background:${col(a.title)}">${esc(a.title[0].toUpperCase())}</div>`}<div class="info"><h3>${esc(a.title)}</h3>${aniLine(a)}${a.why ? `<span class="why">“${esc(a.why)}”</span>` : ''}<span class="note">${esc(a.genre)} · ${esc(a.status)} · added by <button class="nm" type="button" data-prof="${esc(a.user_id)}" style="font-size:inherit">${esc(nameOf(a.user_id))}</button></span>${detailOfficial(a)}${watchLinks(t)}${listBlock(a)}${epBlock(a.anilist_id, a.title)}<div class="acts"><button class="like" type="button" data-like="${esc(a.id)}" aria-pressed="${a.liked}" aria-label="${a.liked ? 'Unlike' : 'Like'} ${esc(a.title)}"><svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" fill="${a.liked ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>${a.n}</button>${mineRow ? `<button class="del" type="button" data-rm="${esc(a.id)}">Remove from library</button>` : S.me ? `<button class="rep" type="button" data-report="anime:${esc(a.id)}" data-what="${esc('Library entry: ' + a.title)}">Report</button>` : ''}</div></div></div>`;
}
for (const id of ['sq', 'sg', 'ss', 'sst']) $(id).addEventListener('input', drawShelf);
$('list').addEventListener('click', e => {
  const b = e.target.closest('[data-open]'); if (!b) return;
  S.openId = b.dataset.open; drawDetail(S.openId);
  try { $('adlg').showModal(); } catch { $('adlg').setAttribute('open', ''); }
});
$('aclose').addEventListener('click', () => $('adlg').close());
$('adlg').addEventListener('click', e => { if (e.target === $('adlg')) $('adlg').close(); });
$('adlg').addEventListener('click', async e => {
  const b = e.target.closest('[data-like],[data-rm]'); if (!b || !sb) return;
  if (needSignIn('like anime')) return;
  b.disabled = true;
  try {
    let r;
    if (b.dataset.rm) r = await sb.from('anime').delete().eq('id', b.dataset.rm);
    else if (b.getAttribute('aria-pressed') === 'true') r = await sb.from('likes').delete().match({ anime_id: b.dataset.like, user_id: S.me });
    else r = await sb.from('likes').insert({ anime_id: b.dataset.like, user_id: S.me });
    if (r.error) throw r.error;
    if (b.dataset.rm) $('adlg').close();
    await refresh(b.dataset.rm ? 'anime' : 'likes');
  } catch (err) { fail(err); } finally { b.disabled = false; }
});

// adding: live AniList search with covers
const GENRES = ['Action', 'Fantasy', 'Romance', 'Slice of life', 'Sci-fi', 'Comedy', 'Horror', 'Sports', 'Mystery'];
const pickGenre = gs => { for (const g of gs || []) { const m = GENRES.find(x => x.toLowerCase() === String(g).toLowerCase()); if (m) return m; } return null; };
const toEntry = m => ({
  anilist_id: Number.isInteger(m.id) ? m.id : null,
  title: String(m.title?.english || m.title?.romaji || '').slice(0, 120),
  cover_url: coverOk(m.coverImage?.extraLarge) ? m.coverImage.extraLarge : coverOk(m.coverImage?.large) ? m.coverImage.large : null,
  score: Number.isInteger(m.averageScore) ? m.averageScore : null,
  episodes: Number.isInteger(m.episodes) ? m.episodes : null,
  year: Number.isInteger(m.seasonYear) ? m.seasonYear : null,
  genre: pickGenre(m.genres)
});
async function anilistSearch(q, n = 12){
  const query = 'query($q:String,$n:Int){Page(perPage:$n){media(search:$q,type:ANIME,isAdult:false,genre_not_in:["Ecchi","Hentai"],tagCategory_not_in:["Sexual Content"],tag_not_in:["Nudity","Large Breasts"],sort:SEARCH_MATCH){id title{english romaji} coverImage{extraLarge large} averageScore episodes seasonYear genres}}}';
  try {
    return ((await al(query, { q, n }))?.Page?.media || []).map(toEntry).filter(x => x.title);
  } catch { return []; }
}
let searchT = null, results = [], chosen = null;
function drawResults(){
  $('aresults').innerHTML = results.map((r, i) => `<li><button type="button" data-pick="${i}" aria-pressed="${chosen === r}">${r.cover_url ? `<img alt="" src="${esc(r.cover_url)}" loading="lazy">` : `<span class="ph" style="display:grid;place-items:center;aspect-ratio:2/3;border-radius:14px;background:${col(r.title)};color:var(--bg);font:28px 'Dela Gothic One',sans-serif">${esc(r.title[0].toUpperCase())}</span>`}<b>${esc(r.title)}${r.year ? ` (${r.year})` : ''}</b></button></li>`).join('');
  $('addBtn').textContent = chosen ? `Add ${chosen.title.length > 28 ? chosen.title.slice(0, 26) + '…' : chosen.title}` : 'Add to the library';
}
$('atitle').addEventListener('input', () => {
  clearTimeout(searchT); chosen = null;
  const q = $('atitle').value.trim();
  if (q.length < 2) { results = []; drawResults(); return; }
  searchT = setTimeout(async () => { const r = await anilistSearch(q); if ($('atitle').value.trim() === q) { results = r; drawResults(); } }, 350);
});
$('aresults').addEventListener('click', e => {
  const b = e.target.closest('[data-pick]'); if (!b) return;
  chosen = results[+b.dataset.pick]; if (chosen?.genre) $('agenre').value = chosen.genre;
  drawResults();
});
$('addOpen').addEventListener('click', () => { $('addMore').open = true; $('addMore').scrollIntoView({ behavior: 'smooth', block: 'start' }); setTimeout(() => $('atitle').focus(), 300); });
$('addForm').addEventListener('submit', async e => {
  e.preventDefault();
  const typed = $('atitle').value.trim(); if (!typed && !chosen) return $('atitle').focus();
  if (!sb) return setStatus('The library isn’t connected yet.');
  if (needSignIn('add anime')) return;
  $('addBtn').disabled = true;
  try {
    const info = chosen || (await anilistSearch(typed, 1))[0] || null;
    const title = info?.title || typed;
    if (S.anime.some(a => a.title.toLowerCase() === title.toLowerCase())) { setStatus(`${title} is already in the library. Give it a like instead.`); return; }
    const genre = $('agenre').value, status = $('astatus').value, why = $('awhy').value.trim().slice(0, 140) || null;
    const { anilist_id = null, cover_url = null, score = null, episodes = null, year = null } = info || {};
    const { error } = await sb.from('anime').insert({ title, genre, status, why, anilist_id, cover_url, score, episodes, year, user_id: S.me });
    if (error) throw error;
    $('atitle').value = ''; $('awhy').value = ''; results = []; chosen = null; drawResults();
    await refresh('anime');
    setStatus(info ? `Added ${title} to the library.` : `Added ${title}. AniList didn’t know it, so it has no cover.`);
    $('list').scrollIntoView({ behavior: 'smooth', block: 'start' });
    post('general', `Added ${title} to the library (${genre}, ${status.toLowerCase()})${why ? ': ' + why : '.'}`).catch(() => {});
  } catch (err) { fail(err); }
  finally { $('addBtn').disabled = false; }
});
$('pickBtn').addEventListener('click', () => {
  const rows = S.shelfRows || [];
  const want = rows.filter(a => a.status === 'Want to watch' && a.user_id === S.me);
  const g = prof(S.me).genre, byGenre = rows.filter(a => !g || a.genre === g);
  const list = want.length ? want : byGenre.length ? byGenre : rows;
  if (!list.length) return setStatus('The library is empty, so there is nothing to pick yet.');
  const a = list[Math.floor(Math.random() * list.length)];
  S.picked = a.id; drawShelf(); setStatus(`Tonight's pick: ${a.title}.`);
  document.querySelector(`[data-row="${CSS.escape(a.id)}"]`)?.scrollIntoView({ block: 'nearest' });
});

// ---------- profiles ----------
function card(id){
  const p = prof(id), n = nameOf(id), c = colOf(id);
  const msgs = Object.values(S.msgs).flat().filter(m => m.user_id === id && !m.is_host).length, shows = S.anime.filter(a => a.user_id === id).length;
  const row = (k, v) => v ? `<dt>${k}</dt><dd>${esc(v)}</dd>` : '';
  const r = S.roles[id] || {};
  const adminBtns = S.owner && id !== S.me ? `<p style="margin:12px 0 0"><button class="btn sm ghost" type="button" data-ban="${esc(id)}" data-on="${r.banned ? 0 : 1}">${r.banned ? 'Unban' : 'Ban from posting'}</button></p>` : '';
  const rep = S.me && id !== S.me ? `<button class="rep" type="button" data-report="profile:${esc(id)}" data-what="${esc('Profile: ' + n)}">Report</button>` : '';
  return `<div class="pcard"><div class="ban" style="background:${c}"></div><div class="in"><div class="av" aria-hidden="true" style="background:${c}">${esc(n[0].toUpperCase())}</div><h3>${esc(n)}${isSup(id) ? CHIP : ''}${isCreator(id) ? CCHIP : ''}${r.banned ? ' <span class="note">(banned)</span>' : ''}</h3>${perks(id) && p.fav ? `<p class="chip" style="margin:6px 0 0">Pinned: ${esc(p.fav)}</p>` : ''}${p.bio ? `<p class="bio">${esc(p.bio)}</p>` : ''}<dl>${perks(id) ? '' : row('Favourite anime', p.fav)}${row('Watching right now', p.watching)}${row('Favourite genre', p.genre)}</dl>${badgeHtml(id)}${profileList(id)}<p class="cnt">${msgs} recent messages · ${shows} shows added ${rep}</p>${adminBtns}</div></div>`;
}
function drawMembers(){
  if (!S.loaded) { $('memlist').innerHTML = `<li class="empty">${sb ? 'Loading members…' : 'Members show up once the club is connected.'}</li>`; return; }
  const ids = Object.keys(S.profiles).filter(i => { const p = S.profiles[i]; return (p.fav || p.bio || p.watching) && !(i === S.me && !$('myCard').hidden); });
  ids.sort((a, b) => (a === S.me ? -1 : b === S.me ? 1 : (isSup(b) - isSup(a)) || ms(S.profiles[b].updated_at) - ms(S.profiles[a].updated_at)));
  $('memlist').innerHTML = ids.length ? ids.slice(0, 200).map(i => `<li>${card(i)}</li>`).join('') : '<li class="empty">No profiles yet. Fill in yours and be the first.</li>';
}
function drawColors(){
  const cur = document.querySelector('#pcolors input:checked')?.value;
  const cs = PAL.map((c, i) => [c, PALN[i]]).concat(perks(S.me) ? PAL2.map((c, i) => [c, PAL2N[i]]) : []);
  $('pcolors').innerHTML = cs.map(([c, n], i) => `<label><input type="radio" name="pcolor" id="pc${i}" value="${c}" style="background:${c}">${n}</label>`).join('');
  const r = document.querySelector(`#pcolors input[value="${cur || PAL[0]}"]`) || document.querySelector('#pcolors input'); r.checked = true;
}
function fillForm(){
  if (S.profFilled || !S.me || !S.profiles[S.me]) return;
  S.profFilled = true;
  const p = prof(S.me);
  $('pnick').value = p.nick || ''; $('pfav').value = p.fav || ''; $('pwatch').value = p.watching || ''; $('pbio').value = p.bio || ''; $('pgenre').value = p.genre || '';
  drawColors();
  const r = document.querySelector(`#pcolors input[value="${colOf(S.me)}"]`); if (r) r.checked = true;
}
$('profForm').addEventListener('submit', async e => {
  e.preventDefault();
  if (!sb) return setStatus('The club isn’t connected yet.');
  if (needSignIn('save your profile')) return;
  const data = { nick: $('pnick').value.trim().slice(0, 30) || null, color: document.querySelector('#pcolors input:checked')?.value || PAL[0], fav: $('pfav').value.trim().slice(0, 80) || null, watching: $('pwatch').value.trim().slice(0, 80) || null, genre: $('pgenre').value || null, bio: $('pbio').value.trim().slice(0, 200) || null, updated_at: new Date().toISOString() };
  $('profSaved').textContent = 'Saving…';
  const { error } = await sb.from('profiles').update(data).eq('id', S.me);
  if (error) { $('profSaved').textContent = ''; return fail(error); }
  $('profSaved').textContent = '';
  S.editing = false; setStatus('Profile saved. Everyone can see it now.');
  try { localStorage.setItem('kc-welcome', '1'); } catch {} drawWelcome();
  refresh('profiles');
});
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-prof]');
  if (b) { $('pbody').innerHTML = card(b.dataset.prof); try { $('pdlg').showModal(); } catch { $('pdlg').setAttribute('open', ''); } return; }
  const ban = e.target.closest('[data-ban]');
  if (ban && S.owner) {
    const on = ban.dataset.on === '1';
    const { error } = await sb.from('roles').upsert({ user_id: ban.dataset.ban, banned: on }, { onConflict: 'user_id' });
    if (error) return fail(error);
    setStatus(on ? 'Banned. They can read but not post.' : 'Unbanned.');
    await refresh('roles'); $('pbody').innerHTML = card(ban.dataset.ban);
  }
});
$('pclose').addEventListener('click', () => $('pdlg').close());
$('pdlg').addEventListener('click', e => { if (e.target === $('pdlg')) $('pdlg').close(); });

const hasProfile = id => { const p = S.profiles[id]; return !!p && !!(p.fav || p.bio || p.watching || p.genre || (p.updated_at && p.created_at && ms(p.updated_at) - ms(p.created_at) > 2000)); };
function drawMine(){
  $('meOut').hidden = !!S.me || !S.loaded; if (!S.me) { $('profForm').hidden = true; $('myCard').hidden = true; return; }
  const show = !!S.me && S.loaded && hasProfile(S.me) && !S.editing;
  $('myCard').hidden = !show; $('profForm').hidden = show;
  $('profCancel').hidden = !(S.me && hasProfile(S.me));
  if (show) $('myCardBody').innerHTML = card(S.me);
}
$('meJoin').addEventListener('click', () => openAuth('up'));
$('meIn').addEventListener('click', () => openAuth('in'));
$('editProf').addEventListener('click', () => { S.editing = true; S.profFilled = false; fillForm(); drawMine(); $('pnick').focus(); });
$('profCancel').addEventListener('click', () => { S.editing = false; drawMine(); });
$('signOutBtn2').addEventListener('click', async () => { await sb.auth.signOut(); });
function drawWelcome(){ let gone = false; try { gone = localStorage.getItem('kc-welcome') === '1'; } catch {} const p = prof(S.me); $('welcome').hidden = gone || !S.me || !S.loaded || !!(p.fav || p.bio || p.watching); }
$('welcomeX').addEventListener('click', () => { try { localStorage.setItem('kc-welcome', '1'); } catch {} $('welcome').hidden = true; });

// ---------- supporter pass ----------
function drawSupport(){
  const b = $('buyBtn');
  if (okHttps(S.payLink) && !S.me) { b.href = '#membership'; b.removeAttribute('target'); b.removeAttribute('aria-disabled'); b.textContent = 'Sign in to support'; $('buyNote').textContent = 'Sign in first so your perks land on your account.'; }
  else if (okHttps(S.payLink)) { const u = new URL(S.payLink); u.searchParams.set('client_reference_id', S.me); if (S.email) u.searchParams.set('prefilled_email', S.email); b.href = u.toString(); b.target = '_blank'; b.rel = 'noopener'; b.removeAttribute('aria-disabled'); b.textContent = 'Support the club'; $('buyNote').textContent = 'You choose the amount on the payment page. Your perks switch on by themselves a few seconds after paying.'; }
  else { b.href = '#membership'; b.removeAttribute('target'); b.setAttribute('aria-disabled', 'true'); b.textContent = 'Payments open soon'; $('buyNote').textContent = 'The owner hasn’t added a payment link yet.'; }
  const ids = Object.keys(S.roles).filter(isSup).sort((a, c) => ms(S.roles[a].supporter_since || 0) - ms(S.roles[c].supporter_since || 0));
  $('wallList').innerHTML = ids.length ? ids.map(i => `<li><button class="chip nm" type="button" data-prof="${esc(i)}" style="font-size:13px;padding:6px 12px;margin:0">${esc(nameOf(i))}</button></li>`).join('') : '<li class="note">No supporters yet. Be the first.</li>';
  const st = $('claimState'), mine = S.claims.find(c => c.user_id === S.me);
  const lock = S.me && isSup(S.me);
  $('claimForm').querySelectorAll('input,button').forEach(el => el.disabled = !!lock);
  st.textContent = lock ? 'You’re a supporter. Thank you! Your perks are on.' : mine ? 'Sent. The owner will switch on your perks after checking the payment.' : 'Paid but no badge after a minute? Tell the owner here and they’ll switch it on.';
}
$('buyBtn').addEventListener('click', e => { if ($('buyBtn').getAttribute('aria-disabled')) e.preventDefault(); else if (!S.me) { e.preventDefault(); openAuth('in'); } });
$('claimForm').addEventListener('submit', async e => {
  e.preventDefault();
  const ref = $('cref').value.trim().slice(0, 80); if (!ref) return $('cref').focus();
  if (!sb) return setStatus('The club isn’t connected yet.');
  if (needSignIn('claim your pass')) return;
  const { error } = await sb.from('claims').upsert({ user_id: S.me, ref }, { onConflict: 'user_id' });
  if (error) return fail(error);
  $('cref').value = ''; await refresh('claims');
});

// ---------- reports ----------
let repTarget = null;
document.addEventListener('click', e => {
  const b = e.target.closest('[data-report]'); if (!b) return;
  if (needSignIn('report something')) return;
  repTarget = b.dataset.report; $('rWhat').textContent = b.dataset.what || ''; $('rNote').value = '';
  try { $('rdlg').showModal(); } catch { $('rdlg').setAttribute('open', ''); }
});
$('rCancel').addEventListener('click', () => $('rdlg').close());
$('rForm').addEventListener('submit', async e => {
  e.preventDefault(); if (!repTarget || !sb) return;
  const i = repTarget.indexOf(':'), target_type = repTarget.slice(0, i), target_id = repTarget.slice(i + 1);
  const { error } = await sb.from('reports').insert({ target_type, target_id, what: $('rWhat').textContent.slice(0, 140), reason: $('rReason').value, note: $('rNote').value.trim().slice(0, 200) || null, user_id: S.me });
  $('rdlg').close();
  if (error) return fail(error);
  setStatus('Thanks. The owner will take a look.');
});

// ---------- theater ----------
const R2KEY = /^r2:([0-9a-f-]{36}\/[0-9a-f-]{36}\.(mp4|webm))$/;
const useR2 = () => okHttps(S.mediaBase);
const vidUrl = v => { const m = R2KEY.exec(v.path); if (m) return useR2() ? S.mediaBase.replace(/\/+$/, '') + '/' + m[1] : ''; return /^[0-9a-f-]{36}\/[A-Za-z0-9-]+\.(mp4|webm)$/.test(v.path) ? sb.storage.from('videos').getPublicUrl(v.path).data.publicUrl : ''; };
const dropFile = path => { const m = R2KEY.exec(path); if (m) sb.functions.invoke('r2-upload', { body: { action: 'delete', key: m[1] } }).catch(() => {}); else sb.storage.from('videos').remove([path]).catch(() => {}); };
function putWithProgress(url, file, onProgress){
  return new Promise((res, rej) => {
    const x = new XMLHttpRequest(); x.open('PUT', url); x.setRequestHeader('Content-Type', file.type);
    x.upload.onprogress = e => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    x.onload = () => x.status >= 200 && x.status < 300 ? res() : rej(new Error('R2 upload failed: ' + x.status));
    x.onerror = () => rej(new Error('R2 upload network error')); x.send(file);
  });
}
const fanLen = s => s ? (s >= 60 ? Math.round(s / 60) + ' min' : Math.round(s) + ' s') : 'video';
// Newest first, but chapters of one series ("Name - Chapter 2: ...") stay together, starting with chapter 1.
function inOrder(vids){
  const part = v => { const m = /^(.*?)[\s\-–—:·,]*\b(?:chapter|episode|part)\s*(\d+)/i.exec(v.title || ''); return m && m[1] ? [v.user_id + '|' + m[1].toLowerCase(), +m[2]] : [v.id, 0]; };
  const groups = new Map(); vids.forEach(v => { const [k, n] = part(v); if (!groups.has(k)) groups.set(k, []); groups.get(k).push([n, v]); });
  return [...groups.values()].flatMap(g => g.sort((a, b) => a[0] - b[0]).map(x => x[1]));
}
const allShows = () => SHOWS.concat(inOrder(S.videos.filter(v => vidUrl(v))).map(v => ({
  id: v.id, key: v.id, by: v.user_id, pending: !v.approved, title: v.title,
  sub: (v.approved ? '' : 'Waiting for review · ') + (v.descr ? v.descr + ' · ' : '') + 'by ' + nameOf(v.user_id),
  tag: 'FAN', len: fanLen(v.seconds), parts: [vidUrl(v)], poster: ''
})));
function drawPlaylist(){
  const all = allShows();
  $('thgrid').hidden = !all.length; $('noVids').hidden = !!all.length;
  if (!all.length) { TV.key = null; $('plist').innerHTML = ''; return; }
  const i = all.findIndex(v => v.key === TV.key); TV.show = i < 0 ? 0 : i;
  if (i < 0) { const first = !TV.key; TV.part = 0; TV.key = all[0].key; if (first || !$('player').src) { const pl = $('player'); pl.src = all[0].parts[0]; pl.poster = all[0].poster || ''; } }
  $('plist').innerHTML = all.map((v, n) => `<li><button type="button" data-show="${n}" aria-current="${n === TV.show}"><span class="tag${v.tag === 'FAN' ? ' fan' : ''}" aria-hidden="true">${v.tag}</span><span><b>${esc(v.title)}</b><small>${esc(v.sub)} · ${esc(v.len)}</small></span></button>${v.id && S.me && (v.by === S.me || S.owner) ? `<button class="del" type="button" data-rmvid="${esc(v.id)}" aria-label="Remove ${esc(v.title)}">Remove</button>` : v.id && S.me ? `<button class="rep" type="button" data-report="video:${esc(v.id)}" data-what="${esc('Video: ' + v.title)}">Report</button>` : ''}</li>`).join('');
  const v = all[TV.show];
  $('nowTitle').textContent = v.title;
  $('nowSub').textContent = v.parts.length > 1 ? `${v.sub} · part ${TV.part + 1} of ${v.parts.length}` : v.sub;
  drawVSocial();
}
function load(show, part, play){
  const v = allShows()[show]; if (!v) return;
  TV.show = show; TV.part = part; TV.key = v.key;
  track();
  const pl = $('player'); pl.src = v.parts[part]; pl.poster = v.poster || '';
  drawPlaylist();
  if (play) pl.play().catch(() => {});
}
function watchKey(k){ const i = allShows().findIndex(v => v.key === k); if (i < 0) { if (S.loaded) setStatus('That video isn’t available.'); else S.wantKey = k; return false; } if (curView !== 'watch') showView('watch'); load(i, 0, true); return true; }
document.addEventListener('click', e => { const b = e.target.closest('[data-watch]'); if (b) watchKey(b.dataset.watch); });
$('player').addEventListener('ended', () => { const v = allShows()[TV.show]; if (v && TV.part + 1 < v.parts.length) load(TV.show, TV.part + 1, true); });
async function removeVideo(id){
  const v = S.videos.find(x => x.id === id); if (!v) return;
  const { error } = await sb.from('videos').delete().eq('id', id);
  if (error) return fail(error);
  dropFile(v.path);
  await refresh('videos');
}
$('plist').addEventListener('click', async e => {
  const r = e.target.closest('[data-rmvid]'); if (r && sb) return removeVideo(r.dataset.rmvid);
  const b = e.target.closest('[data-show]'); if (b) load(+b.dataset.show, 0, true);
});
const vidLen = f => new Promise(res => { const v = document.createElement('video'); v.preload = 'metadata'; const u = URL.createObjectURL(f); const done = d => { URL.revokeObjectURL(u); res(d); }; v.onloadedmetadata = () => done(isFinite(v.duration) ? v.duration : 0); v.onerror = () => done(0); v.src = u; });
$('upForm').addEventListener('submit', async e => {
  e.preventDefault();
  const f = $('vfile').files[0], title = $('vtitle').value.trim().slice(0, 80), say = t => { $('upState').textContent = t; };
  if (!title) { $('vtitle').focus(); return say('Give your video a title.'); }
  if (!f) return say('Pick a video file.');
  if (!/^video\/(mp4|webm)$/.test(f.type)) return say('Use an MP4 or WebM video.');
  const limit = useR2() ? 5 * 1024 ** 3 : 50 * 1024 ** 2, limitTxt = useR2() ? '5 GB' : '50 MB';
  if (f.size > limit) return say(`That file is ${(f.size / 1048576).toFixed(0)} MB. The limit is ${limitTxt}, so shorten it or export it smaller.`);
  if (!$('vown').checked) return say('Tick the box to confirm it is your own work.');
  if (!sb) return say('The club isn’t connected yet.');
  if (needSignIn('share a video')) return;
  if (!canUpload()) return say('Sharing videos is for Creator subscribers.');
  $('upBtn').disabled = true; say('Uploading… keep this page open.');
  try {
    const seconds = await vidLen(f), ext = f.type === 'video/webm' ? 'webm' : 'mp4';
    let path;
    if (useR2()) {
      const { data, error: fe } = await sb.functions.invoke('r2-upload', { body: { type: f.type, size: f.size } });
      if (fe || !data?.url || !data?.key) throw fe || new Error('no upload link');
      await putWithProgress(data.url, f, p => say(`Uploading… ${Math.round(p * 100)}% (keep this page open)`));
      path = 'r2:' + data.key;
    } else {
      path = `${S.me}/${crypto.randomUUID()}.${ext}`;
      const up = await sb.storage.from('videos').upload(path, f, { contentType: f.type, upsert: false });
      if (up.error) throw up.error;
    }
    const { error } = await sb.from('videos').insert({ title, descr: $('vdesc').value.trim().slice(0, 140) || null, path, seconds, user_id: S.me });
    if (error) { dropFile(path); throw error; }
    $('vtitle').value = ''; $('vdesc').value = ''; $('vfile').value = ''; $('vown').checked = false;
    say('Sent! The owner takes a quick look, then everyone can watch it. You can already see it in the list.');
    await refresh('videos');
  } catch (err) { const m = String(err?.message || err?.statusCode || ''); say(/exceeded|too large|413/i.test(m) ? 'That file is too big for the club’s storage.' : /^R2 /.test(m) ? 'The upload didn’t work (' + m + '). Try again.' : 'The upload didn’t work. Try again.'); console.warn(err); }
  finally { $('upBtn').disabled = false; }
});

function drawSub(){
  const ok = canUpload();
  $('subBox').hidden = ok; $('upForm').hidden = !ok;
  const b = $('subBtn'), mem = isMem(S.me);
  $('freeBtn').hidden = !!S.me;
  if (!S.me) { b.href = '#membership'; b.removeAttribute('target'); b.removeAttribute('aria-disabled'); b.textContent = 'Sign in to join'; $('subNote').textContent = 'Cancel any time.'; }
  else if (isCreator(S.me) || S.owner) { b.hidden = true; $('subNote').textContent = ''; }
  else if (okHttps(S.subLink)) {
    const u = new URL(S.subLink); u.searchParams.set('client_reference_id', S.me); if (S.email) u.searchParams.set('prefilled_email', S.email);
    b.hidden = false; b.href = u.toString(); b.target = '_blank'; b.rel = 'noopener'; b.removeAttribute('aria-disabled'); b.textContent = 'Become a member';
    $('subNote').textContent = S.subs[S.me] && !isCreator(S.me) ? 'Your membership has ended. Join again any time.' : 'Cancel any time. Your perks switch on here a few seconds after paying.';
  } else { b.href = '#membership'; b.removeAttribute('target'); b.setAttribute('aria-disabled', 'true'); b.textContent = 'Memberships open soon'; $('subNote').textContent = 'The owner is still setting up payments.'; }
  const manage = okHttps(S.portalLink) ? ` <a href="${esc(S.portalLink)}" target="_blank" rel="noopener">Manage or cancel your membership</a>` : '';
  $('subMine').innerHTML = isCreator(S.me) ? `You’re a member. Thank you!${manage}` : S.owner ? 'You’re the owner, so you already have every member perk.' : '';
  $('upMine').innerHTML = S.owner && !isCreator(S.me) ? 'You’re the owner, so you can always upload.' : isCreator(S.me) ? 'You’re a member, so you can upload.' : '';
}
$('subBtn').addEventListener('click', e => {
  if (!S.me) { e.preventDefault(); openAuth('up'); return; }
  if ($('subBtn').getAttribute('aria-disabled')) e.preventDefault();
  else setStatus('Finish paying in the new tab. Your member perks switch on here by themselves.');
});
$('freeBtn').addEventListener('click', () => openAuth('up'));

// likes, comments, live reactions
$('reacts').insertAdjacentHTML('beforeend', REACTS.map((r, i) => `<button type="button" data-react="${i}" aria-label="React ${r}">${r}</button>`).join(''));
function floatUp(i){
  if ($('floaty').childElementCount > 20) return;
  const sp = document.createElement('span'); sp.textContent = REACTS[i]; sp.style.left = (10 + Math.random() * 80) + '%';
  $('floaty').appendChild(sp); setTimeout(() => sp.remove(), 2600);
}
$('reacts').addEventListener('click', async e => {
  const r = e.target.closest('[data-react]');
  if (r) { const i = +r.dataset.react; floatUp(i); lobby?.send({ type: 'broadcast', event: 'react', payload: { k: TV.key, e: i } }); return; }
  if (!e.target.closest('#vlike') || !sb) return;
  if (needSignIn('like videos')) return;
  const on = S.vlikes.some(l => l.video_key === TV.key && l.user_id === S.me);
  const { error } = on ? await sb.from('video_likes').delete().match({ video_key: TV.key, user_id: S.me }) : await sb.from('video_likes').insert({ video_key: TV.key, user_id: S.me });
  if (error) return fail(error);
  refresh('video_likes');
});
function drawVSocial(){
  const k = TV.key, likes = S.vlikes.filter(l => l.video_key === k), mine = likes.some(l => l.user_id === S.me);
  $('vlike').setAttribute('aria-pressed', mine); $('vlike').textContent = `♥ ${likes.length}`; $('vlike').setAttribute('aria-label', `${mine ? 'Unlike' : 'Like'} this video, ${likes.length} likes`);
  const cs = S.vcomments.filter(c => c.video_key === k).slice(-100);
  $('vcom').innerHTML = cs.length ? cs.map(c => `<li><div class="av" aria-hidden="true" style="background:${colOf(c.user_id)}">${esc(nameOf(c.user_id)[0].toUpperCase())}</div><div style="flex:1"><button class="nm" type="button" data-prof="${esc(c.user_id)}" style="font-size:14px">${esc(nameOf(c.user_id))}</button> <span class="txt">${esc(c.body)}</span></div>${S.me && (c.user_id === S.me || S.owner) ? `<button class="del" type="button" data-delc="${esc(c.id)}">Delete</button>` : S.me ? `<button class="rep" type="button" data-report="comment:${esc(c.id)}" data-what="${esc('Comment: ' + c.body.slice(0, 80))}">Report</button>` : ''}</li>`).join('') : '<li class="note">No comments yet. Be the first.</li>';
  $('vcText').placeholder = S.me ? 'Say something about this video' : 'Sign in to comment';
}
$('vcom').addEventListener('click', async e => { const b = e.target.closest('[data-delc]'); if (!b || !sb) return; const { error } = await sb.from('video_comments').delete().eq('id', +b.dataset.delc); if (error) fail(error); else refresh('video_comments'); });
$('vcForm').addEventListener('submit', async e => {
  e.preventDefault(); const t = $('vcText').value.trim().slice(0, 300); if (!t) return;
  if (!sb) return setStatus('The club isn’t connected yet.');
  if (needSignIn('comment')) return;
  $('vcText').value = '';
  const { error } = await sb.from('video_comments').insert({ video_key: TV.key, body: t, user_id: S.me });
  if (error) { $('vcText').value = t; return fail(error); }
  refresh('video_comments');
});

// ---------- watch parties (any member can host) ----------
const evStart = ev => ms(ev.start_at);
const evLive = ev => Date.now() >= evStart(ev);
const evWhat = ev => {
  if (ev.anime_id) { const a = S.anime.find(x => x.id === ev.anime_id); if (a) return { kind: 'anime', title: a.title, cover: coverOk(a.cover_url) ? a.cover_url : '', a }; }
  if (ev.video_key) { const v = allShows().find(x => x.key === ev.video_key); if (v) return { kind: 'video', title: v.title, cover: v.poster || '', v }; }
  return null;
};
const upcoming = () => S.events.filter(ev => evWhat(ev) && evStart(ev) + 3 * 3600e3 > Date.now()).sort((a, b) => evStart(a) - evStart(b));
function countdown(ev){
  const left = evStart(ev) - Date.now();
  if (left <= 0) return 'On now';
  if (left > 864e5) { // count calendar days, so a Friday party is "in 3 days" on Tuesday
    const day = t => { const d = new Date(t); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()); };
    const n = Math.round((day(evStart(ev)) - day(Date.now())) / 864e5);
    return n > 1 ? `in ${n} days` : 'tomorrow';
  }
  if (left > 36e5) return `in ${Math.floor(left / 36e5)} h ${Math.floor(left % 36e5 / 6e4)} min`;
  if (left > 6e4) return `in ${Math.ceil(left / 6e4)} min`;
  return `in ${Math.ceil(left / 1000)} s`;
}
const goingText = n => n ? `${n} going` : 'Be the first to join';
const whenText = ev => fmtDate(evStart(ev));
const coverHtml = (w, cls = '') => w.cover ? `<img alt="" src="${esc(w.cover)}" loading="lazy">` : `<span class="ph ${cls}" aria-hidden="true" style="background:${col(w.title)}">${esc(w.title[0].toUpperCase())}</span>`;
function drawParties(){
  const list = upcoming();
  if (!S.loaded) { $('evlist').innerHTML = `<li class="note">${sb ? 'Loading parties…' : 'Parties show up once the club is connected.'}</li>`; return; }
  $('evlist').innerHTML = list.length ? list.slice(0, 12).map(ev => { const w = evWhat(ev), going = S.rsvps.filter(r => r.event_id === ev.id).length; return `<li><button class="evcard${evLive(ev) ? ' live' : ''}" type="button" data-ev="${esc(ev.id)}">${coverHtml(w)}<span class="t"><b>${esc(ev.title)}${ev.weekly ? ' <span class="chip" style="margin:0 0 0 4px">Every Friday</span>' : ''}</b><span class="note">${esc(w.title)}${ev.note ? ' · ' + esc(ev.note) : ''}</span><span class="note">${esc(whenText(ev))} · ${goingText(going)}${ev.weekly ? '' : ' · host ' + esc(nameOf(ev.user_id))}</span><span class="cd">${esc(countdown(ev))}</span></span></button></li>`; }).join('') : '<li class="note">No parties planned yet. Host one!</li>';
  // what can be watched
  const cur = $('evShow').value;
  const lib = [...S.anime].sort((x, y) => x.title.localeCompare(y.title)), vids = allShows().filter(v => !v.pending);
  $('evShow').innerHTML = (lib.length ? `<optgroup label="From the library">${lib.map(a => `<option value="a:${esc(a.id)}">${esc(a.title)}</option>`).join('')}</optgroup>` : '') + (vids.length ? `<optgroup label="Fan theater">${vids.map(v => `<option value="v:${esc(v.key)}">${esc(v.title)}</option>`).join('')}</optgroup>` : '');
  if (cur) $('evShow').value = cur;
  $('evHint').textContent = lib.length || vids.length ? '' : 'Add an anime to the library first, then you can host a party for it.';
  if ($('evdlg').open && S.evOpen) drawEvent(S.evOpen);
}
// ---------- welcome section + the weekly Friday party ----------
const nextParty = () => { const u = upcoming(); return u.find(ev => ev.weekly) || u[0]; };
const isXmas = ev => /^\w+ 25 Dec,/.test(fmtDate(evStart(ev), 'Europe/Vilnius'));
function drawHero(){
  $('heroCopy').hidden = !!S.me;
  const ev = S.loaded ? nextParty() : null;
  $('friWrap').hidden = !ev; $('nextBtn').hidden = !ev;
  if (!ev) return;
  const w = evWhat(ev), going = S.rsvps.filter(r => r.event_id === ev.id).length, card = $('friCard');
  card.dataset.ev = ev.id; card.classList.toggle('live', evLive(ev));
  card.innerHTML = `${coverHtml(w)}<span class="t"><span class="kick">${!ev.weekly ? 'Next watch party' : isXmas(ev) ? 'Christmas special · club watch party' : 'Every Friday · club watch party'}</span><b>${esc(ev.title)}</b><span class="show">${esc(w.title)}${ev.note ? ' · ' + esc(ev.note) : ''}</span><span class="note">${esc(whenText(ev))} your time · ${goingText(going)}</span><span class="cd" id="friCd">${esc(countdown(ev))}</span><span class="go">${evLive(ev) ? 'Join now →' : 'Open the party room →'}</span></span>`;
  $('friVote').hidden = !ev.weekly;
  // only call it the club's pick when somebody actually voted
  const voted = tally(isoWeek(new Date(evStart(ev))))[0]?.a.id === ev.anime_id;
  $('friVote').innerHTML = voted ? 'The show is this week’s Pick of the week. <a href="#club">Vote in Club</a>.' : 'Host’s pick for now. <a href="#club">Vote in Club</a> to change the show.';
}
$('friCard').addEventListener('click', () => { const id = $('friCard').dataset.ev; if (id) openEvent(id); });
$('nextBtn').addEventListener('click', () => { const id = $('friCard').dataset.ev; if (id) openEvent(id); });
$('joinBtn').addEventListener('click', () => openAuth('up'));
setInterval(() => { const ev = S.events.find(x => x.id === $('friCard').dataset.ev), el = $('friCd'); if (ev && el && curView === 'watch') { const t = countdown(ev); if (el.textContent !== t) el.textContent = t; } }, 1000);

function drawEvent(id){
  const ev = S.events.find(x => x.id === id), w = ev && evWhat(ev);
  if (!w) { $('evdlg').close(); return; }
  const going = S.rsvps.filter(r => r.event_id === ev.id), me = going.some(r => r.user_id === S.me), live = evLive(ev);
  const t = encodeURIComponent(w.title);
  const how = w.kind === 'video'
    ? (live ? `<button class="btn sky" type="button" data-join="${esc(ev.id)}">▶ Join and play in sync</button>` : '<span class="note">It plays right here on the site. Come back when the countdown ends.</span>')
    : `${linksHtml(ev, t, live)}<div class="sync" id="evsync">${syncHtml(ev)}</div>`;
  $('evbody').innerHTML = `<div class="evtop">${coverHtml(w)}<div class="info"><h3>${esc(ev.title)}</h3><span class="note">${esc(w.title)}${ev.note ? ' · ' + esc(ev.note) : ''}</span><span class="note">${esc(whenText(ev))} · hosted by <button class="nm" type="button" data-prof="${esc(ev.user_id)}" style="font-size:inherit">${esc(nameOf(ev.user_id))}</button></span><span class="bigcd${live ? ' live' : ''}" id="evcd">${esc(countdown(ev))}</span>${how}<span class="note">${goingText(going.length)}${going.length ? ': ' + going.slice(0, 8).map(r => esc(nameOf(r.user_id))).join(', ') + (going.length > 8 ? '…' : '') : ''}</span><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn ${me ? 'ghost' : ''} sm" type="button" data-rsvp="${esc(ev.id)}" aria-pressed="${me}">${me ? 'Going ✓' : "I'm in"}</button><button class="btn ghost sm" type="button" data-share="${esc(ev.id)}">Copy invite link</button>${S.me && (ev.user_id === S.me || S.owner) ? `<button class="del" type="button" data-delev="${esc(ev.id)}">Cancel party</button>` : ''}</div></div></div>`;
  const k = 'p-' + ev.id, cs = S.vcomments.filter(c => c.video_key === k).slice(-100), box = $('evmsgs');
  const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
  box.innerHTML = cs.length ? cs.map(c => `<li><div class="av" aria-hidden="true" style="background:${colOf(c.user_id)};width:26px;height:26px;font-size:12px">${esc(nameOf(c.user_id)[0].toUpperCase())}</div><div><b>${esc(nameOf(c.user_id))}</b> ${esc(c.body)}</div></li>`).join('') : '<li class="note">No messages yet. Say hi!</li>';
  if (atBottom) box.scrollTop = box.scrollHeight;
  $('evText').placeholder = S.me ? 'Say something' : 'Sign in to chat';
}
// ---------- party room links: the host's episode link and an optional Teleparty invite ----------
const WATCH_RE = /^https:\/\/([a-z0-9-]+\.)?(crunchyroll\.com|netflix\.com|tubitv\.com|youtube\.com|youtu\.be|hidive\.com)\/[^\s"'<>]*$/i;
const TP_RE = /^https:\/\/([a-z0-9-]+\.)?teleparty\.com\/[^\s"'<>]*$/i;
const siteName = u => /crunchyroll/i.test(u) ? 'Crunchyroll' : /netflix/i.test(u) ? 'Netflix' : /tubitv/i.test(u) ? 'Tubi' : /hidive/i.test(u) ? 'HIDIVE' : 'YouTube';
function linksHtml(ev, t, live){
  const host = isPartyHost(ev.id), wu = WATCH_RE.test(ev.watch_url || '') ? ev.watch_url : '', tp = TP_RE.test(ev.party_url || '') ? ev.party_url : '';
  const btns = (wu ? `<a class="btn sky" href="${esc(wu)}" target="_blank" rel="noopener">▶ Open the episode on ${siteName(wu)}</a>` : '') + (tp ? `<a class="btn" href="${esc(tp)}" target="_blank" rel="noopener">Join the Teleparty</a>` : '');
  const how = tp ? '<span class="note">With Teleparty, the host’s play and pause control everyone’s player. It needs the free Teleparty extension in Chrome or Edge on a computer. Everyone else can follow the clock below.</span>'
    : `<span class="note">${live ? 'Press play now' : 'When the countdown hits zero, press play'}${ev.note ? ' on ' + esc(ev.note) : ''} and follow the host’s clock below. You’ll hear a beep whenever the host plays or pauses.</span>`;
  const search = wu ? '' : `<span class="ww"><b>Find it:</b><a href="https://www.crunchyroll.com/search?q=${t}" target="_blank" rel="noopener">Crunchyroll</a><a href="https://www.netflix.com/search?q=${t}" target="_blank" rel="noopener">Netflix</a><a href="https://www.justwatch.com/us/search?q=${t}" target="_blank" rel="noopener">Where to stream</a></span>`;
  const form = host ? `<details class="hostlinks"${wu || tp ? '' : ' open'}><summary>Host: add the episode link</summary><form id="linkEv" class="add"><label for="evWatch">Episode link (Crunchyroll, Netflix, Tubi, YouTube or HIDIVE)<input id="evWatch" type="url" maxlength="400" placeholder="https://www.crunchyroll.com/watch/…" value="${esc(ev.watch_url || '')}"></label><label for="evTp">Teleparty invite link (optional)<input id="evTp" type="url" maxlength="400" placeholder="https://redirect.teleparty.com/join/…" value="${esc(ev.party_url || '')}"></label><span class="note">Crunchyroll doesn’t let other websites play or pause its videos. To really play and pause for everyone, start a Teleparty on the episode (free Chrome or Edge extension) and paste its invite link here. Your clock buttons still beep on everyone’s screen either way.</span><button class="btn sm sky">Save links</button></form></details>` : '';
  return `${btns ? `<div class="evbtns">${btns}</div>` : ''}${how}${search}${form}`;
}
document.addEventListener('submit', async e => {
  if (e.target.id !== 'linkEv') return; e.preventDefault();
  const ev = S.events.find(x => x.id === S.evOpen); if (!ev || !isPartyHost(ev.id)) return;
  const wu = $('evWatch').value.trim(), tp = $('evTp').value.trim();
  if (wu && !WATCH_RE.test(wu)) return setStatus('The episode link must be a Crunchyroll, Netflix, Tubi, YouTube or HIDIVE address.');
  if (tp && !TP_RE.test(tp)) return setStatus('The Teleparty link must start with https:// and be on teleparty.com.');
  const { error } = await sb.from('events').update({ watch_url: wu || null, party_url: tp || null }).eq('id', ev.id);
  if (error) return fail(error);
  ev.watch_url = wu || null; ev.party_url = tp || null; setStatus('Links saved. Everyone in the party room sees them now.'); drawEvent(ev.id); refresh('events');
});
// A short beep so viewers notice when the host plays or pauses
let actx = null;
function beep(){ try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); const o = actx.createOscillator(), g = actx.createGain(); o.frequency.value = 880; g.gain.setValueAtTime(.15, actx.currentTime); g.gain.exponentialRampToValueAtTime(.001, actx.currentTime + .35); o.connect(g).connect(actx.destination); o.start(); o.stop(actx.currentTime + .35); } catch {} }

// ---------- synced watch party clock (each person plays on their own streaming service) ----------
const SYNC = {}; // event id -> { ep, pos (seconds), playing, rec (local ms when pos was true), by, msg }
const isPartyHost = id => { const ev = S.events.find(x => x.id === id); return !!(ev && S.me && (ev.user_id === S.me || S.owner)); };
const mmss = t => { t = Math.max(0, Math.floor(t)); const h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, s = t % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0'); };
const syncPos = st => st.pos + (st.playing ? (Date.now() - st.rec) / 1000 : 0);
function sendSync(id){ const st = SYNC[id]; if (!st) return; lobby?.send({ type: 'broadcast', event: 'psync', payload: { id, ep: st.ep, pos: syncPos(st), playing: st.playing, msg: st.msg || '' } }); }
function gotSync(d){
  if (!d || typeof d.id !== 'string' || !S.events.some(x => x.id === d.id) || SYNC[d.id]?.mine) return;
  const old = SYNC[d.id], pos = Number(d.pos);
  if (!Number.isFinite(pos) || pos < 0 || pos > 86400) return;
  const st = { ep: String(d.ep || '').slice(0, 20), pos, playing: !!d.playing, rec: Date.now(), msg: String(d.msg || '').slice(0, 80) };
  const changed = !old || old.playing !== st.playing || old.ep !== st.ep || Math.abs(syncPos(old) - pos) > 4;
  SYNC[d.id] = st;
  if (changed && $('evdlg').open && S.evOpen === d.id) { drawSyncBox(); if (navigator.vibrate) navigator.vibrate(120); if (old && old.playing !== st.playing) beep(); const bx = $('evsync'); if (bx) { bx.classList.remove('flash'); void bx.offsetWidth; bx.classList.add('flash'); } }
}
// The Friday party's clock starts by itself at party time, until a host takes over
const autoSync = ev => ev?.weekly && evLive(ev) ? { ep: String(ev.note || '').replace(/^Episode\s*/i, ''), pos: (Date.now() - evStart(ev)) / 1000, playing: true, rec: Date.now(), msg: 'Started by itself at party time. Match this time on your own player.' } : null;
function syncHtml(ev){
  const st = SYNC[ev.id] || autoSync(ev), host = isPartyHost(ev.id);
  const clock = st ? `<span class="sclock${st.playing ? ' on' : ''}"><b id="sclock">${st.playing ? '▶' : '⏸'} ${mmss(syncPos(st))}</b>${st.ep ? ` · Episode ${esc(st.ep)}` : ''}</span><span class="note">${st.msg ? esc(st.msg) : st.playing ? 'Playing. Match this time on your own player.' : 'Paused. Pause yours at this time too.'}</span>`
    : `<span class="note">${host ? 'You’re the host. Use the controls to keep everyone in sync.' : 'Waiting for the host to start the episode clock…'}</span>`;
  const ctl = host ? `<div class="sctl"><label class="sr" for="sep">Episode</label><input id="sep" placeholder="Episode #" maxlength="20" value="${esc(st?.ep || '')}"><button class="btn sm sky" type="button" data-sync="start">▶ Start from 0:00</button><button class="btn sm ghost" type="button" data-sync="${st?.playing ? 'pause' : 'resume'}">${st?.playing ? '⏸ Pause' : '▶ Resume'}</button><button class="btn sm ghost" type="button" data-sync="back">−10s</button><button class="btn sm ghost" type="button" data-sync="fwd">+10s</button><label class="sr" for="sat">Jump to</label><input id="sat" placeholder="12:34" maxlength="8" inputmode="numeric"><button class="btn sm ghost" type="button" data-sync="jump">Jump</button></div>` : '';
  return `<b>Episode clock</b>${clock}${ctl}`;
}
function drawSyncBox(){ const ev = S.events.find(x => x.id === S.evOpen), box = $('evsync'); if (ev && box) { const a = document.activeElement?.id; box.innerHTML = syncHtml(ev); if (a === 'sep' || a === 'sat') $(a)?.focus(); } }
function tickSync(){ const st = SYNC[S.evOpen] || autoSync(S.events.find(x => x.id === S.evOpen)), el = $('sclock'); if (st && el) el.textContent = (st.playing ? '▶ ' : '⏸ ') + mmss(syncPos(st)); }
setInterval(() => { for (const id of Object.keys(SYNC)) if (SYNC[id].mine) sendSync(id); }, 5000);
$('evdlg').addEventListener('click', e => {
  const b = e.target.closest('[data-sync]'); if (!b || !isPartyHost(S.evOpen)) return;
  const id = S.evOpen, prev = SYNC[id], ep = ($('sep')?.value || '').trim().slice(0, 20);
  let pos = prev ? syncPos(prev) : 0, playing = prev ? prev.playing : false, msg = '';
  const a = b.dataset.sync;
  if (a === 'start') { pos = 0; playing = true; msg = `Press play now${ep ? ' on episode ' + ep : ''}!`; }
  else if (a === 'pause') { playing = false; msg = `Host paused at ${mmss(pos)}. Pause now.`; }
  else if (a === 'resume') { playing = true; msg = `Resume now from ${mmss(pos)}!`; }
  else if (a === 'back' || a === 'fwd') { pos = Math.max(0, pos + (a === 'fwd' ? 10 : -10)); msg = `Jump to ${mmss(pos)}.`; }
  else if (a === 'jump') { const m = /^(?:(\d+):)?(\d{1,3}):(\d{2})$/.exec(($('sat')?.value || '').trim()); if (!m) return setStatus('Type a time like 12:34.'); pos = (+m[1] || 0) * 3600 + +m[2] * 60 + +m[3]; msg = `Jump to ${mmss(pos)}.`; }
  SYNC[id] = { ep, pos, playing, rec: Date.now(), msg, mine: true };
  sendSync(id); drawSyncBox();
});
function openEvent(id){
  S.evOpen = id; drawEvent(id); if (!SYNC[id]) lobby?.send({ type: 'broadcast', event: 'psyncask', payload: { id } });
  if (!$('evdlg').open) { try { $('evdlg').showModal(); } catch { $('evdlg').setAttribute('open', ''); } }
  $('evmsgs').scrollTop = $('evmsgs').scrollHeight;
}
setInterval(() => { if ($('evdlg').open && S.evOpen) { tickSync(); const ev = S.events.find(x => x.id === S.evOpen); const el = $('evcd'); if (ev && el) { const was = el.classList.contains('live'); el.textContent = countdown(ev); if (was !== evLive(ev)) drawEvent(S.evOpen); } } }, 1000);
setInterval(() => { drawParties(); drawHero(); }, 30000);
$('evlist').addEventListener('click', e => { const b = e.target.closest('[data-ev]'); if (b) openEvent(b.dataset.ev); });
$('evclose').addEventListener('click', () => $('evdlg').close());
$('evdlg').addEventListener('click', async e => {
  if (e.target === $('evdlg')) return $('evdlg').close();
  const r = e.target.closest('[data-rsvp]'), j = e.target.closest('[data-join]'), d = e.target.closest('[data-delev]'), sh = e.target.closest('[data-share]');
  if (r) {
    if (needSignIn('join a party')) return;
    const on = r.getAttribute('aria-pressed') === 'true';
    const { error } = on ? await sb.from('rsvps').delete().match({ event_id: r.dataset.rsvp, user_id: S.me }) : await sb.from('rsvps').insert({ event_id: r.dataset.rsvp, user_id: S.me });
    if (error) fail(error); else refresh('rsvps');
  }
  if (d) { const { error } = await sb.from('events').delete().eq('id', d.dataset.delev); if (error) fail(error); else { $('evdlg').close(); refresh('events'); } }
  if (sh) {
    const url = location.origin + location.pathname + '#party-' + sh.dataset.share;
    try { await navigator.clipboard.writeText(url); sh.textContent = 'Link copied!'; } catch { sh.textContent = url; }
  }
  if (j) {
    const ev = S.events.find(x => x.id === j.dataset.join); if (!ev) return;
    const i = allShows().findIndex(v => v.key === ev.video_key); if (i < 0) return;
    let t = Math.max(0, (Date.now() - evStart(ev)) / 1000), part = 0; const n = allShows()[i].parts.length;
    if (n > 1) { part = Math.min(n - 1, Math.floor(t / 240)); t -= part * 240; }
    $('evdlg').close(); showView('watch'); load(i, part, false);
    const pl = $('player'); $('theater').querySelector('.screen')?.scrollIntoView({ block: 'start' });
    pl.addEventListener('loadedmetadata', () => { if (t < pl.duration) pl.currentTime = t; pl.play().catch(() => {}); }, { once: true });
  }
});
$('evChatForm').addEventListener('submit', async e => {
  e.preventDefault(); const t = $('evText').value.trim().slice(0, 300); if (!t || !S.evOpen) return;
  if (needSignIn('chat')) return;
  $('evText').value = '';
  const { error } = await sb.from('video_comments').insert({ video_key: 'p-' + S.evOpen, body: t, user_id: S.me });
  if (error) { $('evText').value = t; return fail(error); }
  refresh('video_comments');
});
$('hostOpen').addEventListener('click', () => {
  if (needSignIn('host a party')) return;
  $('evForm').hidden = false; drawParties();
  if (!$('evWhen').value) { const d = new Date(Date.now() + 3600e3); d.setMinutes(0, 0, 0); const pad = n => String(n).padStart(2, '0'); $('evWhen').value = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; }
  $('evShow').focus();
});
$('evCancel').addEventListener('click', () => { $('evForm').hidden = true; });
$('evForm').addEventListener('submit', async e => {
  e.preventDefault();
  if (!sb) return setStatus('The club isn’t connected yet.');
  if (needSignIn('host a party')) return;
  const pick = $('evShow').value, when = new Date($('evWhen').value).getTime(), note = $('evNote').value.trim().slice(0, 140) || null;
  const anime_id = pick.startsWith('a:') ? pick.slice(2) : null, video_key = pick.startsWith('v:') ? pick.slice(2) : null;
  if (!anime_id && !video_key) return setStatus('Pick what to watch.');
  if (!when || when < Date.now() - 60000) return setStatus('Pick a start time in the future.');
  if (when > Date.now() + 59 * 864e5) return setStatus('Parties can be planned up to two months ahead.');
  const w = anime_id ? S.anime.find(a => a.id === anime_id)?.title : allShows().find(v => v.key === video_key)?.title;
  const title = $('evTitle').value.trim().slice(0, 80) || `${w || 'Watch'} party`;
  const { error } = await sb.from('events').insert({ title, anime_id, video_key, note, start_at: new Date(when).toISOString(), user_id: S.me });
  if (error) return fail(error);
  $('evTitle').value = ''; $('evNote').value = ''; $('evForm').hidden = true;
  await refresh('events');
  const ev = S.events.filter(x => x.user_id === S.me && x.title === title).sort((a, b) => ms(b.created_at) - ms(a.created_at))[0];
  post('general', `🎉 Watch party: ${title}${note ? ' (' + note + ')' : ''}, ${fmtDate(when, 'Europe/Vilnius')} (Vilnius time). Join on the Watch tab!`).catch(() => {});
  setStatus('Party scheduled. Share the invite link with friends!');
  if (ev) openEvent(ev.id);
});

// ---------- owner tools ----------
function drawOwner(){
  $('ownerTab').hidden = !S.owner;
  if (!S.owner) { if (curView === 'owner') showView('watch'); return; }
  if (document.activeElement !== $('plink') && !$('plink').value) $('plink').value = S.payLink;
  if (document.activeElement !== $('slink') && !$('slink').value) $('slink').value = S.subLink;
  if (document.activeElement !== $('portlink') && !$('portlink').value) $('portlink').value = S.portalLink;
  if (document.activeElement !== $('mbase') && !$('mbase').value) $('mbase').value = S.mediaBase;
  if (document.activeElement !== $('wkOn')) $('wkOn').checked = S.weekly !== 'off';
  const pend = S.videos.filter(v => !v.approved);
  $('vreview').innerHTML = pend.length ? pend.map(v => `<div class="oitem"><div><b>${esc(v.title)}</b><div class="note">by ${esc(nameOf(v.user_id))}${v.descr ? ' · ' + esc(v.descr) : ''}</div></div><button class="btn sm ghost" type="button" data-watch="${esc(v.id)}">Watch</button><button class="btn sm sky" type="button" data-approve-v="${esc(v.id)}">Approve</button><button class="btn sm ghost" type="button" data-reject-v="${esc(v.id)}">Reject</button></div>`).join('') : '<p class="note">Nothing to review.</p>';
  $('reports').innerHTML = S.reports.length ? S.reports.map(r => `<div class="oitem"><div><b>${esc(r.reason)}</b><div class="note">${esc(r.what || r.target_type)}${r.note ? ' · “' + esc(r.note) + '”' : ''} · reported by ${esc(nameOf(r.user_id))}</div></div>${r.target_type !== 'profile' ? `<button class="btn sm" type="button" data-rmitem="${esc(r.id)}">Remove it</button>` : `<button class="btn sm ghost" type="button" data-prof="${esc(r.target_id)}">Open profile</button>`}<button class="btn sm ghost" type="button" data-dismiss-r="${esc(r.id)}">Dismiss</button></div>`).join('') : '<p class="note">No reports.</p>';
  const cl = S.claims.filter(c => !isSup(c.user_id));
  $('claimList').innerHTML = cl.length ? cl.map(c => `<div class="claimrow"><div><b>${esc(nameOf(c.user_id))}</b><div class="note">Paid as: ${esc(c.ref)} · ${esc(fmtTime(c.created_at))}</div></div><button class="btn sm gold" type="button" data-approve="${esc(c.user_id)}">Approve</button><button class="btn sm ghost" type="button" data-dismiss="${esc(c.user_id)}">Dismiss</button></div>`).join('') : '<p class="note">Nobody is waiting.</p>';
}
const TABLE = { message: 'messages', anime: 'anime', video: 'videos', comment: 'video_comments' };
$('ownerBox').addEventListener('click', async e => {
  if (!S.owner) return;
  const av = e.target.closest('[data-approve-v]'), rj = e.target.closest('[data-reject-v]'), rm = e.target.closest('[data-rmitem]'), dm = e.target.closest('[data-dismiss-r]');
  const ap = e.target.closest('[data-approve]'), dc = e.target.closest('[data-dismiss]');
  try {
    if (av) {
      const v = S.videos.find(x => x.id === av.dataset.approveV); if (!v) return;
      const { error } = await sb.from('videos').update({ approved: true }).eq('id', v.id); if (error) throw error;
      post('general', `New in the theater: ${v.title}, made by ${nameOf(v.user_id)}. Go give it some love!`, { is_host: true, video_key: v.id }).catch(() => {});
      await refresh('videos');
    } else if (rj) await removeVideo(rj.dataset.rejectV);
    else if (rm) {
      const r = S.reports.find(x => String(x.id) === rm.dataset.rmitem); if (!r) return;
      if (r.target_type === 'video') await removeVideo(r.target_id);
      else if (TABLE[r.target_type]) { const id = /^\d+$/.test(r.target_id) && r.target_type !== 'anime' ? +r.target_id : r.target_id; const { error } = await sb.from(TABLE[r.target_type]).delete().eq('id', id); if (error) throw error; }
      await sb.from('reports').delete().eq('id', r.id); await refresh('reports');
      setStatus('Removed.');
    } else if (dm) { await sb.from('reports').delete().eq('id', +dm.dataset.dismissR); await refresh('reports'); }
    else if (ap) {
      const { error } = await sb.from('roles').upsert({ user_id: ap.dataset.approve, supporter: true, supporter_since: new Date().toISOString() }, { onConflict: 'user_id' }); if (error) throw error;
      await sb.from('claims').delete().eq('user_id', ap.dataset.approve); await Promise.all([refresh('roles'), refresh('claims')]);
    } else if (dc) { await sb.from('claims').delete().eq('user_id', dc.dataset.dismiss); await refresh('claims'); }
  } catch (err) { fail(err); }
});
$('linkForm').addEventListener('submit', async e => {
  e.preventDefault(); if (!S.owner) return;
  const rows = [['pay_link', $('plink').value.trim()], ['sub_link', $('slink').value.trim()], ['portal_link', $('portlink').value.trim()], ['media_base', $('mbase').value.trim()]];
  const wk = $('wkOn').checked ? 'on' : 'off';
  if (rows.some(([, v]) => v && !okHttps(v))) return setStatus('Links must start with https://');
  const { error } = await sb.from('settings').upsert([...rows, ['weekly_party', wk]].map(([key, value]) => ({ key, value })));
  if (error) return fail(error);
  setStatus('Saved.'); if (wk === 'on') await sb.rpc('ensure_weekly_party'); refresh('settings'); refresh('events');
});
// ---------- presence ----------
function drawHere(){
  const list = S.peers;
  const box = $('here');
  S.roomCount = {}; for (const p of list) if (typeof p.room === 'string') S.roomCount[p.room] = (S.roomCount[p.room] || 0) + 1;
  const watching = list.filter(p => typeof p.watching === 'string').length;
  box.hidden = list.length < 1;
  box.innerHTML = `<span class="dots">${list.slice(0, 8).map(p => `<span style="background:${p.uid ? colOf(p.uid) : '#A9A6BD'}" title="${esc(p.uid ? nameOf(p.uid) : 'A visitor')}">${esc((p.uid ? nameOf(p.uid) : '?')[0].toUpperCase())}</span>`).join('')}</span><span>${list.length} here${watching ? ` · ${watching} watching` : ''}</span>`;
  drawTabs();
}
function track(){ lobby?.track({ uid: S.me, room: curView === 'chat' ? S.room : null, watching: curView === 'watch' ? TV.key : null }).catch(() => {}); }
function startLobby(){
  if (lobby) sb.removeChannel(lobby);
  const key = S.me || ('guest-' + Math.random().toString(36).slice(2, 10));
  lobby = sb.channel('kc-lobby', { config: { presence: { key }, broadcast: { self: false } } });
  lobby.on('presence', { event: 'sync' }, () => {
    const st = lobby.presenceState();
    S.peers = Object.values(st).map(a => a[0] || {}).map(p => ({ uid: typeof p.uid === 'string' ? p.uid : null, room: p.room, watching: p.watching }));
    drawHere();
  });
  lobby.on('broadcast', { event: 'react' }, ({ payload: d }) => { if (d && d.k === TV.key && Number.isInteger(d.e) && d.e >= 0 && d.e < REACTS.length) floatUp(d.e); });
  lobby.on('broadcast', { event: 'psync' }, ({ payload: d }) => gotSync(d));
  lobby.on('broadcast', { event: 'psyncask' }, ({ payload: d }) => { if (d && SYNC[d.id]?.mine) sendSync(d.id); });
  lobby.subscribe(s => { if (s === 'SUBSCRIBED') track(); });
}

// ---------- free legal watching ----------
const watchLinks = t => `<span class="ww"><b>Search for it on:</b><a href="https://www.crunchyroll.com/search?q=${t}" target="_blank" rel="noopener">Crunchyroll</a><a href="https://tubitv.com/search/${t}" target="_blank" rel="noopener">Tubi</a><a href="https://www.youtube.com/results?search_query=${t}%20official%20episode" target="_blank" rel="noopener">YouTube</a><a href="https://www.netflix.com/search?q=${t}" target="_blank" rel="noopener">Netflix</a><a href="https://www.justwatch.com/us/search?q=${t}" target="_blank" rel="noopener">Where to stream</a></span>`;
const YTID = /^[A-Za-z0-9_-]{11}$/;
const ytFrom = u => { const m = /(?:[?&]v=|youtu\.be\/|\/embed\/|\/shorts\/|\/live\/)([A-Za-z0-9_-]{11})/.exec(u || ''); return m ? m[1] : YTID.test(u || '') ? u : ''; };
function epBlock(aid, title){
  if (!Number.isInteger(aid)) return '';
  const eps = S.eps.filter(e => e.anilist_id === aid && YTID.test(e.youtube_id));
  const list = eps.length ? `<div class="eps"><b>▶ Watch free here</b><span class="note">Official uploads by ${esc([...new Set(eps.map(e => e.channel))].join(', '))}. Some may not play in every country.</span><div class="eplist">${eps.map(e => `<button class="chip" type="button" data-ep="${esc(e.youtube_id)}">${e.ep ? 'Ep ' + e.ep : 'Play'}${e.title ? ' · ' + esc(e.title) : ''}</button>${S.owner ? `<button class="chip x" type="button" data-epdel="${esc(e.id)}" aria-label="Remove episode">✕</button>` : ''}`).join('')}</div><div class="epplayer"></div></div>` : '';
  const form = S.owner ? `<form class="epform" data-aid="${aid}"><span class="note">Owner: add an official YouTube episode of ${esc(title)} (only from the studio or a licensed channel)</span><input name="url" placeholder="YouTube link" required maxlength="200"><input name="ep" type="number" min="0" max="5000" placeholder="Ep #"><input name="channel" placeholder="Channel name" required maxlength="60"><button class="btn sm sky">Add</button></form>` : '';
  return list + form;
}
document.addEventListener('click', async e => {
  const p = e.target.closest('[data-ep]');
  if (p) {
    const box = p.closest('.eps')?.querySelector('.epplayer'); const id = p.dataset.ep; if (!box || !YTID.test(id)) return;
    box.innerHTML = `<iframe src="https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0" title="Episode player" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`;
    return;
  }
  const d = e.target.closest('[data-epdel]');
  if (d && S.owner) { const { error } = await sb.from('episodes').delete().eq('id', d.dataset.epdel); if (error) return fail(error); refresh('episodes'); }
});
document.addEventListener('submit', async e => {
  const f = e.target.closest('.epform'); if (!f) return; e.preventDefault(); if (!S.owner) return;
  const id = ytFrom(f.url.value.trim()); if (!id) return setStatus('That doesn’t look like a YouTube link.');
  const { error } = await sb.from('episodes').insert({ anilist_id: +f.dataset.aid, youtube_id: id, ep: f.ep.value ? +f.ep.value : null, channel: f.channel.value.trim() });
  if (error) return fail(error); f.reset(); setStatus('Episode added.'); refresh('episodes');
});


// ---------- my anime list + ratings ----------
const LSTAT = ['Watching', 'Finished', 'Plan to watch', 'Dropped'];
const myEntry = aid => S.ulist.find(r => r.user_id === S.me && r.anime_id === aid);
function clubRating(aid){ const rs = S.ulist.filter(r => r.anime_id === aid && Number.isInteger(r.rating)); return rs.length ? { avg: rs.reduce((n, r) => n + r.rating, 0) / rs.length, n: rs.length } : null; }
function listBlock(a){
  const e = S.me ? myEntry(a.id) : null, cr = clubRating(a.id), watchers = S.ulist.filter(r => r.anime_id === a.id && r.status === 'Watching').length;
  const stats = `<span class="note">${cr ? `Club rating ★ ${cr.avg.toFixed(1)}/10 from ${cr.n}` : 'No club ratings yet'}${watchers ? ` · ${watchers} watching now` : ''}</span>`;
  if (!S.me) return `<div class="mylist">${stats}</div>`;
  return `<div class="mylist">${stats}<div class="mlrow"><label>My list<select data-lstat="${esc(a.id)}"><option value="">Not on my list</option>${LSTAT.map(s => `<option${e?.status === s ? ' selected' : ''}>${s}</option>`).join('')}</select></label><label>My rating<select data-lrate="${esc(a.id)}"><option value="">–</option>${[10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map(n => `<option value="${n}"${e?.rating === n ? ' selected' : ''}>${n}</option>`).join('')}</select></label></div></div>`;
}
document.addEventListener('change', async e => {
  const s = e.target.closest('[data-lstat],[data-lrate]'); if (!s || !sb) return;
  if (needSignIn('keep a list')) return;
  const aid = s.dataset.lstat || s.dataset.lrate, cur = myEntry(aid);
  const status = s.dataset.lstat ? s.value : (cur?.status || 'Finished');
  const rating = s.dataset.lrate ? (s.value ? +s.value : null) : (cur?.rating ?? null);
  const r = s.dataset.lstat && !s.value
    ? await sb.from('user_list').delete().match({ user_id: S.me, anime_id: aid })
    : await sb.from('user_list').upsert({ user_id: S.me, anime_id: aid, status, rating, updated_at: new Date().toISOString() }, { onConflict: 'user_id,anime_id' });
  if (r.error) return fail(r.error);
  setStatus(s.dataset.lstat && !s.value ? 'Removed from your list.' : 'Saved to your list.'); refresh('user_list');
});
function profileList(id){
  const rows = S.ulist.filter(r => r.user_id === id).map(r => ({ ...r, a: S.anime.find(x => x.id === r.anime_id) })).filter(r => r.a);
  if (!rows.length) return '';
  const grp = LSTAT.map(s => { const l = rows.filter(r => r.status === s); return l.length ? `<dt>${s} (${l.length})</dt><dd>${l.slice(0, 6).map(r => `${esc(r.a.title)}${r.rating ? ` <span class="note">★${r.rating}</span>` : ''}`).join(', ')}${l.length > 6 ? '…' : ''}</dd>` : ''; }).join('');
  return `<dl class="plist">${grp}</dl>`;
}

// ---------- badges ----------
const BADGES = [
  ['👑', 'Owner', 'Runs the club', id => !!S.roles[id]?.admin],
  ['🌱', 'Early member', 'Joined in the club’s first month', id => { const p = S.profiles[id]; return !!p && ms(p.created_at) < ms('2027-01-20'); }],
  ['📚', 'Librarian', 'Added 10 anime to the library', id => S.anime.filter(a => a.user_id === id).length >= 10],
  ['⭐', 'Critic', 'Rated 10 anime', id => S.ulist.filter(r => r.user_id === id && r.rating).length >= 10],
  ['🎉', 'Party host', 'Hosted a watch party', id => S.events.some(e => e.user_id === id)],
  ['🎟️', 'Party animal', 'Joined 5 watch parties', id => S.rsvps.filter(r => r.user_id === id).length >= 5],
  ['💬', 'Chatterbox', 'Sent 50 messages', id => Object.values(S.msgs).flat().filter(m => m.user_id === id && !m.is_host).length >= 50],
  ['🎬', 'Filmmaker', 'Shared their own video', id => S.videos.some(v => v.user_id === id && v.approved)],
  ['💡', 'Idea maker', 'Suggested something for the site', id => S.sugs.some(s => s.user_id === id)],
  ['🗳️', 'Voter', 'Voted in a poll or Pick of the week', id => S.pvotes.some(v => v.user_id === id) || S.wvotes.some(v => v.user_id === id)]
];
const badgesOf = id => BADGES.filter(b => { try { return b[3](id); } catch { return false; } });
const badgeHtml = id => { if (LEAN) return ''; const bs = badgesOf(id); return bs.length ? `<p class="badges">${bs.map(b => `<span class="bdg" title="${esc(b[2])}">${b[0]} ${esc(b[1])}</span>`).join('')}</p>` : ''; };

// ---------- chat replies and @mentions ----------
const myNick = () => (prof(S.me).nick || '').trim();
const mentionsMe = m => { const n = myNick(); return !!(S.me && n && m.user_id !== S.me && new RegExp('(^|\\W)@' + n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\w])', 'i').test(m.body)); };
function bodyHtml(t){
  const nicks = new Set(Object.values(S.profiles).map(p => (p.nick || '').toLowerCase()).filter(Boolean));
  return esc(t).replace(/(^|[\s(])@([\p{L}\p{N}_.-]{1,30})/gu, (all, pre, n) => nicks.has(n.toLowerCase()) ? `${pre}<b class="at">@${n}</b>` : all);
}
function quoteHtml(m){
  if (!m.reply_to) return '';
  const o = Object.values(S.msgs).flat().find(x => x.id === m.reply_to);
  return `<div class="quote">↪ ${o ? `<b>${esc(o.is_host ? 'Kotatsu Host' : nameOf(o.user_id))}</b> ${o.spoiler ? '(spoiler)' : esc(o.body.slice(0, 90))}` : 'an earlier message'}</div>`;
}
function drawReplyBar(){
  const bar = $('replyBar'), o = S.replyTo && Object.values(S.msgs).flat().find(x => x.id === S.replyTo);
  if (!o) { S.replyTo = null; bar.hidden = true; return; }
  bar.hidden = false; $('replyWho').textContent = `Replying to ${o.is_host ? 'Kotatsu Host' : nameOf(o.user_id)}: ${o.spoiler ? '(spoiler)' : o.body.slice(0, 60)}`;
}
$('replyX').addEventListener('click', () => { S.replyTo = null; drawReplyBar(); });
$('msgs').addEventListener('click', e => {
  const r = e.target.closest('[data-reply]'); if (!r) return;
  if (needSignIn('reply')) return;
  S.replyTo = +r.dataset.reply; drawReplyBar();
  const m = Object.values(S.msgs).flat().find(x => x.id === S.replyTo), inp = $('msg');
  if (m && !m.is_host && m.user_id !== S.me && prof(m.user_id).nick && !inp.value.includes('@' + prof(m.user_id).nick)) inp.value = `@${prof(m.user_id).nick} ` + inp.value;
  inp.focus();
});

// ---------- notifications ----------
let nseen = 0; try { nseen = +localStorage.getItem('kc-nseen') || 0; } catch {}
const notified = new Set(); try { for (const k of JSON.parse(localStorage.getItem('kc-notified') || '[]')) notified.add(k); } catch {}
function notes(){
  if (!S.me) return [];
  const out = [], all = Object.values(S.msgs).flat(), mine = new Set(all.filter(m => m.user_id === S.me).map(m => m.id)), room = r => ROOMS.find(x => x.id === r)?.name || r;
  for (const m of all) {
    if (m.user_id === S.me || m.is_host) continue;
    if (m.reply_to && mine.has(m.reply_to)) out.push({ k: 'r' + m.id, t: ms(m.created_at), text: `${nameOf(m.user_id)} replied to you in #${room(m.room)}: ${m.spoiler ? '(spoiler)' : m.body.slice(0, 80)}`, href: '#chat', room: m.room });
    else if (mentionsMe(m)) out.push({ k: 'm' + m.id, t: ms(m.created_at), text: `${nameOf(m.user_id)} mentioned you in #${room(m.room)}: ${m.spoiler ? '(spoiler)' : m.body.slice(0, 80)}`, href: '#chat', room: m.room });
  }
  const going = new Set(S.rsvps.filter(r => r.user_id === S.me).map(r => r.event_id));
  for (const ev of S.events) {
    const st = evStart(ev), w = evWhat(ev); if (!w) continue;
    if ((going.has(ev.id) || ev.user_id === S.me) && st - Date.now() < 15 * 60e3 && st + 3 * 3600e3 > Date.now()) out.push({ k: 'p' + ev.id, t: Math.min(st - 10 * 60e3, Date.now()), text: st > Date.now() ? `“${ev.title}” starts in ${Math.max(1, Math.round((st - Date.now()) / 60e3))} min` : `“${ev.title}” is on now. Join the room!`, href: '#party-' + ev.id });
    else if (ev.user_id !== S.me && ev.created_at && st > Date.now()) out.push({ k: 'n' + ev.id, t: ms(ev.created_at), text: `${nameOf(ev.user_id)} is hosting “${ev.title}” (${w.title})`, href: '#party-' + ev.id });
  }
  for (const s of S.sugs) if (s.user_id === S.me && s.status !== 'new') out.push({ k: 's' + s.id + s.status, t: ms(s.created_at) + 1, text: `Your idea “${s.title}” was marked ${s.status}.`, href: '#club' });
  for (const p of S.polls) if (p.user_id !== S.me && ms(p.closes_at) > Date.now()) out.push({ k: 'q' + p.id, t: ms(p.created_at), text: `New poll: ${p.question}`, href: '#club' });
  return out.sort((a, b) => b.t - a.t).slice(0, 40);
}
function drawBell(){
  const list = notes(), fresh = list.filter(n => n.t > nseen && !(n.k[0] === 's' && notified.has('seen:' + n.k)));
  $('bellBtn').hidden = !S.me; $('bellBadge').hidden = !fresh.length; $('bellBadge').textContent = fresh.length > 9 ? '9+' : fresh.length;
  if ($('ndlg').open) $('nlist').innerHTML = list.length ? list.map(n => `<li class="${n.t > nseen ? 'new' : ''}"><a href="${esc(n.href)}" data-nroom="${esc(n.room || '')}">${esc(n.text)}</a><time>${esc(fmtTime(n.t))}</time></li>`).join('') : '<li class="note">Nothing yet. Replies, @mentions, party reminders and new polls show up here.</li>';
  // pop-up notifications (phone/computer) for things that just happened
  if (S.loaded && 'Notification' in window && Notification.permission === 'granted' && localStorage.getItem('kc-push') === '1') {
    for (const n of fresh) if (!notified.has(n.k) && Date.now() - n.t < 30 * 60e3) { notified.add(n.k); showNote('Kotatsu Club', n.text, n.href); }
    try { localStorage.setItem('kc-notified', JSON.stringify([...notified].slice(-300))); } catch {}
  }
  const pb = $('pushBtn'); if (pb) { const on = 'Notification' in window && Notification.permission === 'granted' && localStorage.getItem('kc-push') === '1'; pb.textContent = on ? 'Notifications on ✓ (tap to turn off)' : 'Turn on notifications'; pb.hidden = !('Notification' in window) || !S.me; }
}
async function showNote(title, body, href){
  try { const reg = await navigator.serviceWorker?.getRegistration(); if (reg) return reg.showNotification(title, { body, icon: 'icon-192.png', badge: 'icon-192.png', data: { href }, tag: href }); } catch {}
  try { const n = new Notification(title, { body, icon: 'icon-192.png' }); n.onclick = () => { focus(); location.hash = href; }; } catch {}
}
$('bellBtn').addEventListener('click', () => { try { $('ndlg').showModal(); } catch { $('ndlg').setAttribute('open', ''); } drawBell(); nseen = Date.now(); try { localStorage.setItem('kc-nseen', String(nseen)); } catch {} setTimeout(drawBell, 50); });
$('nclose').addEventListener('click', () => $('ndlg').close());
$('ndlg').addEventListener('click', e => { if (e.target === $('ndlg')) return $('ndlg').close(); const a = e.target.closest('a'); if (a) { if (a.dataset.nroom) { S.room = a.dataset.nroom; } $('ndlg').close(); if (a.getAttribute('href') === location.hash) route(); } });
document.addEventListener('click', async e => {
  if (!e.target.closest('#pushBtn')) return;
  if (!('Notification' in window)) return setStatus('This browser can’t show notifications.');
  if (Notification.permission === 'granted' && localStorage.getItem('kc-push') === '1') { localStorage.setItem('kc-push', '0'); drawBell(); return setStatus('Notifications turned off.'); }
  const p = await Notification.requestPermission();
  if (p !== 'granted') return setStatus('Notifications are blocked. You can allow them in your browser settings.');
  localStorage.setItem('kc-push', '1'); for (const n of notes()) notified.add(n.k);
  showNote('Kotatsu Club', 'Notifications are on. We’ll ping you for replies, @mentions and parties.', '#watch'); drawBell();
});
setInterval(drawBell, 30000);

// ---------- Club tab: pick of the week, airing schedule, polls, suggestions ----------
const isoWeek = (d = new Date()) => { const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())); const day = t.getUTCDay() || 7; t.setUTCDate(t.getUTCDate() + 4 - day); const y = t.getUTCFullYear(); const w = Math.ceil(((t - Date.UTC(y, 0, 1)) / 864e5 + 1) / 7); return `${y}-W${String(w).padStart(2, '0')}`; };
function tally(week){ const c = {}; for (const v of S.wvotes) if (v.week === week) c[v.anime_id] = (c[v.anime_id] || 0) + (isMem(v.user_id) ? 2 : 1); return Object.entries(c).map(([id, n]) => ({ a: S.anime.find(x => x.id === id), n })).filter(x => x.a).sort((x, y) => y.n - x.n || x.a.title.localeCompare(y.a.title)); }
function drawPick(){
  const wk = isoWeek(), last = isoWeek(new Date(Date.now() - 7 * 864e5)), t = tally(wk), lw = tally(last)[0], my = S.wvotes.find(v => v.week === wk && v.user_id === S.me);
  const opts = [...S.anime].sort((a, b) => a.title.localeCompare(b.title)).map(a => `<option value="${esc(a.id)}"${my?.anime_id === a.id ? ' selected' : ''}>${esc(a.title)}</option>`).join('');
  const max = t[0]?.n || 1;
  $('pickBox').innerHTML = `${lw ? `<div class="winner">${coverOk(lw.a.cover_url) ? `<img src="${esc(lw.a.cover_url)}" alt="">` : ''}<div><span class="note">Last week’s pick</span><b>${esc(lw.a.title)}</b><span class="note">${lw.n} vote${lw.n === 1 ? '' : 's'}</span></div></div>` : ''}
  <p class="note">Vote for the anime everyone should watch this week. The winner is the show at <b>Friday Night Anime</b> (Fridays 20:00 Vilnius time). Voting resets every Monday.${LEAN ? '' : ' <a href="#membership">Members’</a> votes count double.'}</p>
  ${S.me ? `<form id="pickForm" class="inl"><label class="sr" for="pickSel">Your pick</label><select id="pickSel"><option value="">Choose an anime</option>${opts}</select><button class="btn sm sky">${my ? 'Change vote' : 'Vote'}</button></form>` : '<p class="note">Sign in to vote.</p>'}
  <ol class="bars">${t.slice(0, 8).map(x => `<li><span class="lbl">${esc(x.a.title)}</span><span class="bar"><i style="width:${Math.round(x.n / max * 100)}%"></i></span><b title="points">${x.n}</b></li>`).join('') || '<li class="note">No votes yet this week. Be the first!</li>'}</ol>`;
}
document.addEventListener('submit', async e => {
  if (e.target.id !== 'pickForm') return; e.preventDefault();
  const id = $('pickSel').value; if (!id) return setStatus('Pick an anime first.');
  const { error } = await sb.from('week_votes').upsert({ week: isoWeek(), user_id: S.me, anime_id: id }, { onConflict: 'week,user_id' });
  if (error) return fail(error); setStatus('Vote counted!'); refresh('week_votes');
});

let AIR = null, airDay = 0;
async function loadAiring(){
  const now = Math.floor(Date.now() / 1000), q = 'query($a:Int,$b:Int,$p:Int){Page(page:$p,perPage:50){pageInfo{hasNextPage} airingSchedules(airingAt_greater:$a,airingAt_lesser:$b,sort:TIME){airingAt episode media{id isAdult popularity countryOfOrigin genres title{english romaji} coverImage{large}}}}}';
  const out = [];
  try {
    for (let p = 1; p <= 6; p++) {
      const d = (await al(q, { a: now - 3600, b: now + 7 * 86400, p }))?.Page; if (!d) break;
      out.push(...d.airingSchedules); if (!d.pageInfo?.hasNextPage) break;
    }
  } catch (err) { console.warn(err); }
  AIR = out.filter(s => s.media && !s.media.isAdult && !(s.media.genres || []).some(g => g === 'Ecchi' || g === 'Hentai') && s.media.countryOfOrigin === 'JP' && (s.media.popularity || 0) > 8000);
  drawAiring();
}
function drawAiring(){
  const box = $('airBox'); if (!AIR) { box.innerHTML = '<p class="note">Loading this week’s episodes…</p>'; return; }
  if (!AIR.length) { box.innerHTML = '<p class="note">Couldn’t load the schedule right now.</p>'; return; }
  const days = [...Array(7)].map((_, i) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + i); return d; });
  const dayList = AIR.filter(s => { const t = s.airingAt * 1000, d0 = days[airDay].getTime(); return t >= d0 && t < d0 + 864e5; });
  box.innerHTML = `<div class="daytabs" role="tablist">${days.map((d, i) => `<button type="button" role="tab" aria-selected="${i === airDay}" data-day="${i}">${i === 0 ? 'Today' : d.toLocaleDateString('en-GB', { weekday: 'short' })}</button>`).join('')}</div>
  <ul class="airlist">${dayList.map(s => { const m = s.media, name = m.title.english || m.title.romaji, inLib = S.anime.find(a => a.anilist_id === m.id); return `<li>${coverOk(m.coverImage?.large) ? `<img src="${esc(m.coverImage.large)}" alt="" loading="lazy">` : '<span class="ph"></span>'}<div><b>${esc(name)}</b><span class="note">Episode ${s.episode} · ${new Date(s.airingAt * 1000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</span></div>${inLib ? `<button class="btn sm ghost" type="button" data-openlib="${esc(inLib.id)}">In library</button>` : `<button class="btn sm sky" type="button" data-airadd="${m.id}">＋ Library</button>`}</li>`; }).join('') || '<li class="note">Nothing big airs this day.</li>'}</ul>
  <p class="note">Times are in your time zone. Schedule from <a href="https://anilist.co" target="_blank" rel="noopener">AniList</a>.</p>`;
}
$('airBox').addEventListener('click', async e => {
  const d = e.target.closest('[data-day]'); if (d) { airDay = +d.dataset.day; drawAiring(); return; }
  const ol = e.target.closest('[data-openlib]'); if (ol) { location.hash = '#shelf'; S.openId = ol.dataset.openlib; drawDetail(S.openId); try { $('adlg').showModal(); } catch {} return; }
  const b = e.target.closest('[data-airadd]'); if (!b) return;
  if (needSignIn('add anime')) return;
  b.disabled = true;
  try {
    const m = (await al('query($id:Int){Media(id:$id){id title{english romaji} coverImage{extraLarge large} averageScore episodes seasonYear genres}}', { id: +b.dataset.airadd }))?.Media; if (!m) throw new Error('not found');
    const en = toEntry(m);
    const { error } = await sb.from('anime').insert({ ...en, genre: en.genre || 'Action', status: 'Watching', user_id: S.me });
    if (error) throw error; setStatus(`Added ${en.title} to the library.`); await refresh('anime'); drawAiring();
  } catch (err) { fail(err); b.disabled = false; }
});

function drawPolls(){
  const open = S.polls.filter(p => ms(p.closes_at) > Date.now() - 3 * 864e5).sort((a, b) => ms(b.created_at) - ms(a.created_at));
  $('pollList').innerHTML = open.length ? open.map(p => {
    const vs = S.pvotes.filter(v => v.poll_id === p.id), my = vs.find(v => v.user_id === S.me), closed = ms(p.closes_at) <= Date.now(), showRes = my || closed || !S.me;
    const canDel = S.me && (p.user_id === S.me || S.owner);
    return `<li class="poll"><b>${esc(p.question)}</b><span class="note">by ${esc(nameOf(p.user_id))} · ${vs.length} vote${vs.length === 1 ? '' : 's'} · ${closed ? 'closed' : 'closes ' + esc(fmtTime(p.closes_at))}${canDel ? ` · <button class="del" type="button" data-pdel="${esc(p.id)}">Delete</button>` : ''}</span><div class="opts">${p.options.map((o, i) => { const n = vs.filter(v => v.choice === i).length, pc = vs.length ? Math.round(n / vs.length * 100) : 0; return showRes ? `<button type="button" class="opt res${my?.choice === i ? ' chosen' : ''}" ${closed || !S.me ? 'disabled' : ''} data-vote="${esc(p.id)}" data-i="${i}"><i style="width:${pc}%"></i><span>${esc(o)}</span><b>${pc}%</b></button>` : `<button type="button" class="opt" data-vote="${esc(p.id)}" data-i="${i}"><span>${esc(o)}</span></button>`; }).join('')}</div></li>`;
  }).join('') : '<li class="note">No polls right now. Ask the club something!</li>';
  $('pollForm').hidden = !S.me;
}
$('pollList').addEventListener('click', async e => {
  const d = e.target.closest('[data-pdel]'); if (d) { const { error } = await sb.from('polls').delete().eq('id', d.dataset.pdel); if (error) fail(error); else refresh('polls'); return; }
  const b = e.target.closest('[data-vote]'); if (!b || needSignIn('vote')) return;
  const { error } = await sb.from('poll_votes').upsert({ poll_id: b.dataset.vote, user_id: S.me, choice: +b.dataset.i }, { onConflict: 'poll_id,user_id' });
  if (error) fail(error); else refresh('poll_votes');
});
$('pollForm').addEventListener('submit', async e => {
  e.preventDefault(); if (needSignIn('ask a poll')) return;
  const q = $('pollQ').value.trim(), opts = $('pollO').value.split('\n').map(s => s.trim().slice(0, 60)).filter(Boolean).slice(0, 6);
  if (q.length < 3) return setStatus('Write a question first.');
  if (opts.length < 2) return setStatus('Add at least two answers, one per line.');
  const { error } = await sb.from('polls').insert({ question: q.slice(0, 140), options: opts, user_id: S.me, closes_at: new Date(Date.now() + 7 * 864e5).toISOString() });
  if (error) return fail(error); $('pollQ').value = ''; $('pollO').value = ''; $('pollMore').open = false; setStatus('Poll posted!'); refresh('polls');
});

const SGST = { new: 'New', planned: 'Planned', done: 'Done ✓', declined: 'Not now' };
function drawSugs(){
  const cnt = {}; for (const v of S.svotes) cnt[v.suggestion_id] = (cnt[v.suggestion_id] || 0) + 1;
  const mine = new Set(S.svotes.filter(v => v.user_id === S.me).map(v => v.suggestion_id));
  const order = { planned: 0, new: 1, done: 2, declined: 3 };
  const list = [...S.sugs].sort((a, b) => (order[a.status] - order[b.status]) || ((cnt[b.id] || 0) - (cnt[a.id] || 0)) || ms(b.created_at) - ms(a.created_at));
  $('sugList').innerHTML = list.length ? list.map(s => `<li class="sug st-${esc(s.status)}"><button class="up" type="button" data-sv="${esc(s.id)}" aria-pressed="${mine.has(s.id)}" aria-label="Upvote"><span>▲</span><b>${cnt[s.id] || 0}</b></button><div><b>${esc(s.title)}</b>${s.body ? `<p>${esc(s.body)}</p>` : ''}<span class="note"><span class="chip">${SGST[s.status]}</span> by ${esc(nameOf(s.user_id))} · ${esc(fmtTime(s.created_at))}${S.owner ? ` · <select data-sst="${esc(s.id)}" aria-label="Status">${Object.entries(SGST).map(([k, v]) => `<option value="${k}"${s.status === k ? ' selected' : ''}>${v}</option>`).join('')}</select>` : ''}${S.me && (s.user_id === S.me || S.owner) ? ` · <button class="del" type="button" data-sdel="${esc(s.id)}">Delete</button>` : ''}</span></div></li>`).join('') : '<li class="note">No ideas yet. What should the club add next?</li>';
  $('sugForm').hidden = !S.me;
}
$('sugList').addEventListener('click', async e => {
  const d = e.target.closest('[data-sdel]'); if (d) { const { error } = await sb.from('suggestions').delete().eq('id', d.dataset.sdel); if (error) fail(error); else refresh('suggestions'); return; }
  const b = e.target.closest('[data-sv]'); if (!b || needSignIn('vote on ideas')) return;
  const on = b.getAttribute('aria-pressed') === 'true';
  const { error } = on ? await sb.from('suggestion_votes').delete().match({ suggestion_id: b.dataset.sv, user_id: S.me }) : await sb.from('suggestion_votes').insert({ suggestion_id: b.dataset.sv, user_id: S.me });
  if (error) fail(error); else refresh('suggestion_votes');
});
$('sugList').addEventListener('change', async e => {
  const s = e.target.closest('[data-sst]'); if (!s || !S.owner) return;
  const { error } = await sb.from('suggestions').update({ status: s.value }).eq('id', s.dataset.sst); if (error) fail(error); else refresh('suggestions');
});
$('sugForm').addEventListener('submit', async e => {
  e.preventDefault(); if (needSignIn('suggest an idea')) return;
  const t = $('sugT').value.trim(), b = $('sugB').value.trim();
  if (t.length < 3) return setStatus('Give your idea a short title.');
  const id = crypto.randomUUID();
  const { error } = await sb.from('suggestions').insert({ id, title: t.slice(0, 100), body: b.slice(0, 500) || null, user_id: S.me });
  if (error) return fail(error);
  await sb.from('suggestion_votes').insert({ suggestion_id: id, user_id: S.me });
  $('sugT').value = ''; $('sugB').value = ''; setStatus('Thanks! Your idea is on the board.'); refresh('suggestions'); refresh('suggestion_votes');
});
$('badgeInfo').innerHTML = BADGES.map(b => `<li><span class="bdg">${b[0]} ${esc(b[1])}</span> <span class="note">${esc(b[2])}</span></li>`).join('');
function drawClub(){ drawPick(); drawPolls(); drawSugs(); if (curView === 'club' && AIR === null) { AIR = undefined; loadAiring(); } }

// ---------- loading data ----------
const LOADERS = {
  roles: async () => { const { data } = await sb.from('roles').select('user_id,admin,supporter,banned,supporter_since'); S.roles = {}; for (const r of data || []) S.roles[r.user_id] = r; S.owner = !!S.roles[S.me]?.admin; S.banned = !!S.roles[S.me]?.banned; },
  profiles: async () => { const { data } = await sb.from('profiles').select('*').limit(2000); S.profiles = {}; for (const p of data || []) S.profiles[p.id] = p; },
  anime: async () => { const { data } = await sb.from('anime').select('*').limit(2000); S.anime = data || []; },
  likes: async () => { const { data } = await sb.from('likes').select('anime_id,user_id').limit(10000); S.likes = data || []; },
  videos: async () => { const { data } = await sb.from('videos').select('*').order('created_at', { ascending: false }).limit(300); S.videos = data || []; },
  video_likes: async () => { const { data } = await sb.from('video_likes').select('video_key,user_id').limit(10000); S.vlikes = data || []; },
  video_comments: async () => { const { data } = await sb.from('video_comments').select('*').order('created_at', { ascending: false }).limit(1000); S.vcomments = (data || []).reverse(); },
  events: async () => { const { data } = await sb.from('events').select('*').gte('start_at', new Date(Date.now() - 3 * 3600e3).toISOString()).limit(100); S.events = data || []; },
  rsvps: async () => { const { data } = await sb.from('rsvps').select('event_id,user_id').limit(5000); S.rsvps = data || []; },
  reports: async () => { if (!S.owner) { S.reports = []; return; } const { data } = await sb.from('reports').select('*').order('created_at', { ascending: false }).limit(300); S.reports = data || []; },
  claims: async () => { if (!S.me) { S.claims = []; return; } const { data } = await sb.from('claims').select('*').limit(500); S.claims = data || []; },
  settings: async () => { const { data } = await sb.from('settings').select('key,value'); const g = k => (data || []).find(r => r.key === k)?.value || ''; S.payLink = g('pay_link'); S.subLink = g('sub_link'); S.portalLink = g('portal_link'); S.mediaBase = g('media_base'); S.weekly = g('weekly_party') || 'on'; $('upLimit').textContent = useR2() ? '5 GB' : '50 MB'; },
  episodes: async () => { const { data } = await sb.from('episodes').select('*').order('ep').limit(5000); S.eps = data || []; if ($('artdlg').open && S.artOpen != null) openArt(S.artOpen); },
  user_list: async () => { const { data } = await sb.from('user_list').select('*').limit(20000); S.ulist = data || []; },
  polls: async () => { const { data } = await sb.from('polls').select('*').order('created_at', { ascending: false }).limit(100); S.polls = data || []; },
  poll_votes: async () => { const { data } = await sb.from('poll_votes').select('*').limit(20000); S.pvotes = data || []; },
  week_votes: async () => { const { data } = await sb.from('week_votes').select('*').gte('week', isoWeek(new Date(Date.now() - 8 * 864e5))).limit(20000); S.wvotes = data || []; },
  suggestions: async () => { const { data } = await sb.from('suggestions').select('*').order('created_at', { ascending: false }).limit(500); S.sugs = data || []; },
  suggestion_votes: async () => { const { data } = await sb.from('suggestion_votes').select('*').limit(20000); S.svotes = data || []; },
  subscriptions: async () => { const { data } = await sb.from('subscriptions').select('user_id,status,current_period_end').limit(5000); S.subs = {}; for (const r of data || []) S.subs[r.user_id] = r; }
};
function drawAll(){
  drawTabs(); drawMsgs(); drawShelf(); drawMembers(); drawColors(); fillForm(); drawSupport(); drawMine(); drawPlaylist(); drawParties(); drawSub(); drawOwner(); drawWelcome(); drawAuth(); drawClub(); drawBell(); drawReplyBar(); drawHero();
  if (S.peers.length) drawHere();
}
const timers = {};
function refresh(t){
  return new Promise(res => {
    clearTimeout(timers[t]);
    timers[t] = setTimeout(async () => { try { await LOADERS[t](); } catch (e) { console.warn(e); } drawAll(); res(); }, 150);
  });
}
async function loadAll(){
  try { await sb.rpc('ensure_weekly_party'); } catch {}
  await LOADERS.roles();
  await Promise.all(Object.entries(LOADERS).filter(([k]) => k !== 'roles').map(([, f]) => f().catch(e => console.warn(e))));
  await Promise.all(ROOMS.map(r => loadRoom(r.id)));
  S.loaded = true; drawAll();
  if (S.wantKey) { const k = S.wantKey; S.wantKey = null; watchKey(k); }
  if (location.hash === '#owner' && curView !== 'owner') route();
  if (S.wantParty && S.events.some(x => x.id === S.wantParty)) { const id = S.wantParty; S.wantParty = null; openEvent(id); }
}
let live = null;
function startLive(){
  if (live) sb.removeChannel(live);
  live = sb.channel('kc-db');
  live.on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, onMessage);
  for (const t of Object.keys(LOADERS)) live.on('postgres_changes', { event: '*', schema: 'public', table: t }, () => refresh(t));
  live.subscribe();
}

// ---------- sign in ----------
let authMode = 'in';
function drawAuth(){
  const b = $('signInBtn');
  b.textContent = S.me ? (prof(S.me).nick || 'Me') : 'Sign in';
  b.classList.toggle('ghost', !!S.me);
  $('signOutBtn').hidden = !S.me;
  for (const el of document.querySelectorAll('#sendForm input, #sendForm button')) el.disabled = !!S.me && S.banned;
}
function setMode(m){
  authMode = m;
  $('modeIn').setAttribute('aria-pressed', m === 'in'); $('modeUp').setAttribute('aria-pressed', m === 'up');
  $('aNickL').hidden = m !== 'up'; $('aTerms').hidden = m !== 'up';
  $('aEmail').closest('label').hidden = m === 'reset';
  $('aEmail').required = m !== 'reset';
  $('aPass').autocomplete = m === 'in' ? 'current-password' : 'new-password';
  $('aGo').textContent = m === 'in' ? 'Sign in' : m === 'up' ? 'Create account' : 'Save new password';
  $('aForgot').hidden = m !== 'in';
  $('authDlg').querySelector('.tabs2').hidden = m === 'reset';
  $('authDlg').querySelector('h2').textContent = m === 'reset' ? 'Choose a new password' : 'Join the table';
  $('aErr').textContent = '';
}
function openAuth(m){
  if (!sb) return setStatus('Sign-in isn’t switched on yet.');
  setMode(m); try { $('authDlg').showModal(); } catch { $('authDlg').setAttribute('open', ''); }
}
$('signInBtn').addEventListener('click', () => { if (S.me) location.hash = '#me'; else openAuth('in'); });
$('modeIn').addEventListener('click', () => setMode('in'));
$('modeUp').addEventListener('click', () => setMode('up'));
$('aCancel').addEventListener('click', () => $('authDlg').close());
$('aForgot').addEventListener('click', async () => {
  const email = $('aEmail').value.trim();
  if (!email) { $('aErr').textContent = 'Type your email first, then press this again.'; return $('aEmail').focus(); }
  const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
  $('aErr').textContent = error ? 'Couldn’t send the email. Try again in a minute.' : 'If that email has an account, a reset link is on its way.';
});
$('authForm').addEventListener('submit', async e => {
  e.preventDefault();
  const email = $('aEmail').value.trim(), password = $('aPass').value;
  $('aGo').disabled = true; $('aErr').textContent = '';
  try {
    let r;
    if (authMode === 'in') r = await sb.auth.signInWithPassword({ email, password });
    else if (authMode === 'up') r = await sb.auth.signUp({ email, password, options: { data: { nick: $('aNick').value.trim().slice(0, 30) }, emailRedirectTo: location.origin + location.pathname } });
    else r = await sb.auth.updateUser({ password });
    if (r.error) {
      const m = r.error.message || '';
      $('aErr').textContent = /invalid login/i.test(m) ? 'Wrong email or password.' : /not confirmed/i.test(m) ? 'Confirm your email first: check your inbox.' : /already registered/i.test(m) ? 'That email already has an account. Sign in instead.' : /password/i.test(m) ? 'Pick a longer password (at least 8 characters).' : /rate limit/i.test(m) ? 'Too many tries. Wait a few minutes.' : m || 'That didn’t work.';
      return;
    }
    if (authMode === 'up' && !r.data.session) { $('aErr').textContent = 'Almost there: we sent you an email. Click the link in it to finish.'; return; }
    $('aPass').value = ''; $('authDlg').close();
    if (authMode === 'reset') setStatus('New password saved.');
    if (authMode === 'up') { location.hash = '#me'; }
  } finally { $('aGo').disabled = false; }
});
$('signOutBtn').addEventListener('click', async () => { await sb.auth.signOut(); });

async function onSession(session){
  const id = session?.user?.id || null;
  if (id === S.me && S.loaded) return;
  S.me = id; S.email = session?.user?.email || ''; S.profFilled = false; S.owner = false;
  await loadAll(); startLobby();
}

// ---------- Free to start: official free manga chapters and anime episodes ----------
// Links come from AniList's list of official sites for each title. Nothing here is hosted by the club.
// Only English (or language-neutral) official pages, e.g. not WEBTOON's Thai edition
const engLink = l => okHttps(l.url) && (!l.language || l.language === 'English') && !/webtoons\.com\/(?!en\/)[a-z]{2}(-[a-z]+)?\//i.test(l.url);
const FREE = {}; let freeType = 'MANGA', freeMore = false;
const FREE_SITES = { MANGA: ['MANGA Plus', 'WEBTOON', 'K MANGA'], ANIME: ['YouTube', 'Tubi TV'] };
const FREE_NOTE = {
  MANGA: 'Read for free on official apps and sites. MANGA Plus (by Shueisha) has the first and newest chapters free worldwide. WEBTOON and K MANGA have free chapters too.',
  ANIME: 'Official free episodes from the studios’ own YouTube channels and Tubi. Some only play in certain countries. If one is blocked where you live, try the Crunchyroll or JustWatch links in the show’s details.'
};
async function loadFree(type){
  if (type !== freeType) freeMore = false; freeType = type;
  for (const b of $('ftabs').querySelectorAll('[data-f]')) b.setAttribute('aria-selected', b.dataset.f === type);
  $('fnote').textContent = FREE_NOTE[type];
  if (!FREE[type]) {
    $('fgrid').innerHTML = `<li class="empty">Finding free ${type === 'MANGA' ? 'reads' : 'episodes'}…</li>`;
    const q = 'query($t:MediaType,$p:Int){Page(page:$p,perPage:50){media(type:$t,sort:POPULARITY_DESC,isAdult:false,genre_not_in:["Ecchi","Hentai"],tagCategory_not_in:["Sexual Content"],tag_not_in:["Nudity","Large Breasts"]){id title{english romaji} coverImage{large} externalLinks{site url language}}}}';
    const pages = await Promise.all([1, 2, 3].map(p => al(q, { t: type, p })));
    const out = [], seen = new Set();
    for (const d of pages) for (const m of d?.Page?.media || []) {
      const name = m.title?.english || m.title?.romaji; if (!name || seen.has(m.id)) continue;
      const link = FREE_SITES[type].map(site => (m.externalLinks || []).find(l => l.site === site && engLink(l))).find(Boolean);
      if (!link || !coverOk(m.coverImage?.large)) continue;
      seen.add(m.id); out.push({ name, cover: m.coverImage.large, site: link.site === 'Tubi TV' ? 'Tubi' : link.site, url: link.url });
    }
    FREE[type] = out.length ? out.slice(0, 40) : null;
  }
  const list = FREE[type];
  if (!list) { $('fgrid').innerHTML = '<li class="empty">Couldn’t load the list right now. Try again later.</li>'; FREE[type] = undefined; return; }
  const shown = freeMore ? list : list.slice(0, innerWidth < 700 ? 9 : 12);
  $('fgrid').innerHTML = shown.map(x => `<li><a href="${esc(x.url)}" target="_blank" rel="noopener"><img src="${esc(x.cover)}" alt="${esc(x.name)} cover" loading="lazy"><b>${esc(x.name)}</b><span class="fsite">Free on ${esc(x.site)} ↗</span></a></li>`).join('') + (shown.length < list.length ? `<li class="fmore"><button class="btn ghost" type="button" id="fMore">Show ${list.length - shown.length} more</button></li>` : '');
}
$('ftabs').addEventListener('click', e => { const b = e.target.closest('[data-f]'); if (b) loadFree(b.dataset.f); });
$('fgrid').addEventListener('click', e => { if (e.target.id === 'fMore') { freeMore = true; loadFree(freeType); } });

// ---------- art gallery (AniList trending, official cover art) ----------
const GAL = {};
const imgOk = coverOk;
let galType = 'ANIME';
const plain = t => String(t || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '').replace(/&quot;/g, '"').replace(/&#039;/g, "'").replace(/&amp;/g, '&').replace(/\n{3,}/g, '\n\n').trim();
const gName = m => m.title?.english || m.title?.romaji || '';
async function loadGallery(type){
  galType = type;
  for (const b of $('gtabs').querySelectorAll('[data-g]')) b.setAttribute('aria-selected', b.dataset.g === type);
  if (!GAL[type]) {
    $('ggrid').innerHTML = '<li class="empty">Loading artwork…</li>';
    const query = 'query($t:MediaType){Page(perPage:30){media(type:$t,sort:TRENDING_DESC,isAdult:false,genre_not_in:["Ecchi","Hentai"],tagCategory_not_in:["Sexual Content"],tag_not_in:["Nudity","Large Breasts"]){id title{english romaji native} coverImage{extraLarge large color} bannerImage description(asHtml:false) genres averageScore episodes chapters seasonYear startDate{year} format externalLinks{site url type language}}}}';
    try {
      const d = await al(query, { t: type });
      GAL[type] = d ? (d.Page?.media || []).filter(m => Number.isInteger(m.id)) : null;
    } catch { GAL[type] = null; }
  }
  const list = GAL[type];
  if (!list || !list.length) { $('ggrid').innerHTML = '<li class="empty">Couldn’t load the artwork right now. Try again later.</li>'; $('ghero').hidden = true; GAL[type] = undefined; return; }
  const hi = list.findIndex(m => imgOk(m.bannerImage)), hero = $('ghero');
  if (hi >= 0) { const h = list[hi]; hero.hidden = false; hero.dataset.art = hi; hero.style.backgroundImage = `url("${h.bannerImage}")`; hero.innerHTML = `<span>${esc(gName(h))}</span>`; hero.setAttribute('aria-label', 'Open ' + gName(h)); }
  else hero.hidden = true;
  $('ggrid').innerHTML = list.map((m, i) => { const src = m.coverImage?.extraLarge || m.coverImage?.large; return imgOk(src) ? `<li><button class="gart" type="button" data-art="${i}"><img src="${esc(src)}" alt="${esc(gName(m))} cover art" loading="lazy"><b>${esc(gName(m))}</b></button></li>` : ''; }).join('');
}
const FREE_ALL = ['MANGA Plus', 'WEBTOON', 'K MANGA', 'YouTube', 'Tubi TV'];
function officialLinks(m){
  const ls = (m.externalLinks || []).filter(l => l.type === 'STREAMING' && engLink(l)).slice(0, 8);
  if (!ls.length) return '';
  return `<span class="ww"><b>Official:</b>${ls.map(l => `<a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.site)}${FREE_ALL.includes(l.site) ? ' (free)' : ''}</a>`).join('')}</span>`;
}
function openArt(i){
  const m = GAL[galType]?.[i]; if (!m) return;
  S.artOpen = i;
  const name = gName(m), src = m.coverImage?.extraLarge || m.coverImage?.large, anime = galType === 'ANIME', t = encodeURIComponent(name);
  const year = m.seasonYear || m.startDate?.year;
  const bits = [m.format ? m.format.replace(/_/g, ' ').toLowerCase().replace(/^\w/, c => c.toUpperCase()) : '', year, anime ? (m.episodes ? m.episodes + ' episodes' : '') : (m.chapters ? m.chapters + ' chapters' : ''), Number.isInteger(m.averageScore) ? `★ ${(m.averageScore / 10).toFixed(1)}` : ''].filter(Boolean);
  const inLib = anime && S.anime.find(a => a.anilist_id === m.id || a.title.toLowerCase() === name.toLowerCase());
  const desc = plain(m.description);
  $('artbody').innerHTML = `${imgOk(m.bannerImage) ? `<div class="artban" style="background-image:url('${esc(m.bannerImage)}')"></div>` : ''}<div class="artmain"><img class="artcover" src="${esc(src)}" alt="${esc(name)} cover art"><div class="info"><h3>${esc(name)}</h3>${m.title?.native ? `<span class="note">${esc(m.title.native)}</span>` : ''}<span class="ani">${esc(bits.join(' · '))}</span>${(m.genres || []).length ? `<span class="genres">${m.genres.slice(0, 5).map(g => `<span>${esc(g)}</span>`).join('')}</span>` : ''}<div class="acts">${anime ? (inLib ? `<button class="btn sm ghost" type="button" data-openlib="${esc(inLib.id)}">In the library ✓</button>` : `<button class="btn sm sky" type="button" data-artadd="${i}">＋ Add to library</button>`) : ''}<a class="btn sm ghost" href="https://anilist.co/${anime ? 'anime' : 'manga'}/${m.id}" target="_blank" rel="noopener">More on AniList ↗</a></div>${officialLinks(m)}${anime ? `${watchLinks(t)}${epBlock(m.id, name)}` : ''}</div></div>${desc ? `<p class="artdesc">${esc(desc.length > 900 ? desc.slice(0, 880).replace(/\s+\S*$/, '') + '…' : desc)}</p>` : ''}`;
  try { $('artdlg').showModal(); } catch { $('artdlg').setAttribute('open', ''); }
  $('artdlg').scrollTop = 0;
}
$('gtabs').addEventListener('click', e => { const b = e.target.closest('[data-g]'); if (b) loadGallery(b.dataset.g); });
$('ggrid').addEventListener('click', e => { const b = e.target.closest('[data-art]'); if (b) openArt(+b.dataset.art); });
$('ghero').addEventListener('click', () => openArt(+$('ghero').dataset.art));
$('artclose').addEventListener('click', () => $('artdlg').close());
$('artdlg').addEventListener('click', async e => {
  if (e.target === $('artdlg')) return $('artdlg').close();
  const ol = e.target.closest('[data-openlib]');
  if (ol) { $('artdlg').close(); location.hash = '#shelf'; S.openId = ol.dataset.openlib; drawDetail(S.openId); try { $('adlg').showModal(); } catch {} return; }
  const b = e.target.closest('[data-artadd]'); if (!b) return;
  if (!sb) return setStatus('The library isn’t connected yet.');
  if (needSignIn('add anime')) return;
  const m = GAL[galType]?.[+b.dataset.artadd]; if (!m) return;
  const en = toEntry(m);
  if (S.anime.some(a => a.title.toLowerCase() === en.title.toLowerCase())) { b.textContent = 'In the library ✓'; return; }
  b.disabled = true;
  const { error } = await sb.from('anime').insert({ title: en.title, genre: en.genre || 'Action', status: 'Want to watch', why: null, anilist_id: en.anilist_id, cover_url: en.cover_url, score: en.score, episodes: en.episodes, year: en.year, user_id: S.me });
  b.disabled = false;
  if (error) return fail(error);
  b.textContent = 'Added ✓ (Want to watch)'; b.classList.add('ghost');
  refresh('anime');
  post('general', `Added ${en.title} to the library (want to watch).`).catch(() => {});
});

// ---------- start ----------
// Background: a faded wall of trending anime and manga covers (official art from AniList)
async function drawBgArt(){
  const q = 'query($t:MediaType){Page(perPage:40){media(type:$t,sort:TRENDING_DESC,isAdult:false,genre_not_in:["Ecchi","Hentai"],tagCategory_not_in:["Sexual Content"],tag_not_in:["Nudity","Large Breasts"]){coverImage{medium large}}}}';
  const [an, mg] = await Promise.all([al(q, { t: 'ANIME' }), al(q, { t: 'MANGA' })]);
  const pick = d => (d?.Page?.media || []).map(m => m.coverImage?.large || m.coverImage?.medium).filter(coverOk);
  const A = pick(an), M = pick(mg), mix = [];
  for (let i = 0; i < Math.max(A.length, M.length); i++) { if (A[i]) mix.push(A[i]); if (M[i]) mix.push(M[i]); }
  if (!mix.length) return;
  const n = innerWidth < 700 ? 36 : 72, tiles = [];
  for (let i = 0; i < n; i++) tiles.push(mix[i % mix.length]);
  const box = $('bgart');
  box.innerHTML = tiles.map(u => `<img src="${esc(u)}" alt="" decoding="async">`).join('');
  setTimeout(() => box.classList.add('on'), 200);
}
drawColors(); drawTabs(); drawPlaylist(); route(); loadGallery('ANIME'); loadFree('MANGA'); drawBgArt();
const cfg = window.KC_CONFIG || {};
if (!okHttps(cfg.supabaseUrl) || !cfg.supabaseKey) {
  setStatus('The club’s chat and shelf aren’t switched on yet, but you can already watch.');
  drawAll();
} else {
  sb = createClient(cfg.supabaseUrl, cfg.supabaseKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
  sb.auth.onAuthStateChange((event, session) => {
    if (event === 'PASSWORD_RECOVERY') setTimeout(() => openAuth('reset'), 0);
    setTimeout(() => onSession(session), 0);
  });
  startLive();
}

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});

// ---------- "Get the app" button (installable web app) ----------
let installEvt = null;
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
function drawAppBtn(){ $('appBtn').hidden = standalone(); }
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; drawAppBtn(); });
addEventListener('appinstalled', () => { installEvt = null; drawAppBtn(); setStatus('Installed! Kotatsu Club is on your home screen.'); });
const isAndroid = () => /Android/i.test(navigator.userAgent);
// In-app browsers (opened from another app's link) can't install web apps, but Chrome can
const inAppBrowser = () => /; wv\)|FBAN|FBAV|Instagram|Line\/|Telegram|Snapchat|Claude/i.test(navigator.userAgent) || (isAndroid() && !/Chrome\/|SamsungBrowser|Firefox|EdgA|OPR/i.test(navigator.userAgent));
const chromeIntent = () => `intent://${location.host}/?install=1#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(location.origin + '/?install=1')};end`;
async function doInstall(){ if (!installEvt) return false; installEvt.prompt(); const r = await installEvt.userChoice.catch(() => null); if (r?.outcome === 'accepted') { installEvt = null; $('appdlg').close(); } return true; }
function appDialog(){
  if (installEvt) $('appbody').innerHTML = '<p>Add Kotatsu Club to your home screen. It opens like a normal app.</p><button class="btn" type="button" id="appInstall">Install the app</button>';
  else if (isIOS()) $('appbody').innerHTML = '<ol class="steps"><li>Open this site in <b>Safari</b>.</li><li>Tap the <b>Share</b> button (square with an arrow).</li><li>Tap <b>Add to Home Screen</b>, then <b>Add</b>.</li></ol>';
  else if (isAndroid() && inAppBrowser()) $('appbody').innerHTML = '<p>This page is open inside another app, which can’t install apps. Open it in Chrome and the install button appears straight away.</p><a class="btn" href="' + esc(chromeIntent()) + '">Open in Chrome</a>';
  else if (isAndroid()) $('appbody').innerHTML = '<p>Tap <b>⋮</b> at the top right, then <b>Install app</b> (or <b>Add to Home screen</b>).</p><p class="note">If you already installed it, look for Kotatsu Club on your home screen.</p>';
  else $('appbody').innerHTML = '<p>Click the install icon at the right end of the address bar, or open the browser menu and choose <b>Install Kotatsu Club</b>.</p>';
  try { $('appdlg').showModal(); } catch { $('appdlg').setAttribute('open', ''); }
}
$('appBtn').addEventListener('click', async () => { if (await doInstall()) return; appDialog(); });
$('appbody').addEventListener('click', e => { if (e.target.id === 'appInstall') doInstall(); });
// Arrived from "Open in Chrome": offer the install as soon as Chrome allows it
if (/[?&]install=1/.test(location.search)) { history.replaceState(null, '', location.pathname + location.hash); addEventListener('beforeinstallprompt', () => setTimeout(appDialog, 300), { once: true }); }
$('appclose').addEventListener('click', () => $('appdlg').close());
$('appdlg').addEventListener('click', e => { if (e.target === $('appdlg')) $('appdlg').close(); });
drawAppBtn();
