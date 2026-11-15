import Database from 'better-sqlite3';
import path from 'path';
import crypto from 'crypto';

const dbPath = path.resolve(__dirname, '../radsuite.db');
const db = new Database(dbPath);

console.log('--- Seeding Manual Clinical Diff Test Case ---');

const accessionNumber = 'TEST-DIFF-001';
const mrNumber = 'MRN-DIFF-2026-001';
const patientName = 'Test Patient (Clinical Diff Demo)';
const patientAge = 28;
const patientGender = 'Male';

// 1. Check if patient exists or insert
let patient = db.prepare('SELECT id FROM patients WHERE mr_number = ?').get(mrNumber) as { id: string } | undefined;
let patientId = patient?.id;

if (!patientId) {
  patientId = crypto.randomUUID();
  db.prepare(`
    INSERT INTO patients (id, mr_number, full_name, dob, age, gender, phone, created_at, updated_at, tenant_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'), 'tnt_lgh')
  `).run(patientId, mrNumber, patientName, '1998-05-15', patientAge, patientGender, '0300-1234567');
  console.log(`[Created Patient] ${patientName} (${patientId})`);
} else {
  console.log(`[Reusing Patient] ${patientName} (${patientId})`);
}

// 2. Check if study exists or insert
let study = db.prepare('SELECT id FROM studies WHERE accession_number = ?').get(accessionNumber) as { id: string } | undefined;
let studyId = study?.id;

if (!studyId) {
  studyId = crypto.randomUUID();
  db.prepare(`
    INSERT INTO studies (
      id, patient_id, accession_number, modality, scan_type, body_part,
      priority, status, clinical_history, is_manual, assigned_radiologist_id,
      scheduled_at, created_at, updated_at, tenant_id
    ) VALUES (
      ?, ?, ?, 'MRI', 'MRI Lumbosacral Spine', 'Spine',
      'urgent', 'in_progress', '28Y M presenting with acute right L5 radiculopathy and low back pain following gym deadlift.',
      1, 'usr_admin_mudassir', datetime('now'), datetime('now'), datetime('now'), 'tnt_lgh'
    )
  `).run(studyId, patientId, accessionNumber);
  console.log(`[Created Study] ${accessionNumber} (${studyId})`);
} else {
  console.log(`[Reusing Study] ${accessionNumber} (${studyId})`);
}

// 3. Clinical Findings & Impressions
const pgrDraftFindings = `<p><strong>Alignment &amp; Vertebrae:</strong> Lumbar lordosis is preserved. Vertebral body heights and alignment are normal without fracture or subluxation.</p>
<p><strong>L1-L2 &amp; L2-L3:</strong> Normal disc heights and signals. No disc bulge or canal stenosis.</p>
<p><strong>L3-L4:</strong> Mild diffuse disc bulge indenting the thecal sac without significant neural compromise.</p>
<p><strong>L4-L5:</strong> Moderate diffuse disc bulge indenting the thecal sac with mild bilateral lateral recess narrowing.</p>
<p><strong>L5-S1:</strong> Mild diffuse disc bulge without significant canal or foraminal stenosis.</p>
<p><strong>Conus Medullaris:</strong> Visualized lower cord and conus terminate normally at L1 level.</p>`;

const pgrDraftImpression = `<p>1. Mild to moderate disc bulges at L3-L4, L4-L5, and L5-S1, most marked at L4-L5.<br />2. No definite focal nerve root compression identified.</p>`;

const consultantFindings = `<p><strong>Alignment &amp; Vertebrae:</strong> Lumbar lordosis is preserved. Vertebral heights and bone marrow signals are intact without fracture, spondylolisthesis, or marrow edema.</p>
<p><strong>L1-L2 &amp; L2-L3:</strong> Unremarkable disc spaces and facet joints. No canal or foraminal stenosis.</p>
<p><strong>L3-L4:</strong> Mild diffuse disc bulge with a focal posterior annular fissure. Thecal sac is mildly indented; exit neural foramina are patent.</p>
<p><strong>L4-L5:</strong> Reduced disc height and hydration with a prominent right paracentral disc extrusion. It causes marked lateral recess stenosis with significant compression and displacement of the descending right L5 nerve root. Mild thecal sac indentation noted.</p>
<p><strong>L5-S1:</strong> Mild diffuse disc bulge associated with mild facet joint hypertrophy, contributing to mild bilateral neural foraminal narrowing without exiting nerve root entrapment.</p>
<p><strong>Conus Medullaris:</strong> Lower dorsal cord and conus medullaris terminate normally at L1 level with normal signal intensity. Cauda equina nerve roots are unremarkable.</p>`;

