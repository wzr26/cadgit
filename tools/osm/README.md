# tools/osm — snapshot OSM và dựng DXF demo (P4-03)

Dựng repo demo bằng dữ liệu **thật** (OpenStreetMap, khu Đại học Bách khoa
Hà Nội). Chỉ bước tải gọi mạng; dựng demo không gọi mạng.

## Luồng

1. `fetch.py data/osm` — tải **một lần** 3 snapshot lịch sử
   (2020-06-01, 2023-06-01, 2025-06-01) từ Overpass API bằng cài đặt
   `[date:"…"]`, khung HUST `21.000,105.840,21.010,105.852`
   (nam, tây, bắc, đông). Lấy `way["building"]` + `way["highway"]` kèm hình
   học (`out geom;`). Ghi `data/osm/hust-<năm>.json` (sắp ổn định theo
   kiểu rồi id) và `data/osm/manifest.json` (endpoint, câu truy vấn, ngày
   snapshot, thời điểm tải, số way mỗi loại, SHA-256 từng tệp). Có
   `User-Agent` riêng, timeout, thử lại có giãn cách khi `429`/`502`/`504`
   (tối đa 5 lần), endpoint dự phòng `overpass.kumi.systems`.
2. `build_dxf.py <snapshot> <ra.dxf>` — đọc snapshot, chiếu sang UTM 48N
   (EPSG:32648, `always_xy=True`), trừ gốc cố định
   (`ORIGIN_EASTING = 580000.0`, `ORIGIN_NORTHING = 2320000.0`) để tọa độ
   bản vẽ nhỏ, đơn vị `m` (`$INSUNITS = 6`), làm tròn 6 chữ số thập phân.
   Building thành LWPOLYLINE đóng (layer `NHA`), highway thành LWPOLYLINE
   mở (layer `DUONG`). Mỗi entity có XData `CADGIT` (một nhóm `1000` chứa
   `oid`), `oid` tất định từ id OSM (SHA-256 của `osm/way/<id>`, 16 byte
   đầu gắn bit UUID v4) để cùng một tòa nhà giữ `oid` qua ba năm. Không ghi
   điểm đồng bộ. DXF R2007.
3. `update_working.py <working.dxf> <snapshot>` — dựng lại working copy từ
   snapshot rồi phục hồi điểm đồng bộ layer `0` (đọc trước khi dựng lại).
   `--only-oid` + `--source-dxf`: thay hình học đúng các oid đó bằng phiên
   bản trong DXF đích (tình huống xung đột). Mọi tọa độ đều từ snapshot.
4. `scripts/seed-demo.ps1` — dựng repo demo (xem TESTING.md).

## Tái lập được theo byte

`build_dxf.py` chạy hai lần ra cùng SHA-256 khi có `PYTHONHASHSEED=0`
(bắt buộc: thứ tự mục CLASS của mẫu ezdxf phụ thuộc hạt băm của Python)
và cờ `ezdxf.options.write_fixed_meta_data_for_testing` (đóng băng `$TD*`,
GUID, dấu ezdxf). Thực thể được sắp theo (layer, oid) trước khi ghi.

## Vì sao phải cắt object mẫu (`purge_netdxf_drops`)

File do ezdxf tạo có sẵn MATERIAL, MLEADERSTYLE, ACDBDICTIONARYWDFLT,
ACDBPLACEHOLDER, DICTIONARYVAR và hai DICTIONARY chứa chúng; netDxf
(`DxfWorkingTree`, `CadGit.Dxf`) không ghi lại các loại này nên rào
`lossy_write` (D37) nổ ngay lần ghi đầu tiên. `purge_netdxf_drops` xóa các
object mẫu ở mức văn bản (giữ CRLF), kèm tham chiếu tới chúng: mục trong
DICTIONARY cha, nhóm `390` của LAYER (đưa về `0` giống file netDxf tự ghi —
**không được xóa hẳn**: AutoCAD báo `Did not receive PlotStyleName` rồi
loại cả bản vẽ, đã kiểm bằng `accoreconsole.exe`), biến `$CMATERIAL` (xóa
cả cặp). Không động vào ENTITIES. Đã kiểm: mở + `DXFOUT` bằng AutoCAD 2024
thật, 407/407 `oid` còn nguyên; `cadgit status` sạch sau commit.

Quy tắc kèm theo (đã kiểm, đừng đổi nếu chưa thử lại cả ba phía
ezdxf/netDxf/AutoCAD): entity dùng LWPOLYLINE (netDxf đọc thành `Polyline2D`
và ghi lại nguyên dạng; POLYLINE 2D bị netDxf đổi thành LWPOLYLINE khi ghi).
Không bao giờ dùng ezdxf lưu đè lên file do netDxf đã ghi (làm hỏng hình
dạng 6 DICTIONARY của netDxf) — `update_working.py` luôn dựng lại từ
snapshot thay vì sửa tại chỗ.

## Môi trường

`tools/requirements.txt` (ghim phiên bản), venv ở `tools/.venv`
(`PIP_CACHE_DIR=C:\cadgit-work\pip-cache`). Máy cần Python 3.12. Test:
`PYTHONHASHSEED=0 tools/.venv/Scripts/python -m pytest tools/osm/tests -q`
(không gọi mạng; có một test gọi CLI `cadgit` đã build).
