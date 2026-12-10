# spec/protocol.md — Giao thức đồng bộ, gộp và so sánh (phiên bản 1)

> **Trạng thái:** ĐÃ DUYỆT 21/10/2026 (P0-02). Chỉ PM được sửa.
> Đọc kèm: `spec/format.md` (định dạng object), `spec/openapi.yaml` (hình dạng HTTP), `docs/plan/plan.md` §6.6–6.10.
> Phần HTTP (đường dẫn, tham số, mã trạng thái) nằm ở `openapi.yaml`. File này nói **ý nghĩa** và **quy tắc**.

---

## 1. Tổng quan

- Mỗi repo có một kho object bất biến theo nội dung (blob, tree, commit) và một tập **ref** (`refs/heads/<nhánh>`) trỏ tới commit.
- Client làm việc trên kho cục bộ (`.cadgit/`). Đồng bộ chỉ có bốn thao tác: **liệt kê ref**, **hỏi object nào còn thiếu**, **gửi object**, **cập nhật ref**; và một thao tác tải về: **fetch**.
- Quy tắc sắt: **server không bao giờ nhận một ref di chuyển không phải fast-forward**, và không có cách nào xóa hay ghi đè lịch sử. Mất thay đổi của người khác là không thể xảy ra ở tầng giao thức.

Tên nhánh hợp lệ: `^[A-Za-z0-9][A-Za-z0-9._/-]{0,98}[A-Za-z0-9_]$` hoặc một ký tự `[A-Za-z0-9]`; không chứa `//`, `..`, `.lock` ở cuối. Tên ref đầy đủ là `refs/heads/<nhánh>`. Phiên bản 1 chỉ có `refs/heads/*` (chưa có tag).

---

## 2. Object trên dây

Một object được gửi và nhận dưới dạng:

```json
{"hash":"<64 hex>","kind":"blob|tree|commit","body":"<chuỗi JSON chuẩn hóa>"}
```

`body` là **chuỗi** (không phải object JSON lồng), chính là chuỗi chuẩn hóa theo `spec/format.md` §2. Đưa body dưới dạng chuỗi để server kiểm tra hash từng byte mà không bị ảnh hưởng bởi cách thư viện JSON hai phía ghi lại.

---

## 3. Gửi object (`POST …/git/objects`) — kiểm tra phía server

**Thứ tự gửi (client PHẢI tuân theo):** blob → bucket → layer tree → root → commit; commit cha trước commit con. Cách này cho phép server kiểm tra mọi tham chiếu chỉ bằng DB cộng các object đã đến trong cùng lô.

**Server xử lý cả lô trong một transaction.** Với từng object, theo thứ tự:

1. `hash` có 64 ký tự hex thường; `kind` hợp lệ. Sai → `422 bad_object` (`details.reason = "bad_hash_format"`).
2. Tính lại `sha256("cadgit/" + kind + "/v1\n" + body)` và so với `hash`. Khác → `422 bad_object` (`hash_mismatch`).
3. Đọc `body` thành JSON, **ghi lại theo đúng chuẩn hóa và so sánh từng byte** với `body`. Khác → `422 bad_object` (`not_canonical`).
4. Kiểm tra schema theo `kind`/`t`/`type` (format.md §6–8) và phạm vi giá trị. Sai → `422 bad_object` (`bad_schema`, kèm đường dẫn trường).
5. Kiểm tra **mọi tham chiếu đã tồn tại** (trong DB của repo này hoặc đã đến trước trong lô) và **đúng loại**. Thiếu → `422 bad_object` (`missing_reference`, kèm hash thiếu). Sai loại → `bad_reference_kind`.
6. Nếu là **commit**:
   a. Mã băm của cây gốc và các cha đã tồn tại (đã kiểm ở bước 5).
   b. **Quy tắc tác giả:** commit mà server **chưa có** PHẢI có `author.id` bằng id của người đang gọi. Khác → `422 bad_object` (`author_mismatch`). Commit đã có sẵn thì bỏ qua bước này.
   c. **Bất biến của cây** (format.md §7.4) kiểm tra theo kiểu tăng dần: tính diff giữa cây của commit với cây của **cha thứ nhất** (commit gốc: quét toàn bộ). Mọi `oid` mới xuất hiện ở một layer phải chưa có trong cây cha, trừ khi cùng commit đó gỡ nó khỏi layer cũ. Vi phạm → `422 bad_object` (`tree_invariant`).
   d. Ghi `commits` (kèm `generation = 1 + max(generation của các cha)`, commit gốc là 0) và `commit_changes` (diff với cha thứ nhất, định dạng mục 7).
