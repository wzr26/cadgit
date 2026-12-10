using System.Collections.Generic;

namespace CadGit.AutoCAD.Mapping
{
    /// <summary>
    /// Tên lớp CLR của AutoCAD → tên kiểu trong `spec/format.md` §6. Chỉ là
    /// chuỗi, không tham chiếu AutoCAD (thư viện này chạy được trong container).
    /// Lớp ngoài bảng trả nguyên tên gốc: phía đọc sẽ đánh dấu không hỗ trợ.
    /// </summary>
    public static class EntityTypeNames
    {
        private static readonly Dictionary<string, string> Map = new Dictionary<string, string>
        {
            ["Line"] = "Line",
            ["DBPoint"] = "Point",
            ["Circle"] = "Circle",
            ["Arc"] = "Arc",
            ["Ellipse"] = "Ellipse",
            ["Polyline"] = "LWPolyline",
            ["Polyline2d"] = "Polyline2d",
            ["Polyline3d"] = "Polyline3d",
            ["DBText"] = "Text",
            ["MText"] = "MText",
        };

        public static string ToWtType(string clrName)
        {
            return Map.TryGetValue(clrName, out var wt) ? wt : clrName;
        }
    }
}
