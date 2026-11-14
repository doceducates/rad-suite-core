/**
 * Clinic Node Manifest Service (<60 lines).
 * Computes composite version hashes and file manifests for Clinic Node scripts.
 */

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
  'wifi-hopper.js',
  'clinic-logger.js',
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
