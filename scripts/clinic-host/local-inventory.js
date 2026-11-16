/**
 * Edge State Inventory Catalog & Two-Stage Progress Tracker for Clinic PC Node
 *
 * Tracks study lifecycle across two stages:
 *   Stage 1 (PACS -> Medical Sandbox): on_pacs -> downloading -> in_sandbox
 *   Stage 2 (Medical Sandbox -> Cloud): in_sandbox -> uploading -> synced (or failed)
 */

const fs = require('fs');
const path = require('path');

const CONFIG_DIR = fs.existsSync('C:\\MedicalSandbox\\Config')
  ? 'C:\\MedicalSandbox\\Config'
  : path.join(__dirname, 'data');
const INVENTORY_PATH = path.join(CONFIG_DIR, 'local-inventory.json');

let inMemoryInventory = null;
let activeDownload = null;
const activeDownloads = new Map();
let downloadQueue = [];

function ensureDirExists() {
  try { if (!fs.existsSync(CONFIG_DIR)) fs.mkdirSync(CONFIG_DIR, { recursive: true }); } catch {}
}
function normKey(val) { return String(val || '').trim().toUpperCase(); }
function normMod(mod) { return String(mod || 'MR').trim().toUpperCase() || 'MR'; }

function buildCompositeKey(accession, modality = 'MR') {
  const acc = normKey(accession);
  if (!acc) return '';
  const mod = normMod(modality);
  return acc.endsWith(`_${mod}`) ? acc : `${acc}_${mod}`;
}

function findStudyKey(inv, accessionOrKey, modality) {
  if (!inv || !inv.studies) return '';
  const raw = normKey(accessionOrKey);
  if (!raw) return '';
  if (inv.studies[raw]) return raw;
  const comp = buildCompositeKey(raw, modality || 'MR');
  if (inv.studies[comp]) return comp;
  const byAcc = Object.keys(inv.studies).find(
    (k) => inv.studies[k]?.accession === raw || inv.studies[k]?.studyUid === accessionOrKey
  );
  return byAcc || comp;
}

function reconcileStaleStates(inv) {
  if (!inv || !inv.studies) return false;
  let changed = false;
  const now = Date.now();
  for (const v of Object.values(inv.studies)) {
    if (!v || typeof v !== 'object') continue;
    if (v.state === 'uploading') {
      const lastAct = v.lastUploadActivity ? new Date(v.lastUploadActivity).getTime() : 0;
      if (!lastAct || (now - lastAct > 300000)) {
        v.state = (v.s3Status === 'synced') ? 'synced' : 'in_sandbox';
        v.uploadProgress = (v.s3Status === 'synced') ? 100 : 0;
        changed = true;
      }
    }
    if (v.state === 'downloading') {
      const isAct = activeDownloads.has(v.accession) || (activeDownload && activeDownload.accession === v.accession);
      const start = v.downloadStartedAt ? new Date(v.downloadStartedAt).getTime() : 0;
      if (!isAct && (!start || (now - start > 600000))) {
        v.state = (v.s3Status === 'synced') ? 'synced' : ((v.sandboxSlices || v.downloadedSlices || 0) > 0 ? 'in_sandbox' : 'on_pacs');
        changed = true;
      }
    }
  }
  return changed;
}

function loadInventory() {
  if (inMemoryInventory) return inMemoryInventory;
  try {
    if (fs.existsSync(INVENTORY_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(INVENTORY_PATH, 'utf8').replace(/^\uFEFF/, ''));
      if (parsed && typeof parsed === 'object' && parsed.studies) {
        const migrated = {};
        for (const [k, v] of Object.entries(parsed.studies)) {
          if (!v || typeof v !== 'object') continue;
          const acc = normKey(v.accession || k.split('_')[0]);
          const mod = normMod(v.modality || k.split('_')[1] || 'MR');
          const comp = `${acc}_${mod}`;
          migrated[comp] = { ...v, id: comp, accession: acc, modality: mod };
        }
        parsed.studies = migrated;
        reconcileStaleStates(parsed);
        inMemoryInventory = parsed;
        return inMemoryInventory;
      }
    }
  } catch {}
  inMemoryInventory = { version: '2.0.0', lastUpdated: new Date().toISOString(), lastPoll: null, studies: {} };
  return inMemoryInventory;
}

function saveInventory(inv) {
  ensureDirExists();
  inv.lastUpdated = new Date().toISOString();
  inMemoryInventory = inv;
  const tmpPath = `${INVENTORY_PATH}.tmp`;
  try {
    fs.writeFileSync(tmpPath, JSON.stringify(inv, null, 2), 'utf8');
    fs.renameSync(tmpPath, INVENTORY_PATH);
  } catch (e) { console.error('[INVENTORY] Atomic save failed:', e.message); }
}

