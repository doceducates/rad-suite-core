# Automated DICOM-to-Provisional-Report & My Cases Workflow

> **Status:** Operational Specification (Documentation Baseline for Future Automation)  
> **Applies To:** `rad-suite-core` (Local Workstation `port 3780`, `radsuite.db`, `C:\Users\muham\Downloads\cases\My_Cases`)  
> **Companion Rules:** [`CLINICAL_REPORTING_RULES.md`](./CLINICAL_REPORTING_RULES.md) · [`worklist-and-allocation.md`](../features/worklist-and-allocation.md) · [`patient-and-case-management.md`](../features/patient-and-case-management.md)

---

## 1. Purpose & Design Philosophy

This document defines the exact, repeatable end-to-end workflow for converting locally downloaded PACS/DICOM case folders into:
1. **Claimed "My Cases" workstation entries** in `radsuite.db` (immediately visible under the active shift queue without requiring manual UI entry).
2. **Anatomically verified provisional (`preliminary`) reports** in TipTap-compliant HTML, ready for consultant discussion, rapid editing, and final sign-out.

It also establishes strict guardrails separating **Mode A (DICOM-Derived Provisional Drafting)** from **Mode B (Consultant-Discussed Dictation Import)** so that no step corrupts patient demographics, mislabels vertebral levels, swaps laterality, or alters dictated consultant findings.

---

## 2. End-to-End Pipeline Overview

```
Local Case Folder (DCM/ + META/)
   │
   ▼
[Phase 1] Fast Metadata Extraction & DB Resolution
   │  • Read 1 sample .dcm header + META JSONs (avoid full pixel load)
   │  • Handle empty AccessionNumber fallback (= PatientID, is_manual=1)
   │  • Normalize MRN (strip hyphens for lookup, preserve original on insert)
   ▼
[Phase 2] My Cases Claiming & DB Staging (radsuite.db)
   │  • Resolve/insert patient (tenant_id='tnt_lgh', dicom_age tracked)
   │  • Resolve/insert study (modality='MRI', status='in_progress')
   │  • Claim: assigned_radiologist_id='usr_admin_mudassir', claimed_at=UTC ISO
   ▼
[Phase 3] Multi-Sequence Visual & Geometric Verification
   │  • Percentile-windowed (1%–99%) full-series contact-sheet montages
   │  • 3D IPP/IOP geometric scout-line projection (Sagittal <-> Axial level lock)
   │  • Zoomed canal / biliary / parenchymal crops + PixelSpacing measurements
   ▼
[Phase 4] Report Authoring & Clinical Safety Gates
   │  • Mode A (Provisional from DICOM): LGH 2-heading + CLINICAL_REPORTING_RULES
   │  • Mode B (Dictation Import): 100% verbatim MD->HTML preservation
   │  • Critical Finding Gate: critical_finding=1, priority='stat', 🚨 tooltip
   ▼
[Phase 5] Post-Write SQL & Viewer Verification
```

---

## 3. Phase 1: Folder Discovery & Fast Metadata Extraction

### 3.1 Expected Disk Layout
Each extracted study under `C:\Users\muham\Downloads\cases\My_Cases\<CASE_FOLDER>` (automatically scanned by `src/services/local-cases.service.ts`) contains:
* `DCM/*.dcm` — Individual DICOM instances across all series.
* `META/<StudyInstanceUID>/<SeriesInstanceUID>/*.json` — Pre-extracted study/series metadata JSONs.

