"""Add 12 more held-out Active Lost Dog Reports and 4 more Sightings to Supabase."""
from __future__ import annotations

import json
import os
import random
import urllib.error
import urllib.request
import zipfile
from pathlib import Path

os.environ.setdefault(
    "TORCH_HOME",
    r"d:\Development\Projects\PawMatch\artifacts\pytorch-style-check\torch-cache",
)

import onnxruntime as ort
from PIL import Image
from torchvision.models import MobileNet_V3_Small_Weights

PAWMATCH_ROOT = Path(r"d:\Development\Projects\PawMatch")
ZIP_PATH = PAWMATCH_ROOT / "data" / "dogfacenet" / "DogFaceNet_224resized.zip"
CLASSES_TEST_PATH = PAWMATCH_ROOT / "data" / "dogfacenet" / "classes_test.txt"

WEB_ROOT = Path(__file__).resolve().parents[1]
ENV_PATH = WEB_ROOT / ".env.local"
SEED_DIR = WEB_ROOT / "seed_assets" / "seed_photos"
SAMPLE_DIR = WEB_ROOT / "public" / "sample-queries"
ONNX_PATH = WEB_ROOT / "public" / "models" / "pawmatch.onnx"
META_PATH = WEB_ROOT / "public" / "models" / "model_meta.json"

EXTRA_ACTIVE_REPORTS = [
    {
        "dog_name": "Oreo",
        "description": "Black and white spotted coat with dark ears and bright eyes.",
        "barangay": "Adlas",
        "last_seen_note": "Last seen near Adlas barangay hall early morning.",
        "owner_name": "Teresa De Leon",
        "owner_contact": "0917-555-0201",
    },
    {
        "dog_name": "Ginger",
        "description": "Reddish-tan medium coat with perked ears and light chin.",
        "barangay": "Balite I",
        "last_seen_note": "Ran out of driveway along Balite I road.",
        "owner_name": "Rafael Castillo",
        "owner_contact": "0918-555-0202",
    },
    {
        "dog_name": "Pepper",
        "description": "Salt-and-pepper scruffy face with dark nose and bushy eyebrows.",
        "barangay": "Biga II",
        "last_seen_note": "Spotted near Biga II junction around noon.",
        "owner_name": "Hannah Garcia",
        "owner_contact": "0927-555-0203",
    },
    {
        "dog_name": "Kobe",
        "description": "Short cream coat with tan ear tips and gentle expression.",
        "barangay": "Bucal",
        "last_seen_note": "Missing from Bucal farm lane near the bridge.",
        "owner_name": "Miguel Soriano",
        "owner_contact": "0915-555-0204",
    },
    {
        "dog_name": "Nala",
        "description": "Golden-brown retriever mix face with soft amber eyes.",
        "barangay": "Inchican",
        "last_seen_note": "Last seen near Inchican perimeter gate.",
        "owner_name": "Camille Lim",
        "owner_contact": "0920-555-0205",
    },
    {
        "dog_name": "Chico",
        "description": "Compact brown aspin with black muzzle mask and alert ears.",
        "barangay": "Kalubkob",
        "last_seen_note": "Followed a tricycle out of Kalubkob sitio.",
        "owner_name": "Danilo Mercado",
        "owner_contact": "0998-555-0206",
    },
    {
        "dog_name": "Biscuit",
        "description": "Light fawn coat with white forehead blaze and pink nose bridge.",
        "barangay": "Kaong",
        "last_seen_note": "Last seen near Kaong covered court around 5 PM.",
        "owner_name": "Bianca Torres",
        "owner_contact": "0917-555-0207",
    },
    {
        "dog_name": "Peanut",
        "description": "Small honey-tan dog with upright ears and dark whiskers.",
        "barangay": "Lalaan II",
        "last_seen_note": "Slipped past gate near Lalaan II highway crossing.",
        "owner_name": "Victor Ocampo",
        "owner_contact": "0919-555-0208",
    },
    {
        "dog_name": "Shadow",
        "description": "Glossy dark coat with subtle silver speckles around the snout.",
        "barangay": "Lucsuhin",
        "last_seen_note": "Last seen heading toward Lucsuhin market stalls.",
        "owner_name": "Grace Evangelista",
        "owner_contact": "0917-555-0209",
    },
    {
        "dog_name": "Toffee",
        "description": "Warm chestnut face with floppy ears and tan cheek patches.",
        "barangay": "Maguyam",
        "last_seen_note": "Missing near Maguyam industrial park entrance.",
        "owner_name": "Noel Pangilinan",
        "owner_contact": "0918-555-0210",
    },
    {
        "dog_name": "Sunny",
        "description": "Cream-gold face with wide smile and rounded ears.",
        "barangay": "Malabag",
        "last_seen_note": "Last seen along Malabag ridge road at dusk.",
        "owner_name": "Patricia Ramos",
        "owner_contact": "0927-555-0211",
    },
    {
        "dog_name": "Pebbles",
        "description": "Dappled grey-and-white coat with dark eye patch.",
        "barangay": "Puting Kahoy",
        "last_seen_note": "Wandered off near Puting Kahoy chapel.",
        "owner_name": "Adrian Salazar",
        "owner_contact": "0915-555-0212",
    },
]

