/**
 * Pure Query, Date & Accession Helpers for Orthanc & Hospital PACS C-FIND
 * Modularized under AGENTS.md Rule 1 (<250 lines) and Rule 11.
 */

function formatDicomDate(d) {
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
}
const formatDicomToday = () => formatDicomDate(new Date());
const formatDicomYesterday = () => formatDicomDate(new Date(Date.now() - 24 * 60 * 60 * 1000));

function resolveDicomDate(input) {
  if (!input) return formatDicomToday();
  const s = String(input).trim().toLowerCase();
  if (s === 'today') return formatDicomToday();
  if (s === 'yesterday') return formatDicomYesterday();
  const digits = s.replace(/[^0-9]/g, '');
  return digits.length === 8 ? digits : formatDicomToday();
}

/**
 * Extracts hospital code, year, and month from Punjab HMIS 12-digit accession (e.g. 192610002999)
 */
function parseAccessionDate(accession) {
  if (!accession) return null;
  const digits = String(accession).trim().replace(/[^0-9]/g, '');
  if (digits.length === 12) {
    const hosp = digits.slice(0, 2);
    const yr = `20${digits.slice(2, 4)}`;
    const mo = digits.slice(4, 6);
    const moNum = parseInt(mo, 10);
    if (moNum >= 1 && moNum <= 12) {
      const lastDay = new Date(Number(yr), moNum, 0).getDate();
      return {
        hospitalCode: hosp,
        year: yr,
        month: mo,
        datePrefix: `${yr}${mo}`,
        dateRange: `${yr}${mo}01-${yr}${mo}${String(lastDay).padStart(2, '0')}`,
      };
    }
  }
  return null;
}

/**
 * Wraps 3 to 8 digit MR numbers with wildcards for Hospital PACS (e.g. 0365 -> *0365*)
 */
function formatPatientIdFilter(patId) {
  if (!patId) return '';
  const s = String(patId).trim();
  if (s.startsWith('*') && s.endsWith('*')) return s;
  const digits = s.replace(/[^0-9]/g, '');
  return (digits.length >= 3 && digits.length <= 8) ? `*${digits}*` : s;
}

/**
 * Hospital PACS drops empty or wildcard modalities; enforces discrete modality (defaults to MR)
 */
function resolveDiscreteModality(mod) {
  if (!mod) return 'MR';
  const clean = String(mod).trim().toUpperCase();
  if (clean === '' || clean === 'ALL' || clean === '*') return 'MR';
  return clean.split('\\')[0].trim() || 'MR';
}

/**
 * Robustly detects study modality inspecting description keywords first, then DICOM tag, then fallback
 */
function detectStudyModality(dicomMod, studyDesc, patientName = '', fallbackMod = 'MR', studyTime = '') {
  const p = (patientName || '').toUpperCase();
  if (
    /\b(CT|HRCT|NCCT|CECT|COD)\b/i.test(p) ||
    p.endsWith(' COD') ||
    p.includes(' COD ') ||
    /\bCT\s+(CHEST|BRAIN|HEAD|ABDO|KUB|PELVIS)\b/i.test(p)
  ) return 'CT';

  const d = (studyDesc || '').trim();
  const time = (studyTime || '').replace(/[^0-9]/g, '').slice(0, 6);
  const hour = time.length >= 2 ? parseInt(time.slice(0, 2), 10) : -1;
  const isGeneric = !d || d.toUpperCase() === 'MR STUDY' || d.toUpperCase() === 'STUDY' || d.toUpperCase() === 'SCAN';
  if (hour >= 1 && hour < 8 && isGeneric && !/\b(MRI|T2|T1|STIR|DWI|MRCP)\b/i.test(d)) return 'CT';

  if (/^(ct|hrct|ncct|cect|cta|ctpa)\b/i.test(d) || /\bct\s*(study|scan|brain|chest|abdo|head|pelvis|spine|neck|kub|angio)/i.test(d) || d.toUpperCase() === 'CT STUDY') {
    return 'CT';
  }
  if (/^(mr|mri|mrs|mrcp|mra)\b/i.test(d) || /\bmri?\s*(study|scan|brain|spine|pelvis|knee|lss|c\s*spine|whole\s*spine)/i.test(d) || d.toUpperCase() === 'MR STUDY' || d.toUpperCase() === 'MRI STUDY') {
    return 'MR';
  }
  const raw = (dicomMod || '').split('\\')[0].trim().toUpperCase();
  if (raw === 'MRI') return 'MR';
  if (raw && raw !== 'ALL' && raw !== '*') return raw;
  if (/\b(MR|MRI|MRCP)\b/.test(p)) return 'MR';
  const fb = (fallbackMod || '').trim().toUpperCase();
  return (fb && fb !== 'ALL' && fb !== '*') ? (fb === 'MRI' ? 'MR' : fb) : 'MR';
}