### 3.2 Fast Extraction Strategy
* **Do NOT load pixel arrays across 1,000+ files during discovery.** Read only the first `.dcm` file with `stop_before_pixels=True` for study-level headers, and read `SeriesNumber` / `SeriesDescription` / slice counts from `META` JSONs (or fast 8KB header reads matching `src/services/dicom-header-reader.ts`).
* Required DICOM tags:
  * `PatientName` `(0010,0010)`
  * `PatientID` / MRN `(0010,0020)`
  * `PatientAge` `(0010,1010)`
  * `PatientSex` `(0010,0040)`
  * `AccessionNumber` `(0008,0050)`
  * `StudyDate` `(0008,0020)` & `StudyTime` `(0008,0030)`
  * `StudyDescription` `(0008,1030)` & `Modality` `(0008,0060)`
  * `StudyInstanceUID` `(0020,000D)`

### 3.3 Mandatory Edge-Case Rules
1. **Empty DICOM `AccessionNumber` Fallback**:
   * Some scanner exports omit `(0008,0050)` (e.g., cervical spine exports).
   * `src/services/dicom-header-reader.ts` (`parseStudyHeader`) resolves empty accession as:
     `accessionNumber = rawAccession?.trim() || patientId`.
   * The DB ingestion step **MUST** use that exact fallback string as `studies.accession_number` AND set `studies.is_manual = 1`.
   * **Why:** This guarantees `getDbStudiesMap()` links the local DICOM viewer directly to the provisional report immediately, while allowing `/api/worklist/merge-manual` to merge seamlessly when HMIS later provides the official accession number.
2. **Age Fallibility Invariant**:
   * Store scanner `(0010,1010)` into `patients.dicom_age` and `patients.age` with `age_source = 'dicom'` initially.
   * Never trust scanner age blindly; whenever the radiologist states or corrects the age, update `patients.age` and set `age_source = 'radiologist'`.

---

## 4. Phase 2: Database Ingestion & "My Cases" Contract (`radsuite.db`)

To appear immediately inside **My Cases** under the default **Shift** filter (`src/services/unified-case-filters.ts`), every record must satisfy these exact database invariants:

1. **Tenant Isolation**: `tenant_id = 'tnt_lgh'` across `patients`, `studies`, and `reports` (matching `usr_admin_mudassir`).
2. **Idempotent Patient Resolution (`patients`)**:
   * Look up existing patient using hyphen-stripped MRN: `REPLACE(mr_number, '-', '') = clean_mrn`.
   * Update `dicom_age` / `gender` if missing; otherwise insert a new UUID patient row.
3. **Study Creation & Claiming (`studies`)**:
   * `modality`: Normalize DICOM `'MR'` $\rightarrow$ `'MRI'` (matches worklist filter chips).
   * `scan_type` & `body_part`: Map cleanly (e.g., `MRI Brain without Contrast` / `Brain`, `MRI Cervical Spine without Contrast` / `Cervical Spine`, `MRCP (Magnetic Resonance Cholangiopancreatography)` / `Abdomen`, `MRI Lumbosacral Spine Without Contrast` / `LS Spine`).
   * `status`: `'in_progress'`.
   * `assigned_radiologist_id`: `'usr_admin_mudassir'`.
   * `claimed_at`: Current UTC ISO-8601 timestamp (`YYYY-MM-DDTHH:MM:SS.000Z`). **Critical:** `matchesDate()` in personal queue mode filters on `claimedAt >= todayStart - 24h`; leaving `claimed_at` NULL hides the study from the default Shift view.
   * `dicom_series_uid`: `StudyInstanceUID`; `num_instances`: exact `.dcm` file count.
4. **Provisional Report Staging (`reports`)**:
   * `status`: `'preliminary'` for DICOM-derived provisional reports (`'draft'` when staging consultant-discussed dictations awaiting sign-out).
   * `author_id` & `pgr_author_id`: `'usr_admin_mudassir'`; `signed_by`: `'Dr. Mudassir (PGR)'`.

---

## 5. Phase 3: Multi-Sequence Visual & Geometric Verification

Every image analysis must follow these 4 deterministic steps so anatomical levels, signal intensities, and laterality are never guessed:

