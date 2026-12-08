/**
 * Official HMIS Template Matcher & Baseline Formatter (Layer 2)
 * Maps study metadata / dictation text to the exact official CrossSectionalTemplate
 * so AI structuring, polishing, and suggestion never omit uninvolved template lines.
 */
import { CrossSectionalTemplate } from '@/types/templates';
import { MASTER_TEMPLATE_CATALOG, resolveTemplateId } from './catalog.data';
import { stripOrIntegrateHeading } from '../template-style-engine.service';

export interface TemplateMatchInput {
  templateId?: string;
  modality?: string;
  studyDescription?: string;
  bodyPart?: string;
  transcript?: string;
}

const KEYWORD_TEMPLATE_RULES: { pattern: RegExp; modality?: string; id: string }[] = [
  // MRI Spine
  { pattern: /\bwhole\s*spine\b/i, modality: 'MRI', id: 'mri-whole-spine' },
  { pattern: /\bbrachial\s*plexus\b/i, modality: 'MRI', id: 'mri-brachial-plexus' },
  { pattern: /\b(cervical|c-spine|c[1-7][-–]c?[2-7]|craniocervical)\b/i, modality: 'MRI', id: 'mri-cervical-spine' },
  { pattern: /\b(dorsal|thoracic|t-spine|d-spine|t\d+[-–]t?\d+|d\d+[-–]d?\d+)\b/i, modality: 'MRI', id: 'mri-thoracic-spine' },
  { pattern: /\b(lumbosacral|lumbar|ls\s*spine|l\/s\s*spine|l-spine|l[1-5][-–][ls]?[1-5s])\b/i, modality: 'MRI', id: 'mri-lumbar-spine' },
  // MRI Neuro
  { pattern: /\b(mra|angiograph)\b/i, modality: 'MRI', id: 'mra-brain' },
  { pattern: /\b(mrv|venograph)\b/i, modality: 'MRI', id: 'mrv-brain' },
  { pattern: /\bspectroscop|mrs\b/i, modality: 'MRI', id: 'mr-spectroscopy-brain' },
  { pattern: /\bstroke\b/i, modality: 'MRI', id: 'mri-brain-stroke' },
  { pattern: /\borbit/i, modality: 'MRI', id: 'mri-orbits' },
  { pattern: /\btemporal\s*bone|\biac\b/i, modality: 'MRI', id: 'mri-temporal-bones' },
  { pattern: /\b(pns|paranasal\s*sinus)\b/i, modality: 'MRI', id: 'mri-pns' },
  { pattern: /\bneck\b/i, modality: 'MRI', id: 'mri-neck' },
  { pattern: /\bface|tmj\b/i, modality: 'MRI', id: 'mri-face' },
  { pattern: /\bbrain\b/i, modality: 'MRI', id: 'mri-brain-plain' },
  // MRI MSK
  { pattern: /\bknee\b/i, modality: 'MRI', id: 'mri-knee' },
  { pattern: /\bshoulder\b/i, modality: 'MRI', id: 'mri-shoulder' },
  { pattern: /\bhip\b/i, modality: 'MRI', id: 'mri-hip' },
  { pattern: /\bsi\s*joint|sacroiliac\b/i, modality: 'MRI', id: 'mri-si-joints' },
  { pattern: /\bankle\b/i, modality: 'MRI', id: 'mri-ankle-foot' },
  { pattern: /\bfoot\b/i, modality: 'MRI', id: 'mri-foot' },
  { pattern: /\bwrist\b/i, modality: 'MRI', id: 'mri-wrist' },
  { pattern: /\belbow\b/i, modality: 'MRI', id: 'mri-elbow' },
  { pattern: /\bhand\b/i, modality: 'MRI', id: 'mri-hand' },
  { pattern: /\bfemur|thigh\b/i, modality: 'MRI', id: 'mri-femur' },
  { pattern: /\btibia|fibula|leg\b/i, modality: 'MRI', id: 'mri-tibia-fibula' },
  { pattern: /\bhumerus\b/i, modality: 'MRI', id: 'mri-humerus' },
  { pattern: /\bforearm\b/i, modality: 'MRI', id: 'mri-forearm' },
  // MRI Body
  { pattern: /\bmrcp\b/i, modality: 'MRI', id: 'mrcp' },
  { pattern: /\bfistul/i, modality: 'MRI', id: 'mri-fistulogram' },
  { pattern: /\benterograph/i, modality: 'MRI', id: 'mri-enterography' },
  { pattern: /\bbreast\b/i, modality: 'MRI', id: 'mri-breast' },
  { pattern: /\bprostate\b/i, modality: 'MRI', id: 'mri-pelvis-male' },
  { pattern: /\bpelvis\b/i, modality: 'MRI', id: 'mri-pelvis-female' },
  { pattern: /\babdomen\b/i, modality: 'MRI', id: 'mri-abdomen-pelvis' },
  // CT
  { pattern: /\bctpa|pulmonary\s*angio/i, modality: 'CT', id: 'ct-pulmonary-angiogram' },
  { pattern: /\bhrct\b/i, modality: 'CT', id: 'ct-hrct-chest' },
  { pattern: /\bchest|thorax\b/i, modality: 'CT', id: 'ct-chest-cect' },
  { pattern: /\bkub\b/i, modality: 'CT', id: 'ct-kub-plain' },
  { pattern: /\brenal\s*angio/i, modality: 'CT', id: 'ct-renal-angio' },
  { pattern: /\brenal\s*protocol|ivu\b/i, modality: 'CT', id: 'ct-renal-protocol' },
  { pattern: /\babdomen/i, modality: 'CT', id: 'ct-abdomen-pelvis-cect' },
  { pattern: /\bpelvis\b/i, modality: 'CT', id: 'ct-pelvis' },
  { pattern: /\bcervical|c-spine\b/i, modality: 'CT', id: 'ct-cervical-spine' },
  { pattern: /\blumbar|l-spine|ls\s*spine\b/i, modality: 'CT', id: 'ct-lumbar-spine' },
  { pattern: /\b(pns|sinus|fess)\b/i, modality: 'CT', id: 'ct-pns' },
  { pattern: /\btemporal\s*bone\b/i, modality: 'CT', id: 'ct-temporal-bones' },
  { pattern: /\bfacial\s*bone/i, modality: 'CT', id: 'ct-facial-bones' },
  { pattern: /\borbit/i, modality: 'CT', id: 'ct-orbits' },
  { pattern: /\bneck\b/i, modality: 'CT', id: 'ct-neck-cect' },
  { pattern: /\bbrain|head\b/i, modality: 'CT', id: 'ct-brain-plain' },
];

