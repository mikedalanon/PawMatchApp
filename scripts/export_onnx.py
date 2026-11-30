"""Export fine-tuned checkpoint.pt to a single self-contained ONNX file and calibrate thresholds."""
from __future__ import annotations

import hashlib
import io
import json
import os
import zipfile
from pathlib import Path

os.environ.setdefault(
    "TORCH_HOME",
    r"d:\Development\Projects\PawMatch\artifacts\pytorch-style-check\torch-cache",
)

import numpy as np
import onnx
import onnxruntime as ort
import torch
import torch.nn.functional as F
from PIL import Image
from torchvision.models import MobileNet_V3_Small_Weights, mobilenet_v3_small

WEB_ROOT = Path(__file__).resolve().parents[1]
PAWMATCH_ROOT = Path(r"d:\Development\Projects\PawMatch")
CHECKPOINT_PATH = WEB_ROOT / "models" / "checkpoint.pt"
ONNX_OUT_PATH = WEB_ROOT / "public" / "models" / "pawmatch.onnx"
META_OUT_PATH = WEB_ROOT / "public" / "models" / "model_meta.json"
ZIP_PATH = PAWMATCH_ROOT / "data" / "dogfacenet" / "DogFaceNet_224resized.zip"
CLASSES_TEST_PATH = PAWMATCH_ROOT / "data" / "dogfacenet" / "classes_test.txt"


class NormalizedDogEmbedder(torch.nn.Module):
    """Wraps adapted MobileNetV3-Small with L2 normalization in the graph."""

    def __init__(self, backbone: torch.nn.Module) -> None:
        super().__init__()
        self.backbone = backbone

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return F.normalize(self.backbone(x), dim=1)


