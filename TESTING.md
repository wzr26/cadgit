# TESTING — việc của người kiểm thử AutoCAD

Kiểm thử plugin cadgit trong AutoCAD 2021–2024 theo đúng thứ tự dưới đây; bước sau dùng kết quả bước trước.
Cài đặt và chạy server: xem [README.md](README.md) (dùng **Cách A** để có dữ liệu demo).

## Cách ghi và gửi kết quả

- Mỗi bước có **mã** (ví dụ `P07`). Làm xong, ghi một dòng: `P07 đạt` hoặc `P07 lỗi: <nó báo gì>`, kèm ảnh chụp màn hình khi bước có chữ "Chụp".
- Gửi kết quả bằng **GitHub Issues** của kho này: mỗi lỗi một issue, tiêu đề có mã bước (ví dụ `[B07] COPY tạo trùng oid`); các bước đạt gom vào một issue "Kết quả lượt test <ngày>".
- Mỗi issue ghi: bản Windows (`winver`), bản AutoCAD, bước làm, điều mong đợi, điều thấy, ảnh chụp, và **20 dòng cuối** của `%LOCALAPPDATA%\cadgit\logs\cadgit-<ngày>.log` (dán vào ô địa chỉ của File Explorer để mở). Log không chứa token.
- **Không** dán token, mật khẩu hay nội dung `.demo-credentials` vào issue.
- Một bước lỗi mà không chặn bước sau thì cứ làm tiếp.
- Thêm phần ngoài kịch bản: thử lệnh với dữ liệu thật của bạn, hoặc so với cách làm trên GeoVCS; ghi vào issue riêng, nhãn `ý kiến`.

## Từ ngữ dùng trong file

| Chữ | Nghĩa |
|---|---|
| Gõ `X` | Gõ vào dòng lệnh AutoCAD (ô "Type a command" ở dưới cùng) rồi bấm Enter |
| Save As | Gõ `SAVEAS` rồi Enter, **hoặc** menu chữ A đỏ → Save As → **Drawing** |
| Bản vẽ trống | Menu chữ A → New → chọn mẫu `acad.dwt` (hoặc `acadiso.dwt`) → Open |
| Token | Chuỗi bí mật thay mật khẩu cho plugin/CLI, lấy trên web. Không gửi cho ai, không dán vào file nào trong kho |

## Mô hình cần nhớ khi test

- Kho bản vẽ = một bản đồ/dự án; layer giống thư mục; object giống file. Định danh object (`oid`) nằm trong XData, không phải handle.
- `CG_ADD` chọn **layer** để kho theo dõi (không phải "stage" như `git add`). `CG_COMMIT` ghi mọi thay đổi trên các layer đang theo dõi.
- Đổi layer của một object: `CG_STATUS` thấy là thay đổi kiểu "move"; vẫn là cùng một object.
- Hai người sửa hai object khác nhau (kể cả cùng layer) thì gộp sạch; chỉ khi cùng sửa một object mới xung đột.

---

## 0. Chuẩn bị (làm một lần)

**K01. Server demo đang chạy.**
Mở trình duyệt vào `http://127.0.0.1:3400`.
Mong đợi: thấy trang cadgit. Nếu không mở được: mở Docker Desktop, đợi nó báo chạy, rồi
trong PowerShell ở thư mục kho (`cadgit_v2`) chạy `powershell -ExecutionPolicy Bypass -File scripts\seed-demo.ps1 -Reset`
(mất vài phút). **Mỗi lần chạy `-Reset` thì mật khẩu và mọi token cũ đều mất**: phải làm lại K02.

**K02. Lấy token cho ba tài khoản.**
Mật khẩu nằm trong file `.demo-credentials` ở thư mục kho (mở bằng Notepad). Với lần lượt
`tham-do`, `quan-ly`, `thiet-ke`:
1. Web → Đăng nhập bằng tài khoản đó.
2. Bấm ảnh đại diện góc phải trên → **Tokens** → tạo token mới (tên tùy ý, ví dụ `autocad`).
3. Chép token vào một file Notepad **ngoài thư mục kho (`cadgit_v2`)** (ví dụ `C:\cadgit-work\cadgit-test\token.txt`),
   ghi rõ token nào của ai. Token chỉ hiện một lần.
4. Đăng xuất web.

> Nếu `CG_CLONE` báo "Chưa đăng nhập": thường do token sai hoặc tạo trước lần `-Reset`;
> `CG_LOGIN` nhận 401 và plugin xóa token. Tạo token mới rồi `CG_LOGIN` lại.

