/**
 * Clinic Node Process Supervisor & Telemetry Heartbeat Coordinator
 * Runs on Clinic PC in Windows Session 0 (LocalSystem / NSSM Service: RadSuiteEdgeAgent).
 * Supervises two decoupled, isolated child worker processes:
 * 1. pacs-worker.js (Tier 1: LAN PACS Harvester)
 * 2. uploader-worker.js (Tier 2: WAN Sandbox Uploader & Zipper)
 *
 * CRITICAL ANTI-LOCKOUT INVARIANT (AGENTS.md Rule 11):
 * - Inline `exec:` and `selfHealScripts()` run with zero external dependencies.
 */

const http = require('http'), https = require('https'), fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto'), { exec, fork } = require('child_process');

process.on('uncaughtException', (e) => console.error('[SUPERVISOR_UNCAUGHT]', e?.message))
  .on('unhandledRejection', (e) => console.error('[SUPERVISOR_REJECTION]', e?.message));

function safeRequire(modPath) {
  try { delete require.cache[require.resolve(modPath)]; return require(modPath); } catch { return {}; }
}

const logger = safeRequire('./clinic-logger');
if (logger.patchConsole) logger.patchConsole('SUPERVISOR');
if (logger.pruneLogs) { logger.pruneLogs(3); setInterval(() => logger.pruneLogs(3), 3600000); }

const PORT = process.env.PORT || 3005;
const HOST = '127.0.0.1';
const CONFIG_PATH = path.join(__dirname, 'agent-config.json');

let lastCommandOutput = null, lastDiagnostics = null, currentScriptVersion = null, pacsWorker = null, uploaderWorker = null;
let sharedPacsStatus = { connected: false, message: 'Starting pacs-worker...' };
let sharedActiveDownload = null, sharedDownloadQueue = [], sharedActiveUpload = null, sharedUploadQueue = [];
let sharedDailyStats = { date: new Date().toISOString().slice(0, 10), casesCount: 0, instancesCount: 0 };
const actionCallbacks = new Map();

function saveConfig(cfg) {
  try { fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2), 'utf8'); } catch {}
}

function loadConfig() {
  let cfg = null;
  try { if (fs.existsSync(CONFIG_PATH)) cfg = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8').replace(/^\uFEFF/, '')); }
  catch (e) { console.error('[SUPERVISOR] Failed reading config:', e.message); }
  if (!cfg) {
    cfg = {
      nodeId: 'auto', name: 'auto', primaryHostname: '', radSuiteUrl: process.env.RADSUITE_URL || 'https://radiology.sehatai.org',
      clinicNodeToken: process.env.CLINIC_NODE_TOKEN || 'clinic-secret-token', orthancHttpPort: 18042,
      pacs: { host: '172.29.43.250', port: 8040 }, s3: { endpoint: 'https://s3.sehatai.org', region: 'us-east-1', bucket: 'rad-suite' },
      syncRules: { allowedModalities: ['MR'], bypassKeywords: false, syncMode: 'auto_filtered', descriptionKeywords: ['spine', 'cervical', 'dorsal', 'thoracic', 'lumbar', 'lumbosacral', 'ls', 'lss', 'cs', 'css', 'ds', 'dss', 'dl'] },
      harvestSchedule: { enabled: true, intervalMinutes: 10, concurrency: 1, modalities: ['MR'], scope: 'today', bypassKeywords: false },
    };
  }
  const host = (os.hostname() || 'pc').toUpperCase().trim(), autoId = `node-${host.toLowerCase().replace(/[^a-z0-9_-]/g, '-')}`;
  let needsSave = false;
  if (!cfg.nodeId || cfg.nodeId === 'auto' || cfg.nodeId === 'clinic-pc-primary') { cfg.nodeId = autoId; needsSave = true; }
  if (!cfg.name || cfg.name === 'auto' || cfg.name === 'Primary Workstation') { cfg.name = host; needsSave = true; }
  if (cfg.primaryHostname !== host) { cfg.primaryHostname = host; needsSave = true; }
  if (needsSave) saveConfig(cfg);
  return cfg;
}

function fetchUrlText(url, token) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const client = parsed.protocol === 'https:' ? https : http;
    const req = client.get(parsed, { headers: { Authorization: `Bearer ${token}`, 'x-clinic-token': token }, timeout: 12000 }, (res) => {
      if (res.statusCode !== 200) return reject(new Error(`HTTP ${res.statusCode}`));
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => resolve(body));
    });
    req.on('error', reject);
  });
}

