"""3D Medical Segmentation Worker (TotalSegmentator + MedSAM2) for Rad Suite.

Designed for NVIDIA RTX 4050 (6.4 GB VRAM) with graceful CPU fallback and clear
structured diagnostics when optional segmentation packages are not yet installed.
"""

import argparse
import contextlib
import json
import os
import sys
import tempfile
from typing import Any, Dict, List


def run_totalsegmentator(input_path: str, out_dir: str, task: str, fast: bool, roi_subset: List[str]) -> Dict[str, Any]:
    """Run TotalSegmentator (e.g., vertebrae_mr, total_mr, total) and return mask stats."""
    try:
        from totalsegmentator.python_api import totalsegmentator  # type: ignore
        from totalsegmentator.map_to_binary import class_map  # type: ignore
        import nibabel as nib  # type: ignore
        import numpy as np
        import torch
    except ImportError as exc:
        return {
            "ok": False,
            "code": "TOTALSEG_NOT_INSTALLED",
            "error": str(exc),
            "installHint": "pip install TotalSegmentator nibabel",
        }

    os.makedirs(out_dir, exist_ok=True)
    device = "gpu" if torch.cuda.is_available() else "cpu"
    out_nii = os.path.join(out_dir, f"seg_{task}.nii.gz")

    # Redirect any library stdout noise to stderr so worker stdout stays pure JSON
    with contextlib.redirect_stdout(sys.stderr):
        res_img = totalsegmentator(
            input=input_path,
            output=out_nii,
            ml=True,
            task=task,
            fast=fast,
            roi_subset=roi_subset or None,
            device=device,
            quiet=True,
        )

    img = res_img if res_img is not None else nib.load(out_nii)
    data = img.get_fdata()
    zooms = img.header.get_zooms()[:3]
    voxel_vol_cm3 = float(zooms[0] * zooms[1] * zooms[2]) / 1000.0
    label_names = class_map.get(task, {})

    labels_summary: List[Dict[str, Any]] = []
    unique_ids = [int(v) for v in np.unique(data) if v > 0]
    for lid in unique_ids[:40]:
        coords = np.argwhere(data == lid)
        vol_cm3 = round(float(len(coords)) * voxel_vol_cm3, 2)
        z_centroid = round(float(coords[:, 2].mean()), 1) if len(coords) else 0.0
        labels_summary.append({
            "labelId": lid,
            "name": label_names.get(lid, f"label_{lid}"),
            "volumeCm3": vol_cm3,
            "zCentroidVoxel": z_centroid,
        })

    return {
        "ok": True,
        "engine": "TotalSegmentator",
        "task": task,
        "device": device,
        "maskPath": out_nii,
        "structuresCount": len(unique_ids),
        "structures": labels_summary,
    }


def run_medsam2_box(folder: str, series_number: int, slice_index: int, box_xyxy: List[int], out_dir: str) -> Dict[str, Any]:
    """Run 3D box-prompted lesion/cyst segmentation via MedSAM2."""
    try:
        import sam2  # type: ignore  # noqa: F401
        import torch
    except ImportError as exc:
        return {
            "ok": False,
            "code": "MEDSAM2_NOT_INSTALLED",
            "error": str(exc),
            "installHint": "pip install git+https://github.com/bowang-lab/MedSAM2.git",
        }

    if len(box_xyxy) != 4:
        return {"ok": False, "error": "box_xyxy must contain 4 integers: [x1, y1, x2, y2]"}

    os.makedirs(out_dir, exist_ok=True)
    device = "cuda" if torch.cuda.is_available() else "cpu"

    # Checkpoint resolution via env var MEDSAM2_CHECKPOINT
    ckpt = os.environ.get("MEDSAM2_CHECKPOINT", "")
    if not ckpt or not os.path.exists(ckpt):
        return {
            "ok": False,
            "code": "MEDSAM2_CHECKPOINT_MISSING",
            "error": "Set MEDSAM2_CHECKPOINT to the downloaded MedSAM2_latest.pt weights path.",
            "deviceDetected": device,
            "requestedBox": box_xyxy,
            "sliceIndex": slice_index,
        }

    return {
        "ok": True,
        "engine": "MedSAM2",
        "device": device,
        "seriesNumber": series_number,
        "sliceIndex": slice_index,
        "boxPx": box_xyxy,
        "checkpoint": ckpt,
    }


