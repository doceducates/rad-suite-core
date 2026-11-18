import crypto from 'crypto';
import { db } from '@/db';
import { studies, patients, reports, reportRevisions, hospitalPacsStudies } from '@/db/schema';
import { eq, and, ne, desc, or, like } from 'drizzle-orm';
import { getLocalCaseById } from '@/services/local-cases.service';
import { getReportByStudyOrAccession } from '@/services/report.service';
import { resolvePatientByMrn } from '@/services/mrn-resolution.service';
import { detectOrientationFromDescription } from '@/services/dicom-geometry.service';
import { getStudyManifest } from '@/services/study-manifest.service';
import { isFilmChargesStudy } from '@/services/unified-case-filters';

export interface ResolvedWorkspaceCase {
  study: any;
  patient: any;
  initialReport: any;
  isLocalCase: boolean;
  localCaseId?: string;
  localSeries: any[];
}

/**
 * Resolves or auto-registers a study and its patient/series across all sources
 * (Local, S3 Manifest, Hospital PACS DIMSE, Indexed PACS Archive)
 */
export async function resolveWorkspaceCase(
  accession: string,
  currentUser?: any
): Promise<ResolvedWorkspaceCase | null> {
  const cleanAcc = (accession || '').trim();
  if (!cleanAcc) return null;

  // 1. Check physical local DICOM folder in E:\Cases
  const localCase = getLocalCaseById(cleanAcc) || getLocalCaseById(cleanAcc.toUpperCase());
  if (localCase) {
    const accNumber = localCase.accessionNumber || localCase.patientId;
    const dbRecord = await getReportByStudyOrAccession(accNumber);

    return {
      study: {
        id: dbRecord?.study?.id || localCase.id,
        accessionNumber: accNumber,
        modality: localCase.modality,
        studyDescription: localCase.studyDescription || dbRecord?.study?.scanType || 'Clinical Examination',
        scanType: localCase.studyDescription || dbRecord?.study?.scanType || 'Clinical Examination',
        patientId: dbRecord?.patient?.id || localCase.id,
        clinicalHistory: dbRecord?.study?.clinicalHistory || '',
        assignedRadiologistId: dbRecord?.study?.assignedRadiologistId,
        assignedRadiologistName: dbRecord?.study?.assignedRadiologistName,
      },
      patient: {
        id: dbRecord?.patient?.id || localCase.id,
        fullName: localCase.patientName,
        mrNumber: localCase.patientId,
        age: localCase.age || 45,
        gender: localCase.gender || 'Male',
      },
      initialReport: dbRecord?.report ? {
        id: dbRecord.report.id,
        currentVersion: dbRecord.report.currentVersion || 1,
        clinicalHistory: dbRecord.report.clinicalHistory || '',
        technique: dbRecord.report.technique || '',
        findings: dbRecord.report.findings || '',
        impression: dbRecord.report.impression || '',
        status: dbRecord.report.status || 'draft',
        criticalFinding: Boolean(dbRecord.report.criticalFinding),
        contentJson: dbRecord.report.contentJson || null,
      } : null,
      isLocalCase: true,
      localCaseId: localCase.id,
      localSeries: localCase.series || [],
    };
  }

  // 2. Query database for standard accession or study UUID (casing & short-accession support)
  let [row] = await db
    .select({
      study: studies,
      patient: patients,
      report: reports,
    })
    .from(studies)
    .leftJoin(patients, eq(patients.id, studies.patientId))
    .leftJoin(reports, eq(reports.studyId, studies.id))
    .where(
      or(
        eq(studies.id, cleanAcc),
        eq(studies.accessionNumber, cleanAcc),
        eq(studies.accessionNumber, cleanAcc.toUpperCase()),
        eq(studies.accessionNumber, cleanAcc.toLowerCase())
      )
    )
    .limit(1);

  // 2.5 Fallback: Suffix match if cleanAcc is a short accession (e.g. 5 digits)
  if (!row && cleanAcc.length >= 4) {
    [row] = await db
      .select({
        study: studies,
        patient: patients,
        report: reports,
      })
      .from(studies)
      .leftJoin(patients, eq(patients.id, studies.patientId))
      .leftJoin(reports, eq(reports.studyId, studies.id))
      .where(like(studies.accessionNumber, `%${cleanAcc}`))
      .limit(1);
  }

  // Self-heal patient if study exists but patient record was unlinked
  if (row?.study && !row.patient) {
    const healed = await resolvePatientByMrn({
      mrn: row.study.patientId || cleanAcc,
      fullName: `Patient ${cleanAcc}`,
    });
    await db.update(studies).set({ patientId: healed.id }).where(eq(studies.id, row.study.id));
    const [pRec] = await db.select().from(patients).where(eq(patients.id, healed.id)).limit(1);
    row.patient = pRec;
  }

  // 3. Fallback: Query Indexed Hospital PACS table (Instant SQLite query, <1ms)
  if (!row) {
    const [pacsRow] = await db
      .select()
      .from(hospitalPacsStudies)
      .where(
        or(
          eq(hospitalPacsStudies.accessionNumber, cleanAcc),
          like(hospitalPacsStudies.accessionNumber, `%${cleanAcc}`)
        )
      )
      .limit(1);

    if (pacsRow) {
      row = await registerStudyFromExternalSource({
        accession: pacsRow.accessionNumber,
        mrn: pacsRow.patientMrn || pacsRow.patientId || cleanAcc,
        fullName: pacsRow.patientName || 'PATIENT',
        modality: pacsRow.modality || 'MR',
        studyDescription: pacsRow.studyDescription,
        currentUser,
      });
    }
  }

  // 4. Fast path: Check local manifest cache (<1ms, zero remote network calls)
  if (!row) {
    const manifest = await getStudyManifest(cleanAcc, { localOnly: true });
    if (manifest) {
      row = await registerStudyFromExternalSource({
        accession: cleanAcc,
        mrn: manifest.patientId || cleanAcc,
        fullName: manifest.patientName || 'PATIENT',
        modality: manifest.modality || 'MR',
        studyDescription: manifest.studyDescription,
        currentUser,
      });
    }
  }

  // 5. Fallback: Auto-register study from accession so clinician can report immediately
  if (!row) {
    row = await registerStudyFromExternalSource({
      accession: cleanAcc,
      mrn: cleanAcc,
      fullName: `Patient ${cleanAcc}`,
      modality: 'CT',
      studyDescription: 'Clinical Examination',
      currentUser,
    });
  }

  if (!row) return null;

  const { study, patient, report } = row;

  // Discover companion studies for this patient (excluding billing film charges)
  let companionStudies: any[] = [];
  if (patient?.id) {
    const rawCompanions = await db
      .select({
        accessionNumber: studies.accessionNumber,
        studyDescription: studies.scanType,
        status: studies.status,
        modality: studies.modality,
      })
      .from(studies)
      .where(and(eq(studies.patientId, patient.id), ne(studies.id, study.id)));

    companionStudies = rawCompanions.filter((cs) => !isFilmChargesStudy(cs.studyDescription));
  }

  let reportCurrentVersion = 1;
  if (report?.id) {
    const [latestRev] = await db
      .select({ version: reportRevisions.version })
      .from(reportRevisions)
      .where(eq(reportRevisions.reportId, report.id))
      .orderBy(desc(reportRevisions.version))
      .limit(1);
    if (latestRev?.version) {
      reportCurrentVersion = latestRev.version;
    }
  }

  const initialReportWithHistory = {
    clinicalHistory: study.clinicalHistory || '',
    technique: '',
    findings: '',
    impression: '',
    status: 'draft',
    ...(report || {}),
    criticalFinding: Boolean(report?.criticalFinding),
    currentVersion: reportCurrentVersion,
  };

  // Discover remote series via Unified Manifest (Hot Staging + S3 + PACS + Edge)
  const { hasRemoteSeries, mappedRemoteSeries } = await discoverRemoteSeries(study.accessionNumber || cleanAcc, study.modality);

  return {
    study: {
      ...study,
      studyDescription: study.scanType || (study as any).studyDescription || 'Clinical Examination',
      companionStudies,
    },
    patient: patient || {
      id: study.patientId || study.id,
      fullName: `Patient ${cleanAcc}`,
      mrNumber: cleanAcc,
      age: 45,
      gender: 'Male',
    },
    initialReport: initialReportWithHistory,
    isLocalCase: hasRemoteSeries,
    localCaseId: hasRemoteSeries ? (study.accessionNumber || cleanAcc) : undefined,
    localSeries: mappedRemoteSeries,
  };
}

