"""Seed the live Supabase project with held-out Silang demo reports, sightings, and 128-d ONNX embeddings."""
from __future__ import annotations

import json
import os
import urllib.error
import urllib.request
from datetime import datetime, timezone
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
SEED_DIR = WEB_ROOT / "seed_assets" / "seed_photos"
ONNX_PATH = WEB_ROOT / "public" / "models" / "pawmatch.onnx"
META_PATH = WEB_ROOT / "public" / "models" / "model_meta.json"

SEED_ACTIVE_REPORTS = [
    {
        "dog_name": "Bantay",
        "description": "Medium brown and white aspin with a light tan muzzle and dark eyes.",
        "barangay": "Barangay I (Poblacion)",
        "last_seen_note": "Last seen near Silang Public Market entrance around 7:30 AM.",
        "owner_name": "Marco Villanueva",
        "owner_contact": "0917-555-0142",
        "photo": "seed_dog_1_ref.jpg",
    },
    {
        "dog_name": "Kopi",
        "description": "Warm caramel-brown coat with alert ears and a dark nose.",
        "barangay": "Biga I",
        "last_seen_note": "Slipped out of gate along Emilio Aguinaldo Hwy near Biga I.",
        "owner_name": "Clarisse Mendoza",
        "owner_contact": "0918-555-0198",
        "photo": "seed_dog_2_ref.jpg",
    },
    {
        "dog_name": "Tala",
        "description": "Short dark coat with white chest blaze and expressive eyebrows.",
        "barangay": "Lalaan I",
        "last_seen_note": "Spotted heading toward Lalaan I barangay hall after heavy rain.",
        "owner_name": "Jerome Bautista",
        "owner_contact": "0927-555-0115",
        "photo": "seed_dog_3_ref.jpg",
    },
    {
        "dog_name": "Mochi",
        "description": "Cream and light gold fur around cheeks, gentle temperament.",
        "barangay": "Sabutan",
        "last_seen_note": "Missing from Sabutan residential lane near the chapel.",
        "owner_name": "Angela Reyes",
        "owner_contact": "0915-555-0164",
        "photo": "seed_dog_4_ref.jpg",
    },
    {
        "dog_name": "Bruno",
        "description": "Dark brindle face with slightly floppy ears and broad snout.",
        "barangay": "San Vicente I",
        "last_seen_note": "Ran out during morning garbage collection near San Vicente I plaza.",
        "owner_name": "Paolo Santos",
        "owner_contact": "0920-555-0183",
        "photo": "seed_dog_5_ref.jpg",
    },
    {
        "dog_name": "Chika",
        "description": "Tri-color face markings with tan cheeks and white muzzle stripe.",
        "barangay": "Bulihan",
        "last_seen_note": "Last seen near Bulihan covered court.",
        "owner_name": "Marisol Cruz",
        "owner_contact": "0998-555-0129",
        "photo": "seed_dog_6_ref.jpg",
    },
]

SEED_RESOLVED_REPORTS = [
    {
        "dog_name": "Pocholo",
        "description": "Light brown short-haired dog with black nose; reunited in Biluso.",
        "barangay": "Biluso",
        "last_seen_note": "Found safe near Biluso elementary school.",
        "owner_name": "Dennis Navarro",
        "owner_contact": "0917-555-0177",
        "photo": "seed_dog_7_ref.jpg",
    }
]

SEED_SIGHTINGS = [
    {
        "barangay": "Biga I",
        "photo": "seed_sighting_1.jpg",
        "note": "Friendly brown dog resting near a sari-sari store along Biga I feeder road.",
        "finder_name": "Liza Torres",
        "finder_contact": "0919-555-0131",
    },
    {
        "barangay": "Tubuan I",
        "photo": "seed_sighting_2.jpg",
        "note": "Wandering near Tubuan I intersection around dusk, no collar visible.",
        "finder_name": "Ramon Aquino",
        "finder_contact": "0917-555-0156",
    },
]


def load_env() -> dict[str, str]:
    env = {}
    for line in ENV_PATH.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        env[k.strip()] = v.strip()
    return env


def http_json(url: str, key: str, method: str = "GET", body: dict | list | None = None, extra_headers: dict[str, str] | None = None):
    headers = {
        "apikey": key,
        "Authorization": f"Bearer {key}",
        "Content-Type": "application/json",
    }
    if extra_headers:
        headers.update(extra_headers)
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            raw = resp.read().decode("utf-8")
            return resp.status, json.loads(raw) if raw else None
    except urllib.error.HTTPError as err:
        raise RuntimeError(f"HTTP {err.code} on {method} {url}: {err.read().decode('utf-8', errors='replace')}") from err


