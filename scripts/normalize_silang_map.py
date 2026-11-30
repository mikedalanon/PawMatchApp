"""Normalize the downloaded Silang, Cavite 64-barangay GeoJSON for PawMatchWeb."""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RAW_PATH = ROOT / "scripts" / "raw_silang.json"
OUT_PATH = ROOT / "static" / "data" / "silang_barangays.geojson"

POBLACION_RENAMES = {
    "Barangay I": "Barangay I (Poblacion)",
    "Barangay II": "Barangay II (Poblacion)",
    "Barangay III": "Barangay III (Poblacion)",
    "Barangay IV": "Barangay IV (Poblacion)",
    "Barangay V": "Barangay V (Poblacion)",
}


def ring_centroid(ring: list[list[float]]) -> tuple[float, float]:
    xs = [pt[0] for pt in ring]
    ys = [pt[1] for pt in ring]
    return sum(xs) / len(xs), sum(ys) / len(ys)


def feature_centroid(geometry: dict) -> tuple[float, float]:
    if geometry["type"] == "Polygon":
        return ring_centroid(geometry["coordinates"][0])
    if geometry["type"] == "MultiPolygon":
        largest = max(geometry["coordinates"], key=lambda poly: len(poly[0]))
        return ring_centroid(largest[0])
    raise ValueError(f"Unsupported geometry type: {geometry['type']}")


def classify_zone(name: str, lon: float, lat: float, center_lon: float, center_lat: float) -> str:
    if "(Poblacion)" in name:
        return "Poblacion"
    d_lon = lon - center_lon
    d_lat = lat - center_lat
    if abs(d_lon) < 0.025 and abs(d_lat) < 0.025:
        return "Central"
    if abs(d_lat) >= abs(d_lon):
        return "North" if d_lat > 0 else "South"
    return "East" if d_lon > 0 else "West"


def main() -> None:
    raw = json.loads(RAW_PATH.read_text(encoding="utf-8"))
    centroids = [feature_centroid(feat["geometry"]) for feat in raw["features"]]

    center_lon = sum(c[0] for c in centroids) / len(centroids)
    center_lat = sum(c[1] for c in centroids) / len(centroids)

    normalized_features = []
    for feat, (lon, lat) in zip(raw["features"], centroids):
        props = feat["properties"]
        raw_name = props["adm4_en"].strip()
        name = POBLACION_RENAMES.get(raw_name, raw_name)
        psgc = str(props["adm4_psgc"])
        zone = classify_zone(name, lon, lat, center_lon, center_lat)
        normalized_features.append(
            {
                "type": "Feature",
                "properties": {
                    "id": psgc,
                    "name": name,
                    "psgc": psgc,
                    "zone": zone,
                    "centroid": [round(lon, 6), round(lat, 6)],
                },
                "geometry": feat["geometry"],
            }
        )

    normalized_features.sort(key=lambda f: f["properties"]["name"])
    out_gj = {
        "type": "FeatureCollection",
        "metadata": {
            "municipality": "Silang, Cavite",
            "psgc": "0402118000",
            "barangay_count": len(normalized_features),
            "source": "faeldon/philippines-json-maps (2023 PSGC medres)",
        },
        "features": normalized_features,
    }
    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(json.dumps(out_gj, separators=(",", ":")), encoding="utf-8")
    print(f"Wrote {len(normalized_features)} barangays to {OUT_PATH}")


if __name__ == "__main__":
    main()
