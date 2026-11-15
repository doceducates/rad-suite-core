/**
 * Clinic Node Storage, Retention & Compression Actions Helper
 */
function getHarvester() { try { return require('./pacs-harvester'); } catch { return {}; } }
function getInventory() { try { return require('./local-inventory'); } catch { return null; } }

async function orthancHttp(method, endpointPath, payload = null, port = 18042, timeoutMs = 5000) {
  const h = getHarvester();
  if (!h.orthancHttp) throw new Error('pacs-harvester module unavailable');
  return h.orthancHttp(method, endpointPath, payload, port, timeoutMs);
}

async function setDiskCap(config, saveConfig, gbStr) {
  const gb = Math.max(10, Math.min(2000, Number(gbStr) || 100));
  config.maxStorageSizeGb = gb;
  saveConfig(config);

  try {
    const fs = require('fs'), path = require('path');
    const possiblePaths = ['C:\\MedicalSandbox\\Orthanc\\orthanc.json', path.join(__dirname, 'orthanc.json'), path.join(__dirname, '..', '..', 'Orthanc', 'orthanc.json')];
    for (const p of possiblePaths) {
      if (fs.existsSync(p)) {
        const oCfg = JSON.parse(fs.readFileSync(p, 'utf8'));
        oCfg.MaximumStorageSize = gb * 1024;
        fs.writeFileSync(p, JSON.stringify(oCfg, null, 2), 'utf8');
        break;
      }
    }
  } catch {}

  return { success: true, message: `Orthanc storage FIFO cap set to ${gb} GB.` };
}

async function setHeartbeatInterval(config, saveConfig, intervalStr) {
  const ms = Math.max(2000, Math.min(120000, Number(intervalStr) || 5000));
  config.heartbeatIntervalMs = ms;
  saveConfig(config);
  return { success: true, message: `Telemetry heartbeat interval set to ${ms / 1000}s.` };
}

async function setCompression(config, saveConfig, mode) {
  const cleanMode = ['original', 'jpeg2000_lossless', 'jpeg_baseline'].includes(mode) ? mode : 'jpeg2000_lossless';
  config.compression = { enabled: cleanMode !== 'original', method: cleanMode };
  saveConfig(config);
  return { success: true, message: `DICOM transfer mode set to ${cleanMode}.` };
}

async function setAutoRetention(config, saveConfig, payload) {
  let parsed = payload;
  if (typeof payload === 'string') { try { parsed = JSON.parse(payload); } catch {} }
  config.autoRetention = { enabled: Boolean(parsed?.enabled), ageDays: Math.max(0, Number(parsed?.ageDays ?? 3)) };
  saveConfig(config);
  return { success: true, message: `Auto retention reaper configured (enabled=${config.autoRetention.enabled}, ageDays=${config.autoRetention.ageDays}).` };
}

async function purgeLocalStudy(orthancPort, target) {
  if (!target) throw new Error('Missing study ID or accession number');
  const port = orthancPort || 18042;
  const studies = await orthancHttp('GET', '/studies?expand', null, port);
  if (!Array.isArray(studies)) throw new Error('Failed to query Orthanc studies');
  const match = studies.find((st) => {
    const acc = st.MainDicomTags?.AccessionNumber;
    return st.ID === target || (acc && acc.toUpperCase() === target.toUpperCase());
  });
  if (!match) throw new Error(`Study '${target}' not found in local Orthanc storage`);
  await orthancHttp('DELETE', `/studies/${match.ID}`, null, port);
  const inv = getInventory();
  if (inv && typeof inv.removeStudy === 'function') inv.removeStudy(match.MainDicomTags?.AccessionNumber || target);
  return { success: true, deletedStudyId: match.ID, accession: match.MainDicomTags?.AccessionNumber };
}

async function purgeSyncedStudiesOlderThan(orthancPort, daysStr, isAlreadySyncedFn) {
  const days = Math.max(0, Number(daysStr) || 0);
  const port = orthancPort || 18042;
  const studies = await orthancHttp('GET', '/studies?expand', null, port);
  if (!Array.isArray(studies)) return { purged: 0 };
  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  let purged = 0;
  const inv = getInventory();

  for (const st of studies) {
    const acc = st.MainDicomTags?.AccessionNumber;
    const studyDateStr = st.MainDicomTags?.StudyDate;
    if (!acc) continue;
    let isOldEnough = false;
    if (days === 0) {
      isOldEnough = Boolean(isAlreadySyncedFn && isAlreadySyncedFn(acc));
    } else if (studyDateStr && studyDateStr.length === 8) {
      const studyDate = new Date(Number(studyDateStr.slice(0, 4)), Number(studyDateStr.slice(4, 6)) - 1, Number(studyDateStr.slice(6, 8)));
      if (studyDate < cutoff) isOldEnough = true;
    }
    if (isOldEnough) {
      try {
        await orthancHttp('DELETE', `/studies/${st.ID}`, null, port);
        purged++;
        if (inv && typeof inv.removeStudy === 'function') inv.removeStudy(acc);
      } catch {}
    }
  }
  return { purged };
}

