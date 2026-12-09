"""Deterministic DICOM Harness Worker for Rad Suite MCP Imaging Tools.

Provides fast metadata extraction, 1st-99th percentile windowed contact-sheet
montages, 3D IPP/IOP sagittal scout-line projection, and PixelSpacing ROI crops.
"""

import argparse
import json
import math
import os
import sys
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
import pydicom
from PIL import Image, ImageDraw


def _find_dcm_files(folder: str) -> List[str]:
    dcm_dir = os.path.join(folder, "DCM")
    target = dcm_dir if os.path.isdir(dcm_dir) else folder
    files: List[str] = []
    for root, _, names in os.walk(target):
        for n in sorted(names):
            if n.lower().endswith(".dcm"):
                files.append(os.path.join(root, n))
    return files


def _load_series(folder: str, series_number: int) -> List[Tuple[int, float, pydicom.Dataset]]:
    items: List[Tuple[int, float, pydicom.Dataset]] = []
    for fp in _find_dcm_files(folder):
        try:
            ds = pydicom.dcmread(fp)
            if int(getattr(ds, "SeriesNumber", 0)) == series_number:
                inst = int(getattr(ds, "InstanceNumber", 0))
                ipp = getattr(ds, "ImagePositionPatient", None)
                z = float(ipp[2]) if ipp else float(inst)
                items.append((inst, z, ds))
        except Exception:
            continue
    items.sort(key=lambda x: x[0])
    return items


def _window_u8(arr: np.ndarray, pct: Tuple[float, float] = (1.0, 99.0)) -> np.ndarray:
    f = arr.astype(float)
    lo, hi = np.percentile(f, pct)
    if hi <= lo:
        lo, hi = float(f.min()), float(f.max()) + 1e-5
    return np.clip((f - lo) / (hi - lo + 1e-5) * 255.0, 0, 255).astype(np.uint8)


def extract_meta(folder: str) -> Dict[str, Any]:
    dcms = _find_dcm_files(folder)
    if not dcms:
        return {"ok": False, "error": f"No DICOM files found in {folder}"}

    ds = pydicom.dcmread(dcms[0], stop_before_pixels=True)
    mrn = str(getattr(ds, "PatientID", "")).strip()
    raw_acc = str(getattr(ds, "AccessionNumber", "")).strip()
    acc = raw_acc or mrn
    age_str = str(getattr(ds, "PatientAge", "")).strip()
    age_digits = "".join(c for c in age_str if c.isdigit())
    age = int(age_digits) if age_digits else 30
    sex = str(getattr(ds, "PatientSex", "")).strip().upper()
    gender = "Female" if sex == "F" else ("Male" if sex == "M" else "Other")

    series_map: Dict[int, Dict[str, Any]] = {}
    for fp in dcms:
        try:
            s_ds = pydicom.dcmread(fp, stop_before_pixels=True)
            sn = int(getattr(s_ds, "SeriesNumber", 0))
            sd = str(getattr(s_ds, "SeriesDescription", f"Series {sn}")).strip()
            if sn not in series_map:
                series_map[sn] = {"seriesNumber": sn, "seriesDescription": sd, "sliceCount": 0}
            series_map[sn]["sliceCount"] += 1
        except Exception:
            continue

    field_str = str(getattr(ds, "MagneticFieldStrength", "")).strip()
    scanner_parts = [
        str(getattr(ds, "Manufacturer", "")).strip(),
        str(getattr(ds, "ManufacturerModelName", "")).strip(),
    ]
    scanner_model = " ".join(p for p in scanner_parts if p)

    return {
        "ok": True,
        "patientName": str(getattr(ds, "PatientName", "")).strip(),
        "mrNumber": mrn,
        "accessionNumber": acc,
        "hadEmptyAccession": not bool(raw_acc),
        "age": age,
        "gender": gender,
        "modality": str(getattr(ds, "Modality", "MR")).strip(),
        "magneticFieldStrength": f"{field_str}T" if field_str and not field_str.endswith("T") else field_str,
        "scannerModel": scanner_model,
        "studyDescription": str(getattr(ds, "StudyDescription", "")).strip(),
        "studyDate": str(getattr(ds, "StudyDate", "")).strip(),
        "studyTime": str(getattr(ds, "StudyTime", "")).strip(),
        "studyInstanceUid": str(getattr(ds, "StudyInstanceUID", "")).strip(),
        "numInstances": len(dcms),
        "series": [series_map[k] for k in sorted(series_map)],
    }