7. Ghi object vào kho. Object đã tồn tại thì **bỏ qua, không lỗi** (idempotent).

Phản hồi: `{"accepted": n, "existing": m}`. Cả lô thất bại thì không ghi gì.

**Giới hạn lô:** tổng độ dài `body` ≤ 5 MiB và ≤ 5000 object. Vượt → `413`. Client tự chia lô.

Object đã nhận nhưng ref không được cập nhật (ví dụ push bị 409) nằm lại trong kho, vô hại; lần push sau không phải gửi lại. Dọn rác là việc sau MVP.

`POST …/git/objects/has` nhận `{"hashes":[…]}` (≤ 10.000) và trả `{"missing":[…]}`: các hash server chưa có. Không kiểm tra quyền riêng ngoài quyền Read trên repo.

---

## 4. Ref và cập nhật ref

`GET …/git/refs` → `{"refs":[{"name":"refs/heads/main","commit":"<hash>"}…],"defaultBranch":"main"}`.

`POST …/git/refs/update` nhận `{"ref":"refs/heads/main","old":<hash|null>,"new":<hash|null>}`. Quyền tối thiểu: **Write**.

| old | new | Hành động | Điều kiện thành công | Lỗi |
|---|---|---|---|---|
| `null` | hash | **Tạo** nhánh | ref chưa tồn tại, commit tồn tại | `409 ref_exists` |
| hash | hash | **Cập nhật** | ref hiện tại **đúng bằng** `old`, và `new` là con cháu của `old` | `409 non_fast_forward` |
| hash | `null` | **Xóa** nhánh | ref hiện tại đúng bằng `old`; không phải nhánh mặc định; không bị bảo vệ (P7) | `409 non_fast_forward` (sai old), `409 default_branch`, `403 protected_branch` |

Quy tắc:

- Toàn bộ kiểm tra và ghi nằm trong **một transaction**, khóa dòng ref (`SELECT … FOR UPDATE`; tạo mới dùng `INSERT … ON CONFLICT DO NOTHING` rồi kiểm tra số dòng). Hai push đồng thời vào cùng ref: đúng một cái thành công, cái còn lại nhận `409`.
- `non_fast_forward` được trả khi `old` khác ref hiện tại **hoặc** `new` không phải con cháu của `old`. Phản hồi kèm `details.current` (hash hiện tại) để client biết cần pull. Client KHÔNG ĐƯỢC tự thử lại bằng cách đặt `old = current`.
- "Con cháu": `new` đi ngược theo cha tới được `old`. Dùng `generation` để cắt tỉa: không duyệt commit có `generation` nhỏ hơn của `old`.
- Thành công ghi một dòng `ref_log` (ref, old, new, user, thời điểm) và một sự kiện `push` (hoặc `branch_create`/`branch_delete`) vào `events`. Nếu người gọi là site admin mà không có quyền Write theo nguồn nào khác, sự kiện ghi thêm `asSiteAdmin: true` (plan §6.14, kịch bản S19).
- **Không có force push.** Không có tham số nào cho phép bỏ qua kiểm tra fast-forward.

---

## 5. Fetch

`POST …/git/fetch` nhận `{"want":[hash,…],"have":[hash,…],"maxBytes":4194304}` (`maxBytes` tùy chọn, mặc định 4 MiB, tối đa 16 MiB). Quyền tối thiểu: **Read**.

Server tính:

