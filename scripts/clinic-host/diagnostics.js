/**
 * Pre-Flight Diagnostic Probes for Clinic PC Edge Node
 * Tests: Orthanc HTTP API, Orthanc DICOM SCP, S3 SigV4 PUT, Hospital PACS link, Disk space.
 */

const http = require('http');
const net = require('net');

function probeTcp(host, port, timeoutMs = 2500) {
  return new Promise((resolve) => {
    const start = Date.now();
    const socket = new net.Socket();
    let responded = false;

    socket.setTimeout(timeoutMs);
    socket.once('connect', () => {
      responded = true;
      socket.end();
      setTimeout(() => { try { socket.destroy(); } catch {} }, 50);
      resolve({ success: true, latencyMs: Date.now() - start });
    });
    socket.once('timeout', () => {
      responded = true;
      socket.destroy();
      resolve({ success: false, error: 'Connection timed out' });
    });
    socket.once('error', (err) => {
      if (!responded) {
        responded = true;
        resolve({ success: false, error: err.message });
      }
    });
    socket.connect(port, host);
  });
}

async function runPreFlightDiagnostics(config, s3UploadFn, getDiskUsageFn) {
  const orthancPort = config.orthancHttpPort || 18042;
  const pacsHost = (config.pacs && config.pacs.host) || '172.29.43.250';
  const pacsPort = (config.pacs && config.pacs.port) || 8040;

  // 1. Orthanc HTTP Probe
  let orthancHttp = { status: 'fail', error: 'Unknown' };
  try {
    const t0 = Date.now();
    const systemJson = await new Promise((resolve, reject) => {
      const req = http.get(`http://127.0.0.1:${orthancPort}/system`, (res) => {
        if (res.statusCode !== 200) return reject(new Error(`HTTP ${res.statusCode}`));
        let raw = '';
        res.on('data', (d) => (raw += d));
        res.on('end', () => {
          try {
            resolve(JSON.parse(raw));
          } catch (e) {
            reject(e);
          }
        });
      });
      req.on('error', reject);
      req.setTimeout(3000, () => req.destroy(new Error('Timeout')));
    });
    orthancHttp = {
      status: 'pass',
      latencyMs: Date.now() - t0,
      version: systemJson.Version || '1.12.x',
    };
  } catch (e) {
    orthancHttp = { status: 'fail', error: e.message };
  }

  // 2. Orthanc DICOM Port Probe
  const dicomPort = config.orthancDicomPort || 11115;
  const dicomProbe = await probeTcp('127.0.0.1', dicomPort, 2000);
  const orthancDicom = dicomProbe.success
    ? { status: 'pass', port: dicomPort }
    : { status: 'fail', port: dicomPort, error: dicomProbe.error };

  // 3. S3 Write Probe
  let s3Write = { status: 'fail' };
  try {
    const t0 = Date.now();
    const pingBuf = Buffer.from(`RAD_DIAGNOSTICS_${Date.now()}`);
    await s3UploadFn(config, `_diagnostics/probe_${Date.now()}.txt`, pingBuf, 'text/plain');
    s3Write = {
      status: 'pass',
      latencyMs: Date.now() - t0,
      bucket: config.s3?.bucket || 'rad-suite',
    };
  } catch (e) {
    s3Write = { status: 'fail', error: e.message, bucket: config.s3?.bucket };
  }

  // 4. Hospital PACS Probe
  const pacsProbe = await probeTcp(pacsHost, pacsPort, 2500);
  const hospitalPacs = pacsProbe.success
    ? { status: 'pass', host: pacsHost, port: pacsPort, latencyMs: pacsProbe.latencyMs }
    : { status: 'fail', host: pacsHost, port: pacsPort, error: pacsProbe.error };

  // 5. Disk Check
  let disk = { status: 'pass', freeGb: 100, usedPercent: 50 };
  try {
    const diskUsage = await getDiskUsageFn();
    disk = {
      status: diskUsage.usedPercent > 90 ? 'warn' : 'pass',
      freeGb: diskUsage.freeGb,
      usedPercent: diskUsage.usedPercent,
    };
  } catch (e) {
    disk = { status: 'warn', freeGb: 0, usedPercent: 100 };
  }

  // 6. Wi-Fi Connectivity & Adapter Health Check
  let wifi = { status: 'pass', state: 'connected' };
  try {
    const metrics = require('./system-metrics');
    if (metrics.getWifiDiagnostics) {
      wifi = await metrics.getWifiDiagnostics();
    }
  } catch (e) {
    wifi = { status: 'warn', error: e.message };
  }

  return {
    timestamp: new Date().toISOString(),
    orthancHttp,
    orthancDicom,
    s3Write,
    hospitalPacs,
    disk,
    wifi,
  };
}

module.exports = {
  runPreFlightDiagnostics,
  probeTcp,
};

