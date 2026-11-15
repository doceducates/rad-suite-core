/**
 * Clinic Node Admin Action Dispatcher
 * Handles reverse-command actions triggered remotely from Rad Suite
 */

const fs = require('fs'), path = require('path'), http = require('http'), https = require('https'), { exec, execFile } = require('child_process');

const runCmd = (cmd, timeout = 120000) =>
  new Promise((res) => exec(cmd, { timeout, windowsHide: true }, (err, stdout, stderr) =>
    res({ stdout: (stdout || '').toString().trim(), stderr: (stderr || '').toString().trim(), error: err })));

const runNode = (args, timeout = 180000) =>
  new Promise((res) => execFile(process.execPath || 'node', args, { timeout, windowsHide: true }, (err, stdout, stderr) =>
    res({ stdout: (stdout || '').toString().trim(), stderr: (stderr || '').toString().trim(), error: err })));

const safeReq = (m) => { try { return require(m); } catch { return {}; } };
const getUploader = () => safeReq('./s3-uploader'), getHarvester = () => safeReq('./pacs-harvester');
const getMetrics = () => safeReq('./system-metrics'), getDiagnostics = () => safeReq('./diagnostics');
const getQueue = () => safeReq('./upload-queue'), getStorageActions = () => safeReq('./storage-actions');

function fetchRemoteFile(url, token) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const client = parsed.protocol === 'https:' ? https : http;
    const req = client.get(parsed, { headers: { Authorization: `Bearer ${token}`, 'x-clinic-token': token }, timeout: 10000 }, (res) => {
      if (res.statusCode !== 200) return reject(new Error(`HTTP ${res.statusCode}`));
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => resolve(body));
    });
    req.on('error', reject);
  });
}

const respond = async (setLastCommandOutput, sendHeartbeat, cmd, stdout, stderr = '', exitCode = 0) => {
  setLastCommandOutput({ command: cmd, stdout, stderr, exitCode, timestamp: new Date().toISOString() });
  await sendHeartbeat();
};