export function resolveMatchingCatalogTemplate(
  input: TemplateMatchInput
): CrossSectionalTemplate | undefined {
  if (input.templateId) {
    const resolved = resolveTemplateId(input.templateId);
    const byId = MASTER_TEMPLATE_CATALOG.find((t) => t.id === resolved);
    if (byId) return byId;
  }

  const modUpper = (input.modality || '').toUpperCase();
  const normalizedMod = modUpper.startsWith('MR') ? 'MRI' : modUpper.startsWith('CT') ? 'CT' : modUpper;
  const searchText = `${input.studyDescription || ''} ${input.bodyPart || ''} ${input.transcript || ''}`.trim();
  const withContrast = /\b(with\s*(?:iv\s*)?contrast|cect|cemri|contrast[-\s]*enhanced|post[-\s]*contrast|c\+)\b/i.test(
    `${input.studyDescription || ''} ${input.transcript || ''}`
  );

  for (const rule of KEYWORD_TEMPLATE_RULES) {
    if (rule.modality && normalizedMod && rule.modality !== normalizedMod) continue;
    if (rule.pattern.test(searchText)) {
      let targetId = rule.id;
      if (withContrast) {
        if (targetId === 'mri-brain-plain') targetId = 'mri-brain-contrast';
        else if (targetId === 'mri-cervical-spine') targetId = 'mri-cervical-spine-contrast';
        else if (targetId === 'mri-lumbar-spine') targetId = 'mri-lumbar-spine-contrast';
        else if (targetId === 'ct-brain-plain') targetId = 'ct-brain-cect';
      }
      const match = MASTER_TEMPLATE_CATALOG.find((t) => t.id === targetId);
      if (match) return match;
    }
  }

  return MASTER_TEMPLATE_CATALOG.find((t) => t.modality.toUpperCase() === normalizedMod);
}

/**
 * Formats an official template's normalFindings into LGH flat bullets (without subheadings).
 */
export function getOfficialTemplateBaselineBullets(template: CrossSectionalTemplate): string[] {
  return template.normalFindings.map((line) => stripOrIntegrateHeading(line));
}
