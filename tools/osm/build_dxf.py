"""Dung DXF tu snapshot OSM cho demo cadgit (P4-03, D38).

KHONG goi mang: chi doc snapshot JSON da commit trong `data/osm/`.

- Chieu sang UTM 48N (EPSG:32648, `always_xy=True`), tru mot goc co dinh
  (ORIGIN_EASTING/NORTHING, ghi trong code va `data/SOURCES.md`) de toa do
  ban ve nho, don vi `m` (`$INSUNITS = 6`), lam tron 6 chu so thap phan.
- Building -> LWPOLYLINE dong tren layer `NHA`; highway -> LWPOLYLINE mo
  tren layer `DUONG`. Dung LWPOLYLINE: netDxf doc duoc thanh `Polyline2D`
  (kieu spec `LWPolyline`) va ghi lai nguyen dang (da kiem: POLYLINE 2D thi
  bi netDxf doi thanh LWPOLYLINE khi ghi, kich hoat `lossy_write`).
- Moi entity co XData ung dung `CADGIT` dung dinh dang `DxfConvert` doc duoc
  (mot nhom `1000` chua `oid`). `oid` TAT DINH tu id OSM: SHA-256 cua chuoi
  `osm/way/<id>`, ghep 16 byte dau thanh UUID roi dat bit phien ban 4 va
  bien the `10`, de cung mot toa nha giu `oid` qua ba nam.
- Khong ghi diem dong bo (layer `0` khong co XData `CADGIT`).
- DXF R2007 (AC1021). Dung hai lan ra cung SHA-256 (can `PYTHONHASHSEED=0`):
  bat co `ezdxf.options.write_fixed_meta_data_for_testing` de cac bien thoi
  gian `$TD*`, GUID va dau ezdxf co dinh (khong lay gio hien tai); thu tu
  entity on dinh theo (layer, oid).
- Cat bo object mau cua ezdxf ma netDxf khong bao toan (`purge_netdxf_drops`,
  xem ham): MATERIAL, MLEADERSTYLE, ACDBDICTIONARYWDFLT, ACDBPLACEHOLDER,
  DICTIONARYVAR va hai DICTIONARY chua chung. Khong co buoc nay,
  `DxfWorkingTree` bao `lossy_write` ngay lan ghi dau tien (ghi diem dong
  bo). Chi xoa object mau trong OBJECTS/TABLES/HEADER, khong dong vao
  ENTITIES; thu tu entity va XData `oid` giu nguyen.
"""

import argparse
import hashlib
import json
import sys
import uuid

ORIGIN_EASTING = 580000.0
ORIGIN_NORTHING = 2320000.0

LAYER_BUILDING = "NHA"
LAYER_HIGHWAY = "DUONG"

APPID = "CADGIT"


def oid_for_way(way_id: int) -> str:
    """UUID v4 tat dinh tu id OSM (16 byte dau cua SHA-256 `osm/way/<id>`)."""
    digest = hashlib.sha256(f"osm/way/{way_id}".encode("utf-8")).digest()
    raw = bytearray(digest[:16])
    raw[6] = (raw[6] & 0x0F) | 0x40
    raw[8] = (raw[8] & 0x3F) | 0x80
    return str(uuid.UUID(bytes=bytes(raw)))


def load_snapshot(path: str) -> list:
    with open(path, encoding="utf-8") as handle:
        data = json.load(handle)
    return data.get("elements", [])


def project(transformer, lon: float, lat: float) -> tuple[float, float]:
    east, north = transformer.transform(lon, lat)
    return (round(east - ORIGIN_EASTING, 6), round(north - ORIGIN_NORTHING, 6))