/**
 * Deduplicates and merges multi-tap study answer arrays by studyUid or accession
 */
function mergeStudyLists(passes = []) {
  const map = new Map();
  for (const list of passes) {
    if (!Array.isArray(list)) continue;
    for (const s of list) {
      const k = s.studyUid || s.accession;
      if (k) map.set(k, { ...(map.get(k) || {}), ...s });
    }
  }
  return Array.from(map.values());
}

function resolveDatesForScope(scope, explicitDate, explicitDates) {
  if (Array.isArray(explicitDates) && explicitDates.length > 0) {
    return Array.from(new Set(explicitDates.map(resolveDicomDate))).sort();
  }
  if (explicitDate && String(explicitDate).trim().length > 0) {
    const clean = String(explicitDate).trim().toLowerCase();
    if (clean !== 'last_2_days' && clean !== 'rolling_48h') return [resolveDicomDate(explicitDate)];
  }
  const normScope = String(scope || explicitDate || 'today').trim().toLowerCase();
  if (normScope === 'yesterday') return [formatDicomYesterday()];
  if (normScope === 'last_2_days' || normScope === 'rolling_48h') return [formatDicomYesterday(), formatDicomToday()];
  return [formatDicomToday()];
}

function normalizeClinicalDescription(studyDesc, seriesDesc, protocol, bodyPart, mod = 'MR', patientName = '') {
  const d = (studyDesc || '').trim().toUpperCase();
  const isGeneric = !d || d === 'CT STUDY' || d === 'MR STUDY' || d === 'MRI STUDY' || d === 'STUDY' || d === 'DIAGNOSTIC STUDY' || d === 'SCAN' || d === 'EXAM';
  if (d && !isGeneric) {
    if (d === 'LS' || d === 'LSPINE' || d === 'L-SPINE' || d === 'LSS') return `${mod === 'CT' ? 'CT' : 'MRI'} L/S Spine`;
    if (d === 'CS' || d === 'CSPINE' || d === 'C-SPINE') return `${mod === 'CT' ? 'CT' : 'MRI'} Cervical Spine`;
    if (d === 'DS' || d === 'DSPINE' || d === 'D-SPINE' || d === 'DL') return `${mod === 'CT' ? 'CT' : 'MRI'} Dorsal Spine`;
    if (d.includes('BRAIN') && d.includes('ORBIT')) return `${mod} Brain & Orbits`;
    if (d === 'BRAIN' || d === 'HEAD') return `${mod} Brain`;
    return d.startsWith('MR') || d.startsWith('CT') ? studyDesc.trim() : `${mod} ${studyDesc.trim()}`;
  }
  const s = (seriesDesc || protocol || bodyPart || '').trim().toUpperCase();
  if (s && s !== 'SERIES' && !/^SERIES_\d+$/.test(s)) {
    if (s.includes('LSPINE') || s.includes('L-SPINE') || s.includes('L/S') || s.includes('LUMBAR') || s.includes('LSS')) return `${mod === 'CT' ? 'CT' : 'MRI'} L/S Spine`;
    if (s.includes('CSPINE') || s.includes('C-SPINE') || s.includes('C/S') || s.includes('CERVICAL')) return `${mod === 'CT' ? 'CT' : 'MRI'} Cervical Spine`;
    if (s.includes('DSPINE') || s.includes('D-SPINE') || s.includes('D/S') || s.includes('DORSAL')) return `${mod === 'CT' ? 'CT' : 'MRI'} Dorsal Spine`;
    if (s.includes('BRAIN') || s.includes('HEAD')) return `${mod} Brain`;
    if (s.includes('KUB')) return `${mod} KUB NC`;
    if (s.includes('CHEST')) return `${mod} Chest`;
    if (s.includes('PELVIS')) return `${mod} Pelvis`;
    if (s.includes('KNEE')) return `${mod} Knee`;
    return s.startsWith('MR') || s.startsWith('CT') ? (seriesDesc || protocol || bodyPart).trim() : `${mod} ${(seriesDesc || protocol || bodyPart).trim()}`;
  }
  const p = (patientName || '').toUpperCase();
  if (p.includes('KUB')) return `${mod} KUB NC`;
  if (p.includes('BRAIN 3D') || p.includes('3D BRAIN')) return `${mod} Brain 3D`;
  if (p.includes('L/S 3D') || p.includes('3D L/S') || p.includes('LSS 3D')) return `${mod} L/S Spine 3D`;
  if (p.includes('LT KNEE') || p.includes('LEFT KNEE')) return `${mod} Left Knee`;
  if (p.includes('RT KNEE') || p.includes('RIGHT KNEE')) return `${mod} Right Knee`;
  if (p.includes('PELVIS')) return `${mod} Pelvis`;
  if (p.includes('COD')) return 'CT Brain Plain';
  return `${mod} Study`;
}

