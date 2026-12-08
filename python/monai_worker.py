"""MONAI Bundle & DICOM-to-NIfTI Quantitative Segmentation Worker for Rad Suite.

Supports running MONAI Model Zoo bundles (e.g., brats_mri_segmentation,
spleen_ct_segmentation, wholeBody_ct_segmentation) directly on DICOM folders
or NIfTI volumes, returning structured JSON with physical cm3 volumes and mm spans.
"""

import contextlib
import os
import sys
from typing import Any, Dict, List, Optional


RECOMMENDED_BUNDLES = {
    "brats_mri_segmentation": "Brain tumor subregions (NCR/NET, ED, ET) on multi-parametric MRI",
    "spleen_ct_segmentation": "3D Spleen segmentation on CT",
    "wholeBody_ct_segmentation": "104-structure whole-body CT segmentation",
    "pancreas_ct_dints_segmentation": "Pancreas & pancreatic tumor segmentation on CT",
    "prostate_mri_anatomy": "Prostate zonal anatomy (TZ/PZ) on T2 MRI",
}


def _convert_dicom_series_to_nifti(
    folder: str, series_numbers: List[int], work_dir: str
) -> List[str]:
    """Convert selected DICOM series (or first valid 3D series) to NIfTI via SimpleITK."""
    import pydicom
    import SimpleITK as sitk  # type: ignore
    from collections import defaultdict

    dcm_dir = os.path.join(folder, "DCM") if os.path.isdir(os.path.join(folder, "DCM")) else folder
    by_series: Dict[int, List[str]] = defaultdict(list)
    for root, _, names in os.walk(dcm_dir):
        for fn in sorted(names):
            if not fn.lower().endswith(".dcm"):
                continue
            fp = os.path.join(root, fn)
            try:
                ds = pydicom.dcmread(fp, stop_before_pixels=True)
                sn = int(getattr(ds, "SeriesNumber", 0) or 0)
                by_series[sn].append(fp)
            except Exception:
                continue

    targets = series_numbers if series_numbers else sorted(by_series.keys())[:1]
    nifti_paths: List[str] = []
    os.makedirs(work_dir, exist_ok=True)

    for sn in targets:
        files = by_series.get(sn, [])
        if len(files) < 3:
            continue
        # Sort along physical slice normal IPP . (row x col) for axial/coronal/sagittal integrity
        import numpy as np

        def _sort_key(p: str) -> float:
            ds = pydicom.dcmread(p, stop_before_pixels=True)
            ipp = getattr(ds, "ImagePositionPatient", None)
            iop = getattr(ds, "ImageOrientationPatient", None)
            if ipp and len(ipp) == 3 and iop and len(iop) == 6:
                normal = np.cross([float(v) for v in iop[:3]], [float(v) for v in iop[3:]])
                return float(np.dot([float(v) for v in ipp], normal))
            return float(getattr(ds, "InstanceNumber", 0) or 0)

        files.sort(key=_sort_key)
        reader = sitk.ImageSeriesReader()
        reader.SetFileNames(files)
        img = reader.Execute()
        out_nii = os.path.join(work_dir, f"series_{sn}.nii.gz")
        sitk.WriteImage(img, out_nii)
        nifti_paths.append(out_nii)

    return nifti_paths


def _summarize_mask(mask_path: str) -> Dict[str, Any]:
    """Compute per-label physical volumes (cm3) and bounding spans (mm) from NIfTI mask."""
    import nibabel as nib  # type: ignore
    import numpy as np

    img = nib.load(mask_path)
    data = img.get_fdata()
    zooms = img.header.get_zooms()[:3]
    voxel_cm3 = float(zooms[0] * zooms[1] * zooms[2]) / 1000.0
    unique_ids = [int(v) for v in np.unique(data) if v > 0]

    structures: List[Dict[str, Any]] = []
    for lid in unique_ids[:40]:
        coords = np.argwhere(data == lid)
        if len(coords) == 0:
            continue
        mins = coords.min(axis=0)
        maxs = coords.max(axis=0)
        span_mm = [round(float((maxs[i] - mins[i] + 1) * zooms[i]), 1) for i in range(3)]
        structures.append({
            "labelId": lid,
            "voxelCount": int(len(coords)),
            "volumeCm3": round(float(len(coords)) * voxel_cm3, 2),
            "spanMm": {"x": span_mm[0], "y": span_mm[1], "z": span_mm[2]},
        })
    return {"structuresCount": len(unique_ids), "structures": structures}


