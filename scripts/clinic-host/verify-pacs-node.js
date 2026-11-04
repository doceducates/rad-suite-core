#!/usr/bin/env node
/**
 * Standalone Verification & Health Check Tool for Clinic PACS Node
 * Run directly with: node scripts/clinic-host/verify-pacs-node.js
 * 
 * Verifies all findings and invariants:
 * - Hospital PACS socket (172.29.43.250:8040)
 * - Orthanc config invariants (C-GET only, AET=RADIANT)
 * - Cloud Rad Suite API connection (https://radiology.sehatai.org)
 */

const fs = require('fs');
const path = require('path');
const net = require('net');
const https = require('https');
const http = require('http');

const PACS_HOST = '172.29.43.250';
const PACS_PORT = 8040;
const PACS_AET = 'HMIS_PACS';
const LOCAL_AET = 'RADIANT';

console.log('====================================================');
console.log('   CLINIC PACS NODE & INTEGRATION VERIFICATION TOOL  ');
console.log('====================================================\n');

let passCount = 0;
let failCount = 0;

function report(name, success, detail) {
  if (success) {
    passCount++;
    console.log(`[PASS] ${name}`);
    if (detail) console.log(`       └─ ${detail}`);
  } else {
    failCount++;
    console.log(`[FAIL] ${name}`);
    if (detail) console.log(`       └─ ${detail}`);
  }
}

// 1. Verify orthanc.json invariants
function checkOrthancConfig() {
  const possiblePaths = [
    path.join(__dirname, 'orthanc.json'),
    path.join(__dirname, '..', '..', 'Orthanc', 'orthanc.json'),
    'C:\\MedicalSandbox\\Orthanc\\orthanc.json'
  ];

  let configPath = possiblePaths.find((p) => fs.existsSync(p));
  if (!configPath) {
    report('Orthanc Configuration File', false, 'orthanc.json not found in expected paths');
    return;
  }

  try {
    const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));

    // Check Calling AET
    const aetValid = config.DicomAet === LOCAL_AET;
    report(
      'Calling AE Title Invariant',
      aetValid,
      `Expected "${LOCAL_AET}", found "${config.DicomAet}" (Firewall whitelist requirement)`
    );

    // Check C-GET Default
    const defaultRetrieveValid = config.DicomDefaultRetrieveMethod === 'C-GET';
    report(
      'Default Retrieve Method Invariant',
      defaultRetrieveValid,
      `Expected "C-GET", found "${config.DicomDefaultRetrieveMethod}"`
    );

    // Check Modality Entry
    const modality = config.DicomModalities?.[PACS_AET];
    if (modality) {
      const modalityValid =
        modality.Host === PACS_HOST &&
        modality.Port === PACS_PORT &&
        modality.RetrieveMethod === 'C-GET' &&
        modality.AllowCMove === false;

      report(
        'Hospital PACS Modality Definition',
        modalityValid,
        `Host: ${modality.Host}:${modality.Port}, RetrieveMethod: ${modality.RetrieveMethod}, AllowCMove: ${modality.AllowCMove}`
      );
    } else {
      report('Hospital PACS Modality Definition', false, `Modality "${PACS_AET}" not defined in orthanc.json`);
    }
  } catch (err) {
    report('Orthanc Config Syntax', false, err.message);
  }
}

// 2. Check Hospital PACS TCP Reachability
async function checkPacsTcp() {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const socket = new net.Socket();
    let resolved = false;

    socket.setTimeout(2500);

    socket.on('connect', () => {
      const latency = Date.now() - t0;
      resolved = true;
      socket.destroy();
      report(
        `Hospital PACS TCP Link (${PACS_HOST}:${PACS_PORT})`,
        true,
        `Connected in ${latency}ms via Ethernet`
      );
      resolve();
    });

    socket.on('timeout', () => {
      if (!resolved) {
        resolved = true;
        socket.destroy();
        report(
          `Hospital PACS TCP Link (${PACS_HOST}:${PACS_PORT})`,
          false,
          'Connection timed out. Check that the hospital Ethernet cable is plugged in.'
        );
        resolve();
      }
    });

    socket.on('error', (err) => {
      if (!resolved) {
        resolved = true;
        socket.destroy();
        report(
          `Hospital PACS TCP Link (${PACS_HOST}:${PACS_PORT})`,
          false,
          `Error: ${err.message}. Verify hospital network adapter is active.`
        );
        resolve();
      }
    });

    socket.connect(PACS_PORT, PACS_HOST);
  });
}

// 3. Check Cloud Rad Suite VPS Connectivity
async function checkCloudVps() {
  return new Promise((resolve) => {
    const req = https.get('https://radiology.sehatai.org/api/health', {
      timeout: 5000,
      headers: { 'User-Agent': 'ClinicNodeVerifier/1.0' },
    }, (res) => {
      const isOk = res.statusCode >= 200 && res.statusCode < 400;
      report(
        'Cloud Rad Suite VPS (https://radiology.sehatai.org)',
        isOk,
        `HTTP Status: ${res.statusCode} (Reachable)`
      );
      resolve();
    });

    req.on('timeout', () => {
      req.destroy();
      report('Cloud Rad Suite VPS', false, 'Request timed out to https://radiology.sehatai.org');
      resolve();
    });

    req.on('error', (err) => {
      report('Cloud Rad Suite VPS', false, err.message);
      resolve();
    });
  });
}

async function run() {
  console.log('1. Checking Configuration Invariants...');
  checkOrthancConfig();

  console.log('\n2. Testing Network Connectivity...');
  await checkPacsTcp();
  await checkCloudVps();

  console.log('\n----------------------------------------------------');
  console.log(`Summary: ${passCount} Passed, ${failCount} Failed`);
  console.log('----------------------------------------------------');

  if (failCount === 0) {
    console.log('✓ All PACS invariants and network links verified successfully!\n');
    process.exit(0);
  } else {
    console.log('! Review the failed checks above. When in clinic, ensure Ethernet is connected.\n');
    process.exit(0); // Exit 0 so it can be called safely without breaking scripts
  }
}

run();
