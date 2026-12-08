import { describe, it, expect } from 'vitest';
import {
  resolveMatchingCatalogTemplate,
  getOfficialTemplateBaselineBullets,
} from '../templates/template-matcher.service';

describe('Official HMIS Template Matcher', () => {
  it('resolves exact MRI spine, MSK, and brain templates by study description', () => {
    expect(
      resolveMatchingCatalogTemplate({
        modality: 'MRI',
        studyDescription: 'MRI Lumbosacral Spine Without Contrast',
      })?.id
    ).toBe('mri-lumbar-spine');

    expect(
      resolveMatchingCatalogTemplate({
        modality: 'MRI',
        studyDescription: 'MRI Cervical Spine without Contrast',
      })?.id
    ).toBe('mri-cervical-spine');

    expect(
      resolveMatchingCatalogTemplate({
        modality: 'MRI',
        studyDescription: 'MRI-Dorsal Spine Without Contrast',
      })?.id
    ).toBe('mri-thoracic-spine');

    expect(
      resolveMatchingCatalogTemplate({
        modality: 'MRI',
        studyDescription: 'MRI Left Knee Joint Without Contrast',
      })?.id
    ).toBe('mri-knee');

    expect(
      resolveMatchingCatalogTemplate({
        modality: 'MRI',
        studyDescription: 'MRI Brain With Contrast',
      })?.id
    ).toBe('mri-brain-contrast');
  });

  it('returns complete LGH flat baseline bullets without colon subheadings', () => {
    const ls = resolveMatchingCatalogTemplate({
      modality: 'MRI',
      studyDescription: 'MRI Lumbosacral Spine Without Contrast',
    })!;
    const bullets = getOfficialTemplateBaselineBullets(ls);
    expect(bullets.length).toBeGreaterThanOrEqual(6);
    expect(bullets.join(' ')).toContain('sacroiliac joints');
    expect(bullets.join(' ')).toContain('syringomyelia');
    expect(bullets.every((b) => !/^[A-Za-z &]+:/.test(b))).toBe(true);

    const knee = resolveMatchingCatalogTemplate({
      modality: 'MRI',
      studyDescription: 'MRI Knee',
    })!;
    const kneeBullets = getOfficialTemplateBaselineBullets(knee);
    expect(kneeBullets.length).toBeGreaterThanOrEqual(7);
    expect(kneeBullets.join(' ')).toContain('quadriceps tendon');
    expect(kneeBullets.join(' ')).toContain('osteochondral defect');
  });
});
