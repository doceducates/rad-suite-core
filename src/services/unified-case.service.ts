// Layer 2 (Domain/Services): Central Case Registry & Ingestion Service
import { db } from '@/db';
import { studies, patients, reports } from '@/db/schema';
import { eq } from 'drizzle-orm';
import { getLocalCases, getLocalCaseById, LocalCaseStudy } from './local-cases.service';
import { getTombstonedAccessions } from './case-deletion.service';
import { getHospitalPacsStudiesMap } from './hospital-pacs-index.service';
import { sortStudies } from './study-sorting';
import { consolidatePatientStudies } from './unified-case-grouping';
import { safeIsoString, parseDateSafely } from '@/lib/date-utils';
import type { PacsQueryFilter, PacsStudyResult } from '@/types/pacs';
import {
  matchesModality,
  matchesDate,
  matchesText,
  matchesStatus,
  matchesPriority,
  matchesBodyPart,
  matchesGender,
  matchesCritical,
  matchesAssigned,
  matchesDepartment,
  matchesHmisOnly,
  isFilmChargesStudy,
  matchesFilmCharges,
  matchesImagesReady,
  extractSections,
  isPersonalQueueFilter,
} from './unified-case-filters';

async function getDbStudiesMap(): Promise<Map<string, { study: any; patient: any; report: any }>> {
  const map = new Map<string, { study: any; patient: any; report: any }>();
  try {
    const rows = await db
      .select({
        study: studies,
        patient: patients,
        report: reports,
      })
      .from(studies)
      .innerJoin(patients, eq(patients.id, studies.patientId))
      .leftJoin(reports, eq(reports.studyId, studies.id));

    for (const r of rows) {
      if (r.study?.accessionNumber) {
        map.set(r.study.accessionNumber.toLowerCase(), r);
      }
    }
  } catch (err) {
    console.warn('[DB_MAP_WARN] Failed reading DB studies map:', err);
  }
  return map;
}

export { syncLocalCasesToDatabase } from './case-sync.service';

export async function queryUnifiedCases(filter: PacsQueryFilter = {}): Promise<PacsStudyResult[]> {
  const effectiveFilter = filter.source ? filter : { ...filter, source: 'local_archive' as const };
  const { cases } = await getUnifiedWorklist(effectiveFilter);
  return cases;
}

