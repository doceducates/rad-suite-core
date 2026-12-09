/**
 * Rad Suite — Tier 1 LAN PACS Harvester Worker
 * Runs as an isolated Node.js child process (PID) dedicated to Hospital PACS DIMSE queries.
 * Completely decoupled from WAN uploads, series zipping, and S3 storage.
 */

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const os = require('os');

process.on('uncaughtException', (err) => console.error('[PACS_WORKER_UNCAUGHT]', err?.message));
process.on('unhandledRejection', (err) => console.error('[PACS_WORKER_REJECTION]', err?.message));

const CONFIG_PATH = path.join(__dirname, 'agent-config.json');

function safeRequire(modPath) {
  try { return require(modPath); } catch { return {}; }
}

const logger = safeRequire('./clinic-logger');
if (logger.patchConsole) logger.patchConsole('PACS_WORKER');

function loadConfig() {
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      const raw = fs.readFileSync(CONFIG_PATH, 'utf8').replace(/^\uFEFF/, '');
      return JSON.parse(raw);
    }
  } catch (err) {
    console.error('[PACS_WORKER] Error loading config:', err.message);
  }
  return { orthancHttpPort: 18042, pacs: { host: '172.29.43.250', port: 8040 }, harvestSchedule: { enabled: true, intervalMinutes: 10, modalities: ['MR'], scope: 'today', bypassKeywords: false } };
}

let isHarvesting = false;
let harvestTimer = null;
let lastHarvestResult = null;
let lastPacsProbe = { connected: false, latencyMs: 0, message: 'Not yet probed' };
let pacsLock = Promise.resolve();
let harvestCooldownUntil = 0;

function runExclusivePacsTask(taskFn) {
  const run = pacsLock.then(() => taskFn());
  pacsLock = run.catch(() => {});
  return run;
}

function sendToSupervisor(type, data) {
  if (process.send) {
    try {
      process.send({ type, ...data });
    } catch {}
  }
}

function probeTcpEndpoint(host, port, label = 'HMIS_PACS', timeoutMs = 4000) {
  const net = require('net');
  const start = Date.now();

  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;

    socket.setTimeout(timeoutMs);
    socket.connect(port, host, () => {
      if (settled) return;
      settled = true;
      const latencyMs = Date.now() - start;
      socket.end();
      setTimeout(() => { try { socket.destroy(); } catch {} }, 50);
      resolve({ connected: true, latencyMs, targetHost: host, targetPort: port, message: `${label} Reachable`, lastChecked: new Date().toISOString() });
    });

    socket.on('error', (err) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve({ connected: false, latencyMs: 0, targetHost: host, targetPort: port, message: err.message, lastChecked: new Date().toISOString() });
    });

    socket.on('timeout', () => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve({ connected: false, latencyMs: 0, targetHost: host, targetPort: port, message: 'Connection timed out', lastChecked: new Date().toISOString() });
    });
  });
}

async function probePacsConnection(config) {
  const host = config.pacs?.host || '172.29.43.250';
  const port = Number(config.pacs?.port || 8040);
  lastPacsProbe = await probeTcpEndpoint(host, port, 'HMIS_PACS', 5000);
  return lastPacsProbe;
}

async function ensureVitreaModality(config) {
  const host = config.vitrea?.host || '192.168.0.151';
  const port = Number(config.vitrea?.port || 3003);
  const aet = config.vitrea?.aet || 'QRSCP';
  const orthancPort = config.orthancHttpPort || 18042;
  const helpers = safeRequire('./pacs-query-helpers');
  if (typeof helpers.orthancHttp !== 'function') return;
  try {
    const mods = await helpers.orthancHttp('GET', '/modalities', null, orthancPort, 3000);
    if (!Array.isArray(mods) || !mods.includes('VITREA')) {
      await helpers.orthancHttp('PUT', '/modalities/VITREA', { AET: aet, Host: host, Port: port, Manufacturer: 'ClearCanvas', AllowGet: true, AllowFind: true, AllowEcho: true }, orthancPort, 3000);
    }
  } catch {}
}

