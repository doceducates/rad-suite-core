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
const isTestEnv = process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST);
const testPoolId = process.env.VITEST_POOL_ID || process.env.VITEST_WORKER_ID || '0';
const INVENTORY_PATH = path.join(CONFIG_DIR, isTestEnv ? `local-inventory.test-${testPoolId}.json` : 'local-inventory.json');

let inMemoryInventory = null;
let lastLoadedMtimeMs = 0;
const dirtyKeys = new Set();
let activeDownload = null;
const activeDownloads = new Map();
let downloadQueue = [];

function ensureDirExists() { try { if (!fs.existsSync(CONFIG_DIR)) fs.mkdirSync(CONFIG_DIR, { recursive: true }); } catch {} }
function normKey(val) { return String(val || '').trim().toUpperCase(); }
function normMod(mod) { return String(mod || 'MR').trim().toUpperCase() || 'MR'; }

function buildCompositeKey(accession, modality = 'MR') {
  const acc = normKey(accession);
  return acc ? (acc.endsWith(`_${normMod(modality)}`) ? acc : `${acc}_${normMod(modality)}`) : '';
}

function findStudyKey(inv, accessionOrKey, modality) {
  if (!inv?.studies) return '';
  const raw = normKey(accessionOrKey);
  if (!raw) return '';
  if (inv.studies[raw]) return raw;
  const comp = buildCompositeKey(raw, modality || 'MR');
  if (inv.studies[comp]) return comp;
  return Object.keys(inv.studies).find((k) => inv.studies[k]?.accession === raw || inv.studies[k]?.studyUid === accessionOrKey) || comp;
}

function reconcileStaleStates(inv) {
  if (!inv?.studies) return false;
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
      const isAct = activeDownloads.has(v.accession) || activeDownload?.accession === v.accession;
      const start = v.downloadStartedAt ? new Date(v.downloadStartedAt).getTime() : 0;
      if (!isAct && start > 0 && (now - start > 600000)) {
        const sc = v.sandboxSlices || v.downloadedSlices || 0;
        const inc = (v.totalPacsSlices || 0) > 0 && sc < v.totalPacsSlices;
        v.state = (v.s3Status === 'synced') ? 'synced' : (sc > 0 && !inc ? 'in_sandbox' : 'on_pacs');
        changed = true;
      }
    }
  }
  return changed;
}

function getInventoryMtimeMs() {
  try { return fs.existsSync(INVENTORY_PATH) ? fs.statSync(INVENTORY_PATH).mtimeMs : 0; } catch { return 0; }
}

function normalizeStudiesMap(rawStudies) {
  const migrated = {};
  for (const [k, v] of Object.entries(rawStudies || {})) {
    if (!v || typeof v !== 'object') continue;
    const acc = normKey(v.accession || k.split('_')[0]);
    const mod = normMod(v.modality || k.split('_')[1] || 'MR');
    const comp = `${acc}_${mod}`;
    migrated[comp] = { ...v, id: comp, accession: acc, modality: mod };
  }
  return migrated;
}

function loadInventory(forceReload = false) {
  const diskMtime = getInventoryMtimeMs();
  if (!forceReload && inMemoryInventory && (diskMtime === 0 || diskMtime <= lastLoadedMtimeMs)) return inMemoryInventory;
  try {
    if (fs.existsSync(INVENTORY_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(INVENTORY_PATH, 'utf8').replace(/^\uFEFF/, ''));
      if (parsed && typeof parsed === 'object' && parsed.studies) {
        parsed.studies = normalizeStudiesMap(parsed.studies);
        reconcileStaleStates(parsed);
        inMemoryInventory = parsed;
        lastLoadedMtimeMs = diskMtime || Date.now();
        return inMemoryInventory;
      }
    }
  } catch {}
  if (!inMemoryInventory) inMemoryInventory = { version: '2.0.0', lastUpdated: new Date().toISOString(), lastPoll: null, studies: {} };
  return inMemoryInventory;
}

