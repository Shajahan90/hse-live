// Form definitions, aligned to the NEOM OSH Management System. Field keys match database columns.
import { CONFIG } from './config.js';

// NEOM OSH MS PRO-003 classification. lti / trc flags drive LTIFR and TRCF (PRO-004).
export const INCIDENT_CLASSES = [
  { name: 'Fatality (Work Related)', short: 'Fatality', lti: true, trc: true, injury: true },
  { name: 'Permanent Total Disability (PTD)', short: 'PTD', lti: true, trc: true, injury: true },
  { name: 'Permanent Partial Disability (PPD)', short: 'PPD', lti: true, trc: true, injury: true },
  { name: 'Lost Workday Case (LWC)', short: 'LWC', lti: true, trc: true, injury: true, lwd: true },
  { name: 'Restricted Workday Case (RWC)', short: 'RWC', trc: true, injury: true },
  { name: 'Medical Treatment Case (MTC)', short: 'MTC', trc: true, injury: true },
  { name: 'First Aid Injury (FAI)', short: 'First aid', injury: true },
  { name: 'Serious Dangerous Occurrence (SDO)', short: 'SDO' },
  { name: 'Near Miss', short: 'Near miss' },
  { name: 'Plant / Vehicle / Property Damage', short: 'Damage', sub: 'damageType' },
  { name: 'Environmental Incident', short: 'Environmental', sub: 'envType' },
  { name: 'Fire', short: 'Fire' },
  { name: 'Fatality (Non Work Related)', short: 'Non-work fatality', injury: true }
];
export const classOf = name => INCIDENT_CLASSES.find(c => c.name === name) || {};

export const LIKELIHOOD = ['1 Improbable', '2 Remote', '3 Possible', '4 Probable', '5 Almost certain'];
export const SEVERITY = ['1 Negligible / first aid', '2 Minor / MTC', '3 Major / LTI', '4 Single fatality', '5 Multiple fatality'];
export function band(score) {
  if (!score) return null;
  return CONFIG.RISK_BANDS.find(b => score <= b.max) || CONFIG.RISK_BANDS.at(-1);
}

export const LISTS = {
  shift: ['Day', 'Night'],
  yesNo: ['Yes', 'No'],
  incidentClass: INCIDENT_CLASSES.map(c => c.name),
  damageType: ['Heavy Plant', 'Light Plant', 'Light Vehicle', 'Trucks and Trailer', 'Static Equipment / Property'],
  envType: ['Spill / release to land', 'Spill / release to water or groundwater', 'Release to atmosphere', 'Noise / vibration',
    'Vegetation removal or harm', 'Harm to animal species', 'Damage to heritage site / item', 'Waste mismanagement', 'Other'],
  personCategory: ['Direct employee', 'Subcontractor (not registered with NEOM-OSHFS)', 'Visitor / third party'],
  status: ['Open', 'Under investigation', 'Action pending', 'Closed'],
  obsType: ['Unsafe act', 'Unsafe condition', 'Positive'],
  // Observation categories mapped to NEOM OSH MS procedures
  obsCategory: [
    'Working at Height (PRO-037)', 'Scaffolding (PRO-041)', 'Ladders (PRO-020)', 'Lifting Operations (PRO-039)',
    'Excavation (PRO-040)', 'Confined Space (PRO-038)', 'Electrical Safety (PRO-042)', 'Lock Out Tag Out (PRO-043)',
    'Permit to Work (PRO-044)', 'Hot Work (PRO-050)', 'Fire Safety (PRO-009)', 'Plant, Equipment & Machinery (PRO-054)',
    'Powered Lift Trucks (PRO-055)', 'Traffic Management (PRO-048)', 'Work on or near Roads (PRO-045)',
    'Portable Power Tools (PRO-018)', 'Manual Handling (PRO-023)', 'Hazardous Substances (PRO-016)',
    'Compressed Gases / LPG (PRO-051/052)', 'Safety in the Heat (PRO-014)', 'PPE (PRO-035)',
    'Barricading of Hazards (PRO-046)', 'Signage (PRO-025)', 'Housekeeping', 'Waste Management (PRO-026)',
    'Welfare & Accommodation (PRO-019)', 'First Aid & Emergency (PRO-010/011)', 'Temporary Works (PRO-061)',
    'Steel Erection (PRO-058)', 'Concrete Placing (PRO-060)', 'Working Alone / Out of Hours (PRO-022/049)',
    'Site Security (PRO-036)', 'Environmental', 'Behaviour / Unsafe Act'
  ],
  permitType: ['General', 'Hot Work', 'Work at Height', 'Confined Space', 'Excavation', 'Lifting', 'Electrical Isolation (LOTO)',
    'Road Closure', 'Night Work'],
  permitStatus: ['Active', 'Closed', 'Suspended', 'Cancelled'],
  inspType: ['OSH inspection (PRO-001)', 'Internal OSH audit (PRO-002)', 'External OSH audit', 'Environmental inspection',
    'Plant & vehicle inspection (PRO-054)', 'Lifting equipment inspection (PRO-039)', 'Electrical safety assessment (PRO-042)',
    'Welfare / accommodation inspection (PRO-019)'],
  trainType: ['Toolbox Talk', 'OSH Induction', 'Management', 'Trade / Technical'],    // FOR-001 Part H
  drillType: ['OSH meeting', 'Emergency drill (PRO-010)', 'Management site visit'],
  noticeType: ['Warning Notice', 'Improvement Notice', 'Prohibition Notice', 'Stop Notice', 'Fine / Penalty', 'Prosecution'],
  issuedBy: ['NEOM-OSHFS', 'Client / PPS', 'Consultant / PMC', 'Contractor (internal)'],
  rootCause: ['Procedure not followed', 'Inadequate supervision', 'Inadequate planning / RA', 'Equipment failure',
    'Lack of training / competence', 'Housekeeping', 'Environmental conditions', 'Fatigue / heat stress', 'Other']
};