def build(snapshot_path: str, dxf_path: str, purge: bool = True) -> dict:
    import ezdxf
    from pyproj import Transformer

    # Dau ra tat dinh theo tung byte: khong lay gio hien tai cho $TD*,
    # GUID hay dau ezdxf (co che danh cho test cua ezdxf).
    ezdxf.options.write_fixed_meta_data_for_testing = True

    elements = load_snapshot(snapshot_path)
    transformer = Transformer.from_crs("EPSG:4326", "EPSG:32648", always_xy=True)

    doc = ezdxf.new("R2007")
    doc.header["$INSUNITS"] = 6
    if APPID not in doc.appids:
        doc.appids.add(APPID)
    for layer_name in (LAYER_BUILDING, LAYER_HIGHWAY):
        if layer_name not in doc.layers:
            doc.layers.add(layer_name)
    msp = doc.modelspace()

    # Thu thap truoc, sap on dinh theo (layer, oid) de file tat dinh.
    pending: list[tuple[str, str, list, bool, int]] = []
    skipped = 0
    for el in elements:
        if el.get("type") != "way":
            continue
        way_id = int(el.get("id", 0))
        tags = el.get("tags", {})
        geometry = el.get("geometry") or []
        pts = [(g["lon"], g["lat"]) for g in geometry if "lon" in g and "lat" in g]
        if len(pts) < 2:
            skipped += 1
            continue
        if "building" in tags:
            layer, closed = LAYER_BUILDING, True
        elif "highway" in tags:
            layer, closed = LAYER_HIGHWAY, False
        else:
            skipped += 1
            continue
        xy = [project(transformer, lon, lat) for lon, lat in pts]
        # Bo diem trung lap lien tiep (gi hinh hoc, khong bia).
        dedup = [xy[0]]
        for pt in xy[1:]:
            if pt != dedup[-1]:
                dedup.append(pt)
        if len(dedup) < 2:
            skipped += 1
            continue
        if closed and len(dedup) > 2 and dedup[0] == dedup[-1]:
            dedup.pop()
        if len(dedup) < 2:
            skipped += 1
            continue
        pending.append((layer, oid_for_way(way_id), dedup, closed, way_id))
    pending.sort(key=lambda item: (item[0], item[1]))

    for layer, oid, xy, closed, _way_id in pending:
        polyline = msp.add_lwpolyline(xy, close=closed)
        polyline.dxf.layer = layer
        polyline.set_xdata(APPID, [(1000, oid)])

    doc.saveas(dxf_path)
    if purge:
        purged = purge_netdxf_drops(dxf_path)
    else:
        purged = {"dropped_objects": 0, "removed_entries": 0, "repointed_plotstyle": 0}
    counts = {
        "building": sum(1 for item in pending if item[0] == LAYER_BUILDING),
        "highway": sum(1 for item in pending if item[0] == LAYER_HIGHWAY),
    }
    return {
        "ways": len([el for el in elements if el.get("type") == "way"]),
        "entities": len(pending),
        "skipped": skipped,
        "counts": counts,
        "purge": purge,
    }


