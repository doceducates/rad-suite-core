/**
 * Dedicated Case Slices Synchronizer & Verification Tool
 * Synchronizes all series and all slices of a specific accession from Orthanc to VPS Hot Staging & S3.
 * Zero external npm dependencies.
 */

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');

function loadConfig() {
  try {
    const cfgPath = path.join(__dirname, 'agent-config.json');
    if (fs.existsSync(cfgPath)) return JSON.parse(fs.readFileSync(cfgPath, 'utf8').replace(/^\uFEFF/, ''));
  } catch {}
  return {};
}

function orthancHttp(method, endpointPath, payload = null, port = 18042, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    const bodyStr = payload ? (typeof payload === 'string' ? payload : JSON.stringify(payload)) : null;
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path: endpointPath,
      method,
      headers: bodyStr ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(bodyStr) } : {},
      timeout: timeoutMs,
    }, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          try { resolve(data ? JSON.parse(data) : {}); } catch { resolve(data); }
        } else {
          reject(new Error(`Orthanc HTTP ${res.statusCode}: ${data.slice(0, 100)}`));
        }
      });
    });
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error(`Orthanc timeout on ${endpointPath}`)));
    if (bodyStr) req.write(bodyStr);
    req.end();
  });
}

function fetchOrthancBuffer(endpointPath, port = 18042) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path: endpointPath,
      method: 'GET',
      timeout: 30000,
    }, (res) => {
      if (res.statusCode !== 200) return reject(new Error(`Orthanc HTTP ${res.statusCode}`));
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve(Buffer.concat(chunks)));
    });
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error(`Timeout on ${endpointPath}`)));
    req.end();
  });
}

function stageSeriesZip(config, meta, zipBuffer) {
  const baseUrl = (config.radSuiteUrl || 'https://radiology.sehatai.org').replace(/\/+$/, '');
  const url = `${baseUrl}/api/clinic-node/stage-series-zip`;
  const parsed = new URL(url);
  const client = parsed.protocol === 'https:' ? https : http;

  const headers = {
    'content-type': 'application/zip',
    'content-length': String(zipBuffer.length),
    'x-clinic-token': config.clinicNodeToken || 'clinic-secret-token',
    'x-accession': meta.accessionNumber || 'NO_ACC',
    'x-patient-name': encodeURIComponent(meta.patientName || 'PATIENT'),
    'x-patient-id': meta.patientId || '',
    'x-modality': meta.modality || 'MR',
    'x-study-date': meta.studyDate || '',
    'x-study-time': meta.studyTime || '',
    'x-study-description': encodeURIComponent(meta.studyDescription || ''),
    'x-study-uid': meta.studyUid || '',
    'x-series-number': meta.seriesNumber || '1',
    'x-series-description': encodeURIComponent(meta.seriesDescription || ''),
    'x-series-slice-count': String(meta.seriesSliceCount || 0),
    'x-total-slices': String(meta.totalStudySlices || 0),
  };

  return new Promise((resolve, reject) => {
    const req = client.request(parsed, { method: 'POST', headers, timeout: 60000 }, (res) => {
      let data = '';
      res.on('data', (d) => (data += d));
      res.on('end', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve(true);
        } else {
          reject(new Error(`HTTP ${res.statusCode}: ${data.slice(0, 100)}`));
        }
      });
    });
    req.on('error', reject);
    req.write(zipBuffer);
    req.end();
  });
}

