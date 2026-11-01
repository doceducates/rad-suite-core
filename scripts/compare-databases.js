const Database = require('better-sqlite3');
const path = require('path');

const coreDb = new Database(path.resolve(__dirname, '../radsuite.db'), { readonly: true });
const archDb = new Database(path.resolve(__dirname, '../../rad-suite/radsuite.db'), { readonly: true });

const archStudies = archDb.prepare(`
  SELECT accession_number, claimed_at, status, assigned_radiologist_id, scheduled_at, updated_at
  FROM studies
  WHERE claimed_at IS NOT NULL
`).all();

console.log('Total claimed in archived:', archStudies.length);

let overwrites = 0;
const toRestore = [];

for (const arch of archStudies) {
  const core = coreDb.prepare('SELECT accession_number, claimed_at, scheduled_at, status FROM studies WHERE accession_number = ?').get(arch.accession_number);
  if (core && core.claimed_at !== arch.claimed_at) {
    overwrites++;
    toRestore.push({
      accession: arch.accession_number,
      archClaimed: arch.claimed_at,
      coreClaimed: core.claimed_at,
      archSched: arch.scheduled_at,
      coreSched: core.scheduled_at,
      archStatus: arch.status,
      coreStatus: core.status,
    });
  }
}

console.log(`Studies with overwritten claimed_at: ${overwrites}`);
console.log('Sample of overwritten:', JSON.stringify(toRestore.slice(0, 10), null, 2));

coreDb.close();
archDb.close();
