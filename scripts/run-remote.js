const fs = require('fs');
const https = require('https');

const scriptPath = process.argv[2];
const nodeId = process.argv[3] || 'node-desktop-1ldu8l1';

if (!scriptPath) {
  console.log('Usage: node scripts/run-remote.js <scriptPath> [nodeId]');
  process.exit(1);
}

const content = fs.readFileSync(scriptPath, 'utf8');
const b64 = Buffer.from(content).toString('base64');
const targetFile = 'C:\\MedicalSandbox\\Scripts\\remote-runner.js';

const cmd = `powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "$b=[System.Convert]::FromBase64String('${b64}'); [System.IO.File]::WriteAllBytes('${targetFile}', $b); & 'C:\\MedicalSandbox\\bin\\node.exe' '${targetFile}'"`;

const req = https.request('https://radiology.sehatai.org/api/clinic-node/heartbeat', {
  method: 'PUT',
  headers: {
    'Content-Type': 'application/json',
    'x-clinic-token': 'clinic-secret-token',
  },
}, (res) => {
  let d = '';
  res.on('data', c => d += c);
  res.on('end', () => console.log('Action queued:', d));
});

req.on('error', err => console.error('Error:', err.message));
req.write(JSON.stringify({
  nodeId,
  action: 'exec',
  payload: { command: cmd },
}));
req.end();