const SPINE_SHORTHANDS = ['ls', 'lss', 'cs', 'css', 'ds', 'dss', 'dl', 'lspine', 'cspine', 'dspine', 'spine', 'lumbar', 'lumbosacral', 'cervical', 'dorsal', 'thoracic'];

function matchesSyncRules(data, rules) {
  if (!data || data.forceSync || !rules) return true;
  if (rules.syncMode === 'manual') return false;
  if (Array.isArray(rules.allowedModalities) && rules.allowedModalities.length > 0) {
    const mod = (data.modality || 'MR').toUpperCase();
    const allowed = rules.allowedModalities.map((m) => m.toUpperCase());
    if (!allowed.includes(mod) && !allowed.includes('ALL') && !allowed.includes('*')) return false;
  }
  if (!rules.bypassKeywords && Array.isArray(rules.descriptionKeywords) && rules.descriptionKeywords.length > 0) {
    const combined = `${data.studyDescription || ''} ${data.seriesDescription || ''}`.toLowerCase();
    const userKws = rules.descriptionKeywords.map((k) => k.toLowerCase().trim()).filter(Boolean);
    const hasSpineKw = userKws.some((k) => SPINE_SHORTHANDS.includes(k));
    const activeKws = hasSpineKw ? Array.from(new Set([...userKws, ...SPINE_SHORTHANDS])) : userKws;
    const matched = activeKws.some((kw) => {
      const rx = new RegExp(`(^|[^a-z0-9])${kw.replace(/[.*+?^${}()|[\\]\\]/g, '\\$&')}([^a-z0-9]|$)`, 'i');
      return rx.test(combined);
    });
    if (!matched) return false;
  }
  return true;
}

