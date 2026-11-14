import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import { getClinicHostFiles, getClinicScriptManifest } from '../clinic-node-manifest.service';
import { handshakeClinicNode } from '../clinic-node-registration.service';
import { resetClinicNodeState, getAllClinicNodes } from '../clinic-node.service';

describe('Clinic Node Bundle Integrity & Zero-Config Auto-Registration', () => {
  beforeEach(() => {
    resetClinicNodeState();
  });

  describe('Dynamic Script Bundle Completeness', () => {
    it('discovers all required companion scripts without missing files', () => {
      const files = getClinicHostFiles();
      expect(files.length).toBeGreaterThan(15);

      const requiredFiles = [
        'clinic-agent.js',
        'clinic-watchdog.js',
        'clinic-logger.js',
        'wifi-hopper.js',
        'clinic-handshake-client.js',
        'pacs-worker.js',
        'uploader-worker.js',
        'pacs-harvester.js',
        'pacs-query-helpers.js',
        's3-uploader.js',
        'upload-queue.js',
        'local-inventory.js',
        'system-metrics.js',
        'diagnostics.js',
        'admin-actions.js',
        'storage-actions.js',
        'install-sandbox.ps1',
        'install.bat',
        'agent-config.json',
        'orthanc.json',
        'orthanc_sync.lua',
      ];

      for (const reqFile of requiredFiles) {
        expect(files, `Missing required edge file: ${reqFile}`).toContain(reqFile);
      }
    });

    it('verifies all .js companion scripts have clean syntax and parse cleanly', () => {
      const baseDir = path.join(process.cwd(), 'scripts', 'clinic-host');
      const files = getClinicHostFiles().filter((f) => f.endsWith('.js'));

      for (const file of files) {
        const filePath = path.join(baseDir, file);
        const code = fs.readFileSync(filePath, 'utf8');
        const cleanCode = code.replace(/^#!.*\r?\n/, '');

        // Check for basic JS syntax errors via Function constructor check
        expect(() => {
          new Function('require', 'module', 'exports', '__dirname', '__filename', cleanCode);
        }, `Syntax error detected in ${file}`).not.toThrow();
      }
    });

    it('computes deterministic manifest with SHA256 hashes for all edge scripts', () => {
      const manifest = getClinicScriptManifest();
      expect(manifest.version).toBeDefined();
      expect(manifest.version.length).toBe(16);
      expect(Object.keys(manifest.files).length).toBeGreaterThan(15);

      expect(manifest.files['clinic-agent.js']).toBeDefined();
      expect(manifest.files['clinic-logger.js']).toBeDefined();
      expect(manifest.files['wifi-hopper.js']).toBeDefined();
    });
  });

  describe('Zero-Config Edge Node Auto-Registration & Handshake Protocol', () => {
    it('provisions first connecting node as primary harvester with partition 0', async () => {
      const result = await handshakeClinicNode({
        hostname: 'DESKTOP-1LDU8L1',
        lanIp: '172.29.40.103',
        macAddresses: ['aa:bb:cc:dd:ee:01'],
        platform: 'win32',
      });

      expect(result.success).toBe(true);
      expect(result.registered).toBe(true);
      expect(result.nodeId).toBe('node-desktop-1ldu8l1');
      expect(result.name).toBe('DESKTOP-1LDU8L1');
      expect(result.role).toBe('primary');
      expect(result.isPrimaryHarvester).toBe(true);
      expect(result.partition).toBe(0);

      // Invariant: bypassKeywords is strictly false, modality is MR only
      expect(result.syncRules.bypassKeywords).toBe(false);
      expect(result.syncRules.allowedModalities).toEqual(['MR']);
      expect(result.harvestSchedule.bypassKeywords).toBe(false);
      expect(result.pacs.host).toBe('172.29.43.250');
      expect(result.pacs.port).toBe(8040);
    });

    it('provisions subsequent connecting node as secondary console with partition 1 to prevent bandwidth competition', async () => {
      // First node (Primary)
      await handshakeClinicNode({
        hostname: 'DESKTOP-PRIMARY',
        lanIp: '172.29.40.103',
      });

      // Second node (Secondary Console on same LAN)
      const secondResult = await handshakeClinicNode({
        hostname: 'DESKTOP-B488C9K',
        lanIp: '172.29.40.105',
        macAddresses: ['aa:bb:cc:dd:ee:02'],
      });

      expect(secondResult.success).toBe(true);
      expect(secondResult.nodeId).toBe('node-desktop-b488c9k');
      expect(secondResult.role).toBe('secondary_console');
      expect(secondResult.isPrimaryHarvester).toBe(false);
      expect(secondResult.partition).toBe(1);

      // Verify node exists in registry
      const allNodes = getAllClinicNodes();
      expect(allNodes.map((n) => n.nodeId)).toContain('node-desktop-b488c9k');
      expect(allNodes.map((n) => n.nodeId)).toContain('node-desktop-primary');
    });

    it('resolves hostname collisions cleanly without overwriting different machines', async () => {
      const res1 = await handshakeClinicNode({
        hostname: 'CLINIC-PC',
        lanIp: '172.29.40.101',
      });
      expect(res1.nodeId).toBe('node-clinic-pc');

      const res2 = await handshakeClinicNode({
        requestedNodeId: 'node-clinic-pc-secondary',
        hostname: 'CLINIC-PC-2',
        lanIp: '172.29.40.102',
      });
      expect(res2.nodeId).toBe('node-clinic-pc-secondary');
    });
  });
});
