/**
 * Clinic Node Automated Handshake & Discovery Client (<120 lines).
 * Handles zero-config edge registration, hardware fingerprinting, and configuration adoption.
 * AGENTS.md Rule 1: Under 250 lines. Rule 11: Inline zero-dependency.
 */

const http = require('http');
const https = require('https');
const os = require('os');
const path = require('path');
const fs = require('fs');

function getPrimaryLanIp() {
  try {
    const ifaces = os.networkInterfaces();
    for (const name of Object.keys(ifaces)) {
      for (const net of ifaces[name] || []) {
        if (net.family === 'IPv4' && !net.internal && !net.address.startsWith('127.')) {
          return net.address;
        }
      }
    }
  } catch {}
  return '';
}

function getAllMacAddresses() {
  const macs = [];
  try {
    const ifaces = os.networkInterfaces();
    for (const name of Object.keys(ifaces)) {
      for (const net of ifaces[name] || []) {
        if (net.mac && net.mac !== '00:00:00:00:00:00' && !macs.includes(net.mac)) {
          macs.push(net.mac);
        }
      }
    }
  } catch {}
  return macs;
}

function postJson(url, data, token, timeoutMs = 12000) {
  return new Promise((resolve, reject) => {
    try {
      const parsed = new URL(url);
      const client = parsed.protocol === 'https:' ? https : http;
      const payload = JSON.stringify(data);
      const req = client.request(
        parsed,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(payload),
            Authorization: `Bearer ${token}`,
            'x-clinic-token': token,
          },
          timeout: timeoutMs,
        },
        (res) => {
          let body = '';
          res.on('data', (c) => (body += c));
          res.on('end', () => {
            try {
              resolve({ statusCode: res.statusCode, data: JSON.parse(body) });
            } catch (e) {
              resolve({ statusCode: res.statusCode, raw: body });
            }
          });
        }
      );
      req.on('error', reject);
      req.on('timeout', () => {
        req.destroy();
        reject(new Error('Handshake timeout'));
      });
      req.write(payload);
      req.end();
    } catch (err) {
      reject(err);
    }
  });
}

async function performHandshake(config, saveConfigFn, scriptVersion = '2.5.0') {
  const host = (os.hostname() || 'pc').toUpperCase().trim();
  const radSuiteUrl = (config.radSuiteUrl || 'https://radiology.sehatai.org').replace(/\/+$/, '');
  const handshakeUrl = `${radSuiteUrl}/api/clinic-node/handshake`;

  const payload = {
    hostname: host,
    platform: process.platform,
    lanIp: getPrimaryLanIp(),
    macAddresses: getAllMacAddresses(),
    scriptVersion,
    requestedNodeId: config.nodeId && config.nodeId !== 'auto' ? config.nodeId : undefined,
  };

  try {
    const res = await postJson(handshakeUrl, payload, config.clinicNodeToken || 'clinic-secret-token', 15000);
    if (res.statusCode === 200 && res.data && res.data.success) {
      const resp = res.data;
      config.nodeId = resp.nodeId;
      config.name = resp.name || host;
      config.primaryHostname = host;
      if (resp.isPrimaryHarvester !== undefined) config.isPrimaryHarvester = resp.isPrimaryHarvester;
      if (resp.pacs) config.pacs = resp.pacs;
      if (resp.s3) config.s3 = resp.s3;
      if (resp.syncRules) config.syncRules = { ...config.syncRules, ...resp.syncRules };
      if (resp.harvestSchedule) config.harvestSchedule = { ...config.harvestSchedule, ...resp.harvestSchedule };
      config.needsHandshake = false;
      if (typeof saveConfigFn === 'function') saveConfigFn(config);
      console.log(`[HANDSHAKE] Registered with Cloud: Node ID = ${resp.nodeId} (role = ${resp.role || 'primary'})`);
      return { success: true, nodeId: resp.nodeId, role: resp.role, registered: true };
    }
    console.warn(`[HANDSHAKE] Server returned HTTP ${res.statusCode}:`, res.data?.error || res.raw);
  } catch (err) {
    console.warn(`[HANDSHAKE] Cloud unreachable: ${err.message}. Retrying on next cycle.`);
  }
  return { success: false, nodeId: config.nodeId, error: 'Handshake unreachable' };
}

function runCli(cfgPath = path.join(__dirname, 'agent-config.json')) {
  let cfg = { nodeId: 'auto', name: 'auto', radSuiteUrl: 'https://radiology.sehatai.org', clinicNodeToken: 'clinic-secret-token' };
  try {
    if (fs.existsSync(cfgPath)) cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8').replace(/^\uFEFF/, ''));
  } catch {}
  performHandshake(cfg, (c) => fs.writeFileSync(cfgPath, JSON.stringify(c, null, 2), 'utf8'))
    .then((r) => { console.log(JSON.stringify(r)); process.exit(r.success ? 0 : 1); })
    .catch((e) => { console.error(e.message); process.exit(1); });
}

if (require.main === module) {
  runCli();
}

module.exports = {
  getPrimaryLanIp,
  getAllMacAddresses,
  performHandshake,
  runCli,
};