function saveInventory(inv, mergeDisk = false) {
  ensureDirExists();
  let toWrite = inv;
  if (mergeDisk && dirtyKeys.size > 0 && getInventoryMtimeMs() > lastLoadedMtimeMs) {
    try {
      const disk = JSON.parse(fs.readFileSync(INVENTORY_PATH, 'utf8').replace(/^\uFEFF/, ''));
      if (disk?.studies) {
        const mergedStudies = normalizeStudiesMap(disk.studies);
        for (const k of dirtyKeys) {
          if (!inv.studies[k]) continue;
          const prev = mergedStudies[k], next = { ...inv.studies[k] };
          if (prev) next.totalPacsSlices = Math.max(Number(prev.totalPacsSlices || 0), Number(next.totalPacsSlices || 0));
          mergedStudies[k] = next;
        }
        const dp = disk.lastPoll?.polledAt || '', mp = inv.lastPoll?.polledAt || '';
        toWrite = { ...disk, ...inv, lastPoll: mp >= dp ? inv.lastPoll : disk.lastPoll, studies: mergedStudies };
      }
    } catch {}
  }
  dirtyKeys.clear();
  toWrite.lastUpdated = new Date().toISOString();
  inMemoryInventory = toWrite;
  const tmpPath = `${INVENTORY_PATH}.${process.pid}.tmp`;
  try {
    const json = JSON.stringify(toWrite, null, 2);
    fs.writeFileSync(tmpPath, json, 'utf8');
    try { fs.renameSync(tmpPath, INVENTORY_PATH); }
    catch { fs.writeFileSync(INVENTORY_PATH, json, 'utf8'); try { fs.unlinkSync(tmpPath); } catch {} }
    lastLoadedMtimeMs = getInventoryMtimeMs() || Date.now();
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
      const mod = normMod(s.modality || 'MR'), key = buildCompositeKey(acc, mod);
      const totalSlices = Number(s.numInstances || s.sliceCount || 0), existing = inv.studies[key];
      if (!existing) {
        inv.studies[key] = {
          id: key, accession: acc, modality: mod, patientName: s.patientName || 'PATIENT', patientId: s.patientId || '',
          patientAge: s.patientAge || '', patientSex: s.patientSex || '', patientBirthDate: s.patientBirthDate || '',
          studyDescription: s.studyDescription || '', studyDate: s.studyDate || '', studyTime: s.studyTime || '', studyUid: s.studyUid || '',
          numSeries: (s.numSeries && Number(s.numSeries) > 1) ? Number(s.numSeries) : ((s.seriesCount && Number(s.seriesCount) > 1) ? Number(s.seriesCount) : undefined),
          totalPacsSlices: totalSlices, downloadedSlices: 0, sandboxSlices: 0, uploadedSlices: 0, sliceCount: totalSlices,
          state: 'on_pacs', s3Status: 'not_uploaded', discoveredAt: now, lastSeenOnPacsAt: now,
        };
        newCount++; newlyDiscovered.push(s); needsSandboxDownload.push(s); dirtyKeys.add(key);
      } else {
        existing.lastSeenOnPacsAt = now;
        if (totalSlices > (existing.totalPacsSlices || 0)) {
          existing.totalPacsSlices = totalSlices; existing.sliceCount = Math.max(existing.sliceCount || 0, totalSlices); existing.pacsVerifiedComplete = false;
        }
        for (const f of ['patientName', 'patientAge', 'patientSex', 'patientBirthDate', 'studyTime', 'studyDescription']) {
          if (s[f] && (!existing[f] || existing[f] === 'PATIENT')) existing[f] = s[f];
        }
        const incomplete = totalSlices > 0 && (existing.sandboxSlices || 0) < totalSlices && existing.state !== 'synced' && existing.state !== 'uploading';
        if (existing.state === 'on_pacs' || existing.state === 'failed' || incomplete) needsSandboxDownload.push(s);
        dirtyKeys.add(key);
      }
    }
  }
  if (pollMeta) {
    inv.lastPoll = { polledAt: now, scope: pollMeta.scope || 'today', totalFound: Number(pollMeta.totalFound ?? (Array.isArray(studies) ? studies.length : 0)), newCount };
  }
  saveInventory(inv, true);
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
    accession: normKey(s.accession || s.accessionNumber), patientName: s.patientName || 'PATIENT',
    modality: normMod(s.modality || 'MR'), studyDescription: s.studyDescription || '',
    studyDate: s.studyDate || '', totalSlices: Number(s.numInstances || s.sliceCount || 0),
    status: 'on_pacs', enqueuedAt: new Date().toISOString(),
  }));
}

function startPacsDownload(study) {
  const inv = loadInventory();
  const key = findStudyKey(inv, study.accession || study.accessionNumber, study.modality);
  const total = Number(study.numInstances || study.sliceCount || inv.studies[key]?.totalPacsSlices || 0);
  if (key && inv.studies[key]) {
    inv.studies[key].state = 'downloading';
    inv.studies[key].pacsVerifiedComplete = false;
    inv.studies[key].downloadStartedAt = new Date().toISOString();
    if (total > 0) inv.studies[key].totalPacsSlices = Math.max(Number(inv.studies[key].totalPacsSlices || 0), total);
    dirtyKeys.add(key);
    saveInventory(inv, true);
  }
  const acc = normKey(study.accession || study.accessionNumber);
  downloadQueue = downloadQueue.filter((q) => q.accession !== acc);
  const dlItem = {
    accession: acc, patientName: study.patientName || inv.studies[key]?.patientName || 'PATIENT',
    modality: normMod(study.modality || inv.studies[key]?.modality || 'MR'),
    studyDescription: study.studyDescription || inv.studies[key]?.studyDescription || '',
    downloadedSlices: 0, totalSlices: total, progressPercent: 0, startedAt: new Date().toISOString(),
  };
  activeDownloads.set(acc, dlItem);
  activeDownload = dlItem;
}

