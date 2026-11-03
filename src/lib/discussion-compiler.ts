// Layer 2 / Library: Pure Clinical Discussion Compiler & Formatters
// Zero Node.js / database dependencies so it is 100% safe to import in Client Components

export interface DiscussionFinding {
  id: string;
  label: string;
  text: string;
}

export interface CaseDiscussionPayload {
  positiveFindings: DiscussionFinding[];
  consultantNotes: string;
  updatedAt?: string;
}

/**
 * Compiles positive findings and consultant notes into structured clinical report HTML
 */
export function compileDiscussionToReportHtml(
  findings: DiscussionFinding[],
  consultantNotes: string,
  pgrName?: string,
  _existingTechnique?: string
): { findingsHtml: string; impressionHtml: string } {
  // 1. Findings Section: structured bullet points with bold anatomical level labels
  const findingsItems = findings.map((f) => {
    const label = f.label.trim();
    const text = f.text.trim();
    return `<li><p><strong>${label}:</strong> ${text}</p></li>`;
  });

  const findingsHtml =
    findingsItems.length > 0
      ? `<ul>${findingsItems.join('')}</ul>`
      : '<p>Standard unremarkable baseline preserved.</p>';

  // 2. Impression Section: high-yield summary bullets + consultant edits/notes + signature
  const impressionItems: string[] = [];

  findings.forEach((f) => {
    if (f.text.toLowerCase().includes('normal') && !f.text.toLowerCase().includes('abnormal')) {
      return;
    }
    const cleanLabel = f.label.trim();
    const cleanText = f.text.trim();
    impressionItems.push(`<li><p><strong>${cleanLabel}:</strong> ${cleanText}</p></li>`);
  });

  if (consultantNotes && consultantNotes.trim()) {
    impressionItems.push(
      `<li><p><strong>Consultant Note / Clinical Takeaway:</strong> ${consultantNotes.trim()}</p></li>`
    );
  }

  const signatureHtml = pgrName && pgrName.trim() && pgrName.trim() !== 'Resident Radiologist'
    ? `<p><br></p><p><strong>Reported by: </strong><em>${pgrName.trim()}</em></p>`
    : '';

  const impressionHtml =
    impressionItems.length > 0
      ? `<ul>${impressionItems.join('')}</ul>${signatureHtml}`
      : `<p>No focal acute abnormal findings identified.</p>${signatureHtml}`;

  return { findingsHtml, impressionHtml };
}

/**
 * Intelligent helper to extract level-based findings from existing report HTML
 */
export function extractFindingsFromHtml(html: string): DiscussionFinding[] {
  const results: DiscussionFinding[] = [];
  const regex = /<strong>\s*([^:<]+?)\s*:\s*<\/strong>\s*([^<]+)/gi;
  let match;
  let idx = 0;
  while ((match = regex.exec(html)) !== null) {
    const label = match[1].trim();
    const text = match[2].trim();
    if (/^(?:reported\s+by|attribution|verified\s+by|advice|advise)$/i.test(label)) {
      continue;
    }
    if (label && text && text.length > 5) {
      results.push({
        id: `extracted-${idx++}`,
        label,
        text,
      });
    }
  }
  return results;
}