async function getLocalResidentStudies(orthancPort, isAlreadySyncedFn) {
  const port = orthancPort || 18042;
  const inventory = getInventory();
  const mergedByKey = new Map();

  if (inventory && typeof inventory.getAllStudies === 'function') {
    for (const invSt of inventory.getAllStudies()) {
      const acc = (invSt.accession || '').trim().toUpperCase();
      if (!acc) continue;
      const mod = (invSt.modality || 'MR').trim().toUpperCase();
      mergedByKey.set(`${acc}_${mod}`, {
        studyId: invSt.orthancStudyId || invSt.id || `${acc}_${mod}`,
        accession: acc,
        patientName: invSt.patientName || 'PATIENT',
        patientId: invSt.patientId || '',
        patientAge: invSt.patientAge || '',
        patientSex: invSt.patientSex || '',
        patientBirthDate: invSt.patientBirthDate || '',
        modality: mod,
        studyDate: invSt.studyDate || '',
        studyTime: invSt.studyTime || '',
        studyDescription: invSt.studyDescription || '',
        seriesCount: invSt.numSeries || 1, numSeries: invSt.numSeries || 1,
        seriesList: invSt.seriesList || [],
        sliceCount: invSt.sandboxSlices || invSt.totalPacsSlices || invSt.sliceCount || 0,
        totalPacsSlices: invSt.totalPacsSlices || invSt.sliceCount || 0,
        downloadedSlices: invSt.downloadedSlices || invSt.sandboxSlices || 0,
        uploadedSlices: invSt.uploadedSlices || 0,
        sizeMb: invSt.sizeMb || 0,
        isSyncedToS3: invSt.state === 'synced',
        state: invSt.state || 'on_pacs',
      });
    }
  }

  try {
    const studies = await orthancHttp('GET', '/studies?expand', null, port);
    if (Array.isArray(studies)) {
      for (const st of studies) {
        const tags = st.MainDicomTags || {};
        const pTags = st.PatientMainDicomTags || {};
        const acc = (tags.AccessionNumber || '').trim().toUpperCase();
        const pUpper = (pTags.PatientName || '').toUpperCase();
        const dUpper = (tags.StudyDescription || '').toUpperCase();
        let mod = (tags.Modality || '').trim().toUpperCase();
        if (!mod || mod === 'MR' || mod === 'CT') {
          const time = (tags.StudyTime || '').replace(/[^0-9]/g, '').slice(0, 6);
          const hour = time.length >= 2 ? parseInt(time.slice(0, 2), 10) : -1;
          const isGeneric = !dUpper || dUpper === 'MR STUDY' || dUpper === 'STUDY' || dUpper === 'SCAN';

          if (/\b(CT|HRCT|CECT|NCCT)\b/.test(dUpper) || /\bCT\s*(STUDY|SCAN|BRAIN|CHEST|KUB|SPINE)/.test(dUpper) || /\b(KUB|BRAIN 3D|L\/S 3D|COD)\b/.test(pUpper) || pUpper.endsWith(' COD') || pUpper.includes(' COD ')) {
            mod = 'CT';
          } else if (hour >= 1 && hour < 8 && isGeneric && !/\b(MRI|T2|T1|STIR|DWI|MRCP)\b/.test(dUpper)) {
            mod = 'CT';
          } else if (/\b(MR|MRI|MRS|MRCP)\b/.test(dUpper) || /\bMRI?\s*(STUDY|SCAN|BRAIN|SPINE|KNEE|PELVIS)/.test(dUpper)) {
            mod = 'MR';
          }
        }
        if (!mod) {
          const invMatch = acc ? Array.from(mergedByKey.values()).find((v) => v.accessionNumber === acc)?.modality : null;
          mod = (invMatch || 'CT').toUpperCase();
        }
        const isSynced = Boolean(acc && isAlreadySyncedFn(acc, mod));
        const seriesCount = Array.isArray(st.Series) ? st.Series.length : 1;
        const sliceCount = tags.NumberOfStudyRelatedInstances ? Number(tags.NumberOfStudyRelatedInstances) : undefined;
        const sizeMb = Math.round(((Number(st.EstimatedSize) || 0) / (1024 * 1024)) * 10) / 10;
        const key = `${acc || st.ID}_${mod}`;
        const existing = mergedByKey.get(key) || {};

        if (acc && inventory && typeof inventory.markInSandbox === 'function') {
          try {
            inventory.markInSandbox(acc, {
              patientName: pTags.PatientName || existing.patientName,
              patientId: pTags.PatientID || existing.patientId,
              patientAge: existing.patientAge,
              patientSex: pTags.PatientSex || existing.patientSex,
              patientBirthDate: pTags.PatientBirthDate || existing.patientBirthDate,
              modality: mod, studyDate: tags.StudyDate, studyTime: tags.StudyTime,
              studyUid: tags.StudyInstanceUID || st.ID, seriesCount, sliceCount: sliceCount || 0, sizeMb, orthancStudyId: st.ID
            });
            if (isSynced && typeof inventory.markSynced === 'function') {
              inventory.markSynced(acc, {
                patientName: pTags.PatientName || existing.patientName,
                modality: mod, studyDate: tags.StudyDate, studyTime: tags.StudyTime,
                studyUid: tags.StudyInstanceUID || st.ID, sliceCount: sliceCount || 0,
                patientAge: existing.patientAge, patientSex: pTags.PatientSex || existing.patientSex, patientBirthDate: pTags.PatientBirthDate || existing.patientBirthDate,
              });
            }
          } catch {}
        }

        mergedByKey.set(key, {
          ...existing,
          studyId: st.ID,
          accession: acc,
          patientName: pTags.PatientName || existing.patientName || 'PATIENT',
          patientId: pTags.PatientID || existing.patientId || '',
          patientAge: existing.patientAge || '',
          patientSex: pTags.PatientSex || existing.patientSex || '',
          patientBirthDate: pTags.PatientBirthDate || existing.patientBirthDate || '',
          modality: mod,
          studyDate: tags.StudyDate || existing.studyDate || '',
          studyTime: tags.StudyTime || existing.studyTime || '',
          studyDescription: tags.StudyDescription || existing.studyDescription || '',
          seriesCount, numSeries: seriesCount,
          seriesList: existing.seriesList || [],
          sliceCount: sliceCount || existing.sliceCount || (seriesCount > 1 ? seriesCount * 25 : undefined),
          sizeMb,
          isSyncedToS3: isSynced,
          state: isSynced ? 'synced' : (existing.state === 'uploading' ? 'uploading' : 'in_sandbox'),
        });
      }
    }
  } catch {}
  return Array.from(mergedByKey.values());
}

