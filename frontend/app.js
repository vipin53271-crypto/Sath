/* साथ — admin panel v3. Rooms, per-room decoy, gallery, log, chat, presence. */
const {createClient} = supabase;
const sb = createClient(window.SAATH.url, window.SAATH.key);

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => (s == null ? '' : String(s)).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

function toast(t){
  const el = $('#toast'); el.textContent = t; el.classList.add('on');
  clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('on'), 2600);
}

/* ---------- theme ---------- */
const savedTheme = localStorage.getItem('saath-theme') || 'dark';
document.documentElement.dataset.theme = savedTheme;
function themeLabel(){ return document.documentElement.dataset.theme === 'dark' ? 'डार्क' : 'लाइट'; }
function paintTheme(){
  const s = $('#set-theme-sub'); if (s) s.textContent = themeLabel();
}
function toggleTheme(){
  const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = t; localStorage.setItem('saath-theme', t); paintTheme();
}
$('#theme-btn').onclick = toggleTheme;

/* ---------- helpers ---------- */
const basePath = location.pathname.replace(/[^/]*$/, '');
const viewerLink = tok => location.origin + basePath + '?t=' + tok;
const encPath = p => String(p).split('/').map(encodeURIComponent).join('/');
const decoyUrl = p => /^https?:\/\//i.test(p) ? p : (window.SAATH.url + '/storage/v1/object/public/decoy/' + encPath(p));
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
  const r = Math.random()*16|0; return (c==='x'?r:(r&0x3|0x8)).toString(16);
}));
const hhmm = iso => new Date(iso).toLocaleTimeString('en-IN', {hour:'2-digit', minute:'2-digit'});
function fmtTime(iso){ return hhmm(iso); }
function fmtDay(iso){
  const d = new Date(iso), now = new Date();
  const same = (a,b) => a.toDateString() === b.toDateString();
  const y = new Date(now.getTime() - 864e5);
  if (same(d, now)) return 'आज';
  if (same(d, y)) return 'कल';
  return d.toLocaleDateString('hi-IN', {day:'numeric', month:'long'});
}
function fullStamp(iso){
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleDateString('hi-IN', {day:'numeric', month:'short'}) + ', ' + hhmm(iso);
}
function presence(iso){
  if (!iso) return {on:false, text:'अभी तक ऐप नहीं खोला'};
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 90) return {on:true, text:'अभी ऑनलाइन'};
  if (s < 3600) return {on:false, text:'आख़िरी बार ' + Math.max(1, Math.round(s/60)) + ' मिनट पहले'};
  if (s < 86400) return {on:false, text:'आख़िरी बार ' + Math.round(s/3600) + ' घंटे पहले'};
  if (s < 172800) return {on:false, text:'आख़िरी बार कल'};
  return {on:false, text:'आख़िरी बार ' + new Date(iso).toLocaleDateString('hi-IN', {day:'numeric', month:'short'})};
}

/* ---------- state ---------- */
const S = {
  rooms:[], items:{}, cards:[], gallery:[], logs:[], room:null,
  chatTimer:null, tickTimer:null, mode:'saath',
  decoyPick:null,          /* ids chosen for the room being created */
  roomDecoy:null,          /* {mode, link, ids:Set} while editing one room */
  pickTarget:null,         /* 'new' | 'room' — which sheet opened the gallery */
  editCard:null, msg:null, msgs:[]
};

/* ---------- sheets ---------- */
function openSheet(id){ $('#'+id).classList.add('on'); }
function closeSheet(id){ $('#'+id).classList.remove('on'); }
$$('[data-close]').forEach(b => b.onclick = () => {
  if (b.dataset.close === 'sh-chat') return closeChat();
  closeSheet(b.dataset.close);
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') $$('.sheet.on').forEach(s => s.classList.remove('on'));
});

/* ---------- modals ---------- */
function modalInput(modalId, inputId, okId, cancelId){
  return new Promise(resolve => {
    const modal = $('#'+modalId), input = $('#'+inputId);
    const ok = $('#'+okId), cancel = $('#'+cancelId);
    const done = v => { modal.classList.remove('on'); ok.onclick = null; cancel.onclick = null; input.onkeydown = null; resolve(v); };
    ok.onclick = () => done(input.value);
    cancel.onclick = () => done(null);
    input.onkeydown = e => { if (e.key === 'Enter') done(input.value); };
    modal.classList.add('on');
    setTimeout(() => input.focus(), 60);
  });
}
async function askPassword(title, sub){
  $('#gate-title').textContent = title || 'पासवर्ड';
  $('#gate-sub').textContent = sub || 'आगे बढ़ने के लिए एडमिन पासवर्ड डालें।';
  $('#gate-pw').value = '';
  const v = await modalInput('md-gate','gate-pw','gate-ok','gate-cancel');
  return v === null ? null : v.trim();
}
async function askText(title, value, placeholder){
  $('#text-title').textContent = title;
  $('#text-sub').textContent = '';
  $('#text-input').placeholder = placeholder || '';
  $('#text-input').value = value || '';
  const v = await modalInput('md-text','text-input','text-ok','text-cancel');
  return v === null ? null : v.trim();
}
function askMenu(title, options){
  return new Promise(resolve => {
    const box = $('#menu-box');
    box.innerHTML = '<h3 style="margin-bottom:10px">'+esc(title)+'</h3>' +
      options.map((o,i) => '<button class="menuopt'+(o.danger?' danger':'')+'" data-i="'+i+'">'+(o.icon||'')+esc(o.label)+'</button>').join('');
    const close = v => { $('#md-menu').classList.remove('on'); $('#md-menu').onclick = null; resolve(v); };
    box.querySelectorAll('[data-i]').forEach(b => b.onclick = () => close(options[+b.dataset.i].value));
    $('#md-menu').onclick = e => { if (e.target.id === 'md-menu') close(null); };
    $('#md-menu').classList.add('on');
  });
}

/* ---------- password gate for sensitive actions ---------- */
let GATE_UNTIL = 0;
async function gate(reason){
  if (Date.now() < GATE_UNTIL) return true;
  const pw = await askPassword('पासवर्ड', reason);
  if (pw === null) return false;
  if (!pw) { toast('पासवर्ड डालें।'); return false; }
  const {data, error} = await sb.rpc('verify_admin_password', {p_password: pw});
  if (error) { toast('जाँच नहीं हो पाई, फिर कोशिश करें।'); return false; }
  if (!data) { toast('पासवर्ड सही नहीं है।'); return false; }
  GATE_UNTIL = Date.now() + 120000;
  return true;
}

/* ---------- auth ---------- */
function showLogin(){
  $('#s-main').classList.remove('on');
  $('#s-login').classList.add('on');
}
async function enterApp(){
  $('#s-login').classList.remove('on');
  $('#s-main').classList.add('on');
  paintTheme();
  await loadAll();
  sb.rpc('host_ping_all');
  clearInterval(S.tickTimer);
  S.tickTimer = setInterval(() => {
    loadRooms(true);
    sb.rpc('host_ping_all');
    if (S.room) refreshRoomHeader();
  }, 20000);
}
$('#login-btn').onclick = async () => {
  const pw = $('#login-pw').value.trim();
  if (!pw) { toast('पासवर्ड डालें।'); return; }
  const b = $('#login-btn'); b.disabled = true; b.innerHTML = '<span class="loader"></span>';
  const {error} = await sb.auth.signInWithPassword({email: window.SAATH.adminEmail, password: pw});
  b.disabled = false; b.textContent = 'अंदर आएँ';
  if (error) { $('#login-err').style.display = 'block'; return; }
  $('#login-err').style.display = 'none'; $('#login-pw').value = '';
  enterApp();
};
$('#login-pw').addEventListener('keydown', e => { if (e.key === 'Enter') $('#login-btn').click(); });
async function lockNow(){ await sb.auth.signOut(); location.reload(); }
$('#lock-btn').onclick = lockNow;
$('#set-lock').onclick = lockNow;
sb.auth.getSession().then(({data}) => { if (data.session) enterApp(); else showLogin(); });

