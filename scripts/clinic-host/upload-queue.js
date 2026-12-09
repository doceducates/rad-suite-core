/**
 * In-Flight DICOM S3 Upload Queue & Live Telemetry Tracker
 * Keeps track of actively streaming studies, slice progress, and queue state.
 */

const fs = require('fs');
const path = require('path');

function getInventory() {
  try {
    return require('./local-inventory');
  } catch {
    return null;
  }
}

const SYNCED_PATH = path.join(__dirname, 'synced-studies.json');
const PIPELINE_HEARTBEAT_PATH = path.join(__dirname, 'pipeline-heartbeat.json');

let uploadQueue = [];
let activeUpload = null;
let peerInFlightStudies = [];
const trackers = new Map();

function touchPipelineProgress(accession, completed = 0, total = 0) {
  try {
    const data = {
      lastProgressTimestamp: Date.now(),
      lastSliceUploadedAt: new Date().toISOString(),
      activeAccession: accession || null,
      completedSlices: completed,
      totalSlices: total,
      pendingQueueCount: uploadQueue.length,
    };
    fs.writeFileSync(PIPELINE_HEARTBEAT_PATH, JSON.stringify(data, null, 2), 'utf8');
  } catch {}
}

function setPeerInFlightStudies(studies) {
  if (Array.isArray(studies)) {
    peerInFlightStudies = studies;
  }
}

function isClaimedByPeer(accession, modality = 'MR', myNodeId = '') {
  if (!accession) return false;
  const cleanAcc = String(accession).trim().toUpperCase();
  const cleanMod = String(modality || 'MR').trim().toUpperCase();
  const now = Date.now();
  return peerInFlightStudies.some((s) => {
    const matchAcc = String(s.accession || '').trim().toUpperCase() === cleanAcc;
    const matchMod = !s.modality || String(s.modality).trim().toUpperCase() === cleanMod;
    const matchOtherNode = !myNodeId || s.claimedBy !== myNodeId;
    const notExpired = !s.expiresAt || s.expiresAt > now;
    return matchAcc && matchMod && matchOtherNode && notExpired;
  });
}

function loadSyncedStudies() {
  try {
    if (fs.existsSync(SYNCED_PATH)) return JSON.parse(fs.readFileSync(SYNCED_PATH, 'utf8').replace(/^\uFEFF/, ''));
  } catch {}
  return [];
}

function recordSyncedStudy(st) {
  const list = loadSyncedStudies();
  const mod = (st.modality || 'MR').toUpperCase();
  const existingIdx = list.findIndex(
    (s) => s.accession === st.accession && (s.modality || 'MR').toUpperCase() === mod
  );
  const entry = {
    ...st,
    modality: mod,
    studyTime: st.studyTime || '',
    patientAge: st.patientAge || '',
    patientBirthDate: st.patientBirthDate || '',
    patientSex: st.patientSex || '',
    syncedAt: new Date().toISOString(),
    status: 'synced',
  };
  if (existingIdx >= 0) {
    const prev = list[existingIdx];
    entry.sliceCount = Math.max(Number(prev.sliceCount || 0), Number(entry.sliceCount || 0));
    entry.totalSlices = Math.max(Number(prev.totalSlices || 0), Number(entry.totalSlices || entry.sliceCount || 0));
    list[existingIdx] = { ...prev, ...entry };
  } else {
    list.unshift(entry);
    if (list.length > 500) list.pop();
  }
  try {
    fs.writeFileSync(SYNCED_PATH, JSON.stringify(list, null, 2), 'utf8');
  } catch {}
}

function isAlreadySynced(accessionOrUid, modality = null, minSlices = 0) {
  if (!accessionOrUid) return false;
  const list = loadSyncedStudies();
  const effectiveMin = minSlices > 0 ? minSlices : 5;
  return list.some((s) => {
    const matchAcc = s.accession === accessionOrUid || s.studyUid === accessionOrUid;
    if (!matchAcc || s.status !== 'synced') return false;
    if (modality && s.modality && s.modality.toUpperCase() !== String(modality).toUpperCase()) return false;
    const currentSlices = Number(s.sliceCount || 0);
    const expected = Number(s.totalSlices || s.totalPacsSlices || minSlices || 0);
    if (expected > 0 && currentSlices < expected) return false;
    if (minSlices > 0 && currentSlices < minSlices) return false;
    if (currentSlices < effectiveMin) return false;
    return true;
  });
}

