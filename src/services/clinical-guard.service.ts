/**
 * Clinical Safe-Agent Validator & Guardrail Service (Layer 2)
 * Enforces CLINICAL_REPORTING_RULES.md invariants before provisional/draft report persistence.
 * Strictly under 250 lines.
 */

import { normalizeSectionHeadingTags } from '@/lib/clinical-format';

export interface ClinicalGuardInput {
  patientAge?: number | null;
  findingsHtml: string;
  impressionHtml: string;
  criticalFinding?: boolean;
}

export interface ClinicalGuardResult {
  passed: boolean;
  violations: string[];
  warnings: string[];
  autoCriticalFinding: boolean;
  recommendedPriority: 'routine' | 'stat';
  sanitizedFindingsHtml: string;
  sanitizedImpressionHtml: string;
}

const CRITICAL_PATTERNS = [
  /acute\s+(spinal\s+)?cord\s+compression/i,
  /cauda\s+equina\s+syndrome/i,
  /acute\s+(territorial\s+)?(ischemic\s+)?infarct(ion)?/i,
  /acute\s+intracranial\s+hemorrhage|subarachnoid\s+hemorrhage|midline\s+shift/i,
  /epidural\s+(abscess|hematoma)/i,
  /complete\s+(acl|pcl|tendon|ligament)\s+(tear|rupture)/i,
];

const MEASUREMENT_IN_IMPRESSION = /\b\d+(\.\d+)?\s*(mm|cm|ml|o['’]?clock)\b/i;
const SUBHEADING_IN_FINDINGS = /<(h[1-6])[^>]*>\s*(?!Technique|Findings)[^<]+<\/\1>/i;

/**
 * Validates and sanitizes AI-drafted clinical reports against LGH reporting invariants.
 */
export function validateClinicalReport(input: ClinicalGuardInput): ClinicalGuardResult {
  const violations: string[] = [];
  const warnings: string[] = [];

  // Strip stray markdown dividers rendered as <p>---</p> and remove bold wrappers from H3 headings
  const sanitizedFindingsHtml = normalizeSectionHeadingTags(
    input.findingsHtml.replace(/<p>\s*---+\s*<\/p>/gi, '').trim()
  );
  let sanitizedImpressionHtml = normalizeSectionHeadingTags(
    input.impressionHtml.replace(/<p>\s*---+\s*<\/p>/gi, '').trim()
  );

  // 1. Strict 2-heading invariant (Heading 3 without <strong>)
  if (!/<h3>\s*Technique\s*<\/h3>/i.test(sanitizedFindingsHtml)) {
    violations.push('Findings HTML must contain <h3>Technique</h3>.');
  }
  if (!/<h3>\s*Findings\s*<\/h3>/i.test(sanitizedFindingsHtml)) {
    violations.push('Findings HTML must contain <h3>Findings</h3>.');
  }

  const bodyAfterFindings = sanitizedFindingsHtml.split(/<h3>\s*Findings\s*<\/h3>/i)[1] || '';
  if (SUBHEADING_IN_FINDINGS.test(bodyAfterFindings)) {
    violations.push('Findings section must not contain internal subheadings (use pure <ul><li><p>...</p></li></ul> bullets).');
  }

  // 2. Age-gated diagnostic rule (<30Y zero spondylosis)
  const combinedText = `${sanitizedFindingsHtml} ${sanitizedImpressionHtml}`;
  if (typeof input.patientAge === 'number' && input.patientAge > 0 && input.patientAge < 30) {
    if (/\b(spondylosis|spondylotic|degenerative\s+disc\s+disease)\b/i.test(combinedText)) {
      violations.push(`Age-gated rule violation: patient age is ${input.patientAge}Y (<30Y); "spondylosis" / "degenerative disc disease" terminology is forbidden.`);
    }
  }

  // 3. Zero measurements or clock hours in Impression
  const plainImpression = sanitizedImpressionHtml.replace(/<[^>]+>/g, ' ');
  if (MEASUREMENT_IN_IMPRESSION.test(plainImpression)) {
    warnings.push('Impression contains measurements or clock-hour positions; move exact dimensions strictly to Findings.');
  }

  // 4. Automated Critical Finding detection
  const detectedCritical = Boolean(input.criticalFinding) || CRITICAL_PATTERNS.some((rx) => rx.test(combinedText));
  if (detectedCritical && !sanitizedImpressionHtml.includes('🚨')) {
    sanitizedImpressionHtml = `<p><span title="🚨 Critical Finding: Urgent clinical/surgical correlation required">🚨</span></p>${sanitizedImpressionHtml}`;
  }

  return {
    passed: violations.length === 0,
    violations,
    warnings,
    autoCriticalFinding: detectedCritical,
    recommendedPriority: detectedCritical ? 'stat' : 'routine',
    sanitizedFindingsHtml,
    sanitizedImpressionHtml,
  };
}
