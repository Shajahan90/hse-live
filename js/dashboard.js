import { CONFIG } from './config.js';
import { db, isoDate, addDays, parseDate } from './db.js';
import { LISTS, FORMS, INCIDENT_CLASSES, classOf, band, shortCat, fmtN } from './forms.js';
import { state, loadAll, esc, fmtDate, showRecord, toast, timeAgo, projName } from './app.js';

const $ = (s, el = document) => el.querySelector(s);
let charts = [];
let map = null;
let timer = null;
let seen = null;          // ids already shown in the live feed
let lastF = null;
const FKEY = 'hse-dash-filters';

// Weights that turn records into "risk points" for the zone focus ranking. Tune to your project.
const INC_POINTS = {
  'Fatality (Work Related)': 200, 'Permanent Total Disability (PTD)': 150, 'Permanent Partial Disability (PPD)': 150,
  'Lost Workday Case (LWC)': 100, 'Restricted Workday Case (RWC)': 50, 'Medical Treatment Case (MTC)': 30, 'First Aid Injury (FAI)': 10,
  'Serious Dangerous Occurrence (SDO)': 60, 'Near Miss': 8, 'Plant / Vehicle / Property Damage': 15, 'Environmental Incident': 15, 'Fire': 25
};
const OVERDUE_POINTS = 10;

function presetRange(p) {
  const t = new Date(); t.setHours(0, 0, 0, 0);
  switch (p) {
    case 'today': return [t, t];
    case '7d': return [addDays(t, -6), t];
    case 'month': return [new Date(t.getFullYear(), t.getMonth(), 1), t];
    case 'lastmonth': return [new Date(t.getFullYear(), t.getMonth() - 1, 1), new Date(t.getFullYear(), t.getMonth(), 0)];
    case '90d': return [addDays(t, -89), t];
    case 'ytd': return [new Date(t.getFullYear(), 0, 1), t];
    case 'all': return [new Date(2000, 0, 1), t];
    default: return [addDays(t, -29), t];
  }
}
const daysBetween = (a, b) => Math.round((parseDate(b) - parseDate(a)) / 864e5);
const pct = v => v == null || isNaN(v) ? '–' : `${Math.round(v * 100)}%`;
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const r2 = v => v == null || isNaN(v) ? '–' : v.toFixed(2);
function weekStart(ds) {
  const d = parseDate(ds); const diff = (d.getDay() - CONFIG.WEEK_START + 7) % 7;
  return isoDate(addDays(d, -diff));
}
const monthKey = ds => ds.slice(0, 7) + '-01';
const BAND_COLOR = { G: '--good', Y: '--warning', O: '--serious', R: '--critical' };
const isHigh = r => r.risk_score && ['O', 'R'].includes(band(r.risk_score).key);

// ---------------- calculations (NEOM OSH MS PRO-004) ----------------
export function compute(data, f) {
  const today = isoDate(new Date());
  const pc = r => (!f.project || r.project_code === f.project) && (!f.contractor || r.contractor === f.contractor) && (!f.zone || r.zone === f.zone);
  const pcNoZone = r => (!f.project || r.project_code === f.project) && (!f.contractor || r.contractor === f.contractor);
  const inR = r => r.date >= f.from && r.date <= f.to;
  const sel = t => data[t].filter(r => pc(r) && inR(r));

  // person-hours are entered per contractor per day, not per zone
  const mp = data.manpower.filter(r => pcNoZone(r) && inR(r));
  const manhours = mp.reduce((s, r) => s + Number(r.manhours || 0), 0);
  const days = new Set(mp.map(r => r.date)).size;
  const personDays = mp.reduce((s, r) => s + Number(r.manpower || 0), 0);
  const avgMp = days ? personDays / days : 0;

  const inc = sel('incidents');
  const byClass = Object.fromEntries(INCIDENT_CLASSES.map(c => [c.name, 0]));
  inc.forEach(r => { if (r.incident_class in byClass) byClass[r.incident_class]++; });
  const lti = inc.filter(r => classOf(r.incident_class).lti).length;
  const trc = inc.filter(r => classOf(r.incident_class).trc).length;
  const lwd = inc.reduce((s, r) => s + Math.min(180, Number(r.lost_workdays || 0)), 0);
  const rate = n => manhours ? n * CONFIG.RATE_BASIS / manhours : null;

  const endD = f.to < today ? f.to : today;
  const ltis = data.incidents.filter(r => pc(r) && classOf(r.incident_class).lti && r.date <= f.to).map(r => r.date).sort();
  const lastLti = ltis.at(-1) || null;
  const daysSince = lastLti ? daysBetween(lastLti, endD) : null;
  const safeMh = data.manpower.filter(r => pcNoZone(r) && r.date <= f.to && (!lastLti || r.date > lastLti)).reduce((s, r) => s + Number(r.manhours || 0), 0);
  const firstRecord = data.manpower.filter(pcNoZone).map(r => r.date).sort()[0];

  const obs = sel('observations');
  const unsafe = obs.filter(r => r.obs_type !== 'Positive');
  const high = unsafe.filter(isHigh);
  const openHigh = data.observations.filter(r => pc(r) && r.status !== 'Closed' && isHigh(r));
  const obsDue = data.observations.filter(r => pc(r) && r.obs_type !== 'Positive' && r.due_date && r.due_date >= f.from && r.due_date <= f.to && r.due_date <= today);
  const closedOnTime = obsDue.filter(r => r.status === 'Closed' && r.close_date && r.close_date <= r.due_date).length;
  const overdue = ['observations', 'incidents', 'notices'].flatMap(t => data[t].map(r => ({ ...r, _t: t })))
    .filter(r => pc(r) && r.status !== 'Closed' && r.due_date && r.due_date < today).sort((a, b) => a.due_date.localeCompare(b.due_date));
  const openInv = data.incidents.filter(r => pc(r) && r.status !== 'Closed');

  const per = sel('permits');
  const activePermits = data.permits.filter(r => pc(r) && r.status === 'Active');
  const hr = per.filter(r => r.high_risk === 'Yes');
  const hrCovered = hr.filter(r => r.officer_present === 'Yes').length;

  const tr = sel('training');
  const trBy = t => tr.filter(r => r.train_type === t);
  const sumA = a => a.reduce((s, r) => s + Number(r.attendees || 0), 0);
  const trainHours = tr.reduce((s, r) => s + Number(r.attendees || 0) * Number(r.duration_hours || 0), 0);
  const insp = sel('inspections');
  const isAudit = r => /audit/i.test(r.insp_type || '');
  const audits = insp.filter(r => isAudit(r) && r.score != null && r.score !== '');
  const dr = data.drills.filter(r => (!f.project || r.project_code === f.project) && inR(r));
  const notices = sel('notices');

  return {
    manhours, avgMp, days, personDays, byClass, lti, trc, lwd,
    ltir: avgMp ? lti * CONFIG.LTIR_BASIS / avgMp : null, ltifr: rate(lti), ltisr: rate(lwd), trcf: rate(trc),
    lastLti, daysSince, safeMh, firstRecord, endD,
    obs, unsafe, high, openHigh, obsRate: manhours ? obs.length * 10000 / manhours : null,
    closeout: obsDue.length ? closedOnTime / obsDue.length : null, obsDue: obsDue.length, overdue, openInv,
    per, activePermits, hr: hr.length, hrCoverage: hr.length ? hrCovered / hr.length : null,
    nightWork: per.filter(r => r.night_work === 'Yes').length,
    tbtSessions: trBy('Toolbox Talk').length, tbtAttendees: sumA(trBy('Toolbox Talk')), inductions: sumA(trBy('OSH Induction')),
    otherTraining: sumA(trBy('Management')) + sumA(trBy('Trade / Technical')), trainHours,
    inspections: insp.filter(r => !isAudit(r)).length, auditsAll: insp.filter(isAudit).length,
    auditScore: audits.length ? audits.reduce((s, r) => s + Number(r.score), 0) / audits.length : null, audits: audits.length,
    drills: dr.filter(r => /drill/i.test(r.drill_type)).length, meetings: dr.filter(r => r.drill_type === 'OSH meeting').length,
    visits: dr.filter(r => /visit/i.test(r.drill_type)).length,
    notices, mp, inc, insp, pc, inR
  };
}

