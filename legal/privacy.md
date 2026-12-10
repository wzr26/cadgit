# Chính sách quyền riêng tư cadgit

> Viết theo tinh thần Nghị định 13/2023/NĐ-CP về bảo
> vệ dữ liệu cá nhân: chỉ thu dữ liệu cần để chạy dịch vụ, nói rõ lưu ở
> đâu, giữ bao lâu, xóa thế nào.
> Bên kiểm soát dữ liệu: `<ten-phap-nhan>` · Liên hệ: `<email-lien-he>`.

## 1. Dữ liệu thu thập và mục đích

| Dữ liệu | Để làm gì | Bảng/cột trong DB |
|---|---|---|
| Tên đăng nhập, tên hiển thị | Định danh, ghi tác giả commit | `accounts.login`, `accounts.display_name` |
| Email (+ trạng thái xác thực) | Đăng nhập, gửi mail xác thực/đặt lại | `users.email`, `users.email_verified_at` |
| Mật khẩu **đã băm** (scrypt) | Kiểm tra đăng nhập (không bao giờ lưu mật khẩu thô) | `users.password_hash` |
| Phiên đăng nhập (**bản băm**) | Giữ đăng nhập | `sessions.token_hash` |
| Access token (**bản băm** + vài ký tự đầu) | Plugin/CLI gọi API | `access_tokens.token_hash`, `.prefix`, `.name` |
| Mã xác thực/đặt lại (**bản băm**) | Xác thực email, quên mật khẩu (dùng một lần, hết hạn) | `email_tokens.token_hash`, `.email`, `.expires_at` |
| Liên kết Google/GitHub | Đăng nhập ngoài | `identities.provider`, `.subject`, `.email` |
| Phiên bản điều khoản đã đồng ý | Chứng minh đồng ý | `users.terms_version`, `.terms_accepted_at` |
| Vai trò site admin, khóa tài khoản, hạn mức repo | Vận hành | `users.is_site_admin`, `.disabled_at`, `.repo_limit` |
| Nội dung repo, commit, sự kiện | Đúng chức năng version | `repos`, `commits`, `objects`, `events`, `ref_log` |
| Địa chỉ IP | Chống đăng nhập sai/đăng ký ồ ạt (giới hạn tần suất) | **Chỉ trong bộ nhớ tiến trình server, không lưu DB**, mất khi khởi động lại |

Không thu vị trí, danh bạ, hay dữ liệu ngoài danh sách trên. Log server
chỉ ghi mã yêu cầu và lỗi kỹ thuật, không ghi mật khẩu hay token.

## 2. Nơi lưu

- Cơ sở dữ liệu PostgreSQL/PostGIS của bên triển khai (bản demo công
  cộng: `<mo-ta-ha-tang>`; bản tự cài: máy của chính bạn).
- Mail xác thực/đặt lại gửi qua dịch vụ SMTP đã cấu hình (dev dùng
  Mailpit cục bộ; production: `<dich-vu-mail>`).
- Plugin AutoCAD lưu token mã hóa Windows DPAPI trên máy bạn
  (`%APPDATA%\cadgit\credentials.dat`); CLI lưu token đã mã hóa trong
  `~/.cadgit/config.json`.

## 3. Thời gian lưu

- Tài khoản còn dùng: giữ tới khi bạn xóa.
- Tự xóa tài khoản: phiên/token mất hiệu lực ngay; repo cá nhân bị xóa;
  tên đăng nhập được giải phóng; commit cũ giữ hàng bia mộ
  (`deleted-<id>`) để lịch sử repo chung còn nguyên tác giả.
- Mã dùng một lần: hết hạn sau 24 giờ (xác thực) / 1 giờ (đặt lại).

## 4. Quyền của bạn

Xem/sửa email, tên hiển thị, mật khẩu, liên kết ngoài trong cài đặt tài
khoản (`/settings/*`); xuất dữ liệu bằng clone/API; xóa tài khoản như
mục 3. Khiếu nại hoặc yêu cầu xóa dữ liệu: gửi về `<email-lien-he>`.

## 5. Cookie

Chỉ một cookie phiên đăng nhập (`HttpOnly`, `SameSite`). Không cookie
quảng cáo, không nhúng theo dõi bên thứ ba.