def render_montages(folder: str, series_numbers: List[int], out_dir: str, cols: int = 5, max_slices: int = 30) -> Dict[str, Any]:
    os.makedirs(out_dir, exist_ok=True)
    outputs: List[Dict[str, Any]] = []
    for sn in series_numbers:
        items = _load_series(folder, sn)
        if not items:
            continue
        if len(items) > max_slices:
            idx = np.linspace(0, len(items) - 1, max_slices, dtype=int)
            items = [items[i] for i in idx]
        thumb = 240
        rows = math.ceil(len(items) / cols)
        canvas = Image.new("L", (cols * thumb, rows * thumb), 0)
        draw = ImageDraw.Draw(canvas)
        for i, (inst, _, ds) in enumerate(items):
            im = Image.fromarray(_window_u8(ds.pixel_array)).resize((thumb, thumb), Image.Resampling.BILINEAR)
            r, c = i // cols, i % cols
            canvas.paste(im, (c * thumb, r * thumb))
            draw.text((c * thumb + 4, r * thumb + 4), f"#{inst}", fill=255)
        out_path = os.path.join(out_dir, f"series_{sn}_montage.png")
        canvas.save(out_path)
        outputs.append({"seriesNumber": sn, "sliceCount": len(items), "imagePath": out_path})
    return {"ok": True, "montages": outputs}


