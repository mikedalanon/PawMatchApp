"""Extract held-out DogFaceNet seed photos and calibrate cosine/quality thresholds."""
import io
import json
import os
import random
import zipfile
from pathlib import Path

os.environ.setdefault(
    "TORCH_HOME",
    r"d:\Development\Projects\PawMatch\artifacts\pytorch-style-check\torch-cache",
)

import numpy as np
import torch
from PIL import Image, ImageEnhance, ImageFilter
from torchvision.models import MobileNet_V3_Small_Weights, mobilenet_v3_small

PAWMATCH_ROOT = Path(r"d:\Development\Projects\PawMatch")
WEB_ROOT = Path(__file__).resolve().parents[1]

ZIP_PATH = PAWMATCH_ROOT / "data" / "dogfacenet" / "DogFaceNet_224resized.zip"
CLASSES_TEST_PATH = PAWMATCH_ROOT / "data" / "dogfacenet" / "classes_test.txt"

SEED_DIR = WEB_ROOT / "data" / "seed_photos"
SAMPLE_QUERIES_DIR = WEB_ROOT / "data" / "sample_queries"
CALIBRATION_PATH = WEB_ROOT / "data" / "calibration.json"


def laplacian_variance(gray_arr: np.ndarray) -> float:
    """Compute discrete 3x3 Laplacian variance on a 2D float32 grayscale array."""
    center = gray_arr[1:-1, 1:-1]
    lap = (
        gray_arr[:-2, 1:-1]
        + gray_arr[2:, 1:-1]
        + gray_arr[1:-1, :-2]
        + gray_arr[1:-1, 2:]
        - 4.0 * center
    )
    return float(np.var(lap))


