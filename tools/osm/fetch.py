"""Tai snapshot OSM lich su cho demo cadgit (P4-03, D38).

Chi goi mang o buoc nay (tai MOT LAN, roi commit snapshot vao repo).
Dung demo (`seed-demo.ps1`) va test KHONG goi mang.

Dung Overpass API voi cai dat lich su [date:"..."] de lay du lieu
that trong qua khu (way building + highway, kem hinh hoc `out geom;`).
Co User-Agent rieng, timeout, thu lai co gian cach khi gap 429/502/504
(toi da 5 lan), endpoint du phong overpass.kumi.systems.
"""

import hashlib
import json
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone

USER_AGENT = "cadgit-osm-fetch/1.0"

ENDPOINTS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
]

# Khung HUST (nam, tay, bac, dong), theo task P4-03.
BBOX = (21.000, 105.840, 21.010, 105.852)

SNAPSHOT_DATES = ["2020-06-01", "2023-06-01", "2025-06-01"]

QUERY_TEMPLATE = """[out:json][timeout:180][date:"{date}T00:00:00Z"];
(
  way["building"]({s},{w},{n},{e});
  way["highway"]({s},{w},{n},{e});
);
out geom;
"""

MAX_BYTES = 2 * 1024 * 1024
MAX_ATTEMPTS = 5
RETRYABLE = {429, 502, 503, 504}


def build_query(date: str) -> str:
    s, w, n, e = BBOX
    return QUERY_TEMPLATE.format(date=date, s=s, w=w, n=n, e=e)


def fetch_once(endpoint: str, query: str, timeout: int = 200) -> bytes:
    req = urllib.request.Request(
        endpoint,
        data=query.encode("utf-8"),
        headers={
            "User-Agent": USER_AGENT,
            "Content-Type": "application/x-www-form-urlencoded; charset=utf-8",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def fetch_with_retry(query: str) -> tuple[bytes, str]:
    """Tra ve (body, endpoint_da_dung). Nem RuntimeError khi het luot thu."""
    last_error: Exception | None = None
    for endpoint in ENDPOINTS:
        for attempt in range(1, MAX_ATTEMPTS + 1):
            try:
                body = fetch_once(endpoint, query)
                return body, endpoint
            except urllib.error.HTTPError as ex:
                last_error = ex
                if ex.code not in RETRYABLE:
                    raise RuntimeError(
                        f"Overpass tra loi khong thu lai duoc ({ex.code}): "
                        f"{ex.read()[:300]!r}"
                    )
                wait = min(2 ** attempt, 30)
                print(
                    f"  {endpoint} -> HTTP {ex.code}, doi {wait}s "
                    f"(lan {attempt}/{MAX_ATTEMPTS})",
                    flush=True,
                )
                time.sleep(wait)
            except (urllib.error.URLError, TimeoutError, OSError) as ex:
                last_error = ex
                wait = min(2 ** attempt, 30)
                print(
                    f"  {endpoint} -> loi mang ({ex}), doi {wait}s "
                    f"(lan {attempt}/{MAX_ATTEMPTS})",
                    flush=True,
                )
                time.sleep(wait)
        print(f"  het luot thu voi {endpoint}, chuyen endpoint du phong", flush=True)
    raise RuntimeError(f"Overpass khong tra loi duoc: {last_error}")


def stable_snapshot(payload: bytes) -> dict:
    """Sap xep on dinh theo (kind, id); chi giu way co hinh hoc."""
    data = json.loads(payload.decode("utf-8"))
    elements = data.get("elements", [])
    ways = [el for el in elements if el.get("type") == "way"]
    ways.sort(key=lambda el: (str(el.get("type")), int(el.get("id", 0))))
    return {"elements": ways}


def sha256_file(path: str) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for chunk in iter(lambda: handle.read(65536), b""):
            digest.update(chunk)
    return digest.hexdigest()


def dump_stable(path: str, snapshot: dict) -> None:
    text = json.dumps(snapshot, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    with open(path, "w", encoding="utf-8", newline="\n") as handle:
        handle.write(text + "\n")


def main(out_dir: str) -> int:
    import os

    os.makedirs(out_dir, exist_ok=True)
    fetched_at = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    manifest: dict = {
        "bbox": {"south": BBOX[0], "west": BBOX[1], "north": BBOX[2], "east": BBOX[3]},
        "fetched_at": fetched_at,
        "user_agent": USER_AGENT,
        "snapshots": [],
    }
    for date in SNAPSHOT_DATES:
        query = build_query(date)
        print(f"tai snapshot {date} ...", flush=True)
        body, endpoint = fetch_with_retry(query)
        snapshot = stable_snapshot(body)
        counts = {"building": 0, "highway": 0, "other": 0}
        for el in snapshot["elements"]:
            tags = el.get("tags", {})
            if "building" in tags:
                counts["building"] += 1
            elif "highway" in tags:
                counts["highway"] += 1
            else:
                counts["other"] += 1
        year = date[:4]
        path = os.path.join(out_dir, f"hust-{year}.json")
        dump_stable(path, snapshot)
        size = os.path.getsize(path)
        digest = sha256_file(path)
        print(
            f"  {path}: {len(snapshot['elements'])} way "
            f"(building={counts['building']}, highway={counts['highway']}, "
            f"khac={counts['other']}), {size} byte, sha256={digest[:16]}...",
            flush=True,
        )
        if size > MAX_BYTES:
            print(f"  CANH BAO: vuot {MAX_BYTES} byte, can thu hep khung", flush=True)
        manifest["snapshots"].append(
            {
                "date": date,
                "file": f"hust-{year}.json",
                "endpoint": endpoint,
                "query": query,
                "fetched_at": fetched_at,
                "counts": counts,
                "total_ways": len(snapshot["elements"]),
                "bytes": size,
                "sha256": digest,
            }
        )
        # Gian cach giua cac truy van: Overpass hay ban khi goi lien (PM gap 502).
        if date != SNAPSHOT_DATES[-1]:
            print("  nghi 10s truoc truy van tiep theo ...", flush=True)
            time.sleep(10)
    manifest["endpoints_tried"] = ENDPOINTS
    manifest_path = os.path.join(out_dir, "manifest.json")
    with open(manifest_path, "w", encoding="utf-8", newline="\n") as handle:
        handle.write(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n")
    print(f"xong, manifest: {manifest_path}", flush=True)
    return 0


if __name__ == "__main__":
    out = sys.argv[1] if len(sys.argv) > 1 else "data/osm"
    raise SystemExit(main(out))
