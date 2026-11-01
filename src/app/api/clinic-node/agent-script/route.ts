import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

export const ALLOWED_CLINIC_FILES = [
  'clinic-agent.js',
  'pacs-worker.js',
  'uploader-worker.js',
  'clinic-watchdog.js',
  'local-inventory.js',
  'install-sandbox.ps1',
  'update-node.ps1',
  'uninstall.bat',
  'admin-actions.js',
  'diagnostics.js',
  'upload-queue.js',
  's3-uploader.js',
  'pacs-harvester.js',
  'pacs-query-helpers.js',
  'system-metrics.js',
  'storage-actions.js',
  'orthanc_sync.lua',
  'agent-config.json',
  'orthanc.json',
  'sync-case-slices.js',
];

export function getClinicScriptManifest(): { version: string; files: Record<string, string> } {
  const baseDir = path.join(process.cwd(), 'scripts', 'clinic-host');
  const fileHashes: Record<string, string> = {};
  const hashCollector = crypto.createHash('sha256');

  for (const f of ALLOWED_CLINIC_FILES) {
    const fPath = path.join(baseDir, f);
    if (fs.existsSync(fPath)) {
      const content = fs.readFileSync(fPath);
      const fileHash = crypto.createHash('sha256').update(content).digest('hex').slice(0, 16);
      fileHashes[f] = fileHash;
      hashCollector.update(`${f}:${fileHash}`);
    }
  }

  const compositeVersion = hashCollector.digest('hex').slice(0, 16);
  return { version: compositeVersion, files: fileHashes };
}

export async function GET(req: NextRequest) {
  try {
    const authHeader = req.headers.get('authorization') || '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    const expectedSecret = process.env.CLINIC_NODE_SECRET || 'clinic-secret-token';

    if (token !== expectedSecret && req.headers.get('x-clinic-token') !== expectedSecret) {
      const cookie = req.cookies.get('rad_session')?.value;
      if (!cookie && process.env.NODE_ENV === 'production') {
        return NextResponse.json({ success: false, error: 'Unauthorized clinic token' }, { status: 401 });
      }
    }

    const isManifest = req.nextUrl.searchParams.get('action') === 'manifest' || req.nextUrl.searchParams.get('manifest') === 'true';
    if (isManifest) {
      return NextResponse.json({ success: true, ...getClinicScriptManifest() });
    }

    const requestedFile = req.nextUrl.searchParams.get('file') || 'clinic-agent.js';
    if (!ALLOWED_CLINIC_FILES.includes(requestedFile)) {
      return NextResponse.json({ success: false, error: 'Forbidden file requested' }, { status: 403 });
    }

    const scriptPath = path.join(process.cwd(), 'scripts', 'clinic-host', requestedFile);
    if (!fs.existsSync(scriptPath)) {
      return NextResponse.json({ success: false, error: 'Script not found on server' }, { status: 404 });
    }

    const code = fs.readFileSync(scriptPath, 'utf8');
    return new NextResponse(code, {
      status: 200,
      headers: {
        'Content-Type': 'text/javascript; charset=utf-8',
        'Cache-Control': 'no-cache, no-store, must-revalidate',
      },
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message || 'Server error' }, { status: 500 });
  }
}
