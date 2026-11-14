/**
 * Rad Suite — Tier 2 WAN Sandbox Uploader & Zipper Worker
 * Runs as an isolated Node.js child process (PID) dedicated to processing,
 * series-level zipping, VPS hot-staging, and S3 cold archiving.
 * Completely decoupled from Hospital PACS sockets and LAN latency.
 */

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');

process.on('uncaughtException', (err) => console.error('[UPLOADER_WORKER_UNCAUGHT]', err?.message));
process.on('unhandledRejection', (err) => console.error('[UPLOADER_WORKER_REJECTION]', err?.message));

const CONFIG_PATH = path.join(__dirname, 'agent-config.json');

function safeRequire(modPath) {
  try { return require(modPath); } catch { return {}; }
}

const logger = safeRequire('./clinic-logger');
if (logger.patchConsole) logger.patchConsole('UPLOADER');

function loadConfig() {
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      const raw = fs.readFileSync(CONFIG_PATH, 'utf8').replace(/^\uFEFF/, '');
      return JSON.parse(raw);
    }
  } catch (err) {
    console.error('[UPLOADER_WORKER] Error loading config:', err.message);
  }
  return { orthancHttpPort: 18042, radSuiteUrl: 'https://radiology.sehatai.org', clinicNodeToken: 'clinic-secret-token', syncRules: { allowedModalities: ['MR'], bypassKeywords: false, syncMode: 'auto_filtered' } };
}

let isSyncRunning = false;
let syncTimer = null;
let lastSyncResult = null;
let dailyStats = { date: new Date().toISOString().slice(0, 10), casesCount: 0, instancesCount: 0 };

function sendToSupervisor(type, data) {
  if (process.send) {
    try {
      process.send({ type, ...data });
    } catch {}
  }
}

function isSyncAllowedNow(config) {
  if (config.syncPaused) return false;
  const sched = config.syncSchedule;
  if (!sched || !sched.enabled) return true;
  const now = new Date();
  if (sched.allowWeekends === false && (now.getDay() === 0 || now.getDay() === 6)) return false;
  const cur = now.getHours(), start = Number(sched.startHour ?? 20), end = Number(sched.endHour ?? 8);
  return start === end ? true : (start < end ? cur >= start && cur < end : cur >= start || cur < end);
}

function handleInstanceUpload(instanceData) {
  return new Promise((resolve) => {
    const config = loadConfig();
    if (!instanceData.forceSync && !isSyncAllowedNow(config)) return resolve(false);

    const instanceId = instanceData.instanceId;
    if (!instanceId) return resolve(false);

    const orthancPort = config.orthancHttpPort || 18042;
    const uq = safeRequire('./upload-queue');
    const uploader = safeRequire('./s3-uploader');
    if (uq.startSlice) uq.startSlice(instanceData);

    const req = http.get(`http://127.0.0.1:${orthancPort}/instances/${instanceId}/file`, { timeout: 15000 }, (res) => {
      if (res.statusCode !== 200) return resolve(false);
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', async () => {
        const dicomBuf = Buffer.concat(chunks);
        const year = (instanceData.studyDate || '2026').slice(0, 4);
        const month = (instanceData.studyDate || '202610').slice(4, 6);
        const mod = (instanceData.modality || 'MR').toUpperCase();
        const acc = instanceData.accessionNumber || 'NO_ACC';
        const pat = (instanceData.patientName || 'PATIENT').replace(/[^a-zA-Z0-9_-]/g, '_');
        const studyUid = instanceData.studyUid || 'STUDY';
        const sopUid = instanceData.sopUid || instanceId;
        const seriesNum = instanceData.seriesNumber || '1';
        const seriesDesc = (instanceData.seriesDescription || `Series_${seriesNum}`).replace(/[^a-zA-Z0-9_-]/g, '_');
        const instPrefix = instanceData.instanceNumber ? `${String(instanceData.instanceNumber).padStart(4, '0')}_` : '';
        const s3Key = `dicom/${year}/${month}/${mod}/${acc}_${pat}_${studyUid}/series-${seriesNum}_${seriesDesc}/${instPrefix}${sopUid}.dcm`;
        try {
          if (uploader.s3Upload) await uploader.s3Upload(config, s3Key, dicomBuf, 'application/dicom', 3, instanceData);
          dailyStats.instancesCount++;
          if (uq.finishSlice) uq.finishSlice(acc, mod);
          resolve(true);
        } catch (err) {
          console.error(`[S3_UPLOAD_ERR] ${acc}:`, err.message);
          resolve(false);
        }
      });
    });
    req.on('timeout', () => { req.destroy(); resolve(false); });
    req.on('error', () => resolve(false));
  });
}