EXTRA_SIGHTINGS = [
    {
        "barangay": "Barangay III (Poblacion)",
        "note": "Friendly tan dog resting outside a bakery along Poblacion III street.",
        "finder_name": "Bea Flores",
        "finder_contact": "0917-555-0301",
    },
    {
        "barangay": "San Miguel I",
        "note": "Medium brown dog trotting near San Miguel I basketball court.",
        "finder_name": "Kevin Bautista",
        "finder_contact": "0918-555-0302",
    },
    {
        "barangay": "Tartaria",
        "note": "Spotted near Tartaria main road waiting under a shade tree.",
        "finder_name": "Nica Mendoza",
        "finder_contact": "0927-555-0303",
    },
    {
        "barangay": "Tubuan II",
        "note": "Calm cream-colored dog seen near Tubuan II barangay outpost.",
        "finder_name": "Joel Pascual",
        "finder_contact": "0915-555-0304",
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


def upload_photo(base_url: str, key: str, object_path: str, data: bytes) -> str:
    url = f"{base_url}/storage/v1/object/pawmatch-photos/{object_path}"
    headers = {
        "apikey": key,
        "Authorization": f"Bearer {key}",
        "Content-Type": "image/jpeg",
        "x-upsert": "true",
    }
    req = urllib.request.Request(url, data=data, headers=headers, method="POST")
    with urllib.request.urlopen(req, timeout=20) as resp:
        resp.read()
    return f"{base_url}/storage/v1/object/public/pawmatch-photos/{object_path}"


def main() -> None:
    env = load_env()
    base_url = env["VITE_SUPABASE_URL"].rstrip("/")
    key = env["VITE_SUPABASE_PUBLISHABLE_KEY"]
    meta = json.loads(META_PATH.read_text(encoding="utf-8"))

    _, existing_rows = http_json(f"{base_url}/rest/v1/lost_dog_reports?select=dog_name", key)
    existing_names = {row["dog_name"] for row in (existing_rows or [])}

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

        eligible_dogs = sorted([d for d, files in dog_members.items() if len(files) >= 2])
        # First 11 were used by the initial seed; sample 27 and take [11:27] (16 fresh dogs)
        fresh_dogs = random.Random(42).sample(eligible_dogs, 27)[11:]

        preprocess = MobileNet_V3_Small_Weights.IMAGENET1K_V1.transforms()
        session = ort.InferenceSession(str(ONNX_PATH), providers=["CPUExecutionProvider"])

        def embed(path: Path) -> list[float]:
            with Image.open(path) as im:
                arr = preprocess(im.convert("RGB")).unsqueeze(0).numpy()
            vec = session.run(["embedding"], {"input": arr})[0][0]
            return [float(x) for x in vec.tolist()]

        SEED_DIR.mkdir(parents=True, exist_ok=True)
        SAMPLE_DIR.mkdir(parents=True, exist_ok=True)

        manifest_path = SAMPLE_DIR / "manifest.json"
        manifest = json.loads(manifest_path.read_text(encoding="utf-8")) if manifest_path.exists() else []
        manifest_files = {item["filename"] for item in manifest}

        for idx, entry in enumerate(EXTRA_ACTIVE_REPORTS):
            dog_id = fresh_dogs[idx]
            photos = sorted(dog_members[dog_id])
            ref_bytes = zf.read(photos[0])
            ref_filename = f"seed_extra_dog_{idx + 1}_ref.jpg"
            ref_path = SEED_DIR / ref_filename
            ref_path.write_bytes(ref_bytes)

            if idx in (0, 1):
                q_filename = f"extra_{entry['dog_name'].lower()}_query.jpg"
                (SAMPLE_DIR / q_filename).write_bytes(zf.read(photos[1]))
                if q_filename not in manifest_files:
                    manifest.append(
                        {
                            "filename": q_filename,
                            "label": f"Match {entry['dog_name']} (#{dog_id}, reported in {entry['barangay']})",
                            "description": f"Separate query photo of {entry['dog_name']} reported missing in {entry['barangay']}.",
                        }
                    )
                    manifest_files.add(q_filename)

            if entry["dog_name"] in existing_names:
                print(f"Skipping existing report: {entry['dog_name']}")
                continue

            public_url = upload_photo(base_url, key, f"seed/{ref_filename}", ref_bytes)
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
                    "embedding": embed(ref_path),
                    "model_signature": meta["model_signature"],
                },
                extra_headers={"Prefer": "return=representation"},
            )
            print(f"Added Active Lost Dog Report: {entry['dog_name']} ({entry['barangay']})")

        manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")

        _, existing_sightings = http_json(f"{base_url}/rest/v1/sightings?select=barangay", key)
        existing_sight_brgys = {row["barangay"] for row in (existing_sightings or [])}

        for s_idx, entry in enumerate(EXTRA_SIGHTINGS):
            if entry["barangay"] in existing_sight_brgys:
                print(f"Skipping existing sighting barangay: {entry['barangay']}")
                continue
            dog_id = fresh_dogs[12 + s_idx]
            photo_bytes = zf.read(sorted(dog_members[dog_id])[0])
            s_filename = f"seed_extra_sighting_{s_idx + 1}.jpg"
            (SEED_DIR / s_filename).write_bytes(photo_bytes)
            public_url = upload_photo(base_url, key, f"seed/{s_filename}", photo_bytes)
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
            print(f"Added Sighting: {entry['barangay']}")


if __name__ == "__main__":
    main()
