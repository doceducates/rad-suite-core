/**
 * MCP Tools: Deterministic DICOM Harness, TotalSegmentator & MedSAM2 Imaging Tools
 * Layer 2 (Domain/Services) - Under 250 lines
 */

import { execFile } from 'child_process';
import { promisify } from 'util';
import path from 'path';
import { z } from 'zod';
import { db } from '@/db';
import { reports, studies, patients } from '@/db/schema';
import { eq, and } from 'drizzle-orm';
import type { McpToolDefinition, McpRequestContext } from '../types';
import { validateClinicalReport } from '@/services/clinical-guard.service';

const execFileAsync = promisify(execFile);
const PYTHON_BIN = process.env.RADSUITE_PYTHON_BIN || 'python';
const DICOM_WORKER = path.join(process.cwd(), 'python', 'dicom_harness_worker.py');
const SEG_WORKER = path.join(process.cwd(), 'python', 'segmentation_worker.py');

async function runPythonJson(scriptPath: string, args: string[], timeout = 120000): Promise<any> {
  const { stdout } = await execFileAsync(PYTHON_BIN, [scriptPath, ...args], {
    timeout,
    maxBuffer: 10 * 1024 * 1024,
  });
  return JSON.parse(stdout.trim());
}

export const dicomExtractMetaTool: McpToolDefinition = {
  name: 'radsuite_dicom_extract_meta',
  description: 'Fast DICOM/META header extraction for a local case folder (handles empty AccessionNumber fallback).',
  category: 'cases',
  requiredScope: 'cases:read',
  isMutating: false,
  parameters: z.object({
    folderPath: z.string().min(1).describe('Absolute path to the extracted DICOM case folder'),
  }),
  handler: async (args) => runPythonJson(DICOM_WORKER, ['extract_meta', '--folder', args.folderPath], 30000),
};

export const dicomRenderMontagesTool: McpToolDefinition = {
  name: 'radsuite_dicom_render_montages',
  description: 'Render 1st-99th percentile windowed PNG contact-sheet montages for specified DICOM series numbers.',
  category: 'cases',
  requiredScope: 'cases:read',
  isMutating: false,
  parameters: z.object({
    folderPath: z.string().min(1),
    seriesNumbers: z.array(z.number().int()).min(1),
    outDir: z.string().optional(),
  }),
  handler: async (args) => {
    const cliArgs = ['render_montages', '--folder', args.folderPath, '--series', args.seriesNumbers.join(',')];
    if (args.outDir) cliArgs.push('--out', args.outDir);
    return runPythonJson(DICOM_WORKER, cliArgs, 90000);
  },
};

export const dicomProjectScoutTool: McpToolDefinition = {
  name: 'radsuite_dicom_project_scout',
  description: 'Project axial slice 3D IPP/IOP centers onto the midline sagittal T2 image for level-locked spine verification.',
  category: 'cases',
  requiredScope: 'cases:read',
  isMutating: false,
  parameters: z.object({
    folderPath: z.string().min(1),
    sagittalSeries: z.number().int(),
    axialSeries: z.number().int(),
    outPath: z.string().optional(),
  }),
  handler: async (args) => {
    const cliArgs = [
      'project_scout',
      '--folder', args.folderPath,
      '--sagittal-series', String(args.sagittalSeries),
      '--axial-series', String(args.axialSeries),
    ];
    if (args.outPath) cliArgs.push('--out', args.outPath);
    return runPythonJson(DICOM_WORKER, cliArgs, 60000);
  },
};

export const dicomCropMeasureTool: McpToolDefinition = {
  name: 'radsuite_dicom_crop_measure',
  description: 'Render a full-resolution percentile-windowed zoomed crop for a single DICOM slice and return physical width/height in mm.',
  category: 'cases',
  requiredScope: 'cases:read',
  isMutating: false,
  parameters: z.object({
    folderPath: z.string().min(1),
    seriesNumber: z.number().int(),
    instanceNumber: z.number().int().min(1),
    boxPx: z.array(z.number().int()).length(4).optional().describe('[x0, y0, x1, y1] crop box in pixels'),
    outPath: z.string().optional(),
  }),
  handler: async (args) => {
    const cliArgs = ['crop_measure', '--folder', args.folderPath, '--series', String(args.seriesNumber), '--instance', String(args.instanceNumber)];
    if (args.boxPx?.length === 4) cliArgs.push('--box', args.boxPx.join(','));
    if (args.outPath) cliArgs.push('--out', args.outPath);
    return runPythonJson(DICOM_WORKER, cliArgs, 45000);
  },
};

export const dicomSegmentAnatomyTool: McpToolDefinition = {
  name: 'radsuite_dicom_segment_anatomy',
  description: 'Run TotalSegmentator (vertebrae_mr, total_mr, total) on a DICOM folder to label vertebrae and organs in 3D.',
  category: 'cases',
  requiredScope: 'cases:read',
  isMutating: false,
  parameters: z.object({
    inputPath: z.string().min(1),
    task: z.enum(['vertebrae_mr', 'total_mr', 'total']).default('vertebrae_mr'),
    fast: z.boolean().default(true),
    roiSubset: z.array(z.string()).optional(),
  }),
  handler: async (args) => {
    const cliArgs = ['segment_anatomy', '--input', args.inputPath, '--task', args.task];
    if (args.fast) cliArgs.push('--fast');
    if (args.roiSubset?.length) cliArgs.push('--roi-subset', args.roiSubset.join(','));
    return runPythonJson(SEG_WORKER, cliArgs, 300000);
  },
};

