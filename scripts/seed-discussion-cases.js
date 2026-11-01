/**
 * Seed script: Populates discussion_json for the 16 clinical spine cases
 * Run with: node scripts/seed-discussion-cases.js
 */
const Database = require('better-sqlite3');
const path = require('path');

const dbPath = path.resolve(__dirname, '../radsuite.db');
const db = new Database(dbPath);

const casesData = [
  {
    accession: '192610008299',
    patient: 'ADEEBA',
    findings: [
      { id: 'f1', label: 'Vascular Suspicion', text: 'Prominent serpiginous flow voids / vascular channels in cervicothoracic dorsal subarachnoid space (Suspicious for Spinal Vascular Malformation / AVM / SDAVF).' },
      { id: 'f2', label: 'Cervical Cord & Discs', text: 'Otherwise normal cord signal, intact disc spaces, no canal stenosis.' }
    ],
    notes: ''
  },
  {
    accession: '192610008079',
    patient: 'MUHAMMAD ASIF',
    findings: [
      { id: 'f1', label: 'L1–L2', text: "Diffuse disc bulge, 7 o'clock annular fissure, mild thecal sac compression, mild bilateral L2 traversing root compression." },
      { id: 'f2', label: 'L3–L4', text: "Diffuse disc bulge, 4 and 7 o'clock annular fissures, bilateral L4 traversing root abutment." },
      { id: 'f3', label: 'L4–L5', text: "Diffuse disc bulge, 7 o'clock annular fissure, right L5 traversing root abutment." },
      { id: 'f4', label: 'L5–S1', text: 'Mild diffuse non-compressive disc bulge.' },
      { id: 'f5', label: 'Vertebrae/Alignment', text: 'Straightening of lumbar lordosis; tiny L4 vertebral hemangioma; multilevel partial disc desiccation.' }
    ],
    notes: ''
  },
  {
    accession: '192610008281',
    patient: 'IBRAHIM',
    findings: [
      { id: 'f1', label: 'L3–L4', text: 'Diffuse disc bulge, mild canal stenosis, bilateral lateral recess narrowing, mild bilateral L4 traversing root compression.' },
      { id: 'f2', label: 'L4–L5', text: "Diffuse bulge & central protrusion, 6 o'clock annular tear, mild canal stenosis, mild bilateral L5 traversing root compression." },
      { id: 'f3', label: 'L5–S1', text: 'Diffuse bulge & central protrusion, mild canal stenosis, bilateral lateral recess obliteration, mild bilateral S1 traversing root compression.' },
      { id: 'f4', label: 'Vertebrae/Alignment', text: 'Straightening of lumbar lordosis; multilevel type 2 Modic changes (marked at L4 & L5); multilevel partial disc desiccation.' }
    ],
    notes: ''
  },
  {
    accession: '192610008149',
    patient: 'KALSOOM AKHTAR',
    findings: [
      { id: 'f1', label: 'L1–L2', text: 'Diffuse bulge, mild-to-moderate canal stenosis, mild bilateral L2 traversing root compression.' },
      { id: 'f2', label: 'L2–L3', text: 'Diffuse bulge, mild-to-moderate canal stenosis, bilateral lateral recess narrowing.' },
      { id: 'f3', label: 'L3–L4', text: 'Diffuse bulge & facet hypertrophy, mild-to-moderate canal stenosis, bilateral recess obliteration, bilateral L4 traversing root compression, right L3 exiting root compression.' },
      { id: 'f4', label: 'L4–L5', text: 'Diffuse bulge, bilateral lateral recess obliteration, mild canal stenosis.' },
      { id: 'f5', label: 'L5–S1', text: 'Diffuse non-compressive disc bulge.' },
      { id: 'f6', label: 'Vertebrae/Alignment', text: "Lumbar levoscoliosis; multilevel disc height reduction & desiccation; osteophytosis; type 2 Modic changes; L4–L5 Schmorl's nodes; facet arthropathy; paraspinal muscle fatty infiltration/atrophy." }
    ],
    notes: ''
  },
  {
    accession: '192610008272',
    patient: 'KIRAN',
    findings: [
      { id: 'f1', label: 'L4–L5', text: 'Diffuse disc bulge, bilateral lateral recess narrowing, left L5 traversing root abutment.' },
      { id: 'f2', label: 'L5–S1', text: 'Mild diffuse disc bulge, right lateral recess narrowing, no neural compromise.' },
      { id: 'f3', label: 'Vertebrae/Alignment', text: 'Normal lumbar lordosis; preserved disc hydration throughout (no desiccation).' }
    ],
    notes: ''
  },
  {
    accession: '192610008321',
    patient: 'LAJBAR',
    findings: [
      { id: 'f1', label: 'L3–L4', text: 'Diffuse disc bulge & central protrusion, mild thecal sac compression, mild spinal canal stenosis.' },
      { id: 'f2', label: 'L4–L5', text: "Partial disc desiccation, diffuse bulge, 6 o'clock annular fissure, bilateral lateral recess narrowing, right L5 traversing root abutment." },
      { id: 'f3', label: 'L5–S1', text: 'Completely normal.' },
      { id: 'f4', label: 'Vertebrae/Alignment', text: 'Normal lordosis; intact vertebrae; isolated L4–L5 disc desiccation.' }
    ],
    notes: ''
  },
  {
    accession: '192610008249',
    patient: 'MAMOONA KHANUM',
    findings: [
      { id: 'f1', label: 'L2–L3', text: "Reduced disc height, diffuse bulge, 6 o'clock annular tear, mild canal stenosis, mild bilateral L3 traversing root compression." },
      { id: 'f2', label: 'L3–L4', text: 'Diffuse disc bulge indenting thecal sac.' },
      { id: 'f3', label: 'L4–L5', text: "Diffuse bulge, 6 o'clock annular fissure, bilateral L5 traversing root abutment." },
      { id: 'f4', label: 'L5–S1', text: "Diffuse bulge, 4 o'clock annular fissure, left S1 traversing root abutment." },
      { id: 'f5', label: 'Vertebrae/Alignment', text: 'Straightening of lumbar lordosis; multilevel type 2 Modic changes; mild lumbar subcutaneous edema.' }
    ],
    notes: ''
  },
  {
    accession: '192610008353',
    patient: 'MUHAMMAD ALI',
    findings: [
      { id: 'f1', label: 'L2–L3', text: 'Diffuse non-compressive disc bulge indenting thecal sac.' },
      { id: 'f2', label: 'L5–S1', text: "Diffuse non-compressive disc bulge with 6 o'clock annular fissure." },
      { id: 'f3', label: 'L3–L4 & L4–L5', text: 'Completely normal.' },
      { id: 'f4', label: 'Vertebrae/Alignment', text: 'Normal alignment; partial disc desiccation at L2–L3, L3–L4, L5–S1; no neural compression.' }
    ],
    notes: ''
  },
  {
    accession: '192610008179',
    patient: 'MUHAMMAD AZAN',
    findings: [
      { id: 'f1', label: 'L4–L5', text: "Partial disc desiccation, diffuse bulge, bilateral lateral recess obliteration, thecal sac indentation, mild canal stenosis, mild bilateral L5 traversing root compression; inferior L4 Schmorl's node." },
      { id: 'f2', label: 'L3–L4 & L5–S1', text: 'Mild diffuse non-compressive disc bulges.' },
      { id: 'f3', label: 'Vertebrae/Alignment', text: 'Normal alignment; intact vertebral heights.' }
    ],
    notes: ''
  },
  {
    accession: '192610008253',
    patient: 'NASIRA BIBI',
    findings: [
      { id: 'f1', label: 'L4–L5', text: 'Partial disc desiccation, diffuse bulge, right recess obliteration, left recess narrowing, mild canal stenosis, mild bilateral L5 traversing root compression.' },
      { id: 'f2', label: 'L5–S1', text: 'Grade 1 retrolisthesis of L5 over S1, central disc protrusion, bilateral lateral recess obliteration, bilateral S1 traversing root abutment.' },
      { id: 'f3', label: 'Vertebrae/Alignment', text: 'Loss of lumbar lordosis; reduced L5 vertebral height (old post-traumatic); L4–L5 & L5–S1 desiccation.' }
    ],
    notes: ''
  },
  {
    accession: '192610008319',
    patient: 'MUHAMMAD RASHEED',
    findings: [
      { id: 'f1', label: 'D11–D12', text: 'Acute/subacute anterior wedging and compression collapse of D12 with bone marrow edema involving D11 & D12 vertebral bodies.' },
      { id: 'f2', label: 'L4–L5', text: "Diffuse bulge, 6 o'clock annular tear, left lateral recess narrowing, left L5 traversing root abutment." },
      { id: 'f3', label: 'Vertebrae/Alignment', text: "Thoracolumbar levoscoliosis; multilevel disc desiccation; opposing type 2 Modic changes & Schmorl's nodes at L2–L3." }
    ],
    notes: 'Urgent Note: Acute bowel/bladder retention + lower limb weakness (urgent neurosurgery correlation).'
  },
  {
    accession: '192610008301',
    patient: 'SAMREEN',
    findings: [
      { id: 'f1', label: 'L1–L2', text: 'Diffuse bulge indenting thecal sac; facet joint arthropathy.' },
      { id: 'f2', label: 'L2–L3', text: 'Diffuse bulge with bilateral lateral recess narrowing.' },
      { id: 'f3', label: 'L3–L4', text: 'Diffuse bulge, bilateral lateral recess narrowing, left L4 traversing root abutment.' },
      { id: 'f4', label: 'L4–L5', text: "Diffuse bulge, 4 o'clock annular fissure, mild canal stenosis, bilateral recess narrowing, mild bilateral L5 traversing root compression." },
      { id: 'f5', label: 'L5–S1', text: 'Completely intact.' },
      { id: 'f6', label: 'Vertebrae/Alignment', text: 'Thoracolumbar levoscoliosis; anterior osteophytes; multilevel type 2 Modic changes; D11 Schmorl node; tiny L1 hemangioma.' }
    ],
    notes: ''
  },
  {
    accession: '192610008324',
    patient: 'SIDRA BIBI',
    findings: [
      { id: 'f1', label: 'L2–L3', text: "Diffuse non-compressive bulge with 6 o'clock annular fissure." },
      { id: 'f2', label: 'L3–L4', text: "Diffuse non-compressive bulge with 6 o'clock annular fissure." },
      { id: 'f3', label: 'L4–L5', text: 'Diffuse disc bulge indenting thecal sac (no neural compression).' },
      { id: 'f4', label: 'L5–S1', text: 'Diffuse non-compressive disc bulge.' },
      { id: 'f5', label: 'Vertebrae/Alignment', text: 'Mild straightening of lumbar lordosis; multilevel partial disc desiccation; no acute fracture or contusion (post-fall).' }
    ],
    notes: ''
  },
  {
    accession: '192610008123',
    patient: 'SOFIA WASEEM',
    findings: [
      { id: 'f1', label: 'L4–L5', text: 'Diffuse disc bulge, bilateral lateral recess narrowing, thecal sac indentation, mild bilateral L5 traversing root compression.' },
      { id: 'f2', label: 'L5–S1', text: 'Diffuse disc bulge with bilateral lateral recess narrowing without neural compromise.' },
      { id: 'f3', label: 'L1–L3', text: 'Completely normal.' },
      { id: 'f4', label: 'Vertebrae/Alignment', text: 'Mild straightening of lumbar lordosis; D12/L1 type 2 Modic changes; incidental tiny cervical Nabothian cyst.' }
    ],
    notes: ''
  },
  {
    accession: '192610008305',
    patient: 'SURAYA BIBI',
    findings: [
      { id: 'f1', label: 'L2–L3', text: "Diffuse bulge, 6 o'clock annular tear, bilateral recess narrowing, mild canal stenosis." },
      { id: 'f2', label: 'L3–L4', text: "Diffuse bulge, 4 o'clock annular tear, mild canal stenosis, mild bilateral L4 traversing root compression." },
      { id: 'f3', label: 'L4–L5', text: 'Diffuse bulge, bilateral recess narrowing, mild bilateral L5 traversing root compression.' },
      { id: 'f4', label: 'L5–S1', text: 'Diffuse bulge, left lateral recess obliteration, right recess narrowing, left L5 exiting root abutment, mild left S1 traversing root compression.' },
      { id: 'f5', label: 'Vertebrae/Alignment', text: 'Thoracolumbar levoscoliosis; straightening of lumbar lordosis; multilevel disc desiccation.' }
    ],
    notes: 'Clinical Correlation: EMG/NCS for right leg drop post-IM injection'
  },
  {
    accession: '192610008295',
    patient: 'TASNEEM AQEEL',
    findings: [
      { id: 'f1', label: 'L5–S1', text: 'Grade 1 anterolisthesis of L5 over S1, marked disc height loss, diffuse bulge, bilateral recess narrowing (L > R), mild left S1 traversing root compression, right S1 root abutment.' },
      { id: 'f2', label: 'D12–L1 through L4–L5', text: 'Mild multilevel diffuse non-compressive disc bulges.' },
      { id: 'f3', label: 'Vertebrae/Alignment', text: 'Lumbar spondylosis; anterior osteophytes; multilevel disc height reduction & desiccation; multilevel type 2 Modic changes.' },
      { id: 'f4', label: 'Incidental Pelvis', text: 'Well-defined left adnexal cyst (2.4 x 2.6 cm); multiple cervical Nabothian cysts (USG pelvis advised).' }
    ],
    notes: 'Incidental Pelvis: Well-defined left adnexal cyst (2.4 x 2.6 cm); multiple cervical Nabothian cysts (USG pelvis advised).'
  }
];

let updatedCount = 0;
for (const item of casesData) {
  const study = db.prepare('SELECT id FROM studies WHERE accession_number = ?').get(item.accession);
  if (!study) {
    console.warn(`Study not found for accession ${item.accession}`);
    continue;
  }

  const payload = JSON.stringify({
    positiveFindings: item.findings,
    consultantNotes: item.notes,
    updatedAt: new Date().toISOString()
  });

  const res = db.prepare('UPDATE reports SET discussion_json = ?, updated_at = ? WHERE study_id = ?')
    .run(payload, new Date().toISOString(), study.id);

  if (res.changes > 0) {
    console.log(`[OK] Seeded discussion for ${item.accession} (${item.patient}) - ${item.findings.length} findings`);
    updatedCount++;
  } else {
    console.warn(`[WARN] No report row updated for ${item.accession}`);
  }
}

console.log(`Successfully seeded ${updatedCount} of ${casesData.length} cases.`);