function updatePacsDownloadProgress(accession, downloadedSlices, totalSlices, modality = 'MR') {
  const inv = loadInventory(), key = findStudyKey(inv, accession, modality), dl = Number(downloadedSlices || 0);
  const tot = Math.max(dl, Number(totalSlices || inv.studies[key]?.totalPacsSlices || 1)), pct = Math.min(99, Math.round((dl / Math.max(tot, 1)) * 100));
  if (key && inv.studies[key]) {
    inv.studies[key].downloadedSlices = dl; inv.studies[key].sandboxSlices = dl;
    if (inv.studies[key].state !== 'synced') inv.studies[key].state = 'downloading';
  }
  const normAcc = normKey(accession), curDl = activeDownloads.get(normAcc);
  if (curDl) { curDl.downloadedSlices = dl; curDl.totalSlices = tot; curDl.progressPercent = pct; }
  if (activeDownload?.accession === normAcc) { activeDownload.downloadedSlices = dl; activeDownload.totalSlices = tot; activeDownload.progressPercent = pct; }
}

function copyMeta(src, fb) {
  return {
    patientName: src.patientName || fb.patientName || 'PATIENT', patientId: src.patientId || fb.patientId || '',
    patientAge: src.patientAge || fb.patientAge || '', patientSex: src.patientSex || fb.patientSex || '',
    patientBirthDate: src.patientBirthDate || fb.patientBirthDate || '', studyUid: src.studyUid || fb.studyUid || '',
    studyDate: src.studyDate || fb.studyDate || '', studyTime: src.studyTime || fb.studyTime || '',
    studyDescription: src.studyDescription || fb.studyDescription || '',
  };
}

function markInSandbox(accession, details = {}) {
  const inv = loadInventory(), acc = normKey(accession || details.accession || details.accessionNumber);
  activeDownloads.delete(acc);
  if (activeDownload?.accession === acc) activeDownload = activeDownloads.values().next().value || null;
  downloadQueue = downloadQueue.filter((q) => q.accession !== acc);
  if (!acc) return;
  const mod = normMod(details.modality || 'MR'), key = findStudyKey(inv, acc, mod) || buildCompositeKey(acc, mod);
  const existing = inv.studies[key] || {}, slices = Number(details.sliceCount ?? details.sandboxSlices ?? existing.sandboxSlices ?? 0);
  const pacsTotal = Math.max(Number(existing.totalPacsSlices || 0), Number(details.totalPacsSlices || details.numInstances || 0), slices);
  const stillIncomplete = pacsTotal > 0 && slices < pacsTotal;
  const nextState = stillIncomplete ? (existing.state === 'downloading' ? 'downloading' : 'on_pacs')
    : (existing.state === 'synced' ? 'synced' : (existing.state === 'uploading' ? 'uploading' : 'in_sandbox'));

  inv.studies[key] = {
    ...existing, ...copyMeta(details, existing), id: key, accession: acc, modality: mod,
    numSeries: Number(details.seriesCount || details.numSeries || existing.numSeries || 1), seriesList: details.seriesList || existing.seriesList || [],
    totalPacsSlices: pacsTotal, downloadedSlices: slices, sandboxSlices: slices, sliceCount: Math.max(Number(existing.sliceCount || 0), slices),
    pacsVerifiedComplete: stillIncomplete ? false : (details.pacsVerifiedComplete !== undefined ? Boolean(details.pacsVerifiedComplete) : Boolean(existing.pacsVerifiedComplete)),
    sizeMb: details.sizeMb ? Number(details.sizeMb) : (existing.sizeMb ? Number(existing.sizeMb) : (slices > 0 ? Number((slices * 0.52).toFixed(1)) : 0)),
    state: nextState, s3Status: existing.s3Status === 'synced' ? 'synced' : (existing.s3Status === 'uploading' ? 'uploading' : 'local_only'),
    orthancStudyId: details.orthancStudyId || existing.orthancStudyId, downloadedToSandboxAt: existing.downloadedToSandboxAt || new Date().toISOString(),
  };
  dirtyKeys.add(key); saveInventory(inv, true);
}

function markUploading(accession, progressPercent, extra = {}) {
  const inv = loadInventory(), key = findStudyKey(inv, accession, extra.modality);
  if (!key || !inv.studies[key]) return;
  const st = inv.studies[key];
  st.state = 'uploading'; st.s3Status = 'uploading'; st.uploadProgress = progressPercent;
  if (extra.completedSlices !== undefined) st.uploadedSlices = Number(extra.completedSlices);
  st.lastUploadActivity = new Date().toISOString();
  dirtyKeys.add(key); saveInventory(inv, true);
}