def purge_netdxf_drops(dxf_path: str, keep: frozenset = frozenset()) -> dict:
    """Cat bo object mau cua ezdxf ma netDxf khong bao toan khi ghi lai.

    `DxfWorkingTree` dem so luong tung loai (ma nhom `0`) trong ENTITIES /
    BLOCKS / OBJECTS truoc va sau khi ghi; loai nao giam ma khong phai do
    xoa co chu dich thi bao `lossy_write` (D37). File do ezdxf tao co san
    MATERIAL, MLEADERSTYLE, ACDBDICTIONARYWDFLT, ACDBPLACEHOLDER,
    DICTIONARYVAR va hai DICTIONARY chua chung ma netDxf bo khi ghi, nen lan
    ghi dau tien (diem dong bo) da kich hoat rao nay. Ham nay xoa cac object
    do o muc van ban (bytes, giu nguyen CRLF), kem cac tham chieu toi chung:
    muc trong DICTIONARY cha, nhom `390` trong bang LAYER (dua ve `0` giong
    file do netDxf tu ghi, khong xoa han vi AutoCAD bat buoc phai nhan duoc
    PlotStyleName o bang LAYER), bien `$CMATERIAL`
    (xoa ca cap, giong file do netDxf tu ghi). Khong dong vao ENTITIES. Ket
    qua van mo duoc bang ezdxf, netDxf va AutoCAD (kiem bang test).

    `keep` la tap ten nhom de GIU LAI (chi dung khi tim loi tuong thich,
    ban chinh thuc luon purge het): "material", "mleader", "wdflt",
    "placeholder", "vars".
    """
    with open(dxf_path, "rb") as handle:
        raw = handle.read()
    if not raw.endswith(b"\r\n"):
        raise ValueError("file DXF khong ket thuc bang CRLF")
    content = raw[: -len(b"\r\n")]
    rows = content.split(b"\r\n")
    if len(rows) % 2 != 0:
        raise ValueError("file DXF co so dong le")
    pairs = [(rows[i].strip(), rows[i + 1]) for i in range(0, len(rows), 2)]

    type_group = {
        b"MATERIAL": "material",
        b"MLEADERSTYLE": "mleader",
        b"ACDBDICTIONARYWDFLT": "wdflt",
        b"ACDBPLACEHOLDER": "placeholder",
        b"DICTIONARYVAR": "vars",
    }
    # Muc trong rootdict troi toi DICTIONARY chua rieng cac object tren thi
    # bo ca DICTIONARY do (giu rootdict va EZDXF_META: netDxf bao toan chung,
    # chi bo noi dung VAR ben trong).
    dict_group = {b"ACAD_MATERIAL": "material", b"ACAD_MLEADERSTYLE": "mleader"}

    section = None
    bounds: dict[bytes, tuple[int, int]] = {}
    for i, (code, val) in enumerate(pairs):
        if (code, val) == (b"0", b"SECTION"):
            section = None
        elif code == b"2" and section is None and val in (
            b"HEADER", b"TABLES", b"BLOCKS", b"ENTITIES", b"OBJECTS",
        ):
            section = val
            bounds[val] = (i, i)
        elif (code, val) == (b"0", b"ENDSEC") and section is not None:
            start, _ = bounds[section]
            bounds[section] = (start, i)
            section = None
    if b"OBJECTS" not in bounds:
        raise ValueError("file DXF thieu muc OBJECTS")

    obj_start, obj_end = bounds[b"OBJECTS"]

    # Tach object trong OBJECTS: moi object bat dau o cap (0, <kieu>),
    # ket thuc o cap (0, ...) tiep theo (ma nhom 0 khong bao gio nam trong
    # mot object).
    starts: list[int] = []
    for i in range(obj_start, obj_end + 1):
        code, val = pairs[i]
        if code == b"0" and val not in (b"SECTION", b"ENDSEC"):
            starts.append(i)
    parsed: list[list] = []
    for pos, start in enumerate(starts):
        # end KHONG bao gom cap (0, ENDSEC) o obj_end.
        end = starts[pos + 1] if pos + 1 < len(starts) else obj_end
        otype = pairs[start][1]
        handle = None
        for j in range(start + 1, min(end, start + 6)):
            if pairs[j][0] == b"5":
                handle = pairs[j][1]
                break
        parsed.append([start, end, otype, handle])

    drop_handles: set[bytes] = set()
    drop_ranges: list[tuple[int, int]] = []
    # Luot 1: object theo kieu, va tim DICTIONARY chua rieng qua muc rootdict.
    container_targets: set[bytes] = set()
    for start, end, otype, handle in parsed:
        if otype == b"DICTIONARY":
            pending: bytes | None = None
            for j in range(start, end):
                code, val = pairs[j]
                if code == b"3":
                    pending = val
                elif code in (b"350", b"360") and pending is not None:
                    if pending in dict_group and dict_group[pending] not in keep:
                        container_targets.add(val)
                    pending = None
                elif code not in (b"3", b"350", b"360"):
                    pending = None
    for start, end, otype, handle in parsed:
        if handle is None:
            continue
        group = type_group.get(otype)
        if group is not None and group not in keep:
            drop_handles.add(handle)
            drop_ranges.append((start, end))
        elif handle in container_targets:
            drop_handles.add(handle)
            drop_ranges.append((start, end))

    def in_dropped(i: int) -> bool:
        return any(s <= i < e for (s, e) in drop_ranges)

    kept: list[tuple[bytes, bytes]] = []
    removed_entries = 0
    repointed_plotstyle = 0
    pending_name: bytes | None = None
    skip_next = False
    for i, (code, val) in enumerate(pairs):
        if skip_next:
            skip_next = False
            continue
        if in_dropped(i):
            continue
        # Muc (3, ten) + (350/360, handle) trong DICTIONARY troi toi object
        # da xoa thi bo ca cap.
        if code == b"3":
            pending_name = val
            kept.append((code, val))
            continue
        if code in (b"350", b"360") and pending_name is not None:
            if val in drop_handles:
                kept.pop()
                removed_entries += 1
                pending_name = None
                continue
            pending_name = None
            kept.append((code, val))
            continue
        if code not in (b"3", b"350", b"360"):
            pending_name = None
        # Nhom 390 trong bang LAYER troi toi plotstyle da xoa thi dua ve 0
        # (null handle), giong file do netDxf tu ghi. Khong duoc xoa han cap
        # 390: AutoCAD bao "Did not receive PlotStyleName" o bang LAYER roi
        # loai ca ban ve (da kiem bang accoreconsole).
        if code == b"390" and val in drop_handles:
            kept.append((code, b"0"))
            continue
        # $CMATERIAL troi toi material da xoa thi bo ca cap bien (file do
        # netDxf tu ghi khong co bien nay).
        if code == b"9" and val == b"$CMATERIAL":
            next_code, next_val = pairs[i + 1]
            if next_val in drop_handles:
                skip_next = True
                continue
            kept.append((code, val))
            kept.append((next_code, next_val))
            skip_next = True
            continue
        kept.append((code, val))

    out_rows: list[bytes] = []
    for code, val in kept:
        out_rows.append(code)
        out_rows.append(val)
    with open(dxf_path, "wb") as handle:
        handle.write(b"\r\n".join(out_rows) + b"\r\n")
    return {
        "dropped_objects": len(drop_ranges),
        "removed_entries": removed_entries,
        "repointed_plotstyle": repointed_plotstyle,
    }


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description="Dung DXF tu snapshot OSM.")
    parser.add_argument("snapshot", help="duong dan snapshot JSON")
    parser.add_argument("dxf", help="duong dan DXF se ghi")
    args = parser.parse_args(argv)
    stats = build(args.snapshot, args.dxf)
    print(
        f"{args.dxf}: {stats['entities']} entity "
        f"(nha={stats['counts']['building']}, duong={stats['counts']['highway']}), "
        f"bo {stats['skipped']} way thieu hinh hoc / khong du 2 diem"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
