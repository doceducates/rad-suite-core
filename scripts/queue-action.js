const https = require('https');

const nodeId = process.argv[2];
const action = process.argv[3];
let payloadData = { uninstallAgent: true };

if (!nodeId || !action) {
  console.log('Usage: node scripts/queue-action.js <nodeId> <action>');
  process.exit(1);
}

const req = https.request('https://radiology.sehatai.org/api/clinic-node/heartbeat', {
  method: 'PUT',
  headers: {
    'Content-Type': 'application/json',
    'x-clinic-token': 'clinic-secret-token',
  },
}, (res) => {
  let d = '';
  res.on('data', c => d += c);
  res.on('end', () => console.log('Response:', d));
});

req.on('error', err => console.error('Error:', err.message));
req.write(JSON.stringify({ nodeId, action, payload: payloadData }));
req.end();
