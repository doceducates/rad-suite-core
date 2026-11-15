/**
 * wifi-hopper.js
 * Automatic, defensive Wi-Fi network hopping between Internet and Hospital Intranet.
 * Ensures the node only hops when Ethernet is down, performs the task, and ALWAYS restores Internet Wi-Fi.
 */

const { execSync } = require('child_process');
const net = require('net');
const fs = require('fs');
const path = require('path');
const os = require('os');

function exec(cmd) {
  try {
    return execSync(cmd, { encoding: 'utf8', timeout: 15000, windowsHide: true }).trim();
  } catch {
    return '';
  }
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function getKnownNetworks(config) {
  if (Array.isArray(config?.knownNetworks) && config.knownNetworks.length > 0) {
    return config.knownNetworks;
  }
  const possible = [
    path.join(__dirname, 'known-networks.json'),
    path.join(__dirname, '..', 'config', 'known-networks.json'),
    'C:\\MedicalSandbox\\config\\known-networks.json',
  ];
  for (const p of possible) {
    try {
      if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, 'utf8'));
    } catch {}
  }
  return [];
}

function saveKnownNetworks(networks) {
  try {
    const p1 = path.join(__dirname, 'known-networks.json');
    fs.writeFileSync(p1, JSON.stringify(networks, null, 2), 'utf8');
    const p2 = 'C:\\MedicalSandbox\\config\\known-networks.json';
    if (fs.existsSync(path.dirname(p2))) {
      fs.writeFileSync(p2, JSON.stringify(networks, null, 2), 'utf8');
    }
  } catch {}
}

function connectWithCredentials(ssid, password) {
  if (!ssid || !password) return false;
  const tmpXml = path.join(os.tmpdir(), `wlan_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.xml`);
  const profileXml = `<?xml version="1.0"?>
<WLANProfile xmlns="http://www.microsoft.com/networking/WLAN/profile/v1">
  <name>${ssid}</name>
  <SSIDConfig><SSID><name>${ssid}</name></SSID></SSIDConfig>
  <connectionType>ESS</connectionType>
  <connectionMode>auto</connectionMode>
  <MSM>
    <security>
      <authEncryption>
        <authentication>WPA2PSK</authentication>
        <encryption>AES</encryption>
        <useOneX>false</useOneX>
      </authEncryption>
      <sharedKey>
        <keyType>passPhrase</keyType>
        <protected>false</protected>
        <keyMaterial>${password}</keyMaterial>
      </sharedKey>
    </security>
  </MSM>
</WLANProfile>`;

  try {
    fs.writeFileSync(tmpXml, profileXml, 'utf8');
    exec(`netsh wlan add profile filename="${tmpXml}" user=all`);
    try { fs.unlinkSync(tmpXml); } catch {}
    exec(`netsh wlan connect name="${ssid}"`);
    return true;
  } catch {
    try { fs.unlinkSync(tmpXml); } catch {}
    return false;
  }
}

async function autoRecoverWifi(config) {
  const status = getWifiStatus();
  if (status.state === 'connected') return true;

  const networks = getKnownNetworks(config);
  if (!networks || !networks.length) return false;

  const visibleRaw = exec('netsh wlan show networks');
  const visible = (visibleRaw.match(/SSID \d+ : (.+)/g) || []).map((s) => s.replace(/SSID \d+ : /, '').trim());

  for (const net of networks) {
    if (!net.ssid || !net.password) continue;
    const isVisible = visible.some((v) => v.toLowerCase() === net.ssid.toLowerCase());
    if (isVisible || networks.length === 1) {
      console.log(`[WIFI_RECOVERY] Attempting auto-recovery for "${net.ssid}"...`);
      connectWithCredentials(net.ssid, net.password);
      for (let i = 0; i < 6; i++) {
        await sleep(1000);
        const st = getWifiStatus();
        if (st.state === 'connected' && st.ssid.toLowerCase() === net.ssid.toLowerCase()) {
          console.log(`[WIFI_RECOVERY] Successfully restored connection to "${net.ssid}".`);
          return true;
        }
      }
    }
  }
  return false;
}