**K03. Tạo thư mục test** (ngoài thư mục kho, vì kho git không được chứa DWG):
`C:\cadgit-work\cadgit-test\tham-do\`, `C:\cadgit-work\cadgit-test\quan-ly\`, `C:\cadgit-work\cadgit-test\init\`.

**K04. Nạp plugin.**
Đóng hẳn AutoCAD (kể cả biểu tượng dưới khay), mở lại, tạo bản vẽ trống, gõ `NETLOAD`,
dán đường dẫn **đầy đủ** vào ô File name:
`<thư mục kho>\client\CadGit.AutoCAD\bin\Release\net48\CadGit.AutoCAD.dll` (build theo README mục 4)
→ Open → **Load once**.
Mong đợi: dòng lệnh báo `cadgit 0.1.0 đã nạp`, không có `Unable to load`.
Lưu ý: mỗi lần mở lại AutoCAD phải NETLOAD lại (tới khi cài bằng gói ở mục 11).

---

## 1. Lệnh có đủ không

**P01. Đủ 22 lệnh.** Gõ lần lượt từng lệnh dưới đây, mỗi lệnh xong bấm Esc (hoặc Hủy
nếu có hộp thoại). Chỉ kiểm **không có lệnh nào báo `Unknown command`**; báo
"Hãy Save As…" hay "Chưa có kho…" là bình thường.
`CG_CONFIG CG_LOGIN CG_LOGOUT CG_INIT CG_CLONE CG_ADD CG_UNTRACK CG_STATUS CG_COMMIT CG_LOG CG_DIFF CG_REVERT CG_BLAME CG_FETCH CG_PULL CG_PUSH CG_RESOLVE CG_BRANCH CG_SWITCH CG_MERGE CG_CLEANUP CG_PANEL`

**P02. Lệnh `CADGIT`.** Gõ `CADGIT`, bấm phím cách.
Mong đợi: dòng lệnh hiện danh sách lựa chọn (Config, Login, …, Panel). **Chụp** dòng
nhắc. Gõ `status` + Enter: chạy như `CG_STATUS`. Thử thêm `log`.
Cho nhóm phát triển biết: dòng nhắc có quá dài, khó đọc không?

**P03. `CG_PANEL`.** Gõ `CG_PANEL`.
Mong đợi: bảng lệnh hiện đủ nút theo nhóm; bấm một nút (ví dụ Status) chạy đúng lệnh.

---

## 2. Cấu hình và đăng nhập

**A01. `CG_CONFIG` đúng.** Gõ `CG_CONFIG`, nhập `http://127.0.0.1:3400`.
Mong đợi: hộp có ô **"Tự QSAVE sau pull/commit (khuyên dùng)"**, hai nút Lưu/Hủy không
đè nhau. Bấm Lưu → báo đã lưu. **Chụp** hộp thoại.

**A02. `CG_CONFIG` sai địa chỉ.** Gõ `CG_CONFIG`, nhập `http://127.0.0.1:9` → Lưu.
Mong đợi: báo không nối được, **không lưu**. Gõ lại `CG_CONFIG`: vẫn thấy `http://127.0.0.1:3400`. Hủy.

**A03. Ô Tự QSAVE nhớ được.** `CG_CONFIG`, bỏ tick ô Tự QSAVE → Lưu. Mở lại: ô vẫn bỏ tick.
Tick lại → Lưu (các bước sau cần ô này bật).

**A04. `CG_LOGIN` token sai.** Gõ `CG_LOGIN`, dán `abc123`.
Mong đợi: báo token sai hoặc hết hạn, không treo.

**A05. `CG_LOGIN` token đúng.** Gõ `CG_LOGIN`, dán token của **tham-do**.
Mong đợi: báo `Đăng nhập: tham-do`. Ô nhập token che ký tự.

**A06. Token được mã hóa.** Mở `%APPDATA%\cadgit\credentials.dat` bằng Notepad.
Mong đợi: chữ loằng ngoằng, không đọc ra token.

**A07. `CG_LOGOUT`.** Gõ `CG_LOGOUT` → báo đã đăng xuất; file `credentials.dat` biến mất.
Gõ lại `CG_LOGIN` với token tham-do (để làm tiếp).

---

## 3. Clone, theo dõi, trạng thái

**B01. Clone khi chưa Save As.** Tạo bản vẽ trống, gõ `CG_CLONE`.
Mong đợi: báo `Hãy Save As bản vẽ (trống) trước.`

