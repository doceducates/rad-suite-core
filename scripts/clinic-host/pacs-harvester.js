// Orthanc DICOM C-FIND & C-GET Harvester for Hospital PACS (HMIS_PACS)
const http = require('http'), fs = require('fs'), path = require('path');
function safeRequire(p) { try { return require(p); } catch { return {}; } }
function loadConfig() { try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'agent-config.json'), 'utf8').replace(/^\uFEFF/, '')); } catch { return {}; } }
const getInventory = () => { try { return require('./local-inventory'); } catch { return null; } };
const getUploadQueue = () => { try { return require('./upload-queue'); } catch { return null; } };

const {
  formatDicomDate = (d) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`,
  formatDicomToday = () => formatDicomDate(new Date()), formatDicomYesterday = () => formatDicomDate(new Date(Date.now() - 86400000)),
  resolveDicomDate = (inp) => inp || formatDicomToday(), parseAccessionDate = () => null, formatPatientIdFilter = (p) => p || '',
  resolveDiscreteModality = (m) => (m && m !== 'ALL' && m !== '*' ? m : 'MR'), detectStudyModality = (dm, d, p, fb) => fb || 'MR',
  mergeStudyLists = (lists) => [].concat(...lists), resolveDatesForScope = () => [formatDicomToday()],
  normalizeClinicalDescription = (desc, s, p, b, mod = 'MR') => desc || `${mod} Study`, matchesSyncRules = () => true,
  orthancHttp = () => Promise.reject(new Error('orthancHttp unavailable')), queryPacsStudies, queryPacsStudiesWithRetry, retrievePacsStudy, countLocalSlicesForAccession, searchPacsOnDemand,
} = safeRequire('./pacs-query-helpers');

function fetchOrthancBuffer(endpointPath, port = 18042, timeoutMs = 60000) {
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port, path: endpointPath, method: 'GET', timeout: timeoutMs }, (res) => {
      if (res.statusCode !== 200) return reject(new Error(`Orthanc HTTP ${res.statusCode}`));
      const chunks = [];
      res.on('data', (c) => chunks.push(c)).on('end', () => resolve(Buffer.concat(chunks)));
    });
    req.on('error', reject).on('timeout', () => req.destroy(new Error(`Timeout on ${endpointPath}`)));
    req.end();
  });
}

async function waitForLocalSlices(accession, expInstances, port, onProgress = null) {
  let finalLocal = await countLocalSlicesForAccession(accession, port);
  let cur = finalLocal?.sliceCount || 0, last = cur, stable = 0;
  for (let w = 0; w < 30; w++) {
    if (expInstances > 0 && cur >= expInstances) break;
    await new Promise((r) => setTimeout(r, 2000));
    finalLocal = await countLocalSlicesForAccession(accession, port);
    cur = finalLocal?.sliceCount || 0;
    if (cur > last) { last = cur; stable = 0; if (onProgress) onProgress(cur); }
    else if (cur > 0 && cur === last && ++stable >= 4) break;
  }
  return { finalLocal, sliceCount: cur || expInstances || 0 };
}

async function harvestFromPacs(config, options = {}, isAlreadySyncedFn = () => false) {
  if (config.isPrimaryHarvester === false) {
    return { totalFound: 0, newFound: 0, matched: 0, retrieved: 0, skipped: 0, message: 'Secondary node: PACS harvesting disabled' };
  }
  const port = config.orthancHttpPort || 18042, inv = getInventory(), uq = getUploadQueue();
  const schedMods = config.harvestSchedule?.modalities?.length ? config.harvestSchedule.modalities : null;
  const rawMods = (Array.isArray(options.modalities) && options.modalities.length > 0) ? options.modalities : (options.modality ? [options.modality] : (schedMods || config.syncRules?.allowedModalities || ['MR']));
  const modalities = Array.from(new Set(rawMods.map((m) => resolveDiscreteModality(m)))), targetMods = modalities.map((m) => (m === 'MRI' ? 'MR' : m.toUpperCase()));
  const scope = options.scope || config.harvestSchedule?.scope || 'last_2_days', dates = resolveDatesForScope(scope, options.date, options.dates);
  const schedKws = (config.harvestSchedule?.keywords?.length ? config.harvestSchedule.keywords : config.syncRules?.descriptionKeywords) || [];
  const harvestKws = schedKws.map((k) => k.toLowerCase().trim()).filter(Boolean);
  const bypassKeywords = options.bypassKeywords !== undefined ? Boolean(options.bypassKeywords) : Boolean(config.harvestSchedule?.bypassKeywords);
  const results = { totalFound: 0, newFound: 0, matched: 0, retrieved: 0, skipped: 0, datesQueried: dates, modalitiesQueried: modalities, details: [] }, allDiscovered = [], toDownload = [];

  for (const dateStr of dates) {
    for (const modality of modalities) {
      const { studies } = await queryPacsStudiesWithRetry({ modality, date: dateStr }, port);
      const matchingStudies = studies.filter((st) => {
        const sm = (st.modality || '').toUpperCase();
        return targetMods.includes(sm === 'MRI' ? 'MR' : sm);
      });
      results.totalFound += matchingStudies.length;
      allDiscovered.push(...matchingStudies);
      for (const st of matchingStudies) {
        if (!bypassKeywords && harvestKws.length > 0) {
          const desc = (st.studyDescription || '').toLowerCase().trim();
          if (desc.length > 0 && !harvestKws.some((kw) => desc.includes(kw))) { results.skipped++; continue; }
        }
        const pacsSlices = Number(st.numInstances || 0);
        const alreadyInSandbox = inv?.isAlreadyPresent ? inv.isAlreadyPresent(st.accession || st.studyUid, st.modality, pacsSlices) : false;
        if (alreadyInSandbox || isAlreadySyncedFn(st.accession || st.studyUid, st.modality, pacsSlices)) {
          results.skipped++;
          results.details.push({ accession: st.accession, modality: st.modality, status: 'already_present_skipped' });
          continue;
        }
        if (config.peerCooperation?.enabled !== false && uq?.isClaimedByPeer && uq.isClaimedByPeer(st.accession || st.studyUid, st.modality, config.nodeId)) {
          results.skipped++;
          results.details.push({ accession: st.accession, modality: st.modality, status: 'claimed_by_peer_skipped' });
          continue;
        }
        results.matched++;
        toDownload.push(st);
      }
      await new Promise((r) => setTimeout(r, 300));
    }
  }

  const curHour = new Date().getHours(), isDaytime = curHour >= 8 && curHour < 17;
  const dynKws = (schedKws || config.syncRules?.descriptionKeywords || []).map((k) => k.toLowerCase().trim()).filter(Boolean);
  const getPrio = (st) => {
    const isMatch = dynKws.some((kw) => (st.studyDescription || '').toLowerCase().includes(kw));
    return (isDaytime && Number(st.numInstances || 0) > 400) ? -100 : (isMatch ? 1000 : 100);
  };
  const myPart = Number(config.peerCooperation?.partition ?? ((config.nodeId || '').includes('1ldu8l1') || (config.nodeId || '').includes('secondary') ? 1 : 0));
  const getB = (st) => { const d = String(st.accession || st.studyUid || '').replace(/\D/g, ''); return d ? Number(d.slice(-1)) % 2 : 0; };
  const todayDicom = formatDicomToday(), yesterdayDicom = formatDicomYesterday();
  toDownload.sort((a, b) => {
    const pDiff = getPrio(b) - getPrio(a);
    if (pDiff !== 0) return pDiff;
    const pA = getB(a) === myPart ? 1 : 0, pB = getB(b) === myPart ? 1 : 0;
    if (pB !== pA) return pB - pA;
    const sA = (a.studyDate === todayDicom ? 100 : (a.studyDate === yesterdayDicom ? 50 : 0));
    const sB = (b.studyDate === todayDicom ? 100 : (b.studyDate === yesterdayDicom ? 50 : 0));
    return sB !== sA ? sB - sA : (b.studyDate || '').localeCompare(a.studyDate || '') || (b.studyTime || '').localeCompare(a.studyTime || '');
  });

  if (inv?.registerDiscovered) results.newFound = inv.registerDiscovered(allDiscovered, { scope, totalFound: allDiscovered.length }).added || 0;
  if (inv?.setPacsDownloadQueue) inv.setPacsDownloadQueue(toDownload);

  const harvestMode = options.mode || config.harvest?.mode || config.harvestSchedule?.mode || config.syncRules?.syncMode || 'auto';
  if (harvestMode === 'manual') {
    results.message = `Manual Mode: ${allDiscovered.length} studies indexed to worklist. Downloads on-demand only.`;
    return results;
  }

  // Strict serial queue (concurrency = 1) to prevent socket & thread starvation on Hospital PACS
  for (const st of toDownload) {
    const targetMod = (st.modality || '').toUpperCase();
    const rawAllowed = config.harvestSchedule?.modalities || config.syncRules?.allowedModalities || ['MR'];
    const allowedMods = rawAllowed.map((m) => (m === 'MRI' ? 'MR' : m.toUpperCase()));
    if (!allowedMods.includes('ALL') && !allowedMods.includes('*') && !allowedMods.includes(targetMod)) {
      results.skipped++;
      results.details.push({ accession: st.accession, modality: st.modality, status: 'modality_disallowed_skipped' });
      continue;
    }
    let pollTimer = null;
    try {
      if (inv?.startPacsDownload) inv.startPacsDownload(st);
      pollTimer = setInterval(async () => {
        const cur = await countLocalSlicesForAccession(st.accession, port);
        if (cur && inv?.updatePacsDownloadProgress) inv.updatePacsDownloadProgress(st.accession, cur.sliceCount, st.numInstances, st.modality);
      }, 2000);
      try {
        await retrievePacsStudy(st.queryId, st.answerIndex, port);
      } catch (rErr) {
        await fetchSingleAccession(st.accession, port, true, { date: st.studyDate });
      }
      if (pollTimer) clearInterval(pollTimer);
      const expInstances = Number(st.numInstances || 0);
      const { finalLocal, sliceCount: finalSlices } = await waitForLocalSlices(st.accession, expInstances, port, (c) => {
        if (inv?.updatePacsDownloadProgress) inv.updatePacsDownloadProgress(st.accession, c, expInstances, st.modality);
      });
      if (inv?.markInSandbox) inv.markInSandbox(st.accession, { ...st, sliceCount: finalSlices, orthancStudyId: finalLocal?.orthancStudyId });
      if (uq?.enqueueStudy && matchesSyncRules({ modality: st.modality, studyDescription: st.studyDescription }, config.syncRules)) {
        uq.enqueueStudy({ ...st, totalSlices: expInstances || finalSlices });
      }
      if (typeof options.onStudyDownloaded === 'function') { try { options.onStudyDownloaded(st.accession); } catch {} }
      results.retrieved++;
      results.details.push({ accession: st.accession, patientName: st.patientName, slices: finalSlices, totalPacs: st.numInstances, status: 'in_sandbox' });
      // Polite pacing delay (20s during daytime, 3s off-peak) between studies to release PACS threads and allow scanner auto-pushes
      const coolDelayMs = isDaytime ? 20000 : 3000;
      await new Promise((r) => setTimeout(r, coolDelayMs));
    } catch (err) {
      if (pollTimer) clearInterval(pollTimer);
      if (inv?.markFailed) inv.markFailed(st.accession, err.message, st.modality);
      results.details.push({ accession: st.accession, status: 'error', error: err.message });
    }
  }

  return results;
}

async function fetchSingleAccession(accession, port = 18042, force = false, options = {}) {
  if (!accession) throw new Error('Missing accession number');
  const inv = getInventory(), cfg = loadConfig();
  const rawAllowed = cfg.harvestSchedule?.modalities || cfg.syncRules?.allowedModalities || ['MR'];
  const allowedMods = rawAllowed.map((m) => (m === 'MRI' ? 'MR' : m.toUpperCase()));

  if (!force && inv?.isAlreadyPresent && inv.isAlreadyPresent(accession)) {
    const cur = await countLocalSlicesForAccession(accession, port);
    if (cur?.sliceCount > 0) return { success: true, accession, status: 'already_present', sliceCount: cur.sliceCount };
  }
  const queryRes = await queryPacsStudiesWithRetry({ accession }, port);
  const { queryId, studies } = queryRes;
  if (!studies || studies.length === 0) throw new Error(`Study ${accession} not found on HMIS_PACS`);
  const target = studies.find((s) => (s.modality || '').toUpperCase() === 'MR') || studies.find((s) => allowedMods.includes((s.modality || '').toUpperCase())) || studies[0];
  const targetMod = (target.modality || '').toUpperCase();

  if (!allowedMods.includes('ALL') && !allowedMods.includes('*') && !allowedMods.includes(targetMod)) {
    return { success: false, accession, modality: target.modality, status: 'modality_disallowed', error: `Modality ${target.modality} not allowed by sync rules` };
  }

  if (inv?.startPacsDownload) inv.startPacsDownload(target);
  await retrievePacsStudy(queryId, target.answerIndex, port);
  const expInstances = Number(target.numInstances || 0);
  const { finalLocal, sliceCount: finalSlices } = await waitForLocalSlices(target.accession || accession, expInstances, port);
  if (inv?.markInSandbox) inv.markInSandbox(target.accession || accession, { ...target, sliceCount: finalSlices, orthancStudyId: finalLocal?.orthancStudyId });
  const uq = getUploadQueue();
  if (uq?.enqueueStudy && matchesSyncRules({ modality: target.modality, studyDescription: target.studyDescription }, cfg.syncRules)) {
    uq.enqueueStudy({ ...target, totalSlices: finalSlices });
  }
  return { success: true, accession: target.accession || accession, patientName: target.patientName, modality: target.modality, sliceCount: finalSlices };
}

async function syncLocalOrthancStudies(handleInstanceUploadFn, isAlreadySyncedFn, port = 18042, filterAccession = null) {
  const studies = await orthancHttp('GET', '/studies?expand', null, port);
  if (!Array.isArray(studies)) return { syncedStudies: 0, uploadedSlices: 0 };
  const inv = getInventory(), uq = getUploadQueue();
  const activeCfg = loadConfig(), allowedMods = (activeCfg.syncRules?.allowedModalities || ['MR']).map((m) => m.toUpperCase());
  let syncedStudies = 0, uploadedSlices = 0;

  const myPart = Number(activeCfg.peerCooperation?.partition ?? ((activeCfg.nodeId || '').includes('1ldu8l1') || (activeCfg.nodeId || '').includes('secondary') ? 1 : 0));
  const getB = (s) => { const d = String(s.MainDicomTags?.AccessionNumber || s.ID || '').replace(/\D/g, ''); return d ? Number(d.slice(-1)) % 2 : 0; };
  const todayDicom = formatDicomToday(), yesterdayDicom = formatDicomYesterday();
  studies.sort((a, b) => {
    const pA = getB(a) === myPart ? 1 : 0, pB = getB(b) === myPart ? 1 : 0;
    if (pB !== pA) return pB - pA;
    const dA = a.MainDicomTags?.StudyDate || '', dB = b.MainDicomTags?.StudyDate || '';
    const sA = (dA === todayDicom ? 100 : (dA === yesterdayDicom ? 50 : 0)), sB = (dB === todayDicom ? 100 : (dB === yesterdayDicom ? 50 : 0));
    return sB !== sA ? sB - sA : dB.localeCompare(dA) || (b.MainDicomTags?.StudyTime || '').localeCompare(a.MainDicomTags?.StudyTime || '');
  });

  for (const st of studies) {
    const tags = st.MainDicomTags || {}, pTags = st.PatientMainDicomTags || {};
    const acc = (tags.AccessionNumber || 'NO_ACC').trim().toUpperCase(), studyUid = tags.StudyInstanceUID || st.ID;
    if (filterAccession && acc !== filterAccession.trim().toUpperCase()) continue;

    const stDate = tags.StudyDate || '';
    const isRecent = activeCfg.syncRules?.todayOnly ? stDate === todayDicom : (stDate === todayDicom || stDate === yesterdayDicom);
    if (!filterAccession && !isRecent) continue;

    const seriesList = [];
    let totalStudyInstances = 0, primaryMod = 'MR', detectedAge = '', detectedSex = pTags.PatientSex || '', detectedDob = pTags.PatientBirthDate || '';

    for (const sId of st.Series || []) {
      try {
        const ser = await orthancHttp('GET', `/series/${sId}`, null, port);
        const sTags = ser.MainDicomTags || {}, mod = (sTags.Modality || 'MR').toUpperCase();
        if (!filterAccession && !allowedMods.includes(mod)) continue;
        primaryMod = mod;
        const instances = ser.Instances || [];
        totalStudyInstances += instances.length;
        if (!detectedAge && instances.length > 0) {
          try {
            const fTags = await orthancHttp('GET', `/instances/${instances[0]}/tags?simplify`, null, port);
            if (fTags.PatientAge) detectedAge = String(fTags.PatientAge).replace(/^0*(\d+).*$/, '$1');
            detectedSex = detectedSex || fTags.PatientSex || '';
            detectedDob = detectedDob || fTags.PatientBirthDate || '';
          } catch {}
        }
        seriesList.push({ sId, sTags, mod, instances, seriesTime: sTags.SeriesTime || '' });
      } catch {}
    }

    const firstSeriesTags = seriesList[0]?.sTags || {};
    const normDesc = normalizeClinicalDescription(tags.StudyDescription, firstSeriesTags.SeriesDescription, firstSeriesTags.ProtocolName, firstSeriesTags.BodyPartExamined, primaryMod, pTags.PatientName);
    if (!filterAccession && isAlreadySyncedFn(acc, primaryMod, totalStudyInstances)) continue;
    if (!filterAccession && uq?.isClaimedByPeer && uq.isClaimedByPeer(acc, primaryMod)) continue;
    const invData = inv?.loadInventory ? inv.loadInventory() : null;
    const invKey = inv?.findStudyKey ? inv.findStudyKey(invData, acc, primaryMod) : `${acc}_${primaryMod}`;
    const reg = invData?.studies ? invData.studies[invKey] : null;
    const expSlices = Number(reg?.totalPacsSlices || 0);
    if (!filterAccession && reg && (reg.state === 'downloading' || (expSlices > 0 && totalStudyInstances < expSlices))) continue;

    if (inv?.markInSandbox) {
      inv.markInSandbox(acc, {
        patientName: pTags.PatientName, patientId: pTags.PatientID, patientAge: detectedAge,
        patientSex: detectedSex, patientBirthDate: detectedDob, modality: primaryMod,
        studyDate: tags.StudyDate, studyTime: tags.StudyTime, studyUid, orthancStudyId: st.ID,
        studyDescription: normDesc, sliceCount: totalStudyInstances, seriesCount: seriesList.length || 1,
        seriesList: seriesList.map((s) => ({ seriesNumber: s.sTags.SeriesNumber || '1', seriesDescription: s.sTags.SeriesDescription || s.sTags.ProtocolName || 'Series', seriesTime: s.seriesTime, sliceCount: s.instances.length })),
      });
    }

    // STUDY-LEVEL SYNC FILTER: Keep study in Sandbox, but skip WAN upload if it doesn't match sync rules
    if (!filterAccession && !matchesSyncRules({ modality: primaryMod, studyDescription: normDesc }, activeCfg.syncRules)) {
      continue;
    }

    if (uq?.enqueueStudy && totalStudyInstances > 0) {
      uq.enqueueStudy({ accession: acc, patientName: pTags.PatientName || 'PATIENT', modality: primaryMod, studyDescription: normDesc, totalSlices: totalStudyInstances });
    }

    let studyUploaded = 0;
    const uploader = safeRequire('./s3-uploader');
    const sliceTasks = [];
    const seriesWorkerCount = Math.min(2, seriesList.length);
    let seriesIdx = 0;

    await Promise.all(Array.from({ length: seriesWorkerCount }, async () => {
      while (seriesIdx < seriesList.length) {
        const item = seriesList[seriesIdx++];
        if (!item) break;
        const { sId, sTags, mod, instances, seriesTime } = item;
        const sNum = String(sTags.SeriesNumber || '1');
        const seriesDesc = (sTags.SeriesDescription || sTags.ProtocolName || `Series_${sNum}`).replace(/[^a-zA-Z0-9_-]/g, '_');
        const resolvedDesc = normalizeClinicalDescription(tags.StudyDescription, sTags.SeriesDescription, sTags.ProtocolName, sTags.BodyPartExamined, mod, pTags.PatientName);

        let seriesZipDone = false;
        // High-speed Series-Level ZIP stream (10x faster than slice-by-slice, zero double storage)
        if (uploader.uploadSeriesZipToStaging && activeCfg.disableStaging !== true && sId && instances.length > 0) {
          try {
            const zipBuf = await fetchOrthancBuffer(`/series/${sId}/archive`, port, 120000);
            if (zipBuf && zipBuf.length > 0) {
              const zRes = await uploader.uploadSeriesZipToStaging(activeCfg, {
                accessionNumber: acc, patientName: (pTags.PatientName || 'PATIENT').replace(/[^a-zA-Z0-9_-]/g, '_'),
                patientId: pTags.PatientID || '', modality: mod, studyDate: tags.StudyDate || formatDicomToday(),
                studyTime: tags.StudyTime || '', studyDescription: resolvedDesc, studyUid, seriesNumber: sNum,
                seriesDescription: seriesDesc, totalStudySlices: totalStudyInstances, seriesSliceCount: instances.length,
              }, zipBuf);
              if (zRes && zRes.success) {
                seriesZipDone = true; studyUploaded += instances.length; uploadedSlices += instances.length;
                if (uq?.touchPipelineProgress) uq.touchPipelineProgress(acc, studyUploaded, totalStudyInstances);
              }
            }
          } catch (zErr) { console.warn('[SERIES_ZIP_ERR]', zErr.message); }
        }

        if (!seriesZipDone) {
          for (let i = 0; i < instances.length; i++) {
            sliceTasks.push({
              instanceId: instances[i], patientName: (pTags.PatientName || 'PATIENT').replace(/[^a-zA-Z0-9_-]/g, '_'),
              patientId: pTags.PatientID || '', patientAge: detectedAge, patientSex: detectedSex, patientBirthDate: detectedDob,
              studyDate: tags.StudyDate || formatDicomToday(), studyTime: tags.StudyTime || '', seriesTime,
              accessionNumber: acc, modality: mod, studyUid, seriesNumber: sNum,
              seriesDescription: seriesDesc, sopUid: instances[i], instanceNumber: String(i + 1),
              studyDescription: resolvedDesc, totalSlices: String(totalStudyInstances || instances.length), forceSync: Boolean(filterAccession),
            });
          }
        }
      }
    }));

    if (sliceTasks.length > 0) {
      let taskIdx = 0;
      const workerCount = Math.min(5, sliceTasks.length);
      await Promise.all(Array.from({ length: workerCount }, async () => {
        while (taskIdx < sliceTasks.length) {
          const task = sliceTasks[taskIdx++];
          try { if (await handleInstanceUploadFn(task)) { studyUploaded++; uploadedSlices++; } await new Promise((r) => setTimeout(r, 20)); } catch {}
        }
      }));
    }
    if (totalStudyInstances > 0 && studyUploaded >= totalStudyInstances && uq?.completeStudyUpload) {
      uq.completeStudyUpload(`${acc}_${primaryMod}`, { accessionNumber: acc, patientName: pTags.PatientName, patientId: pTags.PatientID, modality: primaryMod, studyDescription: normDesc, studyDate: tags.StudyDate, studyTime: tags.StudyTime, studyUid, totalSlices: totalStudyInstances });
      syncedStudies++;
    }
  }
  return { syncedStudies, uploadedSlices };
}

module.exports = {
  orthancHttp, formatDicomDate, formatDicomToday, formatDicomYesterday, resolveDicomDate, resolveDatesForScope, parseAccessionDate, formatPatientIdFilter,
  resolveDiscreteModality, mergeStudyLists, normalizeClinicalDescription, queryPacsStudies, queryPacsStudiesWithRetry, retrievePacsStudy, searchPacsOnDemand, harvestFromPacs, fetchSingleAccession, syncLocalOrthancStudies, fetchOrthancBuffer,
};