def run_monai_bundle(
    input_path: str,
    bundle_name: str,
    series_numbers: List[int],
    out_dir: str,
    bundle_dir: Optional[str] = None,
    download_if_missing: bool = False,
) -> Dict[str, Any]:
    """Execute a MONAI Model Zoo bundle on a NIfTI volume or DICOM series folder."""
    try:
        import monai  # type: ignore
        import torch
    except ImportError as exc:
        return {
            "ok": False,
            "code": "MONAI_NOT_INSTALLED",
            "error": str(exc),
            "installHint": "pip install monai",
        }

    device = "cuda:0" if torch.cuda.is_available() else "cpu"
    if bundle_name == "list":
        return {
            "ok": True,
            "engine": "MONAI",
            "monaiVersion": str(getattr(monai, "__version__", "")),
            "device": device,
            "recommendedBundles": RECOMMENDED_BUNDLES,
        }

    os.makedirs(out_dir, exist_ok=True)
    bundles_root = bundle_dir or os.environ.get(
        "MONAI_BUNDLE_DIR",
        os.path.join(os.path.expanduser("~"), ".cache", "monai_bundles"),
    )
    target_bundle_dir = os.path.join(bundles_root, bundle_name)

    if not os.path.isdir(target_bundle_dir):
        if not download_if_missing:
            return {
                "ok": False,
                "code": "MONAI_BUNDLE_NOT_FOUND",
                "bundleName": bundle_name,
                "expectedPath": target_bundle_dir,
                "monaiVersion": str(getattr(monai, "__version__", "")),
                "device": device,
                "hint": "Pass downloadIfMissing=true to fetch from MONAI Model Zoo or set MONAI_BUNDLE_DIR.",
                "recommendedBundles": RECOMMENDED_BUNDLES,
            }
        os.makedirs(bundles_root, exist_ok=True)
        with contextlib.redirect_stdout(sys.stderr):
            from monai.bundle import download  # type: ignore
            download(name=bundle_name, bundle_dir=bundles_root)

    # Resolve NIfTI input(s)
    if input_path.lower().endswith((".nii", ".nii.gz")) and os.path.isfile(input_path):
        nifti_inputs = [input_path]
    else:
        nifti_inputs = _convert_dicom_series_to_nifti(
            input_path, series_numbers, os.path.join(out_dir, "nifti_inputs")
        )

    if not nifti_inputs:
        return {
            "ok": False,
            "code": "NO_VALID_3D_VOLUME",
            "error": f"Could not resolve a 3D NIfTI/DICOM series from {input_path}",
        }

    # Run MONAI ConfigParser inference workflow when bundle configs exist
    infer_cfg = os.path.join(target_bundle_dir, "configs", "inference.json")
    if not os.path.exists(infer_cfg):
        infer_cfg = os.path.join(target_bundle_dir, "configs", "inference.yaml")
    if not os.path.exists(infer_cfg):
        return {
            "ok": False,
            "code": "MONAI_INFERENCE_CONFIG_MISSING",
            "bundleDir": target_bundle_dir,
            "niftiInputs": nifti_inputs,
        }

    from monai.bundle import ConfigParser  # type: ignore

    eval_dir = os.path.join(out_dir, "eval")
    os.makedirs(eval_dir, exist_ok=True)
    with contextlib.redirect_stdout(sys.stderr):
        parser = ConfigParser()
        parser.read_config(infer_cfg)
        parser["bundle_root"] = target_bundle_dir
        parser["output_dir"] = eval_dir
        if "datalist" in parser:
            parser["datalist"] = [nifti_inputs[0]] if len(nifti_inputs) == 1 else nifti_inputs
        evaluator = parser.get_parsed_content("evaluator")
        evaluator.run()

    masks: List[Dict[str, Any]] = []
    for root, _, names in os.walk(eval_dir):
        for fn in sorted(names):
            if fn.lower().endswith((".nii", ".nii.gz")):
                mp = os.path.join(root, fn)
                summary = _summarize_mask(mp)
                masks.append({"maskPath": mp, **summary})

    return {
        "ok": True,
        "engine": "MONAI",
        "monaiVersion": str(getattr(monai, "__version__", "")),
        "device": device,
        "bundleName": bundle_name,
        "bundleDir": target_bundle_dir,
        "niftiInputs": nifti_inputs,
        "outputs": masks,
    }
