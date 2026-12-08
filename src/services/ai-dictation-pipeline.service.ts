import { callAICompletion, extractJsonFromModelResponse } from './ai-router.service';
import { getAISettings, DEFAULT_STRUCTURING_PROMPT } from './ai-settings.service';
import {
  inferRegionFromStudy,
  getEffectiveRegionPrompt,
} from './region-prompts.service';
import {
  cleanSpokenPunctuation,
  extractClinicalSections,
  formatClinicalFindingsHtml,
  normalizeImpressionList,
} from './clinical-dictation-formatter';
import {
  resolveMatchingCatalogTemplate,
  getOfficialTemplateBaselineBullets,
} from './templates/template-matcher.service';

export interface DictationPipelineOptions {
  rawTranscript: string;
  modality: string;
  studyDescription?: string;
  clinicalHistory?: string;
  patientAge?: string;
  patientGender?: string;
  patientName?: string;
  radiologistName?: string;
}

export interface DictationPipelineResult {
  clinicalHistory?: string;
  technique: string;
  findings: string;
  impression: string;
  signOff?: string;
  correctedTerms: string[];
}

export async function processVoiceDictation(
  options: DictationPipelineOptions
): Promise<DictationPipelineResult> {
  const { rawTranscript, modality, studyDescription, clinicalHistory } = options;
  const cleanedRaw = cleanSpokenPunctuation(rawTranscript);
  const localSections = extractClinicalSections(cleanedRaw);

  const settings = getAISettings();
  const regionId = inferRegionFromStudy({
    modality,
    studyDescription,
    transcript: cleanedRaw,
  });
  const regionPrompt = getEffectiveRegionPrompt(regionId, settings.customRegionPrompts);

  // If user configured a general structuring override that differs from default
  const generalCustom = settings.customStructuringPrompt?.trim();
  const baseInstruction =
    generalCustom && generalCustom !== DEFAULT_STRUCTURING_PROMPT
      ? `${generalCustom}\n\nRegion-Specific Standards:\n${regionPrompt}`
      : regionPrompt;

  const patientDesc = [
    options.patientAge ? `${options.patientAge} years old` : '',
    options.patientGender || '',
  ].filter(Boolean).join(' ');

  const clinicianName = options.radiologistName || '';
  const matchedTemplate = resolveMatchingCatalogTemplate({
    modality,
    studyDescription,
    transcript: cleanedRaw,
  });
  const templateBaselineBullets = matchedTemplate
    ? getOfficialTemplateBaselineBullets(matchedTemplate)
    : [];
  const officialTemplateBlock = matchedTemplate
    ? `\nOFFICIAL HMIS TEMPLATE BASELINE (${matchedTemplate.name}):\n- Official Technique: ${matchedTemplate.technique}\n- Official Baseline Findings (EVERY line below MUST be retained unless modified by dictated pathology):\n${templateBaselineBullets.map((b, idx) => `  ${idx + 1}. ${b}`).join('\n')}\n`
    : '';

  const finalUserPrompt = `${baseInstruction}
${officialTemplateBlock}
PATIENT & STUDY DETAILS:
- Patient Demographics: ${patientDesc || 'Not specified'}
- Modality: ${modality}
- Study: ${studyDescription || modality}
- Clinical History Provided: ${clinicalHistory || localSections.clinicalHistory || 'None provided'}
- Dictation / Findings: "${cleanedRaw}"
- Radiologist: ${clinicianName}

RULES FOR CLINICAL OUTPUT:
1. Return strict JSON only without explanation or reasoning.
2. FULL OFFICIAL TEMPLATE MERGE (ZERO OMISSION): Start from EVERY line of the Official HMIS Template Baseline above. Replace or expand ONLY the lines/levels affected by dictated abnormalities, and RETAIN EVERY OTHER uninvolved official negative line verbatim as a separate <li><p>...</p></li> bullet. NEVER collapse multiple official negative lines into a single summary sentence (never drop marrow signal/fracture/listhesis, craniovertebral junction/tonsillar herniation, spinal canal/conus/syrinx/epidural collection, posterior elements, paraspinal soft tissues, bilateral SI joints, knee extensor mechanism/marrow/musculature/neurovascular/skin, etc.).
3. clinicalHistory: Synthesize a concise 1-2 sentence formal clinical narrative incorporating patient demographics (e.g. "A 45-year-old male presenting with lower back pain radiating to left leg for 2 months.").
4. technique: Concise 1-liner scan protocol for ${modality} ${studyDescription || ''} (mentioning contrast status and key MRI sequences/planes or CT phases/reformats).
5. findings: Strictly LGH 2-heading format: plain <h3>Technique</h3><p>...</p><h3>Findings</h3><ul><li><p>...</p></li></ul> (NO <strong> tags inside <h3>, and ZERO category subheadings like "Alignment:" or "Soft Tissues:" inside bullets). Bold abnormal findings inline with <strong> tags.
6. impression: CRITICAL: Concise, prioritized executive summary (1-2 bullets max) of significant pathology ONLY (no measurements or clock hours in impression; never use "spondylosis" if patient age < 30). If clinical advice or follow-up is dictated/warranted, append "Advise: ..." on a separate line.
7. signOff: "Reported by: ${clinicianName}"

JSON Schema:
{
  "clinicalHistory": "Formal narrative clinical history",
  "technique": "Concise 1-liner protocol with sequences",
  "findings": "<h3>Technique</h3><p>...</p><h3>Findings</h3><ul><li><p>...</p></li></ul>",
  "impression": "1. Primary diagnostic conclusion\\n2. Secondary positive finding\\nAdvise: Clinical correlation and neurosurgical evaluation.",
  "signOff": "Reported by: ${clinicianName}",
  "correctedTerms": ["term1 -> term2"]
}`;

  const responseText = await callAICompletion(
    {
      systemPrompt: 'You are an expert radiology structuring AI. Return only valid JSON without explanation.',
      userPrompt: finalUserPrompt,
      jsonMode: true,
      maxTokens: 1500,
      temperature: 0.1,
    },
    'structuring'
  );

  if (responseText) {
    const parsed = extractJsonFromModelResponse<any>(responseText);
    if (parsed) {
      let findingsStr = '';
      if (typeof parsed.findings === 'string') {
        findingsStr = parsed.findings;
      } else if (typeof parsed.findings === 'object' && parsed.findings !== null) {
        findingsStr = Object.entries(parsed.findings)
          .map(([k, v]) => {
            const title = k.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
            if (typeof v === 'object' && v !== null) {
              const sub = Object.entries(v)
                .map(([sk, sv]) => `${sk.replace(/_/g, ' ')}: ${sv}`)
                .join('. ');
              return `<p><strong>${title}:</strong> ${sub}</p>`;
            }
            return `<p><strong>${title}:</strong> ${v}</p>`;
          })
          .join('');
      }

      let impressionStr = '';
      if (typeof parsed.impression === 'string') {
        impressionStr = parsed.impression;
      } else if (Array.isArray(parsed.impression)) {
        impressionStr = parsed.impression.map((v: any, i: number) => `${i + 1}. ${v}`).join('\n');
      } else if (typeof parsed.impression === 'object' && parsed.impression !== null) {
        let i = 1;
        impressionStr = Object.entries(parsed.impression)
          .map(([k, v]) => `${i++}. ${k.replace(/_/g, ' ')}: ${v}`)
          .join('\n');
      }

      // Ensure findings are properly structured into distinct HTML blocks with technique
      const effectiveTech = typeof parsed.technique === 'string' ? parsed.technique : localSections.technique;
      const structuredFindings = formatClinicalFindingsHtml(findingsStr || localSections.findings, modality, effectiveTech);
      let rawImpression = impressionStr || localSections.impression || '';
      if (!rawImpression || /imaging findings documented|findings finalized/i.test(rawImpression)) {
        rawImpression = localSections.impression || 'Diagnostic imaging findings documented as above.';
      }
      let structuredImpression = normalizeImpressionList(rawImpression);

      // Deterministic Safety: If user explicitly dictated advice/recommendation, ensure it is present
      const dictatedAdvice = cleanedRaw.match(/\b(?:advise|advice|recommendation|recommended)\s*[:\-]\s*([^\n\r]+)/i);
      if (dictatedAdvice && !/advise:/i.test(structuredImpression)) {
        const cleanAdviceText = dictatedAdvice[1].replace(/^[.,\s]+/, '').trim();
        structuredImpression = structuredImpression
          ? `${structuredImpression}\nAdvise: ${cleanAdviceText}`
          : `Advise: ${cleanAdviceText}`;
      }

      return {
        clinicalHistory: parsed.clinicalHistory || localSections.clinicalHistory || clinicalHistory,
        technique: effectiveTech || 'Standard volumetric cross-sectional protocol.',
        findings: structuredFindings,
        impression: structuredImpression,
        signOff: parsed.signOff || `Reported by: ${clinicianName}`,
        correctedTerms: Array.isArray(parsed.correctedTerms) ? parsed.correctedTerms : [],
      };
    }
  }

  // Deterministic Offline Rule Fallback
  const fallbackTech = localSections.technique || 'Standard volumetric cross-sectional protocol.';
  const fallbackFindings = formatClinicalFindingsHtml(localSections.findings, modality, fallbackTech);
  let fallbackImpression = normalizeImpressionList(localSections.impression || 'Diagnostic imaging findings documented as above.');
  const fallbackAdvice = cleanedRaw.match(/\b(?:advise|advice|recommendation|recommended)\s*[:\-]\s*([^\n\r]+)/i);
  if (fallbackAdvice && !/advise:/i.test(fallbackImpression)) {
    const cleanAdviceText = fallbackAdvice[1].replace(/^[.,\s]+/, '').trim();
    fallbackImpression = `${fallbackImpression}\nAdvise: ${cleanAdviceText}`;
  }

  return {
    clinicalHistory: localSections.clinicalHistory || clinicalHistory,
    technique: fallbackTech,
    findings: fallbackFindings,
    impression: fallbackImpression,
    signOff: `Reported by: ${clinicianName}`,
    correctedTerms: [],
  };
}
