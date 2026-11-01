"""
Rad Suite - PACS DIMSE Bridge (Python)
Executes C-ECHO, C-FIND, and C-GET against DICOM PACS (e.g., HMIS_PACS).
Communicates via JSON over stdin/stdout.
"""

import sys
import json
import os
import time
from datetime import datetime, timedelta

try:
    from pynetdicom import (
        AE,
        build_role,
        evt,
        StoragePresentationContexts,
        VerificationPresentationContexts,
    )
    from pynetdicom.sop_class import (
        StudyRootQueryRetrieveInformationModelFind,
        StudyRootQueryRetrieveInformationModelGet,
        Verification,
    )
    from pydicom.dataset import Dataset
except ImportError as e:
    print(json.dumps({"success": False, "error": f"DICOM packages not installed: {str(e)}"}))
    sys.exit(1)


def parse_dicom_date(val):
    if not val:
        return ""
    val_str = str(val).strip()
    if len(val_str) == 8:
        return f"{val_str[0:4]}-{val_str[4:6]}-{val_str[6:8]}"
    return val_str


def parse_dicom_time(val):
    if not val:
        return ""
    val_str = str(val).strip()
    if len(val_str) >= 6:
        return f"{val_str[0:2]}:{val_str[2:4]}:{val_str[4:6]}"
    return val_str


def compute_date_filter(date_range=None, date_from=None, date_to=None):
    today = datetime.now()
    if date_range == "today":
        return today.strftime("%Y%m%d")
    elif date_range == "yesterday":
        yesterday = today - timedelta(days=1)
        return yesterday.strftime("%Y%m%d")
    elif date_range == "week":
        start = today - timedelta(days=7)
        return f"{start.strftime('%Y%m%d')}-{today.strftime('%Y%m%d')}"
    elif date_range == "month":
        start = today - timedelta(days=30)
        return f"{start.strftime('%Y%m%d')}-{today.strftime('%Y%m%d')}"
    elif date_from or date_to:
        d_from = date_from.replace("-", "") if date_from else ""
        d_to = date_to.replace("-", "") if date_to else ""
        if d_from and d_to:
            return f"{d_from}-{d_to}"
        elif d_from:
            return f"{d_from}-"
        elif d_to:
            return f"-{d_to}"
    return ""


