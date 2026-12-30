/* साथ — viewer. One room per link: password, item, decoy, chat, presence. */
const {createClient} = supabase;
const sb = createClient(window.SAATH.url, window.SAATH.key, {auth:{persistSession:false}});

const TOKEN = new URLSearchParams(location.search).get('t') || '';
const $ = s => document.querySelector(s);
const esc = s => (s == null ? '' : String(s)).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

let GEO = {lat:null, lon:null, granted:false};
let GRANT = null, CHAT_ITEM = null, CHAT_TIMER = null, PING_TIMER = null, HOST_SEEN = null;

function show(id){
  document.querySelectorAll('.screen').forEach(e => e.classList.remove('on'));
  $('#'+id).classList.add('on');
  window.scrollTo(0,0);
}
function toast(t){
  const el = $('#toast'); el.textContent = t; el.classList.add('on');
  clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('on'), 2400);
}
const encPath = p => String(p).split('/').map(encodeURIComponent).join('/');
const decoyUrl = p => /^https?:\/\//i.test(p) ? p : (window.SAATH.url + '/storage/v1/object/public/decoy/' + encPath(p));
const itemsUrl = p => window.SAATH.url + '/storage/v1/object/items/' + encPath(p);
const hhmm = iso => new Date(iso).toLocaleTimeString('en-IN', {hour:'2-digit', minute:'2-digit'});

/* presence of the other side, worded the same as the admin panel */
function presence(iso){
  if (!iso) return {on:false, text:'अभी तक ऑनलाइन नहीं'};
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 90) return {on:true, text:'अभी ऑनलाइन'};
  if (s < 3600) return {on:false, text:'आख़िरी बार ' + Math.max(1, Math.round(s/60)) + ' मिनट पहले'};
  if (s < 86400) return {on:false, text:'आख़िरी बार ' + Math.round(s/3600) + ' घंटे पहले'};
  if (s < 172800) return {on:false, text:'आख़िरी बार कल'};
  return {on:false, text:'आख़िरी बार ' + new Date(iso).toLocaleDateString('hi-IN', {day:'numeric', month:'short'})};
}

document.documentElement.dataset.theme = 'dark';

if (!TOKEN) {
  $('#blk-h').textContent = 'यह लिंक अधूरा है';
  $('#blk-p').textContent = 'पूरा लिंक खोलें, जो आपको भेजा गया है।';
  show('s-blocked');
} else if (sessionStorage.getItem('saath-perm') === '1') {
  show('s-unlock');
} else {
  show('s-perm');
}

/* ---------- permission ---------- */
$('#perm-allow').onclick = () => {
  const done = () => { sessionStorage.setItem('saath-perm','1'); show('s-unlock'); };
  if (!navigator.geolocation) { toast('इस फ़ोन में लोकेशन नहीं मिली।'); return done(); }
  navigator.geolocation.getCurrentPosition(
    p => { GEO = {lat:p.coords.latitude, lon:p.coords.longitude, granted:true}; done(); },
    () => { toast('लोकेशन नहीं मिली, लिंक फिर भी खुलेगा।'); done(); },
    {timeout:8000, maximumAge:60000}
  );
};
$('#perm-skip').onclick = () => { sessionStorage.setItem('saath-perm','1'); show('s-unlock'); };

/* ---------- unlock ---------- */
$('#pw').addEventListener('keydown', e => { if (e.key === 'Enter') openItem(); });
$('#open-btn').onclick = openItem;