**B02. Clone đúng.** Save As bản vẽ trống thành `C:\cadgit-work\cadgit-test\tham-do\hien-trang.dwg`.
Gõ `CG_CLONE` → hộp chọn repo → chọn `mo-than-a/hien-trang` → OK.
Mong đợi: hộp tiến trình, rồi `Đã clone, HEAD xxxxxxxx.`; hình vẽ hiện ra (gõ `Z` Enter `E`
Enter để thu toàn bộ vào màn hình); bản vẽ tự lưu. Cạnh file DWG có thư mục
`hien-trang.dwg.cadgit`. **Chụp** hộp chọn repo và hình vẽ.
Ghi chú: hộp chọn chỉ liệt kê repo bạn có quyền **ghi**. `tham-do` thấy `hien-trang`.

**B03. Clone lần hai vào cùng bản vẽ.** Gõ `CG_CLONE` lần nữa.
Mong đợi: báo `Bản vẽ đã có kho: …`.

**B04. Trạng thái sạch.** Gõ `CG_STATUS`.
Mong đợi: báo 0 mục; palette trống. Gõ `INSUNITS`: giá trị `6` (mét). Esc.

**B05. Tô màu thay đổi.** Trên layer `NHA`: dời (`MOVE`) một nhà, xóa một nhà khác, vẽ một
hình chữ nhật mới (`RECTANG`) trên layer `NHA`. Gõ `CG_STATUS`.
Mong đợi: palette nhóm theo layer, 3 dòng: sửa (cam), xóa (bóng đỏ), mới (xanh lá). Bấm từng
dòng: màn hình zoom tới object. Bấm nút Làm mới: vẫn 3 dòng. **Chụp**.
Đóng palette bằng nút Đóng trong palette: tô màu biến mất.

**B06. XData.** Gõ `XDLIST`, chọn một nhà đã có từ trước.
Mong đợi: có app `CADGIT` với `oid` dạng UUID.

**B07. COPY không trùng oid.** `COPY` một nhà sang chỗ khác. `CG_STATUS`.
Mong đợi: bản copy hiện là **mới**; nhà gốc không bị báo sửa. `XDLIST` bản copy: oid khác bản gốc.

**B08. Đơn vị lệch.** Gõ `INSUNITS` → `4` (mm). Gõ `CG_STATUS`.
Mong đợi: báo đơn vị bản vẽ khác repo, không quét. Gõ `INSUNITS` → `6` để trả lại.

**B09. `CG_ADD` layer mới.** Tạo layer `CAY` (gõ `LAYER`, New), vẽ vài vòng tròn trên layer đó.
Gõ `CG_ADD` → tick `CAY` → OK. Gõ `CG_STATUS`.
Mong đợi: các vòng tròn trên `CAY` hiện là mới.

**B10. Không mất gì sau Save/đóng/mở.** `QSAVE`, đóng bản vẽ, mở lại (NETLOAD nếu đã tắt
AutoCAD), `CG_STATUS`.
Mong đợi: vẫn đúng các thay đổi của B05, B07, B09, không thêm mục giả.

---

## 4. Commit, log, diff, revert

**C01. Commit không lời nhắn.** Gõ `CG_COMMIT`, để trống lời nhắn → OK.
Mong đợi: bị từ chối, yêu cầu lời nhắn.

**C02. Commit một phần (S06).** Gõ `CG_COMMIT`, chỉ tick **nhà bị dời** và **hình chữ nhật mới**,
bỏ tick phần còn lại; lời nhắn `Thử commit một phần` → OK.
Mong đợi: `Đã commit xxxxxxxx.` `CG_STATUS` sau đó chỉ còn các mục **không** tick. **Chụp** hộp commit.

**C03. Lời nhắn được nhớ.** Gõ `CG_COMMIT`: ô lời nhắn có danh sách gợi ý chứa lời nhắn C02. Hủy.

**C04. `CG_LOG`.** Gõ `CG_LOG`.
Mong đợi: danh sách commit có đồ thị nhánh, commit C02 ở trên cùng; chọn một commit thấy
danh sách thay đổi của nó. Thử nút So với bản làm việc và So với commit khác. **Chụp**.

**C05. `CG_DIFF`.** Dời thêm một nhà. Gõ `CG_DIFF`.
Mong đợi: bản cũ hiện bóng xám, bản mới màu cam; object xóa hiện đỏ.