function startSlice(instanceData) {
  const acc = instanceData.accessionNumber || 'NO_ACC';
  const mod = (instanceData.modality || 'MR').toUpperCase();
  const key = `${acc}_${mod}`;
  let tr = trackers.get(key) || trackers.get(acc);
  if (!tr) {
    tr = {
      key,
      accession: acc,
      patientName: instanceData.patientName || 'Unknown',
      patientId: instanceData.patientId || '',
      patientAge: instanceData.patientAge || '',
      patientBirthDate: instanceData.patientBirthDate || '',
      patientSex: instanceData.patientSex || '',
      modality: mod,
      studyDescription: instanceData.studyDescription || '',
      seriesDescription: instanceData.seriesDescription || 'Series 1',
      studyUid: instanceData.studyUid || '',
      studyDate: instanceData.studyDate || '',
      studyTime: instanceData.studyTime || '',
      completed: 0,
      total: parseInt(instanceData.totalSlices || '1', 10) || 1,
      startTime: Date.now(),
      lastSliceTime: Date.now(),
    };
    trackers.set(key, tr);
  }

  const incomingTotal = parseInt(instanceData.totalSlices || '0', 10) || 0;
  tr.total = Math.max(tr.total, incomingTotal, tr.completed + 1);
  tr.lastSliceTime = Date.now();
  if (instanceData.patientAge && !tr.patientAge) tr.patientAge = instanceData.patientAge;
  if (instanceData.patientSex && !tr.patientSex) tr.patientSex = instanceData.patientSex;
  if (instanceData.patientBirthDate && !tr.patientBirthDate) tr.patientBirthDate = instanceData.patientBirthDate;
  if (instanceData.studyTime && !tr.studyTime) tr.studyTime = instanceData.studyTime;
  if (instanceData.studyDescription && !tr.studyDescription) tr.studyDescription = instanceData.studyDescription;
  if (instanceData.seriesDescription) tr.seriesDescription = instanceData.seriesDescription;

  const pct = Math.min(99, Math.round((tr.completed / Math.max(tr.total, 1)) * 100));
  activeUpload = {
    accession: tr.accession,
    patientName: tr.patientName,
    modality: tr.modality,
    seriesDescription: tr.seriesDescription,
    completedSlices: tr.completed,
    totalSlices: tr.total,
    progressPercent: pct,
  };

  const inventory = getInventory();
  if (inventory && typeof inventory.markUploading === 'function') {
    try {
      inventory.markUploading(tr.accession, pct, {
        modality: tr.modality,
        completedSlices: tr.completed,
        totalSlices: tr.total,
      });
    } catch {}
  }

  touchPipelineProgress(tr.accession, tr.completed, tr.total);
  return tr;
}

function finishSlice(acc, modality = 'MR') {
  const key = `${acc}_${(modality || 'MR').toUpperCase()}`;
  const tr = trackers.get(key) || trackers.get(acc) || Array.from(trackers.values()).find((t) => t.accession === acc);
  if (!tr) return;

  tr.completed++;
  tr.lastSliceTime = Date.now();
  const pct = Math.min(100, Math.round((tr.completed / Math.max(tr.total, 1)) * 100));

  activeUpload = {
    accession: tr.accession,
    patientName: tr.patientName,
    modality: tr.modality,
    seriesDescription: tr.seriesDescription,
    completedSlices: tr.completed,
    totalSlices: tr.total,
    progressPercent: pct,
  };

  touchPipelineProgress(tr.accession, tr.completed, tr.total);

  const inventory = getInventory();
  if (inventory && typeof inventory.markUploading === 'function') {
    try {
      inventory.markUploading(tr.accession, pct, {
        modality: tr.modality,
        completedSlices: tr.completed,
        totalSlices: tr.total,
      });
    } catch {}
  }

  if (tr.timer) clearTimeout(tr.timer);
  if (tr.total > 0 && tr.completed >= tr.total) {
    completeStudyUpload(tr.key || acc);
  }
}