def upload_photo(base_url: str, key: str, object_path: str, file_path: Path) -> str:
    url = f"{base_url}/storage/v1/object/pawmatch-photos/{object_path}"
    headers = {
        "apikey": key,
        "Authorization": f"Bearer {key}",
        "Content-Type": "image/jpeg",
        "x-upsert": "true",
    }
    req = urllib.request.Request(url, data=file_path.read_bytes(), headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            resp.read()
    except urllib.error.HTTPError as err:
        raise RuntimeError(f"Upload failed {err.code}: {err.read().decode('utf-8', errors='replace')}") from err
    return f"{base_url}/storage/v1/object/public/pawmatch-photos/{object_path}"


def main() -> None:
    env = load_env()
    base_url = env["VITE_SUPABASE_URL"].rstrip("/")
    key = env["VITE_SUPABASE_PUBLISHABLE_KEY"]
    meta = json.loads(META_PATH.read_text(encoding="utf-8"))

    _, existing = http_json(f"{base_url}/rest/v1/lost_dog_reports?select=id&limit=1", key)
    if existing:
        print("Supabase already contains reports; skipping seed.")
        return

    preprocess = MobileNet_V3_Small_Weights.IMAGENET1K_V1.transforms()
    session = ort.InferenceSession(str(ONNX_PATH), providers=["CPUExecutionProvider"])

    def embed(path: Path) -> list[float]:
        with Image.open(path) as im:
            arr = preprocess(im.convert("RGB")).unsqueeze(0).numpy()
        vec = session.run(["embedding"], {"input": arr})[0][0]
        return [float(x) for x in vec.tolist()]

    for entry in SEED_ACTIVE_REPORTS:
        photo_file = SEED_DIR / entry["photo"]
        public_url = upload_photo(base_url, key, f"seed/{entry['photo']}", photo_file)
        http_json(
            f"{base_url}/rest/v1/lost_dog_reports",
            key,
            method="POST",
            body={
                "status": "active",
                "dog_name": entry["dog_name"],
                "description": entry["description"],
                "barangay": entry["barangay"],
                "last_seen_note": entry["last_seen_note"],
                "owner_name": entry["owner_name"],
                "owner_contact": entry["owner_contact"],
                "reference_photo_url": public_url,
                "embedding": embed(photo_file),
                "model_signature": meta["model_signature"],
            },
            extra_headers={"Prefer": "return=representation"},
        )
        print(f"Seeded Active Lost Dog Report: {entry['dog_name']} ({entry['barangay']})")

    for entry in SEED_RESOLVED_REPORTS:
        photo_file = SEED_DIR / entry["photo"]
        public_url = upload_photo(base_url, key, f"seed/{entry['photo']}", photo_file)
        _, created = http_json(
            f"{base_url}/rest/v1/lost_dog_reports",
            key,
            method="POST",
            body={
                "status": "active",
                "dog_name": entry["dog_name"],
                "description": entry["description"],
                "barangay": entry["barangay"],
                "last_seen_note": entry["last_seen_note"],
                "owner_name": entry["owner_name"],
                "owner_contact": entry["owner_contact"],
                "reference_photo_url": public_url,
                "embedding": embed(photo_file),
                "model_signature": meta["model_signature"],
            },
            extra_headers={"Prefer": "return=representation"},
        )
        report_id = created[0]["id"]
        now_iso = datetime.now(timezone.utc).replace(microsecond=0).isoformat()
        http_json(
            f"{base_url}/rest/v1/lost_dog_reports?id=eq.{report_id}",
            key,
            method="PATCH",
            body={"status": "resolved", "resolved_at": now_iso},
            extra_headers={"Prefer": "return=representation"},
        )
        print(f"Seeded Resolved Lost Dog Report: {entry['dog_name']} ({entry['barangay']})")

    for entry in SEED_SIGHTINGS:
        photo_file = SEED_DIR / entry["photo"]
        public_url = upload_photo(base_url, key, f"seed/{entry['photo']}", photo_file)
        http_json(
            f"{base_url}/rest/v1/sightings",
            key,
            method="POST",
            body={
                "barangay": entry["barangay"],
                "photo_url": public_url,
                "note": entry["note"],
                "finder_name": entry["finder_name"],
                "finder_contact": entry["finder_contact"],
            },
            extra_headers={"Prefer": "return=representation"},
        )
        print(f"Seeded Sighting: {entry['barangay']}")


if __name__ == "__main__":
    main()