**C06. `CG_REVERT` một entity.** Gõ `CG_REVERT` → `Entity` → chọn nhà vừa dời ở C05 → Yes.
Mong đợi: nhà về chỗ cũ, báo `Đã revert 1 thao tác…`. Gõ `U`: nhà lại về chỗ đã dời. Gõ
`CG_REVERT` lần nữa để trả về HEAD.

**C07. Xóa layer B, sửa layer A, chỉ commit A (S15).** Xóa một đoạn đường trên `DUONG`,
dời một nhà trên `NHA`. `CG_COMMIT`, chỉ tick mục của `NHA`, lời nhắn `Chỉ layer NHA`.
Mong đợi: sau commit, `CG_STATUS` còn mục xóa ở `DUONG` (và các mục cũ chưa commit), `NHA` không còn mục mới.

**C08. Commit nốt và push.** `CG_COMMIT` tick tất cả, lời nhắn `Hoàn tất thử nghiệm tham-do`.
Gõ `CG_PUSH`.
Mong đợi: push thành công. Web → `mo-than-a/hien-trang` → Commits: thấy các commit vừa
làm, tác giả `tham-do`. **Chụp** trang web.

---

## 5. Hai người sửa cùng lúc (kịch bản chuẩn)

Hai người dùng chung một máy: plugin chỉ giữ **một** token, nên đổi người bằng
`CG_LOGOUT` rồi `CG_LOGIN` với token kia. Mỗi người có file DWG riêng.
Dùng `tham-do` và `quan-ly` (cả hai có quyền ghi `hien-trang`; `thiet-ke` chỉ có quyền đọc,
dùng ở bước H09).

**H01. Quản lý clone.** `CG_LOGOUT`, `CG_LOGIN` token **quan-ly**. Tạo bản vẽ trống, Save As
`C:\cadgit-work\cadgit-test\quan-ly\hien-trang.dwg`, `CG_CLONE` → `mo-than-a/hien-trang`.
Mong đợi: thấy cả thay đổi tham-do vừa push ở C08.

**H02. Quản lý sửa và push.** Chọn một nhà dễ nhận ra (gọi là **nhà X**, nhớ vị trí), dời nó
sang **phải**. Dời thêm **nhà Y** (một nhà khác). `CG_COMMIT` lời nhắn `Quản lý sửa nhà X, Y`,
`CG_PUSH`.
Mong đợi: push thành công.

**H03. Thăm dò sửa cùng nhà.** `CG_LOGOUT`, `CG_LOGIN` token **tham-do**. Mở
`C:\cadgit-work\cadgit-test\tham-do\hien-trang.dwg`. Dời **nhà X** sang **trái**, dời **nhà Z** (khác X, Y).
`CG_COMMIT` lời nhắn `Thăm dò sửa nhà X, Z`.

**H04. Push bị từ chối.** Gõ `CG_PUSH`.
Mong đợi: bị từ chối với thông báo có commit mới trên server, phải pull trước. **Chụp**.

**H05. Fetch.** Gõ `CG_FETCH`.
Mong đợi: báo có commit mới; **bản vẽ không đổi**.

**H06. Pull có xung đột.** Gõ `CG_PULL`.
Mong đợi: hộp hỏi `Pull sẽ tạo 1 xung đột…` → Yes. Nhà Y (chỉ quản lý sửa) tự cập nhật;
nhà X hiện trong palette xung đột, tô tím/mờ. **Chụp**.

**H07. Giải xung đột.** Trong palette `CG_RESOLVE`: chọn dòng nhà X → xem hai bản → chọn
**Giữ của tôi** → Áp dụng → nhập lời nhắn merge → tạo commit.
Mong đợi: `Đã tạo commit merge xxxxxxxx.`, nhà X nằm bên **trái**. `CG_PUSH`: thành công. **Chụp**.

**H08. Web thấy merge.** Web (đăng nhập quan-ly) → `hien-trang` → Commits.
Mong đợi: commit merge có hai cha, đồ thị rẽ nhánh rồi nhập lại. Mở commit merge: diff tô
màu. Bấm vào nhà X → trang lịch sử object (blame) liệt kê ai sửa khi nào. **Chụp**.

**H09. Pull không xung đột.** `CG_LOGOUT`, `CG_LOGIN` **quan-ly**, mở file của quan-ly.
`CG_PULL`.
Mong đợi: `Đã cập nhật nhanh tới …`, nhà X nằm bên trái; `CG_STATUS` sạch.