function registerDiscovered(studies, pollMeta = null) {
  const inv = loadInventory();
  const now = new Date().toISOString();
  let newCount = 0;
  const newlyDiscovered = [];
  const needsSandboxDownload = [];

  if (Array.isArray(studies)) {
    for (const s of studies) {
      const acc = normKey(s.accession || s.accessionNumber);
      if (!acc) continue;
      const mod = normMod(s.modality || 'MR');
      const key = buildCompositeKey(acc, mod);
      const totalSlices = Number(s.numInstances || s.sliceCount || 0);
      const existing = inv.studies[key];

      if (!existing) {
        inv.studies[key] = {
          id: key, accession: acc, modality: mod,
          patientName: s.patientName || 'PATIENT', patientId: s.patientId || '',
          patientAge: s.patientAge || '', patientSex: s.patientSex || '', patientBirthDate: s.patientBirthDate || '',
          studyDescription: s.studyDescription || '', studyDate: s.studyDate || '', studyTime: s.studyTime || '',
          studyUid: s.studyUid || '', numSeries: (s.numSeries && Number(s.numSeries) > 1) ? Number(s.numSeries) : ((s.seriesCount && Number(s.seriesCount) > 1) ? Number(s.seriesCount) : undefined),
          totalPacsSlices: totalSlices, downloadedSlices: 0, sandboxSlices: 0, uploadedSlices: 0, sliceCount: totalSlices,
          state: 'on_pacs', s3Status: 'not_uploaded', discoveredAt: now, lastSeenOnPacsAt: now,
        };
        newCount++;
        newlyDiscovered.push(s);
        needsSandboxDownload.push(s);
      } else {
        existing.lastSeenOnPacsAt = now;
        if (totalSlices > (existing.totalPacsSlices || 0)) {
          existing.totalPacsSlices = totalSlices;
          existing.sliceCount = Math.max(existing.sliceCount || 0, totalSlices);
        }
        for (const f of ['patientName', 'patientAge', 'patientSex', 'patientBirthDate', 'studyTime', 'studyDescription']) {
          if (s[f] && (!existing[f] || existing[f] === 'PATIENT')) existing[f] = s[f];
        }
        const incomplete = totalSlices > 0 && (existing.sandboxSlices || 0) < totalSlices && existing.state !== 'synced' && existing.state !== 'uploading';
        if (existing.state === 'on_pacs' || existing.state === 'failed' || incomplete) needsSandboxDownload.push(s);
      }
    }
  }
  if (pollMeta) {
    inv.lastPoll = { polledAt: now, scope: pollMeta.scope || 'today', totalFound: Number(pollMeta.totalFound ?? (Array.isArray(studies) ? studies.length : 0)), newCount };
  }
  saveInventory(inv);
  return { added: newCount, newlyDiscovered, needsSandboxDownload };
}

function getKnownCountForDateModality(studyDate, modality = 'MR') {
  if (!studyDate) return 0;
  const inv = loadInventory();
  const mod = normMod(modality);
  return Object.values(inv.studies).filter((s) => s.studyDate === studyDate && normMod(s.modality) === mod).length;
}

function setPacsDownloadQueue(studies) {
  if (!Array.isArray(studies)) { downloadQueue = []; return; }
  downloadQueue = studies.map((s) => ({
    accession: normKey(s.accession || s.accessionNumber),
    patientName: s.patientName || 'PATIENT',
    modality: normMod(s.modality || 'MR'),
    studyDescription: s.studyDescription || '',
    studyDate: s.studyDate || '',
    totalSlices: Number(s.numInstances || s.sliceCount || 0),
    status: 'on_pacs',
    enqueuedAt: new Date().toISOString(),
  }));
}

function startPacsDownload(study) {
  const inv = loadInventory();
  const key = findStudyKey(inv, study.accession || study.accessionNumber, study.modality);
  const total = Number(study.numInstances || study.sliceCount || inv.studies[key]?.totalPacsSlices || 0);
  if (key && inv.studies[key]) {
    inv.studies[key].state = 'downloading';
    inv.studies[key].downloadStartedAt = new Date().toISOString();
    if (total > 0) inv.studies[key].totalPacsSlices = total;
    saveInventory(inv);
  }
  const acc = normKey(study.accession || study.accessionNumber);
  downloadQueue = downloadQueue.filter((q) => q.accession !== acc);
  const dlItem = {
    accession: acc,
    patientName: study.patientName || inv.studies[key]?.patientName || 'PATIENT',
    modality: normMod(study.modality || inv.studies[key]?.modality || 'MR'),
    studyDescription: study.studyDescription || inv.studies[key]?.studyDescription || '',
    downloadedSlices: 0, totalSlices: total, progressPercent: 0,
    startedAt: new Date().toISOString(),
  };
  activeDownloads.set(acc, dlItem);
  activeDownload = dlItem;
}