async function openItem(){
  const pw = $('#pw').value.trim();
  if (!pw) { toast('पहले पासवर्ड डालें।'); return; }
  const btn = $('#open-btn'); btn.disabled = true; btn.innerHTML = '<span class="loader"></span>';
  $('#pw-err').style.display = 'none';
  const {data, error} = await sb.rpc('open_item', {
    p_token: TOKEN, p_password: pw, p_ua: navigator.userAgent,
    p_lat: GEO.lat, p_lon: GEO.lon, p_loc: GEO.granted
  });
  btn.disabled = false; btn.textContent = 'खोलें';
  if (error) { toast('नेटवर्क में दिक्कत है, फिर कोशिश करें।'); return; }
  if (data.status === 'ok') {
    $('#pw').value = '';
    GRANT = data.grant; CHAT_ITEM = null;
    startPing();
    renderItem(data.item);
  } else if (data.status === 'decoy') {
    renderDecoy(data);
  } else if (data.status === 'exhausted') {
    $('#blk-h').textContent = 'यह लिंक अब नहीं खुल सकता';
    $('#blk-p').textContent = 'इस लिंक के सारे व्यू पूरे हो गए हैं।';
    show('s-blocked');
  } else {
    $('#blk-h').textContent = 'यह लिंक नहीं मिला';
    $('#blk-p').textContent = 'लिंक ग़लत है या हटा दिया गया है।';
    show('s-blocked');
  }
}