**H10. Gộp sạch.** Quan-ly dời **nhà M**, commit, push. Đổi sang tham-do, dời **nhà N** (khác M),
commit, `CG_PULL`.
Mong đợi: `Đã gộp sạch, HEAD …`, không hỏi xung đột. `CG_PUSH` thành công.

**H11. Bản vẽ bị UNDO sau pull (S14b).** Đang là tham-do: nhờ quan-ly push thêm một thay đổi
(đổi người như trên), quay lại tham-do, `CG_PULL`, rồi gõ `U` ngay.
Mong đợi: cảnh báo lệch điểm đồng bộ, đề nghị áp lại. `CG_COMMIT` lúc này bị từ chối tới khi
`CG_PULL` lại.

**H12. Không Save sau pull (S14a).** Tắt Tự QSAVE (`CG_CONFIG`). Làm lại như H11 nhưng **không** gõ
`U`; đóng bản vẽ, chọn **No** (không lưu). Mở lại, `CG_STATUS`.
Mong đợi: cảnh báo lệch + gợi ý "Áp lại HEAD"/`CG_PULL`; làm theo xong `CG_STATUS` sạch.
Bật lại Tự QSAVE.

**H13. Token hết hạn khi push.** Web (tham-do) → Tokens → thu hồi token đang dùng. Trong
AutoCAD sửa một nhà, commit, `CG_PUSH`.
Mong đợi: báo token sai/hết hạn, yêu cầu `CG_LOGIN` lại. Tạo token mới, `CG_LOGIN`, `CG_PUSH` được.

---

## 6. Nhánh, gộp nhánh, blame

Làm trong file của tham-do.

**N01. Tạo nhánh.** `CG_BRANCH` → tạo `thu-nghiem`.
Mong đợi: `Đã tạo nhánh thu-nghiem ở …`; danh sách có dấu ở nhánh hiện tại (`main`).

**N02. Chuyển nhánh.** `CG_SWITCH` → `thu-nghiem`. Dời **nhà P**, commit `Thử trên nhánh`, `CG_PUSH`.
Web → Branches: có `thu-nghiem`.

**N03. Về main, hình đổi theo.** `CG_SWITCH` → `main`.
Mong đợi: nhà P về chỗ cũ (như trên main).

**N04. Switch bị chặn khi có thay đổi chưa commit (S10).** Đổi layer một object (không commit),
`CG_SWITCH` → `thu-nghiem`.
Mong đợi: từ chối, liệt kê object chặn. `CG_REVERT` → `Tatca`, rồi switch được. Quay về `main`.

**N05. Merge nhánh (S11).** Trên `main` dời **nhà Q** (khác P), commit. `CG_MERGE` → `thu-nghiem`.
Mong đợi: `Đã gộp sạch…`; có cả P (theo nhánh) và Q. `CG_PUSH`.

**N06. Merge có xung đột.** Tạo nhánh `xung-dot`, switch sang, dời nhà P sang **trên**, commit.
Về `main`, dời nhà P sang **dưới**, commit. `CG_MERGE` → `xung-dot`.
Mong đợi: báo xung đột, mở `CG_RESOLVE`. Chọn **Lấy của họ** → Áp dụng → commit merge.
Nhà P nằm **trên**.

**N07. `CG_CLEANUP`.** Lặp N06 nhưng **không** giải: khi palette xung đột hiện, đóng nó, gõ
`CG_CLEANUP`.
Mong đợi: hủy merge dở, hết tô màu, `CG_STATUS` chỉ còn các thay đổi trước merge (hoặc sạch).

**N08. `CG_BLAME`.** `CG_BLAME`, chọn nhà X.
Mong đợi: bảng có commit, tác giả (tham-do, quan-ly), thời gian, loại thay đổi. Chọn hình mới
vẽ chưa commit: báo chưa có lịch sử. Tắt server (mục L06) rồi thử lại: bảng cục bộ hoặc báo
lỗi mạng gọn.

**N09. `CG_UNTRACK`.** `CG_UNTRACK` → bỏ layer `CAY`. `CG_COMMIT`.
Mong đợi: commit ghi các object của `CAY` là xóa (trên repo), hình vẫn còn trong bản vẽ.

**N10. Xóa nhánh.** `CG_BRANCH` → xóa nhánh cục bộ `xung-dot`. Thử xóa nhánh đang đứng:
báo không xóa được.

---

## 7. Tạo kho từ bản vẽ có sẵn (CG_INIT)

**I01. Tạo kho bản vẽ trống trên web.** Web (tham-do) → nút **Kho bản vẽ mới** → tên `thu-init`, đơn vị
`m`, Private → Tạo.