1. `C_have` = tập hợp mọi tổ tiên (kể cả chính nó) của các commit trong `have` mà server biết. Hash không biết thì bỏ qua, không lỗi.
2. `C_new` = mọi tổ tiên của các commit trong `want`, **trừ** `C_have`, sắp theo thứ tự **cha trước con** (tăng dần `generation`, hòa thì theo hash).
3. `X_have` = mọi tree và blob đi tới được từ cây gốc của các commit **đỉnh** trong `have` (chỉ cây của chính các commit liệt kê trong `have`, không đi ngược lịch sử).
4. Trả về theo từng commit của `C_new` theo thứ tự: các blob, bucket, layer tree, root chưa gửi trong phản hồi này và không thuộc `X_have`, rồi chính commit. Dừng thêm commit mới khi tổng `body` vượt `maxBytes`; **luôn kết thúc ở ranh giới commit** và luôn trả ít nhất một commit.

Phản hồi:

```json
{"objects":[{"hash":…,"kind":…,"body":…}, …], "commits":["<hash theo thứ tự trả>"], "complete": true|false}
```

`complete = false` nghĩa là còn commit của `C_new` chưa gửi. Client lưu object, rồi gọi lại với `have` = các `have` cũ cộng **commit cuối cùng đã nhận** (`commits[-1]`), `want` giữ nguyên, cho tới khi `complete = true`. Object thừa (gửi lại những gì client đã có) là vô hại.

`want` chứa hash server không có → `404 unknown_commit`. Fetch repo rỗng (không có ref nào, `want` rỗng) → `{"objects":[],"commits":[],"complete":true}`.

Sau fetch, client cập nhật `refs/remotes/origin/*` từ `GET …/git/refs`.

---

## 6. Gộp ba chiều

Hàm thuần `merge(base, ours, theirs) → {merged, conflicts}` làm việc trên **snapshot** (format.md §7.5), không đụng tới cây hay mạng. Cả `core-ts` (server, kiểm tra PR) và `CadGit.Core` (client) PHẢI cài đặt giống hệt nhau, và cùng đọc `spec/vectors/merge/`.

### 6.1 Hai thành phần của object

Mỗi `oid` trong một snapshot là cặp `(layer, blob)` hoặc **vắng mặt**. Merge xử lý hai thành phần **độc lập**:

- thành phần `layer`: giá trị là KEY của layer, hoặc vắng (nếu object vắng).
- thành phần `blob`: giá trị là hash blob, hoặc vắng.

Một object vắng ở một bên thì cả hai thành phần cùng vắng ở bên đó.

### 6.2 Quy tắc ba chiều cho một giá trị

Với một thành phần có giá trị `b` (base), `o` (ours), `t` (theirs); "vắng" cũng là một giá trị:

```
nếu o = t        → kết quả o                  (hai bên giống nhau, kể cả cùng xóa, cùng sửa thành một giá trị)
nếu o = b        → kết quả t                  (chỉ theirs đổi)
nếu t = b        → kết quả o                  (chỉ ours đổi)
còn lại          → XUNG ĐỘT
```

### 6.3 Áp dụng cho một `oid`

Tính kết quả cho từng thành phần như 6.2. Nhưng **tính nhất quán của sự tồn tại** ưu tiên hơn:

1. Nếu kết quả của hai thành phần đều "vắng" → object bị xóa khỏi kết quả.
2. Nếu đúng một trong hai thành phần "vắng" mà thành phần kia có giá trị (ví dụ ours xóa object, theirs sửa blob) → đây là **xung đột** (`delete-edit` hoặc `edit-delete`), không phải kết quả hợp lệ.
3. Xung đột được phân loại như sau (theo thứ tự ưu tiên):

