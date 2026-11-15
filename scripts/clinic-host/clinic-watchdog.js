/**
 * Medical Sandbox Watchdog & Emergency Lifeline Service (MedicalWatchdog)
 *
 * CRITICAL INVARIANT: This service is completely separate from clinic-agent.js.
 * Responsibilities:
 * 1. Every 15s, verifies MedicalEdgeAgent and Orthanc Windows services are RUNNING.
 * 2. Verifies all companion modules exist on disk and load without syntax/MODULE_NOT_FOUND errors.
 *    If any script is missing or corrupted, automatically self-heals the entire bundle from
 *    Rad Suite (/api/clinic-node/agent-script) or falls back to snapshots/last_known_good.
 * 3. If MedicalEdgeAgent is ever down or impaired, maintains direct emergency heartbeat & remote
 *    `exec` lifeline to Rad Suite so the Clinic PC can NEVER be locked out remotely.
 */

const http = require('http'), https = require('https'), fs = require('fs'), path = require('path'), os = require('os'), { exec } = require('child_process');

process.on('uncaughtException', (err) => console.error('[WATCHDOG_UNCAUGHT]', err.message));
process.on('unhandledRejection', (err) => console.error('[WATCHDOG_REJECTION]', err && err.message));

function safeRequire(modPath) {
  try { return require(modPath); } catch { return {}; }
}
const logger = safeRequire('./clinic-logger');
if (logger.patchConsole) logger.patchConsole('WATCHDOG');

const SCRIPTS_DIR = __dirname, BASE_DIR = path.resolve(SCRIPTS_DIR, '..');
const NODE_EXE = fs.existsSync(path.join(BASE_DIR, 'bin', 'node.exe')) ? path.join(BASE_DIR, 'bin', 'node.exe') : 'node.exe';
const NSSM_EXE = path.join(BASE_DIR, 'bin', 'nssm.exe'), AGENT_JS = path.join(SCRIPTS_DIR, 'clinic-agent.js'), AGENT_BAK = path.join(SCRIPTS_DIR, 'clinic-agent.js.bak');
const CONFIG_PATH = path.join(SCRIPTS_DIR, 'agent-config.json'), PIPELINE_HB_PATH = path.join(SCRIPTS_DIR, 'pipeline-heartbeat.json');

let lastSoftRestartAt = 0;
const REQUIRED_FILES = ['clinic-agent.js', 'pacs-worker.js', 'uploader-worker.js', 'admin-actions.js', 'storage-actions.js', 'local-inventory.js', 'pacs-harvester.js', 'diagnostics.js', 'upload-queue.js', 's3-uploader.js', 'system-metrics.js', 'clinic-logger.js', 'network-policy.js'];

let consecutiveAgentDown = 0;
let lastSelfHealAt = 0;

function runShell(cmd, timeout = 15000) {
  return new Promise((resolve) => {
    exec(cmd, { timeout, windowsHide: true }, (error, stdout, stderr) => {
      resolve({
        ok: !error,
        stdout: (stdout || '').toString().trim(),
        stderr: (stderr || '').toString().trim(),
      });
    });
  });
}

function loadConfig() {
  let cfg = { nodeId: 'clinic-pc-primary', radSuiteUrl: 'https://radiology.sehatai.org', clinicNodeToken: 'clinic-secret-token' };
  try { if (fs.existsSync(CONFIG_PATH)) cfg = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8')); } catch {}
  const host = (os.hostname() || 'pc').toUpperCase().trim();
  if (cfg.primaryHostname && cfg.primaryHostname.toUpperCase() !== host) {
    cfg.nodeId = `node-${host.toLowerCase().replace(/[^a-z0-9_-]/g, '-')}`;
  }
  return cfg;
}

function downloadScriptFile(baseUrl, token, filename) {
  return new Promise((resolve) => {
    try {
      const parsed = new URL(`${baseUrl.replace(/\/+$/, '')}/api/clinic-node/agent-script?file=${encodeURIComponent(filename)}`);
      const client = parsed.protocol === 'https:' ? https : http;
      const req = client.get(parsed, { headers: { 'x-clinic-token': token || 'clinic-secret-token' }, timeout: 12000 }, (res) => {
        if (res.statusCode !== 200) { res.resume(); return resolve(false); }
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (c) => (body += c));
        res.on('end', () => {
          if (body && body.length > 50) {
            try { fs.writeFileSync(path.join(SCRIPTS_DIR, filename), body, 'utf8'); return resolve(true); } catch {}
          }
          resolve(false);
        });
      });
      req.on('error', () => resolve(false));
      req.on('timeout', () => { req.destroy(); resolve(false); });
    } catch { resolve(false); }
  });
}

