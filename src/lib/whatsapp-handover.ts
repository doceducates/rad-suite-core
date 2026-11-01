import type { PacsStudyResult } from '@/types/pacs';
import { extractDiagnosisHighlight } from '@/lib/clinical-summary';

export interface HandoverOptions {
  doctorName?: string;
  seniorName?: string;
  customNote?: string;
  hospitalName?: string;
  includeDiagnosisHighlights?: boolean;
}

/**
 * Predefined clinical labels for structured pending / hold reasons
 */
export const PENDING_REASON_LABELS: Record<string, string> = {
  awaiting_prior_images: 'Awaiting Prior Comparison Films',
  missing_history_form: 'Missing Paper History Form / Record',
  technologist_ack_pending: 'Technologist Ack Pending / HMIS Issue',
  pacs_transfer_pending: 'PACS Imaging Missing / Incomplete',
  awaiting_lab_creatinine: 'Awaiting Renal Profile / Creatinine',
  motion_artifact_repeat: 'Poor Image Quality / Motion Artifact',
  awaiting_clinical_history: 'Awaiting Referring Clinical Indication',
  second_opinion_subspecialty: 'Subspecialty / MDT Review',
  other: 'Other Clinical Reason',
};

export function formatPendingReason(reason?: string | null): string {
  if (!reason) return '';
  return PENDING_REASON_LABELS[reason] || reason;
}

/**
 * Normalizes phone numbers, specifically handling Pakistani formats (0300xxxxxxx -> 92300xxxxxxx)
 */
export function normalizeWhatsappPhone(phone: string): string {
  const cleaned = phone.replace(/[^\d+]/g, '');
  if (cleaned.startsWith('+')) {
    return cleaned.slice(1);
  }
  if (cleaned.startsWith('03') && cleaned.length === 11) {
    return '92' + cleaned.slice(1);
  }
  return cleaned;
}

/**
 * Formats raw workstation or HMIS status into standardized clinical badge text
 */
export function formatClinicalStatus(
  status?: string,
  hmisStatus?: string | null,
  pendingReason?: string | null
): string {
  const st = (status || hmisStatus || 'scheduled').toLowerCase();
  if (st === 'final' || st === 'finalized' || st === 'verified') return '✅ Verified & Published';
  if (st === 'submitted') return '📤 Submitted to HMIS';
  if (st === 'reported') return '📄 Reported (Needs Verification)';
  if (st === 'preliminary') return '🎙️ PGR Preliminary';
  if (st === 'draft' || st === 'in-progress' || st === 'typing') return '📝 Draft';
  if (st === 'pending') {
    const reasonText = formatPendingReason(pendingReason);
    return reasonText ? `⚠️ Pending — ${reasonText}` : '⚠️ Pending';
  }
  if (st === 'amended') return '🔄 Amended';
  if (st === 'scheduled' || st === 'awaiting_report') return '⏳ Awaiting Report';
  return st.charAt(0).toUpperCase() + st.slice(1);
}

function checkCasePending(c: PacsStudyResult): { isPending: boolean; reason: string; notes?: string } {
  const isPending =
    (c.status || '').toLowerCase() === 'pending' ||
    Boolean(c.pendingReason) ||
    Boolean(c.studies?.some((s) => (s.status || '').toLowerCase() === 'pending' || Boolean(s.pendingReason)));

  let reason = formatPendingReason(c.pendingReason);
  let notes = c.pendingNotes?.trim();

  if (!reason && c.studies) {
    const childPending = c.studies.find(
      (s) => (s.status || '').toLowerCase() === 'pending' || Boolean(s.pendingReason)
    );
    if (childPending) {
      reason = formatPendingReason(childPending.pendingReason);
      notes = childPending.pendingNotes?.trim();
    }
  }

  return {
    isPending,
    reason: reason || 'Clinical / Technical Hold',
    notes,
  };
}

/**
 * Formats a list of diagnostic cases into a clean WhatsApp Markdown message
 * suitable for clinical handover or requesting senior consultant verification.
 */
