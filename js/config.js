// ===== OSH Performance Hub settings =====
// Paste your Supabase project URL and anon (public) key here after setup (see README.md).
// While both are empty the app runs in DEMO mode with sample data stored only in this browser.
export const CONFIG = {
  SUPABASE_URL: '',
  SUPABASE_ANON_KEY: '',

  APP_NAME: 'OSH Performance Hub',
  TAGLINE: 'Project Safety Intelligence',
  COMPANY: 'Your Company',
  CLIENT: 'NEOM',
  LOGO: 'assets/neom-logo.png',   // set to '' to hide the client logo

  // NEOM OSH MS PRO-004: frequency rates per 1,000,000 person-hours; LTIR per 1,000 employees
  RATE_BASIS: 1000000,
  LTIR_BASIS: 1000,

  // First day of the work week for weekly charts: 0 = Sunday, 1 = Monday, 6 = Saturday
  WEEK_START: 0,

  // Project targets that turn tiles green or red. NEOM PRO-004 defines the formulas, not the targets:
  // agree these figures with the client before go-live.
  TARGETS: {
    LTIFR: 0.50,
    TRCF: 2.00,
    LTISR: 10,
    CLOSEOUT: 0.90,          // observations closed by due date
    HIGH_RISK_COVERAGE: 1.0, // high-risk permits with a safety officer present
    AUDIT_SCORE: 85          // percent
  },

  // NEOM OSH MS PRO-005 5x5 risk rating (likelihood x severity = 1 to 25).
  // PRO-005 names four bands (G, Y, O, R); the score limits below are the usual split. Adjust if your matrix differs.
  RISK_BANDS: [
    { max: 4,  key: 'G', name: 'Low',      action: 'Acceptable, no further action' },
    { max: 9,  key: 'Y', name: 'Medium',   action: 'Acceptable with suitable controls' },
    { max: 14, key: 'O', name: 'High',     action: 'Only with high-level controls' },
    { max: 25, key: 'R', name: 'Critical', action: 'Unacceptable: stop and add controls' }
  ],
  // Default days to close an observation, by band
  CLOSE_DAYS: { G: 7, Y: 3, O: 1, R: 0 },

  PHOTO_BUCKET: 'hse-photos'
};
