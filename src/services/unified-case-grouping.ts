// Layer 2 (Domain/Services): Multi-Study Patient Consolidation
import type { PacsStudyResult } from '@/types/pacs';

/**
 * Consolidates individual diagnostic studies belonging to the same patient into a single
 * case row per patient encounter. All accession numbers, modalities, descriptions,
 * and statuses are retained within study.studies for compact, organized rendering.
 */
export function consolidatePatientStudies(
  cases: PacsStudyResult[],
  hideFilmCharges: boolean = true,
  explicitSearchQuery?: string
): PacsStudyResult[] {
  if (!cases || cases.length <= 1) return cases;

  const patientMap = new Map<string, PacsStudyResult[]>();
  const unlinkedCases: { item: PacsStudyResult; pos: number }[] = [];
  const firstSeenMap = new Map<string, number>();

  cases.forEach((c, idx) => {
    const rawMrn = c.patientMrn || c.patientId || '';
    const normMrn = rawMrn.trim().toLowerCase();
    // Do not group cases if MRN is missing, unknown, or generic
    if (!normMrn || normMrn === 'unknown' || normMrn === 'n/a' || normMrn === 'none' || normMrn === 'null' || normMrn === '-') {
      unlinkedCases.push({ item: { ...c, isMultiStudy: false, studies: [c] }, pos: idx });
      return;
    }

    if (!firstSeenMap.has(normMrn)) {
      firstSeenMap.set(normMrn, idx);
    }

    const grp = patientMap.get(normMrn) || [];
    grp.push(c);
    patientMap.set(normMrn, grp);
  });

  const consolidated: { item: PacsStudyResult; pos: number }[] = [];

  for (const [normMrn, group] of patientMap.entries()) {
    const pos = firstSeenMap.get(normMrn)!;

    if (group.length === 1) {
      consolidated.push({
        item: {
          ...group[0],
          isMultiStudy: false,
          duplicateCount: 1,
          studies: [group[0]],
        },
        pos,
      });
      continue;
    }

    // Multiple studies for the same patient:
    // Prefer active (non-cancelled) studies as primary and in candidate group
    const nonCancelled = group.filter((s) => (s.status as string) !== 'cancelled');
    const effectiveGroup = nonCancelled.length > 0 ? nonCancelled : group;

    // Separate diagnostic scans from administrative film charges
    const diagnosticScans = effectiveGroup.filter((s) => !s.isFilmCharges);
    const hasDiagnosticScans = diagnosticScans.length > 0;

    // Filter displayed studies based on hideFilmCharges:
    // If hideFilmCharges is true:
    // - If patient has diagnostic scans, exclude film charges from studies list unless explicitly searched
    // - If patient has ONLY film charges (unacknowledged scan scenario), keep them so the encounter is visible
    let displayStudies: PacsStudyResult[];
    if (hideFilmCharges && hasDiagnosticScans) {
      displayStudies = diagnosticScans;
      if (explicitSearchQuery) {
        const matchingFilms = effectiveGroup.filter(
          (s) => s.isFilmCharges && s.accessionNumber.toLowerCase().includes(explicitSearchQuery.toLowerCase())
        );
        if (matchingFilms.length > 0) {
          displayStudies = [...diagnosticScans, ...matchingFilms];
        }
      }
    } else {
      displayStudies = effectiveGroup;
    }

    const candidateGroup = hasDiagnosticScans ? diagnosticScans : effectiveGroup;

    const primary =
      candidateGroup.find((s) => s.priority === 'stat') ||
      candidateGroup.find((s) => s.status === 'draft' || s.status === 'preliminary' || (s.status as string) === 'in_progress') ||
      candidateGroup[0];

    const isStat = displayStudies.some((s) => s.priority === 'stat');
    const hasCritical = displayStudies.some((s) => Boolean(s.criticalFinding));
    const anyHasImages = displayStudies.some((s) => Boolean(s.hasImages));

    const totalInstances = displayStudies.reduce((sum, s) => sum + (s.numInstances || 0), 0);
    const totalSeries = displayStudies.reduce((sum, s) => sum + (s.numSeries || 0), 0);

    const companionStudies = displayStudies
      .filter((s) => s.accessionNumber.toUpperCase() !== primary.accessionNumber.toUpperCase())
      .map((s) => ({
        accessionNumber: s.accessionNumber,
        studyDescription: s.studyDescription || s.scanType || 'Diagnostic Study',
        status: s.status,
        modality: s.modality,
        studyDate: s.studyDate,
        isFilmCharges: s.isFilmCharges,
      }));

    consolidated.push({
      item: {
        ...primary,
        isMultiStudy: displayStudies.length > 1,
        duplicateCount: displayStudies.length,
        priority: isStat ? 'stat' : primary.priority,
        criticalFinding: hasCritical,
        hasImages: anyHasImages,
        numInstances: totalInstances || primary.numInstances,
        numSeries: totalSeries || primary.numSeries,
        studies: displayStudies,
        companionStudies,
        diagnosisHighlight: primary.diagnosisHighlight || displayStudies.find((s) => s.diagnosisHighlight)?.diagnosisHighlight,
      },
      pos,
    });
  }

  // Preserve initial sorted order based on the position in original cases
  const allConsolidated = [...consolidated, ...unlinkedCases];
  allConsolidated.sort((a, b) => a.pos - b.pos);

  return allConsolidated.map((entry) => entry.item);
}