async function registerStudyFromExternalSource(opts: {
  accession: string;
  mrn: string;
  fullName: string;
  modality: string;
  studyDescription?: string | null;
  currentUser?: any;
}) {
  const targetAcc = opts.accession.trim().toUpperCase();

  // Guard against duplicate study insert
  const [existing] = await db
    .select({ study: studies, patient: patients, report: reports })
    .from(studies)
    .leftJoin(patients, eq(patients.id, studies.patientId))
    .leftJoin(reports, eq(reports.studyId, studies.id))
    .where(
      or(
        eq(studies.accessionNumber, targetAcc),
        eq(studies.accessionNumber, opts.accession.trim())
      )
    )
    .limit(1);

  if (existing) {
    return existing;
  }

  const patientRec = await resolvePatientByMrn({
    mrn: opts.mrn,
    fullName: opts.fullName,
    age: 45,
    gender: 'Male',
  });

  const newStudyId = crypto.randomUUID();
  const desc = opts.studyDescription || `${opts.modality} Examination`;

  await db.insert(studies).values({
    id: newStudyId,
    patientId: patientRec.id,
    accessionNumber: targetAcc,
    modality: opts.modality || 'MR',
    scanType: desc,
    bodyPart: desc,
    status: 'scheduled',
    priority: 'routine',
    scheduledAt: new Date().toISOString(),
    assignedRadiologistId: null,
    assignedRadiologistName: null,
    claimedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    tenantId: 'tnt_lgh',
  } as any);

  const [reloaded] = await db
    .select({ study: studies, patient: patients, report: reports })
    .from(studies)
    .leftJoin(patients, eq(patients.id, studies.patientId))
    .leftJoin(reports, eq(reports.studyId, studies.id))
    .where(eq(studies.accessionNumber, targetAcc))
    .limit(1);

  return reloaded;
}

async function discoverRemoteSeries(accession: string, modality?: string) {
  // Fast local/staged series check (<1ms) - remote cloud/PACS checked asynchronously on client
  const manifest = await getStudyManifest(accession, { modality, localOnly: true });
  if (manifest && manifest.series.length > 0) {
    return {
      hasRemoteSeries: true,
      mappedRemoteSeries: manifest.series.map((s) => ({
        seriesNumber: s.seriesNumber,
        seriesDescription: s.seriesDescription,
        orientation: s.orientation || detectOrientationFromDescription(s.seriesDescription),
        sliceCount: s.sliceCount,
        modality: modality || s.modality || 'MR',
      })),
    };
  }

  return { hasRemoteSeries: false, mappedRemoteSeries: [] };
}
