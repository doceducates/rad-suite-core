/**
 * Interactive Scan AI Analysis Service (Layer 2 - Domain/Services)
 * Orchestrates MedGemma 2 + DICOM Scout/Montage + SpineNetV2/MONAI for a workstation case
 * and returns visual image URLs, quantitative grades, and ClinicalGuard-validated draft HTML.
 * Strictly under 250 lines invariant.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { getLocalCaseById } from './local-cases.service';
import { getDefaultProfiles } from './ai-default-profiles';
import { extractJsonFromModelResponse, resolveProfileForTask } from './ai-router.service';
import { runClinicalToolAgent, type ToolTraceEntry } from './ai-tool-agent.service';
import { validateClinicalReport, type ClinicalGuardResult } from './clinical-guard.service';
import type { McpRequestContext } from '@/mcp/types';

export type ScanAnalysisRegion = 'spine' | 'brain' | 'body_ct';

export interface ScanAnalysisRequest {
  accessionNumber?: string;
  localCaseId?: string;
  modality?: string;
  patientAge?: number | null;
  clinicalHistory?: string;
  region?: ScanAnalysisRegion;
  useQuantModel?: boolean;
  visualThink?: boolean;
  blindMode?: boolean;
  mcpContext: McpRequestContext;
}

export interface ScanAnalysisImageItem {
  label: string;
  url: string;
}

export interface ScanAnalysisResponse {
  ok: boolean;
  runId: string;
  model: string;
  folderPath: string;
  totalMs: number;
  turns: number;
  images: ScanAnalysisImageItem[];
  quantEngine?: string;
  quantRows?: any[];
  toolTrace: Array<Omit<ToolTraceEntry, 'parsedResult'>>;
  draft?: {
    findingsHtml: string;
    impressionHtml: string;
    criticalFinding: boolean;
    notes?: string;
  };
  guard?: ClinicalGuardResult;
  error?: string;
}

export function getScanAnalysisTempRoot(): string {
  return path.join(os.tmpdir(), 'radsuite_scan_ai');
}

function buildSystemPrompt(region: ScanAnalysisRegion): string {
  const regionGuidance =
    region === 'spine'
      ? 'Focus on spinal alignment (check L5-S1 / cervical step-off), disc contours, lateral recess/foraminal narrowing, nerve root compression, conus/cord signal, and extraspinal findings. Remember: SpineNetV2 is only Pfirrmann/narrowing support — verify focal protrusions, annular tears, and listhesis visually on sagittal and axial T2.'
      : region === 'brain'
      ? 'Evaluate parenchyma, DWI/ADC restriction, FLAIR hyperintensities, GRE/SWI blooming, ventricles, midline shift, and extra-axial spaces.'
      : 'Evaluate solid organs, vessels, lymph nodes, bowel/peritoneum, lung bases, and osseous structures with MONAI volumetric data.';

  return `You are a consultant radiologist workstation agent inside Rad Suite.
Inspect the local DICOM folder with your tools and produce an LGH-compliant provisional report.
${regionGuidance}

STRICT REPORTING RULES:
1. findingsHtml MUST use ONLY two headings: <h3>Technique</h3> and <h3>Findings</h3> (no <strong> inside <h3>, no extra subheadings).
2. Mention actual DICOM MagneticFieldStrength in Technique ONLY if present in radsuite_dicom_extract_meta.
3. Findings must use <ul><li><p>...</p></li></ul> bullets with <strong> inline on abnormal terms only.
4. impressionHtml must be <ul><li><p>...</p></li></ul> (1-2 concise bullets, zero mm/cm measurements).
5. Output ONLY valid JSON: {"findingsHtml": "...", "impressionHtml": "...", "criticalFinding": boolean, "notes": "brief clinical summary"}`;
}

function collectVisualGallery(runId: string, toolTrace: ToolTraceEntry[]): {
  images: ScanAnalysisImageItem[];
  quantEngine?: string;
  quantRows?: any[];
} {
  const images: ScanAnalysisImageItem[] = [];
  const seen = new Set<string>();
  const addImg = (label: string, filePath?: string) => {
    if (!filePath || seen.has(filePath) || !fs.existsSync(filePath)) return;
    seen.add(filePath);
    const fileName = path.basename(filePath);
    images.push({
      label,
      url: `/api/ai/analyze-case?runId=${encodeURIComponent(runId)}&image=${encodeURIComponent(fileName)}`,
    });
  };

  let quantEngine: string | undefined;
  let quantRows: any[] | undefined;

  for (const t of toolTrace) {
    const p = t.parsedResult;
    if (!p || typeof p !== 'object') continue;
    if (p.scoutPath) addImg('Scout Level Map', p.scoutPath);
    if (p.midSagittalPath) addImg('Midline Sagittal', p.midSagittalPath);
    if (Array.isArray(p.axialStacks)) {
      for (const s of p.axialStacks) {
        addImg(`Stack ${s.stackIndex} (#${s.centerInstance})`, s.cropPath);
      }
    }
    if (Array.isArray(p.montages)) {
      for (const m of p.montages) {
        addImg(`Series ${m.seriesNumber} Montage`, m.imagePath);
      }
    }
    if (p.engine === 'SpineNetV2' && Array.isArray(p.ivdGradings)) {
      quantEngine = 'SpineNetV2';
      quantRows = p.ivdGradings;
    } else if (p.engine === 'MONAI' && Array.isArray(p.outputs)) {
      quantEngine = `MONAI (${p.bundleName || 'bundle'})`;
      quantRows = p.outputs.flatMap((o: any) => o.structures || []);
    }
  }

  return { images, quantEngine, quantRows };
}

export async function runScanAiAnalysis(req: ScanAnalysisRequest): Promise<ScanAnalysisResponse> {
  const localCase = getLocalCaseById(req.localCaseId || req.accessionNumber || '');
  const runId = `run_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  if (!localCase?.folderPath || !fs.existsSync(localCase.folderPath)) {
    return {
      ok: false,
      runId,
      model: 'medgemma2:e4b',
      folderPath: '',
      totalMs: 0,
      turns: 0,
      images: [],
      toolTrace: [],
      error: `No local DICOM folder found on disk for case "${req.accessionNumber || req.localCaseId || 'unknown'}". Import or stage the DICOM case under Downloads/cases/My_Cases first.`,
    };
  }

  const outDir = path.join(getScanAnalysisTempRoot(), runId);
  fs.mkdirSync(outDir, { recursive: true });

  const region: ScanAnalysisRegion = req.region || 'spine';
  const defaultMedgemma2 = getDefaultProfiles().find((p) => p.id === 'ollama-medgemma2-e4b');
  const activeProfile = resolveProfileForTask('copilot');
  const profile = activeProfile.model.includes('medgemma2') ? activeProfile : (defaultMedgemma2 || activeProfile);

  const allowedToolNames = ['radsuite_dicom_extract_meta'];
  if (req.accessionNumber) allowedToolNames.push('radsuite_get_case');
  if (region === 'spine') {
    allowedToolNames.push('radsuite_dicom_project_scout');
    if (req.useQuantModel !== false) allowedToolNames.push('radsuite_dicom_grade_spine');
  } else {
    allowedToolNames.push('radsuite_dicom_render_montages');
    if (req.useQuantModel !== false) allowedToolNames.push('radsuite_dicom_run_monai');
  }

  const historyText = req.clinicalHistory?.replace(/<[^>]*>/g, ' ').trim() || 'Not specified';
  const userPrompt = `Analyze this ${req.modality || localCase.modality} study (${localCase.studyDescription || region}):
- Case folder: ${localCase.folderPath}
- Accession: ${req.accessionNumber || localCase.accessionNumber || 'N/A'}
- Patient Age: ${req.patientAge ?? localCase.age} years, Gender: ${localCase.gender}
- Clinical History: ${historyText}
- Output directory for images: ${outDir}

Instructions:
1. Call radsuite_dicom_extract_meta${req.accessionNumber ? ` and radsuite_get_case (with includeReport: ${!req.blindMode})` : ''}.
2. ${region === 'spine' ? 'Call radsuite_dicom_project_scout (Sagittal T2 vs Axial T2)' + (req.useQuantModel !== false ? ' and radsuite_dicom_grade_spine on Sagittal T2.' : '.') : 'Call radsuite_dicom_render_montages on key diagnostic series' + (req.useQuantModel !== false ? ` and radsuite_dicom_run_monai (bundle: ${region === 'brain' ? 'brats_mri_segmentation' : 'wholeBody_ct_segmentation'}).` : '.')}
3. Inspect the generated images and quantitative outputs, then return the final LGH JSON report.`;

  const agentRes = await runClinicalToolAgent({
    profile,
    systemPrompt: buildSystemPrompt(region),
    userPrompt,
    mcpContext: { ...req.mcpContext, isReadOnly: true },
    allowedToolNames,
    allowMutating: false,
    attachToolImages: true,
    maxToolImages: 3,
    unloadBeforeCudaTools: true,
    numCtx: 12288,
    think: false,
    visualThink: req.visualThink ?? true,
    jsonMode: true,
    maxTurns: 5,
    temperature: 0.1,
    maxTokens: 2500,
  });

  const { images, quantEngine, quantRows } = collectVisualGallery(runId, agentRes.toolTrace);
  const parsed = extractJsonFromModelResponse<{
    findingsHtml?: string;
    impressionHtml?: string;
    criticalFinding?: boolean;
    notes?: string;
  }>(agentRes.content);

  const guard =
    parsed?.findingsHtml && parsed?.impressionHtml
      ? validateClinicalReport({
          patientAge: req.patientAge ?? localCase.age,
          findingsHtml: parsed.findingsHtml,
          impressionHtml: parsed.impressionHtml,
          criticalFinding: parsed.criticalFinding,
        })
      : undefined;

  return {
    ok: agentRes.ok && Boolean(parsed?.findingsHtml),
    runId,
    model: agentRes.model,
    folderPath: localCase.folderPath,
    totalMs: agentRes.totalMs,
    turns: agentRes.turns,
    images,
    quantEngine,
    quantRows,
    toolTrace: agentRes.toolTrace.map(({ parsedResult: _omit, ...rest }) => rest),
    draft: parsed?.findingsHtml && parsed?.impressionHtml
      ? {
          findingsHtml: guard?.sanitizedFindingsHtml || parsed.findingsHtml,
          impressionHtml: guard?.sanitizedImpressionHtml || parsed.impressionHtml,
          criticalFinding: Boolean(guard?.autoCriticalFinding ?? parsed.criticalFinding),
          notes: parsed.notes,
        }
      : undefined,
    guard,
    error: agentRes.error || (!parsed?.findingsHtml ? 'Model did not return structured findings JSON.' : undefined),
  };
}