| `kind` | Điều kiện |
|---|---|
| `add-add` | `b` vắng, cả hai bên thêm, giá trị khác nhau (hai bên trùng `oid` mà khác nội dung; hiếm, thường là lỗi) |
| `delete-edit` | ours xóa (vắng), theirs đổi khác base |
| `edit-delete` | theirs xóa (vắng), ours đổi khác base |
| `edit-edit` | thành phần `blob` xung đột, cả hai bên còn tồn tại |
| `layer-layer` | thành phần `layer` xung đột (hai bên chuyển sang hai layer khác nhau), blob không xung đột |

   Nếu cả `blob` và `layer` cùng xung đột thì dùng `edit-edit`.

4. Với oid xung đột, `merged` chứa **trạng thái của ours** (hoặc vắng nếu ours xóa). Theirs được ghi trong danh sách `conflicts`.

Ví dụ khớp kịch bản S20: base `(A, h0)`, ours `(B, h0)` (chuyển layer), theirs `(A, h1)` (sửa nội dung) → `layer`: o≠b, t=b → `B`; `blob`: o=b, t≠b → `h1`. Kết quả `(B, h1)`, không xung đột.

### 6.4 Layer

Mỗi layer KEY có `info = {name, props}` (nguyên giá trị so sánh theo từng trường). Quy tắc 6.2 áp dụng cho `info` của từng KEY (vắng nghĩa là layer chưa được theo dõi ở bên đó).

- Layer vắng ở base, có ở một bên → thêm vào kết quả.
- Layer có ở cả hai bên với `info` khác nhau mà cùng khác base → xung đột `layer-props` (liệt kê trong `conflicts` với `oid = null`, `layer = KEY`).
- **Phiên bản 1 không có thao tác gỡ layer** khỏi theo dõi, nên layer không bao giờ "xóa" khỏi cây. Nếu gặp snapshot nơi layer vắng ở bên có mà base có, đó là dữ liệu không hợp lệ: ném lỗi `invalid_snapshot`.
- Object trong kết quả phải tham chiếu tới layer có trong kết quả. Nếu không (không thể xảy ra khi dữ liệu hợp lệ), ném `invalid_snapshot`.

### 6.5 Kết quả

```
{
  "merged":    Snapshot,
  "conflicts": [ {"oid": str|null, "layer": KEY|null, "kind": "...", "base": X, "ours": X, "theirs": X}, … ]
}
```

`X` là `{"layer":KEY,"blob":hash}` hoặc `null` (vắng) cho conflict của object, hoặc `{"name":…,"props":…}` hoặc `null` cho conflict `layer-props`. `conflicts` sắp tăng theo `oid` (so byte; conflict `layer-props` đứng cuối, sắp theo KEY). `merged` không có xung đột nào chưa giải thích: mọi oid xung đột đều ở trạng thái của ours.

### 6.6 Định dạng vector merge (`spec/vectors/merge/*.json`)

```json
[
  {"name": "…",
   "base":   {"layers":{…},"objects":{…}},
   "ours":   {"layers":{…},"objects":{…}},
   "theirs": {"layers":{…},"objects":{…}},
   "expected": {"merged": {…}, "conflicts": […]}}
]
```

Hash trong vector là chuỗi hex 64 ký tự bất kỳ (không cần là hash thật của blob nào; merge không đọc blob).

### 6.7 Merge base

`mergeBase(a, b)`: gọi `T` là tập mọi tổ tiên chung của `a` và `b` (kể cả chính `a` hoặc `b` nếu cái này là tổ tiên của cái kia). Chọn phần tử có `generation` **lớn nhất**; hòa thì chọn **hash nhỏ nhất theo thứ tự byte**. `T` rỗng (hai lịch sử không liên quan) → không có base: dùng snapshot rỗng (không layer, không object) làm base. Không làm merge đệ quy ở phiên bản 1.

### 6.8 Pull, fast-forward và commit merge

