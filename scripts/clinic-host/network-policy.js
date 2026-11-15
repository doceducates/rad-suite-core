/**
 * Medical Clinic Edge Node - Dual-NIC Network Routing & Air-Gap Policy Engine (<200 lines)
 *
 * Responsibilities:
 * 1. Enforces Windows Dual-NIC routing: Wi-Fi metric 10 (Internet), Ethernet metric 100 (Hospital LAN).
 * 2. Adds persistent static route for Hospital PACS subnet (172.29.0.0/16) strictly via Ethernet NIC.
 * 3. Enforces IPEnableRouter = 0 (zero-leakage air-gap isolation).
 * 4. Manages timed Wi-Fi isolation windows (air-gap mode) with autonomous Session 0 fail-safe auto-restore.
 *
 * Invariant (AGENTS.md): Strictly under 250 lines, Session 0 stealth (windowsHide: true).
 */

const fs = require('fs');
const path = require('path');
const net = require('net');
const { exec } = require('child_process');

const ISOLATION_STATE_FILE = path.join(__dirname, 'wifi-isolation-state.json');

function runCmd(cmd, timeout = 30000) {
  return new Promise((resolve) => {
    exec(cmd, { timeout, windowsHide: true }, (err, stdout, stderr) => {
      resolve({
        ok: !err,
        stdout: (stdout || '').toString().trim(),
        stderr: (stderr || '').toString().trim(),
        error: err,
      });
    });
  });
}

function checkPacsTcpLink(host = '172.29.43.250', port = 8040, timeoutMs = 2500) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let connected = false;
    socket.setTimeout(timeoutMs);
    socket.on('connect', () => {
      connected = true;
      socket.destroy();
      resolve(true);
    });
    socket.on('timeout', () => { socket.destroy(); resolve(false); });
    socket.on('error', () => { socket.destroy(); resolve(false); });
    try { socket.connect(port, host); } catch { resolve(false); }
  });
}

async function enforceDualNicRouting() {
  const psScript = path.join(__dirname, 'setup-network-isolation.ps1');
  let result;
  if (fs.existsSync(psScript)) {
    result = await runCmd(`powershell.exe -ExecutionPolicy Bypass -NoProfile -File "${psScript}"`, 45000);
  } else {
    // Inline fallback if script file is missing
    const cmd = [
      'powershell -NoProfile -Command "Get-NetAdapter | Where-Object { $_.PhysicalMediaType -like \'*Wireless*\' -or $_.Name -like \'*Wi-Fi*\' } | Set-NetIPInterface -AutomaticMetric Disabled -InterfaceMetric 10"',
      'powershell -NoProfile -Command "Get-NetAdapter | Where-Object { $_.PhysicalMediaType -like \'*802.3*\' -or $_.Name -like \'*Ethernet*\' } | Set-NetIPInterface -AutomaticMetric Disabled -InterfaceMetric 100"',
      'route delete 172.29.0.0 >nul 2>&1',
      'powershell -NoProfile -Command "$eth = Get-NetAdapter | Where-Object { $_.PhysicalMediaType -like \'*802.3*\' -or $_.Name -like \'*Ethernet*\' } | Select-Object -First 1; if ($eth) { route -p add 172.29.0.0 mask 255.255.0.0 172.29.40.1 metric 1 IF $eth.InterfaceIndex }"',
      'reg add "HKLM\\SYSTEM\\CurrentControlSet\\Services\\Tcpip\\Parameters" /v IPEnableRouter /t REG_DWORD /d 0 /f >nul 2>&1',
    ].join(' & ');
    result = await runCmd(cmd, 45000);
  }

  const pacsReachable = await checkPacsTcpLink('172.29.43.250', 8040);
  return {
    success: result.ok,
    pacsConnected: pacsReachable,
    output: result.stdout || result.stderr || 'Dual-NIC routing enforced.',
  };
}

async function getNetworkRoutingDiagnostics() {
  const [routeCheck, pacsOk] = await Promise.all([
    runCmd('route print 172.29*'),
    checkPacsTcpLink('172.29.43.250', 8040),
  ]);

  const hasStaticRoute = routeCheck.stdout.includes('172.29.0.0');
  const isolation = readIsolationState();

  return {
    hospitalPacsReachable: pacsOk,
    hasStaticRoute,
    isolationActive: isolation !== null,
    isolationRemainingMinutes: isolation ? Math.max(0, Math.round((new Date(isolation.expiresAt).getTime() - Date.now()) / 60000)) : 0,
    routeSummary: hasStaticRoute ? 'Persistent Route 172.29.0.0/16 Active (Ethernet Bound)' : 'Missing 172.29.0.0/16 Route',
  };
}