async function selfHealScripts(config) {
  const baseUrl = (config.radSuiteUrl || 'https://radiology.sehatai.org').replace(/\/+$/, '');
  const files = ['clinic-agent.js', 'pacs-worker.js', 'uploader-worker.js', 'local-inventory.js', 'storage-actions.js', 'pacs-harvester.js', 'pacs-query-helpers.js', 'upload-queue.js', 's3-uploader.js', 'diagnostics.js', 'system-metrics.js', 'admin-actions.js', 'clinic-watchdog.js', 'wifi-hopper.js', 'clinic-logger.js'];
  const healed = [];
  for (const f of files) {
    try {
      const code = await fetchUrlText(`${baseUrl}/api/clinic-node/agent-script?file=${f}`, config.clinicNodeToken);
      if (code && code.length > 50) { fs.writeFileSync(path.join(__dirname, f), code, 'utf8'); healed.push(f); }
    } catch {}
  }
  return healed;
}
// Worker Supervisors
function startPacsWorker() {
  const script = path.join(__dirname, 'pacs-worker.js');
  if (!fs.existsSync(script)) return;

  pacsWorker = fork(script, [], { windowsHide: true });
  pacsWorker.on('message', (msg) => {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'pacs-status') sharedPacsStatus = msg.pacsStatus || sharedPacsStatus;
    if (msg.type === 'download-status') {
      sharedActiveDownload = msg.activeDownload || null;
      sharedDownloadQueue = msg.downloadQueue || [];
    }
    if (msg.type === 'new-studies-retrieved') {
      if (uploaderWorker && uploaderWorker.connected) {
        uploaderWorker.send({ cmd: 'sync-now', accession: msg.accession });
      }
    }
    if (msg.type === 'action-done' && msg.actionId && actionCallbacks.has(msg.actionId)) {
      actionCallbacks.get(msg.actionId)(msg);
      actionCallbacks.delete(msg.actionId);
    }
  });

  pacsWorker.on('exit', (code) => {
    console.warn(`[SUPERVISOR] pacs-worker exited (${code}). Respawning in 3s...`);
    pacsWorker = null;
    setTimeout(startPacsWorker, 3000);
  });
}

