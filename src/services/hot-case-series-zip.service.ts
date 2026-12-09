// Layer 2 (Domain/Services): Fast Series-Level ZIP Ingestion & Zero-Duplication Extraction
import fs from 'fs';
import path from 'path';
import os from 'os';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { db } from '@/db';
import { hotStagedStudies } from '@/db/schema';
import { eq } from 'drizzle-orm';
import { HOT_CASES_DIR, isHotStagingEnabled, formatDicomToday } from './hot-case-staging.service';

const execFileAsync = promisify(execFile);
const sanitize = (s: string) => (s || '').replace(/[^a-zA-Z0-9._-]/g, '_');

export interface StagedSeriesZipMeta {
  accessionNumber: string;
  patientName?: string;
  patientId?: string;
  modality?: string;
  studyDescription?: string;
  studyDate?: string;
  studyTime?: string;
  studyInstanceUid?: string;
  seriesNumber: string;
  seriesDescription?: string;
  totalStudySlices?: number;
  seriesSliceCount?: number;
}

function ensureDir(dirPath: string): void {
  if (!fs.existsSync(dirPath)) fs.mkdirSync(dirPath, { recursive: true });
}

export async function extractZip(zipPath: string, targetDir: string): Promise<void> {
  ensureDir(targetDir);
  if (process.platform === 'win32') {
    await execFileAsync('powershell.exe', [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${targetDir.replace(/'/g, "''")}' -Force`,
    ]);
  } else {
    // Linux VPS native high-speed unzip
    const unzipBin = fs.existsSync('/usr/bin/unzip') ? '/usr/bin/unzip' : 'unzip';
    await execFileAsync(unzipBin, ['-o', '-q', zipPath, '-d', targetDir]);
  }
}

async function flattenAndNormalizeDcmFiles(dir: string): Promise<{ count: number; totalBytes: number }> {
  let count = 0;
  let totalBytes = 0;

  async function scan(current: string) {
    const entries = await fs.promises.readdir(current, { withFileTypes: true });
    for (const ent of entries) {
      const fullPath = path.join(current, ent.name);
      if (ent.isDirectory()) {
        await scan(fullPath);
        try {
          await fs.promises.rmdir(fullPath);
        } catch {}
      } else if (ent.isFile()) {
        const ext = path.extname(ent.name).toLowerCase();
        let targetName = ent.name;
        if (ext !== '.dcm') {
          targetName = `${path.parse(ent.name).name}.dcm`;
        }
        const targetPath = path.join(dir, targetName);
        if (fullPath !== targetPath) {
          await fs.promises.rename(fullPath, targetPath);
        }
        const stat = await fs.promises.stat(targetPath);
        totalBytes += stat.size;
        count++;
      }
    }
  }

  await scan(dir);
  return { count, totalBytes };
}

async function countCaseDiskSlicesAndBytes(caseFolder: string): Promise<{ count: number; totalBytes: number }> {
  let count = 0;
  let totalBytes = 0;
  if (!fs.existsSync(caseFolder)) return { count, totalBytes };
  const dirs = (await fs.promises.readdir(caseFolder)).filter((d) => d.startsWith('series-'));
  for (const dirName of dirs) {
    const sPath = path.join(caseFolder, dirName);
    const files = (await fs.promises.readdir(sPath)).filter((f) => f.endsWith('.dcm'));
    for (const f of files) {
      try {
        const stat = await fs.promises.stat(path.join(sPath, f));
        totalBytes += stat.size;
        count++;
      } catch {}
    }
  }
  return { count, totalBytes };
}

export async function saveStagedSeriesZip(
  meta: StagedSeriesZipMeta,
  zipBuffer: Buffer
): Promise<{
  success: boolean;
  accession: string;
  seriesNumber: string;
  stagedSlices: number;
  totalSlices: number;
  newSlicesInSeries: number;
}> {
  if (!isHotStagingEnabled()) {
    return {
      success: true,
      accession: meta.accessionNumber,
      seriesNumber: meta.seriesNumber || '1',
      stagedSlices: 0,
      totalSlices: meta.totalStudySlices || 0,
      newSlicesInSeries: 0,
    };
  }

  const cleanAcc = sanitize(meta.accessionNumber).toUpperCase();
  const cleanSeriesNum = sanitize(meta.seriesNumber || '1');
  const cleanSeriesDesc = sanitize(meta.seriesDescription || `Series_${cleanSeriesNum}`);

  const caseFolder = path.join(HOT_CASES_DIR, cleanAcc);
  const seriesFolder = path.join(caseFolder, `series-${cleanSeriesNum}_${cleanSeriesDesc}`);
  ensureDir(seriesFolder);

  // 1. Temporary buffer file for zero-latency streaming extraction
  const tmpId = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const tmpZipPath = path.join(os.tmpdir(), `stage_${cleanAcc}_${cleanSeriesNum}_${tmpId}.zip`);

  let extractedCount = 0;

  try {
    await fs.promises.writeFile(tmpZipPath, zipBuffer);
    await extractZip(tmpZipPath, seriesFolder);
    const normalized = await flattenAndNormalizeDcmFiles(seriesFolder);
    extractedCount = normalized.count;
  } finally {
    // ZERO DOUBLE STORAGE: Unlink temporary zip immediately!
    try {
      if (fs.existsSync(tmpZipPath)) {
        await fs.promises.unlink(tmpZipPath);
      }
    } catch {}
  }

  // Count actual unique .dcm slices on disk across all series (prevents double-counting on re-uploads)
  const diskTotals = await countCaseDiskSlicesAndBytes(caseFolder);
  const actualStudySlices = diskTotals.count || extractedCount;
  const actualStudyBytes = diskTotals.totalBytes;

  // 2. Commit atomic metadata update to SQLite
  const nowIso = new Date().toISOString();
  const todayDicom = meta.studyDate ? meta.studyDate.replace(/[^0-9]/g, '').slice(0, 8) : formatDicomToday();

  const [existing] = await db
    .select()
    .from(hotStagedStudies)
    .where(eq(hotStagedStudies.accessionNumber, cleanAcc))
    .limit(1);

  let storageTargetUserId: string | null = existing?.storageTargetUserId || null;
  let isEphemeralVps = Boolean(existing?.isEphemeralVps);
  let pacsNumInstances = 0;
  try {
    const { hospitalPacsStudies } = await import('@/db/schema');
    const [pacs] = await db
      .select({
        storageTargetUserId: hospitalPacsStudies.storageTargetUserId,
        isEphemeralVps: hospitalPacsStudies.isEphemeralVps,
        numInstances: hospitalPacsStudies.numInstances,
      })
      .from(hospitalPacsStudies)
      .where(eq(hospitalPacsStudies.accessionNumber, cleanAcc))
      .limit(1);
    if (pacs) {
      if (!storageTargetUserId && pacs.storageTargetUserId) {
        storageTargetUserId = pacs.storageTargetUserId;
        isEphemeralVps = Boolean(pacs.isEphemeralVps);
      }
      if ((pacs.numInstances || 0) > 1) pacsNumInstances = Number(pacs.numInstances);
    }
  } catch {}

  const updatedStaged = actualStudySlices;
  const targetTotal = Math.max(meta.totalStudySlices || 0, existing?.totalSlices || 0, pacsNumInstances, updatedStaged);

  if (existing) {
    const needsResyncToS3 = existing.isSyncedToS3 && (
      updatedStaged > (existing.s3SyncedSliceCount || 0) ||
      targetTotal > (existing.s3SyncedSliceCount || 0)
    );
    await db
      .update(hotStagedStudies)
      .set({
        sliceCount: updatedStaged,
        totalSlices: targetTotal,
        sizeBytes: actualStudyBytes,
        ...(needsResyncToS3 ? { isSyncedToS3: false } : {}),
        lastSliceStagedAt: nowIso,
        updatedAt: nowIso,
      })
      .where(eq(hotStagedStudies.accessionNumber, cleanAcc));
  } else {
    await db.insert(hotStagedStudies).values({
      accessionNumber: cleanAcc,
      patientName: meta.patientName || 'PATIENT',
      patientId: meta.patientId || '',
      modality: (meta.modality || 'MR').toUpperCase(),
      studyDescription: meta.studyDescription || '',
      studyDate: todayDicom,
      studyTime: meta.studyTime || '',
      studyInstanceUid: meta.studyInstanceUid || '',
      sliceCount: updatedStaged,
      totalSlices: targetTotal,
      sizeBytes: actualStudyBytes,
      isSyncedToS3: false,
      s3SyncedSliceCount: 0,
      storageTargetUserId,
      isEphemeralVps,
      lastSliceStagedAt: nowIso,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  if (targetTotal > 0 && updatedStaged >= targetTotal && (updatedStaged >= 5 || (pacsNumInstances > 0 && updatedStaged >= pacsNumInstances))) {
    try {
      const { updateStudyS3Status } = await import('./hospital-pacs-index.service');
      await updateStudyS3Status(cleanAcc, 'synced', { numInstances: targetTotal, modality: meta.modality });
    } catch {}

    try {
      const { tickArchivalPass } = await import('./hot-case-archiver.service');
      tickArchivalPass().catch(() => {});
    } catch {}
  }

  return {
    success: true,
    accession: cleanAcc,
    seriesNumber: cleanSeriesNum,
    stagedSlices: updatedStaged,
    totalSlices: targetTotal,
    newSlicesInSeries: extractedCount,
  };
}
