/**
 * Layer 1 (Transport): Batch Local DICOM Folder Ingestion & My Cases Staging Endpoint
 * POST /api/cases/ingest-folder
 */

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { eq, sql } from 'drizzle-orm';
import { withAuth } from '@/lib/api-handler';
import { db } from '@/db';
import { patients, studies, reports } from '@/db/schema';
import { inferBodyPart } from '@/services/patient-management.service';

const execFileAsync = promisify(execFile);
const PYTHON_BIN = process.env.RADSUITE_PYTHON_BIN || 'python';
const DICOM_WORKER = path.join(process.cwd(), 'python', 'dicom_harness_worker.py');

const IngestFolderSchema = z.object({
  baseDir: z.string().min(1).default('C:/Users/muham/Downloads/cases/My_Cases'),
  dryRun: z.boolean().optional().default(false),
});

export const POST = withAuth(
  async (req: NextRequest, { user }) => {
    const body = await req.json().catch(() => ({}));
    const parsed = IngestFolderSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.errors[0].message }, { status: 400 });
    }

    const { baseDir, dryRun } = parsed.data;
    if (!fs.existsSync(baseDir)) {
      return NextResponse.json({ success: false, error: `Directory not found: ${baseDir}` }, { status: 404 });
    }

    const subdirs = fs
      .readdirSync(baseDir)
      .map((name) => path.join(baseDir, name))
      .filter((full) => fs.statSync(full).isDirectory());

    const results: Array<Record<string, any>> = [];
    const now = new Date();
    const tenantId = (user as any)?.tenantId || 'tnt_lgh';

    for (const folder of subdirs) {
      try {
        const { stdout } = await execFileAsync(PYTHON_BIN, [DICOM_WORKER, 'extract_meta', '--folder', folder], {
          timeout: 30000,
        });
        const meta = JSON.parse(stdout.trim());
        if (!meta.ok) {
          results.push({ folder: path.basename(folder), skipped: true, reason: meta.error });
          continue;
        }

        if (dryRun) {
          results.push({ folder: path.basename(folder), dryRun: true, ...meta });
          continue;
        }

        const cleanMrn = String(meta.mrNumber || '').replace(/-/g, '');
        let [patient] = await db
          .select()
          .from(patients)
          .where(sql`REPLACE(${patients.mrNumber}, '-', '') = ${cleanMrn}`)
          .limit(1);

        if (!patient) {
          const pid = crypto.randomUUID();
          await db.insert(patients).values({
            id: pid,
            mrNumber: meta.mrNumber,
            fullName: meta.patientName || path.basename(folder),
            dob: '1980-01-01',
            age: meta.age,
            dicomAge: meta.age,
            ageSource: 'dicom',
            gender: meta.gender,
            tenantId,
            createdAt: now,
            updatedAt: now,
          } as any);
          patient = { id: pid } as any;
        }

        let [study] = await db
          .select()
          .from(studies)
          .where(eq(studies.accessionNumber, meta.accessionNumber))
          .limit(1);

        if (!study) {
          const sid = crypto.randomUUID();
          const mod = meta.modality === 'MR' ? 'MRI' : meta.modality;
          await db.insert(studies).values({
            id: sid,
            patientId: patient.id,
            accessionNumber: meta.accessionNumber,
            modality: mod,
            scanType: meta.studyDescription || `${mod} Examination`,
            bodyPart: inferBodyPart(meta.studyDescription, mod),
            priority: 'routine',
            status: 'in_progress',
            dicomSeriesUid: meta.studyInstanceUid,
            numInstances: meta.numInstances,
            assignedRadiologistId: user.id,
            claimedAt: now,
            isManual: meta.hadEmptyAccession ? 1 : 0,
            tenantId,
            createdAt: now,
            updatedAt: now,
          } as any);
          study = { id: sid } as any;
        } else {
          await db
            .update(studies)
            .set({ assignedRadiologistId: user.id, claimedAt: now, status: 'in_progress', updatedAt: now } as any)
            .where(eq(studies.id, study.id));
        }

        const [existingRep] = await db.select().from(reports).where(eq(reports.studyId, study.id)).limit(1);
        if (!existingRep) {
          await db.insert(reports).values({
            id: `rep_${crypto.randomUUID()}`,
            studyId: study.id,
            patientId: patient.id,
            status: 'preliminary',
            findings: '',
            impression: '',
            authorId: user.id,
            pgrAuthorId: user.id,
            tenantId,
            createdAt: now,
            updatedAt: now,
          } as any);
        }

        results.push({
          folder: path.basename(folder),
          accessionNumber: meta.accessionNumber,
          patientName: meta.patientName,
          studyId: study.id,
          hadEmptyAccession: meta.hadEmptyAccession,
        });
      } catch (err: any) {
        results.push({ folder: path.basename(folder), error: err?.message || 'Ingestion failed' });
      }
    }

    return NextResponse.json({ success: true, count: results.length, cases: results });
  },
  {
    roles: ['admin', 'radiologist', 'resident'],
    audit: { action: 'INGEST_LOCAL_FOLDER', entityType: 'Study' },
  }
);