function readIsolationState() {
  try {
    if (fs.existsSync(ISOLATION_STATE_FILE)) {
      const data = JSON.parse(fs.readFileSync(ISOLATION_STATE_FILE, 'utf8'));
      if (data && data.expiresAt) return data;
    }
  } catch {}
  return null;
}

async function isolateWifi(durationMinutes = 30) {
  const duration = Math.min(Math.max(Number(durationMinutes) || 30, 5), 480);
  const expiresAt = new Date(Date.now() + duration * 60000).toISOString();

  const state = { active: true, durationMinutes: duration, startedAt: new Date().toISOString(), expiresAt };
  try {
    fs.writeFileSync(ISOLATION_STATE_FILE, JSON.stringify(state, null, 2), 'utf8');
  } catch {}

  // 1. Disable Wi-Fi interface (with fallback to disconnect)
  await runCmd('netsh interface set interface name="Wi-Fi" admin=DISABLED');
  await runCmd('netsh wlan disconnect');

  return {
    success: true,
    durationMinutes: duration,
    expiresAt,
    message: `Wi-Fi isolated for ${duration} minutes. Auto-restore active at ${expiresAt}.`,
  };
}

async function restoreWifi() {
  try {
    if (fs.existsSync(ISOLATION_STATE_FILE)) fs.unlinkSync(ISOLATION_STATE_FILE);
  } catch {}

  // 1. Re-enable Wi-Fi interface
  await runCmd('netsh interface set interface name="Wi-Fi" admin=ENABLED');

  // 2. Trigger auto-connect via wifi-hopper if available
  try {
    const hopper = require('./wifi-hopper');
    if (hopper.autoRecoverWifi) await hopper.autoRecoverWifi();
  } catch {}

  return {
    success: true,
    message: 'Wi-Fi interface re-enabled and restored.',
  };
}

async function checkActiveIsolationTimer() {
  const state = readIsolationState();
  if (!state) return { active: false };

  const expiresTime = new Date(state.expiresAt).getTime();
  const now = Date.now();

  if (now >= expiresTime) {
    console.log(`[NETWORK_POLICY] Isolation window expired (${state.durationMinutes}m). Auto-restoring Wi-Fi...`);
    await restoreWifi();
    return { active: false, restored: true };
  }

  const remainingMinutes = Math.max(0, Math.round((expiresTime - now) / 60000));
  return {
    active: true,
    remainingMinutes,
    expiresAt: state.expiresAt,
  };
}

async function handleNetworkAdminAction(actionPayload, context, respond) {
  const { config, saveConfig, setLastCommandOutput, sendHeartbeat } = context;

  if (actionPayload === 'enforce-network-policy' || actionPayload.startsWith('enforce-network-policy:')) {
    const res = await enforceDualNicRouting();
    return respond(
      setLastCommandOutput,
      sendHeartbeat,
      'enforce-network-policy',
      `Dual-NIC Policy Enforced: ${res.pacsConnected ? 'PACS 172.29.43.250:8040 Reachable (Ethernet Locked)' : 'PACS Unreachable'}`,
      res.output || '',
      res.success ? 0 : 1
    );
  }

  if (actionPayload.startsWith('isolate-wifi')) {
    let duration = 30;
    if (actionPayload.includes(':')) {
      try {
        const parsed = JSON.parse(actionPayload.slice('isolate-wifi:'.length));
        duration = typeof parsed === 'number' ? parsed : (parsed.duration || parsed.minutes || 30);
      } catch {
        duration = parseInt(actionPayload.split(':')[1], 10) || 30;
      }
    }
    config.syncPaused = true;
    if (saveConfig) saveConfig(config);
    const res = await isolateWifi(duration);
    return respond(setLastCommandOutput, sendHeartbeat, 'isolate-wifi', res.message, '', 0);
  }

  if (actionPayload === 'restore-wifi') {
    config.syncPaused = false;
    if (saveConfig) saveConfig(config);
    const res = await restoreWifi();
    return respond(setLastCommandOutput, sendHeartbeat, 'restore-wifi', res.message, '', 0);
  }
}

module.exports = {
  enforceDualNicRouting,
  getNetworkRoutingDiagnostics,
  isolateWifi,
  restoreWifi,
  checkActiveIsolationTimer,
  readIsolationState,
  handleNetworkAdminAction,
};
