import { NextResponse } from 'next/server';
import { z } from 'zod';
import { withAuth } from '@/lib/api-handler';
import { callAICompletion, extractJsonFromModelResponse } from '@/services/ai-router.service';
import { getAISettings } from '@/services/ai-settings.service';
import { inferRegionFromStudy, getEffectiveRegionPrompt } from '@/services/region-prompts.service';
import {
  formatClinicalFindingsHtml,
  normalizeImpressionList,
  cleanSpokenPunctuation,
} from '@/services/clinical-dictation-formatter';
import { stripAttributionFromText } from '@/lib/clinical-format';
import { formatMedicalAbbreviations, applyMedicalBiasing } from '@/services/smart-dictation.service';

export const maxDuration = 300;

const PolishReportSchema = z.object({
  clinicalHistory: z.string().optional(),
  findings: z
    .string()
    .refine((f) => Boolean(f && f.replace(/<[^>]*>/g, '').trim().length > 0), {
      message: 'Findings are required. Please enter or dictate findings before polishing.',
    }),
  impression: z.string().optional(),
  technique: z.string().optional(),
  modality: z.string().optional().default('CT'),
  studyDescription: z.string().optional(),
  patientAge: z.union([z.string(), z.number()]).transform((val) => (val !== undefined && val !== null ? String(val) : undefined)).optional(),
  patientGender: z.string().optional(),
  patientName: z.string().optional(),
  radiologistName: z.string().optional(),
});

function polishOffline(text: string): string {
  if (!text) return '';
  const biased = applyMedicalBiasing(cleanSpokenPunctuation(text));
  return formatMedicalAbbreviations(biased);
}

export const POST = withAuth(
  async (req, context) => {
    const body = await req.json();
    const parsed = PolishReportSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.errors[0].message },
        { status: 400 }
      );
    }

    const {
      clinicalHistory,
      findings,
      impression,
      technique,
      modality,
      studyDescription,
      patientAge,
      patientGender,
      patientName,
      radiologistName,
    } = parsed.data;

    const clinicianName =
      context.user.hmisReportingDoctorName ||
      radiologistName ||
      (context.user.name ? `${context.user.name} (${context.user.title || 'PGR'})` : 'Resident Radiologist (PGR)');

    const regionId = inferRegionFromStudy({
      modality,
      studyDescription,
      transcript: `${clinicalHistory || ''} ${findings} ${impression || ''}`,
    });

    const settings = getAISettings();
    const regionPrompt = getEffectiveRegionPrompt(regionId, settings.customRegionPrompts);

    const patientDesc = [
      patientAge ? `${patientAge} years old` : '',
      patientGender || '',
    ].filter(Boolean).join(' ');

    const cleanInputImpression = impression ? stripAttributionFromText(impression) : '';
    const isPlaceholderImpression =
      !cleanInputImpression ||
      /imaging findings documented|findings finalized|unremarkable|normal|none|draft/i.test(cleanInputImpression.trim());

    const prompt = `${regionPrompt}

PATIENT & STUDY DETAILS:
- Patient Demographics: ${patientDesc || 'Not specified'}${patientName ? ` (${patientName})` : ''}
- Study: ${studyDescription || modality}
- Modality: ${modality}
- Draft Clinical History: ${clinicalHistory || 'None provided'}
- Draft Technique: ${technique || 'None provided'}
- Draft Findings: ${findings}
- Draft Impression: ${isPlaceholderImpression ? 'None provided (derive concise diagnostic impressions directly from positive findings)' : cleanInputImpression}
- Radiologist: ${clinicianName}

CRITICAL REPORTING RULES:
1. Clinical History: Synthesize a concise 1-2 sentence formal clinical narrative incorporating patient demographics (e.g. "A 17-year-old female presenting with a 1-month history of sudden onset and sharp lower back pain radiating to both lower limbs. No history of trauma, injury, or weight lifting. No other comorbidities or fever reported.").
2. Technique: Standardize the scan technique protocol (e.g. "Multiplanar, multisequence MRI of the lumbosacral spine was performed without intravenous contrast.").
3. Findings: Format using structured clinical HTML with <h3>Technique</h3>, <h3>Findings</h3>, <ul>, <li>, and nested sub-bullets for disc/anatomical levels as specified in the regional reporting guidelines.
4. Impression: CRITICAL: Provide a concise, prioritized executive diagnostic summary of positive/significant findings ONLY (e.g. 1. Straightening of the lumbosacral spine, likely secondary to muscle spasm. 2. L4–L5 diffuse disc bulge with bilateral lateral recess narrowing, more pronounced on the left side.). NEVER return placeholder text like "Imaging findings documented." or repeat normal findings.
5. Sign-off: "Reported by: ${clinicianName}"

Return STRICT JSON ONLY without markdown formatting or thoughts:
{
  "clinicalHistory": "Formal narrative clinical history",
  "technique": "Formal scan protocol",
  "findings": "<h3>Technique</h3><p>Scan protocol...</p><h3>Findings</h3><ul><li><strong>Curvature, Alignment & Vertebrae:</strong> ...</li><li><strong>Intervertebral Discs & Neural Canal:</strong><ul><li><strong>L1–L2:</strong> ...</li><li><strong>L4–L5:</strong> ...</li></ul></li><li><strong>Cord & Soft Tissues:</strong> ...</li></ul>",
  "impression": "1. Primary diagnostic conclusion\\n2. Secondary positive finding",
  "signOff": "Reported by: ${clinicianName}"
}`;

    const responseText = await callAICompletion({
      systemPrompt: 'You are an expert radiology reporting assistant. Return strict JSON only without explanation.',
      userPrompt: prompt,
      jsonMode: true,
      maxTokens: 1500,
      temperature: 0.1,
    });

    if (responseText) {
      const parsedAi = extractJsonFromModelResponse<{
        clinicalHistory?: string;
        technique?: string;
        findings?: string;
        impression?: string;
        signOff?: string;
      }>(responseText);

      if (parsedAi && (parsedAi.findings || parsedAi.impression)) {
        const effectiveTechnique = parsedAi.technique || technique;
        const polishedFindings = formatClinicalFindingsHtml(
          parsedAi.findings || findings,
          modality,
          effectiveTechnique
        );
        const polishedImpression = normalizeImpressionList(parsedAi.impression || impression || '');

        return NextResponse.json({
          success: true,
          clinicalHistory: parsedAi.clinicalHistory || clinicalHistory,
          technique: effectiveTechnique,
          findings: polishedFindings,
          impression: polishedImpression,
          signOff: parsedAi.signOff || `Reported by: ${clinicianName}`,
        });
      }
    }

    // Offline deterministic fallback
    const fallbackTechnique = technique || 'Standard volumetric cross-sectional protocol.';
    return NextResponse.json({
      success: true,
      clinicalHistory: clinicalHistory ? polishOffline(clinicalHistory) : clinicalHistory,
      technique: fallbackTechnique,
      findings: formatClinicalFindingsHtml(polishOffline(findings), modality, fallbackTechnique),
      impression: normalizeImpressionList(impression ? polishOffline(impression) : 'Imaging findings documented.'),
      signOff: `Reported by: ${clinicianName}`,
    });
  },
  {
    roles: ['admin', 'radiologist', 'resident'],
    audit: {
      action: 'ai_polish_whole_report',
      entityType: 'Report',
    },
  }
);