async function probeVitreaFallback(config) {
  if (config.vitrea?.enabled === false) return { connected: false };
  const host = config.vitrea?.host || '192.168.0.151';
  const port = Number(config.vitrea?.port || 3003);
  return probeTcpEndpoint(host, port, 'VITREA', 1500);
}

async function executeHarvest(opts = {}) {
  if (isHarvesting) return { status: 'already_running' };
  const cfg = loadConfig();
  const inCooldown = !opts.force && Date.now() < harvestCooldownUntil;
  isHarvesting = true;

  try {
    await probePacsConnection(cfg);
    sendToSupervisor('pacs-status', { pacsStatus: lastPacsProbe });

    let sourceModality = opts.sourceModality || null;
    if (!sourceModality) {
      if (lastPacsProbe.connected && !inCooldown) {
        sourceModality = 'HMIS_PACS';
      } else {
        const vitreaProbe = await probeVitreaFallback(cfg);
        if (vitreaProbe.connected) {
          sourceModality = 'VITREA';
          await ensureVitreaModality(cfg);
          console.log(`[PACS_WORKER] HMIS_PACS ${inCooldown ? 'in cooldown' : 'unreachable'}; using VITREA fallback (192.168.0.151:3003).`);
        } else if (inCooldown) {
          const remainingMins = Math.ceil((harvestCooldownUntil - Date.now()) / 60000);
          console.log(`[PACS_WORKER] Circuit breaker active. Skipping harvest (${remainingMins}m remaining).`);
          return { status: 'circuit_breaker_active', remainingMins };
        } else {
          console.warn(`[PACS_WORKER] HMIS_PACS unreachable (${lastPacsProbe.message}). Aborting harvest.`);
          return { status: 'pacs_unreachable', error: lastPacsProbe.message };
        }
      }
    } else if (sourceModality === 'VITREA') {
      await ensureVitreaModality(cfg);
    }

    const harvester = safeRequire('./pacs-harvester');
    const inv = safeRequire('./local-inventory');
    const uq = safeRequire('./upload-queue');
    const wifiHopper = safeRequire('./wifi-hopper');

    const modalities = Array.isArray(opts.modalities) && opts.modalities.length > 0
      ? opts.modalities
      : (cfg.harvestSchedule?.modalities || ['MR']);
    const scope = opts.scope || cfg.harvestSchedule?.scope || 'last_2_days';
    const isAlreadySynced = uq.isAlreadySynced || (() => false);

    let res = { totalFound: 0, newFound: 0, retrieved: 0, skipped: 0 };
    if (typeof harvester.harvestFromPacs === 'function') {
      const doHarvest = () => harvester.harvestFromPacs(cfg, {
        modalities,
        scope,
        sourceModality,
        date: opts.date || cfg.harvestSchedule?.customDate,
        bypassKeywords: opts.bypassKeywords !== undefined ? opts.bypassKeywords : cfg.harvestSchedule?.bypassKeywords,
        onStudyDownloaded: (acc) => sendToSupervisor('new-studies-retrieved', { accession: acc }),
      }, isAlreadySynced);

      if (sourceModality === 'HMIS_PACS' && typeof wifiHopper.withWifiHopper === 'function') {
        res = (await wifiHopper.withWifiHopper(cfg, doHarvest)) || res;
      } else {
        res = await doHarvest();
      }
    }

    lastHarvestResult = {
      timestamp: new Date().toISOString(),
      scope,
      modalities,
      sourceModality,
      ...res,
    };

    sendToSupervisor('harvest-result', {
      lastHarvestResult,
      inventorySummary: inv.getSummary ? inv.getSummary() : null,
    });

    // Notify supervisor that new studies were retrieved so uploader worker can be alerted immediately
    if (res.retrieved > 0) {
      sendToSupervisor('new-studies-retrieved', { retrievedCount: res.retrieved });
    }

    return lastHarvestResult;
  } catch (err) {
    console.error('[PACS_WORKER] Harvest error:', err.message);
    if (/0xC000|DIMSE|DicomAssociation|timeout|connection|protocol|500|socket/i.test(err.message)) {
      harvestCooldownUntil = Date.now() + 15 * 60 * 1000;
      console.warn(`[PACS_WORKER] Circuit breaker tripped by PACS error. Cooldown 15m.`);
    }
    lastHarvestResult = { timestamp: new Date().toISOString(), error: err.message };
    sendToSupervisor('harvest-result', { lastHarvestResult });
    return { error: err.message };
  } finally {
    isHarvesting = false;
  }
}