export async function getUnifiedWorklist(filter: PacsQueryFilter = {}): Promise<{
  total: number;
  cases: PacsStudyResult[];
  stats: {
    total: number;
    statCount: number;
    scheduledCount: number;
    draftCount: number;
    finalCount: number;
    prelimCount: number;
    submittedCount: number;
    amendedCount: number;
    myCount: number;
    unassignedCount: number;
    hmisCount: number;
    erCount: number;
    opdCount: number;
    wardCount: number;
    filmChargesHiddenCount: number;
  };
}> {
  const [dbMap, tombstoned, pacsMap] = await Promise.all([
    getDbStudiesMap(),
    getTombstonedAccessions(),
    getHospitalPacsStudiesMap(),
  ]);

  const allCases: PacsStudyResult[] = [];
  const seenAccessions = new Set<string>();

  // Index local PACS DICOM cases by accession number for O(1) matching
  const localCasesMap = new Map<string, LocalCaseStudy>();
  try {
    for (const c of getLocalCases()) {
      if (c.accessionNumber) localCasesMap.set(c.accessionNumber.toLowerCase(), c);
    }
  } catch {}

  const isDicomArchiveView = filter.source === 'local_archive' || filter.source === 'local';

  if (isDicomArchiveView) {
    // 1. DICOM Archive View (/pacs): Gather all physical DICOM folders from E:\Cases
    const local = getLocalCases();
    for (const c of local) {
      const accNorm = c.accessionNumber.toUpperCase();
      if (tombstoned.has(accNorm)) continue;

      const accLower = c.accessionNumber.toLowerCase();
      if (seenAccessions.has(accLower)) continue;
      const dbEntry = dbMap.get(accLower);

      const study: PacsStudyResult = {
        accessionNumber: dbEntry?.study?.accessionNumber || c.accessionNumber,
        patientName: dbEntry?.patient?.fullName || c.patientName,
        patientMrn: dbEntry?.patient?.mrNumber || c.patientId,
        patientId: dbEntry?.patient?.mrNumber || c.patientId,
        age: dbEntry?.patient?.age ?? c.age,
        gender: dbEntry?.patient?.gender || c.gender,
        dateOfBirth: dbEntry?.patient?.dob || c.dateOfBirth,
        examId: c.examId,
        modality: dbEntry?.study?.modality || (c.modality === 'MR' ? 'MRI' : c.modality),
        studyDescription: dbEntry?.study?.scanType || c.studyDescription,
        studyDate: dbEntry?.study?.scheduledAt ? safeIsoString(dbEntry.study.scheduledAt) : c.studyDate,
        studyTime: dbEntry?.study?.scheduledAt ? parseDateSafely(dbEntry.study.scheduledAt).toTimeString().slice(0, 8) : c.studyTime,
        numSeries: c.series.length,
        numInstances: c.numInstances,
        pacsServerAe: 'LOCAL_ARCHIVE',
        studyInstanceUid: c.studyInstanceUid,
        referringDoctor: dbEntry?.study?.referringDoctor || c.referringPhysician,
        technologist: (dbEntry?.study as any)?.technologist || undefined,
        source: 'local_archive',
        localCaseId: c.id,
        folderPath: c.folderPath,
        isDownloaded: true,
        hasImages: true,
        status: (dbEntry?.report?.status || (dbEntry?.study as any)?.status || 'scheduled') as any,
        priority: (dbEntry?.study?.priority || 'routine') as any,
        reportId: dbEntry?.report?.id,
        studyId: dbEntry?.study?.id,
        criticalFinding: Boolean(dbEntry?.report?.criticalFinding),
        assignedRadiologistId: dbEntry?.study?.assignedRadiologistId || null,
        claimedAt: dbEntry?.study?.claimedAt ? safeIsoString(dbEntry.study.claimedAt) : null,
        department: (dbEntry?.study as any)?.department || '',
        room: (dbEntry?.study as any)?.room || '',
        patientPhone: dbEntry?.patient?.phone || undefined,
        phone: dbEntry?.patient?.phone || undefined,
        pendingReason: dbEntry?.report?.pendingReason || undefined,
        pendingNotes: dbEntry?.report?.pendingNotes || undefined,
        pendingAt: dbEntry?.report?.pendingAt ? safeIsoString(dbEntry.report.pendingAt) : undefined,
        pendingBy: dbEntry?.report?.pendingBy || undefined,
        hmisInvestigationId: (dbEntry?.study as any)?.hmisInvestigationId || undefined,
        hmisCpt: (dbEntry?.study as any)?.hmisCpt || undefined,
        hmisMilestonesJson: (dbEntry?.study as any)?.hmisMilestonesJson || undefined,
        hmisStatus: dbEntry?.study?.hmisStatus || null,
        hmisLastCheckedAt: dbEntry?.study?.hmisLastCheckedAt ? safeIsoString(dbEntry.study.hmisLastCheckedAt) : null,
        isManual: Boolean((dbEntry?.study as any)?.isManual || c.accessionNumber?.startsWith('MAN-')),
        scanType: dbEntry?.study?.scanType || c.studyDescription,
        bodyPart: (dbEntry?.study as any)?.bodyPart || undefined,
        clinicalHistory: dbEntry?.report?.clinicalHistory || (dbEntry?.study as any)?.clinicalHistory || undefined,
        isFilmCharges: isFilmChargesStudy(dbEntry?.study?.scanType || c.studyDescription, (dbEntry?.study as any)?.hmisCpt),
        ...extractSections(dbEntry?.report, dbEntry?.study),
      };
      allCases.push(study);
      seenAccessions.add(accLower);
    }
  } else {
    // 2. HMIS Patients Worklist: Ingest directly from HMIS database index
    for (const [accLower, entry] of dbMap.entries()) {
      if (seenAccessions.has(accLower)) continue;
      const { study: s, patient: p, report: r } = entry;
      const accNorm = s.accessionNumber.toUpperCase();
      if (tombstoned.has(accNorm)) continue;

      // Exclude unassigned orders with unknown hmis status that have no clinical activity
      const hasActivity = Boolean(s.assignedRadiologistId || s.claimedAt || r?.id || s.isManual || (s.status && s.status !== 'scheduled'));
      if (s.hmisStatus === 'unknown' && !hasActivity && !s.hmisInvestigationId) {
        continue;
      }

      const localMatch = localCasesMap.get(accLower), pacsMatch = pacsMap.get(accLower);
      const isS3Ready = pacsMatch?.s3Status === 'synced' || ((pacsMatch?.numInstances || 0) > 0 && pacsMatch?.s3Status !== 'not_uploaded');
      const hasImages = Boolean(localMatch || isS3Ready);

      const study: PacsStudyResult = {
        accessionNumber: s.accessionNumber,
        patientName: p.fullName,
        patientMrn: p.mrNumber,
        patientId: p.mrNumber,
        age: p.age ?? 0,
        gender: p.gender || 'Male',
        dateOfBirth: p.dob || undefined,
        examId: undefined,
        modality: s.modality || (pacsMatch ? 'MR' : 'CT'),
        studyDescription: s.scanType || (s as any).hmisCpt || 'Diagnostic Exam',
        studyDate: s.scheduledAt && s.scheduledAt !== '0'
          ? safeIsoString(s.scheduledAt)
          : (s.claimedAt ? safeIsoString(s.claimedAt) : (s.createdAt ? safeIsoString(s.createdAt) : '')),
        studyTime: s.scheduledAt && s.scheduledAt !== '0' ? parseDateSafely(s.scheduledAt).toTimeString().slice(0, 8) : undefined,
        numSeries: localMatch ? localMatch.series.length : (pacsMatch?.numSeries || 0),
        numInstances: localMatch ? localMatch.numInstances : (pacsMatch?.numInstances || 0),
        pacsServerAe: localMatch ? 'LOCAL_ARCHIVE' : (isS3Ready ? 'S3_STORAGE' : 'HMIS_GATEWAY'),
        studyInstanceUid: localMatch?.studyInstanceUid || pacsMatch?.studyInstanceUid || s.id,
        referringDoctor: s.referringDoctor || undefined,
        technologist: (s as any)?.technologist || undefined,
        source: 'hmis',
        hasImages,
        isDownloaded: hasImages,
        folderPath: localMatch?.folderPath,
        localCaseId: localMatch?.id,
        status: (r?.status || s.status || 'scheduled') as any,
        priority: (s.priority || 'routine') as any,
        reportId: r?.id,
        studyId: s.id,
        criticalFinding: Boolean(r?.criticalFinding),
        assignedRadiologistId: s.assignedRadiologistId || null,
        claimedAt: s.claimedAt ? safeIsoString(s.claimedAt) : null,
        department: (s as any)?.department || '',
        room: (s as any)?.room || '',
        patientPhone: p.phone || undefined,
        phone: p.phone || undefined,
        pendingReason: r?.pendingReason || undefined,
        pendingNotes: r?.pendingNotes || undefined,
        pendingAt: r?.pendingAt ? safeIsoString(r.pendingAt) : undefined,
        pendingBy: r?.pendingBy || undefined,
        hmisInvestigationId: (s as any)?.hmisInvestigationId || undefined,
        hmisCpt: (s as any)?.hmisCpt || s.scanType || undefined,
        hmisMilestonesJson: (s as any)?.hmisMilestonesJson || undefined,
        hmisStatus: s.hmisStatus || 'awaiting_report',
        hmisLastCheckedAt: s.hmisLastCheckedAt ? safeIsoString(s.hmisLastCheckedAt) : null,
        isManual: Boolean((s as any)?.isManual || s.accessionNumber?.startsWith('MAN-')),
        scanType: s.scanType || undefined,
        bodyPart: (s as any)?.bodyPart || undefined,
        clinicalHistory: r?.clinicalHistory || (s as any)?.clinicalHistory || undefined,
        isFilmCharges: isFilmChargesStudy(s.scanType, (s as any)?.hmisCpt),
        ...extractSections(r, s),
      };
      allCases.push(study);
      seenAccessions.add(accLower);
    }
  }

  // 3. Multi-Study Patient Linking (Group by normalized MRN)
  const patientGroups = new Map<string, PacsStudyResult[]>();
  for (const c of allCases) {
    const norm = (c.patientMrn || c.patientId || '').trim().toLowerCase();
    if (norm && norm !== 'unknown' && norm !== 'n/a') {
      const grp = patientGroups.get(norm) || [];
      grp.push(c);
      patientGroups.set(norm, grp);
    }
  }

  for (const grp of patientGroups.values()) {
    // Invariant: Film charges and billing rows do not count as separate clinical studies
    const diagnosticStudies = grp.filter(
      (c) => !c.isFilmCharges && !isFilmChargesStudy(c.studyDescription || c.scanType, (c as any).cpt)
    );

    if (diagnosticStudies.length > 1) {
      for (const c of diagnosticStudies) {
        c.isMultiStudy = true;
        c.duplicateCount = diagnosticStudies.length;
        c.companionStudies = diagnosticStudies
          .filter((other) => other.accessionNumber.toUpperCase() !== c.accessionNumber.toUpperCase())
          .map((other) => ({
            accessionNumber: other.accessionNumber,
            studyDescription: other.studyDescription || other.scanType || 'Study',
            status: other.status,
            modality: other.modality,
            studyDate: other.studyDate,
            isFilmCharges: other.isFilmCharges,
          }));
      }
    }
  }

  const isSearchActive = Boolean(
    filter.query?.trim() ||
    filter.accessionNumber?.trim() ||
    filter.patientMrn?.trim() ||
    filter.patientName?.trim()
  );

  // Global counts across all gathered cases
  const stats = {
    total: allCases.length,
    statCount: allCases.filter((c) => c.priority === 'stat').length,
    scheduledCount: allCases.filter((c) => !c.status || c.status === 'scheduled').length,
    draftCount: allCases.filter((c) => c.status === 'draft').length,
    finalCount: allCases.filter((c) => c.status === 'final' || c.status === 'finalized' || c.status === 'reported').length,
    prelimCount: allCases.filter((c) => c.status === 'preliminary').length,
    submittedCount: allCases.filter((c) => c.status === 'submitted').length,
    amendedCount: allCases.filter((c) => c.status === 'amended').length,
    myCount: allCases.filter((c) => filter.currentUserId ? c.assignedRadiologistId === filter.currentUserId : Boolean(c.assignedRadiologistId)).length,
    unassignedCount: allCases.filter((c) => !c.assignedRadiologistId).length,
    hmisCount: allCases.filter((c) => Boolean(c.hmisStatus && c.hmisStatus !== 'unknown' && c.hmisStatus !== 'not_found')).length,
    erCount: allCases.filter((c) => matchesDepartment(c.department, 'er')).length,
    opdCount: allCases.filter((c) => matchesDepartment(c.department, 'opd')).length,
    wardCount: allCases.filter((c) => matchesDepartment(c.department, 'ward')).length,
    filmChargesHiddenCount: allCases.filter((c) => c.isFilmCharges && !matchesFilmCharges(c, filter.hideFilmCharges, isSearchActive)).length,
  };

  // Filter cases
  const filtered = allCases.filter((c) =>
    matchesModality(c.modality, filter.modality) &&
    matchesDate(c.studyDate, filter, c.claimedAt) &&
    matchesText(c, filter.query || filter.patientName || filter.accessionNumber || filter.patientMrn) &&
    matchesStatus(c, filter.status) &&
    matchesPriority(c, filter.priority) &&
    matchesBodyPart(c, filter.bodyPart) &&
    matchesGender(c, filter.gender) &&
    matchesCritical(c, filter.criticalOnly) &&
    matchesAssigned(c, filter.assignedTo, filter.currentUserId) &&
    matchesDepartment(c.department, filter.department) &&
    matchesHmisOnly(c, filter.hmisOnly) &&
    matchesFilmCharges(c, filter.hideFilmCharges, isSearchActive) &&
    matchesImagesReady(c, (filter as any).imagesReadyOnly) &&
    (!(filter as any).room || ((c as any).room || '').toLowerCase().includes(String((filter as any).room).toLowerCase())) &&
    (!(filter as any).cpt || ((c as any).hmisCpt || c.studyDescription || '').toLowerCase().includes(String((filter as any).cpt).toLowerCase()))
  );

  const isPersonalQueue = isPersonalQueueFilter(filter);

  // Sort according to requested order
  sortStudies(filtered, filter.sortBy, isPersonalQueue);

  // Group multiple studies of the same patient into a single consolidated row unless requested per-study
  const consolidated = filter.groupBy === 'study' ? filtered : consolidatePatientStudies(filtered);

  const total = consolidated.length;
  let cases = consolidated;

  if (filter.limit && filter.limit > 0) {
    const page = filter.page && filter.page > 0 ? filter.page : 1;
    const offset = (page - 1) * filter.limit;
    cases = consolidated.slice(offset, offset + filter.limit);
  }

  return { total, cases, stats };
}

export function getUnifiedCase(idOrAccession: string): LocalCaseStudy | PacsStudyResult | undefined {
  return getLocalCaseById(idOrAccession);
}