**I02. `CG_INIT` lệch đơn vị.** Bản vẽ trống, `INSUNITS` = `4` (mm), vẽ vài đường trên layer
`TUONG`. Save As `C:\cadgit-work\cadgit-test\init\thu-init.dwg`. `CG_INIT` → chọn `tham-do/thu-init`.
Mong đợi: dừng, giải thích đơn vị khác repo; **không** tạo thư mục `.cadgit`.

**I03. `CG_INIT` đúng.** `INSUNITS` = `6`. `CG_INIT` → `tham-do/thu-init` → tick layer `TUONG` → OK.
Mong đợi: `Đã tạo kho … (1 layer).` `CG_COMMIT` `Bản đầu`, `CG_PUSH`. Web thấy repo có commit và
bản đồ hiển thị các đường.

**I04. Gắn lại kho (attach).** Đóng bản vẽ, xóa (hoặc đổi tên) thư mục `thu-init.dwg.cadgit`.
Mở lại bản vẽ, `CG_CLONE` → `tham-do/thu-init` → hộp hỏi gắn lại → **Yes**.
Mong đợi: `Đã gắn lại, HEAD …`, hình giữ nguyên, `CG_STATUS` sạch.

---

## 8. Web (đăng nhập lần lượt từng tài khoản)

**W01. Đăng nhập/đăng xuất.** Sai mật khẩu: báo lỗi; đúng: vào trang chủ có danh sách repo.
**W02. Trang repo** `mo-than-a/hien-trang`: bản đồ hiển thị, danh sách layer, nút đổi nhánh.
**W03. Commits và một commit:** danh sách, đồ thị, diff tô màu trên bản đồ.
**W04. Branches và Compare:** so `main` với `thu-nghiem`, thấy thay đổi nhà P.
**W05. Activity:** thấy các lần push của mục 5–6.
**W06. Quyền private:** đăng xuất, mở `http://127.0.0.1:3400/mo-than-a/hien-trang`.
Mong đợi: trang **không tìm thấy** (404), không phải "không có quyền".
**W07. Quyền đọc:** đăng nhập `thiet-ke`, mở `hien-trang`: xem được, **không** có nút sửa cài đặt.
**W08. Tổ chức (quan-ly):** `/orgs/mo-than-a` → People, Teams; repo `hien-trang` → Settings → Access
thấy team và mức quyền.
**W09. Tokens:** tạo, thấy danh sách, thu hồi.
**W10. Hồ sơ cá nhân:** Settings → Profile đổi tên hiển thị, lưu được.
**W11. Trang Điều khoản và Quyền riêng tư** mở được từ chân trang.
**W12. Đăng ký** (`/signup`): mở được form. Phần xác nhận email cần Gmail (chưa có), ghi "bỏ qua".

---

## 8b. Pull request, bảo vệ nhánh, bình luận, thông báo (web)

Dùng nhánh `thu-nghiem` của mục 6 (hoặc tạo một nhánh mới và push vài thay đổi).

**R01. Mở pull request.** Đăng nhập `tham-do`, kho `mo-than-a/hien-trang` → Compare `main` với `thu-nghiem`
→ **Tạo pull request**, nhập tiêu đề và mô tả. Mong đợi: tab **Pull requests** có PR mới, trạng thái "Đang mở".
**R02. Trang PR.** Ba tab Conversation, Commits, Changes. Changes có bản đồ tô màu thay đổi (kể cả PR chỉ đổi một điểm). Chụp.
**R03. PR xung đột.** Tạo hai nhánh cùng sửa **một** object rồi mở PR từ nhánh này vào nhánh kia.
Mong đợi: khối merge báo **Có xung đột**, nút merge bị khóa, có **danh sách object xung đột** ngay khi mở trang.
**R04. Merge PR sạch.** Ở PR không xung đột bấm **Merge** và xác nhận. Mong đợi: PR "Đã merge", trang Commits của `main`
có commit mới; trong AutoCAD `CG_PULL` ở bản vẽ `main` nhận thay đổi.
**R05. Người chỉ có quyền Read.** Đăng nhập `thiet-ke` mở PR: thấy PR nhưng nút merge bị khóa, có lý do "Cần quyền Write".
**R06. Bảo vệ nhánh.** Admin của kho → Settings → **Branch protection rules** → thêm quy tắc `main`, bật "chỉ merge
pull request". Trong AutoCAD sửa trên `main` rồi `CG_PUSH`. Mong đợi: push bị từ chối với thông báo nhánh được bảo vệ;
merge PR vào `main` vẫn được. Xóa quy tắc sau khi thử.
**R07. Bình luận.** Viết bình luận trong PR (thử cả chuỗi `<script>alert(1)</script>`: phải hiện như chữ thường), sửa, xóa
bình luận của mình. Mong đợi: không sửa hay xóa được bình luận của người khác.
**R08. Thông báo.** Bấm **Theo dõi** (Watch) ở kho; người khác push hoặc mở PR. Mong đợi: chuông ở góc trên có số,
trang `/notifications` liệt kê, bấm vào tới đúng trang; đánh dấu đã đọc được.

