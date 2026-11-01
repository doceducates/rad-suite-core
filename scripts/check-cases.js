const Database = require('better-sqlite3');
const path = require('path');

const db = new Database(path.resolve(__dirname, '../radsuite.db'), { readonly: true });
const rows = db.prepare(`
  SELECT s.accession_number, p.full_name, s.scheduled_at, s.claimed_at, s.status as study_status,
         r.id as report_id, r.status as report_status, r.findings, r.created_at, r.updated_at
  FROM studies s
  LEFT JOIN patients p ON p.id = s.patient_id
  LEFT JOIN reports r ON r.study_id = s.id
  WHERE s.accession_number IN (
    '192610007521', '192610007569', '192610007594', '192610007608', '192610007609',
    '192610007613', '192610007508', '192610007500', '192610007499', '192610007488',
    '192610007481', '192610007480', '192610007417', '192610007408', '192610007401',
    '192610007659', '192610007667', '192610007673'
  )
`).all();

rows.forEach(r => {
  console.log(r.accession_number, r.full_name, 'sched:', r.scheduled_at, 'claimed:', r.claimed_at, 'rep_status:', r.report_status, 'has_findings:', Boolean(r.findings));
});
db.close();