export function formatWhatsappHandover(cases: PacsStudyResult[], options: HandoverOptions = {}): string {
  if (!cases || cases.length === 0) return '';

  const {
    doctorName,
    seniorName,
    customNote,
    hospitalName,
  } = options;

  const now = new Date();
  const dateStr = now.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  const timeStr = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });

  const lines: string[] = [];

  // Identify pending cases for the summary overview
  const pendingCasesInfo = cases
    .map((c) => ({ study: c, ...checkCasePending(c) }))
    .filter((ci) => ci.isPending);

  // Header
  lines.push('🏥 *Rad Suite — Clinical Case Review / Handover*');
  if (hospitalName) lines.push(`🏢 *Hospital:* ${hospitalName}`);
  if (seniorName) lines.push(`👨‍⚕️ *Consultant:* ${seniorName}`);
  if (doctorName) lines.push(`🩺 *Resident:* ${doctorName}`);
  lines.push(`📅 *Date:* ${dateStr}, ${timeStr}`);

  // Summary Case Count & Pending Breakdown
  if (pendingCasesInfo.length > 0) {
    const activeCount = cases.length - pendingCasesInfo.length;
    lines.push(`📊 *Cases:* ${cases.length} (${activeCount > 0 ? `${activeCount} Active, ` : ''}${pendingCasesInfo.length} Pending)`);
    lines.push(`⚠️ *Pending Cases Breakdown (${pendingCasesInfo.length}):*`);
    pendingCasesInfo.forEach((pi) => {
      const name = pi.study.patientName || 'Unknown Patient';
      const acc = pi.study.accessionNumber ? `\`${pi.study.accessionNumber}\`` : (pi.study.patientMrn ? `\`${pi.study.patientMrn}\`` : '');
      const noteStr = pi.notes ? ` — "${pi.notes}"` : '';
      lines.push(`   • ${name}${acc ? ` (${acc})` : ''}: ${pi.reason}${noteStr}`);
    });
  } else {
    lines.push(`📊 *Cases:* ${cases.length}`);
  }
  lines.push('');

  // Cases List
  cases.forEach((c, idx) => {
    const num = idx + 1;
    const name = c.patientName || 'Unknown Patient';
    const ageStr = c.age && c.age > 0 ? `${c.age}y` : undefined;
    const ageSex = [ageStr, c.gender].filter(Boolean).join(' / ');
    const headerTitle = ageSex ? `${name} (${ageSex})` : name;
    const pendingInfo = checkCasePending(c);

    lines.push(`*${num}. ${headerTitle}*`);
    if (c.patientMrn || c.patientId) {
      lines.push(`   • *MRN:* \`${c.patientMrn || c.patientId}\``);
    }

    if (c.studies && c.studies.length > 1) {
      lines.push(`   • *Studies Ordered (${c.studies.length}):*`);
      c.studies.forEach((s, sIdx) => {
        const sDesc = s.studyDescription || s.modality || 'Diagnostic Study';
        const sPendingInfo = checkCasePending(s);
        const sStatus = sPendingInfo.isPending
          ? formatClinicalStatus('pending', s.hmisStatus, sPendingInfo.reason)
          : formatClinicalStatus(s.status, s.hmisStatus);
        lines.push(`     ${sIdx + 1}. \`${s.accessionNumber}\` — [${s.modality}] ${sDesc} • ${sStatus}`);
        if (sPendingInfo.isPending && sPendingInfo.notes) {
          lines.push(`        📝 *Pending Notes:* ${sPendingInfo.notes}`);
        }
        if (options.includeDiagnosisHighlights) {
          const sHighlight = s.diagnosisHighlight || (s.impression ? extractDiagnosisHighlight(s.impression) : undefined);
          if (sHighlight) {
            lines.push(`        🎯 *Key Diagnosis:* ${sHighlight}`);
          }
        }
      });
    } else {
      lines.push(`   • *Accession:* \`${c.accessionNumber}\``);
      const examDesc = c.studyDescription || c.modality || 'Diagnostic Study';
      lines.push(`   • *Modality / Exam:* ${c.modality ? `[${c.modality}] ` : ''}${examDesc}`);
    }

    if (c.department) {
      lines.push(`   • *Dept:* ${c.department}`);
    }

    const statusLabel = pendingInfo.isPending
      ? formatClinicalStatus('pending', c.hmisStatus, pendingInfo.reason)
      : formatClinicalStatus(c.status, c.hmisStatus);
    lines.push(`   • *Status:* ${statusLabel}`);

    if (pendingInfo.isPending && pendingInfo.notes) {
      lines.push(`   • 📝 *Pending Notes:* ${pendingInfo.notes}`);
    }

    if (c.priority === 'stat') {
      lines.push('   • 🚨 *Priority:* STAT / Urgent');
    }

    if (c.criticalFinding) {
      lines.push('   • ⚠️ *Alert:* Critical Finding Present');
    }

    if (options.includeDiagnosisHighlights) {
      const highlight =
        c.diagnosisHighlight || (c.impression ? extractDiagnosisHighlight(c.impression) : undefined);
      if (highlight) {
        lines.push(`   • 🎯 *Key Diagnosis:* ${highlight}`);
      }
    }

    lines.push('');
  });

  if (customNote && customNote.trim()) {
    lines.push(`💬 *Note:* ${customNote.trim()}`);
    lines.push('');
  }

  lines.push('_Please review and verify on HMIS Portal._');

  return lines.join('\n');
}

/**
 * Returns a universal WhatsApp web/app share URL with encoded message
 */
export function getWhatsappShareUrl(text: string, phone?: string): string {
  const encoded = encodeURIComponent(text);
  if (phone && phone.trim()) {
    const normalized = normalizeWhatsappPhone(phone.trim());
    return `https://api.whatsapp.com/send?phone=${normalized}&text=${encoded}`;
  }
  return `https://api.whatsapp.com/send?text=${encoded}`;
}