function updatePacsDownloadProgress(accession, downloadedSlices, totalSlices, modality = 'MR') {
  const inv = loadInventory();
  const key = findStudyKey(inv, accession, modality);
  const dl = Number(downloadedSlices || 0);
  const tot = Math.max(dl, Number(totalSlices || inv.studies[key]?.totalPacsSlices || 1));
  const pct = Math.min(99, Math.round((dl / Math.max(tot, 1)) * 100));
  if (key && inv.studies[key]) {
    inv.studies[key].downloadedSlices = dl;
    inv.studies[key].sandboxSlices = dl;
    if (inv.studies[key].state !== 'synced') inv.studies[key].state = 'downloading';
  }
  const normAcc = normKey(accession);
  const curDl = activeDownloads.get(normAcc);
  if (curDl) { curDl.downloadedSlices = dl; curDl.totalSlices = tot; curDl.progressPercent = pct; }
  if (activeDownload && activeDownload.accession === normAcc) {
    activeDownload.downloadedSlices = dl;
    activeDownload.totalSlices = tot;
    activeDownload.progressPercent = pct;
  }
}

function markInSandbox(accession, details = {}) {
  const inv = loadInventory(), acc = normKey(accession || details.accession || details.accessionNumber);
  activeDownloads.delete(acc);
  if (activeDownload && activeDownload.accession === acc) activeDownload = activeDownloads.values().next().value || null;
  downloadQueue = downloadQueue.filter((q) => q.accession !== acc);
  if (!acc) return;
  const mod = normMod(details.modality || 'MR'), key = findStudyKey(inv, acc, mod) || buildCompositeKey(acc, mod);
  const existing = inv.studies[key] || {}, slices = Number(details.sliceCount || details.numInstances || existing.sandboxSlices || existing.totalPacsSlices || 0);

  inv.studies[key] = {
    ...existing, id: key, accession: acc, modality: mod,
    patientName: details.patientName || existing.patientName || 'PATIENT',
    patientId: details.patientId || existing.patientId || '', patientAge: details.patientAge || existing.patientAge || '',
    patientSex: details.patientSex || existing.patientSex || '', patientBirthDate: details.patientBirthDate || existing.patientBirthDate || '',
    studyDescription: details.studyDescription || existing.studyDescription || '', studyDate: details.studyDate || existing.studyDate || '',
    studyTime: details.studyTime || existing.studyTime || '', studyUid: details.studyUid || existing.studyUid || '',
    numSeries: Number(details.seriesCount || details.numSeries || existing.numSeries || 1), seriesList: details.seriesList || existing.seriesList || [],
    totalPacsSlices: Math.max(Number(existing.totalPacsSlices || 0), slices), downloadedSlices: slices, sandboxSlices: slices, sliceCount: Math.max(Number(existing.sliceCount || 0), slices),
    sizeMb: details.sizeMb ? Number(details.sizeMb) : (existing.sizeMb ? Number(existing.sizeMb) : (slices > 0 ? Number((slices * 0.52).toFixed(1)) : 0)),
    state: existing.state === 'synced' ? 'synced' : (existing.state === 'uploading' ? 'uploading' : 'in_sandbox'),
    s3Status: existing.s3Status === 'synced' ? 'synced' : (existing.s3Status === 'uploading' ? 'uploading' : 'local_only'),
    orthancStudyId: details.orthancStudyId || existing.orthancStudyId, downloadedToSandboxAt: existing.downloadedToSandboxAt || new Date().toISOString(),
  };
  saveInventory(inv);
}

function markUploading(accession, progressPercent, extra = {}) {
  const inv = loadInventory(), key = findStudyKey(inv, accession, extra.modality);
  if (!key || !inv.studies[key]) return;
  inv.studies[key].state = 'uploading';
  inv.studies[key].s3Status = 'uploading';
  inv.studies[key].uploadProgress = progressPercent;
  if (extra.completedSlices !== undefined) inv.studies[key].uploadedSlices = Number(extra.completedSlices);
  inv.studies[key].lastUploadActivity = new Date().toISOString();
  saveInventory(inv);
}