/* ---------- nav / mode ---------- */
function setMode(m){
  S.mode = m;
  $$('#mode-seg .opt').forEach(o => o.classList.toggle('on', o.dataset.mode === m));
  if (m === 'admin') goPane('admin'); else goPane('home');
}
$$('#mode-seg .opt').forEach(o => o.onclick = () => setMode(o.dataset.mode));
function goPane(name){
  $$('.tab[data-pane]').forEach(t => t.classList.toggle('on', t.dataset.pane === name));
  $$('.pane').forEach(p => p.classList.toggle('on', p.id === 'pane-' + name));
  if (name === 'log') loadLogs();
  if (name === 'rooms') loadRooms();
  if (name === 'home' || name === 'rooms' || name === 'log') {
    S.mode = 'saath';
    $$('#mode-seg .opt').forEach(o => o.classList.toggle('on', o.dataset.mode === 'saath'));
  }
  if (name === 'admin') {
    S.mode = 'admin';
    $$('#mode-seg .opt').forEach(o => o.classList.toggle('on', o.dataset.mode === 'admin'));
  }
}
$$('.tab[data-pane]').forEach(t => t.onclick = () => goPane(t.dataset.pane));
$$('[data-goto]').forEach(b => b.onclick = () => goPane(b.dataset.goto));
$('#new-room-btn').onclick = () => { resetNewForm(); openSheet('sh-new'); };

/* ---------- data ---------- */
async function loadAll(){
  await Promise.all([loadRooms(), loadCards(), loadGallery(), loadLogs()]);
}
async function loadRooms(quiet){
  const [{data:rows, error}, {data:items}] = await Promise.all([
    sb.rpc('rooms_overview'),
    sb.from('items').select('id,media_path,link_url,password,room_name,token,kind,active,max_views,views_used,decoy_mode,decoy_link_url')
  ]);
  if (error) {
    if (!quiet) $('#rooms-list').innerHTML = '<div class="empty">लोड नहीं हुआ।<br><span class="tiny">'+esc(error.message)+'</span></div>';
    return;
  }
  S.rooms = rows || [];
  S.items = {};
  (items || []).forEach(i => S.items[i.id] = i);
  renderRooms(); renderBell();
  if (S.room) refreshRoomHeader();
  const ab = $('#about-rooms');
  if (ab) ab.textContent = S.rooms.length + ' कमरे · ' + S.rooms.reduce((n,r) => n + (r.msg_count||0), 0) + ' संदेश';
}
async function loadCards(){
  const {data, error} = await sb.from('decoy_cards').select('*').order('position', {ascending:true}).order('id', {ascending:true});
  if (error) { $('#decoy-list').innerHTML = '<div class="empty">लोड नहीं हुआ।</div>'; return; }
  S.cards = data || [];
  renderCards();
}
async function loadGallery(){
  const {data, error} = await sb.rpc('gallery_list');
  S.gallery = error ? [] : (data || []);
  renderGallery();
}
async function loadLogs(){
  const {data, error} = await sb.from('logs').select('*').order('at', {ascending:false}).limit(300);
  S.logs = error ? [] : (data || []);
  renderLogs();
}

/* ---------- home: decoy gallery ---------- */
const PENCIL = '<svg viewBox="0 0 24 24"><path d="M4.2 19.8l1-4.2L15.9 4.9a2.2 2.2 0 0 1 3.1 3.1L8.4 18.8l-4.2 1Z"/></svg>';
const DOTS = '<svg viewBox="0 0 24 24"><circle cx="12" cy="5" r="1.5" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="12" cy="19" r="1.5" fill="currentColor" stroke="none"/></svg>';

function renderCards(){
  const box = $('#decoy-list');
  const on = S.cards.filter(c => c.enabled).length;
  $('#decoy-count').textContent = on + ' / ' + S.cards.length;
  $('#decoy-sub').textContent = S.cards.length ? (on + ' कार्ड चालू') : 'अभी कुछ नहीं — कम से कम एक फ़ोटो जोड़ें';
  if (!S.cards.length) {
    box.innerHTML = '<div class="dempty">डिकॉय खाली है। नीचे से गैलरी की फ़ोटो चुनें, अपनी फ़ोटो डालें, या एक लिंक जोड़ें।</div>';
    return;
  }
  box.innerHTML = S.cards.map(c => {
    const isLink = c.kind === 'link';
    const thumb = isLink
      ? '<div class="dtic"><svg viewBox="0 0 24 24"><path d="M10 13a5 5 0 0 0 7 0l2-2a5 5 0 0 0-7-7l-1 1"/><path d="M14 11a5 5 0 0 0-7 0l-2 2a5 5 0 0 0 7 7l1-1"/></svg></div>'
      : '<img class="dt" src="'+decoyUrl(c.path)+'" alt="" loading="lazy">';
    const meta = isLink ? ('लिंक · ' + (c.link_url || '')) : 'फ़ोटो';
    return '<div class="drow'+(c.enabled?'':' off')+'" data-card="'+c.id+'">' + thumb +
      '<div class="dmain"><div class="dcap">'+esc(c.caption || (isLink ? 'लिंक' : 'फ़ोटो'))+'</div>' +
      '<div class="dmeta">'+esc(meta)+'</div></div>' +
      '<button class="switch'+(c.enabled?' on':'')+'" data-toggle="'+c.id+'" aria-label="चालू/बंद"></button>' +
      '<button class="minibtn" data-edit="'+c.id+'" aria-label="बदलें">'+PENCIL+'</button>' +
      '<button class="minibtn" data-more="'+c.id+'" aria-label="और">'+DOTS+'</button>' +
      '</div>';
  }).join('');
  box.querySelectorAll('[data-toggle]').forEach(b => b.onclick = async () => {
    const c = S.cards.find(x => String(x.id) === b.dataset.toggle);
    if (!c) return;
    const {error} = await sb.from('decoy_cards').update({enabled: !c.enabled}).eq('id', c.id);
    if (error) return toast('नहीं बदला।');
    c.enabled = !c.enabled; renderCards();
  });
  box.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => openCardEdit(+b.dataset.edit));
  box.querySelectorAll('[data-more]').forEach(b => b.onclick = () => cardMenu(+b.dataset.more));
}