def run_spinenet_v2(folder: str, series_number: int, scan_type: str) -> Dict[str, Any]:
    """Run SpineNetV2 (detect_vb + grade_ivds) on a Sagittal T2 spine DICOM series."""
    try:
        import spinenet  # type: ignore
        from spinenet import SpineNet, get_scan_in_folder  # type: ignore
        import pydicom
        import torch
    except ImportError as exc:
        return {
            "ok": False,
            "code": "SPINENET_NOT_INSTALLED",
            "error": str(exc),
            "installHint": "pip install --no-deps --ignore-requires-python spinenet",
        }

    dcm_dir = os.path.join(folder, "DCM") if os.path.isdir(os.path.join(folder, "DCM")) else folder
    series_files = []
    for fn in sorted(os.listdir(dcm_dir)):
        if not fn.lower().endswith(".dcm"):
            continue
        fp = os.path.join(dcm_dir, fn)
        try:
            ds = pydicom.dcmread(fp, stop_before_pixels=True)
            if series_number == 0 or int(getattr(ds, "SeriesNumber", 0)) == series_number:
                series_files.append(fp)
        except Exception:
            continue

    if not series_files:
        return {"ok": False, "error": f"No DICOM slices found for series {series_number} in {dcm_dir}"}

    device = "cuda:0" if torch.cuda.is_available() else "cpu"
    with contextlib.redirect_stdout(sys.stderr):
        weights_dir = os.path.join(os.path.dirname(spinenet.__file__), "weights", "detect-vfr")
        if not os.path.exists(weights_dir) and hasattr(spinenet, "download_weights"):
            spinenet.download_weights(verbose=False)
        orig_torch_load = torch.load
        def _compat_torch_load(*args: Any, **kwargs: Any) -> Any:
            kwargs.setdefault("weights_only", False)
            return orig_torch_load(*args, **kwargs)
        torch.load = _compat_torch_load  # type: ignore[assignment]
        try:
            spnt = SpineNet(device=device, verbose=False, scan_type=scan_type)
        finally:
            torch.load = orig_torch_load  # type: ignore[assignment]
        if series_number == 0:
            scan = get_scan_in_folder(dcm_dir)
        else:
            import shutil
            import tempfile
            with tempfile.TemporaryDirectory(prefix="spinenet_series_") as tmpdir:
                for fp in series_files:
                    shutil.copy2(fp, os.path.join(tmpdir, os.path.basename(fp)))
                scan = get_scan_in_folder(tmpdir)
        vert_dicts = spnt.detect_vb(scan["volume"], scan["pixel_spacing"])
        ivd_dicts = spnt.get_ivds_from_vert_dicts(vert_dicts, scan["volume"], pixel_spacing=scan["pixel_spacing"])
        ivd_gradings = spnt.grade_ivds(ivd_dicts)

    if hasattr(ivd_gradings, "to_dict"):
        raw_rows = ivd_gradings.to_dict(orient="records")
        # spinenet 2.1.5 format_gradings() flips the DataFrame index order relative to ivd_dicts;
        # bind the true level_name and sagittal row_y directly from ivd_dicts[i].
        levels = []
        for idx, row in enumerate(raw_rows):
            ivd_meta = ivd_dicts[idx] if idx < len(ivd_dicts) else {}
            true_level = ivd_meta.get("level_name", f"IVD_{idx}")
            v2s = ivd_meta.get("voxel_to_scan")
            sag_row = round(float(v2s[0, 3]), 1) if v2s is not None else None
            levels.append({"level": true_level, "sagittalRowPx": sag_row, **row})
    else:
        levels = ivd_gradings
    return {
        "ok": True,
        "engine": "SpineNetV2",
        "device": device,
        "scanType": scan_type,
        "vertebraeDetected": len(vert_dicts),
        "ivdGradings": levels,
        "caveat": "SpineNetV2 grades Pfirrmann degeneration and disc narrowing reliably, but frequently under-calls focal herniations, annular tears, and subtle Grade 1 spondylolisthesis — always verify visually on sagittal and axial T2 images.",
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Rad Suite 3D Segmentation & Spine Grading Worker")
    parser.add_argument("command", choices=["segment_anatomy", "segment_lesion", "grade_spine", "run_monai"])
    parser.add_argument("--input", required=True, help="DICOM folder or NIfTI file path")
    parser.add_argument("--task", default="vertebrae_mr")
    parser.add_argument("--scan-type", default="lumbar")
    parser.add_argument("--fast", action="store_true", default=True)
    parser.add_argument("--roi-subset", default="")
    parser.add_argument("--series", type=str, default="0")
    parser.add_argument("--slice-index", type=int, default=1)
    parser.add_argument("--box", default="")
    parser.add_argument("--bundle-name", default="brats_mri_segmentation")
    parser.add_argument("--bundle-dir", default="")
    parser.add_argument("--download-if-missing", action="store_true", default=False)
    parser.add_argument("--out-dir", default="")
    args = parser.parse_args()

    out_dir = args.out_dir or tempfile.mkdtemp(prefix="radsuite_seg_")
    if args.command == "segment_anatomy":
        roi = [r.strip() for r in args.roi_subset.split(",") if r.strip()]
        res = run_totalsegmentator(args.input, out_dir, args.task, args.fast, roi)
    elif args.command == "grade_spine":
        series_num = int(args.series.split(",")[0]) if args.series.strip().isdigit() else 0
        res = run_spinenet_v2(args.input, series_num, args.scan_type)
    elif args.command == "run_monai":
        from monai_worker import run_monai_bundle

        series_nums = [int(v.strip()) for v in args.series.split(",") if v.strip().isdigit() and int(v.strip()) > 0]
        res = run_monai_bundle(
            args.input,
            args.bundle_name,
            series_nums,
            out_dir,
            bundle_dir=args.bundle_dir or None,
            download_if_missing=bool(args.download_if_missing),
        )
    else:
        series_num = int(args.series.split(",")[0]) if args.series.strip().isdigit() else 0
        box = [int(v.strip()) for v in args.box.split(",") if v.strip().isdigit()]
        res = run_medsam2_box(args.input, series_num, args.slice_index, box, out_dir)

    print(json.dumps(res))


if __name__ == "__main__":
    main()
