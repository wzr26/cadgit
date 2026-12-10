"""Dung working tree JSON (`cadgit-wt/1`) cho kho chung `mo-than-a/du-an` (P7-07, D48).

KHONG goi mang: doc snapshot OSM da commit trong `data/osm/`, dung lai phep
chieu UTM 48N, goc toa do va ham `oid_for_way` cua `build_dxf.py`.

Moi doi mot layer trong CUNG mot kho:
- `--prefix HIEN_TRANG` (team tham-do):  HIEN_TRANG_NHA, HIEN_TRANG_DUONG
- `--prefix THIET_KE`   (team thiet-ke):  THIET_KE_NHA,   THIET_KE_DUONG

DU LIEU DEMO, khong phai ho so thiet ke that: hinh hoc deu la OSM that
(ODbL, xem data/SOURCES.md); cach gan nhan "hien trang" (snapshot 2020) va
"thiet ke" (snapshot 2025) la gia lap cho demo. `--salt` them vao chuoi bam
de oid cua hai layer khong trung nhau khi cung mot way OSM xuat hien o ca hai.
"""

import argparse
import hashlib
import json
import sys
import uuid

from build_dxf import ORIGIN_EASTING, ORIGIN_NORTHING, load_snapshot, project

PROPS = {"color": "bylayer", "linetype": "bylayer", "lineweight": "bylayer"}
LAYER_PROPS = {"color": "aci:7", "linetype": "continuous", "lineweight": "default"}


def oid_for(way_id: int, salt: str) -> str:
    """UUID v4 tat dinh: SHA-256 cua `osm/way/<id>[/salt]`."""
    text = f"osm/way/{way_id}" + (f"/{salt}" if salt else "")
    raw = bytearray(hashlib.sha256(text.encode("utf-8")).digest()[:16])
    raw[6] = (raw[6] & 0x0F) | 0x40
    raw[8] = (raw[8] & 0x3F) | 0x80
    return str(uuid.UUID(bytes=bytes(raw)))


def build(snapshot_path: str, prefix: str, salt: str, only: str) -> dict:
    from pyproj import Transformer

    transformer = Transformer.from_crs("EPSG:4326", "EPSG:32648", always_xy=True)
    layers = {}
    entities = []
    seen = set()
    for el in load_snapshot(snapshot_path):
        if el.get("type") != "way":
            continue
        tags = el.get("tags", {})
        if "building" in tags:
            suffix, closed = "NHA", True
        elif "highway" in tags:
            suffix, closed = "DUONG", False
        else:
            continue
        if only and suffix != only:
            continue
        pts = [(g["lon"], g["lat"]) for g in el.get("geometry") or [] if "lon" in g and "lat" in g]
        xy = [project(transformer, lon, lat) for lon, lat in pts]
        dedup = [xy[0]] if xy else []
        for pt in xy[1:]:
            if pt != dedup[-1]:
                dedup.append(pt)
        if closed and len(dedup) > 2 and dedup[0] == dedup[-1]:
            dedup.pop()
        if len(dedup) < 2:
            continue
        way_id = int(el["id"])
        oid = oid_for(way_id, salt)
        if oid in seen:
            continue
        seen.add(oid)
        layer = f"{prefix}_{suffix}"
        layers[layer] = {"name": layer, "props": LAYER_PROPS}
        geom = {"vertices": [[x, y, 0.0, 0.0, 0.0] for x, y in dedup]}
        if closed:
            geom["closed"] = True
        entities.append(
            {
                "handle": format(len(entities) + 1, "X"),
                "layer": layer,
                "type": "LWPolyline",
                "geom": geom,
                "props": PROPS,
                "xdata": {"oid": oid},
            }
        )
    entities.sort(key=lambda e: (e["layer"], e["xdata"]["oid"]))
    return {
        "format": "cadgit-wt/1",
        "units": "m",
        "syncCommit": None,
        "layers": layers,
        "entities": entities,
        "origin": [ORIGIN_EASTING, ORIGIN_NORTHING],
    }


def main(argv: list) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("snapshot")
    parser.add_argument("out")
    parser.add_argument("--prefix", required=True, choices=["HIEN_TRANG", "THIET_KE"])
    parser.add_argument("--salt", default="")
    parser.add_argument("--only", default="", choices=["", "NHA", "DUONG"])
    parser.add_argument("--merge", default="", help="working tree co san: giu layer khac, thay cac layer co trong ban moi")
    args = parser.parse_args(argv)
    doc = build(args.snapshot, args.prefix, args.salt, args.only)
    doc.pop("origin")
    if args.merge:
        with open(args.merge, encoding="utf-8") as handle:
            base = json.load(handle)
        keep = [e for e in base["entities"] if e["layer"] not in doc["layers"]]
        base["layers"].update(doc["layers"])
        taken = {int(e["handle"], 16) for e in keep}
        top = max(taken) if taken else 0
        for index, entity in enumerate(doc["entities"], start=1):
            entity["handle"] = format(top + index, "X")
        base["entities"] = keep + doc["entities"]
        doc = base
    with open(args.out, "w", encoding="utf-8", newline="\n") as handle:
        json.dump(doc, handle, ensure_ascii=False, separators=(",", ":"), sort_keys=True)
        handle.write("\n")
    counts = {}
    for entity in doc["entities"]:
        counts[entity["layer"]] = counts.get(entity["layer"], 0) + 1
    print(json.dumps(counts, sort_keys=True))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