function completeStudyUpload(accOrKey, fallbackMeta = null) {
  let tr = trackers.get(accOrKey) || Array.from(trackers.values()).find((t) => t.accession === accOrKey);
  if (!tr && fallbackMeta) {
    tr = {
      key: accOrKey,
      accession: fallbackMeta.accessionNumber || fallbackMeta.accession || accOrKey,
      patientName: fallbackMeta.patientName || 'PATIENT',
      patientId: fallbackMeta.patientId || '',
      patientAge: fallbackMeta.patientAge || '',
      patientBirthDate: fallbackMeta.patientBirthDate || '',
      patientSex: fallbackMeta.patientSex || '',
      studyUid: fallbackMeta.studyUid || '',
      modality: fallbackMeta.modality || 'MR',
      studyDescription: fallbackMeta.studyDescription || '',
      studyDate: fallbackMeta.studyDate || '',
      studyTime: fallbackMeta.studyTime || '',
      completed: Number(fallbackMeta.sliceCount || fallbackMeta.totalSlices || 1),
      total: Number(fallbackMeta.totalSlices || fallbackMeta.sliceCount || 1),
    };
  }
  if (!tr) return;
  if (tr.total > 0 && tr.completed < tr.total) return;
  if (tr.timer) clearTimeout(tr.timer);
  const totalSlices = Math.max(Number(tr.total || 0), Number(tr.completed || 0));
  recordSyncedStudy({
    accession: tr.accession,
    patientName: tr.patientName,
    patientId: tr.patientId,
    patientAge: tr.patientAge || '',
    patientBirthDate: tr.patientBirthDate || '',
    patientSex: tr.patientSex || '',
    studyUid: tr.studyUid,
    modality: tr.modality,
    studyDescription: tr.studyDescription || '',
    studyDate: tr.studyDate,
    studyTime: tr.studyTime || '',
    sliceCount: tr.completed,
    totalSlices,
  });
  const inventory = getInventory();
  if (inventory && typeof inventory.markSynced === 'function') {
    try {
      inventory.markSynced(tr.accession, {
        patientName: tr.patientName,
        patientId: tr.patientId,
        patientAge: tr.patientAge || '',
        patientBirthDate: tr.patientBirthDate || '',
        patientSex: tr.patientSex || '',
        studyUid: tr.studyUid,
        modality: tr.modality,
        studyDescription: tr.studyDescription || '',
        studyDate: tr.studyDate,
        studyTime: tr.studyTime || '',
        sliceCount: tr.completed,
        totalSlices,
      });
    } catch {}
  }
  dequeueStudy(tr.accession);
  trackers.delete(tr.key);
  trackers.delete(tr.accession);
  if (activeUpload && activeUpload.accession === tr.accession) {
    activeUpload = null;
  }
  touchPipelineProgress(null, 0, 0);
}

function enqueueStudy(study) {
  if (!study || !study.accession) return;
  if (isAlreadySynced(study.accession, study.modality)) return;
  if (uploadQueue.some((q) => q.accession === study.accession)) return;
  uploadQueue.push({
    accession: study.accession,
    patientName: study.patientName || 'Unknown',
    modality: (study.modality || 'MR').toUpperCase(),
    studyDescription: study.studyDescription || '',
    totalSlices: study.totalSlices || study.numInstances || 0,
    status: 'queued',
    enqueuedAt: new Date().toISOString(),
  });
}

function dequeueStudy(accession) {
  uploadQueue = uploadQueue.filter((q) => q.accession !== accession);
}

function updateQueueStatus(accession, status) {
  const item = uploadQueue.find((q) => q.accession === accession);
  if (item) item.status = status;
}

function getActiveUpload() {
  return activeUpload;
}

function getUploadQueue() {
  return uploadQueue;
}

function setUploadQueue(q) {
  uploadQueue = q;
}

module.exports = {
  loadSyncedStudies,
  recordSyncedStudy,
  isAlreadySynced,
  startSlice,
  finishSlice,
  completeStudyUpload,
  enqueueStudy,
  dequeueStudy,
  updateQueueStatus,
  getActiveUpload,
  getUploadQueue,
  setUploadQueue,
  setPeerInFlightStudies,
  isClaimedByPeer,
  touchPipelineProgress,
};