async function runSandboxSync(filterAccession = null) {
  if (isSyncRunning) return { status: 'already_running' };
  isSyncRunning = true;
  const cfg = loadConfig();

  try {
    const harvester = safeRequire('./pacs-harvester');
    const uq = safeRequire('./upload-queue');
    const isAlreadySynced = uq.isAlreadySynced || (() => false);

    let res = { syncedStudies: 0, uploadedSlices: 0 };
    if (typeof harvester.syncLocalOrthancStudies === 'function') {
      res = await harvester.syncLocalOrthancStudies(
        handleInstanceUpload,
        filterAccession ? () => false : isAlreadySynced,
        cfg.orthancHttpPort || 18042,
        filterAccession
      );
    }

    lastSyncResult = {
      timestamp: new Date().toISOString(),
      filterAccession,
      ...res,
    };

    const activeUpload = uq.getActiveUpload ? uq.getActiveUpload() : null;
    const uploadQueue = uq.getUploadQueue ? uq.getUploadQueue() : [];

    sendToSupervisor('uploader-status', {
      activeUpload,
      uploadQueue,
      lastSyncResult,
      dailyStats,
    });

    return lastSyncResult;
  } catch (err) {
    console.error('[UPLOADER_WORKER] Sync error:', err.message);
    lastSyncResult = { timestamp: new Date().toISOString(), error: err.message };
    return { error: err.message };
  } finally {
    isSyncRunning = false;
  }
}

// Continuous fast check of the sandbox for newly ready studies (every 20s)
function scheduleSandboxWatcher() {
  if (syncTimer) clearInterval(syncTimer);
  syncTimer = setInterval(() => {
    runSandboxSync().catch(() => {});
  }, 20000);
}

// IPC message handler from supervisor
process.on('message', async (msg) => {
  if (!msg || typeof msg !== 'object') return;

  if (msg.cmd === 'sync-now' || msg.cmd === 'batch-upload-s3') {
    const accessions = Array.isArray(msg.accessions) ? msg.accessions : (msg.accession ? [msg.accession] : []);
    let totalSynced = 0;
    let totalSlices = 0;

    if (accessions.length > 0) {
      for (const acc of accessions) {
        const res = await runSandboxSync(acc);
        totalSynced += res.syncedStudies || 0;
        totalSlices += res.uploadedSlices || 0;
      }
    } else {
      const res = await runSandboxSync(null);
      totalSynced = res.syncedStudies || 0;
      totalSlices = res.uploadedSlices || 0;
    }

    sendToSupervisor('action-done', {
      actionId: msg.actionId,
      success: true,
      message: `Batch upload: ${totalSynced} studies (${totalSlices} slices) uploaded to S3.`,
      result: { totalSynced, totalSlices },
    });
  } else if (msg.cmd === 'pause-sync') {
    const cfg = loadConfig();
    cfg.syncPaused = Boolean(msg.paused);
    try { fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2), 'utf8'); } catch {}
    sendToSupervisor('action-done', { actionId: msg.actionId, success: true, message: `Sync ${cfg.syncPaused ? 'paused' : 'resumed'}.` });
  } else if (msg.cmd === 'reload-config') {
    // Config reloaded from disk on next cycle
  }
});

// Broadcast queue updates every 5s if upload is active
setInterval(() => {
  const uq = safeRequire('./upload-queue');
  const activeUpload = uq.getActiveUpload ? uq.getActiveUpload() : null;
  const uploadQueue = uq.getUploadQueue ? uq.getUploadQueue() : [];
  if (activeUpload || (uploadQueue && uploadQueue.length > 0)) {
    sendToSupervisor('uploader-status', { activeUpload, uploadQueue, dailyStats });
  }
}, 5000);

// Initial startup
scheduleSandboxWatcher();
runSandboxSync().catch(() => {});
sendToSupervisor('worker-ready', { worker: 'uploader-worker', pid: process.pid });