---

## 8c. Nhiều đội trên một kho chung theo layer (`mo-than-a/du-an`)

Một kho chung, mỗi đội một nhóm layer: đội thăm dò `HIEN_TRANG_*`, đội thiết kế `THIET_KE_*`.

**M01. Dựng kho chung.** Sau K01, PowerShell ở thư mục kho:
`powershell -ExecutionPolicy Bypass -File scripts\seed-shared-repo.ps1 -WithSurveyUpdate` (cần Python như README).
Mong đợi: kết thúc bằng `xong: http://127.0.0.1:3400/mo-than-a/du-an` và một số "Can xem lai" lớn hơn 0.
Script từ chối chạy nếu kho đã có; muốn làm lại thì `seed-demo.ps1 -Reset` trước.
**M02. Cảnh báo ảnh hưởng theo không gian.** Web, kho `du-an`, tab **Bản vẽ**: bật lớp **Cần xem lại**.
Mong đợi: các object thiết kế nằm gần chỗ hiện trạng vừa đổi được tô màu cảnh báo kèm biểu tượng; danh sách cờ có link
tới object nguồn và commit gây ra. Settings → **Ảnh hưởng theo không gian** thấy quy tắc `HIEN_TRANG_*` → `THIET_KE_*`. Chụp.
**M03. Đã xem.** Người có Write bấm **Đã xem** ở một cờ: cờ chuyển sang đã xem. Hoặc trong AutoCAD (`thiet-ke`) sửa
một object được đánh dấu rồi push: cờ của object đó tự đóng.
**M04. CG_PULL báo cần xem lại.** AutoCAD, đăng nhập `thiet-ke`, `CG_CLONE` kho `mo-than-a/du-an`, `CG_ADD` các layer
`THIET_KE_*`. Sau khi `tham-do` push một thay đổi `HIEN_TRANG_*` gần đó, `CG_PULL`.
Mong đợi: trước khi áp có bảng tóm tắt theo layer (ví dụ `HIEN_TRANG_NHA: sửa 3 (tham-do)`), sau đó một dòng
"Có N object cần xem lại thuộc layer đang theo dõi" kèm địa chỉ web. `CG_FETCH` cũng in bảng tóm tắt.
**M05. Chủ sở hữu layer.** Admin của kho → Settings → **Chủ sở hữu layer**: gán `HIEN_TRANG_*` cho `tham-do`,
`THIET_KE_*` cho `thiet-ke`. AutoCAD đăng nhập `thiet-ke`, sửa một object `HIEN_TRANG_*`, `CG_COMMIT`.
Mong đợi: hộp cảnh báo "Bạn đang sửa layer của đội khác: …" hỏi tiếp hay dừng; chọn tiếp thì commit và `CG_PUSH`
**vẫn được** (chỉ cảnh báo, không chặn). Trên web commit đó có nhãn vàng "Sửa layer của đội khác". Sửa layer của mình thì không có hộp.
**M06. Theo dõi layer.** Web, đăng nhập `thiet-ke`, tab Bản vẽ: bấm **Theo dõi** ở dòng layer `HIEN_TRANG_NHA`
(hoặc thêm mẫu `HIEN_TRANG_*`). `tham-do` push nhiều commit đổi layer đó trong một lần.
Mong đợi: `thiet-ke` nhận **đúng một** thông báo ghi số object thêm, sửa, xóa theo layer, có link tới trang so sánh;
người push không nhận thông báo của chính mình.

---

## 9. CLI `cadgit` (không cần AutoCAD)

Mở PowerShell **mới**.

**T01. Cài.** Trong thư mục kho (`cadgit_v2`):
`powershell -ExecutionPolicy Bypass -File scripts\install-cli.ps1`. Đóng PowerShell, mở cái mới,
gõ `cadgit --version`.
Mong đợi: in phiên bản. Gõ `cadgit help`: tiếng Việt có dấu.