### 5.1 Series Ordering & Percentile Windowing
* Sort each series by `InstanceNumber` (or physical slice normal `IPP · (row × col)`).
* Normalize pixel arrays with **1st–99th percentile clipping** before rendering 8-bit PNGs. Do **not** use raw `min/max` scaling on MRI/MRCP, as bright subcutaneous fat or single-pixel coil flare will crush parenchymal and disc contrast.

### 5.2 Modality-Specific Minimum Sequence Matrix
| Study Type | Mandatory Sequences to Render & Cross-Check | Key Diagnostic Checks |
| :--- | :--- | :--- |
| **MRI Brain (Plain)** | Axial T2, Axial FLAIR, IsoDWI + **IsoADC** (paired), **T2* GRE**, Sagittal/Axial T1 | FLAIR suppression vs rim gliosis (encephalomalacia vs WMH); DWI/ADC pair (acute infarct vs T2 shine-through); GRE blooming (microbleeds/hemorrhage); paranasal sinuses & mastoids |
| **MRI Cervical Spine** | Sagittal T2, **Sagittal STIR**, Sagittal T1, Axial T2 (all slices) | Lordosis/kyphosis, ventral CSF effacement, cord abutment/indentation, STIR cord myelomalacia/edema, neural foraminal narrowing |
| **MRI Lumbar Spine** | Sagittal T2, **Sagittal STIR**, Sagittal T1, Axial T2 (all slice stacks) | Modic I (STIR+) vs II (T1+/T2+/STIR-), hemangioma (T1+/T2+/STIR-), lateral recess vs foraminal/far-lateral root compression, **pelvis/uterus/adnexa/kidneys** on sagittal/axial edges |
| **MRCP** | **3D MRCP MIP** + source slices, Coronal T2 FASE BH, Axial T2 BH, **Axial Heavy T2 FS** | Intrahepatic radicles, CHD/CBD tapering to ampulla, choledocholithiasis vs flow artifact, gallbladder distension/calculi, MPD caliber, liver/pancreas/kidneys |

### 5.3 Geometric Scout-Line Projection (Mandatory for Spine MRI)
* **Never infer spinal disc levels solely by counting axial slice groups from top to bottom.** Techs frequently acquire extra stacks (e.g., `D12–L1`, mid-L4 vertebral body, or `S1–S2`), which shifts naive group numbering by an entire level.
* **Required Algorithm**:
  1. Take each axial slice's 3D `ImagePositionPatient` center:
     $$\mathbf{P}_{\text{center}} = \mathbf{IPP}_{\text{ax}} + \mathbf{r}_{\text{ax}} \cdot \left(\frac{\text{Cols}}{2} \cdot \Delta c\right) + \mathbf{c}_{\text{ax}} \cdot \left(\frac{\text{Rows}}{2} \cdot \Delta r\right)$$
  2. Project $(\mathbf{P}_{\text{center}} - \mathbf{IPP}_{\text{sag}})$ onto the midline Sagittal T2 `col_dir` and divide by `PixelSpacing[0]` to obtain exact sagittal pixel row $y$.
  3. Draw horizontal yellow reference lines labeled `#<InstanceNumber>` onto the midline Sagittal T2 image and visually confirm which vertebral interspace (`C2–C3`..`C7–T1` or `L1–L2`..`L5–S1`) each axial `#inst` cuts through before drafting.

### 5.4 Radiological Laterality & Quantitative Measurements
* Verify `PatientPosition` (`HFS`) and `ImageOrientationPatient` (`[1,0,0,0,1,0]`):
  * **Left side of axial image** = **Patient's RIGHT**.
  * **Right side of axial image** = **Patient's LEFT**.
* For incidental cysts/masses (e.g. adnexal or renal cysts), compute physical dimensions in millimeters using `(Δrows × PixelSpacing[0]) × (Δcols × PixelSpacing[1])` rather than visual estimation.

---

## 6. Phase 4: Report Authoring Modes & Safety Gates