function callWorker(worker, msg, timeoutMs = 120000) {
  return new Promise((resolve) => {
    if (!worker || !worker.connected) return resolve({ success: false, error: 'Worker offline' });
    const actionId = `act_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const timer = setTimeout(() => { actionCallbacks.delete(actionId); resolve({ success: false, error: 'Worker timeout' }); }, timeoutMs);
    actionCallbacks.set(actionId, (res) => { clearTimeout(timer); resolve(res); });
    worker.send({ ...msg, actionId });
  });
}
function startUploaderWorker() {
  const script = path.join(__dirname, 'uploader-worker.js');
  if (!fs.existsSync(script)) return;

  uploaderWorker = fork(script, [], { windowsHide: true });
  uploaderWorker.on('message', (msg) => {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'uploader-status') {
      sharedActiveUpload = msg.activeUpload !== undefined ? msg.activeUpload : sharedActiveUpload;
      sharedUploadQueue = msg.uploadQueue || sharedUploadQueue;
      sharedDailyStats = msg.dailyStats || sharedDailyStats;
    }
    if (msg.type === 'action-done' && msg.actionId && actionCallbacks.has(msg.actionId)) {
      actionCallbacks.get(msg.actionId)(msg);
      actionCallbacks.delete(msg.actionId);
    }
  });

  uploaderWorker.on('exit', (code) => {
    console.warn(`[SUPERVISOR] uploader-worker exited (${code}). Respawning in 3s...`);
    uploaderWorker = null;
    setTimeout(startUploaderWorker, 3000);
  });
}

async function sendHeartbeat() {
  const config = loadConfig();
  const metrics = safeRequire('./system-metrics');
  const inv = safeRequire('./local-inventory');
  const uq = safeRequire('./upload-queue');

  const sortRecent = (a, b) => ((b.studyDate || '').replace(/[^0-9]/g, '').localeCompare((a.studyDate || '').replace(/[^0-9]/g, '')) || (b.studyTime || '').localeCompare(a.studyTime || ''));
  const syncedList = (uq.loadSyncedStudies ? uq.loadSyncedStudies() : []).sort(sortRecent);
  const allowedMods = (config.syncRules?.allowedModalities || ['MR']).map((m) => m.toUpperCase());
  const allStudies = inv.getAllStudies ? inv.getAllStudies() : [];
  const localStudies = allStudies.filter((s) => allowedMods.includes((s.modality || 'MR').toUpperCase())).sort(sortRecent);
  const inventorySummary = inv.getSummary ? inv.getSummary() : null;
  let disk = { totalGb: 500, usedGb: 100, freeGb: 400, usedPercent: 20, maxStorageSizeGb: config.maxStorageSizeGb || 100 };
  if (metrics.getDiskUsage) {
    try {
      const live = await metrics.getDiskUsage();
      if (live && live.totalGb !== undefined) {
        disk = { ...live, maxStorageSizeGb: config.maxStorageSizeGb || 100 };
      }
    } catch {}
  }

  const rawRules = config.syncRules || {};
  const syncRules = {
    allowedModalities: Array.isArray(rawRules.allowedModalities) ? rawRules.allowedModalities : ['MR'],
    descriptionKeywords: Array.isArray(rawRules.descriptionKeywords) ? rawRules.descriptionKeywords : [],
    bypassKeywords: Boolean(rawRules.bypassKeywords), syncMode: rawRules.syncMode || 'auto_filtered',
  };

  const payload = JSON.stringify({
    nodeId: config.nodeId || 'clinic-pc-primary',
    name: config.name || 'Primary Workstation',
    hostname: (os.hostname() || '').trim(),
    lanIp: (metrics.getLanIp ? metrics.getLanIp() : '127.0.0.1'),
    token: config.clinicNodeToken,
    status: 'running',
    disk,
    casesToday: sharedDailyStats.casesCount || 0,
    instancesToday: sharedDailyStats.instancesCount || 0,
    activeDownload: sharedActiveDownload, downloadQueue: sharedDownloadQueue,
    activeUpload: sharedActiveUpload, uploadQueue: sharedUploadQueue,
    inventorySummary,
    localStudies: localStudies.slice(0, 150),
    syncedStudies: syncedList.slice(0, 50),
    studiesHash: crypto.createHash('md5').update(JSON.stringify([localStudies.slice(0, 150), syncedList.slice(0, 50), sharedActiveUpload, sharedActiveDownload])).digest('hex'),
    pacsStatus: sharedPacsStatus,
    s3Status: { connected: true, endpoint: config.s3.endpoint, bucket: config.s3.bucket },
    syncRules,
    syncPaused: Boolean(config.syncPaused),
    schedule: config.syncSchedule || null, harvestSchedule: config.harvestSchedule || null,
    stallWatchdog: config.stallWatchdog || null, peerCooperation: config.peerCooperation || null,
    diagnostics: lastDiagnostics, compression: config.compression || { enabled: true, method: 'jpeg2000_lossless' },
    scriptVersion: currentScriptVersion || '2.5.0', lastCommandOutput, timestamp: new Date().toISOString(),
  });

  return new Promise((resolve) => {
    const parsedUrl = new URL(`${config.radSuiteUrl.replace(/\/+$/, '')}/api/clinic-node/heartbeat`);
    const client = parsedUrl.protocol === 'https:' ? https : http;
    const req = client.request(parsedUrl, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.clinicNodeToken}` }, timeout: 8000 }, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', async () => {
        try {
          const resp = JSON.parse(data);
          if (resp.inFlightStudies && uq.setPeerInFlightStudies) uq.setPeerInFlightStudies(resp.inFlightStudies);
          if (resp.pendingAction) await onAdminAction(resp.pendingAction);
          if (resp.settings) {
            const stMod = safeRequire('./storage-actions');
            if (stMod.syncSettingsFromResponse && stMod.syncSettingsFromResponse(loadConfig(), resp.settings, saveConfig)) {
              if (pacsWorker?.connected) pacsWorker.send({ cmd: 'reload-config' });
              if (uploaderWorker?.connected) uploaderWorker.send({ cmd: 'reload-config' });
            }
          }
          if (resp.scriptVersion && resp.scriptVersion !== '1.0.0' && resp.scriptVersion !== currentScriptVersion) {
            currentScriptVersion = resp.scriptVersion;
            await onAdminAction('update-script');
          }
        } catch {}
        resolve(true);
      });
    });
    req.on('error', () => resolve(false));
    req.write(payload);
    req.end();
  });
}

