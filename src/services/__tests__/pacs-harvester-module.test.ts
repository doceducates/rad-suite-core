import { describe, it, expect } from 'vitest';
import path from 'path';
import fs from 'fs';
import { getClinicHostFiles } from '../clinic-node-manifest.service';

/**
 * Test Suite: PACS Harvester Edge Module Contracts & Logic
 * Validates the node harvester module that communicates with Orthanc
 * to pull cases from HMIS_PACS without touching any console PCs.
 */

describe('PACS Harvester Module & Edge Contracts', () => {
  const harvesterPath = path.resolve(process.cwd(), 'scripts/clinic-host/pacs-harvester.js');
  const uploaderPath = path.resolve(process.cwd(), 'scripts/clinic-host/s3-uploader.js');
  const agentPath = path.resolve(process.cwd(), 'scripts/clinic-host/clinic-agent.js');
  const bundleRoutePath = path.resolve(process.cwd(), 'src/app/api/clinic-node/bundle/route.ts');

  it('validates scripts exist and are properly modularized under 350 lines', () => {
    expect(fs.existsSync(harvesterPath)).toBe(true);
    expect(fs.existsSync(uploaderPath)).toBe(true);
    expect(fs.existsSync(agentPath)).toBe(true);

    const harvesterLines = fs.readFileSync(harvesterPath, 'utf8').split('\n').length;
    const uploaderLines = fs.readFileSync(uploaderPath, 'utf8').split('\n').length;
    const agentLines = fs.readFileSync(agentPath, 'utf8').split('\n').length;

    expect(harvesterLines).toBeLessThanOrEqual(350);
    expect(uploaderLines).toBeLessThanOrEqual(350);
    expect(agentLines).toBeLessThanOrEqual(350);
  });

  it('verifies zip bundle includes s3-uploader.js, pacs-harvester.js, and storage-actions.js', () => {
    const files = getClinicHostFiles();
    expect(files).toContain('s3-uploader.js');
    expect(files).toContain('pacs-harvester.js');
    expect(files).toContain('pacs-query-helpers.js');
    expect(files).toContain('storage-actions.js');
  });

  it('validates keyword and modality filtering logic', () => {
    const syncRules = {
      allowedModalities: ['MR'],
      descriptionKeywords: ['brain', 'spine', 'ls spine', 'lumbar', 'cervical'],
      syncMode: 'auto_filtered',
    };

    function matchesRules(modality: string, description: string): boolean {
      const mod = modality.toUpperCase();
      if (!syncRules.allowedModalities.map((m) => m.toUpperCase()).includes(mod)) {
        return false;
      }
      if (syncRules.descriptionKeywords.length > 0) {
        const desc = description.toLowerCase();
        return syncRules.descriptionKeywords.some((kw) => desc.includes(kw));
      }
      return true;
    }

    // Should match
    expect(matchesRules('MR', 'MRI LS SPINE WITH CONTRAST')).toBe(true);
    expect(matchesRules('MR', 'BRAIN MRI')).toBe(true);
    expect(matchesRules('MR', 'MRI CERVICAL SPINE')).toBe(true);

    // Should reject non-MR
    expect(matchesRules('CT', 'CT BRAIN')).toBe(false);
    expect(matchesRules('CR', 'XRAY SPINE')).toBe(false);

    // Should reject non-matching keywords
    expect(matchesRules('MR', 'MRI KNEE JOINT')).toBe(false);
    expect(matchesRules('MR', 'MRI ABDOMEN')).toBe(false);
  });

  it('verifies HMIS_PACS query construction uses ModalitiesInStudy tag', () => {
    const helpersPath = path.resolve(process.cwd(), 'scripts/clinic-host/pacs-query-helpers.js');
    const combinedCode = fs.readFileSync(harvesterPath, 'utf8') + fs.readFileSync(helpersPath, 'utf8');
    expect(combinedCode).toContain('ModalitiesInStudy');
    expect(combinedCode).toContain('/modalities/HMIS_PACS/query');
    expect(combinedCode).toContain('/retrieve');
  });

  it('validates matchesSyncRules from pacs-query-helpers directly', () => {
    const { matchesSyncRules } = require(path.resolve(process.cwd(), 'scripts/clinic-host/pacs-query-helpers.js'));
    const rules = {
      allowedModalities: ['MR'],
      descriptionKeywords: ['spine'],
      bypassKeywords: false,
      syncMode: 'auto_filtered',
    };

    // Rejects CT
    expect(matchesSyncRules({ modality: 'CT', studyDescription: 'CT Spine' }, rules)).toBe(false);
    expect(matchesSyncRules({ modality: 'CT', studyDescription: 'CT Chest' }, rules)).toBe(false);

    // Rejects non-spine MR
    expect(matchesSyncRules({ modality: 'MR', studyDescription: 'MRI Knee' }, rules)).toBe(false);
    expect(matchesSyncRules({ modality: 'MR', studyDescription: 'MRI Brain' }, rules)).toBe(false);

    // Accepts MR Spine and shorthand variants
    expect(matchesSyncRules({ modality: 'MR', studyDescription: 'MRI Lumbar Spine' }, rules)).toBe(true);
    expect(matchesSyncRules({ modality: 'MR', studyDescription: 'MRI LS Spine' }, rules)).toBe(true);
    expect(matchesSyncRules({ modality: 'MR', studyDescription: 'MRI Cervical Spine' }, rules)).toBe(true);
    expect(matchesSyncRules({ modality: 'MR', studyDescription: 'MRI Dorsal Spine' }, rules)).toBe(true);

    // bypassKeywords: true accepts all MR
    const bypassRules = { ...rules, bypassKeywords: true };
    expect(matchesSyncRules({ modality: 'MR', studyDescription: 'MRI Knee' }, bypassRules)).toBe(true);
    expect(matchesSyncRules({ modality: 'CT', studyDescription: 'CT Chest' }, bypassRules)).toBe(false);
  });

  it('validates detectStudyModality accurately differentiates CT and MR even when DICOM tags are missing or mislabeled', () => {
    const { detectStudyModality } = require(path.resolve(process.cwd(), 'scripts/clinic-host/pacs-query-helpers.js'));

    // CT descriptions override empty or mislabeled DICOM modality
    expect(detectStudyModality('', 'CT KUB', 'PATIENT')).toBe('CT');
    expect(detectStudyModality('MR', 'CT KUB', 'PATIENT', 'MR')).toBe('CT');
    expect(detectStudyModality('', 'CT Brain Plain', 'PATIENT')).toBe('CT');
    expect(detectStudyModality('', 'HRCT Chest', 'PATIENT')).toBe('CT');
    expect(detectStudyModality('', 'CT STUDY', 'PATIENT')).toBe('CT');

    // MR descriptions override empty or mislabeled DICOM modality
    expect(detectStudyModality('', 'MRI Brain', 'PATIENT')).toBe('MR');
    expect(detectStudyModality('CT', 'MRI L/S Spine', 'PATIENT', 'CT')).toBe('MR');
    expect(detectStudyModality('', 'MRCP', 'PATIENT')).toBe('MR');
    expect(detectStudyModality('', 'MR Study', 'PATIENT')).toBe('MR');

    // Respects explicit DICOM modality when description is generic
    expect(detectStudyModality('CT', 'STUDY', 'PATIENT')).toBe('CT');
    expect(detectStudyModality('MR', 'STUDY', 'PATIENT')).toBe('MR');
    expect(detectStudyModality('MRI', 'DIAGNOSTIC SCAN', 'PATIENT')).toBe('MR');
  });

  it('reloads local-inventory.json from disk when updated externally by another worker process', () => {
    const invMod = require(path.resolve(process.cwd(), 'scripts/clinic-host/local-inventory.js'));
    const invFile = invMod.INVENTORY_PATH || path.resolve(process.cwd(), 'scripts/clinic-host/data/local-inventory.json');
    invMod.saveInventory({ version: '2.0.0', lastUpdated: new Date().toISOString(), studies: {} });

    // Simulate pacs-worker writing downloading state to disk from a separate process
    const externalInv = {
      version: '2.0.0',
      lastUpdated: new Date(Date.now() + 2000).toISOString(),
      lastPoll: { polledAt: '2026-12-09T03:00:00.000Z', scope: 'today', totalFound: 1, newCount: 1 },
      studies: {
        'EXT_ACC_1_MR': {
          id: 'EXT_ACC_1_MR',
          accession: 'EXT_ACC_1',
          modality: 'MR',
          state: 'downloading',
          totalPacsSlices: 80,
          sandboxSlices: 12,
        },
      },
    };
    fs.writeFileSync(invFile, JSON.stringify(externalInv, null, 2), 'utf8');
    // Bump mtime explicitly to avoid same-ms filesystem granularity
    const future = new Date(Date.now() + 5000);
    fs.utimesSync(invFile, future, future);

    const reloaded = invMod.loadInventory();
    expect(reloaded.studies['EXT_ACC_1_MR']?.state).toBe('downloading');
    expect(reloaded.studies['EXT_ACC_1_MR']?.totalPacsSlices).toBe(80);
    expect(reloaded.lastPoll?.polledAt).toBe('2026-12-09T03:00:00.000Z');
  });

  it('blocks syncLocalOrthancStudies from zipping/uploading studies that are downloading, incomplete vs PACS, or unstable', async () => {
    const http = require('http');
    const harvester = require(harvesterPath);
    const invMod = require(path.resolve(process.cwd(), 'scripts/clinic-host/local-inventory.js'));
    const todayDicom = require(path.resolve(process.cwd(), 'scripts/clinic-host/pacs-query-helpers.js')).formatDicomToday();

    invMod.saveInventory({
      version: '2.0.0',
      lastUpdated: new Date().toISOString(),
      studies: {
        'DL_LOCK_1_MR': { id: 'DL_LOCK_1_MR', accession: 'DL_LOCK_1', modality: 'MR', state: 'downloading', totalPacsSlices: 40, sandboxSlices: 40 },
        'INCOMPLETE_2_MR': { id: 'INCOMPLETE_2_MR', accession: 'INCOMPLETE_2', modality: 'MR', state: 'in_sandbox', totalPacsSlices: 80, sandboxSlices: 20 },
        'UNSTABLE_3_MR': { id: 'UNSTABLE_3_MR', accession: 'UNSTABLE_3', modality: 'MR', state: 'in_sandbox', totalPacsSlices: 0, sandboxSlices: 10 },
      },
    });

    let archiveCalls = 0;
    const mockServer = http.createServer((req: any, res: any) => {
      if (req.url?.includes('/archive')) {
        archiveCalls++;
        res.writeHead(500);
        return res.end('Should not archive incomplete/downloading/unstable study');
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (req.url === '/studies?expand') {
        return res.end(JSON.stringify([
          { ID: 'st1', IsStable: true, MainDicomTags: { AccessionNumber: 'DL_LOCK_1', StudyDate: todayDicom, StudyDescription: 'MRI SPINE' }, PatientMainDicomTags: { PatientName: 'P1' }, Series: ['s1'] },
          { ID: 'st2', IsStable: true, MainDicomTags: { AccessionNumber: 'INCOMPLETE_2', StudyDate: todayDicom, StudyDescription: 'MRI SPINE' }, PatientMainDicomTags: { PatientName: 'P2' }, Series: ['s2'] },
          { ID: 'st3', IsStable: false, MainDicomTags: { AccessionNumber: 'UNSTABLE_3', StudyDate: todayDicom, StudyDescription: 'MRI SPINE' }, PatientMainDicomTags: { PatientName: 'P3' }, Series: ['s3'] },
        ]));
      }
      if (req.url === '/jobs?expand') return res.end('[]');
      if (req.url === '/series/s1') return res.end(JSON.stringify({ MainDicomTags: { Modality: 'MR', SeriesNumber: '1' }, Instances: Array(40).fill('inst') }));
      if (req.url === '/series/s2') return res.end(JSON.stringify({ MainDicomTags: { Modality: 'MR', SeriesNumber: '1' }, Instances: Array(20).fill('inst') }));
      if (req.url === '/series/s3') return res.end(JSON.stringify({ MainDicomTags: { Modality: 'MR', SeriesNumber: '1' }, Instances: Array(10).fill('inst') }));
      res.end('{}');
    });

    await new Promise<void>((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
    const port = (mockServer.address() as any).port;
    let uploadCalls = 0;
    try {
      const res = await harvester.syncLocalOrthancStudies(async () => { uploadCalls++; return true; }, () => false, port, null);
      expect(res.syncedStudies).toBe(0);
      expect(res.uploadedSlices).toBe(0);
      expect(uploadCalls).toBe(0);
      expect(archiveCalls).toBe(0);
    } finally {
      mockServer.close();
      invMod.saveInventory({ version: '2.0.0', lastUpdated: new Date().toISOString(), studies: {} });
    }
  });

  it('refuses to mark incomplete PACS downloads as in_sandbox or trigger upload in harvestFromPacs', async () => {
    const http = require('http');
    const harvester = require(harvesterPath);
    const invMod = require(path.resolve(process.cwd(), 'scripts/clinic-host/local-inventory.js'));
    const todayDicom = require(path.resolve(process.cwd(), 'scripts/clinic-host/pacs-query-helpers.js')).formatDicomToday();
    invMod.saveInventory({ version: '2.0.0', lastUpdated: new Date().toISOString(), studies: {} });

    const mockServer = http.createServer((req: any, res: any) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (req.url === '/modalities/HMIS_PACS/query') return res.end(JSON.stringify({ ID: 'q1' }));
      if (req.url === '/queries/q1/answers') return res.end(JSON.stringify([0]));
      if (req.url === '/queries/q1/answers/0/content?simplify') {
        return res.end(JSON.stringify({
          AccessionNumber: 'INC_DL_99', PatientName: 'TEST^INCOMPLETE', PatientID: '123',
          StudyDescription: 'MRI L/S Spine', ModalitiesInStudy: 'MR', StudyDate: todayDicom,
          StudyTime: '120000', StudyInstanceUID: '1.2.3.4', NumberOfStudyRelatedInstances: '50', NumberOfStudyRelatedSeries: '5',
        }));
      }
      if (req.url === '/queries/q1/answers/0/retrieve') return res.end('{}');
      if (req.url === '/studies?expand') {
        return res.end(JSON.stringify([{ ID: 'st_inc', MainDicomTags: { AccessionNumber: 'INC_DL_99' }, Series: ['s_inc'] }]));
      }
      if (req.url === '/series/s_inc') {
        return res.end(JSON.stringify({ Instances: Array(12).fill('inst') })); // Only 12 of 50 arrived!
      }
      res.end('{}');
    });

    await new Promise<void>((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
    const port = (mockServer.address() as any).port;
    let downloadedTriggered = 0;
    try {
      const cfg = {
        nodeId: 'test-node', orthancHttpPort: port, isPrimaryHarvester: true,
        harvestSchedule: { modalities: ['MR'], scope: 'today', bypassKeywords: false, daytimeProtection: { enabled: false } },
        syncRules: { allowedModalities: ['MR'], descriptionKeywords: ['spine'], bypassKeywords: false },
      };
      const res = await harvester.harvestFromPacs(cfg, { onStudyDownloaded: () => { downloadedTriggered++; } }, () => false);
      expect(res.retrieved).toBe(0);
      expect(downloadedTriggered).toBe(0);
      expect(res.details.some((d: any) => d.accession === 'INC_DL_99' && d.status === 'incomplete_pacs_download')).toBe(true);
      expect(invMod.getStudyState('INC_DL_99', 'MR')).toBe('failed');
    } finally {
      mockServer.close();
      invMod.saveInventory({ version: '2.0.0', lastUpdated: new Date().toISOString(), studies: {} });
    }
  }, 15000);
});