def do_cfind(params):
    host = params.get("host", os.environ.get("DEFAULT_PACS_HOST", "127.0.0.1"))
    port = int(params.get("port", 8040))
    calling_ae = params.get("callingAeTitle", "RAD_SUITE")
    called_ae = params.get("aeTitle", os.environ.get("DEFAULT_PACS_AETITLE", "PACS_CENTRAL"))
    modality = params.get("modality", "")
    date_filter = params.get("studyDate") or compute_date_filter(
        params.get("dateRange"),
        params.get("dateFrom"),
        params.get("dateTo")
    )
    patient_name = params.get("patientName", "")
    patient_id = params.get("patientId", "") or params.get("patientMrn", "")
    accession = params.get("accessionNumber", "")
    limit = int(params.get("limit", 150))

    ae = AE(ae_title=calling_ae)
    ae.add_requested_context(StudyRootQueryRetrieveInformationModelFind)

    assoc = ae.associate(host, port, ae_title=called_ae)
    if not assoc.is_established:
        return {"success": False, "error": f"Failed to associate with PACS at {host}:{port} ({called_ae})"}

    ds = Dataset()
    ds.QueryRetrieveLevel = "STUDY"

    if date_filter:
        ds.StudyDate = date_filter
    else:
        ds.StudyDate = ""

    # CRITICAL: HMIS_PACS rejects (0008,0060) Modality at Study Root level with 0xC000.
    # Standard DICOM uses (0008,0061) ModalitiesInStudy at Study Level.
    if modality and modality.upper() not in ("ALL", ""):
        m = modality.upper()
        if m in ("MRI", "MR"):
            ds.ModalitiesInStudy = "MR"
        elif m in ("CT",):
            ds.ModalitiesInStudy = "CT"
        elif m in ("CR", "DX", "XR"):
            ds.ModalitiesInStudy = "CR"
        elif m in ("US",):
            ds.ModalitiesInStudy = "US"
        else:
            ds.ModalitiesInStudy = m
    else:
        ds.ModalitiesInStudy = ""

    if patient_name:
        ds.PatientName = f"*{patient_name}*" if "*" not in patient_name else patient_name
    else:
        ds.PatientName = ""

    if patient_id:
        ds.PatientID = f"*{patient_id}*" if "*" not in patient_id else patient_id
    else:
        ds.PatientID = ""

    if accession:
        ds.AccessionNumber = f"*{accession}*" if "*" not in accession else accession
    else:
        ds.AccessionNumber = ""

    ds.StudyDescription = ""
    ds.StudyInstanceUID = ""
    ds.PatientSex = ""
    ds.PatientAge = ""
    ds.PatientBirthDate = ""
    ds.StudyTime = ""
    ds.ReferringPhysicianName = ""
    ds.NumberOfStudyRelatedInstances = ""
    ds.NumberOfStudyRelatedSeries = ""

    results = []
    try:
        responses = assoc.send_c_find(ds, StudyRootQueryRetrieveInformationModelFind)
        for status, identifier in responses:
            if status and status.Status in (0xFF00, 0xFF01) and identifier:
                p_name = str(getattr(identifier, "PatientName", "Unknown")).replace("^", " ").strip()
                p_id = str(getattr(identifier, "PatientID", "")).strip()
                acc = str(getattr(identifier, "AccessionNumber", "")).strip()
                uid = str(getattr(identifier, "StudyInstanceUID", "")).strip()
                raw_mod = str(getattr(identifier, "ModalitiesInStudy", "MR")).strip()
                mod = "MRI" if raw_mod.upper() == "MR" else raw_mod.upper()
                desc = str(getattr(identifier, "StudyDescription", "Diagnostic Study")).strip()
                s_date = parse_dicom_date(getattr(identifier, "StudyDate", ""))
                s_time = parse_dicom_time(getattr(identifier, "StudyTime", ""))
                gender = str(getattr(identifier, "PatientSex", "Other")).strip()
                if gender == "M":
                    gender = "Male"
                elif gender == "F":
                    gender = "Female"
                else:
                    gender = "Other"

                raw_age = str(getattr(identifier, "PatientAge", "")).strip()
                age = 45
                if raw_age:
                    digits = "".join(filter(str.isdigit, raw_age))
                    if digits:
                        age = int(digits)

                instances = 1
                try:
                    instances = int(getattr(identifier, "NumberOfStudyRelatedInstances", 1) or 1)
                except Exception:
                    pass

                series = 1
                try:
                    series = int(getattr(identifier, "NumberOfStudyRelatedSeries", 1) or 1)
                except Exception:
                    pass

                results.append({
                    "accessionNumber": acc or p_id or uid[-10:],
                    "patientName": p_name or "Unknown Patient",
                    "patientMrn": p_id,
                    "patientId": p_id,
                    "age": age,
                    "gender": gender,
                    "dateOfBirth": parse_dicom_date(getattr(identifier, "PatientBirthDate", "")),
                    "modality": mod,
                    "studyDescription": desc or "Magnetic Resonance Imaging",
                    "studyDate": f"{s_date}T{s_time or '12:00:00'}.000Z" if s_date else datetime.now().isoformat(),
                    "studyTime": s_time,
                    "numSeries": series,
                    "numInstances": instances,
                    "pacsServerAe": called_ae,
                    "studyInstanceUid": uid,
                    "referringDoctor": str(getattr(identifier, "ReferringPhysicianName", "")).strip() or None,
                    "source": "pacs",
                    "status": "draft",
                    "priority": "routine",
                })

                if len(results) >= limit:
                    break
    except Exception as e:
        assoc.release()
        return {"success": False, "error": f"Error during C-FIND query: {str(e)}"}

    assoc.release()
    return {"success": True, "count": len(results), "studies": results}


