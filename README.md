# cadgit — bản dành cho người kiểm thử

**cadgit** quản lý phiên bản **kiểu Git/GitHub cho bản vẽ AutoCAD**, version ở mức **từng object** (Line, Polyline, Text…), không phải cả file DWG.

- **Kho bản vẽ** (repo) = một bản đồ / một dự án. **Layer** giống thư mục, **object** giống file.
- Commit, branch, push (chỉ fast-forward), pull = fetch + **gộp 3 chiều theo object**, merge, pull request.
- Thành phần: plugin AutoCAD 2021–2024 (lệnh `CG_*`), server Node 24 + PostgreSQL/PostGIS, web kiểu GitHub, CLI `cadgit`.

> Kho này chỉ dùng để **kiểm thử nội bộ**. Không có giấy phép mã nguồn mở: không phân phối lại.
> Việc cần làm của người kiểm thử: xem **[TESTING.md](TESTING.md)**.

## 1. Chuẩn bị máy

| Công cụ | Phiên bản | Dùng cho |
|---|---|---|
| Windows 11 / 10 | xem mục 5 | |
| AutoCAD | **2021–2024** (đã kiểm trên 2024; 2025+ chưa hỗ trợ) | plugin |
| Docker Desktop | bản mới | PostgreSQL/PostGIS, Mailpit, (tùy chọn) server |
| Node.js | **24** | server, web, script seed |
| .NET SDK | **10.0.x** | build plugin, CLI |
| Python | 3.12 | dựng bản vẽ demo từ dữ liệu OpenStreetMap |
| PowerShell | 5.1 (có sẵn trong Windows) | script trong `scripts\` (không dùng `&&`) |

Cổng dùng: DB **5437**, server **3400**, read-only WebGIS **3100**, web dev **5180**, Mailpit **1025/8025**.
Không trùng với GeoVCS (gisgit dùng 5435 và 3000), chạy song song được.
Các script tạo thư mục làm việc tạm ở `C:\cadgit-work\`.

## 2. Lấy mã và cấu hình

```powershell
git clone https://github.com/imninh/cadgit_v2.git
Set-Location cadgit_v2
Copy-Item .env.example .env
notepad .env
```

Trong `.env` điền tối thiểu:

- `POSTGRES_PASSWORD` và `DB_PASSWORD`: **cùng một** mật khẩu tùy chọn.
- `SESSION_SECRET`: chuỗi ngẫu nhiên **ít nhất 32 ký tự** (ví dụ chạy `[guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')` trong PowerShell).
- `DEMO_PASSWORD`: (tùy chọn) mật khẩu chung cho các tài khoản demo, ít nhất 10 ký tự.

Không commit file `.env`.

## 3. Chạy server

### Cách A (khuyên dùng): server + dữ liệu demo đầy đủ

Dựng sẵn tổ chức `mo-than-a`, ba tài khoản `tham-do`, `thiet-ke`, `quan-ly`, các kho bản vẽ từ dữ liệu OpenStreetMap thật (khu ĐH Bách khoa Hà Nội). Kịch bản trong `TESTING.md` dùng dữ liệu này.

```powershell
# Mở Docker Desktop trước, đợi nó báo "running"
docker compose up -d --wait db mailpit
powershell -ExecutionPolicy Bypass -File scripts\seed-demo.ps1 -Reset
```

Mất vài phút. Xong thì mở `http://127.0.0.1:3400`. Mật khẩu các tài khoản demo nằm trong file `.demo-credentials` ở thư mục gốc (không commit file này). Mỗi lần `-Reset` là mật khẩu và token cũ mất hết.

### Cách B (nhanh, không có dữ liệu demo): toàn bộ trong Docker

```powershell
docker compose --profile app up -d --build
```

Mở `http://localhost:3400`, tự đăng ký tài khoản. Mail xác thực xem ở `http://localhost:8025` (Mailpit). Không dùng Cách A và Cách B cùng lúc (cùng cổng 3400): tắt Cách B bằng `docker compose --profile app stop app`.

The map-first read-only viewer is available at `http://localhost:3100`; enter an owner and repository, or open a direct link such as `http://localhost:3100/viewer/mo-than-a/du-an`. Public repositories can be viewed without signing in; private repositories still require read access. The viewer and repository Drawing page support server-rendered transparent PNG raster tiles and MVT vector tiles, plus layer visibility and per-layer color overrides. Both tile modes require repository georeferencing. The legacy WebGIS service-status panel is intentionally omitted.

## 4. Cài plugin AutoCAD

### Build

```powershell
dotnet build client\CadGit.AutoCAD -c Release
```

Đúng: `Build succeeded`. Thư mục `client\CadGit.AutoCAD\bin\Release\net48\` có `CadGit.AutoCAD.dll`, `CadGit.Core.dll`, `Newtonsoft.Json.dll` (không có DLL nào của Autodesk).

### Nạp thử

Trong AutoCAD gõ `NETLOAD`, chọn `client\CadGit.AutoCAD\bin\Release\net48\CadGit.AutoCAD.dll`.
Đúng: dòng lệnh báo `cadgit 0.1.0 đã nạp. Log: ...`. Nếu AutoCAD hỏi về file không đáng tin cậy, chọn **Load once** (hoặc thêm thư mục chứa DLL vào `TRUSTEDPATHS` trong Options → Files → Trusted Locations).

### Tự nạp mỗi lần mở AutoCAD (tùy chọn)

```powershell
powershell -ExecutionPolicy Bypass -File scripts\package-plugin.ps1
```

Chép thư mục `dist\cadgit.bundle` vừa tạo vào `%APPDATA%\Autodesk\ApplicationPlugins\`, khởi động lại AutoCAD. Gỡ: xóa thư mục `.bundle`.

### Kết nối server

1. `CG_CONFIG`: nhập `http://127.0.0.1:3400`.
2. Trên web: đăng nhập → ảnh đại diện góc phải → **Tokens** → tạo token.
3. `CG_LOGIN`: dán token. Token được mã hóa theo tài khoản Windows, không nằm trong log.

Gõ `CADGIT` rồi phím cách để xem danh sách lệnh dạng git (`status`, `commit`, `push`…).
Log của plugin: `%LOCALAPPDATA%\cadgit\logs\cadgit-<ngày>.log`.

## 5. Windows: Smart App Control và phiên bản

Plugin **chưa ký số**. Trên Windows 11 bật **Smart App Control**, AutoCAD sẽ không nạp được plugin:

- Dấu hiệu: `NETLOAD` báo `Unable to load ... assembly`, hoặc lỗi có mã `0x800711C7`.
- Xem: **Windows Security → App & browser control → Smart App Control settings**.
- Tắt để kiểm thử: chọn **Off**. Xong việc có thể bật lại.

**Cảnh báo theo phiên bản Windows:**

- Windows 11 **bản cập nhật mới** cho phép tắt rồi bật lại Smart App Control trong cùng màn hình đó.
- Windows 11 **bản cũ hơn**: tắt Smart App Control là **không bật lại được** nếu không cài lại hoặc reset Windows. Nếu màn hình cài đặt báo như vậy, cân nhắc trước khi tắt, hoặc dùng máy ảo / máy khác để test.
- Kiểm phiên bản: `winver`. Kiểm trạng thái hiện tại:
  ```powershell
  Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\CI\Policy' -Name VerifiedAndReputablePolicyState
  ```
  `0` = tắt, `1` = bật, `2` = đang đánh giá.
- Windows 10 không có Smart App Control: không cần làm gì.

Không dùng cách nào khác để vượt chính sách bảo mật của Windows.

## 6. Kiểm thử tự động (tùy chọn)

```powershell
powershell -ExecutionPolicy Bypass -File scripts\check-all.ps1
```

Chạy test của lõi, server, web, client (test C# chạy trong container Linux) và e2e. Cần Docker, mất khá lâu.

## Cấu trúc thư mục

```text
core-ts/   lõi TypeScript: chuẩn hóa, mã băm, cây, diff, merge
server/    API (Node 24 + Express + PostgreSQL/PostGIS), migrations
web/       giao diện web (React + Primer + OpenLayers)
client/    C#: CadGit.Core, CLI, đọc/ghi DXF, plugin AutoCAD, test
spec/      đặc tả định dạng, giao thức, OpenAPI, test vector dùng chung
data/      dữ liệu demo OpenStreetMap (xem data/SOURCES.md)
tools/     dựng DXF từ dữ liệu OSM
scripts/   build, seed demo, test, đóng gói plugin
installer/ bộ cài MSI cho plugin
legal/     điều khoản (bản nháp)
```

## Nguồn dữ liệu

Dữ liệu bản đồ © OpenStreetMap contributors, giấy phép ODbL. Chi tiết: `data/SOURCES.md`.