const project = { k: 'project_code', label: 'Project', type: 'project', req: true, remember: true };
const zone = { k: 'zone', label: 'Zone / area', type: 'zone', remember: true };
const contractor = { k: 'contractor', label: 'Contractor', type: 'contractor', req: true, remember: true };
const today = { k: 'date', label: 'Date', type: 'date', req: true, def: 'today' };
const gps = { k: 'gps', label: 'GPS location', type: 'gps' };

export const FORMS = {
  observations: {
    title: 'Observation', hint: 'Unsafe act, unsafe condition or good practice', mark: 'OB', color: 1,
    fields: [
      today, project, zone, contractor,
      { k: 'location', label: 'Exact spot', type: 'text', placeholder: 'e.g. Block B, level 2 east side' },
      { k: 'obs_type', label: 'Type', type: 'chips', list: 'obsType', req: true },
      { k: 'category', label: 'Category (NEOM OSH MS)', type: 'select', list: 'obsCategory', req: true },
      { k: 'likelihood', label: 'Likelihood (PRO-005)', type: 'rating', labels: LIKELIHOOD, reqUnless: ['obs_type', 'Positive'] },
      { k: 'severity', label: 'Severity (PRO-005)', type: 'rating', labels: SEVERITY, reqUnless: ['obs_type', 'Positive'] },
      { k: 'risk_score', label: 'Risk rating', type: 'riskbadge' },
      { k: 'description', label: 'What did you see?', type: 'textarea', req: true },
      { k: 'photo_path', label: 'Photo', type: 'photo' },
      gps,
      { k: 'action_required', label: 'Action required', type: 'textarea' },
      { k: 'action_owner', label: 'Action owner', type: 'text' },
      { k: 'due_date', label: 'Due date', type: 'date', allowFuture: true },
      { k: 'status', label: 'Status', type: 'chips', list: 'status', def: 'Open', req: true }
    ],
    summary: r => `${shortCat(r.category)} · ${r.obs_type}`, closable: true
  },
  incidents: {
    title: 'Incident', hint: 'Injury, near miss, SDO, damage, environmental, fire', mark: 'IN', color: 8,
    fields: [
      today, { k: 'time', label: 'Time', type: 'time' }, project, zone, contractor,
      { k: 'location', label: 'Exact spot', type: 'text' },
      { k: 'incident_class', label: 'Classification (PRO-003)', type: 'select', list: 'incidentClass', req: true },
      { k: 'sub_type', label: 'Damage / environmental type', type: 'subtype' },
      { k: 'person_category', label: 'Injured person category', type: 'select', list: 'personCategory' },
      { k: 'potential_severity', label: 'Potential severity (PRO-005)', type: 'rating', labels: SEVERITY, req: true },
      { k: 'description', label: 'What happened?', type: 'textarea', req: true },
      { k: 'photo_path', label: 'Photo', type: 'photo' },
      gps,
      { k: 'immediate_cause', label: 'Immediate cause', type: 'text' },
      { k: 'root_cause', label: 'Root cause', type: 'select', list: 'rootCause' },
      { k: 'lost_workdays', label: 'Lost workdays (max 180)', type: 'number', def: 0, min: 0, max: 180 },
      { k: 'corrective_action', label: 'Corrective action', type: 'textarea' },
      { k: 'action_owner', label: 'Action owner', type: 'text' },
      { k: 'due_date', label: 'Action due date', type: 'date', allowFuture: true },
      { k: 'status', label: 'Status', type: 'chips', list: 'status', def: 'Open', req: true }
    ],
    summary: r => `${classOf(r.incident_class).short || r.incident_class}${r.sub_type ? ' · ' + r.sub_type : ''}`, closable: true
  },
  manpower: {
    title: 'Daily person-hours', hint: 'Manpower and hours per contractor per day', mark: 'MH', color: 3,
    fields: [
      { ...today, def: 'yesterday' }, project, contractor,
      { k: 'shift', label: 'Shift', type: 'chips', list: 'shift', def: 'Day', req: true },
      { k: 'manpower', label: 'Manpower (workers)', type: 'number', req: true, min: 0 },
      { k: 'manhours', label: 'Person-hours worked', type: 'number', req: true, min: 0 },
      { k: 'safety_officers', label: 'Safety officers on duty', type: 'number', min: 0 },
      { k: 'remarks', label: 'Remarks', type: 'text' }
    ],
    validate: v => (Number(v.manhours) > Number(v.manpower) * 14)
      ? 'Person-hours are more than 14 hours per worker. Check the numbers.' : null,
    summary: r => `${fmtN(r.manpower)} workers · ${fmtN(r.manhours)} h`
  },
  training: {
    title: 'Toolbox talk / training', hint: 'TBT, OSH induction, management or trade training', mark: 'TB', color: 6,
    fields: [
      today, project, zone, contractor,
      { k: 'train_type', label: 'Type (FOR-001 Part H)', type: 'chips', list: 'trainType', def: 'Toolbox Talk', req: true },
      { k: 'topic', label: 'Topic', type: 'text', req: true },
      { k: 'attendees', label: 'Attendees', type: 'number', req: true, min: 0 },
      { k: 'duration_hours', label: 'Duration (hours)', type: 'number', step: '0.25', min: 0, def: 0.25 },
      { k: 'photo_path', label: 'Photo / attendance sheet', type: 'photo' },
      { k: 'remarks', label: 'Remarks', type: 'text' }
    ],
    summary: r => `${r.train_type} · ${r.topic} · ${fmtN(r.attendees)} attended`
  },
  permits: {
    title: 'Permit to work', hint: 'PRO-044 permits issued, active or closed', mark: 'PT', color: 4,
    fields: [
      { ...today, label: 'Issued date' }, project, zone, contractor,
      { k: 'permit_no', label: 'Permit number', type: 'text' },
      { k: 'work_type', label: 'Work type', type: 'select', list: 'permitType', req: true },
      { k: 'high_risk', label: 'High risk?', type: 'chips', list: 'yesNo', req: true },
      { k: 'night_work', label: 'Night work (PRO-049)?', type: 'chips', list: 'yesNo', def: 'No', req: true },
      { k: 'officer_present', label: 'Safety officer present?', type: 'chips', list: 'yesNo', req: true },
      { k: 'valid_until', label: 'Valid until', type: 'date', allowFuture: true },
      { k: 'status', label: 'Status', type: 'chips', list: 'permitStatus', def: 'Active', req: true },
      { k: 'description', label: 'Work description', type: 'textarea' }
    ],
    summary: r => `${r.work_type} · ${r.status}`, closable: true
  },
  inspections: {
    title: 'Inspection / audit', hint: 'PRO-001 inspections, PRO-002 audits', mark: 'IA', color: 7,
    fields: [
      today, project, zone, contractor,
      { k: 'insp_type', label: 'Type', type: 'select', list: 'inspType', req: true },
      { k: 'planned', label: 'Planned?', type: 'chips', list: 'yesNo', def: 'Yes', req: true },
      { k: 'score', label: 'Score % (audits)', type: 'number', min: 0, max: 100 },
      { k: 'findings', label: 'Number of findings', type: 'number', min: 0 },
      { k: 'photo_path', label: 'Photo / report', type: 'photo' },
      { k: 'remarks', label: 'Remarks', type: 'textarea' }
    ],
    summary: r => `${r.insp_type}${r.score != null && r.score !== '' ? ' · ' + r.score + '%' : ''}`
  },
  notices: {
    title: 'Enforcement notice', hint: 'PRO-033 warning, improvement, prohibition, stop', mark: 'NT', color: 2,
    fields: [
      today, project, zone, contractor,
      { k: 'notice_type', label: 'Notice type', type: 'select', list: 'noticeType', req: true },
      { k: 'issued_by', label: 'Issued by', type: 'chips', list: 'issuedBy', req: true },
      { k: 'reference', label: 'Notice reference', type: 'text' },
      { k: 'description', label: 'Details', type: 'textarea', req: true },
      { k: 'photo_path', label: 'Photo of notice', type: 'photo' },
      { k: 'due_date', label: 'Compliance due date', type: 'date', allowFuture: true },
      { k: 'status', label: 'Status', type: 'chips', list: 'status', def: 'Open', req: true }
    ],
    summary: r => `${r.notice_type} · ${r.issued_by}`, closable: true
  },
  drills: {
    title: 'Drill / meeting', hint: 'Emergency drill, OSH meeting, management visit', mark: 'DR', color: 5,
    fields: [
      today, project, { ...contractor, req: false },
      { k: 'drill_type', label: 'Type', type: 'chips', list: 'drillType', req: true },
      { k: 'topic', label: 'Scenario or agenda', type: 'text' },
      { k: 'participants', label: 'Participants', type: 'number', min: 0 },
      { k: 'duration_minutes', label: 'Duration (minutes)', type: 'number', min: 0 },
      { k: 'outcome', label: 'Outcome', type: 'textarea' }
    ],
    summary: r => `${r.drill_type}${r.topic ? ' · ' + r.topic : ''}`
  }
};

export const TABLES = Object.keys(FORMS);
export const shortCat = c => String(c || '').replace(/\s*\(PRO-[^)]*\)/, '');

export function fmtN(n, d = 0) {
  if (n == null || n === '' || isNaN(n)) return '–';
  return Number(n).toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d });
}