- Nếu HEAD là tổ tiên của `origin/<nhánh>` → **fast-forward**: di chuyển HEAD, áp thay đổi vào bản vẽ. Không tạo commit.
- Nếu `origin/<nhánh>` là tổ tiên của HEAD → đã cập nhật, không làm gì.
- Ngược lại gộp 3 chiều với `ours = HEAD`, `theirs = origin/<nhánh>`.
  - Không xung đột: tạo **commit merge** hai cha `[HEAD, origin/<nhánh>]`, tác giả là người đang pull, lời nhắn mặc định `Merge origin/<nhánh> into <nhánh>`. Cây của nó là `buildTree(merged)`.
  - Có xung đột: ghi `MERGE_HEAD` và `conflicts.json`, áp `merged` vào bản vẽ, **chưa** tạo commit. Người dùng giải từng xung đột (6.9). Khi xong, tạo commit merge với `lời nhắn` do người dùng sửa được.
- Bản vẽ đang có thay đổi chưa commit mà merge cần đụng vào **cùng object**: từ chối merge (`dirty_conflict`), giống Git. Thay đổi chưa commit ở object khác thì giữ nguyên.

### 6.9 Giải xung đột

| Lựa chọn | Hiệu lực trong snapshot kết quả |
|---|---|
| `keep-ours` | giữ trạng thái của ours (đã có trong `merged`) |
| `take-theirs` | thay bằng trạng thái của theirs (có thể là xóa object) |
| `keep-both` | giữ ours; thêm trạng thái của theirs thành **object mới** với `oid` mới do client sinh (chỉ áp dụng cho `edit-edit`, `add-add`, `layer-layer`; với `delete-edit`/`edit-delete` thì đổi thành giữ phiên bản còn tồn tại) |
| (`layer-props`) | `keep-ours` hoặc `take-theirs` |

Hàm `resolve(merged, conflict, choice, newOid?) → snapshot` là hàm thuần, có vector kiểm tra.

---

## 7. Diff

`diff(from, to) → {changes, layerChanges}` giữa hai snapshot (hoặc hai cây qua `flatten`):

```
changes:      [{"oid", "change": "add"|"delete"|"modify"|"move",
                "oldLayer": KEY|null, "newLayer": KEY|null, "oldBlob": hash|null, "newBlob": hash|null}, …]
layerChanges: [{"layer": KEY, "change": "add"|"modify", "old": info|null, "new": info}, …]
```

- `add`: oid chỉ có ở `to`. `delete`: chỉ có ở `from`.
- Có ở cả hai: nếu `blob` khác → `modify` (kể cả khi đổi cả layer; khi đó `oldLayer ≠ newLayer`). Chỉ `layer` khác, `blob` giống → `move`. Giống hệt thì không xuất hiện.
- `changes` sắp tăng theo `oid` (so byte). `layerChanges` sắp tăng theo KEY.
- `commit_changes` trong DB là diff của commit với **cha thứ nhất** (commit gốc: so với snapshot rỗng).

---

## 8. Phía client: trạng thái và commit

(Quy tắc này nằm ở đặc tả vì nó quyết định hành vi chứ không chỉ giao diện.)

**status.** Quét working tree trên các layer được theo dõi, chuẩn hóa từng entity thành blob, tính hash, so với snapshot của **HEAD**. Bảng trạng thái ở plan §6.5. Không gọi mạng.

**commit.** Người dùng chọn một tập thay đổi trong danh sách `status`. Snapshot mới = snapshot HEAD **áp thêm đúng các thay đổi được chọn**. Thay đổi không chọn giữ nguyên trong bản vẽ và vẫn hiện trong lần `status` sau. Các quy tắc:

- Object `new` được chọn nhận `oid` (nếu chưa có) và đi vào layer của entity.
- Object `deleted` được chọn bị gỡ khỏi snapshot, ở layer **mà HEAD đang ghi nó** (không phải layer đang active).
- Object `moved` được chọn đổi layer trong snapshot.
- `layer-modified` được chọn cập nhật `props` của layer.
- Commit có cha là HEAD hiện tại (hoặc hai cha nếu đang hoàn tất merge). Nếu cây mới giống hệt cây HEAD thì từ chối với "không có gì để commit".
- Không được phép commit khi `sync.json` và điểm đồng bộ trong bản vẽ lệch nhau (plan §6.9, kịch bản S14).

---

## 9. Generation và tổ tiên

