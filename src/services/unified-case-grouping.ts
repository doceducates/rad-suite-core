// Layer 2 (Domain/Services): Multi-Study Patient Consolidation
import type { PacsStudyResult } from '@/types/pacs';

/**
 * Consolidates individual diagnostic studies belonging to the same patient into a single
 * case row per patient encounter. All accession numbers, modalities, descriptions,
 * and statuses are retained within study.studies for compact, organized rendering.
 */
export function consolidatePatientStudies(cases: PacsStudyResult[]): PacsStudyResult[] {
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

    const primary =
      effectiveGroup.find((s) => s.priority === 'stat') ||
      effectiveGroup.find((s) => s.status === 'draft' || s.status === 'preliminary' || (s.status as string) === 'in_progress') ||
      effectiveGroup[0];

    const isStat = effectiveGroup.some((s) => s.priority === 'stat');
    const hasCritical = effectiveGroup.some((s) => Boolean(s.criticalFinding));
    const anyHasImages = effectiveGroup.some((s) => Boolean(s.hasImages));

    const totalInstances = effectiveGroup.reduce((sum, s) => sum + (s.numInstances || 0), 0);
    const totalSeries = effectiveGroup.reduce((sum, s) => sum + (s.numSeries || 0), 0);

    const companionStudies = effectiveGroup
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
        isMultiStudy: effectiveGroup.length > 1,
        duplicateCount: effectiveGroup.length,
        priority: isStat ? 'stat' : primary.priority,
        criticalFinding: hasCritical,
        hasImages: anyHasImages,
        numInstances: totalInstances || primary.numInstances,
        numSeries: totalSeries || primary.numSeries,
        studies: effectiveGroup,
        companionStudies,
        diagnosisHighlight: primary.diagnosisHighlight || effectiveGroup.find((s) => s.diagnosisHighlight)?.diagnosisHighlight,
      },
      pos,
    });
  }

  // Preserve initial sorted order based on the position in original cases
  const allConsolidated = [...consolidated, ...unlinkedCases];
  allConsolidated.sort((a, b) => a.pos - b.pos);

  return allConsolidated.map((entry) => entry.item);
}
