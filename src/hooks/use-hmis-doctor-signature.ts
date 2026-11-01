import { useEffect, Dispatch, SetStateAction } from 'react';
import { ReportEditorState } from './use-report-editor-actions';

/**
 * Hook to automatically ensure and synchronize the HMIS Reporting Doctor
 * signature in the clinical impression section.
 */
export function useHmisDoctorSignature(
  pgrName: string | undefined,
  setReport: Dispatch<SetStateAction<ReportEditorState>>
) {
  useEffect(() => {
    // Strictly prevent empty strings or generic placeholder roles like 'Resident Radiologist'
    if (!pgrName || !pgrName.trim() || pgrName.trim() === 'Resident Radiologist') return;

    setReport((prev) => {
      const currentImp = prev.impression || '';
      const plainText = currentImp.replace(/<[^>]*>/g, '').trim();
      if (!plainText) return prev;

      // If signature already exists with this exact doctor name, avoid duplicate work
      if (currentImp.includes(pgrName)) return prev;

      const hasSignature = /Reported\s+by:/i.test(currentImp);
      if (hasSignature) {
        const updated = currentImp.replace(
          /(?:<p>)?(?:<strong><em>|<strong>|<em>)?\s*Reported\s+by:?[\s\S]*?(?:<\/em><\/strong>|<\/strong>|<\/em>)?(?:<\/p>)?/i,
          `<p><strong>Reported by: </strong><em>${pgrName}</em></p>`
        );
        return { ...prev, impression: updated };
      }

      // If impression has text but no signature, append it at the bottom
      return {
        ...prev,
        impression: `${currentImp}<p></p><p><strong>Reported by: </strong><em>${pgrName}</em></p>`,
      };
    });
  }, [pgrName, setReport]);
}