function markSynced(accession, s3Details = {}) {
  const inv = loadInventory(), key = findStudyKey(inv, accession, s3Details.modality);
  if (!key) return;
  const existing = inv.studies[key] || {}, acc = normKey(accession || existing.accession), mod = normMod(s3Details.modality || existing.modality || 'MR');
  const slices = Number(s3Details.sliceCount || existing.sandboxSlices || existing.totalPacsSlices || 0);
  const pacsTotal = Math.max(Number(existing.totalPacsSlices || 0), Number(s3Details.totalPacsSlices || s3Details.totalSlices || 0), slices);
  inv.studies[key] = {
    ...existing, ...copyMeta(s3Details, existing), id: key, accession: acc, modality: mod,
    seriesList: s3Details.seriesList || existing.seriesList || [], totalPacsSlices: pacsTotal, sliceCount: slices, uploadedSlices: slices, uploadProgress: 100,
    state: 'synced', s3Status: 'synced', s3KeyPrefix: s3Details.s3KeyPrefix || existing.s3KeyPrefix || '', syncedAt: new Date().toISOString(),
  };
  dirtyKeys.add(key); saveInventory(inv, true);
}

function markFailed(accession, errorMsg, modality = 'MR', observedSlices = null) {
  const inv = loadInventory(), key = findStudyKey(inv, accession, modality), acc = normKey(accession);
  activeDownloads.delete(acc);
  if (activeDownload && activeDownload.accession === acc) activeDownload = activeDownloads.values().next().value || null;
  downloadQueue = downloadQueue.filter((q) => q.accession !== acc);
  if (key && inv.studies[key]) {
    const st = inv.studies[key];
    st.state = 'failed'; st.s3Status = 'failed'; st.pacsVerifiedComplete = false;
    if (observedSlices !== null && observedSlices !== undefined) st.sandboxSlices = st.downloadedSlices = Number(observedSlices);
    st.lastError = errorMsg; st.retryCount = (st.retryCount || 0) + 1;
    dirtyKeys.add(key); saveInventory(inv, true);
  }
}

function isAlreadyPresent(accessionOrUid, modality = 'MR', minExpectedSlices = 0) {
  if (!accessionOrUid) return false;
  const inv = loadInventory();
  const st = inv.studies[findStudyKey(inv, accessionOrUid, modality)];
  if (!st) return false;
  const count = st.sandboxSlices || st.sliceCount || 0;
  const exp = Math.max(Number(st.totalPacsSlices || 0), Number(minExpectedSlices || 0));
  if (exp > 0 && count < exp) return false;
  return st.state === 'synced' || st.state === 'uploading' || st.state === 'in_sandbox';
}

function getStudyState(accessionOrUid, modality = 'MR') {
  if (!accessionOrUid) return 'not_found';
  const st = loadInventory().studies[findStudyKey(loadInventory(), accessionOrUid, modality)];
  return st ? st.state : 'not_found';
}

function getSummary() {
  const inv = loadInventory(), list = Object.values(inv.studies);
  if (reconcileStaleStates(inv)) saveInventory(inv, true);
  return {
    total: list.length, onPacs: list.filter((s) => s.state === 'on_pacs').length,
    downloading: list.filter((s) => s.state === 'downloading').length, inSandbox: list.filter((s) => s.state === 'in_sandbox').length,
    uploading: list.filter((s) => s.state === 'uploading').length, synced: list.filter((s) => s.state === 'synced').length,
    failed: list.filter((s) => s.state === 'failed').length, lastPollAt: inv.lastPoll?.polledAt || null, lastPollScope: inv.lastPoll?.scope || null,
  };
}
module.exports = {
  INVENTORY_PATH,
  loadInventory, saveInventory, buildCompositeKey, findStudyKey, registerDiscovered, getKnownCountForDateModality,
  setPacsDownloadQueue, startPacsDownload, updatePacsDownloadProgress, markInSandbox, markUploading,
  markSynced, markFailed, isAlreadyPresent, getStudyState, getSummary, getInventorySummary: getSummary,
  getAllStudies: () => {
    const inv = loadInventory();
    if (reconcileStaleStates(inv)) saveInventory(inv, true);
    return Object.values(inv.studies).map((s) => ({
      ...s, sizeMb: s.sizeMb ? Number(s.sizeMb) : ((s.sliceCount || s.sandboxSlices || 0) > 0 ? Number(((s.sliceCount || s.sandboxSlices || 0) * 0.52).toFixed(1)) : 0),
    }));
  },
  getActiveDownload: () => activeDownload, getActiveDownloads: () => Array.from(activeDownloads.values()), getDownloadQueue: () => downloadQueue,
};
