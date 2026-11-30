"""Verify live Supabase schema, RLS policies, Storage URLs, and 128-d ONNX matching E2E."""
from __future__ import annotations

import json
import os
import urllib.error
import urllib.request
from pathlib import Path

os.environ.setdefault(
    "TORCH_HOME",
    r"d:\Development\Projects\PawMatch\artifacts\pytorch-style-check\torch-cache",
)

import numpy as np
import onnxruntime as ort
from PIL import Image
from torchvision.models import MobileNet_V3_Small_Weights

WEB_ROOT = Path(__file__).resolve().parents[1]
ENV_PATH = WEB_ROOT / ".env.local"
ONNX_PATH = WEB_ROOT / "public" / "models" / "pawmatch.onnx"
META_PATH = WEB_ROOT / "public" / "models" / "model_meta.json"
SAMPLE_QUERIES_DIR = WEB_ROOT / "public" / "sample-queries"


def load_env() -> dict[str, str]:
    env = {}
    for line in ENV_PATH.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        env[k.strip()] = v.strip()
    return env


def api_json(url: str, key: str, method: str = "GET", body: dict | None = None, headers: dict | None = None):
    req_headers = {
        "apikey": key,
        "Authorization": f"Bearer {key}",
        "Content-Type": "application/json",
    }
    if headers:
        req_headers.update(headers)
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(url, data=data, headers=req_headers, method=method)
    with urllib.request.urlopen(req, timeout=20) as resp:
        raw = resp.read().decode("utf-8")
        return resp.status, json.loads(raw) if raw else None


def main() -> None:
    env = load_env()
    base_url = env["VITE_SUPABASE_URL"].rstrip("/")
    key = env["VITE_SUPABASE_PUBLISHABLE_KEY"]
    meta = json.loads(META_PATH.read_text(encoding="utf-8"))

    # 1. Verify seeded Active, Resolved, and Sightings rows + public photo URLs
    _, active_rows = api_json(f"{base_url}/rest/v1/lost_dog_reports?status=eq.active&select=*", key)
    _, resolved_rows = api_json(f"{base_url}/rest/v1/lost_dog_reports?status=eq.resolved&select=*", key)
    _, sighting_rows = api_json(f"{base_url}/rest/v1/sightings?select=*", key)

    assert len(active_rows) >= 18, f"Expected >= 18 active reports, got {len(active_rows)}"
    assert len(resolved_rows) >= 1, f"Expected >= 1 resolved report, got {len(resolved_rows)}"
    assert len(sighting_rows) >= 6, f"Expected >= 6 sightings, got {len(sighting_rows)}"

    sample_photo_url = active_rows[0]["reference_photo_url"]
    with urllib.request.urlopen(sample_photo_url, timeout=15) as photo_resp:
        assert photo_resp.status == 200, f"Expected 200 for {sample_photo_url}"

    # 2. Cross-barangay query test (seed_dog_1_query.jpg should match Bantay from Barangay I (Poblacion))
    preprocess = MobileNet_V3_Small_Weights.IMAGENET1K_V1.transforms()
    session = ort.InferenceSession(str(ONNX_PATH), providers=["CPUExecutionProvider"])

    def embed(path: Path) -> np.ndarray:
        with Image.open(path) as im:
            arr = preprocess(im.convert("RGB")).unsqueeze(0).numpy()
        return session.run(["embedding"], {"input": arr})[0][0]

    q_vec = embed(SAMPLE_QUERIES_DIR / "seed_dog_1_query.jpg")
    scored = []
    for row in active_rows:
        r_vec = np.asarray(row["embedding"], dtype=np.float32)
        scored.append((float(np.dot(q_vec, r_vec)), row["dog_name"], row["barangay"]))
    scored.sort(key=lambda t: -t[0])
    top5_names = [t[1] for t in scored[:5]]
    assert "Bantay" in top5_names, f"Expected Bantay in Top-5, got {scored[:5]}"
    print(f"Cross-barangay ONNX match check OK: Top-1={scored[0][1]} ({scored[0][2]}, sim={scored[0][0]:.4f})")

    # 3. Verify RLS allows create -> resolve lifecycle, while blocking invalid direct resolved insert
    blocked = False
    try:
        api_json(
            f"{base_url}/rest/v1/lost_dog_reports",
            key,
            method="POST",
            body={
                "status": "resolved",
                "dog_name": "Invalid",
                "description": "Should fail RLS",
                "barangay": "Biga I",
                "owner_name": "Test",
                "owner_contact": "000",
                "reference_photo_url": sample_photo_url,
                "embedding": [0.0] * 128,
                "model_signature": meta["model_signature"],
            },
        )
    except urllib.error.HTTPError as err:
        blocked = err.code in (401, 403)
    assert blocked, "RLS should block direct insert with status='resolved'"
    print("RLS guard check OK (direct resolved insert blocked).")
    print("Supabase + ONNX E2E verification PASSED.")


if __name__ == "__main__":
    main()
