// Data layer: Supabase when configured (LIVE), otherwise browser-only DEMO data.
import { CONFIG } from './config.js';
import { TABLES, LISTS, INCIDENT_CLASSES, band } from './forms.js';

export const MODE = (CONFIG.SUPABASE_URL && CONFIG.SUPABASE_ANON_KEY) ? 'live' : 'demo';
let sb = null;

// ---------- date helpers (local time, never UTC shifts) ----------
export function isoDate(d) {
  const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, '0'), dd = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${dd}`;
}
export function parseDate(s) { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); }
export function addDays(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }

// =====================================================================
// LIVE (Supabase)
// =====================================================================
const live = {
  async init() {
    const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm');
    sb = createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY);
  },
  async session() {
    const { data } = await sb.auth.getSession();
    if (!data.session) return null;
    const u = data.session.user;
    const { data: prof } = await sb.from('profiles').select('full_name, role').eq('id', u.id).maybeSingle();
    return { id: u.id, email: u.email, name: prof?.full_name || u.email, role: prof?.role || 'officer' };
  },
  async signIn(email, password) {
    const { error } = await sb.auth.signInWithPassword({ email, password });
    if (error) throw new Error(error.message);
    return live.session();
  },
  async resetPassword(email) {
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.href.split('#')[0] });
    if (error) throw new Error(error.message);
  },
  async updatePassword(pw) {
    const { error } = await sb.auth.updateUser({ password: pw });
    if (error) throw new Error(error.message);
  },
  async signOut() { await sb.auth.signOut(); },
  async list(table) {
    const out = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await sb.from(table).select('*').order('date', { ascending: true }).range(from, from + 999);
      if (error) throw new Error(`${table}: ${error.message}`);
      out.push(...data);
      if (data.length < 1000) break;
    }
    return out;
  },
  async masters() {
    const [p, z, c] = await Promise.all([
      sb.from('projects').select('*').order('code'),
      sb.from('zones').select('*').order('name'),
      sb.from('contractors').select('*').order('name')
    ]);
    for (const r of [p, z, c]) if (r.error) throw new Error(r.error.message);
    return { projects: p.data, zones: z.data, contractors: c.data };
  },
  async addMaster(kind, row) {
    const { error } = await sb.from(kind).insert(row);
    if (error) throw new Error(error.message);
  },
  async setMasterActive(kind, id, active) {
    const { error } = await sb.from(kind).update({ active }).eq('id', id);
    if (error) throw new Error(error.message);
  },
  async uploadPhoto(table, blob) {
    const d = new Date();
    const path = `${table}/${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}/${crypto.randomUUID()}.jpg`;
    const { error } = await sb.storage.from(CONFIG.PHOTO_BUCKET).upload(path, blob, { contentType: 'image/jpeg' });
    if (error) throw new Error('Photo upload failed: ' + error.message);
    return path;
  },
  async insertRow(table, row) {
    const { error } = await sb.from(table).insert(row);
    if (error) throw new Error(error.message);
  },
  async update(table, id, patch) {
    const { error, count } = await sb.from(table).update(patch, { count: 'exact' }).eq('id', id);
    if (error) throw new Error(error.message);
    if (count === 0) throw new Error('You can only update records you entered.');
  },
  async photoUrl(path) {
    if (!path) return null;
    if (path.startsWith('data:')) return path;
    const { data, error } = await sb.storage.from(CONFIG.PHOTO_BUCKET).createSignedUrl(path, 3600);
    return error ? null : data.signedUrl;
  },
  // Calls onChange(table) whenever anyone adds or edits a record. Returns an unsubscribe function.
  subscribe(onChange) {
    const ch = sb.channel('hse-live');
    TABLES.forEach(t => ch.on('postgres_changes', { event: '*', schema: 'public', table: t }, () => onChange(t)));
    ch.subscribe();
    return () => sb.removeChannel(ch);
  }
};

// =====================================================================
// DEMO (localStorage, sample data)
// =====================================================================
const KEY = 'hse-live-demo-v3';
let store = null;
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (e) { console.warn('Demo storage full', e); } };

function seedDemo() {
  let s = 20261210;
  const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
  const pick = a => a[Math.floor(rnd() * a.length)];
  const wpick = pairs => { const tot = pairs.reduce((a, p) => a + p[1], 0); let r = rnd() * tot; for (const [v, w] of pairs) { if ((r -= w) <= 0) return v; } return pairs[0][0]; };
  const uid = () => 'd' + Math.floor(rnd() * 1e12).toString(36) + Math.floor(rnd() * 1e6).toString(36);
  const projects = [
    { id: 'p1', code: 'PRJ-01', name: 'Project Alpha', location: 'Site 1', latitude: 28.1127, longitude: 35.1152, active: true },
    { id: 'p2', code: 'PRJ-02', name: 'Project Bravo', location: 'Site 2', latitude: 28.0425, longitude: 35.2250, active: true }
  ];
  // zones with a risk weight so the demo shows clear hotspots
  const zones = [
    { p: 'PRJ-01', name: 'Zone A - Foundations', dx: -0.004, dy: 0.003, w: 1.0 },
    { p: 'PRJ-01', name: 'Zone B - Steel erection', dx: 0.003, dy: 0.004, w: 2.4 },
    { p: 'PRJ-01', name: 'Zone C - MEP fit-out', dx: 0.004, dy: -0.003, w: 0.8 },
    { p: 'PRJ-01', name: 'Laydown area', dx: -0.003, dy: -0.004, w: 0.6 },
    { p: 'PRJ-02', name: 'Zone D - Deep excavation', dx: -0.004, dy: 0.002, w: 2.0 },
    { p: 'PRJ-02', name: 'Zone E - Road works', dx: 0.005, dy: 0.001, w: 1.3 },
    { p: 'PRJ-02', name: 'Batch plant', dx: 0.0, dy: -0.004, w: 0.7 }
  ].map((z, i) => { const pr = projects.find(p => p.code === z.p); return { ...z, id: 'z' + i, project_code: z.p, latitude: pr.latitude + z.dy, longitude: pr.longitude + z.dx, active: true }; });
  const contractors = [
    { id: 'c1', name: 'Contractor A', scope: 'Civil and structure', active: true, p: 'PRJ-01', size: 420, risk: 1.0 },
    { id: 'c2', name: 'Contractor B', scope: 'MEP', active: true, p: 'PRJ-01', size: 160, risk: 0.8 },
    { id: 'c3', name: 'Contractor C', scope: 'Infrastructure', active: true, p: 'PRJ-02', size: 310, risk: 1.5 },
    { id: 'c4', name: 'Contractor D', scope: 'Finishing', active: true, p: 'PRJ-02', size: 90, risk: 0.9 }
  ];
  // categories most likely per zone theme
  const zoneCats = {
    'Zone A - Foundations': ['Excavation (PRO-040)', 'Plant, Equipment & Machinery (PRO-054)', 'Barricading of Hazards (PRO-046)', 'Concrete Placing (PRO-060)'],
    'Zone B - Steel erection': ['Working at Height (PRO-037)', 'Lifting Operations (PRO-039)', 'Scaffolding (PRO-041)', 'Steel Erection (PRO-058)', 'Hot Work (PRO-050)'],
    'Zone C - MEP fit-out': ['Electrical Safety (PRO-042)', 'Lock Out Tag Out (PRO-043)', 'Ladders (PRO-020)', 'Portable Power Tools (PRO-018)'],
    'Laydown area': ['Housekeeping', 'Manual Handling (PRO-023)', 'Powered Lift Trucks (PRO-055)', 'Waste Management (PRO-026)'],
    'Zone D - Deep excavation': ['Excavation (PRO-040)', 'Confined Space (PRO-038)', 'Barricading of Hazards (PRO-046)', 'Temporary Works (PRO-061)'],
    'Zone E - Road works': ['Traffic Management (PRO-048)', 'Work on or near Roads (PRO-045)', 'Safety in the Heat (PRO-014)', 'PPE (PRO-035)'],
    'Batch plant': ['Plant, Equipment & Machinery (PRO-054)', 'Hazardous Substances (PRO-016)', 'Environmental', 'Housekeeping']
  };
  const officers = ['A. Rahman', 'M. Khan', 'S. Joseph', 'F. Ali', 'R. Nair'];
  const t = {}; TABLES.forEach(k => t[k] = []);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const base = (r, d) => ({ id: uid(), created_at: new Date(d.getTime() + (7 + rnd() * 10) * 3600e3).toISOString(), created_by: 'demo', created_by_name: pick(officers), ...r });
  const jitter = z => ({ latitude: z.latitude + (rnd() - 0.5) * 0.0018, longitude: z.longitude + (rnd() - 0.5) * 0.0018 });
  const topics = ['Work at height', 'Excavation safety', 'Safety in the heat', 'Lifting operations', 'Housekeeping', 'PPE use',
    'Hot work', 'Confined space', 'Electrical safety', 'Traffic management', 'Manual handling', 'LOTO'];
  for (let i = 150; i >= 1; i--) {
    const d = addDays(today, -i), ds = isoDate(d), dow = d.getDay();
    if (dow === 5) continue; // Friday off
    for (const c of contractors) {
      const cz = zones.filter(z => z.p === c.p);
      const ramp = 0.75 + 0.25 * (150 - i) / 150;
      const mp = Math.round(c.size * ramp * (0.9 + rnd() * 0.2));
      t.manpower.push(base({ date: ds, project_code: c.p, contractor: c.name, shift: 'Day', manpower: mp,
        manhours: mp * 10, safety_officers: Math.max(1, Math.round(mp / 90)) }, d));
      if (rnd() < 0.85) { const z = pick(cz); t.training.push(base({ date: ds, project_code: c.p, zone: z.name, contractor: c.name, train_type: 'Toolbox Talk',
        topic: pick(topics), attendees: Math.round(mp * (0.7 + rnd() * 0.3)), duration_hours: 0.25 }, d)); }
      if (rnd() < 0.08) t.training.push(base({ date: ds, project_code: c.p, contractor: c.name, train_type: pick(['OSH Induction', 'OSH Induction', 'Management', 'Trade / Technical']),
        topic: pick(['Site OSH induction', 'Scaffold inspector', 'Rigger and signalman', 'First aid', 'Supervisor OSH leadership']), attendees: 5 + Math.floor(rnd() * 25),
        duration_hours: pick([1, 2, 4, 8]) }, d));
      const nObs = Math.floor(rnd() * 3.4);
      for (let k = 0; k < nObs; k++) {
        const z = wpick(cz.map(zz => [zz, zz.w]));
        const typ = rnd() < 0.2 ? 'Positive' : (rnd() < 0.45 ? 'Unsafe act' : 'Unsafe condition');
        let L = null, S = null, sc = null, bnd = null;
        if (typ !== 'Positive') {
          L = Math.min(5, Math.max(1, Math.round(1.5 + rnd() * 2.2 * Math.min(1.4, z.w * c.risk))));
          S = Math.min(5, Math.max(1, Math.round(1.2 + rnd() * 2.4 * Math.min(1.35, z.w))));
          sc = L * S; bnd = band(sc);
        }
        const due = addDays(d, typ === 'Positive' ? 0 : (CONFIG.CLOSE_DAYS[bnd?.key] ?? 3));
        const closedLate = rnd() < 0.12 * c.risk, open = (i < 14 && rnd() < 0.6) || (i < 45 && rnd() < 0.05 * c.risk);
        const close = typ === 'Positive' ? ds : (open ? null : isoDate(addDays(due, closedLate ? 1 + Math.floor(rnd() * 4) : -Math.floor(rnd() * 2))));
        t.observations.push(base({ date: ds, project_code: c.p, zone: z.name, contractor: c.name, location: '',
          obs_type: typ, category: typ === 'Positive' && rnd() < 0.5 ? 'PPE (PRO-035)' : (rnd() < 0.75 ? pick(zoneCats[z.name]) : pick(LISTS.obsCategory)),
          likelihood: L, severity: S, risk_score: sc, risk: bnd?.name || null,
          description: typ === 'Positive' ? 'Good practice observed' : 'Observed during site walk',
          action_required: typ === 'Positive' ? '' : 'Correct and brief crew', action_owner: c.name + ' supervisor',
          due_date: isoDate(due), status: close ? 'Closed' : 'Open', close_date: close, ...jitter(z) }, d));
      }
      if (rnd() < 0.55) {
        const wt = pick(LISTS.permitType), hr = ['Hot Work', 'Work at Height', 'Confined Space', 'Lifting', 'Excavation', 'Electrical Isolation (LOTO)'].includes(wt);
        t.permits.push(base({ date: ds, project_code: c.p, zone: pick(cz).name, contractor: c.name, permit_no: 'PTW-' + (1000 + t.permits.length),
          work_type: wt, high_risk: hr ? 'Yes' : 'No', night_work: rnd() < 0.12 ? 'Yes' : 'No', officer_present: !hr || rnd() < 0.92 ? 'Yes' : 'No',
          valid_until: isoDate(addDays(d, 1)), status: i <= 1 ? 'Active' : 'Closed', closed_date: i <= 1 ? null : isoDate(addDays(d, 1)) }, d));
      }
      if (rnd() < 0.3) { const z = wpick(cz.map(zz => [zz, 1.6 - Math.min(1.2, zz.w * 0.5)])); t.inspections.push(base({ date: ds, project_code: c.p, zone: z.name, contractor: c.name,
        insp_type: pick(['OSH inspection (PRO-001)', 'OSH inspection (PRO-001)', 'Plant & vehicle inspection (PRO-054)', 'Lifting equipment inspection (PRO-039)']),
        planned: rnd() < 0.9 ? 'Yes' : 'No', score: null, findings: Math.floor(rnd() * 6) }, d)); }
      if (rnd() < 0.012) t.inspections.push(base({ date: ds, project_code: c.p, contractor: c.name, insp_type: pick(['Internal OSH audit (PRO-002)', 'External OSH audit']), planned: 'Yes',
        score: Math.round(70 + rnd() * 24 / c.risk), findings: 3 + Math.floor(rnd() * 10) }, d));
      if (rnd() < 0.01 * c.risk) t.notices.push(base({ date: ds, project_code: c.p, zone: pick(cz).name, contractor: c.name,
        notice_type: wpick([['Warning Notice', 5], ['Improvement Notice', 3], ['Prohibition Notice', 1], ['Stop Notice', 0.4]]),
        issued_by: wpick([['NEOM-OSHFS', 2], ['Client / PPS', 2], ['Consultant / PMC', 3]]), reference: 'N-' + (100 + t.notices.length),
        description: 'Sample notice for demo', due_date: isoDate(addDays(d, 7)), status: i > 10 ? 'Closed' : 'Open', close_date: i > 10 ? isoDate(addDays(d, 5)) : null }, d));
      const r = rnd() / c.risk;
      let cls = null;
      if (r < 0.03) cls = 'Near Miss'; else if (r < 0.048) cls = 'First Aid Injury (FAI)'; else if (r < 0.056) cls = 'Plant / Vehicle / Property Damage';
      else if (r < 0.059) cls = 'Medical Treatment Case (MTC)'; else if (r < 0.061) cls = 'Environmental Incident'; else if (r < 0.0625) cls = 'Serious Dangerous Occurrence (SDO)';
      else if (r < 0.0632) cls = 'Restricted Workday Case (RWC)'; else if (r < 0.0637) cls = 'Fire';
      if (cls) {
        const z = wpick(cz.map(zz => [zz, zz.w]));
        t.incidents.push(base({ date: ds, time: `${7 + Math.floor(rnd() * 10)}:${pick(['00', '15', '30', '45'])}`, project_code: c.p, zone: z.name, contractor: c.name,
          incident_class: cls, sub_type: cls.startsWith('Plant') ? pick(LISTS.damageType) : (cls.startsWith('Environ') ? pick(LISTS.envType.slice(0, 3)) : null),
          person_category: INCIDENT_CLASSES.find(x => x.name === cls)?.injury ? wpick([['Direct employee', 3], ['Subcontractor (not registered with NEOM-OSHFS)', 1]]) : null,
          potential_severity: cls === 'Serious Dangerous Occurrence (SDO)' ? 4 : 1 + Math.floor(rnd() * 3), description: 'Sample record for demo',
          root_cause: pick(LISTS.rootCause), lost_workdays: 0, status: i > 7 ? 'Closed' : 'Under investigation',
          due_date: isoDate(addDays(d, 7)), close_date: i > 7 ? isoDate(addDays(d, 5)) : null, ...jitter(z) }, d));
      }
    }
    if (dow === 0) for (const p of projects) t.drills.push(base({ date: ds, project_code: p.code, contractor: null,
      drill_type: wpick([['OSH meeting', 6], ['Management site visit', 2], ['Emergency drill (PRO-010)', 1.2]]), topic: 'Weekly OSH review', participants: 10 + Math.floor(rnd() * 30), duration_minutes: 60 }, d));
  }
  const lz = zones.find(z => z.name.startsWith('Zone D')), ld = addDays(today, -64);
  t.incidents.push(base({ date: isoDate(ld), time: '10:40', project_code: 'PRJ-02', zone: lz.name, contractor: 'Contractor C', location: 'Trench T4',
    incident_class: 'Lost Workday Case (LWC)', person_category: 'Direct employee', potential_severity: 3,
    description: 'Sample: worker fractured wrist after slipping from trench ladder', root_cause: 'Inadequate planning / RA', lost_workdays: 12,
    status: 'Closed', due_date: isoDate(addDays(ld, 14)), close_date: isoDate(addDays(ld, 14)), corrective_action: 'Ladder tie-off and trench access review',
    ...jitter(lz) }, ld));
  t.incidents.sort((a, b) => a.date.localeCompare(b.date));
  return {
    projects, contractors: contractors.map(({ p, size, risk, ...c }) => c),
    zones: zones.map(({ p, dx, dy, w, ...z }) => z), tables: t
  };
}

const demo = {
  async init() {
    try { store = JSON.parse(localStorage.getItem(KEY)); } catch { store = null; }
    if (!store || !store.tables || !store.zones) { store = seedDemo(); save(); }
    ['hse-live-demo-v1', 'hse-live-demo-v2'].forEach(k => localStorage.removeItem(k));
  },
  async session() { try { return JSON.parse(sessionStorage.getItem('hse-demo-user')); } catch { return null; } },
  async signIn(name, role) {
    const u = { id: 'demo', email: 'demo', name: name || (role === 'director' ? 'Director' : role === 'admin' ? 'Admin' : 'Safety Officer'), role };
    sessionStorage.setItem('hse-demo-user', JSON.stringify(u)); return u;
  },
  async resetPassword() { }, async updatePassword() { },
  async signOut() { sessionStorage.removeItem('hse-demo-user'); },
  async list(table) { return store.tables[table].slice(); },
  async masters() { return { projects: store.projects, zones: store.zones, contractors: store.contractors }; },
  async addMaster(kind, row) {
    const same = kind === 'projects' ? x => x.code === row.code : kind === 'zones' ? x => x.project_code === row.project_code && x.name === row.name : x => x.name === row.name;
    if (store[kind].some(same)) throw new Error('Already exists');
    store[kind].push({ id: 'm' + Date.now(), active: true, ...row }); save();
  },
  async setMasterActive(kind, id, active) { const r = store[kind].find(x => x.id === id); if (r) r.active = active; save(); },
  async uploadPhoto(table, blob) {
    return await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(blob); });
  },
  async insertRow(table, row) {
    store.tables[table].push({ id: 'n' + Date.now() + Math.floor(Math.random() * 1000), created_at: new Date().toISOString(), created_by: 'demo', ...row });
    save();
    demoListeners.forEach(fn => fn(table));
  },
  async update(table, id, patch) { const r = store.tables[table].find(x => x.id === id); if (r) Object.assign(r, patch); save(); },
  async photoUrl(path) { return path || null; },
  subscribe(fn) {
    demoListeners.add(fn);
    // other tabs on this device (e.g. officer form on one tab, dashboard on another)
    const onStorage = e => { if (e.key === KEY) { try { store = JSON.parse(e.newValue); fn('*'); } catch { } } };
    addEventListener('storage', onStorage);
    return () => { demoListeners.delete(fn); removeEventListener('storage', onStorage); };
  },
  reset() { localStorage.removeItem(KEY); store = seedDemo(); save(); }
};
const demoListeners = new Set();

const impl = MODE === 'live' ? live : demo;

// =====================================================================
// Public API, with offline outbox for submissions
// =====================================================================
const OUTBOX = 'hse-live-outbox';
const readOutbox = () => { try { return JSON.parse(localStorage.getItem(OUTBOX)) || []; } catch { return []; } };
const writeOutbox = q => localStorage.setItem(OUTBOX, JSON.stringify(q));
export const outboxCount = () => readOutbox().length;

function isNetworkError(e) {
  return !navigator.onLine || e instanceof TypeError || /fetch|network|Failed to fetch|Load failed/i.test(e?.message || '');
}
const blobToDataUrl = b => new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(b); });
const dataUrlToBlob = async u => (await fetch(u)).blob();

export const db = {
  mode: MODE,
  init: () => impl.init(),
  session: () => impl.session(),
  signIn: (a, b) => impl.signIn(a, b),
  signOut: () => impl.signOut(),
  resetPassword: e => impl.resetPassword(e),
  updatePassword: p => impl.updatePassword(p),
  list: t => impl.list(t),
  masters: () => impl.masters(),
  addMaster: (k, r) => impl.addMaster(k, r),
  setMasterActive: (k, id, a) => impl.setMasterActive(k, id, a),
  update: (t, id, p) => impl.update(t, id, p),
  photoUrl: p => impl.photoUrl(p),
  subscribe: fn => impl.subscribe(fn),
  resetDemo: () => demo.reset(),

  // Returns 'saved' or 'queued'
  async insert(table, row, photoBlob) {
    try {
      const r = { ...row };
      if (photoBlob) r.photo_path = await impl.uploadPhoto(table, photoBlob);
      await impl.insertRow(table, r);
      return 'saved';
    } catch (e) {
      if (MODE === 'live' && isNetworkError(e)) {
        const q = readOutbox();
        q.push({ table, row, photo: photoBlob ? await blobToDataUrl(photoBlob) : null, at: Date.now() });
        writeOutbox(q);
        return 'queued';
      }
      throw e;
    }
  },

  async flushOutbox() {
    const q = readOutbox(); if (!q.length || MODE !== 'live') return 0;
    const left = []; let sent = 0;
    for (let i = 0; i < q.length; i++) {
      const item = q[i];
      try {
        const r = { ...item.row };
        if (item.photo) r.photo_path = await impl.uploadPhoto(item.table, await dataUrlToBlob(item.photo));
        await impl.insertRow(item.table, r); sent++;
      } catch (e) { left.push(item); if (isNetworkError(e)) { left.push(...q.slice(i + 1)); break; } }
    }
    writeOutbox(left);
    return sent;
  }
};