async function verifyAndSelfHealModules() {
  let brokenFile = null;
  for (const f of REQUIRED_FILES) {
    const fullPath = path.join(SCRIPTS_DIR, f);
    if (!fs.existsSync(fullPath)) {
      brokenFile = `${f} (missing)`;
      break;
    }
  }

  if (!brokenFile) {
    const check = await runShell(
      `"${NODE_EXE}" -e "require('${ path.join(SCRIPTS_DIR, 'admin-actions.js').replace(/\\/g, '/') }'); require('${ path.join(SCRIPTS_DIR, 'storage-actions.js').replace(/\\/g, '/') }');"`
    );
    if (!check.ok) {
      brokenFile = `module load check failed: ${check.stderr.slice(0, 120)}`;
    }
  }

  if (!brokenFile) return true;

  if (Date.now() - lastSelfHealAt < 60000) return false;
  lastSelfHealAt = Date.now();
  console.warn(`[WATCHDOG] Module integrity failure detected (${brokenFile}). Triggering atomic bundle self-heal...`);

  const cfg = loadConfig();
  const baseUrl = cfg.radSuiteUrl || 'https://radiology.sehatai.org';
  const token = cfg.clinicNodeToken || 'clinic-secret-token';

  let recoveredCount = 0;
  for (const f of REQUIRED_FILES) {
    const ok = await downloadScriptFile(baseUrl, token, f);
    if (ok) recoveredCount++;
  }
  console.log(`[WATCHDOG] Self-heal downloaded ${recoveredCount}/${REQUIRED_FILES.length} files.`);
  if (recoveredCount > 0) {
    const svc = await getAgentServiceName();
    await runShell(`sc.exe stop "${svc}"`);
    await runShell(`sc.exe start "${svc}"`);
  }
  return recoveredCount === REQUIRED_FILES.length;
}

async function getAgentServiceName() {
  const q = await runShell('sc.exe query "MedicalEdgeAgent"');
  return (q.stdout.includes('SERVICE_NAME') || q.stdout.includes('STATE')) ? 'MedicalEdgeAgent' : 'RadSuiteEdgeAgent';
}

async function ensureServiceRunning(serviceName) {
  const q = await runShell(`sc.exe query "${serviceName}"`);
  if (q.stdout.includes('RUNNING')) return true;

  console.warn(`[WATCHDOG] Service ${serviceName} is NOT running. Attempting recovery...`);
  if ((serviceName === 'MedicalEdgeAgent' || serviceName === 'RadSuiteEdgeAgent') && fs.existsSync(AGENT_JS)) {
    const check = await runShell(`"${NODE_EXE}" --check "${AGENT_JS}"`);
    const snapshotFile = path.join(SCRIPTS_DIR, 'snapshots', 'last_known_good', 'clinic-agent.js');
    if (!check.ok) {
      console.error('[WATCHDOG] clinic-agent.js syntax check failed! Rolling back to last known good snapshot...');
      if (fs.existsSync(snapshotFile)) {
        try { fs.copyFileSync(snapshotFile, AGENT_JS); } catch {}
      } else if (fs.existsSync(AGENT_BAK)) {
        try { fs.copyFileSync(AGENT_BAK, AGENT_JS); } catch {}
      }
    } else {
      try {
        fs.copyFileSync(AGENT_JS, AGENT_BAK);
        const snapDir = path.join(SCRIPTS_DIR, 'snapshots', 'last_known_good');
        if (!fs.existsSync(snapDir)) fs.mkdirSync(snapDir, { recursive: true });
        fs.copyFileSync(AGENT_JS, snapshotFile);
      } catch {}
    }
  }

  if (fs.existsSync(NSSM_EXE)) {
    await runShell(`"${NSSM_EXE}" start "${serviceName}"`);
  }
  await runShell(`sc.exe start "${serviceName}"`);

  const verify = await runShell(`sc.exe query "${serviceName}"`);
  return verify.stdout.includes('RUNNING');
}