// zone ranking: where should safety officers focus?
function zoneStats(data, f, k) {
  const today = isoDate(new Date());
  const z = new Map();
  const get = (p, name) => {
    const key = p + '|' + name;
    if (!z.has(key)) z.set(key, { key, project: p, name, points: 0, obs: 0, high: 0, crit: 0, inc: 0, injuries: 0, insp: 0, overdue: 0, cats: {}, pts: [] });
    return z.get(key);
  };
  k.unsafe.forEach(r => { if (!r.zone) return; const s = get(r.project_code, r.zone); s.obs++; s.points += Number(r.risk_score || 4);
    if (isHigh(r)) s.high++; if (band(r.risk_score)?.key === 'R') s.crit++; s.cats[r.category] = (s.cats[r.category] || 0) + 1;
    if (r.latitude) s.pts.push([r.latitude, r.longitude]); });
  k.inc.forEach(r => { if (!r.zone) return; const s = get(r.project_code, r.zone); s.inc++; s.points += INC_POINTS[r.incident_class] || 0;
    if (classOf(r.incident_class).injury) s.injuries++; if (r.latitude) s.pts.push([r.latitude, r.longitude]); });
  k.insp.forEach(r => { if (r.zone) get(r.project_code, r.zone).insp++; });
  k.overdue.forEach(r => { if (r.zone) { const s = get(r.project_code, r.zone); s.overdue++; s.points += OVERDUE_POINTS; } });
  // include zones with no records so coverage gaps show
  state.masters.zones.filter(x => x.active !== false && (!f.project || x.project_code === f.project) && (!f.zone || x.name === f.zone)).forEach(x => get(x.project_code, x.name));
  const list = [...z.values()].sort((a, b) => b.points - a.points);
  const max = Math.max(1, ...list.map(s => s.points));
  list.forEach(s => {
    s.share = s.points / max;
    s.priority = s.points === 0 ? 'none' : s.share >= 0.66 ? 'focus' : s.share >= 0.33 ? 'watch' : 'routine';
    s.topCat = Object.entries(s.cats).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  });
  return list;
}
const PRIORITY = { focus: ['bad', 'Focus now'], watch: ['warn', 'Watch'], routine: ['good', 'Routine'], none: ['na', 'No findings'] };
const prio = p => `<span class="status ${PRIORITY[p][0]}"><i></i>${PRIORITY[p][1]}</span>`;

function status(val, target, lowerIsBetter) {
  if (val == null || isNaN(val)) return '<span class="status na"><i></i>No data</span>';
  const ok = lowerIsBetter ? val <= target : val >= target;
  return ok ? `<span class="status good"><i></i>On target</span>` : `<span class="status bad"><i></i>${lowerIsBetter ? 'Above' : 'Below'} target</span>`;
}
const tile = (k, v, s = '', cls = '') => `<div class="kpi ${cls}"><div class="k">${k}</div><div class="v">${v}</div>${s ? `<div class="s">${s}</div>` : ''}</div>`;