`generation(c) = 0` nếu `c` không có cha; ngược lại `1 + max(generation(p))`. Server lưu `generation` trong bảng `commits`. Client tính khi cần (từ kho cục bộ). Hai bên dùng cùng định nghĩa nên `mergeBase` cho cùng kết quả.

`isAncestor(a, b)`: `a` là `b` hoặc đi ngược từ `b` theo cha tới được `a`. Có thể cắt tỉa: không duyệt commit có `generation < generation(a)`.

---

## 10. Mã lỗi

Mọi lỗi API có dạng `{"error":{"code":"…","message":"…","details":{…}}}`. `code` là chuỗi ổn định (client dựa vào nó), `message` là tiếng Việt cho người đọc.

| HTTP | `code` | Khi nào |
|---|---|---|
| 400 | `bad_request` | tham số hoặc thân yêu cầu sai dạng |
| 401 | `unauthenticated` | chưa đăng nhập hoặc token sai/hết hạn/bị thu hồi |
| 403 | `forbidden` | đủ quyền xem nhưng không đủ quyền cho việc này (kèm `details.required`) |
| 403 | `protected_branch` | (P7) nhánh bị bảo vệ |
| 404 | `not_found` | không tồn tại **hoặc** repo private mà người gọi không có quyền Read |
| 404 | `unknown_commit` | `want` chứa commit không có |
| 409 | `non_fast_forward` | push không phải fast-forward (kèm `details.current`) |
| 409 | `ref_exists` | tạo nhánh đã có |
| 409 | `default_branch` | xóa nhánh mặc định |
| 409 | `conflict` | trùng tên (tài khoản, repo, team…); pull request đang mở cùng cặp nhánh |
| 409 | `merge_conflict` | (P7-01) merge pull request trên server gặp xung đột (kèm `details.conflicts`: tối đa 50 phần tử `{oid, layer, kind}`, và `details.count`); hãy pull về giải trong AutoCAD |
| 400 | `invalid_token` | (P3-11, P3-12) mã xác thực email, đặt lại mật khẩu hay phiếu OAuth sai, đã dùng hoặc hết hạn |
| 403 | `signup_closed` | (P3-11) site admin đã đóng đăng ký (`SIGNUP_MODE=closed`) |
| 403 | `email_not_verified` | (P3-11) việc này cần email đã xác thực (tạo repo, tạo tổ chức, push, tải object lên) |
| 409 | `sole_org_owner` | (P3-13) xóa tài khoản khi đang là chủ duy nhất của một tổ chức (kèm `details.orgs`) |
| 413 | `payload_too_large` | lô object quá lớn |
| 422 | `bad_object` | object sai (kèm `details.reason`: `bad_hash_format`, `hash_mismatch`, `not_canonical`, `bad_schema`, `missing_reference`, `bad_reference_kind`, `author_mismatch`, `tree_invariant`) |
| 422 | `validation_failed` | dữ liệu không đúng quy tắc (kèm `details.fields`) |
| 429 | `rate_limited` | đăng nhập sai, đăng ký, gửi mail hay truy cập ẩn danh quá nhiều (kèm header `Retry-After`) |
| 500 | `internal` | lỗi không lường trước; kèm `details.requestId`; chi tiết chỉ ở log |

Dữ liệu sai schema ở phía client (`core-ts`, `CadGit.Core`) dùng **cùng mã `bad_object` với `details.reason`** như bảng trên (thiếu trường, sai kiểu, ngoài miền → `bad_schema`), không có mã client riêng (chốt 22/10/2026). Blob có thân quá 1 MiB là `entity_too_large` (format.md §6); server PHẢI kiểm giới hạn này giống client.

Phía client: `dirty_conflict`, `sync_mismatch`, `lossy_write` (ghi working tree DXF sẽ làm mất entity/object hoặc không biểu diễn đúng được, D37), `not_canonical`, `number_out_of_range`, `entity_too_large`, `invalid_snapshot`, `units_mismatch` là mã lỗi của `CadGit.Core`/`core-ts`, không phải mã HTTP.
