"""Dua phien ban moi vao working copy DXF ma van giu diem dong bo (P4-03).

Dung trong `scripts/seed-demo.ps1` de dua phien ban moi (2023, 2025) vao
working copy DXF. Cach lam: DUNG LAI file tu snapshot (`build_dxf`), roi
phuc hoi diem dong bo `sync:<hash>` trong XData `CADGIT` cua layer `0`
(D37). Khong sua entity tai cho tren file do netDxf da ghi.

Ly do (da kiem bang accoreconsole + netDxf that): file do ezdxf tao
(`build_dxf`) duoc netDxf ghi lai nguyen ven (`lossy_write` khong kich
hoat) va AutoCAD mo duoc. Nhung ezdxf luu lai file do netDxf da ghi se
doi hinh dang cac DICTIONARY rong cua netDxf, khien lan ghi netDxf ke
tiep mat 6 DICTIONARY (`OBJECTS/DICTIONARY mat 6`). Vi vay khong bao gio
dung ezdxf luu de len file netDxf-shaped; luon dung lai tu snapshot.

Che do `--only-oid`: sau khi dung lai tu snapshot `--base`, thay hinh hoc
cua cac oid chi dinh bang phien ban trong `--source-dxf` (dung cho tinh
huong xung dot: hai nhanh moi ben dua vao mot phien ban that cua cung mot
toa nha). Moi toa do deu lay tu snapshot, khong bia.

Chi dung API cong khai: file DXF (ezdxf) + CLI cadgit o buoc sau; khong
doi loi hay dac ta.
"""

import argparse
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__))))
from build_dxf import APPID, build as build_fresh, purge_netdxf_drops  # noqa: E402


def read_sync(doc) -> str | None:
    try:
        layer0 = doc.layers.get("0")
    except Exception:
        return None
    if layer0.xdata is None or APPID not in layer0.xdata:
        return None
    for tag in layer0.get_xdata(APPID):
        if tag.code == 1000 and str(tag.value).startswith("sync:"):
            return str(tag.value)[len("sync:"):]
    return None


def read_oid(entity) -> str | None:
    if entity.xdata is None or APPID not in entity.xdata:
        return None
    for tag in entity.get_xdata(APPID):
        if tag.code == 1000:
            return str(tag.value)
    return None


def replace_oids(working_doc, source_path: str, oids: list[str]) -> dict:
    import ezdxf

    source = ezdxf.readfile(source_path)
    src_geom = {}
    for entity in source.modelspace():
        if entity.dxftype() != "LWPOLYLINE":
            continue
        oid = read_oid(entity)
        if oid is not None:
            src_geom[oid] = (
                str(entity.dxf.layer),
                bool(entity.closed),
                [(p[0], p[1]) for p in entity.get_points(format="xy")],
            )
    missing_src = sorted(o for o in oids if o not in src_geom)
    if missing_src:
        raise ValueError(f"oid khong co trong DXF dich: {missing_src}")

    stats = {"replaced": 0, "unchanged": 0}
    wanted = set(oids)
    found: set[str] = set()
    for entity in working_doc.modelspace():
        if entity.dxftype() != "LWPOLYLINE":
            continue
        oid = read_oid(entity)
        if oid not in wanted:
            continue
        found.add(oid)
        layer, closed, points = src_geom[oid]
        current = (
            str(entity.dxf.layer),
            bool(entity.closed),
            [(round(p[0], 6), round(p[1], 6)) for p in entity.get_points(format="xy")],
        )
        wanted_geom = (layer, closed, [(round(x, 6), round(y, 6)) for x, y in points])
        if current == wanted_geom:
            stats["unchanged"] += 1
            continue
        entity.dxf.layer = layer
        entity.set_points(points, format="xy")
        entity.closed = closed
        stats["replaced"] += 1
    missing_working = sorted(o for o in wanted if o not in found)
    if missing_working:
        raise ValueError(f"oid khong co trong ban dung lai: {missing_working}")
    return stats


def update_working(working_path: str, snapshot_path: str,
                   source_dxf: str | None, only_oids: list[str],
                   force_sync: str | None = None) -> dict:
    import ezdxf

    # Kiem tra oid truoc khi dung lai (khong de mat working copy neu sai).
    if only_oids:
        if not source_dxf:
            raise ValueError("thieu --source-dxf cho --only-oid")
        src_check = ezdxf.readfile(source_dxf)
        src_oids = set()
        for entity in src_check.modelspace():
            oid = read_oid(entity)
            if oid is not None:
                src_oids.add(oid)
        missing_src = sorted(o for o in only_oids if o not in src_oids)
        if missing_src:
            raise ValueError(f"oid khong co trong DXF dich: {missing_src}")

    sync: str | None = force_sync
    if sync is None and os.path.exists(working_path):
        sync = read_sync(ezdxf.readfile(working_path))

    build_fresh(snapshot_path, working_path)
    doc = ezdxf.readfile(working_path)

    stats: dict = {"sync": sync if sync is not None else "(khong co)"}
    if only_oids:
        if not source_dxf:
            raise ValueError("thieu --source-dxf cho --only-oid")
        stats.update(replace_oids(doc, source_dxf, only_oids))

    if sync is not None:
        doc.layers.get("0").set_xdata(APPID, [(1000, "sync:" + sync)])
    doc.saveas(working_path)
    stats["purge"] = purge_netdxf_drops(working_path)
    return stats


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description="Dua phien ban moi vao working copy DXF.")
    parser.add_argument("working", help="working copy DXF (dung lai tu snapshot)")
    parser.add_argument("snapshot", help="snapshot JSON de dung lai")
    parser.add_argument("--source-dxf", default="",
                        help="DXF dich cho --only-oid (do build_dxf.py dung)")
    parser.add_argument("--only-oid", action="append", default=[],
                        help="chi thay hinh hoc cac oid nay (lap lai duoc)")
    parser.add_argument("--sync", default="",
                        help="ep diem dong bo (mac dinh: giu diem hien co)")
    args = parser.parse_args(argv)
    stats = update_working(args.working, args.snapshot,
                           args.source_dxf or None, args.only_oid,
                           args.sync or None)
    print(f"{args.working}: sync={stats['sync']}, "
          f"thay {stats.get('replaced', 'toan bo')}, purge={stats['purge']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