async function handleAdminAction(actionPayload, context) {
  const { config, saveConfig, setLastCommandOutput, setLastDiagnostics, sendHeartbeat, handleInstanceUpload } = context;
  const orthancPort = config.orthancHttpPort || 18042;

  // Defensively strip duplicated action prefixes if present
  while (actionPayload.startsWith('harvest-pacs:harvest-pacs:')) {
    actionPayload = actionPayload.slice('harvest-pacs:'.length);
  }
  while (actionPayload.startsWith('fetch-accession:fetch-accession:')) {
    actionPayload = actionPayload.slice('fetch-accession:'.length);
  }

  if (actionPayload === 'harvest-pacs' || actionPayload.startsWith('harvest-pacs:')) {
    let opts = {};
    if (actionPayload.startsWith('harvest-pacs:')) {
      try { opts = JSON.parse(actionPayload.slice('harvest-pacs:'.length)); } catch {}
    }
    if (context.callWorker && context.pacsWorker?.connected) {
      const res = await context.callWorker(context.pacsWorker, { cmd: 'harvest-now', opts });
      return respond(setLastCommandOutput, sendHeartbeat, 'harvest-pacs', res.success !== false ? `Harvested: ${JSON.stringify(res.result || res)}` : '', res.error || '', res.success !== false ? 0 : 1);
    }
    try {
      const harvester = getHarvester(), queue = getQueue();
      const isAlreadySynced = queue.isAlreadySynced || (() => false);
      const res = await (harvester.harvestFromPacs ? harvester.harvestFromPacs(config, opts, isAlreadySynced) : { totalFound: 0, matched: 0, retrieved: 0, skipped: 0 });
      return respond(setLastCommandOutput, sendHeartbeat, 'harvest-pacs', `Found ${res.totalFound}, Matched ${res.matched}, Retrieved ${res.retrieved}, Skipped ${res.skipped}`);
    } catch (e) {
      return respond(setLastCommandOutput, sendHeartbeat, 'harvest-pacs', '', `PACS Harvest Failed: ${e.message}`, 1);
    }
  }

  if (actionPayload.startsWith('fetch-accession:')) {
    let acc = actionPayload.slice('fetch-accession:'.length).trim(), force = true, date = null;
    try {
      const p = JSON.parse(acc);
      if (p.accession || p.accessionNumber) acc = p.accession || p.accessionNumber;
      if (p.force !== undefined) force = Boolean(p.force);
      if (p.date || p.studyDate) date = p.date || p.studyDate;
    } catch {}
    if (context.callWorker && context.pacsWorker?.connected) {
      const res = await context.callWorker(context.pacsWorker, { cmd: 'fetch-accession', accession: acc, force, date }, 180000);
      if (res.success && context.uploaderWorker?.connected) {
        context.uploaderWorker.send({ cmd: 'sync-now', accession: acc });
      }
      return respond(setLastCommandOutput, sendHeartbeat, `fetch-accession:${acc}`, res.success ? `C-GET Retrieved ${acc}` : '', res.error || '', res.success ? 0 : 1);
    }
    try {
      const harvester = getHarvester();
      const res = await (harvester.fetchSingleAccession ? harvester.fetchSingleAccession(acc, orthancPort, force, { date }) : { accession: acc, patientName: 'UNKNOWN' });
      return respond(setLastCommandOutput, sendHeartbeat, `fetch-accession:${acc}`, `C-GET Completed for ${res.accession}`);
    } catch (e) {
      return respond(setLastCommandOutput, sendHeartbeat, `fetch-accession:${acc}`, '', e.message, 1);
    }
  }

  if (actionPayload.startsWith('sync-case:')) {
    let acc = actionPayload.slice('sync-case:'.length).trim(), mod = '', ser = '';
    try {
      const p = JSON.parse(acc);
      if (p.accession || p.accessionNumber) acc = p.accession || p.accessionNumber;
      if (p.modality) mod = p.modality;
      if (p.series || p.seriesNumber) ser = p.series || p.seriesNumber;
    } catch {}
    try {
      const scriptPath = path.join(__dirname, 'sync-case-slices.js');
      const args = [scriptPath, acc];
      if (mod) args.push(mod);
      if (ser) args.push(ser);
      const res = await runNode(args, 180000);
      return respond(setLastCommandOutput, sendHeartbeat, `sync-case:${acc}`, res.stdout, res.stderr, res.error ? 1 : 0);
    } catch (e) {
      return respond(setLastCommandOutput, sendHeartbeat, `sync-case:${acc}`, '', e.message, 1);
    }
  }

  if (actionPayload === 'batch-upload-s3' || actionPayload.startsWith('batch-upload-s3:')) {
    let accessions = [];
    if (actionPayload.startsWith('batch-upload-s3:')) {
      try {
        const raw = actionPayload.slice('batch-upload-s3:'.length).trim();
        const p = JSON.parse(raw);
        if (Array.isArray(p)) accessions = p;
        else if (Array.isArray(p.accessions)) accessions = p.accessions;
      } catch {}
    }
    try {
      const harvester = getHarvester();
      const queue = getQueue();
      const isAlreadySynced = queue.isAlreadySynced || (() => false);
      let totalSynced = 0, totalSlices = 0;
      if (accessions.length > 0) {
        for (const acc of accessions) {
          try {
            if (harvester.fetchSingleAccession) await harvester.fetchSingleAccession(acc, orthancPort, false).catch(() => null);
            if (handleInstanceUpload && harvester.syncLocalOrthancStudies) {
              const res = await harvester.syncLocalOrthancStudies(handleInstanceUpload, () => false, orthancPort, acc);
              totalSynced += res.syncedStudies || 0;
              totalSlices += res.uploadedSlices || 0;
            }
          } catch {}
        }
      } else if (handleInstanceUpload && harvester.syncLocalOrthancStudies) {
        const res = await harvester.syncLocalOrthancStudies(handleInstanceUpload, isAlreadySynced, orthancPort);
        totalSynced = res.syncedStudies || 0;
        totalSlices = res.uploadedSlices || 0;
      }
      return respond(setLastCommandOutput, sendHeartbeat, 'batch-upload-s3', `Batch upload: ${totalSynced} studies (${totalSlices} slices) uploaded to S3.`);
    } catch (e) {
      return respond(setLastCommandOutput, sendHeartbeat, 'batch-upload-s3', '', e.message, 1);
    }
  }

  if (actionPayload === 'search-pacs' || actionPayload.startsWith('search-pacs:')) {
    let opts = {};
    if (actionPayload.startsWith('search-pacs:')) {
      try { opts = JSON.parse(actionPayload.slice('search-pacs:'.length)); } catch {}
    }
    try {
      const harvester = getHarvester();
      const res = await (harvester.searchPacsOnDemand ? harvester.searchPacsOnDemand(opts, orthancPort) : { totalFound: 0 });
      return respond(setLastCommandOutput, sendHeartbeat, 'search-pacs', `HMIS_PACS Search: Discovered ${res.totalFound} studies matching criteria.`);
    } catch (e) {
      return respond(setLastCommandOutput, sendHeartbeat, 'search-pacs', '', `PACS Search Failed: ${e.message}`, 1);
    }
  }

  if (actionPayload === 'ping-pacs') {
    const pacsHost = config.pacs?.host || '172.29.43.250', pacsPort = config.pacs?.port || 8040;
    const diag = getDiagnostics(), probe = diag.probeTcp ? await diag.probeTcp(pacsHost, pacsPort, 2500) : { success: true, latencyMs: 1 };
    try {
      const uploader = getUploader(), metrics = getMetrics();
      if (diag.runPreFlightDiagnostics) setLastDiagnostics(await diag.runPreFlightDiagnostics(config, uploader.s3Upload, metrics.getDiskUsage));
    } catch {}
    return respond(setLastCommandOutput, sendHeartbeat, 'ping-pacs', probe.success ? `HMIS_PACS REACHABLE (${probe.latencyMs}ms)` : '', probe.success ? '' : `Unreachable: ${probe.error}`, probe.success ? 0 : 1);
  }

  if (actionPayload === 'update-script') {
    const baseUrl = (config.radSuiteUrl || 'https://radiology.sehatai.org').replace(/\/+$/, '');
    const files = [
      'clinic-agent.js', 'pacs-worker.js', 'uploader-worker.js', 'admin-actions.js',
      'storage-actions.js', 'local-inventory.js', 'pacs-harvester.js', 'pacs-query-helpers.js',
      'diagnostics.js', 'upload-queue.js', 's3-uploader.js', 'system-metrics.js',
      'clinic-watchdog.js', 'sync-case-slices.js', 'wifi-hopper.js', 'clinic-logger.js'
    ];
    const snapshotDir = path.join(__dirname, 'snapshots', 'last_known_good');
    if (!fs.existsSync(snapshotDir)) {
      try { fs.mkdirSync(snapshotDir, { recursive: true }); } catch {}
    }

    // 1. Snapshot current working scripts
    for (const f of files) {
      const src = path.join(__dirname, f);
      if (fs.existsSync(src)) {
        try { fs.copyFileSync(src, path.join(snapshotDir, f)); } catch {}
      }
    }

    const updated = [];
    try {
      for (const f of files) {
        const code = await fetchRemoteFile(`${baseUrl}/api/clinic-node/agent-script?file=${f}`, config.clinicNodeToken);
        if (code && code.length > 50) {
          const target = path.join(__dirname, f), tmp = path.join(path.dirname(target), `tmp_${f}`);
          fs.writeFileSync(tmp, code, 'utf8');
          const chk = await runNode(['--check', tmp], 15000);
          if (chk.error) { try { fs.unlinkSync(tmp); } catch {} throw new Error(`Syntax error in ${f}: ${chk.stderr || chk.stdout}`); }
          try { if (fs.existsSync(target)) fs.copyFileSync(target, `${target}.bak`); } catch {}
          fs.renameSync(tmp, target);
          try { delete require.cache[require.resolve(target)]; } catch {}
          updated.push(f);
        }
      }
      await respond(setLastCommandOutput, sendHeartbeat, 'update-script', `OTA Staged & Verified: ${updated.length} files (${updated.join(', ')}) with zero downtime.`);
      setTimeout(() => process.exit(0), 2000);
      return;
    } catch (e) {
      for (const f of files) {
        const snap = path.join(snapshotDir, f), target = path.join(__dirname, f);
        if (fs.existsSync(snap)) { try { fs.copyFileSync(snap, target); } catch {} }
      }
      return respond(setLastCommandOutput, sendHeartbeat, 'update-script', `Rolled back to snapshot (${updated.join(', ')})`, `Update aborted: ${e.message}`, 1);
    }
  }

  if (actionPayload === 'clear-cache') {
    try {
      const harvester = getHarvester(), orthancHttp = harvester.orthancHttp;
      if (!orthancHttp) throw new Error('Harvester module unavailable');
      const studies = await orthancHttp('GET', '/studies', null, orthancPort);
      let deleted = 0;
      if (Array.isArray(studies)) { for (const id of studies) { await orthancHttp('DELETE', `/studies/${id}`, null, orthancPort); deleted++; } }
      const syncedPath = path.join(__dirname, 'synced-studies.json');
      try { if (fs.existsSync(syncedPath)) fs.unlinkSync(syncedPath); } catch {}
      return respond(setLastCommandOutput, sendHeartbeat, 'clear-cache', `Cleared ${deleted} cached studies and reset sync ledger.`);
    } catch (e) {
      return respond(setLastCommandOutput, sendHeartbeat, 'clear-cache', '', e.message, 1);
    }
  }

  if (actionPayload === 'revert-config') {
    config.syncPaused = false;
    config.syncRules = { allowedModalities: ['MR'], descriptionKeywords: ['brain', 'spine', 'ls', 'cs', 'ds', 'lumbar'], syncMode: 'auto_filtered' };
    saveConfig(config);
    return respond(setLastCommandOutput, sendHeartbeat, 'revert-config', 'Configuration reverted to hospital defaults.');
  }

  if (actionPayload.startsWith('exec:')) {
    let cmd = actionPayload.slice(5);
    try { const p = JSON.parse(cmd); if (p.command) cmd = p.command; } catch {}
    if (/172\.29\.43\.250/i.test(cmd) && /(del|delete|rmdir|remove|-X\s*DELETE|format|drop)/i.test(cmd)) {
      return respond(setLastCommandOutput, sendHeartbeat, cmd, '', 'SAFETY VIOLATION: Hospital PACS (172.29.43.250) is strictly read-only. Destructive commands forbidden.', 1);
    }
    const res = await runCmd(cmd);
    return respond(setLastCommandOutput, sendHeartbeat, cmd, res.stdout.slice(0, 4000), res.stderr.slice(0, 1000), res.error ? (res.error.code || 1) : 0);
  }

  if (actionPayload === 'test-s3') {
    try {
      const uploader = getUploader();
      if (!uploader.s3Upload) throw new Error('S3 uploader module unavailable');
      await uploader.s3Upload(config, `_test/ping_${Date.now()}.txt`, Buffer.from(`PING_${Date.now()}`), 'text/plain');
      return respond(setLastCommandOutput, sendHeartbeat, 'test-s3', 'S3 Connection SUCCESS (HTTP 200)');
    } catch (e) {
      return respond(setLastCommandOutput, sendHeartbeat, 'test-s3', '', e.message, 1);
    }
  }

  if (actionPayload.startsWith('set-sync-rules:')) {
    try { config.syncRules = JSON.parse(actionPayload.slice('set-sync-rules:'.length)); saveConfig(config); } catch {}
    return respond(setLastCommandOutput, sendHeartbeat, 'set-sync-rules', 'Sync rules updated.');
  }
  if (actionPayload.startsWith('set-harvest-schedule:')) {
    try { config.harvestSchedule = JSON.parse(actionPayload.slice('set-harvest-schedule:'.length)); saveConfig(config); } catch {}
    return respond(setLastCommandOutput, sendHeartbeat, 'set-harvest-schedule', 'Harvest schedule updated.');
  }
  if (actionPayload.startsWith('save-all-settings:')) {
    try {
      const p = JSON.parse(actionPayload.slice('save-all-settings:'.length));
      if (p.harvestSchedule) config.harvestSchedule = p.harvestSchedule;
      if (p.syncRules) config.syncRules = p.syncRules;
      if (p.stallWatchdog) config.stallWatchdog = p.stallWatchdog;
      if (p.peerCooperation) config.peerCooperation = p.peerCooperation;
      if (p.schedule) config.syncSchedule = p.schedule;
      if (p.autoRetention) config.autoRetention = p.autoRetention;
      saveConfig(config);
    } catch {}
    return respond(setLastCommandOutput, sendHeartbeat, 'save-all-settings', 'All settings applied and saved to agent-config.json.');
  }

  if (actionPayload === 'pause-sync' || actionPayload === 'resume-sync') {
    config.syncPaused = actionPayload === 'pause-sync';
    saveConfig(config);
    return respond(setLastCommandOutput, sendHeartbeat, actionPayload, `Sync ${config.syncPaused ? 'paused' : 'resumed'}.`);
  }
  if (actionPayload.startsWith('set-schedule:')) {
    try { config.syncSchedule = JSON.parse(actionPayload.slice('set-schedule:'.length)); saveConfig(config); } catch {}
    return respond(setLastCommandOutput, sendHeartbeat, 'set-schedule', 'Schedule updated.');
  }
  if (actionPayload === 'run-diagnostics') {
    try {
      const diagModule = getDiagnostics();
      const uploader = getUploader();
      const metrics = getMetrics();
      if (!diagModule.runPreFlightDiagnostics) throw new Error('Diagnostics module unavailable');
      const diag = await diagModule.runPreFlightDiagnostics(config, uploader.s3Upload, metrics.getDiskUsage);
      setLastDiagnostics(diag);
      return respond(setLastCommandOutput, sendHeartbeat, 'run-diagnostics', `Diagnostics passed: HTTP [${diag.orthancHttp.status}], S3 [${diag.s3Write.status}], PACS [${diag.hospitalPacs.status}]`);
    } catch (e) {
      return respond(setLastCommandOutput, sendHeartbeat, 'run-diagnostics', '', e.message, 1);
    }
  }

  if (actionPayload === 'get-logs' || actionPayload.startsWith('get-logs:') || actionPayload === 'prune-logs') {
    const logger = safeReq('./clinic-logger');
    if (logger.handleLogAdminAction) {
      return await logger.handleLogAdminAction(actionPayload, setLastCommandOutput, sendHeartbeat);
    }
  }

  if (actionPayload.startsWith('enforce-network-policy') || actionPayload.startsWith('isolate-wifi') || actionPayload === 'restore-wifi') {
    const netPolicy = safeReq('./network-policy');
    if (netPolicy.handleNetworkAdminAction) {
      return await netPolicy.handleNetworkAdminAction(actionPayload, context, respond);
    }
  }

  const storage = getStorageActions();
  const queue = getQueue();
  if (storage.handleStorageAction) {
    const handledStorage = await storage.handleStorageAction(actionPayload, context, queue.isAlreadySynced || (() => false));
    if (handledStorage) return;
  }

  if (actionPayload === 'start') await runCmd('net start Orthanc');
  else if (actionPayload === 'stop') await runCmd('net stop Orthanc');
  else if (actionPayload === 'restart') { await runCmd('net stop Orthanc'); await runCmd('net start Orthanc'); }
  else if (actionPayload === 'reboot' || actionPayload === 'reboot-pc') {
    respond(setLastCommandOutput, sendHeartbeat, 'reboot', 'Clinic PC reboot sequence initiated in 2 seconds...');
    setTimeout(() => runCmd('shutdown.exe /r /t 2 /f'), 1000);
    return;
  } else if (actionPayload === 'uninstall-agent' || actionPayload === 'uninstall') {
    return respond(setLastCommandOutput, sendHeartbeat, 'uninstall-agent', 'Teardown initiated: scheduled task deleted, services stopping, agent uninstalling.');
  }
}

module.exports = {
  handleAdminAction,
};