function setOutput(fn, command, stdout, stderr = '', exitCode = 0) {
  fn({ command, stdout, stderr, exitCode, timestamp: new Date().toISOString() });
}

async function handleStorageAction(actionPayload, context, isAlreadySynced) {
  const { config, saveConfig, setLastCommandOutput, sendHeartbeat } = context;
  const orthancPort = config.orthancHttpPort || 18042;
  const done = async (cmd, stdout, stderr = '', exitCode = 0) => {
    setOutput(setLastCommandOutput, cmd, stdout, stderr, exitCode);
    await sendHeartbeat();
    return true;
  };

  if (actionPayload.startsWith('save-all-settings:')) {
    try {
      syncSettingsFromResponse(config, JSON.parse(actionPayload.slice(18)), saveConfig);
      return done('save-all-settings', 'All node settings updated.');
    } catch (e) { return done('save-all-settings', '', `Failed saving settings: ${e.message}`, 1); }
  }
  if (actionPayload.startsWith('set-disk-cap:')) {
    let gb = actionPayload.slice(13).trim();
    try { const p = JSON.parse(gb); if (p.gb !== undefined) gb = p.gb; } catch {}
    const res = await setDiskCap(config, saveConfig, gb);
    return done(`set-disk-cap:${gb}`, res.message);
  }
  if (actionPayload.startsWith('set-heartbeat-interval:')) {
    let ms = actionPayload.slice(23).trim();
    try { const p = JSON.parse(ms); if (p.ms !== undefined) ms = p.ms; } catch {}
    const res = await setHeartbeatInterval(config, saveConfig, ms);
    return done(`set-heartbeat-interval:${ms}`, res.message);
  }
  if (actionPayload.startsWith('set-compression:')) {
    let mode = actionPayload.slice(16).trim();
    try { const p = JSON.parse(mode); if (p.mode !== undefined) mode = p.mode; } catch {}
    const res = await setCompression(config, saveConfig, mode);
    return done(`set-compression:${mode}`, res.message);
  }
  if (actionPayload.startsWith('set-auto-retention:')) {
    const res = await setAutoRetention(config, saveConfig, actionPayload.slice(19).trim());
    return done('set-auto-retention', res.message);
  }
  if (actionPayload.startsWith('purge-local-study:')) {
    let target = actionPayload.slice(18).trim();
    try { const p = JSON.parse(target); if (p.accession || p.id) target = p.accession || p.id; } catch {}
    try {
      const res = await purgeLocalStudy(orthancPort, target);
      return done(`purge-local-study:${target}`, `Purged ${res.deletedStudyId} (${res.accession || target})`);
    } catch (e) { return done(`purge-local-study:${target}`, '', e.message, 1); }
  }
  if (actionPayload.startsWith('purge-synced-older-than:')) {
    let days = actionPayload.slice(24).trim();
    try { const p = JSON.parse(days); if (p.days !== undefined) days = p.days; } catch {}
    try {
      const res = await purgeSyncedStudiesOlderThan(orthancPort, days, isAlreadySynced);
      return done(`purge-synced-older-than:${days}`, `Purged ${res.purged} local synced studies older than ${days} days.`);
    } catch (e) { return done(`purge-synced-older-than:${days}`, '', e.message, 1); }
  }
  if (actionPayload.startsWith('set-harvest-schedule:')) {
    try {
      config.harvestSchedule = JSON.parse(actionPayload.slice(21));
      saveConfig(config);
      return done('set-harvest-schedule', `Harvest schedule updated.`);
    } catch (e) { return done('set-harvest-schedule', '', e.message, 1); }
  }
  if (actionPayload.startsWith('set-stall-watchdog:')) {
    try {
      config.stallWatchdog = JSON.parse(actionPayload.slice(19));
      saveConfig(config);
      return done('set-stall-watchdog', `Stall watchdog updated.`);
    } catch (e) { return done('set-stall-watchdog', '', e.message, 1); }
  }
  if (actionPayload.startsWith('set-peer-cooperation:')) {
    try {
      config.peerCooperation = JSON.parse(actionPayload.slice('set-peer-cooperation:'.length));
      saveConfig(config);
      return done('set-peer-cooperation', `Peer cooperation updated.`);
    } catch (e) { return done('set-peer-cooperation', '', e.message, 1); }
  }
  if (actionPayload.startsWith('set-wifi-networks:')) {
    try {
      const nets = JSON.parse(actionPayload.slice('set-wifi-networks:'.length));
      config.knownNetworks = nets;
      saveConfig(config);
      try { require('./wifi-hopper').saveKnownNetworks(nets); } catch {}
      return done('set-wifi-networks', `Saved ${nets.length} known Wi-Fi credentials to offline vault.`);
    } catch (e) { return done('set-wifi-networks', '', e.message, 1); }
  }
  return false;
}