export const dicomSegmentLesionTool: McpToolDefinition = {
  name: 'radsuite_dicom_segment_lesion',
  description: 'Run MedSAM2 3D bounding-box-prompted lesion/cyst segmentation returning mask stats and volume.',
  category: 'cases',
  requiredScope: 'cases:read',
  isMutating: false,
  parameters: z.object({
    folderPath: z.string().min(1),
    seriesNumber: z.number().int(),
    sliceIndex: z.number().int().min(1),
    boxXyxy: z.array(z.number().int()).length(4).describe('[x1, y1, x2, y2] in pixels'),
  }),
  handler: async (args) => {
    return runPythonJson(SEG_WORKER, [
      'segment_lesion',
      '--input', args.folderPath,
      '--series', String(args.seriesNumber),
      '--slice-index', String(args.sliceIndex),
      '--box', args.boxXyxy.join(','),
    ], 180000);
  },
};

export const dicomGradeSpineTool: McpToolDefinition = {
  name: 'radsuite_dicom_grade_spine',
  description: 'Run SpineNetV2 on a Sagittal T2 spine series to grade Pfirrmann, Modic, canal stenosis, and disc herniation per level.',
  category: 'cases',
  requiredScope: 'cases:read',
  isMutating: false,
  parameters: z.object({
    folderPath: z.string().min(1),
    seriesNumber: z.number().int().default(0),
    scanType: z.enum(['lumbar', 'cervical', 'thoracic', 'whole']).default('lumbar'),
  }),
  handler: async (args) => {
    return runPythonJson(SEG_WORKER, [
      'grade_spine',
      '--input', args.folderPath,
      '--series', String(args.seriesNumber),
      '--scan-type', args.scanType,
    ], 180000);
  },
};

export const dicomRunMonaiTool: McpToolDefinition = {
  name: 'radsuite_dicom_run_monai',
  description: 'Run a MONAI Model Zoo bundle (e.g., brats_mri_segmentation, spleen_ct_segmentation, or "list") on a DICOM folder or NIfTI volume.',
  category: 'cases',
  requiredScope: 'cases:read',
  isMutating: false,
  parameters: z.object({
    inputPath: z.string().min(1).describe('DICOM folder path or NIfTI (.nii/.nii.gz) path'),
    bundleName: z.string().min(1).default('brats_mri_segmentation'),
    seriesNumbers: z.array(z.number().int()).optional().describe('DICOM series numbers to convert to NIfTI for inference'),
    bundleDir: z.string().optional(),
    downloadIfMissing: z.boolean().default(false),
    outDir: z.string().optional(),
  }),
  handler: async (args) => {
    const cliArgs = ['run_monai', '--input', args.inputPath, '--bundle-name', args.bundleName];
    if (args.seriesNumbers?.length) cliArgs.push('--series', args.seriesNumbers.join(','));
    if (args.bundleDir) cliArgs.push('--bundle-dir', args.bundleDir);
    if (args.downloadIfMissing) cliArgs.push('--download-if-missing');
    if (args.outDir) cliArgs.push('--out-dir', args.outDir);
    return runPythonJson(SEG_WORKER, cliArgs, 300000);
  },
};

export const saveProvisionalReportTool: McpToolDefinition = {
  name: 'radsuite_save_provisional_report',
  description: 'Validate a drafted report via the Clinical Safe-Agent Guard and persist as preliminary in radsuite.db.',
  category: 'reports',
  requiredScope: 'reports:write',
  isMutating: true,
  parameters: z.object({
    accessionNumber: z.string().min(1),
    findingsHtml: z.string().min(1),
    impressionHtml: z.string().min(1),
    techniqueHtml: z.string().optional(),
    criticalFinding: z.boolean().optional(),
  }),
  handler: async (args, ctx: McpRequestContext) => {
    const [row] = await db
      .select({ study: studies, patient: patients })
      .from(studies)
      .innerJoin(patients, eq(patients.id, studies.patientId))
      .where(and(eq(studies.accessionNumber, args.accessionNumber.trim()), eq(studies.tenantId, ctx.tenantId)))
      .limit(1);

    if (!row) return { ok: false, error: `Study ${args.accessionNumber} not found` };

    const guard = validateClinicalReport({
      patientAge: row.patient.age,
      findingsHtml: args.findingsHtml,
      impressionHtml: args.impressionHtml,
      criticalFinding: args.criticalFinding,
    });

    if (!guard.passed) {
      return { ok: false, blockedByClinicalGuard: true, violations: guard.violations, warnings: guard.warnings };
    }

    const now = new Date();
    if (guard.autoCriticalFinding) {
      await db.update(studies).set({ priority: 'stat', updatedAt: now } as any).where(eq(studies.id, row.study.id));
    }

    await db
      .update(reports)
      .set({
        status: 'preliminary',
        findings: guard.sanitizedFindingsHtml,
        impression: guard.sanitizedImpressionHtml,
        technique: args.techniqueHtml,
        criticalFinding: guard.autoCriticalFinding,
        updatedAt: now,
      } as any)
      .where(eq(reports.studyId, row.study.id));

    return {
      ok: true,
      accessionNumber: args.accessionNumber,
      status: 'preliminary',
      criticalFinding: guard.autoCriticalFinding,
      warnings: guard.warnings,
    };
  },
};