function orthancHttp(method, endpointPath, payload = null, port = 18042, timeoutMs = 45000) {
  const http = require('http');
  return new Promise((resolve, reject) => {
    const bodyStr = payload ? (typeof payload === 'string' ? payload : JSON.stringify(payload)) : null;
    const headers = bodyStr ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(bodyStr) } : {};
    const req = http.request({ hostname: '127.0.0.1', port, path: endpointPath, method, headers, timeout: timeoutMs }, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => (res.statusCode >= 200 && res.statusCode < 300 ? resolve(data ? JSON.parse(data) : {}) : reject(new Error(`Orthanc HTTP ${res.statusCode}: ${data}`))));
    });
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error(`Orthanc timeout (${timeoutMs}ms) on ${endpointPath}`)));
    if (bodyStr) req.write(bodyStr);
    req.end();
  });
}

async function queryPacsStudies(filters = {}, port = 18042) {
  const isAccQuery = Boolean(filters.accession && String(filters.accession).trim().length > 0);
  const dateStr = isAccQuery ? '' : resolveDicomDate(filters.date);
  const isAllMod = !filters.modality || String(filters.modality).trim().toUpperCase() === 'ALL' || String(filters.modality).trim() === '*';
  const modFilter = isAccQuery || isAllMod ? '' : resolveDiscreteModality(filters.modality);
  const patIdFilter = formatPatientIdFilter(filters.patientId);
  const modName = String(filters.modalityName || 'HMIS_PACS').trim() || 'HMIS_PACS';
  const queryPath = modName === 'HMIS_PACS' ? '/modalities/HMIS_PACS/query' : `/modalities/${modName}/query`;

  const queryPayload = {
    Level: 'Study',
    Query: {
      StudyDate: dateStr, StudyTime: '', ModalitiesInStudy: isAccQuery ? '' : modFilter,
      AccessionNumber: isAccQuery ? String(filters.accession).trim() : '',
      PatientID: patIdFilter, PatientName: '', StudyDescription: '', StudyInstanceUID: '',
      NumberOfStudyRelatedInstances: '', NumberOfStudyRelatedSeries: '',
      PatientBirthDate: '', PatientSex: '',
    },
  };

  // Use 65s (> Orthanc 30s DicomScuTimeout) so Orthanc closes slow associations cleanly before HTTP aborts
  const queryRes = await orthancHttp('POST', queryPath, queryPayload, port, 65000);
  const queryId = queryRes.ID;
  if (!queryId) throw new Error('Failed to obtain Query ID from Orthanc');

  const answers = await orthancHttp('GET', `/queries/${queryId}/answers`, null, port);
  const studies = [];
  for (const idx of (Array.isArray(answers) ? answers : [])) {
    try {
      const c = await orthancHttp('GET', `/queries/${queryId}/answers/${idx}/content?simplify`, null, port);
      const rawName = c.PatientName || 'PATIENT';
      const cleanName = typeof rawName === 'string' ? rawName.replace(/\^/g, ' ').replace(/\s+/g, ' ').trim() : 'PATIENT';
      const detectedMod = detectStudyModality(c.ModalitiesInStudy || c.Modality, c.StudyDescription, cleanName, modFilter || 'MR', c.StudyTime);
      if (!isAccQuery && modFilter && modFilter !== 'ALL' && modFilter !== '*' && detectedMod !== modFilter) {
        continue;
      }
      const rawAge = c.PatientAge ? String(c.PatientAge).replace(/^0*(\d+).*$/, '$1') : '';
      studies.push({
        queryId, answerIndex: idx,
        accession: (c.AccessionNumber || filters.accession || '').trim(),
        patientName: cleanName, patientId: (c.PatientID || '').trim(),
        patientAge: rawAge, patientBirthDate: (c.PatientBirthDate || '').trim(), patientSex: (c.PatientSex || '').trim(),
        studyDescription: normalizeClinicalDescription(c.StudyDescription, null, null, null, detectedMod),
        modality: detectedMod, studyDate: c.StudyDate || dateStr || (accParsed ? accParsed.datePrefix : ''),
        studyTime: c.StudyTime || '', studyUid: c.StudyInstanceUID || '',
        numInstances: Number(c.NumberOfStudyRelatedInstances || 0),
        numSeries: Number(c.NumberOfStudyRelatedSeries || 0),
      });
    } catch {}
  }
  return { queryId, studies };
}

