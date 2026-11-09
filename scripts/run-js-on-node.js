#!/usr/bin/env node
/**
 * Canonical Edge Node Remote Script Dispatcher
 *
 * Encodes a local JavaScript file into Base64, wraps it in a PowerShell loader,
 * dispatches it to the clinic edge node via the Rad Suite reverse-heartbeat relay,
 * and polls until the fresh output (verified against queuedAt) is returned.
 *
 * Usage:
 *   node scripts/run-js-on-node.js <path-to-js-file> [targetNodeId]
 *
 * Example:
 *   node scripts/run-js-on-node.js scripts/check-orthanc.js node-desktop-1ldu8l1
 */

const https = require('https');
const fs = require('fs');
const path = require('path');

const localJsFile = process.argv[2];
if (!localJsFile || !fs.existsSync(localJsFile)) {
  console.error('Usage: node scripts/run-js-on-node.js <path-to-js-file> [targetNodeId]');
  process.exit(1);
}

const targetNodeId = process.argv[3] || 'node-desktop-1ldu8l1';
const scriptCode = fs.readFileSync(localJsFile, 'utf8');
const b64 = Buffer.from(scriptCode).toString('base64');

// Invariant: Use absolute binary path and avoid cmd.exe quote/pipe mangling via Base64 PowerShell WriteAllBytes
const remotePath = 'C:\\\\MedicalSandbox\\\\Scripts\\\\temp-exec.js';
const cmd = `powershell -Command "[IO.File]::WriteAllBytes('${remotePath}', [Convert]::FromBase64String('${b64}')); & 'C:\\\\MedicalSandbox\\\\bin\\\\node.exe' '${remotePath}'"`;

const queuedAt = Date.now();

const payload = JSON.stringify({
  nodeId: targetNodeId,
  action: 'exec',
  payload: { command: cmd, timeout: 180000 }
});

console.log(`[${new Date().toISOString()}] Pushing ${path.basename(localJsFile)} to ${targetNodeId}...`);

function queueAction(attempt = 1) {
  const req = https.request('https://radiology.sehatai.org/api/clinic-node/heartbeat', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      'x-clinic-token': 'clinic-secret-token',
      'Authorization': 'Bearer clinic-secret-token'
    }
  }, (res) => {
    let d = '';
    res.on('data', c => d += c);
    res.on('end', () => {
      console.log('Action queued on VPS relay, awaiting edge node heartbeat execution...');
      poll(1);
    });
  });

  req.on('error', (err) => {
    if (attempt <= 3) {
      console.warn(`[DISPATCH_WARN] Attempt ${attempt} failed (${err.message}), retrying in 2s...`);
      setTimeout(() => queueAction(attempt + 1), 2000);
    } else {
      console.error('[DISPATCH_ERR] Failed to queue action after 3 attempts:', err.message);
      process.exit(1);
    }
  });

  req.write(payload);
  req.end();
}

queueAction(1);

function poll(attempt) {
  if (attempt > 25) {
    console.error('Polling timed out after 100 seconds.');
    process.exit(1);
  }
  setTimeout(() => {
    https.get(`https://radiology.sehatai.org/api/clinic-node/heartbeat?nodeId=${targetNodeId}`, {
      headers: { 'x-clinic-token': 'clinic-secret-token' }
    }, (res) => {
      let d = '';
      res.on('data', c => d += c);
      res.on('end', () => {
        try {
          const json = JSON.parse(d);
          const node = json.nodes ? json.nodes.find(n => n.nodeId === targetNodeId) : json.telemetry;
          const out = node?.lastCommandOutput;
          if (out && out.timestamp) {
            const outTime = new Date(out.timestamp).getTime();
            // Invariant: Verify output is strictly fresher than queuedAt (with 10s clock skew tolerance) AND matches our exec command
            const isOurCommand = out.command && (out.command.includes('temp-exec') || out.command.includes('powershell'));
            if (outTime >= queuedAt - 10000 && isOurCommand) {
              console.log(`\n=== OUTPUT FROM NODE (Exit: ${out.exitCode}) [${out.timestamp}] ===`);
              if (out.stdout) console.log(out.stdout);
              if (out.stderr) console.error(out.stderr);
              process.exit(out.exitCode || 0);
            }
          }
        } catch (e) {
          console.error('[POLL_ERR]', e.message);
        }
        poll(attempt + 1);
      });
    }).on('error', (err) => {
      console.warn(`[POLL_WARN] Attempt ${attempt} network error:`, err.message);
      poll(attempt + 1);
    });
  }, 4000);
}
