import crypto from 'crypto';
import { db } from '@/db';
import { studies, patients, reports, reportRevisions, hospitalPacsStudies } from '@/db/schema';
import { eq, and, ne, desc } from 'drizzle-orm';
import { getLocalCaseById } from '@/services/local-cases.service';
import { getPacsStudyByAccession } from '@/services/pacs.service';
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
  // 1. Check physical local DICOM folder in E:\Cases
  const localCase = getLocalCaseById(accession);
  if (localCase) {
    const accNumber = localCase.accessionNumber || localCase.patientId;
    const dbRecord = await getReportByStudyOrAccession(accNumber);

    return {
      study: {
        id: dbRecord?.study?.id || localCase.id,
        accessionNumber: accNumber,
        modality: localCase.modality,
        studyDescription: localCase.studyDescription,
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

  // 2. Query database for standard accession
  let [row] = await db
    .select({
      study: studies,
      patient: patients,
      report: reports,
    })
    .from(studies)
    .innerJoin(patients, eq(patients.id, studies.patientId))
    .leftJoin(reports, eq(reports.studyId, studies.id))
    .where(eq(studies.accessionNumber, accession))
    .limit(1);

  // 3. Fast path: Check S3 / Clinic Edge Node manifest (<30ms)
  if (!row) {
    const manifest = await getStudyManifest(accession);
    if (manifest) {
      row = await registerStudyFromExternalSource({
        accession,
        mrn: manifest.patientId || accession,
        fullName: manifest.patientName || 'PATIENT',
        modality: manifest.modality || 'MR',
        studyDescription: manifest.studyDescription,
        currentUser,
      });
    }
  }

  // 4. Fallback: Query Hospital PACS archive via DIMSE C-FIND
  if (!row) {
    const pacsStudy = await getPacsStudyByAccession(accession);
    if (pacsStudy) {
      row = await registerStudyFromExternalSource({
        accession: pacsStudy.accessionNumber,
        mrn: pacsStudy.patientMrn || pacsStudy.patientId || accession,
        fullName: pacsStudy.patientName || 'PATIENT',
        modality: pacsStudy.modality || 'CT',
        studyDescription: pacsStudy.studyDescription,
        currentUser,
      });
    }
  }

  // 5. Fallback: Query Indexed Hospital PACS table
  if (!row) {
    const [pacsRow] = await db
      .select()
      .from(hospitalPacsStudies)
      .where(eq(hospitalPacsStudies.accessionNumber, accession))
      .limit(1);

    if (pacsRow) {
      row = await registerStudyFromExternalSource({
        accession: pacsRow.accessionNumber,
        mrn: pacsRow.patientMrn || pacsRow.patientId || accession,
        fullName: pacsRow.patientName || 'PATIENT',
        modality: pacsRow.modality || 'MR',
        studyDescription: pacsRow.studyDescription,
        currentUser,
      });
    }
  }

  if (!row) {
    if (!accession || !accession.trim()) return null;
    row = await registerStudyFromExternalSource({
      accession: accession.trim(),
      mrn: accession.trim(),
      fullName: `Patient ${accession.trim()}`,
      modality: 'CT',
      studyDescription: 'Clinical Examination',
      currentUser,
    });
  }

  if (!row) return null;

  const { study, patient, report } = row;

  // Discover companion studies for this patient (excluding billing film charges)
  const rawCompanions = await db
    .select({
      accessionNumber: studies.accessionNumber,
      studyDescription: studies.scanType,
      status: studies.status,
      modality: studies.modality,
    })
    .from(studies)
    .where(and(eq(studies.patientId, patient.id), ne(studies.id, study.id)));

  const companionStudies = rawCompanions.filter((cs) => !isFilmChargesStudy(cs.studyDescription));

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
    currentVersion: reportCurrentVersion,
  };

  // Discover remote series via Unified Manifest (Hot Staging + S3 + PACS + Edge)
  const { hasRemoteSeries, mappedRemoteSeries } = await discoverRemoteSeries(accession, study.modality);

  return {
    study: { ...study, companionStudies },
    patient,
    initialReport: initialReportWithHistory,
    isLocalCase: hasRemoteSeries,
    localCaseId: hasRemoteSeries ? accession : undefined,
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
  const patientRec = await resolvePatientByMrn({
    mrn: opts.mrn,
    fullName: opts.fullName,
    age: 45,
    gender: 'Male',
  });

  const newStudyId = crypto.randomUUID();
  const targetAcc = opts.accession.trim().toUpperCase();

  await db.insert(studies).values({
    id: newStudyId,
    patientId: patientRec.id,
    accessionNumber: targetAcc,
    modality: opts.modality,
    scanType: opts.studyDescription || `${opts.modality} Examination`,
    status: 'scheduled',
    assignedRadiologistId: opts.currentUser?.id || null,
    assignedRadiologistName: opts.currentUser?.name || null,
    claimedAt: opts.currentUser?.id ? new Date() : null,
    createdAt: new Date(),
  } as any);

  const [reloaded] = await db
    .select({ study: studies, patient: patients, report: reports })
    .from(studies)
    .innerJoin(patients, eq(patients.id, studies.patientId))
    .leftJoin(reports, eq(reports.studyId, studies.id))
    .where(eq(studies.accessionNumber, opts.accession))
    .limit(1);

  return reloaded;
}

async function discoverRemoteSeries(accession: string, modality?: string) {
  const manifest = await getStudyManifest(accession, { modality });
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

  try {
    const { getEdgeStudySeries } = await import('@/services/edge-streaming.service');
    const edgeSeries = await getEdgeStudySeries(accession);
    if (edgeSeries && edgeSeries.length > 0) {
      return {
        hasRemoteSeries: true,
        mappedRemoteSeries: edgeSeries.map((s) => ({
          seriesNumber: s.seriesNumber,
          seriesDescription: s.seriesDescription,
          orientation: s.orientation,
          sliceCount: s.sliceCount,
          modality: s.modality || modality || 'MR',
        })),
      };
    }
  } catch {}

  try {
    const { fetchGatewayStudySeries } = await import('@/services/clinic-gateway-client');
    const gwSeries = await fetchGatewayStudySeries(accession, modality);
    if (gwSeries && gwSeries.length > 0) {
      return {
        hasRemoteSeries: true,
        mappedRemoteSeries: gwSeries.map((s) => ({
          seriesNumber: s.seriesNumber,
          seriesDescription: s.seriesDescription,
          orientation: s.orientation || detectOrientationFromDescription(s.seriesDescription),
          sliceCount: s.sliceCount,
          modality: s.modality || modality || 'MR',
        })),
      };
    }
  } catch {}

  return { hasRemoteSeries: false, mappedRemoteSeries: [] };
}