def do_cget(params):
    host = params.get("host", os.environ.get("DEFAULT_PACS_HOST", "127.0.0.1"))
    port = int(params.get("port", 8040))
    calling_ae = params.get("callingAeTitle", "RAD_SUITE")
    called_ae = params.get("aeTitle", os.environ.get("DEFAULT_PACS_AETITLE", "PACS_CENTRAL"))
    uid = params.get("studyInstanceUid")
    folder_path = params.get("destinationFolder")

    if not uid:
        return {"success": False, "error": "Missing studyInstanceUid for C-GET"}

    if not folder_path:
        acc = params.get("accessionNumber", "UNKNOWN")
        folder_path = os.path.join("E:\\Cases", f"PACS_{acc}")

    os.makedirs(folder_path, exist_ok=True)

    ae = AE(ae_title=calling_ae)
    ae.add_requested_context(StudyRootQueryRetrieveInformationModelGet)
    ext_neg = []
    for context in StoragePresentationContexts:
        ae.add_requested_context(context.abstract_syntax)
        ext_neg.append(build_role(context.abstract_syntax, scp_role=True))

    stored_files = []

    def handle_store(event):
        try:
            ds = event.dataset
            ds.file_meta = event.file_meta
            instance_uid = getattr(ds, "SOPInstanceUID", f"slice_{len(stored_files)+1}")
            out_path = os.path.join(folder_path, f"{instance_uid}.dcm")
            ds.save_as(out_path, write_like_original=False)
            stored_files.append(out_path)
            return 0x0000
        except Exception:
            return 0xC000

    handlers = [(evt.EVT_C_STORE, handle_store)]

    assoc = ae.associate(host, port, ae_title=called_ae, ext_neg=ext_neg, evt_handlers=handlers)
    if not assoc.is_established:
        return {"success": False, "error": f"Failed to associate for C-GET at {host}:{port}"}

    ds = Dataset()
    ds.QueryRetrieveLevel = "STUDY"
    ds.StudyInstanceUID = uid

    try:
        responses = assoc.send_c_get(ds, StudyRootQueryRetrieveInformationModelGet)
        for status, identifier in responses:
            pass
    except Exception as e:
        assoc.release()
        return {"success": False, "error": f"C-GET failed: {str(e)}", "instancesRetrieved": len(stored_files)}

    assoc.release()
    return {
        "success": True,
        "folderPath": folder_path,
        "instancesRetrieved": len(stored_files),
        "message": f"Retrieved {len(stored_files)} DICOM files to {folder_path}"
    }


def main():
    if len(sys.argv) < 2:
        print(json.dumps({"success": False, "error": "Missing command (cfind, cget, cecho)"}))
        sys.exit(1)

    cmd = sys.argv[1].lower()
    input_data = {}
    if len(sys.argv) > 2:
        try:
            input_data = json.loads(sys.argv[2])
        except Exception:
            pass
    elif not sys.stdin.isatty():
        try:
            raw = sys.stdin.read()
            if raw.strip():
                input_data = json.loads(raw)
        except Exception:
            pass

    if cmd == "cfind":
        result = do_cfind(input_data)
        print(json.dumps(result))
    elif cmd == "cget":
        result = do_cget(input_data)
        print(json.dumps(result))
    elif cmd == "cecho":
        host = input_data.get("host", os.environ.get("DEFAULT_PACS_HOST", "127.0.0.1"))
        port = int(input_data.get("port", 8040))
        calling_ae = input_data.get("callingAeTitle", "RAD_SUITE")
        called_ae = input_data.get("aeTitle", os.environ.get("DEFAULT_PACS_AETITLE", "PACS_CENTRAL"))
        ae = AE(ae_title=calling_ae)
        ae.requested_contexts = VerificationPresentationContexts
        start = time.time()
        assoc = ae.associate(host, port, ae_title=called_ae)
        if assoc.is_established:
            status = assoc.send_c_echo()
            latency = int((time.time() - start) * 1000)
            assoc.release()
            print(json.dumps({"success": True, "latencyMs": latency}))
        else:
            print(json.dumps({"success": False, "error": "Could not establish DICOM association"}))
    else:
        print(json.dumps({"success": False, "error": f"Unknown command: {cmd}"}))


if __name__ == "__main__":
    main()
