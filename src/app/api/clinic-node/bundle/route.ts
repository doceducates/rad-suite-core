import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import { getClinicNodeStatus } from '@/services/clinic-node.service';
import { withAuth } from '@/lib/api-handler';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const archiverModule = require('archiver');
import { PassThrough } from 'stream';

function createZipArchive(options: any = { zlib: { level: 9 } }) {
  if (typeof archiverModule === 'function') {
    return archiverModule('zip', options);
  }
  if (archiverModule.ZipArchive) {
    return new archiverModule.ZipArchive(options);
  }
  if (archiverModule.Archiver) {
    return new archiverModule.Archiver('zip', options);
  }
  if (archiverModule.default && typeof archiverModule.default === 'function') {
    return archiverModule.default('zip', options);
  }
  throw new Error('Unsupported archiver module structure');
}

export const GET = withAuth(
  async (req: NextRequest) => {
    try {
      const scriptsDir = path.join(process.cwd(), 'scripts', 'clinic-host');
      if (!fs.existsSync(scriptsDir)) {
        return NextResponse.json({ success: false, error: 'Clinic scripts directory not found' }, { status: 404 });
      }

      const archive = createZipArchive({ zlib: { level: 1 } });
      const passThrough = new PassThrough();

      archive.pipe(passThrough);

      // List of files to include in bundle
      const filesToBundle = [
        'install.bat',
        'uninstall.bat',
      'install-sandbox.ps1',
      'clinic-agent.js',
      'pacs-worker.js',
      'uploader-worker.js',
      'clinic-watchdog.js',
      's3-uploader.js',
      'upload-queue.js',
      'pacs-harvester.js',
      'pacs-query-helpers.js',
      'sync-case-slices.js',
      'local-inventory.js',
      'system-metrics.js',
      'diagnostics.js',
      'admin-actions.js',
      'storage-actions.js',
      'update-node.ps1',
      'setup-network-isolation.ps1',
      'agent-config.json',
      'orthanc.json',
      'orthanc_sync.lua',
      'README-SETUP.txt',
      'Orthanc.exe',
      'nssm.exe',
    ];

    const url = new URL(req.url);
    const targetNodeId = url.searchParams.get('nodeId') || undefined;

    for (const f of filesToBundle) {
      const fullPath = path.join(scriptsDir, f);
      if (fs.existsSync(fullPath)) {
        if (f === 'agent-config.json') {
          try {
            const rawConfig = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
            if (targetNodeId) {
              rawConfig.nodeId = targetNodeId;
              try {
                const nodeStatus = getClinicNodeStatus(targetNodeId);
                if (nodeStatus) {
                  if (nodeStatus.syncRules) {
                    rawConfig.syncRules = { ...rawConfig.syncRules, ...nodeStatus.syncRules };
                  }
                  if (nodeStatus.harvestSchedule) {
                    rawConfig.harvestSchedule = { ...rawConfig.harvestSchedule, ...nodeStatus.harvestSchedule };
                  }
                  if (nodeStatus.name) rawConfig.name = nodeStatus.name;
                  if (nodeStatus.hostname) rawConfig.primaryHostname = nodeStatus.hostname;
                }
              } catch {}
            } else {
              rawConfig.nodeId = 'auto';
              rawConfig.name = 'auto';
              rawConfig.primaryHostname = '';
            }
            archive.append(JSON.stringify(rawConfig, null, 2), { name: f });
            continue;
          } catch {}
        }
        archive.file(fullPath, { name: f });
      }
    }

    // Finalize the archive
    archive.finalize();

    // Stream the zip back as an attachment
    const chunks: Uint8Array[] = [];
    passThrough.on('data', (chunk) => chunks.push(chunk));

    await new Promise((resolve, reject) => {
      passThrough.on('end', resolve);
      passThrough.on('error', reject);
      archive.on('error', reject);
    });

    const fullBuffer = Buffer.concat(chunks);
    const zipFileName = targetNodeId ? `clinic-node-${targetNodeId}.zip` : 'clinic-node-package.zip';

    return new Response(fullBuffer, {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${zipFileName}"`,
        'Content-Length': String(fullBuffer.length),
        'Cache-Control': 'no-cache',
      },
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message || 'Bundle packaging failed' }, { status: 500 });
  }
},
{
  roles: ['admin'],
  audit: {
    action: 'download_clinic_node_bundle',
    entityType: 'ClinicNode',
    details: 'Downloaded full clinic node scripts and agent bundle archive',
  },
}
);
