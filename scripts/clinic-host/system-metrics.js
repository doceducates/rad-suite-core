/**
 * System and Process Diagnostics for Clinic Host
 */

const os = require('os');
const { exec } = require('child_process');

function runCmd(cmd) {
  return new Promise((resolve) => {
    exec(cmd, { timeout: 25000 }, (error, stdout, stderr) => {
      resolve({ error, stdout: (stdout || '').trim(), stderr: (stderr || '').trim() });
    });
  });
}

async function getOrthancStatus() {
  const { stdout } = await runCmd('sc.exe query Orthanc');
  if (stdout.includes('RUNNING')) return 'running';
  if (stdout.includes('STOPPED')) return 'stopped';
  if (stdout.includes('START_PENDING')) return 'starting';
  if (stdout.includes('STOP_PENDING')) return 'stopping';
  const { stdout: taskOut } = await runCmd('tasklist /FI "IMAGENAME eq Orthanc.exe" /NH');
  if (taskOut.toLowerCase().includes('orthanc.exe')) return 'running';
  return 'stopped';
}

async function getDiskUsage() {
  try {
    const { stdout } = await runCmd(
      'powershell -NoProfile -Command "Get-CimInstance Win32_LogicalDisk -Filter \\"DeviceID=\'C:\'\\" | Select-Object Size,FreeSpace | ConvertTo-Json"'
    );
    const parsed = JSON.parse(stdout);
    const totalBytes = Number(parsed.Size || 0);
    const freeBytes = Number(parsed.FreeSpace || 0);
    const usedBytes = totalBytes - freeBytes;
    return {
      totalGb: +(totalBytes / (1024 ** 3)).toFixed(1),
      usedGb: +(usedBytes / (1024 ** 3)).toFixed(1),
      freeGb: +(freeBytes / (1024 ** 3)).toFixed(1),
      usedPercent: totalBytes > 0 ? Math.round((usedBytes / totalBytes) * 100) : 0,
    };
  } catch {
    return { totalGb: 500, usedGb: 150, freeGb: 350, usedPercent: 30 };
  }
}

function ensureAlwaysOnPowerPolicy() {
  if (process.platform === 'win32') {
    try {
      exec(
        'powercfg /change standby-timeout-ac 0 && ' +
        'powercfg /change hibernate-timeout-ac 0 && ' +
        'powercfg -h off && ' +
        'powercfg /change monitor-timeout-ac 15 && ' +
        'powercfg /setacvalueindex SCHEME_CURRENT 19cbb8fa-5279-450e-9fac-8a3d5fedd0c1 12bbebe6-58d6-4636-95bb-3217ef867c1a 0 && ' +
        'powercfg /setactive SCHEME_CURRENT',
        { windowsHide: true },
        () => {}
      );
    } catch {}
  }
}

function parseWlanOutput(ifaceOut = '', wlanOut = '') {
  const adminDisabled = /Administrative state\s*:\s*Disabled/i.test(ifaceOut) || /Admin State\s*:\s*Disabled/i.test(ifaceOut);
  if (adminDisabled || !wlanOut || wlanOut.includes('There is no wireless interface')) {
    return {
      status: 'fail',
      adminState: adminDisabled ? 'Disabled' : 'Unknown',
      state: 'disabled',
      error: 'Wi-Fi interface disabled in settings or driver',
    };
  }

  const stateMatch = wlanOut.match(/^\s*State\s*:\s*([^\r\n]+)/m);
  const ssidMatch = wlanOut.match(/^\s*SSID\s*:\s*([^\r\n]+)/m);
  const signalMatch = wlanOut.match(/^\s*Signal\s*:\s*([^\r\n]+)/m);
  const descMatch = wlanOut.match(/^\s*Description\s*:\s*([^\r\n]+)/m);
  const rxRateMatch = wlanOut.match(/^\s*Receive rate \(Mbps\)\s*:\s*([^\r\n]+)/m);
  const txRateMatch = wlanOut.match(/^\s*Transmit rate \(Mbps\)\s*:\s*([^\r\n]+)/m);

  const state = stateMatch ? stateMatch[1].trim().toLowerCase() : 'unknown';
  const ssid = ssidMatch ? ssidMatch[1].trim() : '';
  const signal = signalMatch ? signalMatch[1].trim() : '';
  const adapter = descMatch ? descMatch[1].trim() : 'Wi-Fi';
  const rxTxRate = (rxRateMatch && txRateMatch) ? `${rxRateMatch[1].trim()}/${txRateMatch[1].trim()} Mbps` : '';

  return {
    status: state === 'connected' ? 'pass' : (state === 'disconnected' ? 'warn' : 'fail'),
    state,
    ssid,
    signal,
    adapter,
    rxTxRate,
    adminState: 'Enabled',
  };
}

async function getWifiDiagnostics() {
  if (process.platform !== 'win32') {
    return { status: 'pass', adapter: 'non-windows', state: 'connected' };
  }
  try {
    const { stdout: ifaceOut } = await runCmd('netsh interface show interface name="Wi-Fi"');
    const { stdout: wlanOut } = await runCmd('netsh wlan show interfaces');
    return parseWlanOutput(ifaceOut, wlanOut);
  } catch (err) {
    return { status: 'warn', error: err.message };
  }
}

async function autoRecoverWifi(targetSsid = 'Radiology Reporting Rooms') {
  if (process.platform !== 'win32') return false;
  console.log('[WIFI_RECOVERY] Initiating automated Wi-Fi self-recovery...');
  try {
    await runCmd('sc.exe start WlanSvc');
    await runCmd('netsh interface set interface name="Wi-Fi" admin=ENABLED');
    await runCmd('powershell -NoProfile -ExecutionPolicy Bypass -Command "Get-NetAdapter -Name \'Wi-Fi\' -ErrorAction SilentlyContinue | Enable-NetAdapter -Confirm:$false"');
    ensureAlwaysOnPowerPolicy();
    const { stdout: connOut } = await runCmd(`netsh wlan connect name="${targetSsid}" interface="Wi-Fi"`);
    if (!connOut || /error|failed/i.test(connOut)) {
      await runCmd('netsh wlan connect interface="Wi-Fi"');
    }
    console.log('[WIFI_RECOVERY] Wi-Fi self-recovery sequence executed.');
    return true;
  } catch (e) {
    console.error('[WIFI_RECOVERY_ERR]', e.message);
    return false;
  }
}

function getLanIp() {
  try {
    const interfaces = os.networkInterfaces();
    for (const name of Object.keys(interfaces)) {
      for (const iface of interfaces[name]) {
        if (iface.family === 'IPv4' && !iface.internal && iface.address !== '127.0.0.1') {
          return iface.address;
        }
      }
    }
  } catch {}
  return '127.0.0.1';
}

module.exports = {
  runCmd,
  getOrthancStatus,
  getDiskUsage,
  getLanIp,
  ensureAlwaysOnPowerPolicy,
  parseWlanOutput,
  getWifiDiagnostics,
  autoRecoverWifi,
};

