using System;
using System.Globalization;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;

namespace CadGit.Core;

/// <summary>Tên và khóa (spec/format.md §6, §7).</summary>
public static class Names
{
    /// <summary>Mẫu của `oid`: UUID phiên bản 4 viết thường.</summary>
    public static readonly Regex OidPattern = new(
        "^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$",
        RegexOptions.Compiled);

    /// <summary>Mẫu của mã băm: 64 ký tự hex thường.</summary>
    public static readonly Regex HashPattern = new("^[0-9a-f]{64}$", RegexOptions.Compiled);

    /// <summary>Bucket của một `oid` (2 ký tự hex đầu).</summary>
    public static string BucketOf(string oid) => oid.Substring(0, 2);

    /// <summary>
    /// Khóa của một layer: `upperAscii(NFC(tên))`.
    /// Chỉ gấp các ký tự ASCII a-z; ký tự ngoài ASCII giữ nguyên.
    /// </summary>
    public static string LayerKey(string name)
    {
        var nfc = name.Normalize(NormalizationForm.FormC);
        var sb = new StringBuilder(nfc.Length);
        foreach (char c in nfc)
        {
            if (c >= 'a' && c <= 'z') sb.Append((char)(c - 32));
            else sb.Append(c);
        }
        return sb.ToString();
    }

    /// <summary>Kiểm tra tên layer hợp lệ (spec/format.md §7.2).</summary>
    public static bool IsLayerName(string name)
    {
        if (string.IsNullOrEmpty(name) || name.Length > 255) return false;
        const string forbidden = "<>/\\\":;?*|,=`";
        foreach (char c in name)
        {
            if (c < 0x20 || c == 0x7f) return false;
            if (forbidden.Contains(c)) return false;
        }
        return true;
    }

    /// <summary>Độ dài tối đa của tên layer, linetype và style.</summary>
    public const int MaxNameLength = 255;

    /// <summary>lowerAscii(s): đổi A–Z thành a–z, không đụng ký tự nào khác.</summary>
    public static string LowerAscii(string s)
    {
        var sb = new StringBuilder(s.Length);
        foreach (char c in s)
            sb.Append(c >= 'A' && c <= 'Z' ? (char)(c + 32) : c);
        return sb.ToString();
    }

    private static readonly Regex AciPattern = new(
        "^aci:([1-9][0-9]{0,2})$", RegexOptions.Compiled);

    private static readonly Regex RgbPattern = new(
        "^rgb:(0|[1-9][0-9]{0,2}),(0|[1-9][0-9]{0,2}),(0|[1-9][0-9]{0,2})$",
        RegexOptions.Compiled);

    /// <summary>Màu dạng aci:N, N từ 1 đến 255.</summary>
    public static bool IsAciColor(string value)
    {
        var match = AciPattern.Match(value);
        if (!match.Success) return false;
        int n = int.Parse(match.Groups[1].Value, CultureInfo.InvariantCulture);
        return n >= 1 && n <= 255;
    }

    /// <summary>Màu dạng rgb:R,G,B, mỗi số 0–255, không có khoảng trắng.</summary>
    public static bool IsRgbColor(string value)
    {
        var match = RgbPattern.Match(value);
        if (!match.Success) return false;
        return int.Parse(match.Groups[1].Value, CultureInfo.InvariantCulture) <= 255
            && int.Parse(match.Groups[2].Value, CultureInfo.InvariantCulture) <= 255
            && int.Parse(match.Groups[3].Value, CultureInfo.InvariantCulture) <= 255;
    }

    /// <summary>Màu hợp lệ của entity: bylayer, byblock, aci:N, rgb:R,G,B.</summary>
    public static bool IsEntityColor(string value)
        => value == "bylayer" || value == "byblock" || IsAciColor(value) || IsRgbColor(value);

    /// <summary>Tên linetype: không rỗng, không quá dài, không có ký tự điều khiển.</summary>
    public static bool IsLinetypeName(string value)
    {
        if (value.Length == 0 || value.Length > MaxNameLength) return false;
        foreach (char c in value)
        {
            if (c < 0x20 || c == 0x7f) return false;
        }
        return true;
    }

    /// <summary>Tên đã gấp chữ ASCII và chuẩn hóa NFC — dạng lưu trong blob.</summary>
    public static bool IsFoldedName(string value)
    {
        if (!IsLinetypeName(value)) return false;
        if (value != value.Normalize(NormalizationForm.FormC)) return false;
        foreach (char c in value)
        {
            if (c >= 'A' && c <= 'Z') return false;
        }
        return true;
    }

    /// <summary>Linetype hợp lệ của entity: bylayer, byblock, hoặc tên đã gấp.</summary>
    public static bool IsEntityLinetype(string value)
        => value == "bylayer" || value == "byblock" || IsFoldedName(value);

    private static readonly Regex LineweightPattern = new(
        "^lw:(0|[1-9][0-9]{0,2})$", RegexOptions.Compiled);

    /// <summary>Lineweight dạng lw:N, N là số nguyên 0–211.</summary>
    public static bool IsLineweightValue(string value)
    {
        var match = LineweightPattern.Match(value);
        if (!match.Success) return false;
        return int.Parse(match.Groups[1].Value, CultureInfo.InvariantCulture) <= 211;
    }

    /// <summary>Lineweight hợp lệ của entity: bylayer, byblock, default, lw:N.</summary>
    public static bool IsEntityLineweight(string value)
        => value == "bylayer" || value == "byblock" || value == "default" || IsLineweightValue(value);

    /// <summary>Kiểm tra màu của layer: chỉ aci: hoặc rgb:.</summary>
    public static bool IsLayerColor(string value)
        => IsAciColor(value) || IsRgbColor(value);

    /// <summary>Linetype hợp lệ của layer: chỉ tên đã gấp, không dùng bylayer/byblock.</summary>
    public static bool IsLayerLinetype(string value)
        => value != "bylayer" && value != "byblock" && IsFoldedName(value);

    /// <summary>Lineweight hợp lệ của layer: default hoặc lw:N.</summary>
    public static bool IsLayerLineweight(string value)
        => value == "default" || IsLineweightValue(value);

    /// <summary>So sánh hai chuỗi theo byte UTF-8.</summary>
    public static int CompareCodePoints(string a, string b)
    {
        var ba = Encoding.UTF8.GetBytes(a);
        var bb = Encoding.UTF8.GetBytes(b);
        int n = Math.Min(ba.Length, bb.Length);
        for (int i = 0; i < n; i++)
        {
            if (ba[i] != bb[i]) return ba[i] - bb[i];
        }
        return ba.Length - bb.Length;
    }
}