async function cardMenu(id){
  const c = S.cards.find(x => x.id === id); if (!c) return;
  const pick = await askMenu(c.caption || 'कार्ड', [
    {label:'कैप्शन बदलें', value:'cap'},
    {label:'ऊपर करें', value:'up'},
    {label:'नीचे करें', value:'down'},
    {label:'हटाएँ', value:'del', danger:true}
  ]);
  if (!pick) return;
  if (pick === 'cap') {
    const v = await askText('कैप्शन', c.caption || '', 'जैसे: मामा के घर की छत');
    if (v === null) return;
    const {error} = await sb.from('decoy_cards').update({caption: v}).eq('id', c.id);
    if (error) return toast('नहीं सेव हुआ।');
    c.caption = v; renderCards();
  } else if (pick === 'up' || pick === 'down') {
    const i = S.cards.findIndex(x => x.id === c.id);
    const j = pick === 'up' ? i - 1 : i + 1;
    if (j < 0 || j >= S.cards.length) return;
    const a = S.cards[i], b = S.cards[j];
    const pa = a.position, pb = b.position;
    await sb.from('decoy_cards').update({position: pb}).eq('id', a.id);
    await sb.from('decoy_cards').update({position: pa}).eq('id', b.id);
    if (pa === pb) {
      await sb.from('decoy_cards').update({position: j}).eq('id', a.id);
      await sb.from('decoy_cards').update({position: i}).eq('id', b.id);
    }
    await loadCards();
  } else if (pick === 'del') {
    const yes = await askMenu('यह कार्ड डिकॉय से हट जाएगा।', [
      {label:'हाँ, हटाएँ', value:'yes', danger:true}, {label:'रहने दें', value:null}
    ]);
    if (yes !== 'yes') return;
    if (c.path && !/^https?:\/\//i.test(c.path)) await sb.storage.from('decoy').remove([c.path]);
    const {error} = await sb.from('decoy_cards').delete().eq('id', c.id);
    if (error) return toast('नहीं हटा।');
    toast('हट गया।'); loadCards();
  }
}
function nextPos(){ return S.cards.reduce((m, c) => Math.max(m, c.position || 0), 0) + 10; }

/* ---------- decoy card edit sheet ---------- */
function openCardEdit(id){
  const c = S.cards.find(x => x.id === id); if (!c) return;
  S.editCard = c;
  $('#edit-kind').textContent = c.kind === 'link' ? 'लिंक' : 'फ़ोटो';
  $('#edit-cap').value = c.caption || '';
  $('#edit-link').value = c.link_url || '';
  $('#edit-link-field').style.display = c.kind === 'link' ? '' : 'none';
  $('#edit-photo-field').style.display = c.kind === 'link' ? 'none' : '';
  $('#edit-thumb').innerHTML = c.kind === 'link'
    ? '<div class="linkcard"><div class="ic"><svg viewBox="0 0 24 24" style="width:19px;height:19px;stroke:var(--red);fill:none;stroke-width:1.8"><path d="M10 13a5 5 0 0 0 7 0l2-2a5 5 0 0 0-7-7l-1 1"/><path d="M14 11a5 5 0 0 0-7 0l-2 2a5 5 0 0 0 7 7l1-1"/></svg></div><div style="min-width:0"><div style="font-weight:600;font-size:13.5px">लिंक</div><div class="u" id="edit-thumb-u">'+esc(c.link_url||'')+'</div></div></div>'
    : '<img src="'+decoyUrl(c.path)+'" alt="" style="width:100%;max-height:220px;object-fit:cover;border-radius:16px;border:1px solid var(--line)">';
  openSheet('sh-edit');
}
$('#edit-replace').onclick = () => $('#edit-file').click();
$('#edit-file').onchange = async () => {
  const f = $('#edit-file').files[0]; const c = S.editCard;
  if (!f || !c) return;
  if (f.size > 8*1024*1024) { toast('फ़ोटो 8 MB से छोटी रखें।'); return; }
  if (!(await gate('फ़ोटो बदलने के लिए पासवर्ड डालें।'))) return;
  toast('अपलोड हो रहा है…');
  const ext = (f.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g,'').slice(0,5) || 'jpg';
  const name = 'card/' + uuid() + '.' + ext;
  const up = await sb.storage.from('decoy').upload(name, f, {contentType: f.type || 'image/jpeg'});
  if (up.error) { toast('अपलोड नहीं हुआ।'); return; }
  if (c.path && !/^https?:\/\//i.test(c.path)) await sb.storage.from('decoy').remove([c.path]);
  const {error} = await sb.from('decoy_cards').update({path:name}).eq('id', c.id);
  if (error) { toast('सेव नहीं हुआ।'); return; }
  c.path = name; toast('फ़ोटो बदल गई।'); await loadCards(); openCardEdit(c.id);
  $('#edit-file').value = '';
};
$('#edit-save').onclick = async () => {
  const c = S.editCard; if (!c) return;
  const cap = $('#edit-cap').value.trim();
  const link = $('#edit-link').value.trim();
  if (c.kind === 'link' && !/^https?:\/\//i.test(link)) { toast('पूरा लिंक डालें (https:// से)।'); return; }
  const args = {p_id: c.id, p_caption: cap};
  if (c.kind === 'link') args.p_link_url = link;
  const {error} = await sb.rpc('decoy_card_update', args);
  if (error) { toast('सेव नहीं हुआ।'); return; }
  toast('सेव हो गया।'); closeSheet('sh-edit'); await loadCards();
};
$('#edit-del').onclick = async () => {
  const c = S.editCard; if (!c) return;
  const yes = await askMenu('यह कार्ड डिकॉय से हट जाएगा।', [
    {label:'हाँ, हटाएँ', value:'yes', danger:true}, {label:'रहने दें', value:null}
  ]);
  if (yes !== 'yes') return;
  if (c.path && !/^https?:\/\//i.test(c.path)) await sb.storage.from('decoy').remove([c.path]);
  const {error} = await sb.from('decoy_cards').delete().eq('id', c.id);
  if (error) return toast('नहीं हटा।');
  closeSheet('sh-edit'); toast('हट गया।'); loadCards();
};

/* ---------- add photos / links to the album ---------- */
async function addFromGallery(item){
  if (S.cards.some(c => c.source_path === item.path)) { toast('यह फ़ोटो पहले से डिकॉय में है।'); return; }
  toast('जोड़ रहे हैं…');
  const {data: blob, error} = await sb.storage.from('items').download(item.path);
  if (error || !blob) { toast('फ़ोटो नहीं मिली।'); return; }
  const ext = (item.path.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g,'').slice(0,5) || 'jpg';
  const name = 'card/' + uuid() + '.' + ext;
  const up = await sb.storage.from('decoy').upload(name, blob, {contentType: blob.type || 'image/jpeg', upsert:false});
  if (up.error) { toast('कॉपी नहीं हुई: ' + up.error.message); return; }
  const {error: e2} = await sb.from('decoy_cards').insert({kind:'photo', path:name, source_path:item.path, caption:item.room_name || '', position:nextPos()});
  if (e2) { toast('सेव नहीं हुआ।'); return; }
  toast('डिकॉय में जुड़ गया।');
  await loadCards(); renderGallery();
}

$('#add-photo').onclick = () => {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = 'image/*';
  inp.onchange = async () => {
    const f = inp.files[0]; if (!f) return;
    if (f.size > 8*1024*1024) { toast('फ़ोटो 8 MB से छोटी रखें।'); return; }
    if (!(await gate('फ़ोटो अपलोड करने के लिए पासवर्ड डालें।'))) return;
    toast('अपलोड हो रहा है…');
    const ext = (f.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g,'').slice(0,5) || 'jpg';
    const name = 'card/' + uuid() + '.' + ext;
    const up = await sb.storage.from('decoy').upload(name, f, {contentType: f.type || 'image/jpeg'});
    if (up.error) { toast('अपलोड नहीं हुआ।'); return; }
    const cap = await askText('कैप्शन', '', 'जैसे: पूरा परिवार, होली के रंग में');
    const {error} = await sb.from('decoy_cards').insert({kind:'photo', path:name, caption:cap || '', position:nextPos()});
    if (error) { toast('सेव नहीं हुआ।'); return; }
    toast('जुड़ गया।'); loadCards();
  };
  inp.click();
};

$('#add-link').onclick = async () => {
  const url = await askText('लिंक जोड़ें', '', 'https://…');
  if (!url) return;
  if (!/^https?:\/\//i.test(url)) { toast('पूरा लिंक डालें (https:// से)।'); return; }
  const cap = await askText('लिंक का नाम', '', 'जैसे: हमारी पुरानी एल्बम');
  const {error} = await sb.from('decoy_cards').insert({kind:'link', link_url:url, caption:cap || '', position:nextPos()});
  if (error) { toast('सेव नहीं हुआ।'); return; }
  toast('लिंक जुड़ गया।'); loadCards();
};

$('#add-from-gallery').onclick = () => { S.pickTarget = 'album'; loadGallery(); openSheet('sh-gallery'); };

/* ---------- gallery sheet (add to album, or pick for one room) ---------- */
function renderGallery(){
  const grid = $('#gal-grid');
  const picking = S.pickTarget === 'room' || S.pickTarget === 'new';
  $('#gal-title').textContent = picking ? 'फ़ोटो चुनें' : 'पूरी गैलरी';
  $('#gal-count').textContent = S.gallery.length;
  $('#gal-done').style.display = picking ? '' : 'none';
  $('#gal-hint').textContent = picking
    ? 'इस कमरे के डिकॉय में जो फ़ोटो दिखें, उन्हें चुनें।'
    : 'जो फ़ोटो डिकॉय में डालनी है, उस पर टैप करें।';
  const chosen = picking ? (S.pickTarget === 'new' ? S.decoyPick : (S.roomDecoy && S.roomDecoy.ids)) : null;
  if (!S.gallery.length) { grid.innerHTML=''; $('#gal-empty').style.display='block'; return; }
  $('#gal-empty').style.display = 'none';
  grid.innerHTML = S.gallery.map((g, i) => {
    const inDecoy = S.cards.some(c => c.source_path === g.path);
    const marked = picking && chosen && g.card_id && chosen.has(g.card_id);
    return '<div class="g'+(picking ? (marked?' picked':'') : (inDecoy?' picked':''))+'" data-g="'+i+'"><img data-src="'+esc(g.path)+'" alt="">' +
      (picking ? (marked ? '<span class="tickmark"><svg viewBox="0 0 24 24"><path d="M4 12l5 5L20 6"/></svg></span>' : '')
               : (inDecoy ? '<span class="mark">जुड़ा</span>' : '')) + '</div>';
  }).join('');
  grid.querySelectorAll('[data-g]').forEach(el => el.onclick = () => {
    const g = S.gallery[+el.dataset.g];
    if (g.kind === 'video') { toast('सिर्फ़ फ़ोटो डिकॉय में जा सकती हैं।'); return; }
    if (picking) {
      if (!g.card_id) { toast('यह फ़ोटो पहले डिकॉय में जोड़ें।'); return; }
      const set = S.pickTarget === 'new' ? S.decoyPick : S.roomDecoy.ids;
      if (set.has(g.card_id)) set.delete(g.card_id); else set.add(g.card_id);
      renderGallery(); paintPickSummary();
      return;
    }
    addFromGallery(g);
  });
  grid.querySelectorAll('img[data-src]').forEach(async img => {
    const {data} = await sb.storage.from('items').download(img.dataset.src);
    if (data) img.src = URL.createObjectURL(data);
  });
}
$('#gal-done').onclick = () => { closeSheet('sh-gallery'); };

function paintPickSummary(){
  const n = S.decoyPick ? S.decoyPick.size : 0;
  $('#decoy-pick-title').textContent = n ? (n + ' फ़ोटो चुनी') : 'डिकॉय गैलरी की सारी फ़ोटो';
  $('#decoy-pick-sub').textContent = n ? 'सिर्फ़ यही इस कमरे में दिखेंगी' : 'सभी चालू कार्ड दिखेंगे';
}

/* ---------- decoy preview ---------- */
$('#set-preview').onclick = () => previewAlbum(S.cards.filter(c => c.enabled));
function previewAlbum(cards){
  const feed = $('#preview-feed');
  if (!cards.length) { feed.innerHTML = '<div class="empty">पहले डिकॉय में कुछ जोड़ें।</div>'; }
  else feed.innerHTML = cards.map((c, i) => {
    const delay = 'style="animation-delay:' + (i*55) + 'ms"';
    if (c.kind === 'link') {
      return '<div class="post" '+delay+'><div class="cap"><b>'+esc(c.caption || 'लिंक')+'</b>' +
        '<div class="tiny muted" style="margin-top:3px;word-break:break-all">'+esc(c.link_url)+'</div></div></div>';
    }
    return '<div class="post" '+delay+'><img src="'+decoyUrl(c.path)+'" alt="" loading="lazy">' +
      '<div class="cap"><b>'+esc(c.caption || 'परिवार')+'</b><div class="tiny muted" style="margin-top:3px">परिवार</div></div></div>';
  }).join('');
  openSheet('sh-preview');
}

/* ---------- rooms ---------- */
const KIND_LABEL = {photo:'फ़ोटो', video:'वीडियो', link:'लिंक'};
const DECOY_LABEL = {album:'एल्बम', link:'लिंक'};

async function copy(text){
  try { await navigator.clipboard.writeText(text); toast('लिंक कॉपी हो गया।'); }
  catch(e) { const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove(); toast('लिंक कॉपी हो गया।'); }
}
function shareLink(text){
  if (navigator.share) navigator.share({title:'साथ', text:'यह लिंक आपके लिए है', url:text}).catch(()=>{});
  else copy(text);
}

function renderRooms(){
  const box = $('#rooms-list');
  $('#rooms-count').textContent = S.rooms.length;
  if (!S.rooms.length) {
    box.innerHTML = '<div class="empty">अभी कोई कमरा नहीं।<br>नीचे बीच वाले ＋ से पहला कमरा बनाएँ।</div>';
    return;
  }
  box.innerHTML = S.rooms.map((r, i) => {
    const p = presence(r.last_seen);
    const views = r.max_views == null ? (r.views_used + ' / असीमित') : (r.views_used + ' / ' + r.max_views);
    const left = r.max_views == null ? 'असीमित' : Math.max(0, r.max_views - r.views_used);
    const unread = r.unseen_guest_count || 0;
    const lastLog = r.last_log_at ? (fmtDay(r.last_log_at) + ' ' + fmtTime(r.last_log_at)) : 'कभी नहीं खुला';
    const dm = r.decoy_mode === 'link' ? 'लिंक' : 'एल्बम';
    return '<div class="roomcard" data-room="' + r.id + '" style="animation-delay:' + (i*45) + 'ms">' +
      '<div class="spread"><div style="min-width:0">' +
        '<div class="name">' + esc(r.room_name || 'कमरा') + '</div>' +
        '<div class="presence"><span class="dot' + (p.on?' on':'') + '"></span>' + esc(p.text) + '</div>' +
      '</div><div class="row gap8">' +
        (unread ? '<span class="unread">' + unread + '</span>' : '') +
        '<span class="pill">' + (KIND_LABEL[r.kind] || '') + '</span>' +
        '<button class="minibtn" data-roommore="' + r.id + '" aria-label="और">' + DOTS + '</button>' +
      '</div></div>' +
      '<div class="linkrow"><span>' + esc(viewerLink(r.token)) + '</span><button data-copy="' + esc(r.token) + '">कॉपी</button></div>' +
      '<div class="meta">' +
        '<span>व्यू ' + views + '</span><span>बाकी ' + left + '</span>' +
        '<span class="dtag">डिकॉय: ' + dm + '</span>' +
        '<span style="margin-left:auto">' + esc(lastLog) + '</span>' +
      '</div></div>';
  }).join('');
  box.querySelectorAll('[data-copy]').forEach(b => b.onclick = e => {
    e.stopPropagation(); copy(viewerLink(b.dataset.copy));
  });
  box.querySelectorAll('[data-roommore]').forEach(b => b.onclick = e => {
    e.stopPropagation(); roomMenu(b.dataset.roommore);
  });
  box.querySelectorAll('[data-room]').forEach(el => el.onclick = () => openRoom(el.dataset.room));
}

async function roomMenu(id){
  const r = S.rooms.find(x => x.id === id); if (!r) return;
  const pick = await askMenu(r.room_name || 'कमरा', [
    {label:'कमरा खोलें', value:'open'},
    {label:'लिंक कॉपी करें', value:'copy'},
    {label:'नया लिंक बनाएँ', value:'rotate'},
    {label:'व्यू रीसेट करें', value:'reset'},
    {label:'कमरा हटाएँ', value:'del', danger:true}
  ]);
  if (!pick) return;
  if (pick === 'open') return openRoom(id);
  if (pick === 'copy') return copy(viewerLink(r.token));
  if (pick === 'rotate') return rotateRoomLink(id);
  if (pick === 'reset') {
    const {error} = await sb.rpc('room_reset_views', {p_id:id});
    if (error) return toast('नहीं हुआ।');
    toast('व्यू रीसेट हो गए।'); return loadRooms();
  }
  if (pick === 'del') return deleteRoom(id, r);
}

async function deleteRoom(id, r){
  const yes = await askMenu('"' + (r.room_name || 'कमरा') + '" — कमरा, उसकी चैट और लॉग हमेशा के लिए हट जाएँगे।', [
    {label:'हाँ, हटाएँ', value:'yes', danger:true}, {label:'रहने दें', value:null}
  ]);
  if (yes !== 'yes') return;
  if (!(await gate('कमरा हटाने के लिए पासवर्ड डालें।'))) return;
  const {data:itemRow} = await sb.from('items').select('media_path').eq('id', id).maybeSingle();
  if (itemRow && itemRow.media_path) await sb.storage.from('items').remove([itemRow.media_path]);
  const {data:msgs} = await sb.from('messages').select('media_path').eq('item_id', id).not('media_path','is',null);
  if (msgs && msgs.length) await sb.storage.from('items').remove(msgs.map(m => m.media_path));
  const {error} = await sb.rpc('room_delete', {p_id:id});
  if (error) return toast('नहीं हटा।');
  toast('कमरा हट गया।');
  if (S.room === id) { closeSheet('sh-room'); S.room = null; }
  await loadRooms(); await loadLogs();
}

async function rotateRoomLink(id){
  const r = S.rooms.find(x => x.id === id);
  if (!r) return;
  const yes = await askMenu('"' + (r.room_name || 'कमरा') + '" — पुराना लिंक तुरंत बंद हो जाएगा और नया लिंक बन जाएगा। पुराना कॉपी किया हुआ लिंक दोबारा नहीं खुलेगा।', [
    {label:'हाँ, नया लिंक बनाएँ', value:'yes'}, {label:'रहने दें', value:null}
  ]);
  if (yes !== 'yes') return;
  const {data, error} = await sb.rpc('room_rotate_token', {p_id: id});
  if (error || !data || !data.token) { toast('लिंक नहीं बदला।'); return; }
  toast('नया लिंक बन गया। पुराना लिंक बंद हो गया।');
  await loadRooms(true);
  if (S.room === id) renderRoom();
}

function refreshRoomHeader(){
  const r = S.rooms.find(x => x.id === S.room);
  if (!r) return;
  const p = presence(r.last_seen);
  const rp = $('#room-presence');
  if (rp) rp.innerHTML = '<span class="dot' + (p.on?' on':'') + '"></span>' + esc(p.text);
  const cp = $('#chat-presence');
  if (cp) {
    cp.className = 'p' + (p.on ? ' online' : '');
    cp.innerHTML = '<span class="dot' + (p.on?' on':'') + '"></span>' + esc(p.text);
  }
}

async function openRoom(id){
  S.room = id;
  sb.rpc('host_ping_all');
  await loadRooms(true);
  renderRoom();
  openSheet('sh-room');
}

function renderRoom(){
  const r = S.rooms.find(x => x.id === S.room);
  if (!r) return;
  const it = S.items[r.id] || {};
  $('#room-title').textContent = r.room_name || 'कमरा';
  const body = $('#room-body');
  const views = r.max_views == null ? (r.views_used + ' / असीमित') : (r.views_used + ' / ' + r.max_views);
  const left = r.max_views == null ? 'असीमित' : Math.max(0, r.max_views - r.views_used);
  const link = viewerLink(r.token);
  const dmode = r.decoy_mode === 'link' ? 'लिंक' : 'एल्बम';
  const ddesc = r.decoy_mode === 'link'
    ? (r.decoy_link_url || '')
    : (r.decoy_card_count ? (r.decoy_card_count + ' फ़ोटो') : 'सारी गैलरी की फ़ोटो');

  body.innerHTML =
    '<div id="room-media"></div>' +
    '<div class="roomcard" style="margin:12px 0;box-shadow:none">' +
      '<div class="linkrow" style="margin:0 0 8px">' +
        '<svg viewBox="0 0 24 24" style="width:15px;height:15px;stroke:currentColor;fill:none;stroke-width:1.8"><path d="M10 13a5 5 0 0 0 7 0l2-2a5 5 0 0 0-7-7l-1 1"/><path d="M14 11a5 5 0 0 0-7 0l-2 2a5 5 0 0 0 7 7l1-1"/></svg>' +
        '<span>' + esc(link) + '</span><button id="room-copy">कॉपी</button>' +
      '</div>' +
      '<div class="row gap8">' +
        '<button class="btn primary grow" id="room-chat">चैट</button>' +
        '<button class="btn ghost grow" id="room-share">भेजें</button>' +
      '</div>' +
      '<button class="obtn" id="room-rotate" style="width:100%;margin-top:8px">नया लिंक बनाएँ (पुराना बंद करें)</button>' +
    '</div>' +
    '<div class="card" style="overflow:hidden;margin-bottom:12px">' +
      '<div class="srow"><div class="si"><svg viewBox="0 0 24 24"><rect x="4.5" y="10" width="15" height="10.5" rx="2.6"/><path d="M8 10V7.2a4 4 0 0 1 8 0V10"/></svg></div>' +
        '<div><div class="st">पासवर्ड</div><div class="ss">जो सामने वाला डालेगा</div></div>' +
        '<div class="sa num" style="letter-spacing:1px;color:var(--ink)">' + esc(it.password || '—') + '</div></div>' +
      '<div class="srow"><div class="si"><svg viewBox="0 0 24 24"><path d="M2.5 12S6 6.5 12 6.5 21.5 12 21.5 12 18 17.5 12 17.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.6"/></svg></div>' +
        '<div><div class="st">बाकी व्यू</div><div class="ss">कुल ' + views + '</div></div>' +
        '<div class="sa num" style="color:var(--ink)">' + left + '</div></div>' +
      '<div class="srow" id="room-decoy-row"><div class="si"><svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="3"/><circle cx="8.6" cy="10.2" r="1.5"/><path d="M4 17l5-4 4 3 3-2 4 3"/></svg></div>' +
        '<div style="min-width:0"><div class="st">गलत पासवर्ड पर: ' + dmode + '</div><div class="ss" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:180px">' + esc(ddesc) + '</div></div>' +
        '<div class="sa">बदलें ›</div></div>' +
      '<div class="srow"><div class="si"><svg viewBox="0 0 24 24"><path d="M20 12a7.5 7.5 0 0 1-7.5 7.5c-1.3 0-2.5-.3-3.5-.9L4 20l1.4-4.2A7.5 7.5 0 1 1 20 12Z"/></svg></div>' +
        '<div><div class="st">संदेश</div><div class="ss">' + (r.msg_count || 0) + ' · बना ' + fmtDay(r.created_at) + '</div></div></div>' +
    '</div>' +
    '<div class="btnrow">' +
      '<button class="obtn" id="room-reset">व्यू रीसेट</button>' +
      '<button class="obtn" id="room-more">और</button>' +
    '</div>';

  $('#room-copy').onclick = () => copy(link);
  $('#room-share').onclick = () => shareLink(link);
  $('#room-rotate').onclick = () => rotateRoomLink(r.id);
  $('#room-chat').onclick = () => openChat();
  $('#room-log-btn').onclick = () => openRoomLog();
  $('#room-decoy-row').onclick = () => openRoomDecoy();
  $('#room-reset').onclick = async () => {
    const {error} = await sb.rpc('room_reset_views', {p_id: r.id});
    if (error) return toast('नहीं हुआ।');
    toast('व्यू रीसेट हो गए।'); await loadRooms(true); renderRoom();
  };
  $('#room-more').onclick = async () => {
    const menuItems = [
      {label:'नाम बदलें', value:'name'},
      {label:'पासवर्ड बदलें', value:'pass'},
      {label:'नया लिंक बनाएँ', value:'rotate'}
    ];
    if (r.kind === 'link') menuItems.push({label:'अपलोड लिंक बदलें', value:'link'});
    menuItems.push({label:'कमरा बंद करें / चालू करें', value:'active'});
    menuItems.push({label:'कमरा हटाएँ', value:'del', danger:true});
    const pick = await askMenu(r.room_name || 'कमरा', menuItems);
    if (!pick) return;
    if (pick === 'name') {
      const v = await askText('नया नाम', r.room_name || '', 'कमरे का नाम');
      if (!v) return;
      const {error} = await sb.rpc('room_update', {p_id:r.id, p_room_name:v});
      if (error) return toast('नहीं बदला।');
      toast('नाम बदल गया।'); await loadRooms(true); renderRoom();
    } else if (pick === 'pass') {
      const v = await askText('नया पासवर्ड', it.password || '', 'जो सामने वाला डालेगा');
      if (!v) return;
      const {error} = await sb.rpc('room_update', {p_id:r.id, p_password:v});
      if (error) return toast('नहीं बदला।');
      toast('पासवर्ड बदल गया।'); await loadRooms(true); renderRoom();
    } else if (pick === 'rotate') {
      await rotateRoomLink(r.id);
    } else if (pick === 'link') {
      const v = await askText('नया लिंक', it.link_url || '', 'https://...');
      if (!v) return;
      if (!/^https?:\/\//i.test(v)) return toast('सही लिंक (https://...) डालें।');
      const {error} = await sb.rpc('room_update', {p_id:r.id, p_link_url:v});
      if (error) return toast('लिंक नहीं बदला।');
      toast('अपलोड लिंक बदल गया।'); await loadRooms(true); renderRoom();
    } else if (pick === 'active') {
      const {error} = await sb.rpc('room_update', {p_id:r.id, p_active: !r.active});
      if (error) return toast('नहीं बदला।');
      toast(r.active ? 'कमरा बंद कर दिया।' : 'कमरा चालू कर दिया।');
      await loadRooms(true); renderRoom();
    } else if (pick === 'del') {
      await deleteRoom(r.id, r);
    }
  };

  const mp = $('#room-media');
  if (r.kind === 'link') {
    mp.innerHTML = '<a class="linkcard" href="' + esc(it.link_url || '#') + '" target="_blank" rel="noopener">' +
      '<div class="ic"><svg viewBox="0 0 24 24" style="width:18px;height:18px;stroke:var(--red);fill:none;stroke-width:1.8"><path d="M10 13a5 5 0 0 0 7 0l2-2a5 5 0 0 0-7-7l-1 1"/><path d="M14 11a5 5 0 0 0-7 0l-2 2a5 5 0 0 0 7 7l1-1"/></svg></div>' +
      '<div style="min-width:0"><div style="font-weight:600;font-size:13.5px">लिंक खुलेगा</div>' +
      '<div class="u">' + esc(it.link_url || '') + '</div></div></a>';
  } else if (it.media_path) {
    mp.innerHTML = '<div class="media"><div style="height:180px;display:grid;place-items:center"><span class="loader" style="border-color:rgba(0,0,0,.12);border-top-color:var(--red)"></span></div></div>';
    sb.storage.from('items').download(it.media_path).then(({data}) => {
      if (!data) { mp.innerHTML = '<p class="muted small center">मीडिया नहीं खुला।</p>'; return; }
      const url = URL.createObjectURL(data);
      mp.innerHTML = '<div class="media">' + (r.kind === 'video'
        ? '<video src="' + url + '" controls playsinline preload="metadata"></video>'
        : '<img src="' + url + '" alt="">') + '</div>';
    });
  }
}

/* ---------- per-room decoy ---------- */
async function openRoomDecoy(){
  const r = S.rooms.find(x => x.id === S.room); if (!r) return;
  const {data:rows} = await sb.from('room_decoy_cards').select('card_id').eq('item_id', r.id);
  S.roomDecoy = {mode: r.decoy_mode === 'link' ? 'link' : 'album', link: r.decoy_link_url || '',
                 ids: new Set((rows||[]).map(x => x.card_id))};
  $('#decoy-room-name').textContent = r.room_name || 'कमरा';
  $('#room-decoy-link').value = S.roomDecoy.link;
  paintRoomDecoy();
  openSheet('sh-decoy');
}
function paintRoomDecoy(){
  const d = S.roomDecoy; if (!d) return;
  $$('#room-decoy-seg .opt').forEach(o => o.classList.toggle('on', o.dataset.decoy === d.mode));
  $('#room-decoy-link-field').style.display = d.mode === 'link' ? '' : 'none';
  $('#room-decoy-album-field').style.display = d.mode === 'link' ? 'none' : '';
  const box = $('#room-decoy-cards');
  const cards = S.cards.filter(c => c.kind === 'photo');
  box.innerHTML = cards.length
    ? cards.map(c => {
        const on = d.ids.has(c.id);
        return '<div class="drow" data-rc="' + c.id + '" style="margin-bottom:7px">' +
          '<img class="dt" src="' + decoyUrl(c.path) + '" alt="" loading="lazy">' +
          '<div class="dmain"><div class="dcap">' + esc(c.caption || 'फ़ोटो') + '</div>' +
          '<div class="dmeta">' + (c.enabled ? 'डिकॉय में चालू' : 'बंद') + '</div></div>' +
          '<button class="switch' + (on ? ' on' : '') + '" data-rt="' + c.id + '"></button></div>';
      }).join('')
    : '<div class="dempty">डिकॉय गैलरी में अभी फ़ोटो नहीं हैं।</div>';
  box.querySelectorAll('[data-rt]').forEach(b => b.onclick = () => {
    const id = +b.dataset.rt;
    if (d.ids.has(id)) d.ids.delete(id); else d.ids.add(id);
    paintRoomDecoy();
  });
}
$$('#room-decoy-seg .opt').forEach(o => o.onclick = () => {
  if (!S.roomDecoy) return;
  S.roomDecoy.mode = o.dataset.decoy; paintRoomDecoy();
});
$('#room-decoy-save').onclick = async () => {
  const r = S.rooms.find(x => x.id === S.room); if (!r || !S.roomDecoy) return;
  const d = S.roomDecoy;
  const link = $('#room-decoy-link').value.trim();
  if (d.mode === 'link' && !/^https?:\/\//i.test(link)) { toast('पूरा लिंक डालें (https:// से)।'); return; }
  const ids = d.ids.size ? [...d.ids] : null;
  const {error} = await sb.rpc('room_set_decoy', {p_id:r.id, p_mode:d.mode, p_link_url: d.mode==='link'?link:null, p_card_ids:ids});
  if (error) { toast('सेव नहीं हुआ।'); return; }
  toast('इस कमरे का डिकॉय सेव हो गया।');
  closeSheet('sh-decoy'); await loadRooms(true); renderRoom();
};

/* ---------- log ---------- */
const OUT = {opened:'खोला', wrong_password:'गलत पासवर्ड', exhausted:'व्यू ख़त्म'};
function logRow(l, showRoom){
  const room = S.rooms.find(r => r.id === l.item_id);
  const name = room ? room.room_name : (l.item_title || '—');
  const cls = l.outcome === 'opened' ? 'ok' : (l.outcome === 'wrong_password' ? 'warn' : 'gray');
  const ic = l.outcome === 'opened' ? '✓' : (l.outcome === 'wrong_password' ? '!' : '×');
  const loc = (l.location_granted && l.lat != null)
    ? '<a href="https://www.google.com/maps?q=' + l.lat + ',' + l.lon + '" target="_blank" rel="noopener">लोकेशन</a>'
    : '<span>लोकेशन नहीं</span>';
  return '<div class="logrow" data-logid="' + esc(l.id) + '" style="user-select:none;-webkit-user-select:none">' +
    '<div class="lric ' + cls + '">' + ic + '</div>' +
    '<div style="flex:1;min-width:0">' +
      '<div class="t">' + (showRoom ? '<span data-openroom="' + l.item_id + '" style="cursor:pointer">' + esc(name) + '</span>' : esc(OUT[l.outcome] || l.outcome)) +
        (showRoom ? '<span class="muted" style="font-weight:500"> · ' + esc(OUT[l.outcome] || l.outcome) + '</span>' : '') + '</div>' +
      '<div class="m"><span>' + esc(l.device || '—') + '</span>' + loc +
        (l.video_pct != null ? '<span>वीडियो ' + l.video_pct + '%</span>' : '') + '</div>' +
    '</div>' +
    '<time>' + fmtTime(l.at) + '</time></div>';
}
function bindRoomLinks(scope){
  scope.querySelectorAll('[data-openroom]').forEach(el => el.onclick = () => {
    const row = el.closest('[data-logid]');
    if (row && row.dataset.pressed === '1') { row.dataset.pressed = ''; return; }
    const id = el.dataset.openroom;
    if (!id) return;
    if (S.rooms.some(r => r.id === id)) { openRoom(id); } else { toast('यह कमरा अब नहीं है।'); }
  });
  bindLogLongPress(scope);
}
function bindLogLongPress(scope){
  scope.querySelectorAll('[data-logid]').forEach(el => {
    const id = +el.dataset.logid;
    if (!id) return;
    bindLongPress(el, () => confirmDeleteLog(id));
  });
}
async function confirmDeleteLog(id){
  const l = S.logs.find(x => +x.id === id);
  const label = l ? ((S.rooms.find(r => r.id === l.item_id)?.room_name || l.item_title || 'लॉग') + ' · ' + (OUT[l.outcome] || l.outcome)) : 'यह नोटिफिकेशन';
  const yes = await askMenu('"' + label + '" — इसे हटाना चाहते हैं?', [
    {label:'हाँ, हटाएँ', value:'yes', danger:true}, {label:'रहने दें', value:null}
  ]);
  if (yes !== 'yes') return;
  const {error} = await sb.rpc('log_delete', {p_id: id});
  if (error) { toast('नहीं हटा।'); return; }
  S.logs = S.logs.filter(x => +x.id !== id);
  renderLogs();
  renderBell();
  toast('नोटिफिकेशन हट गया।');
  if ($('#sh-log').classList.contains('on') && S.room) openRoomLog();
}
function renderLogs(){
  const box = $('#log-list');
  if (!S.logs.length) {
    box.innerHTML = '<div class="empty">अभी कोई लॉग नहीं।</div>';
    $('#home-activity').innerHTML = '<div class="empty" style="padding:18px">अभी कुछ नहीं।</div>';
    return;
  }
  let out = '', day = '';
  S.logs.forEach(l => {
    const d = fmtDay(l.at);
    if (d !== day) { out += '<div class="daylabel">' + esc(d) + '</div>'; day = d; }
    out += logRow(l, true);
  });
  box.innerHTML = out;
  bindRoomLinks(box);
  $('#home-activity').innerHTML = S.logs.slice(0, 3).map(l => logRow(l, true)).join('');
  bindRoomLinks($('#home-activity'));
}

async function openRoomLog(){
  const r = S.rooms.find(x => x.id === S.room);
  if (!r) return;
  $('#roomlog-link').textContent = viewerLink(r.token);
  $('#roomlog-copy').onclick = () => copy(viewerLink(r.token));
  const box = $('#roomlog-list');
  box.innerHTML = '<div class="empty">लोड हो रहा है…</div>';
  const {data, error} = await sb.from('logs').select('*').eq('item_id', r.id).order('at', {ascending:false}).limit(200);
  if (error) { box.innerHTML = '<div class="empty">लॉग नहीं खुला।</div>'; return; }
  $('#roomlog-count').textContent = (data || []).length;
  if (!data || !data.length) { box.innerHTML = '<div class="empty">इस कमरे का लिंक अभी किसी ने नहीं खोला।</div>'; openSheet('sh-log'); return; }
  let out = '', day = '';
  data.forEach(l => {
    const d = fmtDay(l.at);
    if (d !== day) { out += '<div class="daylabel">' + esc(d) + '</div>'; day = d; }
    out += logRow(l, false);
  });
  box.innerHTML = out;
  bindLogLongPress(box);
  openSheet('sh-log');
}

/* ---------- chat (admin only: long-press detail + delete) ---------- */
const TICK = '<svg viewBox="0 0 24 24"><path d="M4 12.5l5 5L20 6.5"/></svg>';
const TICK2 = '<svg viewBox="0 0 24 24"><path d="M2 13l4 4L15 8"/><path d="M9 17l3 3L23 8"/></svg>';

async function openChat(){
  const r = S.rooms.find(x => x.id === S.room);
  if (!r) return;
  if (!(await gate('चैट खोलने के लिए एडमिन पासवर्ड डालें।'))) return;
  $('#chat-name').textContent = r.room_name || 'बातचीत';
  sb.rpc('host_ping_all');
  refreshRoomHeader();
  $('#chat-msgs').innerHTML = '<div class="empty">लोड हो रहा है…</div>';
  openSheet('sh-chat');
  await pullChat();
  clearInterval(S.chatTimer);
  S.chatTimer = setInterval(() => { pullChat(); sb.rpc('host_ping_all'); }, 4000);
}
function closeChat(){
  clearInterval(S.chatTimer); S.chatTimer = null;
  closeSheet('sh-chat');
}

async function pullChat(){
  if (!S.room) return;
  const {data, error} = await sb.rpc('chat_host_pull', {p_item: S.room});
  const box = $('#chat-msgs');
  if (error) { box.innerHTML = '<div class="empty">' + esc(error.message) + '</div>'; return; }
  const msgs = (data && data.messages) || [];
  S.msgs = msgs;
  if (!msgs.length) { box.innerHTML = '<div class="empty">अभी कोई संदेश नहीं।</div>'; return; }
  const atBottom = box.scrollTop + box.clientHeight > box.scrollHeight - 80;
  box.innerHTML = msgs.map(m => {
    const mine = m.sender === 'host';
    let media = '';
    if (m.media_path) {
      media = m.media_kind === 'video'
        ? '<video class="bm" data-p="' + esc(m.media_path) + '" controls playsinline preload="metadata"></video>'
        : '<img class="bm" data-p="' + esc(m.media_path) + '" alt="">';
    }
    const state = mine
      ? (m.seen_at ? '<span class="stamp seen">देखा ' + TICK2 + '</span>'
        : (m.delivered_at ? '<span class="stamp">पहुँचा ' + TICK2 + '</span>'
          : '<span class="stamp">भेजा ' + TICK + '</span>'))
      : '<span class="stamp">' + hhmm(m.at) + (m.seen_at ? ' · देखा' : '') + '</span>';
    return '<div class="bub ' + (mine ? 'mine' : 'theirs') + '" data-msg="' + m.id + '">' + media +
      (m.body ? '<div class="txt">' + esc(m.body) + '</div>' : '') + state + '</div>';
  }).join('');
  box.querySelectorAll('[data-p]').forEach(async el => {
    const {data: blob} = await sb.storage.from('items').download(el.dataset.p);
    if (blob) el.src = URL.createObjectURL(blob);
  });
  box.querySelectorAll('[data-msg]').forEach(el => bindLongPress(el, () => openMsgDetail(+el.dataset.msg)));
  if (atBottom) box.scrollTop = box.scrollHeight;
  loadRooms(true);
}

function bindLongPress(el, fn){
  let t = null, moved = false;
  const start = e => {
    moved = false;
    t = setTimeout(() => { if (!moved) { el.dataset.pressed = '1'; fn(); } }, 450);
  };
  const cancel = () => { clearTimeout(t); t = null; };
  el.addEventListener('touchstart', start, {passive:true});
  el.addEventListener('touchmove', () => { moved = true; cancel(); }, {passive:true});
  el.addEventListener('touchend', cancel);
  el.addEventListener('touchcancel', cancel);
  el.addEventListener('mousedown', start);
  el.addEventListener('mouseup', cancel);
  el.addEventListener('mouseleave', cancel);
  el.addEventListener('contextmenu', e => { e.preventDefault(); fn(); });
}

function openMsgDetail(id){
  const m = S.msgs.find(x => x.id === id); if (!m) return;
  S.msg = m;
  $('#msg-who').textContent = m.sender === 'host' ? 'आपने भेजा' : 'सामने वाले ने भेजा';
  $('#msg-text').textContent = m.body || (m.media_kind === 'video' ? 'वीडियो' : 'फ़ोटो');
  $('#msg-sent').textContent = fullStamp(m.at);
  $('#msg-delivered').textContent = m.delivered_at ? fullStamp(m.delivered_at) : 'अभी नहीं पहुँचा';
  $('#msg-seen').textContent = m.seen_at ? fullStamp(m.seen_at) : 'अभी नहीं देखा';
  openSheet('sh-msg');
}
$('#msg-del').onclick = async () => {
  const m = S.msg; if (!m) return;
  const yes = await askMenu('यह संदेश दोनों तरफ़ से हट जाएगा।', [
    {label:'हाँ, हटाएँ', value:'yes', danger:true}, {label:'रहने दें', value:null}
  ]);
  if (yes !== 'yes') return;
  const {data, error} = await sb.rpc('chat_host_delete', {p_msg: m.id});
  if (error) { toast('नहीं हटा।'); return; }
  if (data && data.media_path) await sb.storage.from('items').remove([data.media_path]);
  closeSheet('sh-msg'); toast('संदेश हट गया।'); await pullChat();
};

$('#chat-info').onclick = async () => {
  const r = S.rooms.find(x => x.id === S.room); if (!r) return;
  const p = presence(r.last_seen);
  const mine = S.msgs.filter(m => m.sender === 'host');
  const seen = mine.filter(m => m.seen_at).length;
  await askMenu(r.room_name || 'कमरा', [
    {label:'सामने वाला: ' + p.text, value:null},
    {label:'आपके ' + mine.length + ' संदेशों में से ' + seen + ' देखे गए', value:null}
  ]);
};

async function sendMsg(body, path, kind){
  const {data, error} = await sb.rpc('chat_send_host', {p_item:S.room, p_body:body, p_media_path:path, p_media_kind:kind});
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
  if (f.size > 50*1024*1024) { toast('फ़ाइल 50 MB तक।'); $('#chat-file').value = ''; return; }
  if (!(await gate('फ़ोटो या वीडियो भेजने के लिए पासवर्ड डालें।'))) { $('#chat-file').value=''; return; }
  toast('भेज रहे हैं…');
  const kind = f.type.startsWith('video') ? 'video' : 'photo';
  const safe = f.name.replace(/[^\w.\-]/g, '_');
  const path = S.room + '/chat/' + Date.now() + '_' + safe;
  const up = await sb.storage.from('items').upload(path, f, {upsert:true, contentType:f.type || 'application/octet-stream'});
  if (up.error) { toast('अपलोड नहीं हुआ।'); $('#chat-file').value = ''; return; }
  await sendMsg(null, path, kind);
  $('#chat-file').value = '';
};

/* ---------- new room ---------- */
let KIND = 'photo', VIEWS = 3, DECOY = 'album';
function resetNewForm(){
  KIND = 'photo'; VIEWS = 3; DECOY = 'album';
  S.decoyPick = new Set();
  $('#f-name').value = ''; $('#f-pass').value = ''; $('#f-link').value = ''; $('#f-file').value = '';
  $('#f-decoy-link').value = '';
  $('#create-out').innerHTML = '';
  $$('#kind-seg .opt').forEach(o => o.classList.toggle('on', o.dataset.kind === 'photo'));
  $$('#views-seg .opt').forEach(o => o.classList.toggle('on', o.dataset.v === '3'));
  $$('#decoy-seg .opt').forEach(o => o.classList.toggle('on', o.dataset.decoy === 'album'));
  $('#file-field').style.display = ''; $('#link-field').style.display = 'none';
  $('#decoy-link-field').style.display = 'none'; $('#decoy-album-field').style.display = '';
  $('#f-file').accept = 'image/*';
  const pl = $('#pick-file-label'); if (pl) pl.textContent = 'फ़ाइल चुनें';
  $('#create-btn').disabled = false; $('#create-btn').textContent = 'कमरा बनाएँ';
  paintPickSummary();
}
$$('#kind-seg .opt').forEach(o => o.onclick = () => {
  $$('#kind-seg .opt').forEach(x => x.classList.remove('on')); o.classList.add('on');
  KIND = o.dataset.kind;
  $('#file-field').style.display = KIND === 'link' ? 'none' : '';
  $('#link-field').style.display = KIND === 'link' ? '' : 'none';
  $('#f-file').accept = KIND === 'video' ? 'video/*' : 'image/*';
});
$$('#views-seg .opt').forEach(o => o.onclick = () => {
  $$('#views-seg .opt').forEach(x => x.classList.remove('on')); o.classList.add('on');
  VIEWS = parseInt(o.dataset.v, 10);
});
$$('#decoy-seg .opt').forEach(o => o.onclick = () => {
  $$('#decoy-seg .opt').forEach(x => x.classList.remove('on')); o.classList.add('on');
  DECOY = o.dataset.decoy;
  $('#decoy-link-field').style.display = DECOY === 'link' ? '' : 'none';
  $('#decoy-album-field').style.display = DECOY === 'link' ? 'none' : '';
});
$('#decoy-pick-btn').onclick = () => { S.pickTarget = 'new'; loadGallery(); openSheet('sh-gallery'); };
$('#pick-file').onclick = () => $('#f-file').click();
$('#f-file').onchange = () => {
  const f = $('#f-file').files[0];
  $('#pick-file-label').textContent = f ? f.name.slice(0, 28) : 'फ़ाइल चुनें';
};

$('#create-btn').onclick = async () => {
  const name = $('#f-name').value.trim();
  const pass = $('#f-pass').value.trim();
  const link = $('#f-link').value.trim();
  const file = $('#f-file').files[0];
  const dlink = $('#f-decoy-link').value.trim();
  if (!name) return toast('कमरे का नाम डालें।');
  if (!pass) return toast('पासवर्ड ज़रूरी है।');
  if (KIND !== 'link' && !file) return toast('पहले फ़ाइल चुनें।');
  if (KIND === 'link' && !/^https?:\/\//i.test(link)) return toast('पूरा लिंक डालें।');
  if (DECOY === 'link' && !/^https?:\/\//i.test(dlink)) return toast('डिकॉय के लिए पूरा लिंक डालें।');
  if (!(await gate('नया लिंक बनाने के लिए एडमिन पासवर्ड डालें।'))) return;

  const b = $('#create-btn'); b.disabled = true; b.innerHTML = '<span class="loader"></span>';
  try {
    const id = uuid();
    let media_path = null;
    if (KIND !== 'link') {
      const safe = file.name.replace(/[^\w.\-]/g, '_');
      media_path = id + '/' + safe;
      const up = await sb.storage.from('items').upload(media_path, file, {upsert:true, contentType:file.type || 'application/octet-stream'});
      if (up.error) throw up.error;
    }
    const ids = S.decoyPick && S.decoyPick.size ? [...S.decoyPick] : null;
    const {data, error} = await sb.rpc('create_room', {
      p_id: id, p_kind: KIND, p_room_name: name, p_password: pass,
      p_max_views: VIEWS === 0 ? null : VIEWS,
      p_media_path: media_path,
      p_link_url: KIND === 'link' ? link : null,
      p_decoy_mode: DECOY,
      p_decoy_link_url: DECOY === 'link' ? dlink : null,
      p_decoy_cards: ids
    });
    if (error) throw error;
    const url = viewerLink(data.token);
    $('#create-out').innerHTML =
      '<div class="card pad"><div class="small muted">कमरा बन गया — यही लिंक भेजें:</div>' +
      '<div class="small" style="word-break:break-all;margin:8px 0 12px;color:var(--red)">' + esc(url) + '</div>' +
      '<div class="row gap8"><button class="btn primary grow" id="copy-new">लिंक कॉपी</button>' +
      '<button class="btn ghost" id="share-new">भेजें</button></div>' +
      '<p class="tiny muted" style="margin-top:10px">पासवर्ड: <b>' + esc(pass) + '</b> · व्यू: ' + (VIEWS === 0 ? 'असीमित' : VIEWS) +
      ' · डिकॉय: ' + (DECOY === 'link' ? 'लिंक' : 'एल्बम') + '</p></div>';
    $('#copy-new').onclick = () => copy(url);
    $('#share-new').onclick = () => shareLink(url);
    $('#f-name').value = ''; $('#f-pass').value = ''; $('#f-file').value = ''; $('#f-link').value = ''; $('#f-decoy-link').value = '';
    S.decoyPick = new Set(); paintPickSummary();
    await loadRooms(); await loadLogs();
    toast('कमरा बन गया।');
  } catch (e) {
    const m = String(e.message || e);
    toast(m.toLowerCase().includes('exceeded') || m.toLowerCase().includes('size') ? 'फ़ाइल बहुत बड़ी है।' : 'नहीं बन पाया: ' + m.slice(0, 70));
  }
  b.disabled = false; b.textContent = 'कमरा बनाएँ';
};

/* ---------- notifications ---------- */
function renderBell(){
  const unread = S.rooms.reduce((n,r) => n + (r.unseen_guest_count || 0), 0);
  const today = new Date().toDateString();
  const opens = S.logs.filter(l => l.outcome === 'opened' && new Date(l.at).toDateString() === today).length;
  const n = unread + opens;
  const badge = $('#bell-badge');
  badge.textContent = n > 9 ? '9+' : n;
  badge.classList.toggle('zero', n === 0);

  const body = $('#bell-body');
  if (!body) return;
  $('#bell-count').textContent = n;
  const unreadRooms = S.rooms.filter(r => (r.unseen_guest_count||0) > 0);
  let html = '';
  if (unreadRooms.length) {
    html += '<div class="daylabel">नए संदेश</div>';
    html += unreadRooms.map(r => '<div class="logrow" data-bellroom="' + r.id + '" style="cursor:pointer;user-select:none;-webkit-user-select:none">' +
      '<div class="lric ok">✉</div><div style="flex:1;min-width:0"><div class="t">' + esc(r.room_name || 'कमरा') +
      '</div><div class="m"><span>' + r.unseen_guest_count + ' संदेश नहीं देखे</span></div></div>' +
      '<time>' + (r.last_msg_at ? fmtTime(r.last_msg_at) : '') + '</time></div>').join('');
  }
  const recent = S.logs.slice(0, 12);
  if (recent.length) {
    html += '<div class="daylabel">हाल की गतिविधि</div>' + recent.map(l => logRow(l, true)).join('');
  }
  body.innerHTML = html || '<div class="empty">अभी कुछ नया नहीं।</div>';
  body.querySelectorAll('[data-bellroom]').forEach(el => {
    const rid = el.dataset.bellroom;
    el.onclick = () => {
      if (el.dataset.pressed === '1') { el.dataset.pressed = ''; return; }
      openRoom(rid);
    };
    bindLongPress(el, async () => {
      const r = S.rooms.find(x => x.id === rid);
      const pick = await askMenu((r && r.room_name) || 'नए संदेश', [
        {label:'पढ़ा हुआ चिह्नित करें (हटाएँ)', value:'seen'},
        {label:'कमरा खोलें', value:'open'},
        {label:'रहने दें', value:null}
      ]);
      if (pick === 'open') return openRoom(rid);
      if (pick === 'seen') {
        const {error} = await sb.rpc('chat_host_seen', {p_item: rid});
        if (error) return toast('नहीं हुआ।');
        await loadRooms(true); renderBell(); toast('नोटिफिकेशन हट गया।');
      }
    });
  });
  bindRoomLinks(body);
}
$('#bell-btn').onclick = () => { loadLogs().then(renderBell); openSheet('sh-bell'); };

/* ---------- settings ---------- */
$('#set-theme').onclick = toggleTheme;
$('#set-refresh').onclick = async () => { await loadAll(); toast('रीफ़्रेश हो गया।'); };
$('#log-refresh').onclick = loadLogs;
$('#more-btn').onclick = async () => {
  const pick = await askMenu('साथ · एडमिन', [
    {label:'पैनल लॉक करें', value:'lock'},
    {label:'थीम बदलें', value:'theme'},
    {label:'नकली गैलरी देखें', value:'preview'},
    {label:'लॉग रीफ़्रेश करें', value:'refresh'}
  ]);
  if (!pick) return;
  if (pick === 'lock') return lockNow();
  if (pick === 'theme') return toggleTheme();
  if (pick === 'preview') return previewAlbum(S.cards.filter(c => c.enabled));
  if (pick === 'refresh') { await loadAll(); toast('रीफ़्रेश हो गया।'); }
};

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && $('#s-main').classList.contains('on')) loadRooms(true);
});