### 6.1 TipTap HTML Contract
* `findings` column:
  ```html
  <h3><strong>Technique</strong></h3><p>...</p><h3><strong>Findings</strong></h3><ul><li><p>...</p></li></ul>
  ```
* `impression` column:
  ```html
  <ul><li><p>...</p></li></ul>
  ```
* Strip trailing markdown section dividers (`---`) before converting bullets to HTML so stray `<p>---</p>` nodes never appear inside TipTap.

### 6.2 Strict Separation of Operating Modes
1. **Mode A — Automated Provisional Drafting (from DICOM images, before consultant discussion)**:
   * Follow [`CLINICAL_REPORTING_RULES.md`](./CLINICAL_REPORTING_RULES.md) strictly:
     * Two headings only (`Technique` and `Findings`), zero category subheadings in Findings, inline bolding on abnormalities.
     * Concise 1–2 bullet synthesized Impression (subsume non-compressive levels/desiccation; zero mm/cm measurements or clock hours in Impression).
     * Age-gated terminology (`<30Y`: zero *spondylosis*/*DDD*; `30–39Y`: *early degenerative disc changes*; `≥40Y`: standard spondylosis framing).
     * Automated Critical Finding Gate: set `critical_finding = 1`, `studies.priority = 'stat'`, and inline `<span title="🚨 Critical Finding: ...">🚨</span>` for acute stroke, hemorrhage, cauda equina, or acute cord compression/signal change.
2. **Mode B — Consultant-Discussed Dictation Import (`.md` / voice notes)**:
   * **100% Verbatim Preservation**: Preserve the radiologist's exact wording, vertebra names (never generalize *"D12 and L2"* into *"thoracolumbar"*), and impression structure without injecting un-dictated recommendations.
   * **Discrepancy Gate**: If clinical history conflicts with dictated laterality (e.g., left leg pain vs right-sided disc compression), verify directly on the zoomed Axial T2 DICOM slice and report the confirmation/discordance to the radiologist **in chat** rather than silently altering the report.

---

## 7. Phase 5: Verification Checklist & Future Automation Roadmap

### 7.1 Post-Ingestion Verification Query
Before finishing any batch, run a single SQL check verifying:
* Row count matches folder count;
* `assigned_radiologist_id = 'usr_admin_mudassir'` and `claimed_at IS NOT NULL`;
* `reports.status IN ('preliminary', 'draft')` with non-empty `findings` and `impression`;
* `studies.accession_number` matches `local-cases.service.ts` resolution for all folders (including empty-accession cases).

### 7.2 Future Optimization Roadmap (To Implement Next)
1. **Unified Batch Ingestion API (`POST /api/cases/ingest-folder`)**: Automate Phase 1 + Phase 2 in TypeScript inside `rad-suite-core` (with dry-run preview) so dropping folders into `My_Cases` auto-registers and claims them idempotently.
2. **Native Scout-Line & Montage Pre-Processor**: Generate compressed contact-sheet montages + sagittal scout-line overlays automatically during ingestion so AI/human review has instant level-locked thumbnails without loading full DICOM stacks repeatedly.
3. **One-Click Provisional Draft Generator**: Trigger Mode A multimodal drafting for newly staged `My Cases` with mandatory human sign-off (`preliminary` $\rightarrow$ `final`) and automatic `is_manual` HMIS merge when the clinic edge node syncs official accessions.
4. **Open-Source Quantitative AI Tooling (`src/mcp/tools/imaging.tools.ts`)**: Combine deterministic DICOM inspection (`dicom_harness_worker.py`) with `TotalSegmentator` (`radsuite_dicom_segment_anatomy`), `MedSAM2` (`radsuite_dicom_segment_lesion`), `SpineNetV2` (`radsuite_dicom_grade_spine`), and `MONAI` Model Zoo bundles (`radsuite_dicom_run_monai` via `python/monai_worker.py` + `python/segmentation_worker.py`).