function markSynced(accession, s3Details = {}) {
  const inv = loadInventory(), key = findStudyKey(inv, accession, s3Details.modality);
  if (!key) return;
  const existing = inv.studies[key] || {}, acc = normKey(accession || existing.accession);
  const mod = normMod(s3Details.modality || existing.modality || 'MR');
  const slices = Number(s3Details.sliceCount || existing.sandboxSlices || existing.totalPacsSlices || 0);

  inv.studies[key] = {
    ...existing, id: key, accession: acc, modality: mod,
    patientName: s3Details.patientName || existing.patientName || 'PATIENT',
    patientId: s3Details.patientId || existing.patientId || '', patientAge: s3Details.patientAge || existing.patientAge || '',
    patientSex: s3Details.patientSex || existing.patientSex || '', patientBirthDate: s3Details.patientBirthDate || existing.patientBirthDate || '',
    studyUid: s3Details.studyUid || existing.studyUid || '', studyDate: s3Details.studyDate || existing.studyDate || '',
    studyTime: s3Details.studyTime || existing.studyTime || '', studyDescription: s3Details.studyDescription || existing.studyDescription || '',
    seriesList: s3Details.seriesList || existing.seriesList || [], sliceCount: slices, uploadedSlices: slices, uploadProgress: 100,
    state: 'synced', s3Status: 'synced', s3KeyPrefix: s3Details.s3KeyPrefix || existing.s3KeyPrefix || '',
    syncedAt: new Date().toISOString(),
  };
  saveInventory(inv);
}

function markFailed(accession, errorMsg, modality = 'MR') {
  const inv = loadInventory();
  const key = findStudyKey(inv, accession, modality);
  const acc = normKey(accession);
  activeDownloads.delete(acc);
  if (activeDownload && activeDownload.accession === acc) activeDownload = activeDownloads.values().next().value || null;
  downloadQueue = downloadQueue.filter((q) => q.accession !== acc);
  if (key && inv.studies[key]) {
    inv.studies[key].state = 'failed';
    inv.studies[key].s3Status = 'failed';
    inv.studies[key].lastError = errorMsg;
    inv.studies[key].retryCount = (inv.studies[key].retryCount || 0) + 1;
    saveInventory(inv);
  }
}

function isAlreadyPresent(accessionOrUid, modality = 'MR', minExpectedSlices = 0) {
  if (!accessionOrUid) return false;
  const inv = loadInventory();
  const st = inv.studies[findStudyKey(inv, accessionOrUid, modality)];
  if (!st) return false;
  const count = st.sandboxSlices || st.sliceCount || 0;
  const exp = Math.max(Number(st.totalPacsSlices || 0), Number(minExpectedSlices || 0));
  if (exp > 0 && count > 0 && count < exp) return false;
  return st.state === 'synced' || st.state === 'uploading' || st.state === 'in_sandbox';
}

function getStudyState(accessionOrUid, modality = 'MR') {
  if (!accessionOrUid) return 'not_found';
  const st = loadInventory().studies[findStudyKey(loadInventory(), accessionOrUid, modality)];
  return st ? st.state : 'not_found';
}

function getSummary() {
  const inv = loadInventory();
  if (reconcileStaleStates(inv)) saveInventory(inv);
  const list = Object.values(inv.studies);
  return {
    total: list.length, onPacs: list.filter((s) => s.state === 'on_pacs').length,
    downloading: list.filter((s) => s.state === 'downloading').length,
    inSandbox: list.filter((s) => s.state === 'in_sandbox').length,
    uploading: list.filter((s) => s.state === 'uploading').length,
    synced: list.filter((s) => s.state === 'synced').length,
    failed: list.filter((s) => s.state === 'failed').length,
    lastPollAt: inv.lastPoll?.polledAt || null, lastPollScope: inv.lastPoll?.scope || null,
  };
}

module.exports = {
  loadInventory, saveInventory, buildCompositeKey, registerDiscovered, getKnownCountForDateModality,
  setPacsDownloadQueue, startPacsDownload, updatePacsDownloadProgress, markInSandbox, markUploading,
  markSynced, markFailed, isAlreadyPresent, getStudyState, getSummary, getInventorySummary: getSummary,
  getAllStudies: () => {
    const inv = loadInventory();
    if (reconcileStaleStates(inv)) saveInventory(inv);
    return Object.values(inv.studies).map((s) => ({
      ...s,
      sizeMb: s.sizeMb ? Number(s.sizeMb) : ((s.sliceCount || s.sandboxSlices || 0) > 0 ? Number(((s.sliceCount || s.sandboxSlices || 0) * 0.52).toFixed(1)) : 0),
    }));
  },
  getActiveDownload: () => activeDownload,
  getActiveDownloads: () => Array.from(activeDownloads.values()),
  getDownloadQueue: () => downloadQueue,
};