// ---------------- view ----------------
export async function renderDashboard(view) {
  const saved = JSON.parse(sessionStorage.getItem(FKEY) || '{}');
  const f = { preset: saved.preset || '30d', project: saved.project || '', contractor: saved.contractor || '', zone: saved.zone || '' };
  if (f.preset === 'custom' && saved.from) { f.from = saved.from; f.to = saved.to; }
  else { const [a, b] = presetRange(f.preset); f.from = isoDate(a); f.to = isoDate(b); }
  seen = null;

  const P = state.masters.projects, C = state.masters.contractors;
  const zoneOpts = () => `<option value="">All zones</option>` + state.masters.zones.filter(z => !f.project || z.project_code === f.project)
    .map(z => `<option${z.name === f.zone ? ' selected' : ''}>${esc(z.name)}</option>`).join('');
  view.innerHTML = `
  <div class="filters card" role="group" aria-label="Dashboard filters">
    <div class="f"><label for="dp">Period</label><select id="dp">
      ${[['today', 'Today'], ['7d', 'Last 7 days'], ['30d', 'Last 30 days'], ['month', 'This month'], ['lastmonth', 'Last month'], ['90d', 'Last 90 days'], ['ytd', 'Year to date'], ['all', 'All time'], ['custom', 'Custom dates']]
      .map(([v, l]) => `<option value="${v}"${v === f.preset ? ' selected' : ''}>${l}</option>`).join('')}</select></div>
    <div class="f"><label for="df">From</label><input id="df" type="date" value="${f.from}"></div>
    <div class="f"><label for="dt">To</label><input id="dt" type="date" value="${f.to}"></div>
    <div class="f"><label for="dpr">Project</label><select id="dpr"><option value="">All projects</option>${P.map(p => `<option value="${esc(p.code)}"${p.code === f.project ? ' selected' : ''}>${esc(p.code)} · ${esc(p.name)}</option>`).join('')}</select></div>
    <div class="f"><label for="dz">Zone</label><select id="dz">${zoneOpts()}</select></div>
    <div class="f"><label for="dc">Contractor</label><select id="dc"><option value="">All contractors</option>${C.map(c => `<option${c.name === f.contractor ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>
    <div class="f" style="flex:0 0 auto"><label>&nbsp;</label><button class="btn sm" id="drf" title="Reload the latest data">Refresh</button></div>
  </div>
  <div id="dash"><div class="loading">Loading data…</div></div>`;

  const apply = () => {
    sessionStorage.setItem(FKEY, JSON.stringify(f));
    draw(f).catch(e => { $('#dash').innerHTML = `<div class="card"><p class="err">${esc(e.message)}</p></div>`; console.error(e); });
  };
  $('#dp').onchange = e => { f.preset = e.target.value; if (f.preset !== 'custom') { const [a, b] = presetRange(f.preset); f.from = isoDate(a); f.to = isoDate(b); $('#df').value = f.from; $('#dt').value = f.to; } apply(); };
  $('#df').onchange = e => { f.from = e.target.value; f.preset = 'custom'; $('#dp').value = 'custom'; if (f.from > f.to) { f.to = f.from; $('#dt').value = f.to; } apply(); };
  $('#dt').onchange = e => { f.to = e.target.value; f.preset = 'custom'; $('#dp').value = 'custom'; if (f.to < f.from) { f.from = f.to; $('#df').value = f.from; } apply(); };
  $('#dpr').onchange = e => { f.project = e.target.value; f.zone = ''; $('#dz').innerHTML = zoneOpts(); apply(); };
  $('#dz').onchange = e => { f.zone = e.target.value; apply(); };
  $('#dc').onchange = e => { f.contractor = e.target.value; apply(); };
  $('#drf').onclick = async () => { await loadAll(true); apply(); };

  // live: redraw the moment new data arrives (Supabase realtime / other tab), plus a 2-minute safety refresh
  removeEventListener('hse:data', onLive);
  addEventListener('hse:data', onLive);
  clearInterval(timer);
  timer = setInterval(async () => {
    if (!document.getElementById('dash')) { clearInterval(timer); removeEventListener('hse:data', onLive); return; }
    if (document.visibilityState === 'visible') { await loadAll(true).catch(() => {}); if (lastF?.preset !== 'custom') rollDates(lastF); apply(); }
  }, 2 * 60 * 1000);
  apply();
}
function rollDates(f) { if (!f || f.preset === 'custom') return; const [a, b] = presetRange(f.preset); f.from = isoDate(a); f.to = isoDate(b); }
function onLive() {
  if (!document.getElementById('dash')) { removeEventListener('hse:data', onLive); return; }
  rollDates(lastF);
  draw(lastF, true).catch(console.error);
}

async function draw(f, isLive = false) {
  lastF = f;
  const data = await loadAll();
  const k = compute(data, f);
  const zs = zoneStats(data, f, k);
  const T = CONFIG.TARGETS;
  const scope = [f.project ? `${f.project} · ${projName(f.project)}` : 'All projects', f.zone || '', f.contractor || 'all contractors'].filter(Boolean).join(' · ');
  const dash = $('#dash');
  const monthly = daysBetween(f.from, f.to) > 120;
  const focusZ = zs.filter(s => s.points > 0).slice(0, 6);

  // feed: latest entries across all tables
  const feed = ['observations', 'incidents', 'manpower', 'training', 'permits', 'inspections', 'notices', 'drills']
    .flatMap(t => data[t].filter(r => (!f.project || r.project_code === f.project)).map(r => ({ ...r, _t: t })))
    .sort((a, b) => (b.created_at || '').localeCompare(a.created_at || '')).slice(0, 25);
  const newIds = new Set();
  if (seen && isLive) feed.forEach(r => { if (!seen.has(r.id)) newIds.add(r.id); });
  seen = new Set(feed.map(r => r.id));
  if (newIds.size) { const n = feed.find(r => newIds.has(r.id)); toast(`New ${FORMS[n._t].title.toLowerCase()} · ${n.project_code}${n.zone ? ' · ' + n.zone : ''}`); }

  const scrollY = window.scrollY;
  dash.innerHTML = `
  <section class="hero-band">
    <div class="hb-title"><div><h1>HSE performance dashboard</h1><div class="sc">${fmtDate(f.from)} to ${fmtDate(f.to)} · ${esc(scope)}</div></div>
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">${db.mode === 'demo' ? '<button class="btn sm" id="sim" style="background:transparent;color:#fff;border-color:rgba(255,255,255,.3)">Simulate a site entry</button>' : ''}
      <span class="live"><i></i>LIVE <span>updated ${new Date(state.cacheAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span></span></div></div>
    <div class="big"><div class="hk">Days since last LTI</div><div class="hv">${k.daysSince == null ? 'No LTI' : fmtN(k.daysSince)}</div>
      <div class="hs">${k.lastLti ? `Last LTI ${fmtDate(k.lastLti)}` : (k.firstRecord ? `None since records began ${fmtDate(k.firstRecord)}` : '')}</div></div>
    <div><div class="hk">Safe person-hours</div><div class="hv">${fmtN(k.safeMh)}</div><div class="hs">Since last LTI</div></div>
    <div><div class="hk">Person-hours</div><div class="hv">${fmtN(k.manhours)}</div><div class="hs">In period · ${fmtN(k.avgMp)} average manpower</div></div>
    <div><div class="hk">Open high-risk findings</div><div class="hv">${fmtN(k.openHigh.length)}</div><div class="hs">Risk rating 10 or more, not closed</div></div>
  </section>

  <div class="section-title" style="--sc:var(--series-7)"><h2>Lagging indicators</h2><span class="muted small">NEOM OSH MS PRO-004 · rates per ${fmtN(CONFIG.RATE_BASIS)} person-hours</span></div>
  <div class="kpis lag">
    ${tile('Fatalities', fmtN(k.byClass['Fatality (Work Related)']), status(k.byClass['Fatality (Work Related)'], 0, true))}
    ${tile('Lost time injuries', fmtN(k.lti), `${fmtN(k.lwd)} lost workdays`)}
    ${tile('LTIFR', r2(k.ltifr), `Target ${T.LTIFR.toFixed(2)} · ${status(k.ltifr, T.LTIFR, true)}`)}
    ${tile('TRCF', r2(k.trcf), `${fmtN(k.trc)} recordable · ${status(k.trcf, T.TRCF, true)}`)}
    ${tile('LTISR', r2(k.ltisr), `Target ${fmtN(T.LTISR)} · ${status(k.ltisr, T.LTISR, true)}`)}
    ${tile('LTIR', r2(k.ltir), `Per ${fmtN(CONFIG.LTIR_BASIS)} employees`)}
    ${tile('MTC / RWC', `${fmtN(k.byClass['Medical Treatment Case (MTC)'])} / ${fmtN(k.byClass['Restricted Workday Case (RWC)'])}`, 'Medical treatment / restricted')}
    ${tile('First aid injuries', fmtN(k.byClass['First Aid Injury (FAI)']))}
    ${tile('Near misses', fmtN(k.byClass['Near Miss']), `${fmtN(k.byClass['Serious Dangerous Occurrence (SDO)'])} serious dangerous occurrences`)}
    ${tile('Damage / environmental', `${fmtN(k.byClass['Plant / Vehicle / Property Damage'])} / ${fmtN(k.byClass['Environmental Incident'])}`, `${fmtN(k.byClass['Fire'])} fires`)}
    ${tile('Open investigations', fmtN(k.openInv.length))}
    ${tile('Overdue actions', fmtN(k.overdue.length), 'Observations, incidents, notices')}
  </div>

  <div class="section-title" style="--sc:var(--series-1)"><h2>Performance meters</h2><span class="muted small">Needle shows the period value against green, amber and red target bands</span></div>
  <div class="gauges" id="gauges"></div>

  <div class="section-title" style="--sc:var(--series-2)"><h2>Where to focus</h2><span class="muted small">Zones ranked by risk points from findings, incidents and overdue actions</span></div>
  <div class="card map-card"><div class="map-head"><div><h3 style="margin:0">Project and zone map</h3><div class="muted small">Zones coloured by focus priority. Tap a project, zone or point for details.</div></div>
    <div class="legend" style="margin:0"><span><i class="dot" style="background:var(--critical)"></i>Focus now</span><span><i class="dot" style="background:var(--warning)"></i>Watch</span>
    <span><i class="dot" style="background:var(--good)"></i>Routine</span><span><i class="dot" style="background:#0d1016;outline:2px solid #fff"></i>Incident</span></div></div>
    <div id="map" role="region" aria-label="Map of projects and zones"></div></div>

  <div class="grid g2 g2-wide" style="margin-top:14px">
    <div class="chart-card"><h3>Zone focus ranking</h3><div class="sub">Risk points: observation risk ratings + incident weight + ${OVERDUE_POINTS} per overdue action. Inspections show officer coverage.</div>
      <div class="focus" id="focus"></div></div>
    <div class="chart-card"><h3>Risk matrix of findings</h3><div class="sub">Unsafe observations in the period by likelihood and severity (NEOM PRO-005, 5 × 5)</div>
      <div class="matrix-wrap"><div class="matrix-y">Severity</div><div style="flex:1"><div class="matrix" id="mx"></div><div class="matrix-x">Likelihood</div></div></div>
      <div class="legend" style="margin-top:10px">${CONFIG.RISK_BANDS.map(b => `<span><i style="background:var(${BAND_COLOR[b.key]})"></i>${b.name} (≤${b.max})</span>`).join('')}</div></div>
  </div>

  <div class="chart-card" style="margin-top:14px"><h3>Hotspots: zone × category</h3><div class="sub">Unsafe observations in the period. Darker cells show where the same hazard keeps appearing.</div>
    <div class="tbl-wrap" id="heat"></div></div>

  <div class="grid g2" style="margin-top:14px">
    <div class="chart-card"><h3>Findings by risk band per ${monthly ? 'month' : 'week'}</h3><div class="sub">Unsafe observations, stacked by PRO-005 risk band</div>
      <div class="legend" id="lg-r"></div><div class="chart-wrap"><canvas id="c-risk" aria-label="Findings by risk band chart"></canvas></div></div>
    <div class="chart-card"><h3>Contractor risk index</h3><div class="sub">Risk points per 10,000 person-hours (fair across contractor sizes)</div>
      <div class="chart-wrap"><canvas id="c-con" aria-label="Contractor risk index chart"></canvas></div></div>
  </div>

  <div class="section-title" style="--sc:var(--series-5)"><h2>Breakdown</h2><span class="muted small">Share of each type in the period</span></div>
  <div class="donuts">
    <div class="chart-card"><h3>Observation types</h3><div class="donut-wrap"><canvas id="d-obs" aria-label="Observation types donut"></canvas><div class="donut-center" id="dc-obs"></div></div><div class="dlegend" id="dl-obs"></div></div>
    <div class="chart-card"><h3>Findings by risk band</h3><div class="donut-wrap"><canvas id="d-risk" aria-label="Risk band donut"></canvas><div class="donut-center" id="dc-risk"></div></div><div class="dlegend" id="dl-risk"></div></div>
    <div class="chart-card"><h3>Incident types</h3><div class="donut-wrap"><canvas id="d-inc" aria-label="Incident types donut"></canvas><div class="donut-center" id="dc-inc"></div></div><div class="dlegend" id="dl-inc"></div></div>
    <div class="chart-card"><h3>Permits by work type</h3><div class="donut-wrap"><canvas id="d-ptw" aria-label="Permits donut"></canvas><div class="donut-center" id="dc-ptw"></div></div><div class="dlegend" id="dl-ptw"></div></div>
  </div>

  <div class="section-title" style="--sc:var(--series-3)"><h2>Incidents and observations</h2></div>
  <div class="grid g2">
    <div class="chart-card"><h3>Incidents by NEOM classification</h3><div class="sub">PRO-003 classes in the period, most severe at top</div>
      <div class="chart-wrap tall"><canvas id="c-inc" aria-label="Incidents by classification chart"></canvas></div></div>
    <div class="chart-card"><h3>Top observation categories</h3><div class="sub">Top 10 in the period, by type</div>
      <div class="legend" id="lg-o"></div><div class="chart-wrap tall"><canvas id="c-cat" aria-label="Observation categories chart"></canvas></div></div>
  </div>
  <div class="grid g2" style="margin-top:14px">
    <div class="chart-card"><h3>Observation trend per ${monthly ? 'month' : 'week'}</h3><div class="sub">Unsafe acts, unsafe conditions and positive observations</div>
      <div class="legend" id="lg-t"></div><div class="chart-wrap"><canvas id="c-trend" aria-label="Observation trend chart"></canvas></div></div>
    <div class="chart-card"><h3>Person-hours per ${monthly ? 'month' : 'week'}</h3><div class="sub">Sum of daily person-hours entered by contractors</div>
      <div class="chart-wrap"><canvas id="c-mh" aria-label="Person-hours chart"></canvas></div></div>
  </div>

  <div class="section-title" style="--sc:var(--series-3)"><h2>Leading indicators</h2></div>
  <div class="kpis lead">
    ${tile('Observations', fmtN(k.obs.length), k.obsRate == null ? '' : `${k.obsRate.toFixed(1)} per 10,000 h`)}
    ${tile('Close-out on time', pct(k.closeout), `${fmtN(k.obsDue)} due · ${status(k.closeout, T.CLOSEOUT, false)}`)}
    ${tile('Toolbox talks', fmtN(k.tbtSessions), `${fmtN(k.tbtAttendees)} attendees`)}
    ${tile('Inductions / training', fmtN(k.inductions), `${fmtN(k.otherTraining)} other trainees · ${fmtN(k.trainHours)} h`)}
    ${tile('OSH inspections', fmtN(k.inspections), 'PRO-001')}
    ${tile('Audits', fmtN(k.auditsAll), k.auditScore == null ? 'PRO-002' : `Average ${Math.round(k.auditScore)}% · ${status(k.auditScore, T.AUDIT_SCORE, false)}`)}
    ${tile('Permits issued', fmtN(k.per.length), `${fmtN(k.activePermits.length)} active now · ${fmtN(k.nightWork)} night`)}
    ${tile('High-risk permit cover', pct(k.hrCoverage), `${fmtN(k.hr)} high-risk · ${status(k.hrCoverage, T.HIGH_RISK_COVERAGE, false)}`)}
    ${tile('OSH meetings', fmtN(k.meetings), `${fmtN(k.visits)} management visits`)}
    ${tile('Emergency drills', fmtN(k.drills), 'PRO-010')}
    ${tile('Enforcement notices', fmtN(k.notices.length), `${fmtN(k.notices.filter(n => /Prohibition|Stop/.test(n.notice_type)).length)} prohibition or stop · PRO-033`)}
    ${tile('Unsafe : positive', k.obs.length ? `${fmtN(k.unsafe.length)} : ${fmtN(k.obs.length - k.unsafe.length)}` : '–', 'Observation balance')}
  </div>

  <div class="grid g2 g2-wide" style="margin-top:14px">
    <div class="chart-card"><h3>Contractor performance</h3><div class="sub">Sorted by risk index. <button class="link-btn small" id="xc">Download CSV</button></div>
      <div class="tbl-wrap"><table class="tbl" id="ct"></table></div></div>
    <div class="chart-card"><h3>Live activity</h3><div class="sub">Latest entries from site, newest first</div><div class="feed" id="feed"></div></div>
  </div>

  <div class="section-title" style="--sc:var(--series-1)"><h2>NEOM monthly statistics (PRO-004 FOR-001)</h2><button class="btn sm" id="xm">Download CSV</button></div>
  <div class="card tbl-wrap" style="padding:0"><table class="tbl" id="mt"></table></div>
  <p class="muted small">Calculated from entries. Employees = average daily manpower including subcontractors. Lost workdays capped at 180 per case (PRO-003). Check against the signed contractor submission before sending to NEOM by the 5th.</p>

  <div class="section-title" style="--sc:var(--series-2)"><h2>Overdue actions</h2><span class="muted small">${fmtN(k.overdue.length)} past due date</span></div>
  <div class="card tbl-wrap" style="padding:0"><table class="tbl" id="ot"></table></div>

  <div class="section-title" style="--sc:var(--series-7)"><h2>Incidents in the period</h2></div>
  <div class="card tbl-wrap" style="padding:0"><table class="tbl" id="it"></table></div>
  <div class="foot">${CONFIG.LOGO ? `<img src="${esc(CONFIG.LOGO)}" alt="">` : ''}<span>${esc(CONFIG.APP_NAME)} · aligned to the ${esc(CONFIG.CLIENT)} OSH Management System (PRO-003, PRO-004, PRO-005, PRO-033)</span></div>`;
  if (isLive) window.scrollTo(0, scrollY);

  const sim = $('#sim'); if (sim) sim.onclick = simulateEntry;

  // zone focus list
  $('#focus').innerHTML = focusZ.length ? focusZ.map((s, i) => `<div class="fr" data-zone="${esc(s.name)}" data-p="${esc(s.project)}" role="button" tabindex="0">
    <span class="rank">${i + 1}</span>
    <div><div class="nm">${esc(s.name)} <span class="muted small">· ${esc(s.project)}</span></div>
      <div class="bar"><b style="width:${Math.max(3, s.share * 100)}%"></b></div>
      <div class="meta">${fmtN(s.high)} high-risk findings · ${fmtN(s.inc)} incidents · ${fmtN(s.overdue)} overdue · ${fmtN(s.insp)} inspections${s.topCat ? ` · mostly ${esc(shortCat(s.topCat))}` : ''}</div></div>
    <div style="text-align:right"><div style="font-weight:800;font-size:1.1rem">${fmtN(s.points)}</div>${prio(s.priority)}</div></div>`).join('')
    : '<p class="muted">No findings with a zone in this period.</p>';
  dash.querySelectorAll('.fr[data-zone]').forEach(n => n.onclick = () => {
    f.project = n.dataset.p; f.zone = n.dataset.zone; $('#dpr').value = f.project;
    $('#dz').innerHTML = `<option value="">All zones</option>` + state.masters.zones.filter(z => z.project_code === f.project).map(z => `<option${z.name === f.zone ? ' selected' : ''}>${esc(z.name)}</option>`).join('');
    sessionStorage.setItem(FKEY, JSON.stringify(f)); draw(f); window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  // risk matrix
  const mx = Array.from({ length: 5 }, () => Array(5).fill(0));
  k.unsafe.forEach(r => { if (r.likelihood && r.severity) mx[r.severity - 1][r.likelihood - 1]++; });
  const mmax = Math.max(1, ...mx.flat());
  let mh = '';
  for (let s = 5; s >= 1; s--) {
    mh += `<div class="ax">${s}</div>`;
    for (let l = 1; l <= 5; l++) {
      const n = mx[s - 1][l - 1], b = band(l * s);
      mh += `<div class="cell${n ? '' : ' zero'}" style="--b:var(${BAND_COLOR[b.key]});--a:${n ? Math.round(18 + 62 * n / mmax) : 8}%" title="Likelihood ${l} × severity ${s} = ${l * s} (${b.name}): ${n} findings">${n}<small>${l * s}</small></div>`;
    }
  }
  mh += `<div></div>${[1, 2, 3, 4, 5].map(l => `<div class="ax">${l}</div>`).join('')}`;
  $('#mx').innerHTML = mh;

  // hotspot heatmap zone x category
  const zl = zs.filter(s => s.obs > 0).slice(0, 10);
  const catTot = {}; zl.forEach(s => Object.entries(s.cats).forEach(([c, n]) => catTot[c] = (catTot[c] || 0) + n));
  const cats = Object.entries(catTot).sort((a, b) => b[1] - a[1]).slice(0, innerWidth < 700 ? 5 : 9).map(([c]) => c);
  const hmax = Math.max(1, ...zl.flatMap(s => cats.map(c => s.cats[c] || 0)));
  const seq = n => { const i = Math.min(7, Math.max(1, Math.ceil(n / hmax * 7))); return `background:var(--seq-${i});color:${i >= 4 ? '#fff' : 'var(--text)'}`; };
  $('#heat').innerHTML = zl.length ? `<table class="heat"><thead><tr><th></th>${cats.map(c => `<th title="${esc(c)}">${esc(shortCat(c))}</th>`).join('')}<th>Total</th></tr></thead><tbody>
    ${zl.map(s => `<tr><th>${esc(s.name)}</th>${cats.map(c => { const n = s.cats[c] || 0; return n ? `<td style="${seq(n)}" title="${esc(s.name)} · ${esc(shortCat(c))}: ${n}">${n}</td>` : '<td class="z">·</td>'; }).join('')}
    <td style="font-weight:800">${s.obs}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">No unsafe observations with a zone in this period.</p>';

  // contractor table
  const names = [...new Set([...k.mp, ...k.inc, ...k.obs].map(r => r.contractor).filter(Boolean))].sort();
  const crow = names.map(n => {
    const sub = compute(data, { ...f, contractor: n });
    const pts = sub.unsafe.reduce((s, r) => s + Number(r.risk_score || 4), 0) + sub.inc.reduce((s, r) => s + (INC_POINTS[r.incident_class] || 0), 0) + sub.overdue.length * OVERDUE_POINTS;
    return { n, mh: sub.manhours, mp: sub.avgMp, lti: sub.lti, trc: sub.trc, ltifr: sub.ltifr, trcf: sub.trcf, nm: sub.byClass['Near Miss'], high: sub.high.length,
      obs: sub.obs.length, co: sub.closeout, od: sub.overdue.length, tbt: sub.tbtAttendees, nt: sub.notices.length, idx: sub.manhours ? pts * 10000 / sub.manhours : null };
  }).sort((a, b) => (b.idx ?? -1) - (a.idx ?? -1));
  $('#ct').innerHTML = `<thead><tr><th>Contractor</th><th class="n">Risk index</th><th class="n">Person-hours</th><th class="n">LTI</th><th class="n">TRCF</th><th class="n">High-risk</th>
    <th class="n">Close-out</th><th class="n">Overdue</th><th class="n">Notices</th></tr></thead><tbody>` +
    (crow.map(r => `<tr><td>${esc(r.n)}</td><td class="n"><b>${r.idx == null ? '–' : r.idx.toFixed(1)}</b></td><td class="n">${fmtN(r.mh)}</td><td class="n">${fmtN(r.lti)}</td><td class="n">${r2(r.trcf)}</td>
    <td class="n">${fmtN(r.high)}</td><td class="n">${pct(r.co)}</td><td class="n">${fmtN(r.od)}</td><td class="n">${fmtN(r.nt)}</td></tr>`).join('') || '<tr><td colspan="9" class="muted">No data for this selection.</td></tr>') + '</tbody>';
  $('#xc').onclick = () => csvDownload(`hse-contractors-${f.from}-${f.to}.csv`, crow.map(r => ({ period: `${f.from} to ${f.to}`, contractor: r.n, risk_index: r.idx?.toFixed(1),
    person_hours: r.mh, avg_manpower: Math.round(r.mp), lti: r.lti, recordable: r.trc, ltifr: r.ltifr?.toFixed(2), trcf: r.trcf?.toFixed(2), near_misses: r.nm, high_risk_findings: r.high,
    observations: r.obs, closeout_on_time: pct(r.co), overdue: r.od, tbt_attendees: r.tbt, notices: r.nt })));

  // live feed
  $('#feed').innerHTML = feed.map(r => `<div class="fi${newIds.has(r.id) ? ' new' : ''}" data-t="${r._t}" data-id="${esc(r.id)}" role="button" tabindex="0">
    <span class="mk" style="--c:var(--series-${FORMS[r._t].color})">${FORMS[r._t].mark}</span>
    <div><div class="t">${esc(FORMS[r._t].summary(r))} ${r.risk_score ? `<span class="rb rb-${band(r.risk_score).key}">${r.risk_score}</span>` : ''}</div>
    <div class="m">${esc(r.project_code)}${r.zone ? ' · ' + esc(r.zone) : ''} · ${esc(r.created_by_name || '')} · ${r.created_at ? timeAgo(r.created_at) : fmtDate(r.date)}</div></div></div>`).join('') || '<p class="muted">No entries yet.</p>';

  // NEOM monthly statistics table
  const months = [];
  for (let d = parseDate(monthKey(f.from)); isoDate(d) <= f.to; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) months.push(isoDate(d));
  const mlist = months.slice(-12).map(m => {
    const end = isoDate(new Date(parseDate(m).getFullYear(), parseDate(m).getMonth() + 1, 0));
    return { m, k: compute(data, { ...f, from: m < f.from ? f.from : m, to: end > f.to ? f.to : end }) };
  });
  const c = n => k2 => fmtN(k2.byClass[n]);
  const ROWS = [
    ['Part A · Statistics'],
    ['Person-hours worked (month)', x => fmtN(x.manhours)], ['Average employees (incl. subcontractors)', x => fmtN(x.avgMp)], ['Person days worked', x => fmtN(x.personDays)],
    ['Person days lost', x => fmtN(x.lwd)], ['OSH inspections', x => fmtN(x.inspections)], ['OSH meetings held', x => fmtN(x.meetings)], ['OSH audits (internal and external)', x => fmtN(x.auditsAll)],
    ['Part B · Injuries and illness'],
    ['Lost time injuries (LTI)', x => fmtN(x.lti)], ['Fatality (work related)', c('Fatality (Work Related)')], ['Permanent total disability', c('Permanent Total Disability (PTD)')],
    ['Permanent partial disability', c('Permanent Partial Disability (PPD)')], ['Lost workday cases', c('Lost Workday Case (LWC)')], ['Total lost workdays', x => fmtN(x.lwd)],
    ['Restricted workday cases', c('Restricted Workday Case (RWC)')], ['Medical treatment cases', c('Medical Treatment Case (MTC)')], ['Total injuries and illness (TRC)', x => fmtN(x.trc)],
    ['Serious dangerous occurrences', c('Serious Dangerous Occurrence (SDO)')], ['First aid injuries', c('First Aid Injury (FAI)')], ['Near misses', c('Near Miss')],
    ['Part C · Rates'],
    ['LTIR (per 1,000 employees)', x => r2(x.ltir)], ['LTIFR (per 1,000,000 h)', x => r2(x.ltifr)], ['LTISR (per 1,000,000 h)', x => r2(x.ltisr)], ['TRCF (per 1,000,000 h)', x => r2(x.trcf)],
    ['Part D, E · Plant, environment, fire'],
    ['Plant / vehicle / property damage', c('Plant / Vehicle / Property Damage')], ['Environmental incidents', c('Environmental Incident')], ['Fires', c('Fire')],
    ['Part H · Training'],
    ['Toolbox talk attendees', x => fmtN(x.tbtAttendees)], ['OSH induction attendees', x => fmtN(x.inductions)], ['Management / technical trainees', x => fmtN(x.otherTraining)], ['Training hours', x => fmtN(x.trainHours)],
    ['Part I · Legal'],
    ...LISTS.noticeType.map(t => [{ 'Fine / Penalty': 'Fines / penalties' }[t] || t + 's', x => fmtN(x.notices.filter(n => n.notice_type === t).length)])
  ];
  const mName = m => parseDate(m).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
  $('#mt').innerHTML = `<thead><tr><th>Item</th>${mlist.map(x => `<th class="n">${mName(x.m)}</th>`).join('')}</tr></thead><tbody>` +
    ROWS.map(([lbl, fn]) => fn ? `<tr><td>${esc(lbl)}</td>${mlist.map(x => `<td class="n">${fn(x.k)}</td>`).join('')}</tr>` : `<tr class="grp"><td colspan="${mlist.length + 1}">${esc(lbl)}</td></tr>`).join('') + '</tbody>';
  $('#xm').onclick = () => csvDownload(`neom-pro004-monthly-${f.from}-${f.to}.csv`, ROWS.filter(r => r[1]).map(([lbl, fn]) => ({ item: lbl, ...Object.fromEntries(mlist.map(x => [mName(x.m), fn(x.k).replace(/,/g, '')])) })));

  // overdue
  const today = isoDate(new Date());
  $('#ot').innerHTML = `<thead><tr><th>Due</th><th class="n">Days late</th><th>Type</th><th>Project</th><th>Zone</th><th>Contractor</th><th>Item</th><th>Owner</th></tr></thead><tbody>` +
    (k.overdue.slice(0, 25).map(r => `<tr class="over" data-t="${r._t}" data-id="${esc(r.id)}" style="cursor:pointer"><td>${fmtDate(r.due_date)}</td><td class="n">${daysBetween(r.due_date, today)}</td>
      <td>${esc(FORMS[r._t].title)}</td><td>${esc(r.project_code)}</td><td>${esc(r.zone || '–')}</td><td>${esc(r.contractor)}</td>
      <td>${esc(shortCat(r.category) || classOf(r.incident_class).short || r.notice_type || '')}</td><td>${esc(r.action_owner || '–')}</td></tr>`).join('') || '<tr><td colspan="8" class="muted">No overdue actions.</td></tr>') + '</tbody>';
  const incs = k.inc.slice().sort((a, b) => b.date.localeCompare(a.date));
  $('#it').innerHTML = `<thead><tr><th>Date</th><th>Classification</th><th>Potential</th><th>Project</th><th>Zone</th><th>Contractor</th><th class="n">Lost days</th><th>Status</th></tr></thead><tbody>` +
    (incs.slice(0, 30).map(r => `<tr data-t="incidents" data-id="${esc(r.id)}" style="cursor:pointer"><td>${fmtDate(r.date)}</td><td>${esc(classOf(r.incident_class).short || r.incident_class)}${r.sub_type ? ' · ' + esc(r.sub_type) : ''}</td>
      <td>${r.potential_severity ? 'S' + r.potential_severity : '–'}</td><td>${esc(r.project_code)}</td><td>${esc(r.zone || '–')}</td><td>${esc(r.contractor)}</td><td class="n">${fmtN(r.lost_workdays)}</td><td>${esc(r.status)}</td></tr>`).join('')
      || '<tr><td colspan="8" class="muted">No incidents in this period.</td></tr>') + '</tbody>';
  dash.querySelectorAll('[data-t][data-id]').forEach(el => { el.onclick = () => showRecord(el.dataset.t, el.dataset.id); el.onkeydown = e => { if (e.key === 'Enter') el.onclick(); }; });

  drawCharts(k, f, zs, crow, monthly);
  drawMap(k, f, zs, data).catch(e => { $('#map').innerHTML = `<p class="muted small" style="padding:16px">Map could not load: ${esc(e.message)}</p>`; });
}

function csvDownload(name, rows) {
  if (!rows.length) return toast('Nothing to download');
  const cols = Object.keys(rows[0]);
  const q = v => { v = v == null ? '' : String(v); return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; };
  const csv = [cols.join(','), ...rows.map(r => cols.map(c => q(r[c])).join(','))].join('\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' })); a.download = name; a.click();
}

// demo only: add a random high-risk observation to show the live update
async function simulateEntry() {
  const z = state.masters.zones[Math.floor(Math.random() * state.masters.zones.length)];
  const L = 3 + Math.floor(Math.random() * 3), S = 3 + Math.floor(Math.random() * 2), sc = L * S;
  const cat = ['Working at Height (PRO-037)', 'Excavation (PRO-040)', 'Lifting Operations (PRO-039)', 'Electrical Safety (PRO-042)'][Math.floor(Math.random() * 4)];
  const c = state.masters.contractors[Math.floor(Math.random() * state.masters.contractors.length)];
  await db.insert('observations', { date: isoDate(new Date()), project_code: z.project_code, zone: z.name, contractor: c.name, obs_type: 'Unsafe condition', category: cat,
    likelihood: L, severity: S, risk_score: sc, risk: band(sc).name, description: 'Simulated entry from site (demo)', action_required: 'Stop work and correct',
    due_date: isoDate(new Date()), status: 'Open', created_by_name: 'Site officer (demo)',
    latitude: z.latitude + (Math.random() - .5) * .0015, longitude: z.longitude + (Math.random() - .5) * .0015 });
}

// ---------------- map (Leaflet + OpenStreetMap / Esri imagery) ----------------
let leafletP = null;
function ensureLeaflet() {
  if (window.L) return Promise.resolve();
  return leafletP ??= new Promise((res, rej) => {
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css'; document.head.appendChild(l);
    const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js';
    s.onload = res; s.onerror = () => { leafletP = null; rej(new Error('needs an internet connection')); }; document.head.appendChild(s);
  });
}
async function drawMap(k, f, zs, data) {
  await ensureLeaflet();
  const el = document.getElementById('map'); if (!el) return;
  if (map) { map.remove(); map = null; }
  const col = n => css(n);
  const pcol = { focus: col('--critical'), watch: col('--warning'), routine: col('--good'), none: '#9aa0a6' };
  const projects = state.masters.projects.filter(p => p.active !== false && (!f.project || p.code === f.project));
  // zone positions: master coordinates, else average GPS of its records, else ring around the project
  const zpos = new Map();
  state.masters.zones.forEach(z => { if (z.latitude != null) zpos.set(z.project_code + '|' + z.name, [z.latitude, z.longitude]); });
  zs.forEach((s, i) => {
    if (zpos.has(s.key)) return;
    if (s.pts.length) { zpos.set(s.key, [s.pts.reduce((a, p) => a + p[0], 0) / s.pts.length, s.pts.reduce((a, p) => a + p[1], 0) / s.pts.length]); return; }
    const p = projects.find(x => x.code === s.project); if (p?.latitude == null) return;
    const a = i * 2.4; zpos.set(s.key, [p.latitude + Math.sin(a) * .004, p.longitude + Math.cos(a) * .004]);
  });
  const bounds = [];
  projects.forEach(p => { if (p.latitude != null) bounds.push([p.latitude, p.longitude]); });
  zs.forEach(s => { const z = zpos.get(s.key); if (z) bounds.push(z); });
  if (!bounds.length) { el.innerHTML = '<p class="muted" style="padding:20px">Add latitude and longitude to projects or zones in Settings to see them on the map.</p>'; return; }

  map = L.map(el, { scrollWheelZoom: false, zoomControl: true, attributionControl: true });
  const sat = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: 'Imagery © Esri, Maxar, Earthstar Geographics' });
  const street = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap contributors' });
  sat.addTo(map);

  const zoneLayer = L.layerGroup(), obsLayer = L.layerGroup(), incLayer = L.layerGroup(), allObsLayer = L.layerGroup(), projLayer = L.layerGroup();
  zs.forEach(s => {
    const z = zpos.get(s.key); if (!z) return;
    const c = pcol[s.priority];
    L.circle(z, { radius: 110 + 220 * s.share, color: c, weight: 2, fillColor: c, fillOpacity: .28 })
      .bindTooltip(`${s.name}`, { permanent: true, direction: 'top', className: 'zone-lbl', offset: [0, -6] })
      .bindPopup(`<h4>${esc(s.name)}</h4><div class="muted">${esc(s.project)} · ${esc(projName(s.project))}</div>${prio(s.priority)}
        <table><tr><td>Risk points</td><td>${fmtN(s.points)}</td></tr><tr><td>High-risk findings</td><td>${fmtN(s.high)}</td></tr>
        <tr><td>Incidents</td><td>${fmtN(s.inc)}</td></tr><tr><td>Overdue actions</td><td>${fmtN(s.overdue)}</td></tr><tr><td>Inspections</td><td>${fmtN(s.insp)}</td></tr></table>
        ${s.topCat ? `<div style="margin-top:6px">Top hazard: <b>${esc(shortCat(s.topCat))}</b></div>` : ''}`).addTo(zoneLayer);
  });
  const recPopup = (r, t) => `<h4>${esc(FORMS[t].summary(r))}</h4><div>${fmtDate(r.date)} · ${esc(r.zone || '')}</div><div class="muted">${esc(r.contractor)} · ${esc(r.status || '')}</div>
    ${r.risk_score ? `<div style="margin-top:4px"><span class="rb rb-${band(r.risk_score).key}">${r.risk_score} · ${band(r.risk_score).name}</span></div>` : ''}
    <div style="margin-top:6px">${esc(r.description || '').slice(0, 140)}</div>`;
  k.unsafe.forEach(r => {
    if (r.latitude == null) return;
    const b = band(r.risk_score); const c = b ? col(BAND_COLOR[b.key]) : '#9aa0a6';
    const m = L.circleMarker([r.latitude, r.longitude], { radius: isHigh(r) ? 7 : 5, color: '#fff', weight: 1.5, fillColor: c, fillOpacity: .95 }).bindPopup(recPopup(r, 'observations'));
    (isHigh(r) ? obsLayer : allObsLayer).addLayer(m);
  });
  k.inc.forEach(r => {
    if (r.latitude == null) return;
    L.circleMarker([r.latitude, r.longitude], { radius: 8, color: '#fff', weight: 2.5, fillColor: '#0d1016', fillOpacity: 1 }).bindPopup(recPopup(r, 'incidents')).addTo(incLayer);
  });
  projects.forEach(p => {
    if (p.latitude == null) return;
    const pk = compute(data, { ...f, project: p.code, zone: '' });
    const pz = zs.filter(s => s.project === p.code && s.points > 0)[0];
    L.marker([p.latitude, p.longitude], { icon: L.divIcon({ className: '', html: `<span class="proj-pin">${esc(p.code)}</span>`, iconSize: [0, 0] }), zIndexOffset: 1000 })
      .bindPopup(`<h4>${esc(p.code)} · ${esc(p.name)}</h4><div class="muted">${esc(p.location || '')}</div>
        <table><tr><td>Days since LTI</td><td>${pk.daysSince == null ? 'No LTI' : fmtN(pk.daysSince)}</td></tr><tr><td>Person-hours</td><td>${fmtN(pk.manhours)}</td></tr>
        <tr><td>Average manpower</td><td>${fmtN(pk.avgMp)}</td></tr><tr><td>TRCF</td><td>${r2(pk.trcf)}</td></tr><tr><td>Open high-risk</td><td>${fmtN(pk.openHigh.length)}</td></tr>
        <tr><td>Overdue actions</td><td>${fmtN(pk.overdue.length)}</td></tr></table>${pz ? `<div style="margin-top:6px">Focus zone: <b>${esc(pz.name)}</b></div>` : ''}`).addTo(projLayer);
  });
  [zoneLayer, obsLayer, incLayer, projLayer].forEach(l => l.addTo(map));
  L.control.layers({ Satellite: sat, Streets: street },
    { 'Projects': projLayer, 'Zones by focus priority': zoneLayer, 'High-risk findings': obsLayer, 'Other findings': allObsLayer, 'Incidents': incLayer },
    { collapsed: innerWidth < 700 }).addTo(map);
  L.control.scale({ imperial: false }).addTo(map);
  map.fitBounds(L.latLngBounds(bounds).pad(0.25), { maxZoom: 16 });
  const lbl = () => el.classList.toggle('lbl-off', map.getZoom() < 14);
  map.on('zoomend', lbl); lbl();
  el.addEventListener('click', () => map?.scrollWheelZoom.enable(), { once: true });
}

// ---------------- charts (Chart.js) ----------------
function drawCharts(k, f, zs, crow, monthly) {
  charts.forEach(c => c.destroy()); charts = [];
  if (typeof Chart === 'undefined') {
    document.querySelectorAll('.chart-wrap').forEach(w => w.innerHTML = '<p class="muted small">Charts need an internet connection. Figures and tables are complete.</p>');
    return;
  }
  const ink = css('--text'), ink2 = css('--text-2'), grid = css('--grid'), surface = css('--surface');
  const S = i => css('--series-' + i);
  Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
  Chart.defaults.font.size = 12;
  Chart.defaults.color = ink2;
  const tooltip = { backgroundColor: surface, titleColor: ink, bodyColor: ink, footerColor: ink, borderColor: grid, borderWidth: 1, padding: 10, boxPadding: 4 };
  const axis = (extra = {}) => ({ grid: { color: grid, drawTicks: false }, border: { display: false }, ticks: { color: ink2, padding: 6 }, ...extra });
  const legend = (id, items, dot) => { document.getElementById(id).innerHTML = items.map(([n, c]) => `<span><i class="${dot ? 'dot' : ''}" style="background:${c}"></i>${esc(n)}</span>`).join(''); };
  const trunc = max => function (v) { const l = this.getLabelForValue(v); return l.length > max ? l.slice(0, max - 1) + '…' : l; };

  // time buckets
  const buckets = () => {
    const m = new Map();
    for (let d = parseDate(monthly ? monthKey(f.from) : weekStart(f.from)); isoDate(d) <= f.to; d = monthly ? new Date(d.getFullYear(), d.getMonth() + 1, 1) : addDays(d, 7)) m.set(isoDate(d), 0);
    return m;
  };
  const bkey = ds => monthly ? monthKey(ds) : weekStart(ds);
  const bk = [...buckets().keys()];
  const blab = bk.map(s => parseDate(s).toLocaleDateString('en-GB', monthly ? { month: 'short', year: '2-digit' } : { day: 'numeric', month: 'short' }));
  const btitle = i => (monthly ? 'Month of ' : 'Week of ') + i[0].label;
  const vBar = { borderRadius: { topLeft: 4, topRight: 4 }, borderSkipped: 'bottom', maxBarThickness: 30 };

  // 1. findings by risk band over time (stacked, status colours with legend)
  const bands = CONFIG.RISK_BANDS;
  const byBand = Object.fromEntries(bands.map(b => [b.key, buckets()]));
  k.unsafe.forEach(r => { const b = band(r.risk_score); if (!b) return; const m = byBand[b.key], key = bkey(r.date); if (m.has(key)) m.set(key, m.get(key) + 1); });
  legend('lg-r', bands.map(b => [b.name, css(BAND_COLOR[b.key])]));
  charts.push(new Chart(document.getElementById('c-risk'), {
    type: 'bar',
    data: { labels: blab, datasets: bands.map((b, i) => ({ label: b.name, data: [...byBand[b.key].values()], backgroundColor: css(BAND_COLOR[b.key]),
      borderColor: surface, borderWidth: { top: 2 }, borderSkipped: false, maxBarThickness: 30, ...(i === bands.length - 1 ? { borderRadius: { topLeft: 4, topRight: 4 } } : {}) })) },
    options: { maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { ...tooltip, mode: 'index', intersect: false, callbacks: { title: btitle, footer: i => `Total ${i.reduce((s, x) => s + x.raw, 0)}` } } },
      scales: { x: axis({ stacked: true, grid: { display: false } }), y: axis({ stacked: true, beginAtZero: true, ticks: { color: ink2, precision: 0 } }) } }
  }));

  // 2. contractor risk index
  const cr = crow.filter(r => r.idx != null);
  charts.push(new Chart(document.getElementById('c-con'), {
    type: 'bar',
    data: { labels: cr.map(r => r.n), datasets: [{ label: 'Risk index', data: cr.map(r => +r.idx.toFixed(1)), backgroundColor: S(1), borderRadius: { topRight: 4, bottomRight: 4 }, borderSkipped: 'left', maxBarThickness: 26 }] },
    options: { indexAxis: 'y', maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { ...tooltip, displayColors: false,
      callbacks: { label: i => `${i.raw} risk points per 10,000 h`, afterLabel: i => `${fmtN(cr[i.dataIndex].mh)} person-hours · ${cr[i.dataIndex].high} high-risk findings` } } },
      scales: { x: axis({ beginAtZero: true }), y: axis({ grid: { display: false }, ticks: { color: ink } }) } }
  }));

  // 3. incidents by NEOM class
  const cls = INCIDENT_CLASSES.filter(c => c.name !== 'Fatality (Non Work Related)' || k.byClass[c.name]);
  charts.push(new Chart(document.getElementById('c-inc'), {
    type: 'bar',
    data: { labels: cls.map(c => `${c.short}  ${k.byClass[c.name]}`), datasets: [{ label: 'Incidents', data: cls.map(c => k.byClass[c.name]), backgroundColor: S(1),
      borderRadius: { topRight: 4, bottomRight: 4 }, borderSkipped: 'left', maxBarThickness: 20 }] },
    options: { indexAxis: 'y', maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { ...tooltip, displayColors: false,
      callbacks: { title: i => cls[i[0].dataIndex].name, label: i => `${i.raw} in period` } } },
      scales: { x: axis({ beginAtZero: true, ticks: { color: ink2, precision: 0 } }), y: axis({ grid: { display: false }, ticks: { color: ink } }) } }
  }));

  // 4. top observation categories, stacked by type
  const obsTypes = [['Unsafe act', S(1)], ['Unsafe condition', S(2)], ['Positive', S(3)]];
  const cats = {};
  k.obs.forEach(r => { cats[r.category] ??= { total: 0 }; cats[r.category][r.obs_type] = (cats[r.category][r.obs_type] || 0) + 1; cats[r.category].total++; });
  const top = Object.entries(cats).sort((a, b) => b[1].total - a[1].total).slice(0, 10);
  legend('lg-o', obsTypes);
  charts.push(new Chart(document.getElementById('c-cat'), {
    type: 'bar',
    data: { labels: top.map(([c]) => shortCat(c)), datasets: obsTypes.map(([n, c], i) => ({ label: n, data: top.map(([, v]) => v[n] || 0), backgroundColor: c,
      borderColor: surface, borderWidth: { right: 2 }, borderSkipped: false, maxBarThickness: 20, ...(i === 2 ? { borderRadius: { topRight: 4, bottomRight: 4 } } : {}) })) },
    options: { indexAxis: 'y', maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { ...tooltip, mode: 'index', intersect: false,
      callbacks: { title: i => top[i[0].dataIndex][0], footer: i => `Total ${i.reduce((s, x) => s + x.raw, 0)}` } } },
      scales: { x: axis({ stacked: true, beginAtZero: true, ticks: { color: ink2, precision: 0 } }),
        y: axis({ stacked: true, grid: { display: false }, ticks: { color: ink, callback: trunc(innerWidth < 600 ? 16 : 28) } }) } }
  }));

  // 5. observation trend lines
  const tr = Object.fromEntries(obsTypes.map(([n]) => [n, buckets()]));
  k.obs.forEach(r => { const m = tr[r.obs_type], key = bkey(r.date); if (m?.has(key)) m.set(key, m.get(key) + 1); });
  legend('lg-t', obsTypes);
  charts.push(new Chart(document.getElementById('c-trend'), {
    type: 'line',
    data: { labels: blab, datasets: obsTypes.map(([n, c]) => ({ label: n, data: [...tr[n].values()], borderColor: c, backgroundColor: c, borderWidth: 2, cubicInterpolationMode: 'monotone',
      pointRadius: 0, pointHoverRadius: 5, pointHoverBorderColor: surface, pointHoverBorderWidth: 2 })) },
    options: { maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, plugins: { legend: { display: false }, tooltip: { ...tooltip, callbacks: { title: btitle } } },
      scales: { x: axis({ grid: { display: false }, ticks: { color: ink2, maxTicksLimit: 8 } }), y: axis({ beginAtZero: true, ticks: { color: ink2, precision: 0 } }) } }
  }));

  drawGauges(k, surface, ink, ink2, grid, tooltip);
  drawDonuts(k, S, surface, ink, tooltip);

  // 6. person-hours
  const mh = buckets();
  k.mp.forEach(r => { const key = bkey(r.date); if (mh.has(key)) mh.set(key, mh.get(key) + Number(r.manhours || 0)); });
  charts.push(new Chart(document.getElementById('c-mh'), {
    type: 'bar',
    data: { labels: blab, datasets: [{ label: 'Person-hours', data: [...mh.values()], backgroundColor: S(1), ...vBar }] },
    options: { maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { ...tooltip, displayColors: false, callbacks: { title: btitle, label: i => `${fmtN(i.raw)} person-hours` } } },
      scales: { x: axis({ grid: { display: false }, ticks: { color: ink2, maxTicksLimit: 10 } }), y: axis({ beginAtZero: true, ticks: { color: ink2, padding: 6, callback: v => v >= 1000 ? fmtN(v / 1000) + 'k' : v } }) } }
  }));
}

// ---------------- gauge meters (half doughnut with needle) ----------------
const needlePlugin = {
  id: 'needle',
  afterDatasetsDraw(c, args, o) {
    const arc = c.getDatasetMeta(0).data[0]; if (!arc || o.frac == null) return;
    const { ctx } = c, cx = arc.x, cy = arc.y, r = arc.outerRadius;
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(Math.PI * (1 + Math.max(0, Math.min(1, o.frac))));
    ctx.beginPath(); ctx.moveTo(0, -3.5); ctx.lineTo(r * .9, 0); ctx.lineTo(0, 3.5); ctx.closePath(); ctx.fillStyle = o.color; ctx.fill(); ctx.restore();
    ctx.beginPath(); ctx.arc(cx, cy, 6, 0, Math.PI * 2); ctx.fillStyle = o.color; ctx.fill();
  }
};
function drawGauges(k, surface, ink, ink2, grid) {
  const T = CONFIG.TARGETS, G = css('--good'), A = css('--warning'), R = css('--critical');
  const lower = (name, v, t, unit = '') => { const max = Math.max(t * 2, (v || 0) * 1.1, 0.01); return { name, v, t, max, unit, lower: true,
    bands: [[t, G], [Math.min(t * 1.5, max), A], [max, R]] }; };
  const higher = (name, v, t) => ({ name, v, t, max: 100, unit: '%', lower: false,
    bands: t >= 100 ? [[90, R], [99.5, A], [100, G]] : [[Math.max(0, t - 15), R], [t, A], [100, G]] });
  const specs = [
    lower('LTIFR', k.ltifr, T.LTIFR), lower('TRCF', k.trcf, T.TRCF), lower('LTISR', k.ltisr, T.LTISR),
    higher('Close-out on time', k.closeout == null ? null : k.closeout * 100, T.CLOSEOUT * 100),
    higher('High-risk permit cover', k.hrCoverage == null ? null : k.hrCoverage * 100, T.HIGH_RISK_COVERAGE * 100),
    higher('Audit score', k.auditScore, T.AUDIT_SCORE)
  ];
  const el = document.getElementById('gauges');
  el.innerHTML = specs.map((s, i) => {
    const has = s.v != null && !isNaN(s.v);
    const ok = has && (s.lower ? s.v <= s.t : s.v >= s.t);
    const st = !has ? '<span class="status na"><i></i>No data</span>' : ok ? '<span class="status good"><i></i>On target</span>' : `<span class="status bad"><i></i>${s.lower ? 'Above' : 'Below'} target</span>`;
    const val = !has ? '–' : s.unit === '%' ? Math.round(s.v) + '%' : s.v.toFixed(2);
    return `<div class="gauge" title="${esc(s.name)}: ${val}, target ${s.lower ? '≤' : '≥'} ${s.unit === '%' ? Math.round(s.t) + '%' : s.t}">
      <div class="gk">${esc(s.name)}</div><div class="gw"><canvas id="g${i}" aria-label="${esc(s.name)} gauge"></canvas></div>
      <div class="gv">${val}</div><div class="gs">Target ${s.lower ? '≤' : '≥'} ${s.unit === '%' ? Math.round(s.t) + '%' : s.t} · ${st}</div></div>`;
  }).join('');
  specs.forEach((s, i) => {
    const has = s.v != null && !isNaN(s.v);
    let prev = 0; const widths = s.bands.map(([to]) => { const w = Math.max(0, to - prev); prev = to; return w; });
    charts.push(new Chart(document.getElementById('g' + i), {
      type: 'doughnut',
      data: { datasets: [{ data: has ? widths : [1], backgroundColor: has ? s.bands.map(b => b[1]) : [grid], borderColor: surface, borderWidth: 2, borderRadius: 3 }] },
      options: { maintainAspectRatio: false, rotation: -90, circumference: 180, cutout: '70%', events: [], animation: { duration: 500 },
        layout: { padding: { bottom: 4 } }, plugins: { legend: { display: false }, tooltip: { enabled: false }, needle: { frac: has ? s.v / s.max : null, color: ink } } },
      plugins: [needlePlugin]
    }));
  });
}

// ---------------- donut charts ----------------
function drawDonuts(k, S, surface, ink, tooltip) {
  const other = css('--text-2');
  const donut = (id, items, centreLabel) => {
    const rows = items.filter(x => x[1] > 0), total = rows.reduce((s, x) => s + x[1], 0);
    document.getElementById('dc-' + id).innerHTML = `<div><b>${fmtN(total)}</b><span>${esc(centreLabel)}</span></div>`;
    document.getElementById('dl-' + id).innerHTML = items.map(([n, v, c]) => `<div><i style="background:${c}"></i><span>${esc(n)}</span><b>${fmtN(v)}</b><span class="p">${total ? Math.round(v * 100 / total) : 0}%</span></div>`).join('');
    charts.push(new Chart(document.getElementById('d-' + id), {
      type: 'doughnut',
      data: { labels: rows.map(x => x[0]), datasets: [{ data: rows.length ? rows.map(x => x[1]) : [1], backgroundColor: rows.length ? rows.map(x => x[2]) : [css('--grid')],
        borderColor: surface, borderWidth: 2, hoverOffset: 6 }] },
      options: { maintainAspectRatio: false, cutout: '66%', plugins: { legend: { display: false },
        tooltip: { ...tooltip, enabled: rows.length > 0, callbacks: { label: i => ` ${fmtN(i.raw)} (${Math.round(i.raw * 100 / total)}%)` } } } }
    }));
  };
  donut('obs', [['Unsafe act', k.obs.filter(r => r.obs_type === 'Unsafe act').length, S(1)], ['Unsafe condition', k.obs.filter(r => r.obs_type === 'Unsafe condition').length, S(2)],
    ['Positive', k.obs.filter(r => r.obs_type === 'Positive').length, S(3)]], 'observations');
  donut('risk', CONFIG.RISK_BANDS.map(b => [b.name, k.unsafe.filter(r => band(r.risk_score)?.key === b.key).length, css(BAND_COLOR[b.key])]), 'rated findings');
  const grp = r => { const c = classOf(r.incident_class);
    return c.injury ? 'Injuries' : /Near Miss|SDO|Dangerous/.test(r.incident_class) ? 'Near miss / SDO' : /Damage/.test(r.incident_class) ? 'Damage' : /Environ/.test(r.incident_class) ? 'Environmental' : 'Fire'; };
  const gNames = [['Injuries', S(1)], ['Near miss / SDO', S(2)], ['Damage', S(3)], ['Environmental', S(7)], ['Fire', S(5)]];
  donut('inc', gNames.map(([n, c]) => [n, k.inc.filter(r => grp(r) === n).length, c]), 'incidents');
  const pt = {}; k.per.forEach(r => pt[r.work_type] = (pt[r.work_type] || 0) + 1);
  const top = Object.entries(pt).sort((a, b) => b[1] - a[1]); const pc = [S(1), S(2), S(3), S(7)];
  const items = top.slice(0, 4).map(([n, v], i) => [n, v, pc[i]]);
  if (top.length > 4) items.push(['Other', top.slice(4).reduce((s, x) => s + x[1], 0), other]);
  donut('ptw', items, 'permits');
}
