import { describe, it, expect, beforeAll } from 'vitest';
import { McpToolRegistry } from '../registry';
import { initializeMcpRegistry } from '../tools';
import { getDefaultProfiles } from '@/services/ai-default-profiles';

describe('MCP Imaging Tools & Multi-Brain Profiles', () => {
  beforeAll(() => {
    initializeMcpRegistry();
  });

  it('registers all 6 DICOM & segmentation imaging tools in McpToolRegistry', () => {
    const names = McpToolRegistry.getAllTools().map((t) => t.name);
    expect(names).toContain('radsuite_dicom_extract_meta');
    expect(names).toContain('radsuite_dicom_render_montages');
    expect(names).toContain('radsuite_dicom_project_scout');
    expect(names).toContain('radsuite_dicom_segment_anatomy');
    expect(names).toContain('radsuite_dicom_segment_lesion');
    expect(names).toContain('radsuite_dicom_grade_spine');
    expect(names).toContain('radsuite_dicom_run_monai');
    expect(names).toContain('radsuite_save_provisional_report');
  });

  it('includes LingSante 3.1 Air VL, Ling 3.2 Flash, and DeepSeek OpenRouter profiles', () => {
    const ids = getDefaultProfiles().map((p) => p.id);
    expect(ids).toContain('openrouter-lingsante-vl');
    expect(ids).toContain('openrouter-ling-flash-vision');
    expect(ids).toContain('openrouter-deepseek');
    expect(ids).toContain('ollama-medgemma');
  });
});