async function fetchSingle(accession, force = true, date = null) {
  const cfg = loadConfig();
  const orthancPort = cfg.orthancHttpPort || 18042;
  const harvester = safeRequire('./pacs-harvester');

  if (typeof harvester.fetchSingleAccession !== 'function') {
    throw new Error('fetchSingleAccession unavailable in pacs-harvester');
  }

  let res;
  const primary = await probePacsConnection(cfg);
  if (primary.connected) {
    try {
      res = await harvester.fetchSingleAccession(accession, orthancPort, force, { date, sourceModality: 'HMIS_PACS' });
    } catch (primaryErr) {
      const vitrea = await probeVitreaFallback(cfg);
      if (!vitrea.connected) throw primaryErr;
      await ensureVitreaModality(cfg);
      res = await harvester.fetchSingleAccession(accession, orthancPort, force, { date, sourceModality: 'VITREA' });
    }
  } else {
    const vitrea = await probeVitreaFallback(cfg);
    if (!vitrea.connected) throw new Error(`HMIS_PACS unreachable (${primary.message}) and VITREA offline`);
    await ensureVitreaModality(cfg);
    res = await harvester.fetchSingleAccession(accession, orthancPort, force, { date, sourceModality: 'VITREA' });
  }
  if (res.success && res.sliceCount > 0) {
    sendToSupervisor('new-studies-retrieved', { accession, sliceCount: res.sliceCount });
  }
  return res;
}

function reconcileTimer() {
  const cfg = loadConfig();
  if (harvestTimer) {
    clearInterval(harvestTimer);
    harvestTimer = null;
  }
  if (!cfg.harvestSchedule?.enabled) return;

  const mins = Math.max(5, Number(cfg.harvestSchedule.intervalMinutes || 10));
  harvestTimer = setInterval(() => {
    runExclusivePacsTask(() => executeHarvest()).catch(() => {});
  }, mins * 60 * 1000);
}

// IPC message handler from supervisor
process.on('message', async (msg) => {
  if (!msg || typeof msg !== 'object') return;

  if (msg.cmd === 'harvest-now') {
    const result = await runExclusivePacsTask(() => executeHarvest(msg.opts || {}));
    sendToSupervisor('action-done', { actionId: msg.actionId, result });
  } else if (msg.cmd === 'fetch-accession') {
    try {
      const res = await runExclusivePacsTask(() => fetchSingle(msg.accession, msg.force ?? true, msg.date));
      sendToSupervisor('action-done', { actionId: msg.actionId, success: true, result: res });
    } catch (err) {
      sendToSupervisor('action-done', { actionId: msg.actionId, success: false, error: err.message });
    }
  } else if (msg.cmd === 'ping-pacs') {
    const probe = await runExclusivePacsTask(() => probePacsConnection(loadConfig()));
    sendToSupervisor('action-done', { actionId: msg.actionId, success: probe.connected, result: probe });
  } else if (msg.cmd === 'reload-config') {
    reconcileTimer();
  }
});

// Broadcast download queue and active downloads every 3s
setInterval(() => {
  const inv = safeRequire('./local-inventory');
  const activeDownload = inv.getActiveDownload ? inv.getActiveDownload() : null;
  const downloadQueue = inv.getDownloadQueue ? inv.getDownloadQueue() : [];
  sendToSupervisor('download-status', { activeDownload, downloadQueue });
}, 3000);

// Periodic lightweight PACS status probe (every 2 minutes, skipped if active harvest)
setInterval(async () => {
  if (isHarvesting) return;
  const cfg = loadConfig();
  await probePacsConnection(cfg);
  sendToSupervisor('pacs-status', { pacsStatus: lastPacsProbe });
}, 120000);

// Initial startup
reconcileTimer();
executeHarvest().catch(() => {});
sendToSupervisor('worker-ready', { worker: 'pacs-worker', pid: process.pid });
