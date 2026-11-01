const Database = require('better-sqlite3');
const db = new Database('./radsuite.db', { readonly: true });
const rows = db.prepare(`
  SELECT s.accession_number, p.full_name as patient_name, s.claimed_at, s.scheduled_at, s.created_at, s.updated_at
  FROM studies s
  LEFT JOIN patients p ON s.patient_id = p.id
  WHERE s.claimed_at LIKE '2026-11-01%'
`).all();
console.log('Count:', rows.length);
console.log(JSON.stringify(rows, null, 2));
db.close();
