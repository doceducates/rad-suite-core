/**
 * Orthanc DICOM C-FIND & C-GET Harvester for Hospital PACS (HMIS_PACS)
 * Strict Layer 2 module (<350 lines) compliant with AGENTS.md Rules 1 & 11.
 */
const http = require('http'), fs = require('fs'), path = require('path');
function safeRequire(p) { try { return require(p); } catch { return {}; } }
function loadConfig() { try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'agent-config.json'), 'utf8').replace(/^\uFEFF/, '')); } catch { return {}; } }
function getInventory() { try { return require('./local-inventory'); } catch { return null; } }
function getUploadQueue() { try { return require('./upload-queue'); } catch { return null; } }

const helpers = safeRequire('./pacs-query-helpers');
const {
  formatDicomDate = (d) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`,
  formatDicomToday = () => formatDicomDate(new Date()), formatDicomYesterday = () => formatDicomDate(new Date(Date.now() - 86400000)),
  resolveDicomDate = (inp) => inp || formatDicomToday(), parseAccessionDate = () => null, formatPatientIdFilter = (p) => p || '',
  resolveDiscreteModality = (m) => (m && m !== 'ALL' && m !== '*' ? m : 'MR'), detectStudyModality = (dm, d, p, fb) => fb || 'MR',
  mergeStudyLists = (lists) => [].concat(...lists), resolveDatesForScope = () => [formatDicomToday()],
  normalizeClinicalDescription = (desc, s, p, b, mod = 'MR') => desc || `${mod} Study`, matchesSyncRules = () => true,
  orthancHttp = () => Promise.reject(new Error('orthancHttp unavailable')), queryPacsStudies, queryPacsStudiesWithRetry,
  retrievePacsStudy, countLocalSlicesForAccession, hasActiveOrthancTransfer, countOrthancStudyInstances, searchPacsOnDemand,
} = helpers;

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

const FATAL_PACS_ERR_RX = /0xC000|DIMSE|DicomAssociation|ECONNREFUSED|EHOSTUNREACH|Timeout|timeout|protocol|500|socket|network|failed to receive/i;
const isFatalPacsError = (err) => FATAL_PACS_ERR_RX.test(String(err?.message || err || ''));

async function verifyRetrieveComplete(accession, expectedCount, queryId, answerIndex, port) {
  let cur = await countLocalSlicesForAccession(accession, port);
  if (expectedCount > 0 && (!cur || cur.sliceCount < expectedCount)) {
    await new Promise((r) => setTimeout(r, 3000));
    cur = await countLocalSlicesForAccession(accession, port);
    if (!cur || cur.sliceCount < expectedCount) {
      try { await retrievePacsStudy(queryId, answerIndex, port); } catch (e) { if (isFatalPacsError(e)) throw e; }
      await new Promise((r) => setTimeout(r, 3000));
      cur = await countLocalSlicesForAccession(accession, port);
    }
  }
  return cur;
}

async function harvestFromPacs(config, options = {}, isAlreadySyncedFn = () => false) {
  if (config.isPrimaryHarvester === false) {
    return { totalFound: 0, newFound: 0, matched: 0, retrieved: 0, skipped: 0, message: 'Secondary node: PACS harvesting disabled' };
  }
  const port = config.orthancHttpPort || 18042, inv = getInventory(), uq = getUploadQueue();
  const schedMods = config.harvestSchedule?.modalities && config.harvestSchedule.modalities.length > 0 ? config.harvestSchedule.modalities : null;
  const rawMods = (Array.isArray(options.modalities) && options.modalities.length > 0) ? options.modalities : (options.modality ? [options.modality] : (schedMods || config.syncRules?.allowedModalities || ['MR']));
  const modalities = Array.from(new Set(rawMods.map((m) => resolveDiscreteModality(m))));
  const targetMods = modalities.map((m) => (m === 'MRI' ? 'MR' : m.toUpperCase()));
  const scope = options.scope || config.harvestSchedule?.scope || 'last_2_days';
  const dates = resolveDatesForScope(scope, options.date, options.dates);
  const schedKws = config.harvestSchedule?.keywords?.length ? config.harvestSchedule.keywords : (config.syncRules?.descriptionKeywords || null);
  const harvestKws = (schedKws || []).map((k) => k.toLowerCase().trim()).filter(Boolean);
  const curHour = new Date().getHours(), dp = config.harvestSchedule?.daytimeProtection || {};
  const dpEnabled = dp.enabled !== false, dpStart = Number(dp.startHour ?? 8), dpEnd = Number(dp.endHour ?? 18), dpMaxSlices = Number(dp.maxSlicesDuringDaytime ?? 400);
  const isDaytime = dpEnabled && (dpStart < dpEnd ? (curHour >= dpStart && curHour < dpEnd) : (curHour >= dpStart || curHour < dpEnd));
  const rawBypass = options.bypassKeywords !== undefined ? Boolean(options.bypassKeywords) : Boolean(config.harvestSchedule?.bypassKeywords);
  const bypassKeywords = isDaytime && options.bypassKeywords !== true ? false : rawBypass;
  const sourceModality = String(options.sourceModality || 'HMIS_PACS').trim() || 'HMIS_PACS';
  const results = { totalFound: 0, newFound: 0, matched: 0, retrieved: 0, skipped: 0, sourceModality, datesQueried: dates, modalitiesQueried: modalities, details: [] };
  const allDiscovered = [], toDownload = [];

  for (const dateStr of dates) {
    for (const modality of modalities) {
      const { studies } = await queryPacsStudiesWithRetry({ modality, date: dateStr, modalityName: sourceModality }, port);
      const matching = studies.filter((st) => targetMods.includes((st.modality || '').toUpperCase() === 'MRI' ? 'MR' : (st.modality || '').toUpperCase()));
      results.totalFound += matching.length;
      allDiscovered.push(...matching);
      await new Promise((r) => setTimeout(r, 300));
    }
  }

  if (inv?.registerDiscovered) results.newFound = inv.registerDiscovered(allDiscovered, { scope, totalFound: allDiscovered.length }).added || 0;
  for (const st of allDiscovered) {
    if (isDaytime && Number(st.numInstances || 0) > dpMaxSlices) {
      results.skipped++; results.details.push({ accession: st.accession, modality: st.modality, status: 'daytime_heavy_deferred' }); continue;
    }
    if (!bypassKeywords && harvestKws.length > 0) {
      const desc = (st.studyDescription || '').toLowerCase().trim();
      if (desc.length > 0 && !harvestKws.some((kw) => desc.includes(kw))) { results.skipped++; continue; }
    }
    const alreadyInSandbox = inv?.isAlreadyPresent ? inv.isAlreadyPresent(st.accession || st.studyUid, st.modality, st.numInstances || 0) : false;
    if (alreadyInSandbox || isAlreadySyncedFn(st.accession || st.studyUid, st.modality, st.numInstances || 0)) {
      results.skipped++; results.details.push({ accession: st.accession, modality: st.modality, status: 'already_present_skipped' }); continue;
    }
    if (config.peerCooperation?.enabled !== false && uq?.isClaimedByPeer && uq.isClaimedByPeer(st.accession || st.studyUid, st.modality, config.nodeId)) {
      results.skipped++; results.details.push({ accession: st.accession, modality: st.modality, status: 'claimed_by_peer_skipped' }); continue;
    }
    results.matched++; toDownload.push(st);
  }

  const dynKws = (schedKws || config.syncRules?.descriptionKeywords || []).map((k) => k.toLowerCase().trim()).filter(Boolean);
  const getPrio = (st) => {
    const desc = (st.studyDescription || '').toLowerCase();
    const isMatch = dynKws.some((kw) => desc.includes(kw));
    const sl = Number(st.numInstances || 0);
    if (isDaytime && sl > dpMaxSlices) return -100; // Defer massive >400-slice studies during daytime
    return isMatch ? 1000 : 100; // Dynamic keyword match gets top priority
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

  if (inv?.setPacsDownloadQueue) inv.setPacsDownloadQueue(toDownload);

  // Strict serial queue (concurrency = 1) to prevent socket & thread starvation on Hospital PACS
  for (const st of toDownload) {
    const targetMod = (st.modality || '').toUpperCase(), rawAllowed = config.harvestSchedule?.modalities || config.syncRules?.allowedModalities || ['MR'];
    const allowedMods = rawAllowed.map((m) => (m === 'MRI' ? 'MR' : m.toUpperCase()));
    if (!allowedMods.includes('ALL') && !allowedMods.includes('*') && !allowedMods.includes(targetMod)) {
      results.skipped++; results.details.push({ accession: st.accession, modality: st.modality, status: 'modality_disallowed_skipped' }); continue;
    }
    let pollTimer = null;
    try {
      if (typeof hasActiveOrthancTransfer === 'function' && await hasActiveOrthancTransfer('', '', port)) {
        throw new Error(`Orthanc already has an active DicomGet transfer; aborting ${sourceModality} harvest to avoid association collision`);
      }
      if (inv?.startPacsDownload) inv.startPacsDownload(st);
      pollTimer = setInterval(async () => {
        const cur = await countLocalSlicesForAccession(st.accession, port);
        if (cur && inv?.updatePacsDownloadProgress) inv.updatePacsDownloadProgress(st.accession, cur.sliceCount, st.numInstances, st.modality);
      }, 2000);
      await retrievePacsStudy(st.queryId, st.answerIndex, port);
      if (pollTimer) clearInterval(pollTimer);
      const finalLocal = await verifyRetrieveComplete(st.accession, st.numInstances, st.queryId, st.answerIndex, port);
      const finalSlices = finalLocal?.sliceCount || 0;
      if (finalSlices === 0 || (st.numInstances > 0 && finalSlices < st.numInstances)) {
        if (inv?.markFailed) inv.markFailed(st.accession, `Incomplete PACS download: ${finalSlices}/${st.numInstances || '?'} slices`, st.modality, finalSlices);
        results.details.push({ accession: st.accession, patientName: st.patientName, slices: finalSlices, totalPacs: st.numInstances, status: 'incomplete_pacs_download' });
        continue;
      }
      const pacsTotal = Math.max(Number(st.numInstances || 0), finalSlices);
      if (inv?.markInSandbox) inv.markInSandbox(st.accession, { ...st, sliceCount: finalSlices, totalPacsSlices: pacsTotal, pacsVerifiedComplete: true, orthancStudyId: finalLocal?.orthancStudyId });
      if (uq?.enqueueStudy && matchesSyncRules({ modality: st.modality, studyDescription: st.studyDescription }, config.syncRules)) uq.enqueueStudy({ ...st, totalSlices: pacsTotal });
      if (typeof options.onStudyDownloaded === 'function') { try { options.onStudyDownloaded(st.accession); } catch {} }
      results.retrieved++; results.details.push({ accession: st.accession, patientName: st.patientName, slices: finalSlices, totalPacs: st.numInstances, status: 'in_sandbox' });
      await new Promise((r) => setTimeout(r, isDaytime ? 20000 : 5000));
    } catch (err) {
      if (pollTimer) clearInterval(pollTimer);
      if (inv?.markFailed) inv.markFailed(st.accession, err.message, st.modality);
      results.details.push({ accession: st.accession, status: 'error', error: err.message });
      if (isFatalPacsError(err)) throw err; // Abort loop immediately so pacs-worker trips 15m cooldown instead of hammering PACS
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
  const sourceModality = String(options.sourceModality || 'HMIS_PACS').trim() || 'HMIS_PACS';
  const queryRes = await queryPacsStudiesWithRetry({ accession, modalityName: sourceModality }, port);
  const { queryId, studies } = queryRes;
  if (!studies || studies.length === 0) throw new Error(`Study ${accession} not found on ${sourceModality}`);
  const target = studies.find((s) => (s.modality || '').toUpperCase() === 'MR') || studies.find((s) => allowedMods.includes((s.modality || '').toUpperCase())) || studies[0];
  const targetMod = (target.modality || '').toUpperCase();

  if (!allowedMods.includes('ALL') && !allowedMods.includes('*') && !allowedMods.includes(targetMod)) {
    return { success: false, accession, modality: target.modality, status: 'modality_disallowed', error: `Modality ${target.modality} not allowed by sync rules` };
  }

  if (inv?.startPacsDownload) inv.startPacsDownload(target);
  await retrievePacsStudy(queryId, target.answerIndex, port);
  const finalLocal = await verifyRetrieveComplete(target.accession || accession, target.numInstances, queryId, target.answerIndex, port);
  const finalSlices = finalLocal?.sliceCount || 0;
  if (finalSlices === 0 || (target.numInstances > 0 && finalSlices < target.numInstances)) {
    if (inv?.markFailed) inv.markFailed(target.accession || accession, `Incomplete PACS download: ${finalSlices}/${target.numInstances || '?'} slices`, target.modality, finalSlices);
    throw new Error(`Incomplete PACS download for ${accession}: ${finalSlices}/${target.numInstances || '?'} slices`);
  }
  const pacsTotal = Math.max(Number(target.numInstances || 0), finalSlices);
  if (inv?.markInSandbox) inv.markInSandbox(target.accession || accession, { ...target, sliceCount: finalSlices, totalPacsSlices: pacsTotal, pacsVerifiedComplete: true, orthancStudyId: finalLocal?.orthancStudyId });
  const uq = getUploadQueue();
  if (uq?.enqueueStudy && matchesSyncRules({ modality: target.modality, studyDescription: target.studyDescription }, cfg.syncRules)) {
    uq.enqueueStudy({ ...target, totalSlices: pacsTotal });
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
    const stDate = tags.StudyDate || '', isRecent = activeCfg.syncRules?.todayOnly ? stDate === todayDicom : (stDate === todayDicom || stDate === yesterdayDicom);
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
            if (!detectedSex && fTags.PatientSex) detectedSex = fTags.PatientSex;
            if (!detectedDob && fTags.PatientBirthDate) detectedDob = fTags.PatientBirthDate;
          } catch {}
        }
        seriesList.push({ sId, sTags, mod, instances, seriesTime: sTags.SeriesTime || '' });
      } catch {}
    }

    const firstSeriesTags = seriesList[0]?.sTags || {};
    const normDesc = normalizeClinicalDescription(tags.StudyDescription, firstSeriesTags.SeriesDescription, firstSeriesTags.ProtocolName, firstSeriesTags.BodyPartExamined, primaryMod, pTags.PatientName);
    if (!filterAccession && uq?.isClaimedByPeer && uq.isClaimedByPeer(acc, primaryMod)) continue;
    const invData = inv?.loadInventory ? inv.loadInventory(true) : null;
    const invKey = inv?.findStudyKey ? inv.findStudyKey(invData, acc, primaryMod) : `${acc}_${primaryMod}`;
    const reg = invData?.studies ? invData.studies[invKey] : null;
    const expSlices = Number(reg?.totalPacsSlices || 0);
    const targetStudySlices = Math.max(expSlices, totalStudyInstances);
    if (!filterAccession && isAlreadySyncedFn(acc, primaryMod, targetStudySlices)) continue;
    if (reg && reg.state === 'downloading') continue;
    if (!filterAccession && reg && reg.state === 'failed') continue;
    if (expSlices > 0 && totalStudyInstances < expSlices) continue;
    if (typeof hasActiveOrthancTransfer === 'function' && await hasActiveOrthancTransfer(acc, studyUid, port)) continue;
    const pacsVerified = Boolean(reg?.pacsVerifiedComplete && expSlices > 0 && totalStudyInstances >= expSlices);
    if (!pacsVerified && st.IsStable === false) continue;

    if (inv?.markInSandbox) {
      inv.markInSandbox(acc, {
        patientName: pTags.PatientName, patientId: pTags.PatientID, patientAge: detectedAge,
        patientSex: detectedSex, patientBirthDate: detectedDob, modality: primaryMod,
        studyDate: tags.StudyDate, studyTime: tags.StudyTime, studyUid, orthancStudyId: st.ID,
        studyDescription: normDesc, sliceCount: totalStudyInstances, totalPacsSlices: expSlices, seriesCount: seriesList.length || 1,
        seriesList: seriesList.map((s) => ({ seriesNumber: s.sTags.SeriesNumber || '1', seriesDescription: s.sTags.SeriesDescription || s.sTags.ProtocolName || 'Series', seriesTime: s.seriesTime, sliceCount: s.instances.length })),
      });
    }

    // STUDY-LEVEL SYNC FILTER: Keep study in Sandbox, but skip WAN upload if it doesn't match sync rules
    if (!filterAccession && !matchesSyncRules({ modality: primaryMod, studyDescription: normDesc }, activeCfg.syncRules)) continue;
    if (uq?.enqueueStudy && totalStudyInstances > 0) {
      uq.enqueueStudy({ accession: acc, patientName: pTags.PatientName || 'PATIENT', modality: primaryMod, studyDescription: normDesc, totalSlices: targetStudySlices });
    }
    let studyUploaded = 0, seriesIdx = 0;
    const uploader = safeRequire('./s3-uploader'), sliceTasks = [];
    await Promise.all(Array.from({ length: Math.min(2, seriesList.length) }, async () => {
      while (seriesIdx < seriesList.length) {
        const item = seriesList[seriesIdx++];
        if (!item) break;
        const { sId, sTags, mod, instances, seriesTime } = item, sNum = String(sTags.SeriesNumber || '1');
        const seriesDesc = (sTags.SeriesDescription || sTags.ProtocolName || `Series_${sNum}`).replace(/[^a-zA-Z0-9_-]/g, '_');
        const resolvedDesc = normalizeClinicalDescription(tags.StudyDescription, sTags.SeriesDescription, sTags.ProtocolName, sTags.BodyPartExamined, mod, pTags.PatientName);
        let seriesZipDone = false;
        if (uploader.uploadSeriesZipToStaging && activeCfg.disableStaging !== true && sId && instances.length > 0) {
          try {
            const zipBuf = await fetchOrthancBuffer(`/series/${sId}/archive`, port, 120000);
            if (zipBuf?.length > 0) {
              const zRes = await uploader.uploadSeriesZipToStaging(activeCfg, {
                accessionNumber: acc, patientName: (pTags.PatientName || 'PATIENT').replace(/[^a-zA-Z0-9_-]/g, '_'),
                patientId: pTags.PatientID || '', modality: mod, studyDate: tags.StudyDate || formatDicomToday(),
                studyTime: tags.StudyTime || '', studyDescription: resolvedDesc, studyUid, seriesNumber: sNum,
                seriesDescription: seriesDesc, totalStudySlices: targetStudySlices, seriesSliceCount: instances.length,
              }, zipBuf, 3);
              if (zRes?.success) {
                seriesZipDone = true; studyUploaded += instances.length; uploadedSlices += instances.length;
                if (uq?.touchPipelineProgress) uq.touchPipelineProgress(acc, studyUploaded, targetStudySlices);
              }
            }
          } catch (zErr) { console.warn(`[SERIES_ZIP_ERR] ${acc} S${sNum}:`, zErr.message); }
        }
        if (!seriesZipDone && activeCfg.disableStaging !== true) {
          for (let i = 0; i < instances.length; i++) {
            sliceTasks.push({ instanceId: instances[i], patientName: (pTags.PatientName || 'PATIENT').replace(/[^a-zA-Z0-9_-]/g, '_'), patientId: pTags.PatientID || '', patientAge: detectedAge, patientSex: detectedSex, patientBirthDate: detectedDob, studyDate: tags.StudyDate || formatDicomToday(), studyTime: tags.StudyTime || '', seriesTime, accessionNumber: acc, modality: mod, studyUid, seriesNumber: sNum, seriesDescription: seriesDesc, sopUid: instances[i], instanceNumber: String(i + 1), studyDescription: resolvedDesc, totalSlices: String(targetStudySlices || instances.length), forceSync: Boolean(filterAccession) });
          }
        }
      }
    }));
    if (sliceTasks.length > 0) {
      let taskIdx = 0;
      await Promise.all(Array.from({ length: Math.min(5, sliceTasks.length) }, async () => {
        while (taskIdx < sliceTasks.length) {
          const task = sliceTasks[taskIdx++];
          try { if (await handleInstanceUploadFn(task)) { studyUploaded++; uploadedSlices++; } await new Promise((r) => setTimeout(r, 20)); } catch {}
        }
      }));
    }
    const afterInstances = typeof countOrthancStudyInstances === 'function' ? await countOrthancStudyInstances(st.ID, port) : null;
    const grewDuringUpload = afterInstances !== null && afterInstances > totalStudyInstances;
    if (!grewDuringUpload && totalStudyInstances > 0 && studyUploaded >= totalStudyInstances && (expSlices === 0 || studyUploaded >= expSlices) && uq?.completeStudyUpload) {
      uq.completeStudyUpload(`${acc}_${primaryMod}`, { accessionNumber: acc, patientName: pTags.PatientName, patientId: pTags.PatientID, modality: primaryMod, studyDescription: normDesc, studyDate: tags.StudyDate, studyTime: tags.StudyTime, studyUid, sliceCount: studyUploaded, totalSlices: targetStudySlices });
      syncedStudies++;
    }
  }
  return { syncedStudies, uploadedSlices };
}
module.exports = { orthancHttp, formatDicomDate, formatDicomToday, formatDicomYesterday, resolveDicomDate, resolveDatesForScope, parseAccessionDate, formatPatientIdFilter, resolveDiscreteModality, mergeStudyLists, normalizeClinicalDescription, queryPacsStudies, queryPacsStudiesWithRetry, retrievePacsStudy, searchPacsOnDemand, harvestFromPacs, fetchSingleAccession, syncLocalOrthancStudies, fetchOrthancBuffer };
