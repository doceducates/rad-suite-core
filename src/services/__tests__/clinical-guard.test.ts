import { describe, it, expect } from 'vitest';
import { validateClinicalReport } from '../clinical-guard.service';

describe('Clinical Safe-Agent Guard (clinical-guard.service)', () => {
  const validFindings =
    '<h3>Technique</h3><p>MRI LS Spine.</p><h3>Findings</h3><ul><li><p>Mild disc bulge at L4–L5.</p></li></ul>';
  const validImpression = '<ul><li><p><strong>Mild non-compressive disc bulge at L4–L5.</strong></p></li></ul>';

  it('passes compliant 2-heading reports, strips stray --- paragraphs, and removes bold from H3 headings', () => {
    const res = validateClinicalReport({
      patientAge: 25,
      findingsHtml: '<h3><strong>Technique</strong></h3><p>MRI LS Spine.</p><h3><strong>Findings</strong></h3><ul><li><p>Mild disc bulge at L4–L5.</p></li></ul>',
      impressionHtml: `${validImpression}<p>---</p>`,
    });
    expect(res.passed).toBe(true);
    expect(res.violations).toHaveLength(0);
    expect(res.sanitizedFindingsHtml).toContain('<h3>Technique</h3>');
    expect(res.sanitizedFindingsHtml).toContain('<h3>Findings</h3>');
    expect(res.sanitizedFindingsHtml).not.toContain('<h3><strong>');
    expect(res.sanitizedImpressionHtml).not.toContain('---');
    expect(res.autoCriticalFinding).toBe(false);
    expect(res.recommendedPriority).toBe('routine');
  });

  it('blocks spondylosis terminology for patients under 30 years old', () => {
    const res = validateClinicalReport({
      patientAge: 17,
      findingsHtml: validFindings,
      impressionHtml: '<ul><li><p>Lumbar spondylosis at L4–L5.</p></li></ul>',
    });
    expect(res.passed).toBe(false);
    expect(res.violations[0]).toContain('Age-gated rule violation');
  });

  it('blocks internal subheadings inside Findings', () => {
    const res = validateClinicalReport({
      patientAge: 45,
      findingsHtml:
        '<h3>Technique</h3><p>MRI.</p><h3>Findings</h3><h4>Alignment</h4><ul><li><p>Normal.</p></li></ul>',
      impressionHtml: validImpression,
    });
    expect(res.passed).toBe(false);
    expect(res.violations[0]).toContain('internal subheadings');
  });

  it('warns when measurements or clock hours appear in Impression', () => {
    const res = validateClinicalReport({
      patientAge: 38,
      findingsHtml: validFindings,
      impressionHtml: '<ul><li><p>Adnexal cyst measuring 5.6 cm.</p></li></ul>',
    });
    expect(res.passed).toBe(true);
    expect(res.warnings.length).toBeGreaterThan(0);
  });

  it('auto-escalates acute cord compression to critical_finding and stat priority with siren tooltip', () => {
    const res = validateClinicalReport({
      patientAge: 49,
      findingsHtml:
        '<h3>Technique</h3><p>MRI.</p><h3>Findings</h3><ul><li><p>Epidural mass causing acute spinal cord compression at D10–D11.</p></li></ul>',
      impressionHtml: '<ul><li><p>D10–D11 epidural metastasis with cord compression.</p></li></ul>',
    });
    expect(res.passed).toBe(true);
    expect(res.autoCriticalFinding).toBe(true);
    expect(res.recommendedPriority).toBe('stat');
    expect(res.sanitizedImpressionHtml).toContain('🚨');
  });
});