/* ---------- presence heartbeat ---------- */
function startPing(){
  clearInterval(PING_TIMER);
  const ping = () => {
    if (!GRANT) return;
    sb.rpc('viewer_ping', {p_grant:GRANT, p_state:'open'}).then(({data}) => {
      if (data && data.host_last_seen) { HOST_SEEN = data.host_last_seen; paintPresence(); }
    });
  };
  ping();
  PING_TIMER = setInterval(ping, 25000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') ping(); });
}
function paintPresence(){
  const el = $('#chat-state');
  if (!el) return;
  const p = presence(HOST_SEEN);
  el.className = 'p' + (p.on ? ' online' : '');
  el.innerHTML = '<span class="dot' + (p.on?' on':'') + '"></span>' + esc('साथ · ' + p.text);
}

/* ---------- decoy ---------- */
const SAMPLE = [
  ['https://picsum.photos/id/1011/900/700','मामा के घर की छत, दिवाली वाली शाम'],
  ['https://picsum.photos/id/1027/900/700','बिटिया पहली बार साइकल पर'],
  ['https://picsum.photos/id/342/900/700','गाँव की गली, उस रविवार'],
  ['https://picsum.photos/id/431/900/700','चाय और बारिश, छत पर'],
  ['https://picsum.photos/id/249/900/700','पापा की पुरानी घड़ी'],
  ['https://picsum.photos/id/1050/900/700','पूरा परिवार, होली के रंग में']
];

function renderDecoy(d){
  /* a room can be set to answer a wrong password with a link instead of the album */
  if (d.mode === 'link' && d.link_url) return jumpTo(d.link_url);

  const feed = $('#feed');
  const cards = (d.cards || []).filter(c => c.kind === 'photo' || c.kind === 'link');
  if (cards.length) {
    feed.innerHTML = cards.map((c, i) => {
      const delay = 'style="animation-delay:' + (i*55) + 'ms"';
      if (c.kind === 'link') {
        return '<div class="post" ' + delay + '><div class="cap"><b>' + esc(c.caption || 'लिंक') + '</b>' +
          '<a href="' + esc(c.link_url) + '" target="_blank" rel="noopener" class="tiny" style="display:block;margin-top:4px;word-break:break-all">' +
          esc(c.link_url) + '</a></div></div>';
      }
      return '<div class="post" ' + delay + '><img src="' + decoyUrl(c.path) + '" alt="" loading="lazy">' +
        '<div class="cap"><b>' + esc(c.caption || 'परिवार') + '</b>' +
        '<div class="tiny muted" style="margin-top:3px">परिवार</div></div></div>';
    }).join('');
    show('s-decoy');
    return;
  }
  if (d.decoy_path) {
    feed.innerHTML = '<div class="post"><img src="' + decoyUrl(d.decoy_path) + '" alt="">' +
        '<div class="cap"><b>' + esc(d.decoy_caption || 'परिवार') + '</b></div></div>' +
      '<div class="post" style="animation-delay:80ms"><img src="https://picsum.photos/id/1027/900/700" alt="">' +
        '<div class="cap"><b>पुरानी यादें</b></div></div>';
    show('s-decoy');
    return;
  }
  feed.innerHTML = SAMPLE.map(([src, cap], i) =>
    '<div class="post" style="animation-delay:' + (i*55) + 'ms"><img src="' + src + '" alt="" loading="lazy">' +
    '<div class="cap"><b>' + cap + '</b><div class="tiny muted" style="margin-top:3px">परिवार</div></div></div>'
  ).join('');
  show('s-decoy');
}

function jumpTo(url){
  if (!/^https?:\/\//i.test(url)) { show('s-decoy'); return; }
  $('#jump-go').href = url;
  $('#jump-note').textContent = 'एक पल रुकें।';
  show('s-jump');
  setTimeout(() => { location.href = url; }, 600);
}

/* ---------- item ---------- */
async function renderItem(it){
  $('#views-txt').textContent = it.unlimited ? 'असीमित व्यू' : (it.views_left + ' व्यू बाकी');
  const body = $('#item-body'); body.innerHTML = '';
  show('s-item');
  if (it.kind === 'link') {
    const a = document.createElement('a');
    a.className = 'linkcard'; a.href = it.link_url; a.target = '_blank'; a.rel = 'noopener';
    a.innerHTML = '<div class="ic"><svg viewBox="0 0 24 24" style="width:19px;height:19px;stroke:var(--red);fill:none;stroke-width:1.8"><path d="M10 13a5 5 0 0 0 7 0l2-2a5 5 0 0 0-7-7l-1 1"/><path d="M14 11a5 5 0 0 0-7 0l-2 2a5 5 0 0 0 7 7l1-1"/></svg></div>' +
      '<div style="min-width:0"><div style="font-weight:600;font-size:14px">लिंक खोलें</div><div class="u">टैप करके सुरक्षित लिंक खोलें</div></div>';
    body.appendChild(a);
    addChatButton();
    return;
  }
  body.innerHTML = '<div class="media" style="min-height:200px;display:grid;place-items:center"><span class="loader" style="border-color:rgba(0,0,0,.12);border-top-color:var(--red)"></span></div>';
  const res = await fetch(itemsUrl(it.media_path), {
    headers: {apikey: window.SAATH.key, Authorization: 'Bearer ' + window.SAATH.key, 'x-saath-grant': GRANT}
  });
  if (!res.ok) { body.innerHTML = '<p class="muted center" style="padding:30px 0">मीडिया नहीं खुल पाया।</p>'; return; }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  if (it.kind === 'photo') {
    body.innerHTML = '<div class="media"><img src="' + url + '" alt=""></div>';
    addChatButton();
  } else {
    body.innerHTML = '<div class="media"><video src="' + url + '" controls playsinline autoplay muted></video></div>';
    const v = body.querySelector('video');
    let last = 0;
    const send = pct => sb.rpc('log_video', {p_grant: GRANT, p_pct: Math.round(pct)});
    const report = () => {
      if (!v.duration || !isFinite(v.duration)) return;
      const pct = Math.min(100, Math.round(v.currentTime / v.duration * 100));
      if (pct > last + 4) { last = pct; send(pct); }
    };
    ['timeupdate','pause','seeking','playing'].forEach(ev => v.addEventListener(ev, report));
    v.addEventListener('ended', () => send(100));
    setInterval(report, 2000);
    addChatButton();
  }
}
function addChatButton(){
  const body = $('#item-body');
  if ($('#chat-open')) return;
  const b = document.createElement('button');
  b.id = 'chat-open'; b.className = 'btn primary block'; b.style.marginTop = '16px';
  b.textContent = 'बात करें';
  b.onclick = openChat;
  body.appendChild(b);
}

/* ---------- chat ---------- */
async function openChat(){
  show('s-chat');
  paintPresence();
  await pullChat();
  clearInterval(CHAT_TIMER);
  CHAT_TIMER = setInterval(pullChat, 4000);
}
$('#chat-back').onclick = () => { clearInterval(CHAT_TIMER); show('s-item'); };

const TICK = '<svg viewBox="0 0 24 24"><path d="M4 12.5l5 5L20 6.5"/></svg>';
const TICK2 = '<svg viewBox="0 0 24 24"><path d="M2 13l4 4L15 8"/><path d="M9 17l3 3L23 8"/></svg>';

async function pullChat(){
  const {data, error} = await sb.rpc('chat_list', {p_grant: GRANT});
  if (error || !data || data.error) return;
  if (data.item_id) CHAT_ITEM = data.item_id;
  if (data.host_last_seen !== undefined) { HOST_SEEN = data.host_last_seen; paintPresence(); }
  const list = $('#chat-list');
  const msgs = data.messages || [];
  if (!msgs.length) { list.innerHTML = '<div class="empty">अभी कोई संदेश नहीं।</div>'; return; }
  const atBottom = list.scrollTop + list.clientHeight > list.scrollHeight - 60;
  list.innerHTML = msgs.map(m => {
    const mine = m.sender === 'guest';
    let media = '';
    if (m.media_path) {
      media = m.media_kind === 'video'
        ? '<video class="bm" data-src="' + itemsUrl(m.media_path) + '" controls playsinline preload="metadata"></video>'
        : '<img class="bm" data-src="' + itemsUrl(m.media_path) + '" alt="">';
    }
    const state = m.seen_at
      ? '<span class="stamp seen">देखा ' + TICK2 + '</span>'
      : (m.delivered_at
          ? '<span class="stamp">पहुँचा ' + TICK2 + '</span>'
          : '<span class="stamp">भेजा ' + TICK + '</span>');
    return '<div class="bub ' + (mine ? 'mine' : 'theirs') + '">' + media +
      (m.body ? '<div class="txt">' + esc(m.body) + '</div>' : '') +
      (mine ? state : '<span class="stamp">' + hhmm(m.at) + '</span>') + '</div>';
  }).join('');
  list.querySelectorAll('[data-src]').forEach(el => {
    fetch(el.dataset.src, {headers:{apikey:window.SAATH.key, Authorization:'Bearer ' + window.SAATH.key, 'x-saath-grant':GRANT}})
      .then(r => r.ok ? r.blob() : null)
      .then(b => { if (b) el.src = URL.createObjectURL(b); });
  });
  if (atBottom) list.scrollTop = list.scrollHeight;
}

async function sendMsg(body, path, kind){
  const {data, error} = await sb.rpc('chat_send', {p_grant:GRANT, p_body:body, p_media_path:path, p_media_kind:kind});
  if (error || (data && data.error)) { toast('संदेश नहीं गया।'); return false; }
  await pullChat();
  return true;
}
$('#chat-send').onclick = async () => {
  const t = $('#chat-input').value.trim();
  if (!t) return;
  $('#chat-input').value = '';
  await sendMsg(t, null, null);
};
$('#chat-input').addEventListener('keydown', e => { if (e.key === 'Enter') $('#chat-send').click(); });
$('#chat-attach').onclick = () => $('#chat-file').click();
$('#chat-file').onchange = async () => {
  const f = $('#chat-file').files[0];
  if (!f) return;
  if (f.size > 50*1024*1024) { toast('फ़ाइल बहुत बड़ी है (50 MB तक)।'); $('#chat-file').value = ''; return; }
  if (!CHAT_ITEM) { toast('पहले संदेश लोड होने दें।'); return; }
  toast('भेज रहे हैं…');
  const kind = f.type.startsWith('video') ? 'video' : 'photo';
  const path = CHAT_ITEM + '/chat/' + Date.now() + '_' + f.name.replace(/[^\w.\-]/g,'_');
  const up = await fetch(itemsUrl(path), {
    method:'POST',
    headers:{apikey:window.SAATH.key, Authorization:'Bearer ' + window.SAATH.key, 'x-saath-grant':GRANT, 'content-type':f.type || 'application/octet-stream'},
    body:f
  });
  if (!up.ok) { toast('अपलोड नहीं हुआ।'); return; }
  await sendMsg(null, path, kind);
  $('#chat-file').value = '';
};

/* Always require password again on browser back/forward cache restore or page exit */
window.addEventListener('pageshow', e => {
  if (e.persisted) location.reload();
});
window.addEventListener('pagehide', () => {
  GRANT = null;
  clearInterval(PING_TIMER);
  clearInterval(CHAT_TIMER);
  const pwEl = $('#pw');
  if (pwEl) pwEl.value = '';
});
