# Điều khoản dịch vụ cadgit

> Phiên bản: **1** · Ngày hiệu lực: `<ngay-thang-nam>`.
> Bên cung cấp dịch vụ: `<ten-phap-nhan>` · Liên hệ: `<email-lien-he>`.

## 1. Ai được dùng

Ai cũng được tạo tài khoản (email + mật khẩu, hoặc Google/GitHub).
Phải xác thực email trước khi tạo repo hay đẩy commit. Site admin của
bản tự cài có thể đóng đăng ký công khai.

## 2. Tài khoản của bạn

- Bạn giữ bí mật mật khẩu và access token. Token cho plugin/CLI chỉ
  hiện **một lần** khi tạo; mất thì thu hồi và tạo lại.
- Một email cho một tài khoản. Không mạo danh người khác (server từ
  chối `author` giả).
- Bạn tự xóa được tài khoản trong cài đặt; tên đăng nhập được giải
  phóng cho người khác dùng, repo cá nhân bị xóa theo.

## 3. Nội dung của bạn

Bạn **giữ mọi quyền** với bản vẽ và nội dung trong repo của mình.
cadgit chỉ lưu trữ, hiển thị và truyền tải nội dung để vận hành dịch vụ
(phiên bản từng object, lịch sử commit, diff trên bản đồ). Repo `public`
thì ai cũng xem được; repo `private` chỉ người có quyền mới thấy (người
không có quyền nhận `404`).

## 4. Hành vi cấm

Không dùng cadgit để lưu trữ nội dung vi phạm pháp luật, mã độc, hoặc
tấn công dịch vụ (quét, vượt giới hạn tần suất, chia sẻ token bừa bãi).
Vi phạm thì tài khoản có thể bị khóa; phiên và token mất hiệu lực ngay.

## 5. Đình chỉ và giới hạn trách nhiệm

- Dịch vụ cung cấp "nguyên trạng", không bảo hành tính liên tục dữ
  liệu: **bạn tự sao lưu** (xem `docs/manual/cai-dat.md` mục sao lưu DB).
- Trách nhiệm của bên cung cấp giới hạn ở phạm vi pháp luật cho phép;
  không chịu thiệt hại gián tiếp do mất dữ liệu.
- Không có force push: lịch sử commit không xóa được, kể cả khi bạn muốn.

## 6. Thay đổi điều khoản

Điều khoản sửa đổi thì số phiên bản tăng; tài khoản mới đồng ý bản mới
khi đăng ký. Thay đổi lớn sẽ thông báo trên web trước ngày hiệu lực.

## 7. Liên hệ

Mọi câu hỏi về điều khoản này gửi về `<email-lien-he>`.