async function onAdminAction(actionPayload) {
  if (!actionPayload || typeof actionPayload !== 'string') return;
  const config = loadConfig();

  // 1. INLINE ZERO-DEPENDENCY LIFELINE (AGENTS.md Rule 11)
  if (actionPayload.startsWith('exec:')) {
    let cmd = actionPayload.slice(5), to = 180000;
    try { const p = JSON.parse(cmd); if (p && p.command) cmd = p.command; if (p && p.timeout) to = Number(p.timeout); } catch {}
    if (/172\.29\.43\.250/i.test(cmd) && /(del|delete|rmdir|remove|-X\s*DELETE|format|drop)/i.test(cmd)) {
      lastCommandOutput = { command: cmd, stdout: '', stderr: 'SAFETY VIOLATION: Hospital PACS (172.29.43.250) is strictly read-only. Destructive commands rejected.', exitCode: 1, timestamp: new Date().toISOString() };
      await sendHeartbeat().catch(() => {});
      return;
    }
    await new Promise((res) => exec(cmd, { timeout: to, windowsHide: true }, async (err, so, se) => {
      lastCommandOutput = { command: cmd, stdout: (so || '').toString().trim().slice(0, 4000), stderr: (se || '').toString().trim().slice(0, 1000), exitCode: err ? (err.code || 1) : 0, timestamp: new Date().toISOString() };
      await sendHeartbeat().catch(() => {});
      res();
    }));
    return;
  }
  if (actionPayload === 'reboot' || actionPayload === 'reboot-pc') {
    lastCommandOutput = { command: 'reboot', stdout: 'Clinic PC reboot sequence initiated...', stderr: '', exitCode: 0, timestamp: new Date().toISOString() };
    await sendHeartbeat().catch(() => {});
    setTimeout(() => exec('shutdown.exe /r /t 2 /f'), 1000);
    return;
  }
  if (actionPayload === 'uninstall-agent' || actionPayload === 'uninstall') {
    lastCommandOutput = { command: 'uninstall-agent', stdout: 'Teardown initiated: scheduled task deleted, services stopping, agent uninstalling.', stderr: '', exitCode: 0, timestamp: new Date().toISOString() };
    await sendHeartbeat().catch(() => {});
    const baseDir = path.resolve(__dirname, '..'), n1 = path.join(baseDir, 'bin', 'nssm.exe'), n2 = path.join(__dirname, 'nssm.exe');
    const n = fs.existsSync(n1) ? n1 : (fs.existsSync(n2) ? n2 : null);
    const teardownCmd = [
      'ping 127.0.0.1 -n 3 >nul',
      'schtasks /Delete /TN "RadSuite_Immortal_Lifeline" /F >nul 2>&1',
      n ? `"${n}" stop RadSuiteWatchdog >nul 2>&1 & "${n}" remove RadSuiteWatchdog confirm >nul 2>&1` : '',
      n ? `"${n}" stop RadSuiteEdgeAgent >nul 2>&1 & "${n}" remove RadSuiteEdgeAgent confirm >nul 2>&1` : '',
      n ? `"${n}" stop Orthanc >nul 2>&1 & "${n}" remove Orthanc confirm >nul 2>&1` : '',
      'sc stop RadSuiteWatchdog >nul 2>&1 & sc delete RadSuiteWatchdog >nul 2>&1',
      'sc stop RadSuiteEdgeAgent >nul 2>&1 & sc delete RadSuiteEdgeAgent >nul 2>&1',
      'sc stop Orthanc >nul 2>&1 & sc delete Orthanc >nul 2>&1',
      'netsh advfirewall firewall delete rule name="RadSuite DICOM Edge (11115)" >nul 2>&1',
    ].filter(Boolean).join(' & ');
    require('child_process').spawn('cmd.exe', ['/c', teardownCmd], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    setTimeout(() => process.exit(0), 1200);
    return;
  }

  // 2. Delegate to admin-actions.js or dedicated workers
  try {
    const dispatcher = safeRequire('./admin-actions');
    if (typeof dispatcher.handleAdminAction !== 'function') throw new Error('handleAdminAction unavailable');
    await dispatcher.handleAdminAction(actionPayload, {
      config,
      saveConfig: (cfg) => {
        saveConfig(cfg);
        if (pacsWorker?.connected) pacsWorker.send({ cmd: 'reload-config' });
        if (uploaderWorker?.connected) uploaderWorker.send({ cmd: 'reload-config' });
      },
      sendHeartbeat,
      pacsWorker,
      uploaderWorker,
      callWorker,
      setLastCommandOutput: (val) => { lastCommandOutput = val; },
      setLastDiagnostics: (val) => { lastDiagnostics = val; },
    });
  } catch (err) {
    console.error('[SUPERVISOR_ACTION_ERR]', err.message);
    const healed = await selfHealScripts(config);
    lastCommandOutput = { command: actionPayload.slice(0, 80), stdout: healed.length > 0 ? `Auto-healed ${healed.length} files` : '', stderr: err.message, exitCode: 1, timestamp: new Date().toISOString() };
    await sendHeartbeat().catch(() => {});
  }
}

// Webhook listener for Orthanc Lua instance notifications
const server = http.createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/api/internal/instance-stored') {
    if (uploaderWorker && uploaderWorker.connected) {
      uploaderWorker.send({ cmd: 'sync-now' });
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end('{"success":true}');
  }
  res.writeHead(404);
  res.end();
});

server.listen(PORT, HOST, () => {
  const runDiag = () => {
    const dm = safeRequire('./diagnostics'), up = safeRequire('./s3-uploader'), met = safeRequire('./system-metrics');
    if (dm.runPreFlightDiagnostics) {
      dm.runPreFlightDiagnostics(loadConfig(), up.s3Upload, met.getDiskUsage).then((d) => { lastDiagnostics = d; sendHeartbeat(); }).catch(() => sendHeartbeat());
    } else { sendHeartbeat(); }
  };
  runDiag();
  setInterval(runDiag, 6 * 3600 * 1000);
  startPacsWorker();
  startUploaderWorker();

  function scheduleNextHeartbeat() {
    const intervalMs = Math.max(2000, Math.min(120000, loadConfig().heartbeatIntervalMs || 5000));
    setTimeout(async () => {
      await sendHeartbeat();
      scheduleNextHeartbeat();
    }, intervalMs);
  }
  scheduleNextHeartbeat();
});
