import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });

import { db } from '../src/db';
import { studies, patients, reports } from '../src/db/schema';
import { eq, inArray } from 'drizzle-orm';
import { getUserHmisCredentials } from '../src/services/auth.service';
import { submitBatchToGateway } from '../src/services/hmis/hmis-gateway-client.service';

async function main() {
  console.log('Fetching all 16 current clinical cases for HMIS draft dispatch...');

  const accessions = [
    '192611004668', '192611004642', '192611004644', '192611004635', '192611004727',
    '192611004877', '192611004833', '192611004834', '192611004852', '192611004964',
    '192611004959', '192611004945', '192611004970', '192611004798', '192611004898',
    '192611004920'
  ];

  const rows = await db
    .select({
      studyId: studies.id,
      accession: studies.accessionNumber,
      mrn: patients.mrNumber,
      patientName: patients.fullName,
      modality: studies.modality,
      scanType: studies.scanType,
      bodyPart: studies.bodyPart,
      cpt: studies.hmisCpt,
      investigationId: studies.hmisInvestigationId,
      clinicalHistory: reports.clinicalHistory,
      technique: reports.technique,
      findings: reports.findings,
      impression: reports.impression,
    })
    .from(studies)
    .innerJoin(patients, eq(studies.patientId, patients.id))
    .innerJoin(reports, eq(reports.studyId, studies.id))
    .where(inArray(studies.accessionNumber, accessions));

  console.log(`Found ${rows.length} cases in radsuite.db ready for HMIS draft.`);

  const credentials = await getUserHmisCredentials('usr_admin_mudassir');
  console.log('Loaded HMIS credentials for doctor:', credentials.reportingDoctorName, '(Username:', credentials.username, 'Password set:', !!credentials.password, ')');

  const items = rows.map((r) => ({
    mrn: r.mrn,
    accession: r.accession,
    patientName: r.patientName,
    modality: r.modality,
    scanType: r.scanType,
    bodyPart: r.bodyPart,
    cpt: r.cpt || undefined,
    investigationId: r.investigationId || undefined,
    clinicalHistory: r.clinicalHistory || undefined,
    technique: r.technique || undefined,
    findings: r.findings || '',
    impression: r.impression || '',
    pgrName: credentials.reportingDoctorName || 'Dr. Mudassir (PGR)',
  }));

  console.log(`Submitting batch job of ${items.length} items to HMIS Gateway...`);
  const batchRes = await submitBatchToGateway(items as any, credentials, { sync: false });
  console.log('Batch dispatch response:', JSON.stringify(batchRes, null, 2));

  process.exit(0);
}

main().catch((err) => {
  console.error('Fatal batch dispatch error:', err);
  process.exit(1);
});
