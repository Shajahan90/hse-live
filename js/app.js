import { CONFIG } from './config.js';
import { db, isoDate, addDays, parseDate, outboxCount } from './db.js';
import { FORMS, LISTS, TABLES, fmtN, band, classOf } from './forms.js';
import { renderDashboard } from './dashboard.js';

const $ = (s, el = document) => el.querySelector(s);
const view = $('#view');
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const state = { user: null, masters: { projects: [], zones: [], contractors: [] }, cache: {}, cacheAt: 0 };

// ---------- helpers ----------
export function toast(msg, ms = 2600) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), ms);
}
export function fmtDate(s) {
  if (!s) return '–';
  return parseDate(s).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}
export function timeAgo(iso) {
  const m = Math.round((Date.now() - new Date(iso)) / 60000);
  if (m < 1) return 'just now'; if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60); if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24); return `${d} day${d > 1 ? 's' : ''} ago`;
}
export function riskBadge(score) {
  const b = band(score); if (!b) return '';
  return `<span class="rb rb-${b.key}" title="${esc(b.action)}">${score} · ${esc(b.name)}</span>`;
}
let loading = null;
export async function loadAll(force = false) {
  if (!force && state.cacheAt && Date.now() - state.cacheAt < 60000) return state.cache;
  if (loading) return loading;
  loading = (async () => {
    const res = await Promise.all(TABLES.map(t => db.list(t)));
    TABLES.forEach((t, i) => state.cache[t] = res[i]);
    state.cacheAt = Date.now();
    return state.cache;
  })().finally(() => { loading = null; });
  return loading;
}
const canWrite = () => ['officer', 'admin'].includes(state.user?.role);
export const projName = code => state.masters.projects.find(p => p.code === code)?.name || code || '';

function openModal(html) {
  $('#modal-body').innerHTML = html;
  const m = $('#modal'); if (!m.open) m.showModal();
  return m;
}
function closeModal() { $('#modal').close(); }
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal' || e.target.closest('[data-close]')) closeModal(); });

// ---------- network status + outbox ----------
function updateNet() {
  const n = $('#net'), q = outboxCount();
  if (!navigator.onLine) { n.hidden = false; n.textContent = q ? `Offline · ${q} waiting` : 'Offline'; }
  else if (q) { n.hidden = false; n.textContent = `${q} waiting to send`; }
  else n.hidden = true;
}
async function flush() {
  if (!navigator.onLine) return updateNet();
  const sent = await db.flushOutbox().catch(() => 0);
  if (sent) { toast(`${sent} saved entr${sent === 1 ? 'y' : 'ies'} sent`); state.cacheAt = 0; }
  updateNet();
}
addEventListener('online', flush);
addEventListener('offline', updateNet);

