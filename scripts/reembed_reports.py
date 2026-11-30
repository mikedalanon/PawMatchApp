"""Compute updated ONNX embeddings for all non-deleted lost_dog_reports and write a SQL update script."""
from __future__ import annotations

import argparse
import io
import json
import os
import urllib.request
from pathlib import Path

os.environ.setdefault(
    "TORCH_HOME",
    r"d:\Development\Projects\PawMatch\artifacts\pytorch-style-check\torch-cache",
)

import onnxruntime as ort
from PIL import Image
from torchvision.models import MobileNet_V3_Small_Weights

WEB_ROOT = Path(__file__).resolve().parents[1]
ENV_PATH = WEB_ROOT / ".env.local"
ONNX_PATH = WEB_ROOT / "public" / "models" / "pawmatch.onnx"
META_PATH = WEB_ROOT / "public" / "models" / "model_meta.json"


def load_env() -> dict[str, str]:
    env = {}
    for line in ENV_PATH.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        env[k.strip()] = v.strip()
    return env


def fetch_reports(base_url: str, key: str) -> list[dict]:
    url = f"{base_url}/rest/v1/lost_dog_reports?select=id,dog_name,reference_photo_url&order=created_at"
    req = urllib.request.Request(
        url,
        headers={
            "apikey": key,
            "Authorization": f"Bearer {key}",
        },
        method="GET",
    )
    with urllib.request.urlopen(req, timeout=20) as resp:
        return json.loads(resp.read().decode("utf-8"))


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--sql-out", required=True, help="Output path for SQL UPDATE script.")
    args = parser.parse_args()

    env = load_env()
    base_url = env["VITE_SUPABASE_URL"].rstrip("/")
    key = env["VITE_SUPABASE_PUBLISHABLE_KEY"]
    meta = json.loads(META_PATH.read_text(encoding="utf-8"))
    model_sig = meta["model_signature"]

    reports = fetch_reports(base_url, key)
    if not reports:
        raise RuntimeError("No active/resolved reports returned from Supabase.")

    preprocess = MobileNet_V3_Small_Weights.IMAGENET1K_V1.transforms()
    session = ort.InferenceSession(str(ONNX_PATH), providers=["CPUExecutionProvider"])

    values_sql: list[str] = []
    for row in reports:
        report_id = row["id"]
        dog_name = row["dog_name"]
        photo_url = row["reference_photo_url"]

        with urllib.request.urlopen(photo_url, timeout=20) as resp:
            img_bytes = resp.read()
        with Image.open(io.BytesIO(img_bytes)) as im:
            arr = preprocess(im.convert("RGB")).unsqueeze(0).numpy()
        vec = session.run(["embedding"], {"input": arr})[0][0]
        vec_list = [float(x) for x in vec.tolist()]
        if len(vec_list) != 128:
            raise RuntimeError(f"Expected 128 dims, got {len(vec_list)} for {report_id}")

        arr_literal = ",".join(f"{v:.8f}" for v in vec_list)
        escaped_sig = model_sig.replace("'", "''")
        values_sql.append(
            f"  ('{report_id}'::uuid, ARRAY[{arr_literal}]::double precision[], '{escaped_sig}')"
        )
        print(f"Re-embedded {dog_name} ({report_id})")

    sql = (
        "UPDATE public.lost_dog_reports AS r\n"
        "SET embedding = v.embedding,\n"
        "    model_signature = v.model_signature\n"
        "FROM (VALUES\n"
        + ",\n".join(values_sql)
        + "\n) AS v(id, embedding, model_signature)\n"
        "WHERE r.id = v.id;\n"
    )

    out_path = Path(args.sql_out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(sql, encoding="utf-8")
    print(f"Wrote SQL update for {len(reports)} reports ({model_sig}) -> {out_path}")


if __name__ == "__main__":
    main()
