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
    // Pick primary study: prefer STAT priority, or claimed/in-progress, or first in sort order
    const primary =
      group.find((s) => s.priority === 'stat') ||
      group.find((s) => s.status === 'draft' || s.status === 'preliminary' || (s.status as string) === 'in_progress') ||
      group[0];

    const isStat = group.some((s) => s.priority === 'stat');
    const hasCritical = group.some((s) => Boolean(s.criticalFinding));
    const anyHasImages = group.some((s) => Boolean(s.hasImages));

    const totalInstances = group.reduce((sum, s) => sum + (s.numInstances || 0), 0);
    const totalSeries = group.reduce((sum, s) => sum + (s.numSeries || 0), 0);

    const companionStudies = group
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
        isMultiStudy: true,
        duplicateCount: group.length,
        priority: isStat ? 'stat' : primary.priority,
        criticalFinding: hasCritical,
        hasImages: anyHasImages,
        numInstances: totalInstances || primary.numInstances,
        numSeries: totalSeries || primary.numSeries,
        studies: group,
        companionStudies,
        diagnosisHighlight: primary.diagnosisHighlight || group.find((s) => s.diagnosisHighlight)?.diagnosisHighlight,
      },
      pos,
    });
  }

  // Preserve initial sorted order based on the position in original cases
  const allConsolidated = [...consolidated, ...unlinkedCases];
  allConsolidated.sort((a, b) => a.pos - b.pos);

  return allConsolidated.map((entry) => entry.item);
}
