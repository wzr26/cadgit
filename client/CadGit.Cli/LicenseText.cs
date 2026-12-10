namespace CadGit.Cli;

/// <summary>
/// Văn bản giấy phép in bởi `cadgit license` (P8-04).
///
/// Nội dung trùng `legal/eula.md` (phiên bản 1). Nhúng hằng chuỗi thay vì
/// đọc file để CLI chạy độc lập ở mọi nơi (container, máy khác) mà không
/// cần kèm file. Đổi EULA thì sửa CẢ hai nơi.
/// </summary>
public static class LicenseText
{
    public const string Version = "1";

    public const string Eula =
        "Giấy phép sử dụng cadgit - bản tự cài, CLI, plugin, desktop (bản nháp)\n" +
        "\n" +
        "Bản nháp để chủ dự án duyệt, chưa qua tư vấn pháp lý, không thay cho tư vấn pháp lý.\n" +
        "Mã nguồn cadgit là mã nguồn đóng (không công bố).\n" +
        "\n" +
        "1. Được phép\n" +
        "- Cài và dùng server, web, CLI cadgit, plugin AutoCAD cho nhu cầu của bạn/tổ chức của bạn, trên số máy hợp lý.\n" +
        "- Sao lưu dữ liệu của chính bạn.\n" +
        "\n" +
        "2. Không được phép\n" +
        "- Dịch ngược, bẻ khóa, gỡ bỏ kiểm tra giấy phép (nếu có).\n" +
        "- Phân phối lại, bán lại, hoặc cho thuê phần mềm dưới mọi hình thức.\n" +
        "- Gỡ bỏ thông báo bản quyền hay mạo nhận tác giả.\n" +
        "\n" +
        "3. Không bảo hành\n" +
        "Phần mềm \"nguyên trạng\", không bảo hành rõ ràng hay ngụ ý, kể cả bảo hành tính phù hợp cho mục đích cụ thể. " +
        "Bên cấp phép không chịu trách nhiệm về mất mát dữ liệu hay thiệt hại gián tiếp. Bạn tự sao lưu.\n" +
        "\n" +
        "4. Dữ liệu bản đồ mẫu\n" +
        "Dữ liệu OpenStreetMap đi kèm (nếu có) tuân giấy phép ODbL của OSM, không thuộc phạm vi giấy phép này.\n";
}
