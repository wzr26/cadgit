# spec/format.md — Định dạng object và mã băm (phiên bản 1)

> **Trạng thái:** ĐÃ DUYỆT 21/10/2026 (P0-02). Chỉ PM được sửa. Worker thấy sai hoặc thiếu thì ghi vào báo cáo, không tự sửa.
> **Mục đích:** hai bản cài đặt độc lập (TypeScript ở `core-ts`, C# ở `CadGit.Core`) phải cho ra **cùng từng byte** và **cùng mã băm** từ cùng một dữ liệu. Mọi quy tắc dưới đây tồn tại vì lý do đó.
> **Từ khóa:** PHẢI, KHÔNG ĐƯỢC, NÊN theo nghĩa thông thường của đặc tả kỹ thuật.
> Đọc kèm: `docs/plan/plan.md` §6.1–6.5, `spec/protocol.md`.
> Làm rõ 16/11/2026 (PM, không đổi định dạng, không đổi vector): góc của `Arc` đo trong OCS (mục 6); bề rộng đỉnh của `Polyline2d` không được version (mục 4.3).

---

## 1. Ba loại object

Mọi thứ được lưu trong kho là một **object** có `kind` ∈ {`blob`, `tree`, `commit`} và một **mã băm**.

| kind | Nội dung | Ví dụ |
|---|---|---|
| `blob` | Nội dung đã chuẩn hóa của **một entity** (hình học và thuộc tính, không có layer) | Một đường thẳng |
| `tree` | Có ba loại, phân biệt bằng trường `t`: `root` (danh sách layer), `layer` (một layer và các bucket của nó), `bucket` (danh sách object trong một nhóm oid) | |
| `commit` | Trỏ tới cây gốc, có 0–2 commit cha, tác giả, lời nhắn, thời gian | |

Mọi object đều có trường `v` (số nguyên, hiện là `1`). Bản đọc gặp `v` khác `1` PHẢI từ chối, không đoán.

---

## 2. JSON chuẩn hóa (canonical JSON)

Nội dung của mỗi object là một chuỗi JSON chuẩn hóa, mã hóa **UTF-8, không BOM**. Quy tắc:

1. **Object**: `{`, các cặp `"khóa":giá_trị` ngăn cách bằng `,`, `}`. Không có khoảng trắng hay xuống dòng ở bất kỳ đâu. Các khóa **sắp xếp theo thứ tự byte UTF-8 tăng dần** (với khóa chỉ gồm ASCII thì chính là thứ tự bảng mã: chữ in hoa đứng trước chữ thường).
2. **Mảng**: `[`, các phần tử ngăn cách bằng `,`, `]`. Giữ nguyên thứ tự.
3. **Chuỗi**: đặt trong `"`. Chuẩn hóa **NFC** trước khi ghi. Escape:
   - `"` → `\"`, `\` → `\\`
   - 0x08 → `\b`, 0x0C → `\f`, 0x0A → `\n`, 0x0D → `\r`, 0x09 → `\t`
   - các mã điều khiển còn lại dưới 0x20 → `\u00xx`, `xx` là **hai chữ số hex viết thường** (ví dụ `\u001f`)
   - **mọi ký tự khác ghi nguyên văn** (kể cả ký tự không phải ASCII, `/`, 0x7F, U+2028, U+2029). KHÔNG ĐƯỢC escape chúng.
   - Chuỗi chứa surrogate lẻ (không thành cặp hợp lệ) là **không hợp lệ**, từ chối.
4. **Số**: chỉ **số nguyên** hệ thập phân. Không dấu `+`, không số 0 đứng đầu, không dấu chấm, không mũ. Số 0 ghi `0` (không bao giờ `-0`). Giá trị tuyệt đối PHẢI ≤ 9007199254740991 (2⁵³ − 1).
5. **true/false**: ghi `true`, `false`. **`null` KHÔNG ĐƯỢC xuất hiện** trong object. Trường không có giá trị thì bỏ hẳn.
6. Trường có **giá trị mặc định thì bỏ hẳn** khỏi JSON (mỗi trường ghi rõ mặc định ở mục 6). Một bên ghi giá trị mặc định còn bên kia bỏ qua sẽ làm mã băm lệch nhau.

Cả hai bản cài đặt PHẢI tự viết bộ ghi (writer) theo đúng các quy tắc trên, KHÔNG dựa vào `JSON.stringify` hay `Newtonsoft.Json` để ghi, vì các thư viện đó khác nhau ở chuỗi escape. Khi **đọc** một object (từ server, từ đĩa), bản cài đặt PHẢI kiểm tra rằng chuỗi nhận được **đúng bằng** chuỗi chuẩn hóa của chính nó (đọc → ghi lại → so sánh từng byte). Khác một byte là `not_canonical`.

---

## 3. Số thực → số nguyên (lượng tử hóa)

Bản vẽ AutoCAD dùng số thực 64-bit. Số thực KHÔNG BAO GIỜ đi vào object. Mọi giá trị được đổi thành số nguyên bằng các hàm sau, dùng **đúng phép tính số thực IEEE 754 binary64** (cả JavaScript lẫn C# đều cho kết quả giống nhau với các phép này).

### 3.1 `roundHalfEven(v)`

```
require v là số hữu hạn (không NaN, không ±Infinity), |v| < 2^52
f = floor(v)
d = v - f                    // chính xác trong binary64 khi |v| < 2^52
nếu d < 0.5 : r = f
nếu d > 0.5 : r = f + 1
nếu d = 0.5 : r = f nếu f chẵn, ngược lại f + 1
nếu r = 0   : trả về 0 (không bao giờ -0)
```

Giá trị kiểm tra: `0.5→0`, `1.5→2`, `2.5→2`, `-0.5→0`, `-1.5→-2`, `-2.5→-2`, `0.4999999999999999→0`, `2.5000000000000004→3`.

Không dùng `Math.round` của JavaScript (làm tròn nửa lên) hay `Math.Round` của C# mà không đặt chế độ; viết hàm trên cho cả hai.

### 3.2 `q6(x)` và `q9(x)`

- `q6(x) = roundHalfEven(x * 1000000)`: **tọa độ, độ dài, chiều cao, bán kính** (đơn vị 1e-6 của đơn vị bản vẽ; bản vẽ tính bằng mét thì là micromet).
- `q9(x) = roundHalfEven(x * 1000000000)`: **góc, tỉ lệ, bulge, thành phần vectơ pháp tuyến, hệ số**.
- Kết quả có giá trị tuyệt đối vượt 2⁵³ − 1 là lỗi `number_out_of_range`: từ chối entity đó, không ghi bậy.
- **Làm rõ (PM, 22/10/2026):** `roundHalfEven` đòi `|v| < 2⁵²` (mục 3.1), nên đầu vào `x` của `q6`/`q9` mà `x·10⁶` hoặc `x·10⁹` có `|v| ≥ 2⁵²` cũng là `number_out_of_range`. Hai điều kiện cùng có hiệu lực, điều kiện chặt hơn thắng. Với `q6` nghĩa là tọa độ phải nhỏ hơn khoảng 4,5·10⁹ đơn vị bản vẽ.

Hằng số `1000000` và `1000000000` đều biểu diễn chính xác trong binary64. Phép nhân là một phép duy nhất, không được thay bằng chia hay nhân hai bước.

### 3.3 Góc

Góc là radian. `angle(a)` chuẩn hóa về [0, 2π):

```
TWO_PI = 2 * π (binary64: 6.283185307179586)
a1 = a - TWO_PI * floor(a / TWO_PI)
n  = q9(a1)
nếu n >= 6283185307 : n = 0         // 6283185307 = q9(TWO_PI)
trả về n
```

Giá trị kiểm tra: `angle(0)=0`, `angle(π/2)=1570796327`, `angle(-π/2)=4712388980`, `angle(2π)=0`, `angle(7)=716814693`, `angle(-1e-20)=0`.

Góc xiên (`oblique`) của Text **không** chuẩn hóa: ghi `q9` có dấu như AutoCAD báo.

### 3.4 Vectơ pháp tuyến (`normal`)

Entity phẳng có hệ tọa độ đối tượng (OCS) xác định bởi vectơ pháp tuyến. Ghi `normal = [q9(nx), q9(ny), q9(nz)]`. Nếu bằng `[0,0,1000000000]` (mặc định) thì **bỏ hẳn** trường `normal`.

---

## 4. Tên, chuỗi và thuộc tính chung

### 4.1 Hai hàm gấp chữ

Chỉ gấp chữ **ASCII**, không đụng ký tự nào khác (để C# và JavaScript không khác nhau ở `ß`, `İ`, ký tự Việt…):

- `lowerAscii(s)`: đổi `A–Z` thành `a–z`.
- `upperAscii(s)`: đổi `a–z` thành `A–Z`.

Hệ quả cần biết: hai layer chỉ khác nhau ở chữ hoa/thường **không phải ASCII** bị coi là khác nhau trong cadgit, dù AutoCAD có thể coi là một. Đây là giới hạn đã biết của phiên bản 1.

### 4.2 Khóa layer

`layerKey(name) = upperAscii(NFC(name))`. Layer `Nha` và `NHA` cùng một layer. Tên hiển thị gốc lưu trong layer tree (trường `name`).

### 4.3 Màu, linetype, lineweight

Ba trường này có ở `props` của **mọi entity** (luôn ghi, không có mặc định) và ở `props` của layer.

| Trường | Giá trị hợp lệ |
|---|---|
| `color` | `bylayer`, `byblock`, `aci:N` (N từ 1 đến 255), `rgb:R,G,B` (mỗi số 0–255, không có khoảng trắng). Layer chỉ được dùng `aci:` hoặc `rgb:` |
| `linetype` | `bylayer`, `byblock`, hoặc tên linetype đã qua `lowerAscii(NFC(tên))` (ví dụ `continuous`, `dashed`). Layer: không dùng `bylayer`/`byblock` |
| `lineweight` | `bylayer`, `byblock`, `default`, hoặc `lw:N` với N là số nguyên 0–211 (đơn vị 1/100 mm). Layer: không dùng `bylayer`/`byblock` |

Ánh xạ từ AutoCAD: ACI 256 → `bylayer`, ACI 0 → `byblock`; phương pháp màu `ByColor` → `rgb:`; `LineWeight.ByLayer/ByBlock/ByLineWeightDefault` → `bylayer`/`byblock`/`default`.

**Không được version ở phiên bản 1** (không nằm trong object, nên thay đổi chúng không sinh commit): `ltscale`, độ trong suốt, plot style, material, độ dày (`thickness`), hyperlink, extension dictionary, XData của ứng dụng khác, trạng thái hiển thị của layer (on/off, freeze, lock), **bề rộng đầu/cuối từng đỉnh của `Polyline2d`** (khác `LWPolyline`, có `sw`/`ew`).

### 4.4 Định danh `oid`

`oid` là UUID phiên bản 4 viết thường: `^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`. **Bucket** của một oid là hai ký tự hex đầu của nó.

---

## 5. Mã băm

```
hash(kind, body) = hex_thường( SHA-256( UTF8("cadgit/" + kind + "/v1\n") ++ UTF8(body) ) )
```

- `kind` là một trong `blob`, `tree`, `commit`. `\n` là một byte 0x0A. `body` là chuỗi JSON chuẩn hóa của mục 2.
- Kết quả là **64 ký tự hex thường**. Giao diện hiển thị 8 ký tự đầu.
- Thêm tiền tố `kind` để một blob không bao giờ có cùng mã băm với một cây trùng nội dung.

---

## 6. Blob: schema từng kiểu entity (`type`)

Blob có dạng `{"geom":{…},"props":{…},"type":"<Kiểu>","v":1}`.

**Layer KHÔNG nằm trong blob** (layer là đường dẫn trong cây). Nhờ vậy đổi layer mà không sửa hình giữ nguyên mã băm blob.

Ký hiệu: `pt3` = `[q6(x), q6(y), q6(z)]`. `n3` = vectơ `[q9,q9,q9]`. `ang` = kết quả của `angle()`. `str` = chuỗi NFC. Cột "Mặc định" là giá trị mà khi gặp thì **bỏ trường**. Trường không có cột Mặc định là bắt buộc.

Tọa độ lấy theo hệ mà API AutoCAD.NET báo, cụ thể: hệ thế giới (WCS) cho mọi kiểu **trừ** `LWPolyline` và `Polyline2d`, dùng hệ tọa độ đối tượng (OCS) cộng `elevation` và `normal`. Việc đổi hệ tọa độ là việc của bộ chuyển đổi trong plugin, không phải của `core`.

| `type` | Trường `geom` | Ghi chú |
|---|---|---|
| `Line` | `start: pt3`, `end: pt3` | |
| `Point` | `position: pt3` | |
| `Circle` | `center: pt3`, `radius: q6` (> 0), `normal: n3` (mặc định `[0,0,1e9]`) | |
| `Arc` | `center: pt3`, `radius: q6` (> 0), `startAngle: ang`, `endAngle: ang`, `normal: n3` (mặc định) | cung ngược chiều kim đồng hồ từ `startAngle` tới `endAngle`; hai góc đo từ trục X của **OCS** (hệ xác định bởi `normal`, mục 3.4), nhìn từ phía đầu mũi `normal`; `center` là WCS |
| `Ellipse` | `center: pt3`, `majorAxis: pt3` (vectơ, độ dài là bán trục lớn), `radiusRatio: q9` (0 < r ≤ 1e9), `closed: true` (mặc định bỏ; chỉ ghi khi là ellipse đầy đủ), `startParam: ang` và `endParam: ang` (chỉ ghi khi **không** closed), `normal: n3` (mặc định) | ellipse đầy đủ nếu `end - start` nằm trong 1e-9 của 2π: ghi `closed:true`, bỏ hai tham số |
| `LWPolyline` | `vertices: [[x,y,bulge,sw,ew], …]` với `x,y,sw,ew` là q6 và `bulge` là q9 (`sw`/`ew` là bề rộng đầu/cuối đoạn), ít nhất 1 đỉnh. `closed: true` (mặc định bỏ). `elevation: q6` (mặc định 0, bỏ). `normal: n3` (mặc định) | đỉnh trong OCS |
| `Polyline2d` | `vertices: [[x,y,bulge], …]` (q6, q6, q9), `closed`, `elevation`, `normal` như trên | chỉ loại `SimplePoly`; fit-curve/spline-fit là `unsupported` |
| `Polyline3d` | `vertices: [pt3, …]`, `closed: true` (mặc định bỏ) | chỉ loại `SimplePoly` |
| `Text` | `position: pt3`, `height: q6`, `rotation: ang`, `contents: str` (nguyên văn, một dòng), `style: str` (đã `lowerAscii`), `widthFactor: q9` (mặc định `1000000000`), `oblique: q9` (mặc định 0), `hAlign: int` (mặc định 0), `vAlign: int` (mặc định 0), `alignPoint: pt3` (chỉ ghi khi `hAlign` hoặc `vAlign` khác 0), `mirrorX: true` (mặc định bỏ), `mirrorY: true` (mặc định bỏ), `normal: n3` (mặc định) | `hAlign`/`vAlign` là giá trị enum `TextHorizontalMode`/`TextVerticalMode` của AutoCAD |
| `MText` | `location: pt3`, `width: q6` (0 nếu không đặt, mặc định 0, bỏ), `height: q6`, `rotation: ang`, `contents: str` (nguyên văn, kể cả mã định dạng như `\P`, `{\f…}`), `style: str` (đã `lowerAscii`), `attachment: int` 1–9 (mặc định 1), `normal: n3` (mặc định) | không "hiểu" mã định dạng ở phiên bản 1 |

**Giới hạn đã biết (B4, 12/11/2026):** đường DXF (`CadGit.Dxf`, netDxf) đọc POLYLINE 2D kiểu cũ thành `LWPolyline`, còn plugin trong AutoCAD giữ `Polyline2d`. Cùng một bản vẽ, nhập qua DXF và đọc trong AutoCAD cho ra kiểu object và hash khác nhau. Không trộn hai đường cho cùng một repo; muốn thống nhất phải đổi định dạng (cần chủ dự án duyệt).

Kiểu chưa nằm trong bảng (Hatch, BlockReference, Dimension, Spline, Region, Image…) là **`unsupported`** ở phiên bản 1: không đi vào object, `CG_STATUS` báo cảnh báo (`docs/plan/plan.md` §6.5).

**Giới hạn:** thân blob ≤ 1 MiB; `contents` ≤ 100.000 ký tự; số đỉnh ≤ 100.000. Vượt thì từ chối entity với lỗi `entity_too_large`.

**`alignPoint` của `Text`** (làm rõ 22/10/2026): **bắt buộc** khi `hAlign` hoặc `vAlign` khác 0 (AutoCAD luôn có điểm căn lề khi căn lề khác trái–đường cơ sở), và **không được có** khi cả hai bằng 0. Blob vi phạm bị từ chối (`bad_object`, `bad_schema`).

**Gấp tên (làm rõ 22/10/2026).** Mọi tên theo quy tắc `lowerAscii(NFC(tên))`, thứ tự **NFC trước rồi mới gấp chữ**: áp dụng cho `style` của `Text`/`MText` giống như `linetype` ở mục 4.3. (Thứ tự có ảnh hưởng: `A` + dấu huyền rời → NFC ra `À` rồi giữ nguyên; gấp trước rồi NFC sau ra `à`.)

**Tài nguyên theo tên.** `style` và `linetype` ghi **đúng tên gốc** đã `lowerAscii`, kể cả khi bản vẽ đích không có tài nguyên đó (xem plan §6.9): việc thay thế tạm là việc của plugin, không đổi nội dung blob.

---

## 7. Cây

### 7.1 Bucket

```
{"objects":[[oid, blobHash], …],"t":"bucket","v":1}
```

`objects` sắp tăng dần theo `oid` (so byte), không trùng, **không rỗng**. Mọi `oid` trong một bucket có cùng hai ký tự hex đầu (= khóa bucket mà layer tree gán cho nó).

### 7.2 Layer tree

```
{"buckets":[[key, bucketHash], …],"name":"Nha","props":{…},"t":"layer","v":1}
```

- `key`: hai ký tự hex thường. `buckets` sắp tăng dần theo `key`, không trùng. `buckets` rỗng được phép (layer được theo dõi nhưng chưa có object).
- `name`: tên layer, giữ cách viết hoa/thường gốc, 1–255 ký tự, KHÔNG chứa `< > / \ " : ; ? * | , = ` hay ký tự điều khiển.
- `props`: thuộc tính của **chính layer** (version, xem plan D14): `color`, `linetype`, `lineweight` (bắt buộc, theo mục 4.3) và `description: str` (≤ 255 ký tự, bỏ nếu rỗng).

### 7.3 Root

```
{"layers":[[KEY, layerTreeHash], …],"t":"root","v":1}
```

`KEY = layerKey(name)` của layer tree được trỏ tới. `layers` sắp tăng dần theo `KEY` (so byte), không trùng. Cây rỗng (repo mới, chưa theo dõi layer nào) có `layers` rỗng.

### 7.4 Bất biến của cây

Một cây hợp lệ PHẢI thỏa các điều kiện sau. `core-ts` và `CadGit.Core` đều kiểm tra, server từ chối bằng `422 bad_object` nếu vi phạm.

1. Mỗi `oid` xuất hiện **tối đa một lần** trong toàn bộ cây (không nằm ở hai layer).
2. Bucket của mỗi `oid` đúng bằng hai ký tự đầu của `oid`.
3. Mọi danh sách đúng thứ tự sắp xếp và không có phần tử trùng.
4. Không có bucket rỗng (layer rỗng thì `buckets` là `[]`).
5. Loại của mỗi tham chiếu đúng: root → layer tree, layer tree → bucket, bucket → blob. (Chỉ kiểm tra được khi có đối tượng được trỏ tới; xem protocol §3.)
6. `KEY` của root khớp `layerKey(name)` của layer tree.

### 7.5 Dựng cây từ ảnh chụp (snapshot) và ngược lại

Hai phía dùng cùng định nghĩa **snapshot** (cũng là đơn vị đầu vào của merge, xem protocol §6):

```
Snapshot = {
  "layers":  { "<KEY>": { "name": str, "props": {…} }, … },
  "objects": { "<oid>": { "layer": "<KEY>", "blob": "<hash>" }, … }
}
```

`buildTree(snapshot)` dựng ra cây theo đúng 7.1–7.3 (mỗi layer một layer tree, mỗi nhóm oid không rỗng một bucket) và trả về hash gốc cùng danh sách object mới. `flatten(rootHash)` làm ngược lại. Hai hàm PHẢI nghịch đảo của nhau: `flatten(buildTree(s)) = s`.

---

## 8. Commit

```
{"author":{"id":12,"name":"Thăm dò"},"message":"…","parents":[…],"time":"2026-10-16T09:00:00Z","tree":"<rootHash>","v":1}
```

- `parents`: 0 phần tử (commit đầu tiên), 1 (thường), hoặc 2 (merge), không trùng nhau. Merge: `parents[0]` là nhánh được gộp vào (ours), `parents[1]` là nhánh được kéo về (theirs).
- `author.id`: số nguyên dương, id tài khoản người dùng trên server. `author.name`: 1–200 ký tự, tên hiển thị lúc commit.
- `message`: sau NFC, 1–5000 ký tự và không chỉ gồm khoảng trắng.
- `time`: UTC, đúng dạng `YYYY-MM-DDTHH:MM:SSZ` (không phần thập phân). Chỉ để hiển thị; thứ tự thật dựa vào đồ thị cha–con.
- `tree`: hash của root.

---

## 9. Ví dụ chuẩn có mã băm thật

Các ví dụ này được tính bằng một bản cài đặt độc lập nhỏ (không phải `core-ts`). **Worker PHẢI cho `core-ts` và `CadGit.Core` tái tạo đúng từng byte và từng hash** trước khi làm bất kỳ việc gì khác. Nếu không khớp, lỗi nằm ở bản cài đặt của worker hoặc ở đặc tả này: báo PM, không "sửa cho khớp".

### 9.1 Làm tròn và góc

| Hàm | Vào | Ra |
|---|---|---|
| `roundHalfEven` | 0.5, 1.5, 2.5, -0.5, -1.5, -2.5 | 0, 2, 2, 0, -2, -2 |
| `roundHalfEven` | 0.4999999999999999, 2.5000000000000004 | 0, 3 |
| `q6` | 1, 10.5, -3.25, 0.1234565, 2700.0000004 | 1000000, 10500000, -3250000, 123456, 2700000000 |
| `angle` | 0, π/2, -π/2, 2π, 7, -1e-20 | 0, 1570796327, 4712388980, 0, 716814693, 0 |

### 9.2 Blob

**E1 — Line** từ (1; 2; 0) đến (5; 2; 0), props mặc định:

```
{"geom":{"end":[5000000,2000000,0],"start":[1000000,2000000,0]},"props":{"color":"bylayer","linetype":"bylayer","lineweight":"bylayer"},"type":"Line","v":1}
blob hash = ba9bad7c8185c565e8d7fc05b7125d949d4b6f156ee0136c2cdb04aff9445d51
```

**E2 — Circle** tâm (10,5; -3,25; 0), bán kính 2,5, `color=aci:3`, `linetype=continuous`, `lineweight=lw:25`:

```
{"geom":{"center":[10500000,-3250000,0],"radius":2500000},"props":{"color":"aci:3","linetype":"continuous","lineweight":"lw:25"},"type":"Circle","v":1}
blob hash = e98b6b3199250758aefccd5103832037fe60d51bc8c0f9f4e584991569ac611b
```

**E3 — Arc** tâm (0;0;0), bán kính 1, từ góc 0 đến π/2:

```
{"geom":{"center":[0,0,0],"endAngle":1570796327,"radius":1000000,"startAngle":0},"props":{"color":"bylayer","linetype":"bylayer","lineweight":"bylayer"},"type":"Arc","v":1}
blob hash = 128a59f94e8d14c46688cae21174d7688ed37a58cbcecaddcfe1efecc5514b66
```

**E4 — LWPolyline** khép kín, 3 đỉnh (0;0), (10;0) có bulge 0,414213562, (10;10), màu `rgb:255,128,0`:

```
{"geom":{"closed":true,"vertices":[[0,0,0,0,0],[10000000,0,414213562,0,0],[10000000,10000000,0,0,0]]},"props":{"color":"rgb:255,128,0","linetype":"bylayer","lineweight":"bylayer"},"type":"LWPolyline","v":1}
blob hash = 360234e1ba8ae4ee9bd8ad0987bb5a3ac3ba3bac34d55e1d955b8eda96ac7f9f
```

**E5 — Text** `Nhà A` tại (100; 200; 0), cao 2,5, góc 0, style `Standard`:

```
{"geom":{"contents":"Nhà A","height":2500000,"position":[100000000,200000000,0],"rotation":0,"style":"standard"},"props":{"color":"bylayer","linetype":"bylayer","lineweight":"bylayer"},"type":"Text","v":1}
blob hash = 57b1b876845efe6f3289f8d7f4297932a1a218987de9aa6b248e917ed227fb72
```

Chuỗi `Nhà A` viết dạng tổ hợp (`à` là một ký tự) và dạng phân rã (`a` cộng dấu huyền `U+0300`) PHẢI cho cùng một thân blob nhờ chuẩn hóa NFC.

### 9.3 Cây và commit

`oid` dùng trong ví dụ: `3f2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f` (bucket `3f`). Object E1 nằm ở layer `Nha`.

```
bucket   {"objects":[["3f2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f","ba9bad7c8185c565e8d7fc05b7125d949d4b6f156ee0136c2cdb04aff9445d51"]],"t":"bucket","v":1}
         hash = d99a462d3a5fa7a2878218b4d2f30ad909195f604a0dcab6e601032a5a06abe2

layer    {"buckets":[["3f","d99a462d3a5fa7a2878218b4d2f30ad909195f604a0dcab6e601032a5a06abe2"]],"name":"Nha","props":{"color":"aci:3","linetype":"continuous","lineweight":"default"},"t":"layer","v":1}
         hash = 3ba967e21bef9a3af2bc768761ddd34caefdb500d5fadeee60530f7a7afd85aa

root     {"layers":[["NHA","3ba967e21bef9a3af2bc768761ddd34caefdb500d5fadeee60530f7a7afd85aa"]],"t":"root","v":1}
         hash = edb0968d7ddce177659b2f23bdea43dab68d8f86a8b3ff7b5d4c0a046311ee40

commit   {"author":{"id":12,"name":"Thăm dò"},"message":"Hiện trạng 01/2020","parents":[],"time":"2026-10-16T09:00:00Z","tree":"edb0968d7ddce177659b2f23bdea43dab68d8f86a8b3ff7b5d4c0a046311ee40","v":1}
         hash = fc7b5d6811e36a6b6a4bbd079e429c577e059208206cb05ec25c2a6d7b1e680c
```

(Bucket, layer và root đều dùng `kind = tree` khi tính hash.)

---

## 10. Working tree dạng JSON (`cadgit-wt/1`)

Dùng cho `JsonWorkingTree` (test, e2e). Là cách mô phỏng một bản vẽ **không cần AutoCAD**.

```json
{
  "format": "cadgit-wt/1",
  "units": "m",
  "syncCommit": null,
  "layers": { "NHA": { "name": "Nha", "props": { "color": "aci:3", "linetype": "continuous", "lineweight": "default" } } },
  "entities": [
    { "handle": "1A", "layer": "NHA", "xdata": { "oid": "3f2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f" },
      "type": "Line",
      "geom": { "start": [1, 2, 0], "end": [5, 2, 0] },
      "props": { "color": "bylayer", "linetype": "bylayer", "lineweight": "bylayer" } }
  ]
}
```

- `geom` có **đúng tên trường** như mục 6 nhưng giá trị là **số thực của bản vẽ** (mét, radian), không lượng tử: tọa độ `1`, không phải `1000000`. Việc lượng tử do `CadGit.Core` làm, đúng như khi đọc từ AutoCAD. Quy ước: mọi trường mà mục 6 gọi là `q6` được đọc là số thực; `q9` và `ang` cũng vậy (góc bằng radian; bulge và tỉ lệ là số thực thuần). Trường có giá trị mặc định có thể có hoặc không có.
- `handle`: chuỗi bất kỳ, duy nhất trong file (mô phỏng handle AutoCAD).
- `xdata.oid`: có hoặc không. Hai entity cùng `xdata.oid` mô phỏng lệnh COPY (plan §6.1).
- Entity thuộc kiểu không hỗ trợ: `{"handle":…,"layer":…,"type":"Hatch"}` không có `geom`, được đếm là `unsupported`.
- `syncCommit`: hash commit mà bản vẽ phản ánh (hoặc `null`). Mô phỏng NOD của DWG.
- `units`: `mm`, `cm`, `m`, `km`, `in`, `ft`… (chốt lúc tạo repo, plan D15).

---

## 11. Cấu trúc `spec/vectors/` (hợp đồng giữa C# và TypeScript)

`P1-01` sinh ra, PM kiểm tra độc lập rồi **đóng băng**; từ đó không ai được sửa nếu chưa có quyết định của PM.

| Thư mục | Nội dung mỗi file | Dùng để kiểm tra |
|---|---|---|
| `canonical/numbers.json` | mảng `{"fn":"roundHalfEven"\|"q6"\|"q9"\|"angle","in":số,"out":số nguyên}` | lượng tử hóa (≥ 40 ca) |
| `canonical/strings.json` | mảng `{"in":chuỗi,"out":chuỗi_đã_ghi}`; `out` là chuỗi JSON **kèm cặp dấu nháy ngoài** (làm rõ 22/10/2026), đúng bằng kết quả của hàm ghi chuỗi | escape, NFC, Unicode (≥ 15 ca) |
| `canonical/entities.json` | mảng `{"name","in":{type,geom,props},"body":chuỗi,"hash":hex}` với `in` là dạng working tree của mục 10 (không có handle) | chuyển entity → blob, mọi kiểu ở mục 6 (≥ 30 ca) |
| `canonical/rejects.json` | mảng `{"name","in":…,"error":mã}` | dữ liệu phải bị từ chối (NaN, vượt miền, `-0`, surrogate lẻ, vi phạm bất biến…) |
| `tree/*.json` | `{"name","snapshot":Snapshot,"objects":[{kind,body,hash}…],"root":hex}` | `buildTree` và `flatten` |
| `merge/*.json` | định dạng ở `spec/protocol.md` §6.6 | gộp 3 chiều (≥ 25 ca) |
| `mergebase/*.json` | `{"name","parents":{"<hash>":["<hash>",…]},"a","b","expected":hash\|null}` | tìm tổ tiên chung (≥ 10 ca) |
| `resolve/*.json` | `{"name","merged":Snapshot,"conflict":…,"choice":"keep-ours\|take-theirs\|keep-both","newOid":str\|null,"expected":Snapshot}` | giải xung đột (≥ 10 ca) |
| `diff/*.json` | `{"name","from":Snapshot,"to":Snapshot,"changes":[…],"layerChanges":[…]}` | diff (định dạng ở protocol §7) |

Các hash trong vector PHẢI là kết quả thật của `core-ts`, và mục 9 của file này PHẢI nằm trong `entities.json` và `tree/` như các ca đầu tiên.