const consultantImpression = `<p>1. Right paracentral disc extrusion at L4-L5 causing right lateral recess compromise and compression of the traversing right L5 nerve root, correlating with patient's right-sided radicular symptoms.<br />2. Mild L3-L4 disc bulge with posterior annular fissure.<br />3. Preserved lumbar alignment without generalized spondylotic change.</p>`;

const discussionJson = JSON.stringify({
  positiveFindings: [
    { id: 'f1', label: 'L4–L5', text: 'Prominent right paracentral disc extrusion with right lateral recess obliteration and right L5 nerve root compression.' },
    { id: 'f2', label: 'L3–L4', text: 'Mild diffuse disc bulge with posterior annular fissure; no definite root compression.' },
    { id: 'f3', label: 'L5–S1', text: 'Mild disc bulge with mild facet arthropathy; foramina patent.' },
    { id: 'f4', label: 'Vertebrae/Alignment', text: 'Preserved lumbar lordosis; normal vertebral heights and marrow signal.' }
  ],
  consultantNotes: "Dr. Consultant reviewed: Crucial to emphasize the right L4-L5 paracentral extrusion causing direct L5 traversing root impingement. Emphasize patient's young age (28y) - do NOT write 'spondylosis'. Advise urgent neurosurgical review."
});

// 4. Check if report exists or insert/update
let report = db.prepare('SELECT id FROM reports WHERE study_id = ?').get(studyId) as { id: string } | undefined;
let reportId = report?.id;

if (!reportId) {
  reportId = crypto.randomUUID();
  db.prepare(`
    INSERT INTO reports (
      id, study_id, patient_id, author_id, status,
      technique, findings, impression, recommendation,
      pgr_draft_findings, pgr_draft_impression, pgr_author_id,
      discussion_json, created_at, updated_at, tenant_id
    ) VALUES (
      ?, ?, ?, 'usr_admin_mudassir', 'draft',
      'Multi-planar T1, T2, and STIR weighted MRI sequences of the lumbar spine.',
      ?, ?, 'Clinical correlation and neurosurgical consultation recommended.',
      ?, ?, 'usr_admin_mudassir',
      ?, datetime('now'), datetime('now'), 'tnt_lgh'
    )
  `).run(
    reportId, studyId, patientId,
    consultantFindings, consultantImpression,
    pgrDraftFindings, pgrDraftImpression,
    discussionJson
  );
  console.log(`[Created Report] (${reportId})`);
} else {
  db.prepare(`
    UPDATE reports
    SET findings = ?, impression = ?,
        pgr_draft_findings = ?, pgr_draft_impression = ?,
        discussion_json = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(
    consultantFindings, consultantImpression,
    pgrDraftFindings, pgrDraftImpression,
    discussionJson, reportId
  );
  console.log(`[Updated Report] (${reportId})`);
}

// 5. Clean prior test revisions for this report
db.prepare('DELETE FROM report_revisions WHERE report_id = ?').run(reportId);

// 6. Insert Snapshot 1: v1_pgr_draft
const rev1Id = crypto.randomUUID();
db.prepare(`
  INSERT INTO report_revisions (
    id, report_id, version, author_id, author_name, author_role,
    status, findings, impression, technique, notes, created_at
  ) VALUES (
    ?, ?, 1, 'usr_admin_mudassir', 'Dr. Muhammad Mudassir', 'resident',
    'draft', ?, ?, 'Multi-planar T1, T2, and STIR weighted MRI sequences of the lumbar spine.',
    'v1_pgr_draft', datetime('now', '-2 hours')
  )
`).run(rev1Id, reportId, pgrDraftFindings, pgrDraftImpression);
console.log(`[Created Revision v1] v1_pgr_draft (${rev1Id})`);

// 7. Insert Snapshot 2: v2_consultant_review
const rev2Id = crypto.randomUUID();
db.prepare(`
  INSERT INTO report_revisions (
    id, report_id, version, author_id, author_name, author_role,
    status, findings, impression, technique, notes, created_at
  ) VALUES (
    ?, ?, 2, 'usr_consultant_01', 'Dr. Consultant (PGR)', 'consultant',
    'draft', ?, ?, 'Multi-planar T1, T2, and STIR weighted MRI sequences of the lumbar spine.',
    'v2_consultant_review', datetime('now')
  )
`).run(rev2Id, reportId, consultantFindings, consultantImpression);
console.log(`[Created Revision v2] v2_consultant_review (${rev2Id})`);

console.log('\n--- SUCCESS! Manual Test Case Ready ---');
console.log(`Accession Number: ${accessionNumber}`);
console.log(`Patient: ${patientName} (Age: ${patientAge}, ${patientGender})`);
console.log(`Direct Workstation URL: http://localhost:3780/workspace/${accessionNumber}`);