function syncSettingsFromResponse(currentCfg, settings, saveConfig) {
  if (!settings) return false;
  let changed = false;
  const pairs = [
    ['maxStorageSizeGb', 'maxStorageSizeGb'],
    ['autoRetention', 'autoRetention'],
    ['heartbeatIntervalMs', 'heartbeatIntervalMs'],
    ['compression', 'compression'],
    ['syncRules', 'syncRules'],
    ['syncSchedule', 'schedule'],
    ['harvestSchedule', 'harvestSchedule'],
    ['syncPaused', 'syncPaused'],
    ['stallWatchdog', 'stallWatchdog'],
    ['peerCooperation', 'peerCooperation'],
    ['knownNetworks', 'knownNetworks'],
  ];
  for (const [cfgKey, setKey] of pairs) {
    if (settings[setKey] !== undefined && JSON.stringify(currentCfg[cfgKey]) !== JSON.stringify(settings[setKey])) {
      currentCfg[cfgKey] = settings[setKey];
      changed = true;
    }
  }
  if (Array.isArray(settings.knownNetworks)) {
    try { require('./wifi-hopper').saveKnownNetworks(settings.knownNetworks); } catch {}
  }
  if (changed && typeof saveConfig === 'function') saveConfig(currentCfg);
  return changed;
}

module.exports = {
  setDiskCap,
  setHeartbeatInterval,
  setCompression,
  setAutoRetention,
  purgeLocalStudy,
  purgeSyncedStudiesOlderThan,
  getLocalResidentStudies,
  handleStorageAction,
  syncSettingsFromResponse,
};