def project_scout(folder: str, sagittal_series: int, axial_series: int, out_path: str) -> Dict[str, Any]:
    sg_list = _load_series(folder, sagittal_series)
    ax_list = _load_series(folder, axial_series)
    if not sg_list or not ax_list:
        return {"ok": False, "error": "Missing sagittal or axial series for scout projection"}

    mid_ds = sg_list[len(sg_list) // 2][2]
    rgb = Image.fromarray(_window_u8(mid_ds.pixel_array)).convert("RGB")
    draw = ImageDraw.Draw(rgb)

    ipp_sg = np.array([float(v) for v in mid_ds.ImagePositionPatient])
    iop_sg = [float(v) for v in mid_ds.ImageOrientationPatient]
    col_dir = np.array(iop_sg[3:])
    ps_row = float(mid_ds.PixelSpacing[0])

    projected: List[Dict[str, Any]] = []
    for inst, z, ax_ds in ax_list:
        ax_ipp = np.array([float(v) for v in ax_ds.ImagePositionPatient])
        ax_iop = [float(v) for v in ax_ds.ImageOrientationPatient]
        ax_ps = [float(v) for v in ax_ds.PixelSpacing]
        ax_center = ax_ipp + np.array(ax_iop[:3]) * (ax_ds.Columns / 2.0 * ax_ps[1]) + np.array(ax_iop[3:]) * (ax_ds.Rows / 2.0 * ax_ps[0])
        y_pix = float(np.dot(ax_center - ipp_sg, col_dir) / ps_row)
        if 0 <= y_pix < rgb.height:
            draw.line([(0, y_pix), (rgb.width, y_pix)], fill=(255, 220, 0), width=1)
            draw.text((int(rgb.width * 0.72), max(0, int(y_pix) - 10)), f"#{inst}", fill=(255, 255, 0))
            projected.append({"instanceNumber": inst, "zMm": round(z, 1), "sagittalRowPx": round(y_pix, 1)})

    if os.path.isdir(out_path) or not os.path.splitext(out_path)[1]:
        out_path = os.path.join(out_path, f"scout_{sagittal_series}_{axial_series}.png")
    out_dir = os.path.dirname(out_path) or "."
    os.makedirs(out_dir, exist_ok=True)
    rgb.save(out_path)

    mid_sag_path = os.path.join(out_dir, f"midsag_{sagittal_series}.png")
    sh, sw = mid_ds.pixel_array.shape[:2]
    Image.fromarray(_window_u8(mid_ds.pixel_array[int(sh * 0.15):int(sh * 0.92), int(sw * 0.15):int(sw * 0.88)])).save(mid_sag_path)

    # Cluster axial slices into anatomical disc-level stacks (>15mm z-gap starts new stack)
    stacks: List[List[Dict[str, Any]]] = []
    for item in projected:
        if not stacks or abs(item["zMm"] - stacks[-1][-1]["zMm"]) > 15.0:
            stacks.append([item])
        else:
            stacks[-1].append(item)

    ax_by_inst = {inst: ds for inst, _, ds in ax_list}
    axial_stacks: List[Dict[str, Any]] = []
    for idx, grp in enumerate(stacks, 1):
        mid_item = grp[len(grp) // 2]
        ds = ax_by_inst.get(mid_item["instanceNumber"])
        crop_path = ""
        if ds is not None:
            arr = ds.pixel_array
            ah, aw = arr.shape[:2]
            crop = Image.fromarray(_window_u8(arr[int(ah * 0.22):int(ah * 0.78), int(aw * 0.22):int(aw * 0.78)]))
            crop_path = os.path.join(out_dir, f"stack_{idx}_ax_{axial_series}_inst_{mid_item['instanceNumber']}.png")
            crop.save(crop_path)
        axial_stacks.append({
            "stackIndex": idx,
            "instances": [g["instanceNumber"] for g in grp],
            "centerInstance": mid_item["instanceNumber"],
            "zMmRange": [grp[0]["zMm"], grp[-1]["zMm"]],
            "sagittalRowPx": mid_item["sagittalRowPx"],
            "cropPath": crop_path,
        })

    return {
        "ok": True,
        "scoutPath": out_path,
        "midSagittalPath": mid_sag_path,
        "axialStacks": axial_stacks,
        "axialSlices": projected,
    }


def crop_measure(folder: str, series_number: int, instance_number: int, box: Optional[List[int]], out_path: str) -> Dict[str, Any]:
    items = _load_series(folder, series_number)
    target = next((ds for inst, _, ds in items if inst == instance_number), None)
    if target is None:
        return {"ok": False, "error": f"Instance {instance_number} not found in series {series_number}"}

    arr = target.pixel_array
    h, w = arr.shape[:2]
    x0, y0, x1, y1 = box if box and len(box) == 4 else [int(w * 0.25), int(h * 0.25), int(w * 0.75), int(h * 0.75)]
    x0, x1 = max(0, min(x0, w - 1)), max(1, min(x1, w))
    y0, y1 = max(0, min(y0, h - 1)), max(1, min(y1, h))

    ps = [float(v) for v in getattr(target, "PixelSpacing", [1.0, 1.0])]
    width_mm = round(abs(x1 - x0) * ps[1], 1)
    height_mm = round(abs(y1 - y0) * ps[0], 1)

    cropped = Image.fromarray(_window_u8(arr[y0:y1, x0:x1]))
    if os.path.isdir(out_path) or not os.path.splitext(out_path)[1]:
        out_path = os.path.join(out_path, f"crop_{series_number}_{instance_number}.png")
    os.makedirs(os.path.dirname(out_path) or ".", exist_ok=True)
    cropped.save(out_path)
    return {
        "ok": True,
        "cropPath": out_path,
        "boxPx": [x0, y0, x1, y1],
        "widthMm": width_mm,
        "heightMm": height_mm,
        "patientPosition": str(getattr(target, "PatientPosition", "")),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Rad Suite DICOM Harness Worker")
    parser.add_argument("command", choices=["extract_meta", "render_montages", "project_scout", "crop_measure"])
    parser.add_argument("--folder", required=True)
    parser.add_argument("--series", type=str, default="")
    parser.add_argument("--sagittal-series", type=int, default=0)
    parser.add_argument("--axial-series", type=int, default=0)
    parser.add_argument("--instance", type=int, default=1)
    parser.add_argument("--box", type=str, default="")
    parser.add_argument("--out", type=str, default="")
    args = parser.parse_args()

    if args.command == "extract_meta":
        res = extract_meta(args.folder)
    elif args.command == "render_montages":
        s_nums = [int(s.strip()) for s in args.series.split(",") if s.strip().isdigit()]
        res = render_montages(args.folder, s_nums, args.out or os.path.join(args.folder, "_montages"))
    elif args.command == "project_scout":
        res = project_scout(args.folder, args.sagittal_series, args.axial_series, args.out or os.path.join(args.folder, "_scout.png"))
    else:
        box = [int(v) for v in args.box.split(",") if v.strip().isdigit()] if args.box else None
        res = crop_measure(args.folder, int(args.series), args.instance, box, args.out or os.path.join(args.folder, "_crop.png"))

    print(json.dumps(res))


if __name__ == "__main__":
    main()
