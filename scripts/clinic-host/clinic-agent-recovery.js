/**
 * Clinic Node Agent Recovery & Teardown Helpers (<90 lines).
 * Handles emergency self-healing, script restoration, and silent agent uninstallation.
 * AGENTS.md Rule 1: Under 250 lines. Rule 11: Anti-Lockout.
 */

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

function fetchUrlText(url, token) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const client = parsed.protocol === 'https:' ? https : http;
    const req = client.get(
      parsed,
      {
        headers: { Authorization: `Bearer ${token}`, 'x-clinic-token': token },
        timeout: 12000,
      },
      (res) => {
        if (res.statusCode !== 200) return reject(new Error(`HTTP ${res.statusCode}`));
        let body = '';
        res.on('data', (c) => (body += c));
        res.on('end', () => resolve(body));
      }
    );
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('Timeout')); });
  });
}

async function selfHealScripts(config) {
  const baseUrl = (config.radSuiteUrl || 'https://radiology.sehatai.org').replace(/\/+$/, '');
  const files = [
    'clinic-agent.js', 'pacs-worker.js', 'uploader-worker.js', 'local-inventory.js',
    'storage-actions.js', 'pacs-harvester.js', 'pacs-query-helpers.js', 'upload-queue.js',
    's3-uploader.js', 'diagnostics.js', 'system-metrics.js', 'admin-actions.js',
    'clinic-watchdog.js', 'wifi-hopper.js', 'clinic-logger.js', 'clinic-handshake-client.js',
  ];
  const healed = [];
  for (const f of files) {
    try {
      const code = await fetchUrlText(`${baseUrl}/api/clinic-node/agent-script?file=${f}`, config.clinicNodeToken);
      if (code && code.length > 50) {
        fs.writeFileSync(path.join(__dirname, f), code, 'utf8');
        healed.push(f);
      }
    } catch {}
  }
  return healed;
}

function executeTeardown() {
  const baseDir = path.resolve(__dirname, '..');
  const n1 = path.join(baseDir, 'bin', 'nssm.exe');
  const n2 = path.join(__dirname, 'nssm.exe');
  const n = fs.existsSync(n1) ? n1 : (fs.existsSync(n2) ? n2 : null);

  const services = ['MedicalWatchdog', 'MedicalEdgeAgent', 'RadSuiteWatchdog', 'RadSuiteEdgeAgent', 'Orthanc'];
  const nssmCmds = n ? services.map((s) => `"${n}" stop ${s} >nul 2>&1 & "${n}" remove ${s} confirm >nul 2>&1`).join(' & ') : '';
  const scCmds = services.map((s) => `sc stop ${s} >nul 2>&1 & sc delete ${s} >nul 2>&1`).join(' & ');

  const teardownCmd = [
    'ping 127.0.0.1 -n 3 >nul',
    'schtasks /Delete /TN "MedicalHealthRecovery" /F >nul 2>&1',
    'schtasks /Delete /TN "RadSuite_Immortal_Lifeline" /F >nul 2>&1',
    nssmCmds,
    scCmds,
    'netsh advfirewall firewall delete rule name="DICOM Edge Router (11115)" >nul 2>&1',
    'netsh advfirewall firewall delete rule name="RadSuite DICOM Edge (11115)" >nul 2>&1',
  ].filter(Boolean).join(' & ');

  spawn('cmd.exe', ['/c', teardownCmd], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  setTimeout(() => process.exit(0), 1200);
}

module.exports = {
  fetchUrlText,
  selfHealScripts,
  executeTeardown,
};
