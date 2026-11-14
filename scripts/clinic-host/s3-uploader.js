/**
 * Standalone AWS SigV4 S3 Uploader for Clinic Node Edge Agent
 * Zero external CLI or npm package dependencies
 */

const http = require('http');
const https = require('https');
const crypto = require('crypto');
const dns = require('dns');

if (typeof dns.setDefaultResultOrder === 'function') {
  dns.setDefaultResultOrder('ipv4first');
}

const httpsAgent = new https.Agent({ keepAlive: true, keepAliveMsecs: 60000, maxSockets: 10 });
const httpAgent = new http.Agent({ keepAlive: true, keepAliveMsecs: 60000, maxSockets: 10 });

function s3UploadSingle(config, keyPath, buffer, contentType = 'application/dicom') {
  return new Promise((resolve, reject) => {
    const creds = config.s3 || config;
    const cleanKey = keyPath.replace(/^\/+/, '');
    const endpointUrl = new URL(`${creds.endpoint.replace(/\/+$/, '')}/${creds.bucket}/${cleanKey}`);

    const now = new Date();
    const dateStamp = now.toISOString().replace(/[:-]|\.\d{3}/g, '').slice(0, 8);
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');

    const hmac = (k, s) => crypto.createHmac('sha256', k).update(s).digest();
    const hash = (b) => crypto.createHash('sha256').update(b).digest('hex');

    const payloadHash = hash(buffer);
    const headers = {
      host: endpointUrl.host,
      'content-length': String(buffer.length),
      'content-type': contentType,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
      'User-Agent': 'RadSuite-ClinicEdge/1.0',
    };

    const canonicalHeaders = `content-length:${headers['content-length']}\ncontent-type:${headers['content-type']}\nhost:${headers.host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amzDate}\n`;
    const signedHeaders = 'content-length;content-type;host;x-amz-content-sha256;x-amz-date';
    const canonicalRequest = `PUT\n${endpointUrl.pathname}\n\n${canonicalHeaders}\n${signedHeaders}\n${payloadHash}`;

    const credentialScope = `${dateStamp}/${creds.region || 'us-east-1'}/s3/aws4_request`;
    const stringToSign = `AWS4-HMAC-SHA256\n${amzDate}\n${credentialScope}\n${hash(canonicalRequest)}`;

    const kDate = hmac(`AWS4${creds.secretAccessKey}`, dateStamp);
    const kRegion = hmac(kDate, creds.region || 'us-east-1');
    const kService = hmac(kRegion, 's3');
    const kSigning = hmac(kService, 'aws4_request');
    const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');

    headers['Authorization'] = `AWS4-HMAC-SHA256 Credential=${creds.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

    const client = endpointUrl.protocol === 'https:' ? https : http;
    const agent = endpointUrl.protocol === 'https:' ? httpsAgent : httpAgent;
    const req = client.request(endpointUrl, { method: 'PUT', headers, agent, timeout: 45000 }, (res) => {
      let respBody = '';
      res.on('data', (d) => (respBody += d));
      res.on('end', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve({ success: true, statusCode: res.statusCode });
        } else {
          reject(new Error(`S3 Error HTTP ${res.statusCode}: ${respBody}`));
        }
      });
    });

    req.on('timeout', () => {
      req.destroy(new Error('ETIMEDOUT: S3 upload timed out'));
    });
    req.on('error', reject);
    req.write(buffer);
    req.end();
  });
}

async function s3UploadSingleTarget(targetCreds, keyPath, buffer, contentType, maxRetries = 3) {
  let lastErr;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await s3UploadSingle({ s3: targetCreds }, keyPath, buffer, contentType);
    } catch (err) {
      lastErr = err;
      const isRetryable =
        err.code === 'ETIMEDOUT' ||
        err.code === 'ECONNRESET' ||
        err.code === 'ENOTFOUND' ||
        err.code === 'EAI_AGAIN' ||
        (err.message && (
          err.message.includes('503') ||
          err.message.includes('SlowDown') ||
          err.message.includes('429') ||
          err.message.includes('500') ||
          err.message.includes('ECONNRESET') ||
          err.message.includes('ETIMEDOUT')
        ));

      if (attempt < maxRetries && isRetryable) {
        const backoff = (attempt + 1) * 1500 + Math.floor(Math.random() * 500);
        await new Promise((resolve) => setTimeout(resolve, backoff));
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

async function uploadToStaging(config, inst, buffer) {
  const baseUrl = (config.radSuiteUrl || 'https://radiology.sehatai.org').replace(/\/+$/, '');
  const url = `${baseUrl}/api/clinic-node/stage-slice`;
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
    'x-slice-index': String(inst.instanceNumber || inst.sliceIndex || 0),
    'x-total-slices': String(inst.totalSlices || 0),
  };

  return new Promise((resolve, reject) => {
    const isHttps = url.startsWith('https:');
    const client = isHttps ? https : http;
    const agent = isHttps ? httpsAgent : httpAgent;
    const req = client.request(url, { method: 'POST', headers, agent, timeout: 15000 }, (res) => {
      res.on('data', () => {});
      res.on('end', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve({ success: true, staged: true });
        } else {
          reject(new Error(`Staging HTTP ${res.statusCode}`));
        }
      });
    });
    req.on('timeout', () => { req.destroy(new Error('Staging ETIMEDOUT')); });
    req.on('error', reject);
    req.write(buffer);
    req.end();
  });
}

async function uploadSeriesZipToStaging(config, seriesMeta, zipBuffer) {
  const baseUrl = (config.radSuiteUrl || 'https://radiology.sehatai.org').replace(/\/+$/, '');
  const url = `${baseUrl}/api/clinic-node/stage-series-zip`;
  const headers = {
    'content-type': 'application/zip',
    'content-length': String(zipBuffer.length),
    'x-clinic-token': config.clinicNodeToken || 'clinic-secret-token',
    'x-accession': seriesMeta.accessionNumber || 'NO_ACC',
    'x-patient-name': encodeURIComponent(seriesMeta.patientName || 'PATIENT'),
    'x-patient-id': seriesMeta.patientId || '',
    'x-modality': seriesMeta.modality || 'MR',
    'x-study-date': seriesMeta.studyDate || '',
    'x-study-time': seriesMeta.studyTime || '',
    'x-study-description': encodeURIComponent(seriesMeta.studyDescription || ''),
    'x-study-uid': seriesMeta.studyUid || '',
    'x-series-number': seriesMeta.seriesNumber || '1',
    'x-series-description': encodeURIComponent(seriesMeta.seriesDescription || ''),
    'x-series-slice-count': String(seriesMeta.seriesSliceCount || 0),
    'x-total-slices': String(seriesMeta.totalStudySlices || 0),
  };

  return new Promise((resolve, reject) => {
    const isHttps = url.startsWith('https:');
    const client = isHttps ? https : http;
    const agent = isHttps ? httpsAgent : httpAgent;
    const req = client.request(url, { method: 'POST', headers, agent, timeout: 240000 }, (res) => {
      let data = '';
      res.on('data', (d) => (data += d));
      res.on('end', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          try {
            resolve(JSON.parse(data));
          } catch {
            resolve({ success: true, staged: true });
          }
        } else {
          reject(new Error(`StageSeriesZip HTTP ${res.statusCode}: ${data.slice(0, 100)}`));
        }
      });
    });
    req.on('timeout', () => { req.destroy(new Error('StageSeriesZip ETIMEDOUT')); });
    req.on('error', reject);
    req.write(zipBuffer);
    req.end();
  });
}

async function uploadStudyZipToS3(config, studyMeta, zipBuffer) {
  const creds = config.s3 || config;
  if (!creds || !creds.bucket) throw new Error('S3 credentials not configured');
  const year = (studyMeta.studyDate || '2026').slice(0, 4);
  const month = (studyMeta.studyDate || '202610').slice(4, 6);
  const mod = (studyMeta.modality || 'MR').toUpperCase();
  const acc = studyMeta.accessionNumber || 'NO_ACC';
  const pat = (studyMeta.patientName || 'PATIENT').replace(/[^a-zA-Z0-9_-]/g, '_');
  const studyUid = studyMeta.studyUid || studyMeta.studyInstanceUid || 'STUDY';
  const s3ZipKey = `dicom/${year}/${month}/${mod}/${acc}_${pat}_${studyUid}.zip`;
  const res = await s3UploadSingleTarget(creds, s3ZipKey, zipBuffer, 'application/zip', 3);
  try {
    const manifest = {
      accessionNumber: acc, patientName: studyMeta.patientName, patientId: studyMeta.patientId,
      modality: mod, studyDescription: studyMeta.studyDescription, studyDate: studyMeta.studyDate,
      studyTime: studyMeta.studyTime, studyInstanceUid: studyUid, totalSlices: studyMeta.totalSlices || 0,
      zipKey: s3ZipKey, uploadedAt: new Date().toISOString()
    };
    const s3ManifestKey = `dicom/${year}/${month}/${mod}/${acc}_${pat}_${studyUid}.manifest.json`;
    await s3UploadSingleTarget(creds, s3ManifestKey, Buffer.from(JSON.stringify(manifest, null, 2)), 'application/json', 2);
  } catch {}
  return { success: true, s3Key: s3ZipKey, res };
}

async function s3Upload(config, keyPath, buffer, contentType = 'application/dicom', maxRetries = 3, instanceData = null) {
  // 1. Fast VPS Staging First (Bypasses Telegram rate limits, uploads at line speed)
  if (instanceData && config.disableStaging !== true) {
    try {
      const staged = await uploadToStaging(config, instanceData, buffer);
      if (staged && staged.success) return staged;
    } catch {}
  }

  // INVARIANT: Loose .dcm files are strictly forbidden from S3 Cloud Storage
  if (keyPath.endsWith('.dcm') || contentType === 'application/dicom') {
    console.warn(`[S3_GUARD] Blocked loose .dcm upload for ${keyPath}. Only ZIP archives permitted in S3.`);
    return { success: false, error: 'Loose .dcm uploads prohibited in S3. Use consolidated Study ZIP.' };
  }

  const primaryCreds = config.s3 || config;
  const backupTargets = Array.isArray(config.backupS3)
    ? config.backupS3
    : config.backupS3
    ? [config.backupS3]
    : [];

  // Active dual-mirroring mode (upload to both primary and backup)
  if (config.mirrorS3 && backupTargets.length > 0) {
    const promises = [
      s3UploadSingleTarget(primaryCreds, keyPath, buffer, contentType, maxRetries),
      ...backupTargets.map((b) => s3UploadSingleTarget(b, keyPath, buffer, contentType, maxRetries)),
    ];
    const results = await Promise.allSettled(promises);
    const anySuccess = results.some((r) => r.status === 'fulfilled');
    if (!anySuccess) {
      const firstErr = results.find((r) => r.status === 'rejected')?.reason;
      throw firstErr || new Error('All S3 upload targets failed in mirror mode');
    }
    return { success: true, mirrored: true };
  }

  // Automatic Failover mode: try primary first, then fallback to backups
  try {
    return await s3UploadSingleTarget(primaryCreds, keyPath, buffer, contentType, maxRetries);
  } catch (primaryErr) {
    if (backupTargets.length === 0) {
      throw primaryErr;
    }
    console.warn(`[S3_FAILOVER] Primary S3 failed (${primaryErr.message}). Attempting backup S3 storage...`);
    for (let i = 0; i < backupTargets.length; i++) {
      try {
        const res = await s3UploadSingleTarget(backupTargets[i], keyPath, buffer, contentType, maxRetries);
        console.log(`[S3_FAILOVER_SUCCESS] Uploaded to backup S3 #${i + 1}`);
        return res;
      } catch (backupErr) {
        console.warn(`[S3_BACKUP_FAIL] Backup #${i + 1} failed: ${backupErr.message}`);
      }
    }
    throw primaryErr;
  }
}

module.exports = { s3Upload, s3UploadSingle, s3UploadSingleTarget, uploadToStaging, uploadSeriesZipToStaging, uploadStudyZipToS3 };