// ---------- router ----------
async function route() {
  const h = location.hash.replace(/^#\/?/, '');
  const [page, arg] = h.split('/');
  if (h.includes('type=recovery')) return viewNewPassword();
  if (!state.user) return viewLogin();
  const tabs = $('#tabs'); tabs.hidden = false;
  $('[data-tab="home"]', tabs).hidden = !canWrite();
  const target = page || (canWrite() ? 'home' : 'dashboard');
  tabs.querySelectorAll('a').forEach(a => a.classList.toggle('on', a.dataset.tab === (page === 'form' ? 'home' : target)));
  document.body.dataset.page = target;
  window.scrollTo(0, 0);
  try {
    if (target === 'home') return viewHome();
    if (target === 'form') return viewForm(arg);
    if (target === 'dashboard') return renderDashboard(view);
    if (target === 'records') return viewRecords(arg);
    if (target === 'settings') return viewSettings();
    location.hash = '#/';
  } catch (e) { view.innerHTML = `<div class="card"><h2>Something went wrong</h2><p class="err">${esc(e.message)}</p></div>`; console.error(e); }
}
addEventListener('hashchange', route);

// ---------- login ----------
function loginHead() {
  return `<div class="login-head">${CONFIG.LOGO ? `<img src="${esc(CONFIG.LOGO)}" alt="${esc(CONFIG.CLIENT)} logo" class="login-logo">` : ''}
    <div><h1>${esc(CONFIG.APP_NAME)}</h1><p class="tagline">${esc(CONFIG.TAGLINE || '')}</p><p class="muted">Site OSH data capture and live performance dashboard · aligned to the ${esc(CONFIG.CLIENT)} OSH Management System</p></div></div>`;
}
function viewLogin() {
  $('#tabs').hidden = true; $('#user-btn').hidden = true;
  document.body.dataset.page = 'login';
  if (db.mode === 'demo') {
    view.innerHTML = `<div class="login card stack">${loginHead()}
      <div class="notice">Demo mode: sample data, saved only on this device. Connect the database to go live (see README).</div>
      <div><label class="lbl" for="dn">Your name</label><input id="dn" placeholder="e.g. A. Rahman" autocomplete="name"></div>
      <div><span class="lbl">Open as</span><div class="role-pick">
        <button class="btn primary" data-role="officer">Safety officer</button>
        <button class="btn" data-role="director">Director</button></div></div>
      <button class="link-btn small" data-role="admin">Open as admin (manage projects, zones, contractors)</button>
    </div>`;
    view.querySelectorAll('[data-role]').forEach(b => b.onclick = async () => {
      state.user = await db.signIn($('#dn').value.trim(), b.dataset.role); await afterLogin();
    });
    return;
  }
  view.innerHTML = `<form class="login card stack" id="lf">${loginHead()}
    <p class="muted small">${esc(CONFIG.COMPANY)} · sign in with the email and password from your HSE manager.</p>
    <div><label class="lbl" for="em">Email</label><input id="em" type="email" autocomplete="username" required></div>
    <div><label class="lbl" for="pw">Password</label><input id="pw" type="password" autocomplete="current-password" required></div>
    <p class="err" id="le" hidden></p>
    <button class="btn primary block" type="submit">Sign in</button>
    <button class="link-btn small" type="button" id="fp">Forgot password?</button>
  </form>`;
  $('#lf').onsubmit = async e => {
    e.preventDefault(); const b = e.submitter; b.disabled = true;
    try { state.user = await db.signIn($('#em').value.trim(), $('#pw').value); await afterLogin(); }
    catch (err) { $('#le').hidden = false; $('#le').textContent = err.message; b.disabled = false; }
  };
  $('#fp').onclick = async () => {
    const em = $('#em').value.trim(); if (!em) { $('#le').hidden = false; $('#le').textContent = 'Type your email first.'; return; }
    try { await db.resetPassword(em); toast('Password reset email sent'); } catch (err) { $('#le').hidden = false; $('#le').textContent = err.message; }
  };
}
function viewNewPassword() {
  view.innerHTML = `<form class="login card stack" id="np"><h1>Set a new password</h1>
    <div><label class="lbl" for="p1">New password (8+ characters)</label><input id="p1" type="password" minlength="8" required autocomplete="new-password"></div>
    <button class="btn primary block">Save password</button><p class="err" id="ne" hidden></p></form>`;
  $('#np').onsubmit = async e => {
    e.preventDefault();
    try { await db.updatePassword($('#p1').value); toast('Password saved'); location.hash = '#/'; state.user = await db.session(); await afterLogin(); }
    catch (err) { $('#ne').hidden = false; $('#ne').textContent = err.message; }
  };
}
let unsub = null;
async function afterLogin() {
  state.masters = await db.masters();
  const ub = $('#user-btn'); ub.hidden = false;
  ub.innerHTML = `<span class="av">${esc((state.user.name || '?').trim().charAt(0).toUpperCase())}</span><span class="un">${esc(state.user.name)}</span>`;
  ub.title = `${state.user.name} · ${state.user.role}`;
  ub.onclick = () => {
    const m = openModal(`<h2>${esc(state.user.name)}</h2><p class="muted">${esc(state.user.email !== 'demo' ? state.user.email : 'Demo user')} · ${esc(state.user.role)}</p>
      <div style="display:flex;gap:10px;margin-top:14px"><button class="btn" data-close>Close</button><button class="btn primary" id="so">Sign out</button></div>`);
    $('#so', m).onclick = async () => { await db.signOut(); state.user = null; state.cacheAt = 0; unsub?.(); closeModal(); location.hash = '#/'; route(); };
  };
  // live updates: any new record refreshes the cache; the dashboard listens for this event
  unsub?.();
  let t = null;
  unsub = db.subscribe(table => {
    clearTimeout(t);
    t = setTimeout(async () => { await loadAll(true).catch(() => {}); dispatchEvent(new CustomEvent('hse:data', { detail: table })); }, 800);
  });
  flush();
  route();
}

// ---------- officer home ----------
async function viewHome() {
  if (!canWrite()) { location.hash = '#/dashboard'; return; }
  const order = ['observations', 'incidents', 'manpower', 'training', 'permits', 'inspections', 'notices', 'drills'];
  view.innerHTML = `<div class="stack">
    <div class="page-head"><div><h1>Log site data</h1><p class="muted">Hello ${esc(state.user.name)}. What would you like to record?</p></div></div>
    ${outboxCount() ? `<div class="notice">${outboxCount()} entries are saved on this phone and will send automatically when you have signal.</div>` : ''}
    <div class="tiles">${order.map((k, i) => `<a class="tile${i === 0 ? ' primary' : ''}" href="#/form/${k}" style="--c:var(--series-${FORMS[k].color})">
      <span class="mk">${FORMS[k].mark}</span><span><b>${esc(FORMS[k].title)}</b><span class="muted">${esc(FORMS[k].hint)}</span></span></a>`).join('')}</div>
    <div class="card"><h2>My open actions</h2><div id="myopen" class="muted small">Loading…</div></div>
  </div>`;
  try {
    const data = await loadAll();
    const mine = ['observations', 'incidents', 'notices'].flatMap(t => data[t].map(r => ({ ...r, _t: t })))
      .filter(r => r.status !== 'Closed' && (db.mode === 'demo' || r.created_by === state.user.id))
      .sort((a, b) => (a.due_date || a.date).localeCompare(b.due_date || b.date)).slice(0, 15);
    const el = $('#myopen');
    if (!mine.length) { el.textContent = 'No open items.'; return; }
    el.className = ''; el.innerHTML = mine.map(r => recRow(r._t, r)).join('');
    bindRecRows(el);
  } catch (e) { $('#myopen').textContent = e.message; }
}

// ---------- forms ----------
const activeList = kind => state.masters[kind].filter(x => x.active !== false);
const zoneOptions = (project, sel) => {
  const zs = activeList('zones').filter(z => z.project_code === project);
  return `<option value="">${project ? (zs.length ? 'Select zone' : 'No zones set for this project') : 'Select project first'}</option>` +
    zs.map(z => `<option${z.name === sel ? ' selected' : ''}>${esc(z.name)}</option>`).join('');
};

function fieldHtml(f, saved, values) {
  const id = 'f_' + f.k;
  let def = f.def ?? '';
  if (def === 'today') def = isoDate(new Date());
  if (def === 'yesterday') def = isoDate(addDays(new Date(), -1));
  if (f.remember && saved[f.k]) def = saved[f.k];
  values[f.k] = def;
  const req = f.req ? ' required' : '';
  const star = f.req || f.reqUnless ? ' <span class="req">*</span>' : '';
  const label = `<label class="lbl" for="${id}">${esc(f.label)}${star}</label>`;
  switch (f.type) {
    case 'project':
      return `${label}<select id="${id}" name="${f.k}"${req}><option value="">Select project</option>${activeList('projects').map(p =>
        `<option value="${esc(p.code)}"${p.code === def ? ' selected' : ''}>${esc(p.code)} · ${esc(p.name)}</option>`).join('')}</select>`;
    case 'zone':
      return `${label}<select id="${id}" name="${f.k}">${zoneOptions(values.project_code, def)}</select>`;
    case 'contractor':
      return `${label}<select id="${id}" name="${f.k}"${req}><option value="">Select contractor</option>${activeList('contractors').map(c =>
        `<option${c.name === def ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select>`;
    case 'select':
      return `${label}<select id="${id}" name="${f.k}"${req}><option value="">Select</option>${LISTS[f.list].map(o =>
        `<option${o === def ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
    case 'subtype':
      return `<div id="${id}_wrap" hidden>${label}<select id="${id}" name="${f.k}"><option value="">Select</option></select></div>`;
    case 'chips':
      return `<span class="lbl" id="${id}">${esc(f.label)}${star}</span><div class="chips" role="radiogroup" aria-labelledby="${id}">${LISTS[f.list].map(o =>
        `<label><input type="radio" name="${f.k}" value="${esc(o)}"${o === def ? ' checked' : ''}><span>${esc(o)}</span></label>`).join('')}</div>`;
    case 'rating':
      return `<div id="${id}_wrap"><span class="lbl" id="${id}">${esc(f.label)}${star}</span><div class="chips rating" role="radiogroup" aria-labelledby="${id}">${f.labels.map((l, i) =>
        `<label title="${esc(l)}"><input type="radio" name="${f.k}" value="${i + 1}"><span><b>${i + 1}</b><small>${esc(l.replace(/^\d\s*/, ''))}</small></span></label>`).join('')}</div></div>`;
    case 'riskbadge':
      return `<div id="${id}_wrap"><span class="lbl">${esc(f.label)}</span><div id="${id}" class="risk-live muted small">Choose likelihood and severity</div></div>`;
    case 'gps':
      return `<span class="lbl">${esc(f.label)}</span><div class="gps"><button type="button" class="btn sm" id="${id}_btn">Add my location</button><span id="${id}_txt" class="muted small">Helps show hotspots on the map</span></div>`;
    case 'textarea':
      return `${label}<textarea id="${id}" name="${f.k}"${req} placeholder="${esc(f.placeholder || '')}"></textarea>`;
    case 'number':
      return `${label}<input id="${id}" name="${f.k}" type="number" inputmode="decimal" value="${esc(def)}"${f.min != null ? ` min="${f.min}"` : ''}${f.max != null ? ` max="${f.max}"` : ''} step="${f.step || 'any'}"${req}>`;
    case 'date':
      return `${label}<input id="${id}" name="${f.k}" type="date" value="${esc(def)}"${f.allowFuture ? '' : ` max="${isoDate(new Date())}"`}${req}>`;
    case 'time':
      return `${label}<input id="${id}" name="${f.k}" type="time" value="${esc(def)}">`;
    case 'photo':
      return `${label}<div class="photo-box"><label class="btn" for="${id}">Take or choose photo</label>
        <input id="${id}" type="file" accept="image/*" capture="environment" hidden><img id="${id}_pv" alt="Photo preview" hidden>
        <button type="button" class="link-btn small" id="${id}_rm" hidden>Remove</button></div>`;
    default:
      return `${label}<input id="${id}" name="${f.k}" type="text" value="${esc(def)}" placeholder="${esc(f.placeholder || '')}"${req}>`;
  }
}

async function compressImage(file) {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 1280 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return await new Promise(res => c.toBlob(res, 'image/jpeg', 0.72));
}

function viewForm(table) {
  const def = FORMS[table];
  if (!def || !canWrite()) { location.hash = '#/'; return; }
  const saved = JSON.parse(localStorage.getItem('hse-last') || '{}');
  const values = {};
  view.innerHTML = `<form id="ef" class="card form-card" novalidate>
    <a href="#/" class="small back">← Back</a>
    <div class="form-head" style="--c:var(--series-${def.color})"><span class="mk">${def.mark}</span><div><h1>${esc(def.title)}</h1><p class="muted small">${esc(def.hint)} · fields marked * are required</p></div></div>
    ${def.fields.map(f => `<div class="field" data-k="${f.k}">${fieldHtml(f, saved, values)}</div>`).join('')}
    <p class="err" id="fe" hidden></p>
    <div class="form-actions"><a class="btn" href="#/">Cancel</a><button class="btn primary" style="flex:1" type="submit">Submit</button></div>
  </form>`;
  const form = $('#ef');
  const val = k => { const el = form.elements[k]; return el ? (el.value ?? '') : ''; };

  // project -> zones
  const pSel = form.elements.project_code, zSel = form.elements.zone;
  if (pSel && zSel) pSel.addEventListener('change', () => { zSel.innerHTML = zoneOptions(pSel.value, ''); });

  // incident class -> sub type
  const icSel = form.elements.incident_class;
  if (icSel) {
    const wrap = $('#f_sub_type_wrap'), sub = $('#f_sub_type'), pc = $('[data-k="person_category"]', form), lwd = $('[data-k="lost_workdays"]', form);
    const sync = () => {
      const c = classOf(icSel.value);
      wrap.hidden = !c.sub;
      if (c.sub) sub.innerHTML = `<option value="">Select</option>` + LISTS[c.sub].map(o => `<option>${esc(o)}</option>`).join('');
      if (pc) pc.hidden = !c.injury; if (lwd) lwd.hidden = !c.lwd;
    };
    icSel.addEventListener('change', sync); sync();
  }

  // risk rating (likelihood x severity)
  const badge = $('#f_risk_score'), dueEl = form.elements.due_date;
  let dueTouched = false; dueEl?.addEventListener('input', () => { dueTouched = true; });
  const riskSync = () => {
    if (!badge) return;
    const positive = val('obs_type') === 'Positive';
    ['likelihood', 'severity', 'risk_score'].forEach(k => { const w = $(`#f_${k}_wrap`); if (w) w.closest('.field').hidden = positive; });
    const L = Number(val('likelihood')), S = Number(val('severity'));
    if (L && S) {
      const sc = L * S, b = band(sc);
      badge.className = 'risk-live'; badge.innerHTML = `${riskBadge(sc)} <span class="small muted">${esc(b.action)}</span>`;
      if (dueEl && !dueTouched) dueEl.value = isoDate(addDays(parseDate(val('date') || isoDate(new Date())), CONFIG.CLOSE_DAYS[b.key] ?? 3));
    } else { badge.className = 'risk-live muted small'; badge.textContent = 'Choose likelihood and severity'; }
  };
  form.addEventListener('change', e => { if (['likelihood', 'severity', 'obs_type', 'date'].includes(e.target.name)) riskSync(); });
  riskSync();

  // GPS
  let gps = null;
  const gBtn = $('#f_gps_btn');
  if (gBtn) {
    const getLoc = (quiet) => {
      if (!navigator.geolocation) { if (!quiet) toast('This device has no GPS'); return; }
      $('#f_gps_txt').textContent = 'Finding location…';
      navigator.geolocation.getCurrentPosition(p => {
        gps = { latitude: +p.coords.latitude.toFixed(6), longitude: +p.coords.longitude.toFixed(6) };
        $('#f_gps_txt').textContent = `Location added (±${Math.round(p.coords.accuracy)} m)`; gBtn.textContent = 'Update location';
      }, () => { $('#f_gps_txt').textContent = quiet ? 'Tap to add location' : 'Location not available. Allow location for this site in the browser.'; },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
    };
    gBtn.onclick = () => getLoc(false);
    if (navigator.permissions) navigator.permissions.query({ name: 'geolocation' }).then(s => { if (s.state === 'granted') getLoc(true); }).catch(() => {});
  }

  // photo
  let photo = null;
  const pf = def.fields.find(f => f.type === 'photo');
  if (pf) {
    const inp = $('#f_' + pf.k), pv = $('#f_' + pf.k + '_pv'), rm = $('#f_' + pf.k + '_rm');
    inp.onchange = async () => {
      if (!inp.files[0]) return;
      try { photo = await compressImage(inp.files[0]); pv.src = URL.createObjectURL(photo); pv.hidden = false; rm.hidden = false; }
      catch { toast('Could not read that photo'); }
    };
    rm.onclick = () => { photo = null; pv.hidden = true; rm.hidden = true; inp.value = ''; };
  }

  form.onsubmit = async e => {
    e.preventDefault();
    const fe = $('#fe'), btn = form.querySelector('button[type=submit]');
    const fd = new FormData(form), row = {}, missing = [];
    for (const f of def.fields) {
      if (['photo', 'gps', 'riskbadge'].includes(f.type)) continue;
      const fieldEl = $(`[data-k="${f.k}"]`, form);
      let v = fd.get(f.k); v = v == null ? '' : String(v).trim();
      const required = f.req || (f.reqUnless && val(f.reqUnless[0]) !== f.reqUnless[1]);
      if (required && v === '' && !fieldEl?.hidden) missing.push(f.label);
      if (fieldEl?.hidden) v = '';
      row[f.k] = v === '' ? null : (['number', 'rating'].includes(f.type) ? Number(v) : v);
    }
    if (missing.length) { fe.hidden = false; fe.textContent = 'Please fill: ' + missing.join(', '); fe.scrollIntoView({ block: 'center' }); return; }
    const future = def.fields.find(f => f.type === 'date' && !f.allowFuture && row[f.k] && row[f.k] > isoDate(new Date()));
    if (future) { fe.hidden = false; fe.textContent = `${future.label} cannot be in the future.`; return; }
    const bad = def.validate?.(row); if (bad) { fe.hidden = false; fe.textContent = bad; return; }
    if (table === 'observations') {
      if (row.likelihood && row.severity) { row.risk_score = row.likelihood * row.severity; row.risk = band(row.risk_score).name; }
      else { row.risk_score = null; row.risk = null; }
    }
    if (gps) Object.assign(row, gps);
    if (row.status === 'Closed' && ['observations', 'incidents', 'notices'].includes(table)) row.close_date = isoDate(new Date());
    if (table === 'permits' && row.status === 'Closed') row.closed_date = isoDate(new Date());
    row.created_by_name = state.user.name;
    btn.disabled = true; btn.textContent = 'Saving…';
    try {
      const r = await db.insert(table, row, photo);
      localStorage.setItem('hse-last', JSON.stringify({ project_code: row.project_code, zone: row.zone, contractor: row.contractor }));
      state.cacheAt = 0; updateNet();
      toast(r === 'queued' ? 'No signal: saved on phone, will send automatically' : `${def.title} saved`);
      location.hash = '#/';
    } catch (err) { fe.hidden = false; fe.textContent = 'Not saved: ' + err.message; btn.disabled = false; btn.textContent = 'Submit'; }
  };
}

// ---------- records ----------
export function recRow(table, r) {
  const st = r.status ? `<span class="pill ${r.status === 'Closed' ? 'closed' : (['Open', 'Under investigation', 'Action pending', 'Active'].includes(r.status) ? 'open' : '')}">${esc(r.status)}</span>` : '';
  const overdue = r.status && r.status !== 'Closed' && r.due_date && r.due_date < isoDate(new Date());
  return `<div class="rec" data-t="${table}" data-id="${esc(r.id)}" role="button" tabindex="0" style="--c:var(--series-${FORMS[table].color})">
    <span class="mk">${FORMS[table].mark}</span>
    <div class="body"><div class="t">${esc(FORMS[table].summary(r))}</div>
    <div class="meta">${fmtDate(r.date)} · ${esc(r.project_code)}${r.zone ? ' · ' + esc(r.zone) : ''}${r.contractor ? ' · ' + esc(r.contractor) : ''}</div>
    ${r.description ? `<div class="meta">${esc(r.description).slice(0, 120)}</div>` : ''}</div>
    <div class="side">${r.risk_score ? riskBadge(r.risk_score) : ''}${st}${overdue ? '<div class="small late">Overdue</div>' : ''}</div></div>`;
}
export function bindRecRows(el) {
  el.querySelectorAll('.rec').forEach(n => {
    const open = () => showRecord(n.dataset.t, n.dataset.id);
    n.onclick = open; n.onkeydown = e => { if (e.key === 'Enter') open(); };
  });
}
export async function showRecord(table, id) {
  const r = (state.cache[table] || []).find(x => String(x.id) === String(id)); if (!r) return;
  const def = FORMS[table];
  const rows = def.fields.filter(f => !['photo', 'gps'].includes(f.type)).map(f => {
    let v = r[f.k];
    if (f.type === 'date') v = fmtDate(v);
    if (f.type === 'project') v = `${r.project_code} · ${projName(r.project_code)}`;
    if (f.type === 'rating' && v) v = f.labels[v - 1];
    if (f.type === 'riskbadge') return r.risk_score ? `<dt>${esc(f.label)}</dt><dd>${riskBadge(r.risk_score)}</dd>` : '';
    if (v == null || v === '') return '';
    return `<dt>${esc(f.label)}</dt><dd>${esc(v)}</dd>`;
  }).join('');
  const extra = `${r.close_date ? `<dt>Close date</dt><dd>${fmtDate(r.close_date)}</dd>` : ''}${r.latitude ? `<dt>GPS</dt><dd>${r.latitude.toFixed(5)}, ${r.longitude.toFixed(5)}</dd>` : ''}<dt>Entered by</dt><dd>${esc(r.created_by_name || '–')}</dd>`;
  const canClose = def.closable && r.status !== 'Closed' && (state.user.role === 'admin' || (state.user.role === 'officer' && (db.mode === 'demo' || r.created_by === state.user.id)));
  const m = openModal(`<h2>${esc(def.title)}</h2><div id="ph"></div><dl class="kv">${rows}${extra}</dl>
    <div style="display:flex;gap:10px;margin-top:16px;flex-wrap:wrap"><button class="btn" data-close>Close</button>
    ${canClose ? `<button class="btn primary" id="cl">${table === 'permits' ? 'Close permit' : 'Mark closed'}</button>` : ''}</div>`);
  if (r.photo_path) db.photoUrl(r.photo_path).then(u => { if (u) $('#ph', m).innerHTML = `<img src="${esc(u)}" alt="Record photo" class="rec-photo">`; });
  if (canClose) $('#cl', m).onclick = async () => {
    const patch = table === 'permits' ? { status: 'Closed', closed_date: isoDate(new Date()) } : { status: 'Closed', close_date: isoDate(new Date()) };
    try { await db.update(table, r.id, patch); Object.assign(r, patch); closeModal(); toast('Closed'); route(); } catch (e) { toast(e.message, 4000); }
  };
}

async function viewRecords(table = 'observations') {
  if (!FORMS[table]) table = 'observations';
  view.innerHTML = `<div class="stack"><div class="page-head"><div><h1>Records</h1><p class="muted">Everything entered by the site team. Tap a record for details and photo.</p></div></div>
    <div class="filters card">
      <div class="f"><label for="rt">Type</label><select id="rt">${TABLES.map(t => `<option value="${t}"${t === table ? ' selected' : ''}>${esc(FORMS[t].title)}</option>`).join('')}</select></div>
      <div class="f"><label for="rp">Project</label><select id="rp"><option value="">All</option>${state.masters.projects.map(p => `<option value="${esc(p.code)}">${esc(p.code)}</option>`).join('')}</select></div>
      <div class="f"><label for="rs">Status</label><select id="rs"><option value="">All</option><option>Open</option><option>Closed</option></select></div>
      <div class="f"><label for="rq">Search</label><input id="rq" type="search" placeholder="Word, zone, contractor…"></div>
      <div class="f" style="flex:0 0 auto"><label>&nbsp;</label><button class="btn sm" id="rx">Download CSV</button></div>
    </div><div id="rl" class="muted">Loading…</div></div>`;
  const data = await loadAll();
  const draw = () => {
    const t = $('#rt').value, p = $('#rp').value, s = $('#rs').value, q = $('#rq').value.toLowerCase();
    let rows = data[t].filter(r => (!p || r.project_code === p) && (!s || (s === 'Closed' ? r.status === 'Closed' : (r.status && r.status !== 'Closed'))) &&
      (!q || JSON.stringify(r).toLowerCase().includes(q)));
    rows = rows.slice().sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.created_at || '').localeCompare(a.created_at || ''));
    const el = $('#rl'); el.className = '';
    el.innerHTML = `<p class="small muted">${fmtN(rows.length)} records${rows.length > 200 ? ' · showing latest 200' : ''}</p>` + (rows.slice(0, 200).map(r => recRow(t, r)).join('') || '<p class="muted">No records.</p>');
    bindRecRows(el);
    $('#rx').onclick = () => downloadCsv(t, rows);
  };
  ['rt', 'rp', 'rs'].forEach(i => $('#' + i).onchange = () => { if (i === 'rt') history.replaceState(null, '', '#/records/' + $('#rt').value); draw(); });
  $('#rq').oninput = draw;
  draw();
}
export function downloadCsv(table, rows) {
  const cols = ['date', ...FORMS[table].fields.map(f => f.k).filter(k => !['date', 'gps'].includes(k)), 'risk', 'latitude', 'longitude', 'close_date', 'closed_date', 'created_by_name', 'created_at']
    .filter((k, i, a) => a.indexOf(k) === i && rows.some(r => k in r));
  const q = v => { v = v == null ? '' : String(v); return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; };
  const csv = [cols.join(','), ...rows.map(r => cols.map(c => q(c === 'photo_path' && r[c]?.startsWith('data:') ? '(photo)' : r[c])).join(','))].join('\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' }));
  a.download = `hse-${table}-${isoDate(new Date())}.csv`; a.click();
}

// ---------- settings ----------
function viewSettings() {
  const admin = state.user.role === 'admin';
  const tog = (kind, x) => admin ? `<td><button class="btn sm" data-tog="${kind}" data-id="${esc(x.id)}" data-a="${x.active === false}">${x.active === false ? 'Activate' : 'Deactivate'}</button></td>` : '';
  const act = x => x.active === false ? '<span class="pill">Inactive</span>' : '<span class="pill closed">Active</span>';
  const coord = x => x.latitude != null ? `${Number(x.latitude).toFixed(4)}, ${Number(x.longitude).toFixed(4)}` : '<span class="muted">not set</span>';
  view.innerHTML = `<div class="stack"><div class="page-head"><h1>Settings</h1></div>
    <div class="card"><h2>Projects</h2><div class="tbl-wrap"><table class="tbl"><tr><th>Code</th><th>Name</th><th>Map location</th><th>Status</th>${admin ? '<th></th>' : ''}</tr>
      ${state.masters.projects.map(x => `<tr><td>${esc(x.code)}</td><td>${esc(x.name)}</td><td>${coord(x)}</td><td>${act(x)}</td>${tog('projects', x)}</tr>`).join('')}</table></div>
      ${admin ? `<form id="ap" class="grid g3" style="margin-top:12px"><input name="code" placeholder="Code e.g. PRJ-03" required><input name="name" placeholder="Project name" required>
      <input name="location" placeholder="Location"><input name="latitude" placeholder="Latitude e.g. 28.1127" inputmode="decimal"><input name="longitude" placeholder="Longitude e.g. 35.1152" inputmode="decimal">
      <button class="btn primary">Add project</button></form>` : ''}</div>
    <div class="card"><h2>Zones</h2><p class="muted small">Zones are the areas officers pick on each form. The dashboard ranks them by risk so you know where to focus.</p>
      <div class="tbl-wrap"><table class="tbl"><tr><th>Project</th><th>Zone</th><th>Map location</th><th>Status</th>${admin ? '<th></th>' : ''}</tr>
      ${state.masters.zones.map(x => `<tr><td>${esc(x.project_code)}</td><td>${esc(x.name)}</td><td>${coord(x)}</td><td>${act(x)}</td>${tog('zones', x)}</tr>`).join('')}</table></div>
      ${admin ? `<form id="az" class="grid g3" style="margin-top:12px"><select name="project_code" required><option value="">Project</option>${state.masters.projects.map(p => `<option>${esc(p.code)}</option>`).join('')}</select>
      <input name="name" placeholder="Zone name e.g. Zone F - Podium" required><input name="latitude" placeholder="Latitude (optional)" inputmode="decimal"><input name="longitude" placeholder="Longitude (optional)" inputmode="decimal">
      <button type="button" class="btn" id="zhere">Use my location</button><button class="btn primary">Add zone</button></form>` : ''}</div>
    <div class="card"><h2>Contractors</h2><div class="tbl-wrap"><table class="tbl"><tr><th>Name</th><th>Scope</th><th>Status</th>${admin ? '<th></th>' : ''}</tr>
      ${state.masters.contractors.map(x => `<tr><td>${esc(x.name)}</td><td>${esc(x.scope || '')}</td><td>${act(x)}</td>${tog('contractors', x)}</tr>`).join('')}</table></div>
      ${admin ? `<form id="ac" class="grid g3" style="margin-top:12px"><input name="name" placeholder="Contractor name" required><input name="scope" placeholder="Scope of work">
      <button class="btn primary">Add contractor</button></form>` : ''}</div>
    <div class="card small"><h2>About</h2>
      <p>Mode: <b>${db.mode === 'live' ? 'Live (central database)' : 'Demo (this device only)'}</b>. Rates per ${fmtN(CONFIG.RATE_BASIS)} person-hours (NEOM OSH MS PRO-004). Risk rating 5×5 (PRO-005).</p>
      ${!admin ? '<p class="muted">Only admins can add projects, zones and contractors.</p>' : ''}
      ${db.mode === 'live' && admin ? '<p class="muted">Add users in Supabase: Authentication > Users > Add user. Set their role (officer, director, admin) in Table Editor > profiles.</p>' : ''}
      ${db.mode === 'demo' ? '<button class="btn sm" id="rd">Reset demo data</button>' : ''}
      <p class="muted">To install on a phone: open this link in Chrome or Safari, then choose "Add to Home screen".</p></div></div>`;
  const add = (id, kind) => { const f = $('#' + id); if (!f) return; f.onsubmit = async e => {
    e.preventDefault(); const row = Object.fromEntries(new FormData(f));
    Object.keys(row).forEach(k => { row[k] = String(row[k]).trim() || null; if (['latitude', 'longitude'].includes(k) && row[k] != null) row[k] = Number(row[k]); });
    if ((row.latitude != null && isNaN(row.latitude)) || (row.longitude != null && isNaN(row.longitude))) return toast('Latitude and longitude must be numbers');
    try { await db.addMaster(kind, row); state.masters = await db.masters(); toast('Added'); viewSettings(); } catch (err) { toast(err.message, 4000); }
  }; };
  add('ap', 'projects'); add('az', 'zones'); add('ac', 'contractors');
  const zh = $('#zhere'); if (zh) zh.onclick = () => navigator.geolocation?.getCurrentPosition(p => {
    const f = $('#az'); f.elements.latitude.value = p.coords.latitude.toFixed(6); f.elements.longitude.value = p.coords.longitude.toFixed(6); toast('Location filled');
  }, () => toast('Location not available'));
  view.querySelectorAll('[data-tog]').forEach(b => b.onclick = async () => {
    try { await db.setMasterActive(b.dataset.tog, b.dataset.id, b.dataset.a === 'true'); state.masters = await db.masters(); viewSettings(); } catch (err) { toast(err.message, 4000); }
  });
  const rd = $('#rd'); if (rd) rd.onclick = () => { if (confirm('Delete all demo entries on this device and reload sample data?')) { db.resetDemo(); state.cacheAt = 0; db.masters().then(m => { state.masters = m; }); toast('Demo data reset'); } };
}

// ---------- start ----------
(async function start() {
  $('#brand-name').textContent = CONFIG.APP_NAME; $('#brand-tag').textContent = CONFIG.TAGLINE || ''; document.title = CONFIG.APP_NAME;
  const lg = $('#brand-logo');
  if (CONFIG.LOGO) { lg.src = CONFIG.LOGO; lg.alt = `${CONFIG.CLIENT} logo`; lg.hidden = false; }
  if (db.mode === 'demo') { const b = $('#mode-badge'); b.hidden = false; b.textContent = 'DEMO'; }
  try {
    await db.init();
    state.user = await db.session();
    if (state.user) await afterLogin(); else route();
  } catch (e) {
    view.innerHTML = `<div class="card"><h2>Cannot connect</h2><p class="err">${esc(e.message)}</p><p class="muted">Check your internet connection and the settings in js/config.js.</p></div>`;
  }
  updateNet();
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
