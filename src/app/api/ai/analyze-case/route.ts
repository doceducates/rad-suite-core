// Layer 1 (Transport): MedGemma 2 + MONAI/SpineNet Scan Analysis Controller
import fs from 'fs';
import path from 'path';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { withAuth } from '@/lib/api-handler';
import { getScanAnalysisTempRoot, runScanAiAnalysis } from '@/services/ai-scan-analysis.service';

const AnalyzeCaseSchema = z.object({
  accessionNumber: z.string().optional(),
  localCaseId: z.string().optional(),
  modality: z.string().optional(),
  patientAge: z.union([z.string(), z.number()]).transform((v) => (v !== '' && !isNaN(Number(v)) ? Number(v) : null)).nullable().optional(),
  clinicalHistory: z.string().optional(),
  region: z.enum(['spine', 'brain', 'body_ct']).default('spine'),
  useQuantModel: z.boolean().default(true),
  visualThink: z.boolean().default(true),
  blindMode: z.boolean().default(true),
});

export const POST = withAuth(
  async (req: NextRequest, { user }) => {
    const body = await req.json();
    const parsed = AnalyzeCaseSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.errors[0].message }, { status: 400 });
    }

    const result = await runScanAiAnalysis({
      ...parsed.data,
      mcpContext: {
        userId: user.id,
        userName: user.name,
        userRole: user.role,
        tenantId: user.tenantId || 'tnt_lgh',
        scopes: ['*'],
        allowedTools: ['*'],
        isReadOnly: true,
      },
    });

    return NextResponse.json({ success: result.ok, ...result }, { status: result.ok ? 200 : 422 });
  },
  {
    roles: ['admin', 'radiologist', 'consultant', 'resident', 'pgr'],
    audit: { action: 'ai_scan_analysis', entityType: 'Study' },
  }
);

export const GET = withAuth(
  async (req: NextRequest) => {
    const { searchParams } = new URL(req.url);
    const runId = (searchParams.get('runId') || '').replace(/[^a-zA-Z0-9_-]/g, '');
    const image = path.basename(searchParams.get('image') || '');
    if (!runId || !image || !image.endsWith('.png')) {
      return NextResponse.json({ error: 'Invalid image request' }, { status: 400 });
    }

    const targetPath = path.join(getScanAnalysisTempRoot(), runId, image);
    const rootResolved = path.resolve(getScanAnalysisTempRoot());
    if (!path.resolve(targetPath).startsWith(rootResolved) || !fs.existsSync(targetPath)) {
      return NextResponse.json({ error: 'Image not found' }, { status: 404 });
    }

    const buf = fs.readFileSync(targetPath);
    return new NextResponse(buf, {
      status: 200,
      headers: { 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=3600' },
    });
  },
  { roles: ['admin', 'radiologist', 'consultant', 'resident', 'pgr'] }
);