function stageSlice(config, inst, buffer) {
  const baseUrl = (config.radSuiteUrl || 'https://radiology.sehatai.org').replace(/\/+$/, '');
  const url = `${baseUrl}/api/clinic-node/stage-slice`;
  const parsed = new URL(url);
  const client = parsed.protocol === 'https:' ? https : http;

  const headers = {
    'content-type': 'application/dicom',
    'content-length': String(buffer.length),
    'x-clinic-token': config.clinicNodeToken || 'clinic-secret-token',
    'x-accession': inst.accessionNumber || 'NO_ACC',
    'x-patient-name': encodeURIComponent(inst.patientName || 'PATIENT'),
    'x-patient-id': inst.patientId || '',
    'x-modality': inst.modality || 'MR',
    'x-study-date': inst.studyDate || '',
    'x-study-time': inst.studyTime || '',
    'x-study-description': encodeURIComponent(inst.studyDescription || ''),
    'x-study-uid': inst.studyUid || '',
    'x-sop-uid': inst.sopUid || '',
    'x-series-number': inst.seriesNumber || '1',
    'x-series-description': encodeURIComponent(inst.seriesDescription || ''),
    'x-slice-index': String(inst.instanceNumber || 1),
    'x-total-slices': String(inst.totalSlices || 1),
  };

  return new Promise((resolve, reject) => {
    const req = client.request(parsed, { method: 'POST', headers, timeout: 20000 }, (res) => {
      res.on('data', () => {});
      res.on('end', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve(true);
        } else {
          reject(new Error(`HTTP ${res.statusCode}`));
        }
      });
    });
    req.on('error', reject);
    req.write(buffer);
    req.end();
  });
}