def main() -> None:
    if not CHECKPOINT_PATH.is_file():
        raise FileNotFoundError(f"Missing checkpoint at {CHECKPOINT_PATH}")

    backbone = mobilenet_v3_small(weights=None)
    in_features = backbone.classifier[0].in_features
    backbone.classifier = torch.nn.Linear(in_features, 128)

    checkpoint = torch.load(CHECKPOINT_PATH, map_location="cpu", weights_only=True)
    state_dict = (
        checkpoint["model_state_dict"]
        if isinstance(checkpoint, dict) and "model_state_dict" in checkpoint
        else checkpoint
    )
    backbone.load_state_dict(state_dict)
    backbone.requires_grad_(False)
    backbone.eval()

    wrapped = NormalizedDogEmbedder(backbone)
    wrapped.eval()

    ONNX_OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    dummy = torch.randn(1, 3, 224, 224, dtype=torch.float32)

    torch.onnx.export(
        wrapped,
        dummy,
        str(ONNX_OUT_PATH),
        dynamo=False,
        opset_version=17,
        input_names=["input"],
        output_names=["embedding"],
        dynamic_axes={"input": {0: "batch"}, "embedding": {0: "batch"}},
    )

    # Ensure 100% self-contained single-file ONNX (no .onnx.data sidecar)
    sidecar = Path(str(ONNX_OUT_PATH) + ".data")
    if sidecar.exists():
        proto = onnx.load(str(ONNX_OUT_PATH), load_external_data=True)
        onnx.save_model(proto, str(ONNX_OUT_PATH), save_as_external_data=False)
        sidecar.unlink()
    else:
        proto = onnx.load(str(ONNX_OUT_PATH), load_external_data=True)
        onnx.save_model(proto, str(ONNX_OUT_PATH), save_as_external_data=False)

    # Verify parity between PyTorch and ONNX Runtime on 3 held-out sample photos
    preprocess = MobileNet_V3_Small_Weights.IMAGENET1K_V1.transforms()
    session = ort.InferenceSession(str(ONNX_OUT_PATH), providers=["CPUExecutionProvider"])

    test_dogs = set(CLASSES_TEST_PATH.read_text(encoding="utf-8").split())
    dog_members: dict[str, list[str]] = {}
    with zipfile.ZipFile(ZIP_PATH) as zf:
        for name in sorted(zf.namelist()):
            if not name.lower().endswith((".jpg", ".jpeg", ".png")):
                continue
            parts = Path(name).parts
            if len(parts) < 2:
                continue
            dog_id = parts[-2]
            if dog_id in test_dogs:
                dog_members.setdefault(dog_id, []).append(name)

        eligible_dogs = sorted([d for d, files in dog_members.items() if len(files) >= 2])[:40]

        parity_max_diff = 0.0
        parity_min_cos = 1.0
        for dog_id in eligible_dogs[:3]:
            raw = zf.read(dog_members[dog_id][0])
            with Image.open(io.BytesIO(raw)) as im:
                tensor = preprocess(im.convert("RGB")).unsqueeze(0)
            with torch.inference_mode():
                pt_vec = wrapped(tensor).squeeze(0).numpy()
            ort_vec = session.run(["embedding"], {"input": tensor.numpy()})[0][0]
            diff = float(np.max(np.abs(pt_vec - ort_vec)))
            cos = float(np.dot(pt_vec, ort_vec))
            parity_max_diff = max(parity_max_diff, diff)
            parity_min_cos = min(parity_min_cos, cos)

        print(f"ONNX parity check: max_abs_diff={parity_max_diff:.6e}, min_cosine={parity_min_cos:.6f}")
        if parity_max_diff >= 1e-3 or parity_min_cos < 0.9999:
            raise RuntimeError("ONNX parity check failed!")

        # Calibrate 128-d adapted model on 40 held-out test dogs
        ref_vecs = []
        ref_ids = []
        query_vecs = []
        query_ids = []
        for dog_id in eligible_dogs:
            for idx, member in enumerate(sorted(dog_members[dog_id])):
                raw = zf.read(member)
                with Image.open(io.BytesIO(raw)) as im:
                    arr = preprocess(im.convert("RGB")).unsqueeze(0).numpy()
                vec = session.run(["embedding"], {"input": arr})[0][0]
                if idx == 0:
                    ref_vecs.append(vec)
                    ref_ids.append(dog_id)
                else:
                    query_vecs.append(vec)
                    query_ids.append(dog_id)

    ref_mat = np.asarray(ref_vecs, dtype=np.float32)
    q_mat = np.asarray(query_vecs, dtype=np.float32)
    sim_mat = q_mat @ ref_mat.T

    same_sims = []
    diff_max_sims = []
    top1_hits = 0
    top5_hits = 0
    for qi, qd in enumerate(query_ids):
        row = sim_mat[qi]
        order = np.argsort(-row, kind="mergesort")
        top5_dogs = [ref_ids[int(i)] for i in order[:5]]
        if top5_dogs[0] == qd:
            top1_hits += 1
        if qd in top5_dogs:
            top5_hits += 1
        for ri, rd in enumerate(ref_ids):
            if rd == qd:
                same_sims.append(float(row[ri]))
        diff_max_sims.append(max(float(row[ri]) for ri, rd in enumerate(ref_ids) if rd != qd))

    same_arr = np.array(same_sims)
    diff_arr = np.array(diff_max_sims)
    low_thresh = round(float(np.percentile(same_arr, 20)), 4)
    high_thresh = round(float(np.median(same_arr)), 4)

    ckpt_hash = hashlib.sha256(CHECKPOINT_PATH.read_bytes()).hexdigest()[:12]
    val_top5_rate = None
    if isinstance(checkpoint, dict) and "top5_hits" in checkpoint and "query_count" in checkpoint:
        val_top5_rate = round(100.0 * checkpoint["top5_hits"] / checkpoint["query_count"], 2)

    meta = {
        "mode": "adapted",
        "embedding_dim": 128,
        "model_signature": f"adapted-mobilenetv3-small-128:{ckpt_hash}",
        "onnx_path": "/models/pawmatch.onnx",
        "onnx_size_bytes": ONNX_OUT_PATH.stat().st_size,
        "checkpoint_epoch": int(checkpoint.get("epoch", 0)) if isinstance(checkpoint, dict) else None,
        "val_top5_rate": val_top5_rate,
        "low_similarity_threshold": low_thresh,
        "high_similarity_threshold": high_thresh,
        "blur_laplacian_threshold": 25.0,
        "dim_brightness_threshold": 40.0,
        "overexposed_brightness_threshold": 230.0,
        "calibration": {
            "subset_dogs": len(eligible_dogs),
            "query_count": len(query_ids),
            "subset_top1_rate": round(100.0 * top1_hits / len(query_ids), 2),
            "subset_top5_rate": round(100.0 * top5_hits / len(query_ids), 2),
            "same_dog_similarity": {
                "min": round(float(same_arr.min()), 4),
                "p20": low_thresh,
                "median": high_thresh,
                "mean": round(float(same_arr.mean()), 4),
                "max": round(float(same_arr.max()), 4),
            },
            "max_different_dog_similarity": {
                "p25": round(float(np.percentile(diff_arr, 25)), 4),
                "median": round(float(np.median(diff_arr)), 4),
                "p90": round(float(np.percentile(diff_arr, 90)), 4),
            },
            "parity_max_abs_diff": parity_max_diff,
            "parity_min_cosine": parity_min_cos,
        },
    }
    META_OUT_PATH.write_text(json.dumps(meta, indent=2), encoding="utf-8")
    print(f"Exported single-file ONNX ({meta['onnx_size_bytes']} bytes) -> {ONNX_OUT_PATH}")
    print(json.dumps(meta["calibration"], indent=2))


if __name__ == "__main__":
    main()