function sendEmergencyLifelineHeartbeat(reason = 'recovering MedicalEdgeAgent') {
  const cfg = loadConfig();
  if (!cfg.radSuiteUrl || !cfg.clinicNodeToken) return;
  try {
    const payload = JSON.stringify({
      nodeId: cfg.nodeId || 'clinic-pc-primary',
      name: cfg.name || cfg.nodeId || 'clinic-pc-primary',
      hostname: (os.hostname() || '').trim(),
      token: cfg.clinicNodeToken,
      status: 'running',
      lastCommandOutput: { command: 'watchdog-lifeline', stdout: `Lifeline (${reason})`, stderr: '', exitCode: 0, timestamp: new Date().toISOString() },
      timestamp: new Date().toISOString(),
    });
    const parsedUrl = new URL(`${cfg.radSuiteUrl.replace(/\/+$/, '')}/api/clinic-node/heartbeat`);
    const client = parsedUrl.protocol === 'https:' ? https : http;
    const req = client.request(parsedUrl, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.clinicNodeToken}` }, timeout: 8000 }, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', async () => {
        try {
          const resp = JSON.parse(data);
          if (resp.pendingAction?.startsWith('exec:')) {
            let cmd = resp.pendingAction.slice(5);
            try { const p = JSON.parse(cmd); if (p.command) cmd = p.command; } catch {}
            await runShell(cmd, 30000);
          }
          if (resp.pendingAction === 'reboot' || resp.pendingAction === 'reboot-pc') {
            await runShell('shutdown.exe /r /t 2 /f', 10000);
          }
          if (resp.pendingAction === 'uninstall-agent' || resp.pendingAction === 'uninstall') {
            await runShell('schtasks /Delete /TN "MedicalHealthRecovery" /F >nul 2>&1');
            await runShell('schtasks /Delete /TN "RadSuite_Immortal_Lifeline" /F >nul 2>&1');
            await runShell('sc.exe stop "MedicalEdgeAgent" & sc.exe delete "MedicalEdgeAgent"');
            await runShell('sc.exe stop "RadSuiteEdgeAgent" & sc.exe delete "RadSuiteEdgeAgent"');
            await runShell('sc.exe stop "Orthanc" & sc.exe delete "Orthanc"');
            await runShell('sc.exe stop "MedicalWatchdog" & sc.exe delete "MedicalWatchdog"');
            await runShell('sc.exe stop "RadSuiteWatchdog" & sc.exe delete "RadSuiteWatchdog"');
            process.exit(0);
          }
        } catch {}
      });
    });
    req.on('error', () => {});
    req.write(payload);
    req.end();
  } catch {}
}

function pingWan(radSuiteUrl) {
  return new Promise((resolve) => {
    try {
      const parsed = new URL(`${(radSuiteUrl || 'https://radiology.sehatai.org').replace(/\/+$/, '')}/api/health`);
      const client = parsed.protocol === 'https:' ? https : http;
      const req = client.get(parsed, { timeout: 6000 }, (res) => {
        res.resume();
        resolve(res.statusCode >= 200 && res.statusCode < 500);
      });
      req.on('error', () => resolve(false));
      req.on('timeout', () => { req.destroy(); resolve(false); });
    } catch { resolve(false); }
  });
}

async function checkPipelineStallAndAutoRecover(cfg) {
  const stallCfg = cfg.stallWatchdog || { enabled: true, softRestartMinutes: 20 };
  if (!stallCfg.enabled || !fs.existsSync(PIPELINE_HB_PATH)) return;

  let hb;
  try { hb = JSON.parse(fs.readFileSync(PIPELINE_HB_PATH, 'utf8')); } catch { return; }
  if (!hb?.lastProgressAt || !hb.pendingCount || hb.pendingCount <= 0) return;

  const stallMin = (Date.now() - hb.lastProgressAt) / 60000;
  const softMin = Number(stallCfg.softRestartMinutes) || 20;
  if (stallMin < softMin) return;

  const wanOk = await pingWan(cfg.radSuiteUrl);
  if (!wanOk) return;

  // Never reboot OS automatically - cycle background services only to unblock DICOM deadlock
  if (Date.now() - lastSoftRestartAt > 15 * 60 * 1000) {
    lastSoftRestartAt = Date.now();
    console.warn(`[WATCHDOG] Stalled for ${Math.round(stallMin)}m with ${hb.pendingCount} cases. Soft restarting services...`);
    const agentSvc = await getAgentServiceName();
    await runShell(`sc.exe stop "${agentSvc}"`);
    await runShell('sc.exe stop "Orthanc"');
    await runShell('sc.exe start "Orthanc"');
    await runShell(`sc.exe start "${agentSvc}"`);
  }
}

let wanOfflineSince = null;
let lastWifiRemediationAt = 0;

async function checkNetworkStepwiseEscalation(cfg) {
  const stallCfg = cfg.stallWatchdog || {};
  if (stallCfg.networkWatchdogEnabled === false) return true;

  const graceMs = (Number(stallCfg.wifiGraceMinutes) || 45) * 60 * 1000;
  const cooldownMs = (Number(stallCfg.wifiCooldownMinutes) || 60) * 60 * 1000;

  const wanOk = await pingWan(cfg.radSuiteUrl);
  if (wanOk) {
    if (wanOfflineSince !== null) {
      console.log(`[WATCHDOG] Network restored after ${Math.round((Date.now() - wanOfflineSince) / 60000)}m offline.`);
      wanOfflineSince = null;
    }
    return true;
  }

  if (wanOfflineSince === null) {
    wanOfflineSince = Date.now();
    console.warn('[WATCHDOG] WAN unreachable. Initiating observation grace period.');
    return false;
  }

  const offlineMs = Date.now() - wanOfflineSince;
  const offlineMin = Math.round(offlineMs / 60000);

  // Self-heal Wi-Fi adapter after grace period, with cooldown. Never reboot OS automatically.
  if (offlineMs >= graceMs && (Date.now() - lastWifiRemediationAt >= cooldownMs)) {
    lastWifiRemediationAt = Date.now();
    console.warn(`[WATCHDOG] Offline for ${offlineMin}m. Executing Wi-Fi self-recovery...`);
    try {
      const metrics = require('./system-metrics');
      if (metrics.autoRecoverWifi) await metrics.autoRecoverWifi();
    } catch (e) {
      console.error('[WATCHDOG_WIFI_RECOVERY_FAIL]', e.message);
    }
  }

  return false;
}

async function watchdogTick() {
  try {
    if (fs.existsSync(AGENT_JS) && !fs.existsSync(AGENT_BAK)) {
      const check = await runShell(`"${NODE_EXE}" --check "${AGENT_JS}"`);
      if (check.ok) {
        try { fs.copyFileSync(AGENT_JS, AGENT_BAK); } catch {}
      }
    }

    const cfg = loadConfig();
    try {
      const netPolicy = require('./network-policy');
      if (netPolicy.checkActiveIsolationTimer) await netPolicy.checkActiveIsolationTimer();
    } catch {}
    await checkNetworkStepwiseEscalation(cfg);
    const modulesHealthy = await verifyAndSelfHealModules();
    const agentSvc = await getAgentServiceName();
    const agentUp = await ensureServiceRunning(agentSvc);
    await ensureServiceRunning('Orthanc');

    if (!agentUp || !modulesHealthy) {
      consecutiveAgentDown++;
      sendEmergencyLifelineHeartbeat(!agentUp ? 'agent down' : 'module self-heal');
    } else {
      consecutiveAgentDown = 0;
    }

    await checkPipelineStallAndAutoRecover(cfg);
  } catch (e) {
    console.error('[WATCHDOG_TICK_ERR]', e.message);
  }
}

console.log('[WATCHDOG] Medical Sandbox Watchdog Service started.');
watchdogTick();
setInterval(watchdogTick, 15000);