function probePacsTcp(host = '172.29.43.250', port = 8040, timeoutMs = 2000) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let resolved = false;

    socket.setTimeout(timeoutMs);
    socket.once('connect', () => {
      resolved = true;
      socket.destroy();
      resolve(true);
    });
    socket.once('timeout', () => {
      if (!resolved) {
        resolved = true;
        socket.destroy();
        resolve(false);
      }
    });
    socket.once('error', () => {
      if (!resolved) {
        resolved = true;
        socket.destroy();
        resolve(false);
      }
    });
    socket.connect(port, host);
  });
}

function getWifiStatus() {
  const out = exec('netsh wlan show interfaces');
  const ssidMatch = out.match(/^\s*SSID\s*:\s*(.+)$/m);
  const stateMatch = out.match(/^\s*State\s*:\s*(.+)$/m);
  return {
    state: stateMatch ? stateMatch[1].trim() : 'unknown',
    ssid: ssidMatch ? ssidMatch[1].trim() : 'none',
  };
}

async function connectWifi(profileName, maxWaitSeconds = 12) {
  exec(`netsh wlan connect name="${profileName}"`);
  for (let i = 1; i <= maxWaitSeconds; i++) {
    await sleep(1000);
    const status = getWifiStatus();
    if (status.state === 'connected' && status.ssid.toLowerCase() === profileName.toLowerCase()) {
      return true;
    }
  }
  return false;
}

/**
 * Executes a task with automatic fail-safe Wi-Fi hopping if Ethernet is down.
 */
async function withWifiHopper(config, taskFn) {
  const hoppingCfg = config.wifiHopping || {};
  if (hoppingCfg.enabled === false) {
    return await taskFn();
  }

  const pacsHost = config.pacs?.host || '172.29.43.250';
  const pacsPort = config.pacs?.port || 8040;
  const isPacsDirectlyReachable = await probePacsTcp(pacsHost, pacsPort, 1500);

  // If PACS is already reachable (Ethernet cable is plugged in), execute normally
  if (isPacsDirectlyReachable) {
    return await taskFn();
  }

  const internetSsid = hoppingCfg.internetSsid || 'Radiology Reporting Rooms';
  const hmisSsid = hoppingCfg.hmisSsid || 'HMIS (SHC&ME)';
  const maxDwellMs = Math.min(300000, Math.max(60000, (hoppingCfg.maxDwellSeconds || 180) * 1000));

  console.log(`[WIFI_HOPPER] PACS unreachable via Ethernet. Initiating fail-safe hop to "${hmisSsid}"...`);

  let taskResult = null;
  const connectedToHmis = await connectWifi(hmisSsid, 10);
  if (!connectedToHmis) {
    console.warn(`[WIFI_HOPPER] Failed to connect to "${hmisSsid}". Aborting hop.`);
    return null;
  }

  try {
    // Run task with a strict maximum watchdog timeout
    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error('Wi-Fi hop dwell timeout expired')), maxDwellMs)
    );
    taskResult = await Promise.race([taskFn(), timeoutPromise]);
  } catch (err) {
    console.error(`[WIFI_HOPPER_ERR] Error during hopped execution: ${err.message}`);
  } finally {
    console.log(`[WIFI_HOPPER] Restoring primary Internet Wi-Fi ("${internetSsid}")...`);
    let restored = false;
    for (let attempt = 1; attempt <= 3; attempt++) {
      restored = await connectWifi(internetSsid, 10);
      if (restored) break;
      await sleep(1500);
    }
    if (!restored) {
      console.error(`[WIFI_HOPPER_CRITICAL] Force-reconnecting to "${internetSsid}"...`);
      exec(`netsh wlan connect name="${internetSsid}"`);
    } else {
      console.log(`[WIFI_HOPPER] Successfully restored "${internetSsid}".`);
    }
  }

  return taskResult;
}

module.exports = {
  probePacsTcp,
  getWifiStatus,
  connectWifi,
  withWifiHopper,
  getKnownNetworks,
  saveKnownNetworks,
  connectWithCredentials,
  autoRecoverWifi,
};
