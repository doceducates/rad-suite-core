-- Orthanc Event Hook: Lossless DICOM Interception & Agent Notification
-- Runs inside Orthanc background worker thread in Windows Session 0

local function cleanText(str)
  if not str then return "UNKNOWN" end
  local clean = string.gsub(str, "%^", " ")
  clean = string.gsub(clean, "[\r\n\t]", " ")
  clean = string.gsub(clean, "%s+", " ")
  clean = string.gsub(clean, "^%s*(.-)%s*$", "%1")
  return clean
end

local function sanitizeSafe(str)
  if not str then return "UNKNOWN" end
  local clean = string.gsub(str, "[^%w%-_]", "_")
  clean = string.gsub(clean, "_+", "_")
  return clean
end

function OnStoredInstance(instanceId, tags, metadata)
  local patientName = cleanText(tags['PatientName'])
  local patientId = cleanText(tags['PatientID'])
  local studyDate = cleanText(tags['StudyDate'] or os.date("%Y%m%d"))
  local studyTime = cleanText(tags['StudyTime'] or "")
  local accessionNumber = sanitizeSafe(tags['AccessionNumber'] or "NO_ACC")
  local modality = sanitizeSafe(tags['Modality'] or "MR")
  local studyInstanceUid = tags['StudyInstanceUID'] or ""
  local seriesInstanceUid = tags['SeriesInstanceUID'] or ""
  local seriesNumber = sanitizeSafe(tags['SeriesNumber'] or "1")
  local seriesDescription = cleanText(tags['SeriesDescription'] or tags['ProtocolName'] or "Series")
  local sopInstanceUid = tags['SOPInstanceUID'] or instanceId
  local instanceNumber = sanitizeSafe(tags['InstanceNumber'] or "1")
  local studyDescription = cleanText(tags['StudyDescription'] or "")
  local patientSex = cleanText(tags['PatientSex'] or "")
  local patientBirthDate = cleanText(tags['PatientBirthDate'] or "")
  local patientAge = cleanText(tags['PatientAge'] or "")
  local seriesTime = cleanText(tags['SeriesTime'] or "")
  local acquisitionTime = cleanText(tags['AcquisitionTime'] or "")

  local payload = string.format(
    '{"instanceId":"%s","patientName":"%s","patientId":"%s","studyDate":"%s","studyTime":"%s","accessionNumber":"%s","modality":"%s","studyUid":"%s","seriesUid":"%s","seriesNumber":"%s","seriesDescription":"%s","sopUid":"%s","instanceNumber":"%s","studyDescription":"%s","patientSex":"%s","patientBirthDate":"%s","patientAge":"%s","seriesTime":"%s","acquisitionTime":"%s"}',
    instanceId,
    patientName,
    patientId,
    studyDate,
    studyTime,
    accessionNumber,
    modality,
    studyInstanceUid,
    seriesInstanceUid,
    seriesNumber,
    seriesDescription,
    sopInstanceUid,
    instanceNumber,
    studyDescription,
    patientSex,
    patientBirthDate,
    patientAge,
    seriesTime,
    acquisitionTime
  )

  local success, err = pcall(function()
    HttpPost('http://127.0.0.1:3005/api/internal/instance-stored', payload)
  end)

  if not success then
    pcall(function()
      HttpPost('http://127.0.0.1:3000/api/internal/instance-stored', payload)
    end)
  end
end
