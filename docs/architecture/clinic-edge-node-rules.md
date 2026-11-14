# Clinic Edge Node Architecture & Operating Rules

This document defines the strict operational rules, data invariants, and failure-mode mitigations for Rad Suite Clinic Edge Nodes deployed on hospital reporting workstations.

---

## 1. Zero Loose DCM in Cloud Storage Invariant
- **Rule**: **NEVER upload individual `.dcm` files to S3 Cloud Storage.**
- **Rationale**: Uploading individual slice files creates thousands of high-overhead HTTP PUT requests, exhausts S3 API quotas, leads to partial-study corruption during network drops, and prevents efficient streaming.
- **Enforcement**:
  1. Edge nodes package series into ZIP archives via Orthanc `/series/<id>/archive`.
  2. Series ZIPs are streamed directly to the VPS staging endpoint (`POST /api/clinic-node/stage-series-zip`).
  3. S3 Cloud Storage receives **ONLY consolidated Study ZIP archives**:
     `dicom/{YYYY}/{MM}/{MODALITY}/{ACCESSION}_{PATIENT}_{STUDY_UID}.zip`
     along with a companion manifest:
     `dicom/{YYYY}/{MM}/{MODALITY}/{ACCESSION}_{PATIENT}_{STUDY_UID}.manifest.json`
  4. Direct fallback upload from edge to S3 must use `/studies/<id>/archive` as a single `.zip` file. Individual `.dcm` slice PUTs are strictly forbidden.

---

## 2. Three-Tier Staging, Hot-Cache & Archival Pipeline
```
[Hospital PACS (172.29.43.250:8040)]
        │ C-GET (DIMSE LAN Gigabit)
        ▼
[Tier 1: Edge Sandbox (C:\MedicalSandbox\Orthanc)] (100 GB LRU Cache)
        │
        │ Series ZIP Stream (/api/clinic-node/stage-series-zip)
        ▼
[Tier 2: VPS Hot NVMe Cache (/storage/hot-cases/)] (Today & Yesterday Cases)
        │ ├── Instant Web Viewer Slices (0–1ms access)
        │ └── Zero WAN Retransmission
        │
        │ Consolidated Study ZIP PUT (hot-case-archiver.service)
        ▼
[Tier 3: Telegram S3 Cloud Archive] (Single Study .zip + .manifest.json)
```

1. **Tier 1 (Hospital LAN Ingestion)**: Orthanc pulls DICOM instances across hospital Gigabit LAN at wire speed.
2. **Tier 2 (VPS Hot-Staging Cache)**: Today and yesterday's studies are decompressed into VPS NVMe storage, allowing radiologists to report immediately without waiting for S3 downloads.
3. **Tier 3 (Polite Background Archiving)**: Once all series are complete, the VPS background archiver consolidates the entire study into one `.zip` and uploads to S3 in a single polite request.

---

## 3. Study Discovery & Keyword Filtering Rules
- **Harvest Schedule vs. Sync Rules**:
  - `harvestSchedule`: Governs what the edge node queries and pulls from the Hospital PACS into the local medical sandbox.
  - `syncRules`: Governs which studies are approved for WAN upload to VPS/S3.
- **The Keyword Bottleneck Pitfall**:
  - Setting `bypassKeywords: false` with a narrow keyword list (e.g. only `["spine", "brain"]`) will silently drop all MSK and body cases (Knee, Shoulder, Ankle, Hips, MRCP, Pelvis, Abdomen, Orbits).
  - To sync all scanned MRI studies, **`bypassKeywords: true` must be enabled** in `syncRules`.
- **Modality Scope**:
  - MRI scanner runs primarily daytime (08:00–01:00).
  - Night shifts (01:00–07:00) are reserved for emergency trauma CT scans.
  - Emergency CT Brain Plain trauma scans (`COD` - Call On Duty) must never be filtered out when querying all modalities.

---

## 4. DIMSE Association & PACS Port Protection
- **Association Pool Protection**: Hospital PACS association pools are restricted (often 2–5 concurrent threads).
- **Anti-Choking Rule**:
  - Daytime bulk harvesting without keyword limits on large 2,000+ slice CT volumes is strictly prohibited to avoid crashing PACS port `8040` (`ECONNREFUSED`).
  - The edge node must serialise C-FIND and C-GET operations.
  - Before issuing ad-hoc C-FIND/C-ECHO queries, inspect Orthanc jobs (`GET /jobs`) and cancel any hung or non-urgent `DicomGetScu` tasks.

---

## 5. Scanner-Local vs. Central PACS Discrepancies
- In hospital clinical environments, studies may appear in HMIS or on the MRI console before reaching the central PACS server (`HMIS_PACS`):
  - **Auto-push stalls**: If the MRI scanner technician did not send the completed study to `172.29.43.250`, or sent it only to the 3D workstation (Vitrea at `192.168.0.151`), central PACS C-FIND will return 0 results.
  - **Resolution**:
    1. Technicians can push directly to Orthanc (`172.29.40.103:11115` AET `RADIANT`).
    2. Radiologists can export cases from Vitrea/RadiAnt and import directly via the Rad Suite Workstation Import UI (`/workspace`).

---

## 6. Structured Daily Logging & 3-Day Retention Invariant
- **Rule**: Edge daemons (`clinic-agent.js`, `clinic-watchdog.js`, `pacs-worker.js`, `uploader-worker.js`) MUST use structured daily rolling logs managed by `clinic-logger.js`.
- **Retention Invariant**:
  - Keep strictly **2 to 3 days of logs** (`clinic-node-YYYY-MM-DD.log`). Files older than 72 hours (3 days) are automatically deleted on startup and every 60 minutes.
  - Runaway legacy static service logs (`agent.err.log`, `watchdog.err.log`, `orthanc.err.log`) exceeding 5 MB are automatically truncated to preserve a maximum 1 MB tail to protect disk space.
- **Remote Diagnostics**:
  - Radiologists and remote agents can query recent edge logs via reverse heartbeat (`action: 'get-logs'` with optional `{ lines, level, service }`) or trigger retention maintenance (`action: 'prune-logs'`) directly from the Web Workstation (`/clinic-node` -> System Health / Tools).