async function syncCase(targetAccession, filterModality = '', filterSeries = '') {
  if (!targetAccession) {
    console.error('Usage: node sync-case-slices.js <accession> [modality] [series]');
    process.exit(1);
  }

  const cleanAcc = String(targetAccession).trim().toUpperCase();
  const targetMod = (filterModality || '').trim().toUpperCase();
  const targetSer = (filterSeries || '').trim();
  const config = loadConfig();
  const port = config.orthancHttpPort || 18042;
  console.log(`[SYNC_CASE] Querying Orthanc index (port ${port}) for accession: ${cleanAcc}...`);

  const matchedStudies = [];

  // 1. Direct Orthanc Study ID check
  try {
    const directSt = await orthancHttp('GET', `/studies/${cleanAcc.toLowerCase()}`, null, port, 5000);
    if (directSt && directSt.ID) matchedStudies.push(directSt);
  } catch {}

  // 2. Query by accession number via /tools/find
  if (matchedStudies.length === 0) {
    try {
      const findIds = await orthancHttp('POST', '/tools/find', {
        Level: 'Study',
        Query: { AccessionNumber: cleanAcc },
      }, port, 8000);
      if (Array.isArray(findIds)) {
        for (const sId of findIds) {
          try {
            const st = await orthancHttp('GET', `/studies/${sId}`, null, port, 5000);
            matchedStudies.push(st);
          } catch {}
        }
      }
    } catch (e) {
      console.warn(`[SYNC_CASE] /tools/find warning:`, e.message);
    }
  }

  // 3. Fast batched recent studies scan
  if (matchedStudies.length === 0) {
    const allIds = await orthancHttp('GET', '/studies', null, port).catch(() => []);
    if (Array.isArray(allIds)) {
      const targetIds = allIds.slice(-200).reverse();
      const batchSize = 15;
      for (let i = 0; i < targetIds.length && matchedStudies.length === 0; i += batchSize) {
        const batch = targetIds.slice(i, i + batchSize);
        await Promise.all(
          batch.map(async (sId) => {
            try {
              const st = await orthancHttp('GET', `/studies/${sId}`, null, port, 4000);
              const acc = (st.MainDicomTags?.AccessionNumber || '').trim().toUpperCase();
              if (acc === cleanAcc) matchedStudies.push(st);
            } catch {}
          })
        );
      }
    }
  }

  if (matchedStudies.length === 0) {
    console.error(`[SYNC_CASE] Study with accession ${cleanAcc} not found in Orthanc.`);
    return;
  }

  console.log(`[SYNC_CASE] Found ${matchedStudies.length} study record(s) for ${cleanAcc}`);

  for (const st of matchedStudies) {
    const tags = st.MainDicomTags || {};
    const pTags = st.PatientMainDicomTags || {};
    const patientName = pTags.PatientName || 'PATIENT';
    const patientId = pTags.PatientID || '';
    const studyDesc = tags.StudyDescription || 'Study';
    const modality = (tags.Modality || 'MR').toUpperCase();
    const studyDate = tags.StudyDate || '';
    const studyTime = tags.StudyTime || '';
    const studyUid = tags.StudyInstanceUID || st.ID;

    if (targetMod && modality !== targetMod) {
      console.log(`[SYNC_CASE] Skipping study ${studyUid} (${modality} does not match filter ${targetMod})`);
      continue;
    }

    console.log(`\n========================================`);
    console.log(`Study: ${cleanAcc} | Patient: ${patientName} (${patientId}) | ${studyDesc} (${modality})`);
    console.log(`========================================`);

    const loadedSeries = [];
    let totalStudyInstances = 0;
    for (const sId of st.Series || []) {
      const ser = await orthancHttp('GET', `/series/${sId}`, null, port);
      const sTags = ser.MainDicomTags || {};
      const sNum = String(sTags.SeriesNumber || '1');
      const instances = ser.Instances || [];
      totalStudyInstances += instances.length;
      if (!targetSer || sNum === targetSer) {
        loadedSeries.push({ sId, sTags, sNum, sDesc: sTags.SeriesDescription || `Series ${sNum}`, instances });
      }
    }

    for (const item of loadedSeries) {
      const { sId, sNum, sDesc, instances } = item;

      console.log(`\n-> Series ${sNum}: ${sDesc} (${instances.length} slices)`);

      let seriesZipDone = false;
      try {
        process.stdout.write(`   Streaming series ZIP (${instances.length} slices)... `);
        const zipBuf = await fetchOrthancBuffer(`/series/${sId}/archive`, port);
        if (zipBuf && zipBuf.length > 0) {
          await stageSeriesZip(config, {
            accessionNumber: cleanAcc, patientName, patientId, modality,
            studyDescription: studyDesc, studyDate, studyTime, studyUid,
            seriesNumber: sNum, seriesDescription: sDesc,
            totalStudySlices: totalStudyInstances || instances.length,
            seriesSliceCount: instances.length,
          }, zipBuf);
          seriesZipDone = true;
          console.log(`[OK] (${(zipBuf.length / 1048576).toFixed(1)} MB streamed)`);
        }
      } catch (zErr) {
        console.log(`[FALLBACK to slice-by-slice: ${zErr.message}]`);
      }

      if (seriesZipDone) continue;

      let uploadedInSeries = 0;
      for (let i = 0; i < instances.length; i++) {
        const instId = instances[i];
        let instNum = i + 1;
        let sopUid = instId;
        try {
          const sTags = await orthancHttp('GET', `/instances/${instId}/tags?simplify`, null, port).catch(() => null);
          if (sTags) {
            if (sTags.InstanceNumber) instNum = parseInt(sTags.InstanceNumber, 10) || (i + 1);
            if (sTags.SOPInstanceUID) sopUid = sTags.SOPInstanceUID;
          }
        } catch {}

        let staged = false;
        for (let attempt = 1; attempt <= 3 && !staged; attempt++) {
          try {
            const buf = await fetchOrthancBuffer(`/instances/${instId}/file`, port);
            await stageSlice(config, {
              accessionNumber: cleanAcc,
              patientName,
              patientId,
              modality,
              studyDescription: studyDesc,
              studyDate,
              studyTime,
              studyUid,
              sopUid,
              seriesNumber: sNum,
              seriesDescription: sDesc,
              instanceNumber: instNum,
              totalSlices: totalStudyInstances || instances.length,
            }, buf);
            staged = true;
            uploadedInSeries++;
            process.stdout.write(`\r   Staged slice ${instNum}/${instances.length} [OK]`);
          } catch (err) {
            if (attempt === 3) {
              process.stdout.write(`\r   Failed slice ${instNum}/${instances.length}: ${err.message}\n`);
            } else {
              await new Promise((r) => setTimeout(r, 600));
            }
          }
        }
      }
      console.log(`\n   Series ${sNum} complete: ${uploadedInSeries}/${instances.length} slices staged.`);
    }
  }

  console.log(`\n[SYNC_CASE] Complete synchronization finished for ${cleanAcc}.`);
}

const targetAcc = process.argv[2] || '192610003737';
const targetMod = process.argv[3] || '';
const targetSer = process.argv[4] || '';
syncCase(targetAcc, targetMod, targetSer).catch((err) => {
  console.error('[SYNC_CASE_FATAL]', err);
  process.exit(1);
});
