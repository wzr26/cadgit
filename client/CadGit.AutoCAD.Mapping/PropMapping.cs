using System;
using System.Text;
using CadGit.Core;

namespace CadGit.AutoCAD.Mapping
{
    /// <summary>
    /// Ánh xạ thuộc tính AutoCAD ↔ spec (`format.md` §4.3), làm việc với số
    /// nguyên/thô để project này không cần tham chiếu AutoCAD:
    /// phía `CadGit.AutoCAD` đổi enum AutoCAD ra số rồi gọi vào đây.
    ///
    /// Màu: ACI 256 → `bylayer`, ACI 0 → `byblock`, `ByColor` → `rgb:R,G,B`.
    /// Lineweight: `ByLayer` (-1) → `bylayer`, `ByBlock` (-2) → `byblock`,
    /// `ByLineWeightDefault` (-3) → `default`, còn lại là số nguyên đơn vị
    /// 1/100 mm → `lw:N` (0–211). Số âm của enum AutoCAD khớp ObjectARX
    /// (`kLnWtByLayer=-1`, `kLnWtByBlock=-2`, `kLnWtByLineWeightDefault=-3`).
    /// </summary>
    public static class PropMapping
    {
        public const int LineweightByLayer = -1;
        public const int LineweightByBlock = -2;
        public const int LineweightDefault = -3;

        public static string ColorFromAci(int index)
        {
            if (index == 256) return "bylayer";
            if (index == 0) return "byblock";
            if (index < 0 || index > 255)
                throw new MappingException("chỉ số ACI ngoài 0-256: " + index);
            return "aci:" + index;
        }

        public static string ColorFromRgb(int r, int g, int b)
        {
            if (r < 0 || r > 255 || g < 0 || g > 255 || b < 0 || b > 255)
                throw new MappingException("RGB ngoài 0-255");
            return "rgb:" + r + "," + g + "," + b;
        }

        /// <summary>Tách spec màu entity ra số ACI (`null` khi không phải ACI).</summary>
        public static int? ColorToAci(string spec)
        {
            if (spec == null || !spec.StartsWith("aci:", StringComparison.Ordinal)) return null;
            if (int.TryParse(spec.Substring(4), out int n) && n >= 1 && n <= 255) return n;
            throw new MappingException("màu ACI không hợp lệ: " + spec);
        }

        /// <summary>Tách spec `rgb:R,G,B` (báo lỗi khi sai).</summary>
        public static (int R, int G, int B) ColorToRgb(string spec)
        {
            if (spec == null || !spec.StartsWith("rgb:", StringComparison.Ordinal))
                throw new MappingException("không phải màu RGB: " + spec);
            var parts = spec.Substring(4).Split(',');
            if (parts.Length != 3)
                throw new MappingException("màu RGB không hợp lệ: " + spec);
            if (int.TryParse(parts[0], out int r) && int.TryParse(parts[1], out int g) && int.TryParse(parts[2], out int b)
                && r >= 0 && r <= 255 && g >= 0 && g <= 255 && b >= 0 && b <= 255)
                return (r, g, b);
            throw new MappingException("màu RGB không hợp lệ: " + spec);
        }

        public static string LineweightFromHundredths(int value)
        {
            if (value == LineweightByLayer) return "bylayer";
            if (value == LineweightByBlock) return "byblock";
            if (value == LineweightDefault) return "default";
            if (value < 0 || value > 211)
                throw new MappingException("lineweight ngoài miền: " + value);
            return "lw:" + value;
        }

        public static int LineweightToHundredths(string spec)
        {
            if (spec == "bylayer") return LineweightByLayer;
            if (spec == "byblock") return LineweightByBlock;
            if (spec == "default") return LineweightDefault;
            if (spec != null && spec.StartsWith("lw:", StringComparison.Ordinal) &&
                int.TryParse(spec.Substring(3), out int n) && n >= 0 && n <= 211)
                return n;
            throw new MappingException("lineweight không hợp lệ: " + spec);
        }

        /// <summary>Gấp tên tài nguyên (`lowerAscii(NFC)`): NFC trước rồi gấp.</summary>
        public static string FoldName(string name)
        {
            if (name == null) throw new MappingException("null name");
            return Names.LowerAscii(name.Normalize(NormalizationForm.FormC));
        }

        /// <summary>Khóa layer (`upperAscii(NFC)`).</summary>
        public static string LayerKey(string name)
        {
            if (name == null) throw new MappingException("null layer name");
            return Names.LayerKey(name);
        }
    }
}
