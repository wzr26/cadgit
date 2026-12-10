"""Test cho tools/osm (P4-03): snapshot that, DXF tat dinh, mo duoc bang CLI.

Chay (can PYTHONHASHSEED=0 de dung DXF tat dinh theo byte):
  set PYTHONHASHSEED=0; ..\\..\\.venv\\Scripts\\python -m pytest tools\\osm\\tests -q
Mang: KHONG goi mang (chi doc snapshot da commit trong data/osm/).
"""
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys

import pytest

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
OSM_DIR = os.path.join(ROOT, "data", "osm")
SNAPSHOTS = ["hust-2020.json", "hust-2023.json", "hust-2025.json"]

sys.path.insert(0, os.path.join(ROOT, "tools", "osm"))
import build_dxf


def snapshot_ways(name):
    with open(os.path.join(OSM_DIR, name), encoding="utf-8") as handle:
        return json.load(handle)["elements"]


def raw_type_counts(path):
    raw = open(path, "rb").read().decode("utf-8", errors="replace")
    lines = raw.splitlines()
    types = [lines[i + 1].strip() for i in range(len(lines) - 1) if lines[i].strip() == "0"]
    counts = {}
    for t in types:
        counts[t] = counts.get(t, 0) + 1
    return counts


@pytest.fixture(scope="session")
def dxf_dir(tmp_path_factory):
    out = tmp_path_factory.mktemp("dxf")
    env = dict(os.environ, PYTHONHASHSEED="0")
    for snap in SNAPSHOTS:
        first = str(out / (snap + ".a.dxf"))
        second = str(out / (snap + ".b.dxf"))
        for target in (first, second):
            proc = subprocess.run(
                [sys.executable, os.path.join(ROOT, "tools", "osm", "build_dxf.py"),
                 os.path.join(OSM_DIR, snap), target],
                capture_output=True, text=True, env=env, cwd=ROOT,
            )
            assert proc.returncode == 0, f"build {snap} loi: {proc.stderr[-2000:]}"
    return out


def test_snapshot_hien_dien_va_tang_dan():
    counts = {}
    for snap in SNAPSHOTS:
        ways = snapshot_ways(snap)
        assert len(ways) > 0, f"{snap} rong"
        kinds = {el.get("tags", {}).get("building") is not None for el in ways}
        counts[snap] = len(ways)
    assert counts["hust-2023.json"] > counts["hust-2020.json"]
    assert counts["hust-2025.json"] > counts["hust-2023.json"]


def test_manifest_khop_sha256():
    manifest = json.load(open(os.path.join(OSM_DIR, "manifest.json"), encoding="utf-8"))
    assert len(manifest["snapshots"]) == 3
    for entry in manifest["snapshots"]:
        path = os.path.join(OSM_DIR, entry["file"])
        assert os.path.getsize(path) <= 2 * 1024 * 1024
        digest = hashlib.sha256(open(path, "rb").read()).hexdigest()
        assert digest == entry["sha256"], f"SHA-256 lech: {entry['file']}"
        assert entry["total_ways"] > 0


def test_oid_dung_dang_uuid_v4_va_tat_dinh():
    pattern = re.compile(
        r"^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$")
    oid = build_dxf.oid_for_way(36732335)
    assert pattern.match(oid), f"oid sai dang: {oid}"
    assert build_dxf.oid_for_way(36732335) == oid
    assert build_dxf.oid_for_way(36732334) != oid


def test_dung_hai_lan_cung_sha256(dxf_dir):
    for snap in SNAPSHOTS:
        first = open(str(dxf_dir / (snap + ".a.dxf")), "rb").read()
        second = open(str(dxf_dir / (snap + ".b.dxf")), "rb").read()
        assert hashlib.sha256(first).hexdigest() == hashlib.sha256(second).hexdigest()


def test_so_entity_bang_so_way(dxf_dir):
    import ezdxf

    for snap in SNAPSHOTS:
        ways = [el for el in snapshot_ways(snap) if el.get("type") == "way"]
        doc = ezdxf.readfile(str(dxf_dir / (snap + ".a.dxf")))
        entities = list(doc.modelspace())
        assert len(entities) == len(ways), f"{snap}: {len(entities)} != {len(ways)}"
        assert all(e.dxftype() == "LWPOLYLINE" for e in entities)
        auditor = doc.audit()
        assert len(auditor.errors) == 0, f"{snap}: {auditor.errors[:3]}"


def test_khong_con_object_mau_netdxf_bo(dxf_dir):
    for snap in SNAPSHOTS:
        counts = raw_type_counts(str(dxf_dir / (snap + ".a.dxf")))
        for dropped in ("MATERIAL", "MLEADERSTYLE", "ACDBDICTIONARYWDFLT",
                        "ACDBPLACEHOLDER", "DICTIONARYVAR"):
            assert counts.get(dropped, 0) == 0, f"{snap} con {dropped}"


def test_don_vi_met_va_layer(dxf_dir):
    import ezdxf

    doc = ezdxf.readfile(str(dxf_dir / (SNAPSHOTS[0] + ".a.dxf")))
    assert doc.header["$INSUNITS"] == 6
    layers = {e.dxf.layer for e in doc.modelspace()}
    assert layers <= {"NHA", "DUONG"}, layers