**T02. Đăng nhập.** `cadgit login --server http://127.0.0.1:3400 --token <token tham-do>`,
rồi `cadgit whoami`.
Mong đợi: `tham-do`.

**T03. Clone.** `cd C:\cadgit-work\cadgit-test`, `cadgit clone mo-than-a/hien-trang`, `cd hien-trang`, `cadgit status`, `cadgit log --limit 5`.
Mong đợi: tạo thư mục `hien-trang`, status sạch, log có các commit từ AutoCAD (mục 4–6).

**T04. Pull thấy thay đổi từ AutoCAD.** Trong AutoCAD (tham-do) dời một nhà, commit, push.
Ở CLI: `cadgit pull`, `cadgit log --limit 1`.
Mong đợi: commit mới nhất là commit vừa làm trong AutoCAD.

**T05. Quyền chỉ đọc bị chặn (403).** `cadgit login … --token <token thiet-ke>`. Ở thư mục khác:
`cadgit clone mo-than-a/hien-trang` (đọc được). Mở `hien-trang.dxf` bằng AutoCAD, dời một
đường, Save (giữ DXF), đóng. `cadgit add DUONG` (nếu cần), `cadgit commit -m "thu"`, `cadgit push`.
Mong đợi: push bị từ chối vì không có quyền ghi (403), thông báo rõ.

**T06. Lệnh sai.** `cadgit lenhsai`.
Mong đợi: `lệnh lạ: lenhsai`.

---

## 10. Lỗi và tình huống xấu

**L01. Chưa cấu hình.** Đổi tên `%APPDATA%\cadgit\settings.json` thành `settings.bak`. Mở lại
AutoCAD, NETLOAD, `CG_LOGIN`.
Mong đợi: `Chưa cấu hình máy chủ. Chạy CG_CONFIG trước.` Đổi tên file về như cũ.

**L02. Chưa đăng nhập.** `CG_LOGOUT`, `CG_FETCH` trong bản vẽ có kho.
Mong đợi: `Chưa đăng nhập. Chạy CG_LOGIN trước.` Đăng nhập lại.

**L03. Lệnh cần kho trên bản vẽ chưa có kho.** Bản vẽ trống đã Save As: `CG_STATUS`, `CG_COMMIT`,
`CG_LOG`. Mong đợi: `Bản vẽ chưa có kho. Chạy CG_INIT hoặc CG_CLONE trước.`

**L04. Không có gì để commit.** Bản vẽ sạch: `CG_COMMIT` → `Không có gì để commit.`

**L05. Hủy giữa chừng.** `CG_PULL` (hoặc `CG_CLONE` lớn): bấm **Hủy** trong hộp tiến trình.
Mong đợi: `Đã hủy bỏ.`, AutoCAD không treo, bản vẽ không bị sửa dở.

**L06. Server tắt.** PowerShell ở thư mục kho (`cadgit_v2`): `docker compose stop db`. Trong AutoCAD `CG_FETCH`.
Mong đợi: báo lỗi gọn, AutoCAD vẫn dùng được. Bật lại: `docker compose start db`.

---

## 11. Đóng gói, cài không cần NETLOAD

**G01. Gói `.bundle`.** PowerShell ở thư mục kho: `powershell -ExecutionPolicy Bypass -File scripts\package-plugin.ps1`.
Mong đợi: tạo `dist\cadgit.bundle`, script báo không có DLL của Autodesk.

**G02. Cài gói.** Đóng AutoCAD. Chép thư mục `dist\cadgit.bundle` vào
`%APPDATA%\Autodesk\ApplicationPlugins\`. Mở AutoCAD, **không** NETLOAD, gõ `CG_PANEL`.
Mong đợi: lệnh chạy (có thể hiện cảnh báo bảo mật lần đầu: chọn Load once/Always load).

**G03. Gỡ gói.** Đóng AutoCAD, xóa `cadgit.bundle` khỏi thư mục trên. Mở lại: `CG_PANEL` báo
Unknown command (đúng, vì đã gỡ).

**G04. MSI.** Chỉ làm khi nhóm phát triển gửi file `cadgit-plugin-<phiên-bản>.msi`.

---

## 12. Dọn sau khi test

- Thu hồi các token đã tạo (web → Tokens), xóa `C:\cadgit-work\cadgit-test\token.txt`.
- Muốn dữ liệu demo về như ban đầu: `scripts\seed-demo.ps1 -Reset` (mất token, đổi mật khẩu).