def main() -> None:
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
    if len(eligible_dogs) < 40:
        raise RuntimeError(f"Expected >= 40 eligible test dogs, found {len(eligible_dogs)}")

    picker = random.Random(42)
    selected_seed_dogs = picker.sample(eligible_dogs, 11)

    SEED_DIR.mkdir(parents=True, exist_ok=True)
    SAMPLE_QUERIES_DIR.mkdir(parents=True, exist_ok=True)

    seed_mapping = {}
    sample_queries_manifest = []

    with zipfile.ZipFile(ZIP_PATH) as zf:
        # 6 active seeded lost dog reports (1 ref + 1 query each)
        for i in range(6):
            dog_id = selected_seed_dogs[i]
            photos = sorted(dog_members[dog_id])
            ref_member, query_member = photos[0], photos[1]
            ref_name = f"seed_dog_{i + 1}_ref.jpg"
            query_name = f"seed_dog_{i + 1}_query.jpg"
            (SEED_DIR / ref_name).write_bytes(zf.read(ref_member))
            (SAMPLE_QUERIES_DIR / query_name).write_bytes(zf.read(query_member))
            seed_mapping[f"seed_dog_{i + 1}"] = {
                "dog_id": dog_id,
                "ref_member": ref_member,
                "query_member": query_member,
            }
            if i == 0:
                sample_queries_manifest.append(
                    {
                        "filename": query_name,
                        "label": f"Verification 1: Match Dog #{dog_id} (reported in Poblacion I)",
                        "description": "Separate photo of the seeded dog reported missing in Barangay I (Poblacion). Try searching from Biga I!",
                    }
                )
            elif i == 1:
                sample_queries_manifest.append(
                    {
                        "filename": query_name,
                        "label": f"Match Dog #{dog_id} (reported in Biga I)",
                        "description": "Separate photo of the seeded dog reported missing in Biga I.",
                    }
                )

        # 1 resolved seeded lost dog report
        dog_7 = selected_seed_dogs[6]
        (SEED_DIR / "seed_dog_7_ref.jpg").write_bytes(zf.read(sorted(dog_members[dog_7])[0]))

        # 2 seeded sightings
        dog_s1 = selected_seed_dogs[7]
        dog_s2 = selected_seed_dogs[8]
        (SEED_DIR / "seed_sighting_1.jpg").write_bytes(zf.read(sorted(dog_members[dog_s1])[0]))
        (SEED_DIR / "seed_sighting_2.jpg").write_bytes(zf.read(sorted(dog_members[dog_s2])[0]))

        # Verification Example 2: new dog not in initial seeded reports
        new_dog = selected_seed_dogs[9]
        new_photos = sorted(dog_members[new_dog])
        (SAMPLE_QUERIES_DIR / "new_dog_ref.jpg").write_bytes(zf.read(new_photos[0]))
        (SAMPLE_QUERIES_DIR / "new_dog_query.jpg").write_bytes(zf.read(new_photos[1]))
        sample_queries_manifest.append(
            {
                "filename": "new_dog_ref.jpg",
                "label": f"Verification 2a: New Lost Dog Reference (#{new_dog})",
                "description": "Use this under 'Find a Dog' to file a brand-new Lost Dog Report in Lalaan I.",
            }
        )
        sample_queries_manifest.append(
            {
                "filename": "new_dog_query.jpg",
                "label": f"Verification 2b: New Lost Dog Query (#{new_dog})",
                "description": "Use this under 'Send a Photo' after filing Verification 2a, and again after marking it reunited.",
            }
        )

        # Verification Example 3: unmatched dog not in gallery
        unmatched_dog = selected_seed_dogs[10]
        (SAMPLE_QUERIES_DIR / "unmatched_dog_query.jpg").write_bytes(
            zf.read(sorted(dog_members[unmatched_dog])[0])
        )
        sample_queries_manifest.append(
            {
                "filename": "unmatched_dog_query.jpg",
                "label": f"Verification 3: Unmatched Dog (#{unmatched_dog}, no report)",
                "description": "Dog with no Lost Dog Report in Silang. Good for testing low-similarity warning + Save as a Sighting.",
            }
        )

        # Verification Example 4: synthetic dim & blurry 224x224 photo
        with Image.open(SAMPLE_QUERIES_DIR / "seed_dog_2_query.jpg") as src_img:
            dim_blur = src_img.convert("RGB").resize((224, 224))
            dim_blur = ImageEnhance.Brightness(dim_blur).enhance(0.14)
            dim_blur = dim_blur.filter(ImageFilter.GaussianBlur(radius=4.5))
            dim_blur.save(SAMPLE_QUERIES_DIR / "dim_blurry_query.jpg", format="JPEG", quality=85)
        sample_queries_manifest.append(
            {
                "filename": "dim_blurry_query.jpg",
                "label": "Verification 4: Dim & Blurry Query (soft warning)",
                "description": "Triggers non-blocking dim/blurry quality warnings while still allowing search.",
            }
        )

        (SAMPLE_QUERIES_DIR / "manifest.json").write_text(
            json.dumps(sample_queries_manifest, indent=2), encoding="utf-8"
        )

        # Calibrate on 40 held-out dogs
        cal_dogs = eligible_dogs[:40]
        weights = MobileNet_V3_Small_Weights.IMAGENET1K_V1
        preprocess = weights.transforms()
        model = mobilenet_v3_small(weights=weights)
        model.classifier = torch.nn.Identity()
        model.requires_grad_(False)
        model.eval()

        ref_tensors = []
        ref_ids = []
        query_tensors = []
        query_ids = []
        brightness_vals = []
        lap_vars = []

        for dog_id in cal_dogs:
            photos = sorted(dog_members[dog_id])
            for idx, member in enumerate(photos):
                raw = zf.read(member)
                with Image.open(io.BytesIO(raw)) as im:
                    rgb = im.convert("RGB")
                    gray = np.asarray(rgb.resize((224, 224)).convert("L"), dtype=np.float32)
                    brightness_vals.append(float(np.mean(gray)))
                    lap_vars.append(laplacian_variance(gray))
                    tensor = preprocess(rgb)
                    if idx == 0:
                        ref_tensors.append(tensor)
                        ref_ids.append(dog_id)
                    else:
                        query_tensors.append(tensor)
                        query_ids.append(dog_id)

        with torch.inference_mode():
            ref_batch = torch.stack(ref_tensors)
            ref_feat = torch.nn.functional.normalize(model(ref_batch), dim=1)
            q_batches = []
            for start in range(0, len(query_tensors), 32):
                qb = torch.stack(query_tensors[start : start + 32])
                q_batches.append(torch.nn.functional.normalize(model(qb), dim=1))
            q_feat = torch.cat(q_batches, dim=0)

        sim_matrix = (q_feat @ ref_feat.T).numpy()
        same_sims = []
        diff_max_sims = []
        for qi, qd in enumerate(query_ids):
            row = sim_matrix[qi]
            for ri, rd in enumerate(ref_ids):
                if qd == rd:
                    same_sims.append(float(row[ri]))
            diff_scores = [float(row[ri]) for ri, rd in enumerate(ref_ids) if rd != qd]
            diff_max_sims.append(max(diff_scores))

        same_arr = np.array(same_sims)
        diff_max_arr = np.array(diff_max_sims)
        lap_arr = np.array(lap_vars)
        bright_arr = np.array(brightness_vals)

        # Conservative low-similarity warning threshold:
        # 25th percentile of same-dog similarity so ~75%+ of true matches avoid false alarm,
        # while clearly weak/unmatched queries fall below.
        baseline_threshold = round(float(np.percentile(same_arr, 25)), 4)

        calibration = {
            "subset_dogs": len(cal_dogs),
            "reference_count": len(ref_ids),
            "query_count": len(query_ids),
            "baseline_frozen_mobilenetv3_small": {
                "same_dog_similarity": {
                    "min": round(float(same_arr.min()), 4),
                    "p10": round(float(np.percentile(same_arr, 10)), 4),
                    "p25": round(float(np.percentile(same_arr, 25)), 4),
                    "median": round(float(np.median(same_arr)), 4),
                    "mean": round(float(same_arr.mean()), 4),
                    "p75": round(float(np.percentile(same_arr, 75)), 4),
                    "max": round(float(same_arr.max()), 4),
                },
                "max_different_dog_similarity": {
                    "p25": round(float(np.percentile(diff_max_arr, 25)), 4),
                    "median": round(float(np.median(diff_max_arr)), 4),
                    "mean": round(float(diff_max_arr.mean()), 4),
                    "p75": round(float(np.percentile(diff_max_arr, 75)), 4),
                    "p90": round(float(np.percentile(diff_max_arr, 90)), 4),
                },
                "recommended_low_similarity_threshold": baseline_threshold,
            },
            "adapted_128d_default_low_similarity_threshold": 0.45,
            "image_quality_stats": {
                "brightness_min": round(float(bright_arr.min()), 2),
                "brightness_p05": round(float(np.percentile(bright_arr, 5)), 2),
                "brightness_median": round(float(np.median(bright_arr)), 2),
                "brightness_p95": round(float(np.percentile(bright_arr, 95)), 2),
                "laplacian_var_min": round(float(lap_arr.min()), 2),
                "laplacian_var_p05": round(float(np.percentile(lap_arr, 5)), 2),
                "laplacian_var_median": round(float(np.median(lap_arr)), 2),
                "recommended_blur_laplacian_threshold": 25.0,
                "recommended_dim_brightness_threshold": 40.0,
                "recommended_overexposed_brightness_threshold": 230.0,
            },
            "seed_mapping": seed_mapping,
        }
        CALIBRATION_PATH.write_text(json.dumps(calibration, indent=2), encoding="utf-8")
        print("Calibration complete:")
        print(json.dumps(calibration["baseline_frozen_mobilenetv3_small"], indent=2))
        print(json.dumps(calibration["image_quality_stats"], indent=2))


if __name__ == "__main__":
    main()
