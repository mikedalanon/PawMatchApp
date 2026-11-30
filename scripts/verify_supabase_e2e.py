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

    # 3. Verify direct writes are blocked by RLS, while PIN-gated RPCs handle create -> resolve -> remove
    blocked_insert = False
    try:
        api_json(
            f"{base_url}/rest/v1/lost_dog_reports",
            key,
            method="POST",
            body={
                "status": "active",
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
        blocked_insert = err.code in (401, 403)
    assert blocked_insert, "RLS should block direct INSERT on lost_dog_reports"

    target_id = active_rows[0]["id"]
    try:
        api_json(
            f"{base_url}/rest/v1/lost_dog_reports?id=eq.{target_id}",
            key,
            method="PATCH",
            body={"status": "resolved", "resolved_at": "2026-01-01T00:00:00Z"},
        )
    except urllib.error.HTTPError:
        pass
    _, check_target = api_json(
        f"{base_url}/rest/v1/lost_dog_reports?id=eq.{target_id}&select=id,status",
        key,
    )
    assert check_target and check_target[0]["status"] == "active", "Direct PATCH should not alter active report"

    try:
        api_json(
            f"{base_url}/rest/v1/lost_dog_reports?id=eq.{target_id}",
            key,
            method="DELETE",
        )
    except urllib.error.HTTPError:
        pass
    _, check_still_there = api_json(
        f"{base_url}/rest/v1/lost_dog_reports?id=eq.{target_id}&select=id",
        key,
    )
    assert len(check_still_there) == 1, "Direct DELETE should not remove lost_dog_reports row"
    print("RLS guard check OK (direct INSERT/PATCH/DELETE blocked).")

    # 4. Test PIN-gated RPC create -> wrong PIN -> resolve -> remove
    _, created = api_json(
        f"{base_url}/rest/v1/rpc/create_lost_dog_report_with_pin",
        key,
        method="POST",
        body={
            "p_dog_name": "E2E Temp Dog",
            "p_description": "Temporary verification report",
            "p_barangay": "Biga I",
            "p_last_seen_note": "Test run",
            "p_owner_name": "E2E Tester",
            "p_owner_contact": "09170000000",
            "p_reference_photo_url": sample_photo_url,
            "p_embedding": q_vec.tolist(),
            "p_model_signature": meta["model_signature"],
        },
    )
    temp_report = created["report"]
    temp_id = temp_report["id"]
    owner_pin = created["owner_pin"]
    assert len(owner_pin) == 6 and owner_pin.isdigit(), f"Expected 6-digit PIN, got {owner_pin!r}"
    wrong_pin = "000000" if owner_pin != "000000" else "999999"

    _, bad_resolve = api_json(
        f"{base_url}/rest/v1/rpc/resolve_lost_dog_report",
        key,
        method="POST",
        body={"p_report_id": temp_id, "p_pin": wrong_pin},
    )
    assert bad_resolve.get("ok") is False, f"Wrong PIN resolve should fail: {bad_resolve}"

    _, bad_remove = api_json(
        f"{base_url}/rest/v1/rpc/remove_lost_dog_report",
        key,
        method="POST",
        body={"p_report_id": temp_id, "p_pin": wrong_pin},
    )
    assert bad_remove.get("ok") is False, f"Wrong PIN remove should fail: {bad_remove}"

    _, ok_resolve = api_json(
        f"{base_url}/rest/v1/rpc/resolve_lost_dog_report",
        key,
        method="POST",
        body={"p_report_id": temp_id, "p_pin": owner_pin},
    )
    assert ok_resolve.get("ok") is True and ok_resolve["report"]["status"] == "resolved", f"Resolve failed: {ok_resolve}"

    _, ok_remove = api_json(
        f"{base_url}/rest/v1/rpc/remove_lost_dog_report",
        key,
        method="POST",
        body={"p_report_id": temp_id, "p_pin": owner_pin},
    )
    assert ok_remove.get("ok") is True, f"Remove failed: {ok_remove}"

    _, after_remove = api_json(
        f"{base_url}/rest/v1/lost_dog_reports?id=eq.{temp_id}&select=id",
        key,
    )
    assert after_remove == [], f"Removed report should no longer be selectable, got {after_remove}"
    print("PIN RPC lifecycle check OK (create -> wrong PIN rejected -> resolve -> remove).")
    print("Supabase + ONNX E2E verification PASSED.")


if __name__ == "__main__":
    main()