async function queryPacsStudiesWithRetry(filters = {}, port = 18042) {
  // Polite single query: AGENTS.md Anti-Choking Invariant. Never fire rapid-fire 1s back-to-back associations.
  return await queryPacsStudies(filters, port);
}

async function retrievePacsStudy(queryId, answerIndex, port = 18042) {
  return orthancHttp('POST', `/queries/${queryId}/answers/${answerIndex}/retrieve`, '', port, 180000);
}

async function countLocalSlicesForAccession(accession, port = 18042) {
  try {
    const studies = await orthancHttp('GET', '/studies?expand', null, port, 8000);
    if (!Array.isArray(studies)) return null;
    const match = studies.find((st) => (st.MainDicomTags?.AccessionNumber || '').trim().toUpperCase() === accession.trim().toUpperCase());
    if (!match) return null;
    let count = 0;
    for (const sId of match.Series || []) {
      try {
        const ser = await orthancHttp('GET', `/series/${sId}`, null, port, 5000);
        count += Array.isArray(ser.Instances) ? ser.Instances.length : 0;
      } catch {}
    }
    return { orthancStudyId: match.ID, sliceCount: count };
  } catch { return null; }
}

async function hasActiveOrthancTransfer(accession, studyUid = '', port = 18042) {
  try {
    const jobs = await orthancHttp('GET', '/jobs?expand', null, port, 4000);
    if (!Array.isArray(jobs)) return false;
    const accUpper = String(accession || '').trim().toUpperCase();
    return jobs.some((j) => {
      if (!j || (j.State !== 'Running' && j.State !== 'Pending')) return false;
      if (!/DicomGet|DicomMove|CGet|CMove/i.test(String(j.Type || ''))) return false;
      const body = JSON.stringify(j.Content || {}).toUpperCase();
      return (accUpper && body.includes(accUpper)) || (studyUid && body.includes(String(studyUid).toUpperCase())) || body === '{}';
    });
  } catch { return false; }
}

async function countOrthancStudyInstances(orthancStudyId, port = 18042) {
  try {
    const st = await orthancHttp('GET', `/studies/${orthancStudyId}`, null, port, 5000);
    let count = 0;
    for (const sId of st.Series || []) {
      const ser = await orthancHttp('GET', `/series/${sId}`, null, port, 4000);
      count += Array.isArray(ser.Instances) ? ser.Instances.length : 0;
    }
    return count;
  } catch { return null; }
}

async function searchPacsOnDemand(filters = {}, port = 18042) {
  const { queryId, studies } = await queryPacsStudiesWithRetry(filters, port);
  let filtered = studies;
  if (filters.modality && filters.modality !== 'ALL' && filters.modality !== '*') {
    const target = (filters.modality === 'MRI' ? 'MR' : filters.modality).toUpperCase();
    filtered = studies.filter((s) => (s.modality || '').toUpperCase() === target);
  }
  try {
    const inv = require('./local-inventory');
    if (inv?.registerDiscovered) inv.registerDiscovered(filtered, { scope: filters.date || 'today', totalFound: filtered.length });
  } catch {}
  return { queryId, totalFound: filtered.length, studies: filtered };
}

module.exports = {
  formatDicomDate,
  formatDicomToday,
  formatDicomYesterday,
  resolveDicomDate,
  parseAccessionDate,
  formatPatientIdFilter,
  resolveDiscreteModality,
  detectStudyModality,
  mergeStudyLists,
  resolveDatesForScope,
  normalizeClinicalDescription,
  SPINE_SHORTHANDS,
  matchesSyncRules,
  orthancHttp,
  queryPacsStudies,
  queryPacsStudiesWithRetry,
  retrievePacsStudy,
  countLocalSlicesForAccession,
  hasActiveOrthancTransfer,
  countOrthancStudyInstances,
  searchPacsOnDemand,
};
