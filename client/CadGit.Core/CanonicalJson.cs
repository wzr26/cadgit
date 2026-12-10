using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Numerics;
using System.Text;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

namespace CadGit.Core;

/// <summary>
/// JSON chuẩn hóa (spec/format.md §2).
///
/// Ghi bằng bộ ghi tự viết (không dùng bộ ghi có sẵn của Newtonsoft).
/// Đọc bằng Newtonsoft (chỉ để đọc). Kiểm tra ghi lại giống từng byte.
/// </summary>
public static class CanonicalJson
{
    /// <summary>Chuẩn hóa một giá trị đã parse (JToken) thành chuỗi canonical.</summary>
    public static string Canonicalize(JToken value)
    {
        if (value.Type == JTokenType.Null)
            throw new CoreException(CoreErrorCode.NotCanonical, "null không được phép.");
        var sb = new StringBuilder();
        WriteValue(sb, value);
        return sb.ToString();
    }

    /// <summary>Chuẩn hóa một đối tượng .NET (Dictionary, List, v.v.) thành chuỗi canonical.</summary>
    public static string Canonicalize(object? value)
    {
        var token = JToken.FromObject(value ?? JValue.CreateNull());
        return Canonicalize(token);
    }

    /// <summary>Đọc chuỗi và kiểm tra nó là JSON chuẩn hóa; trả về JToken đã parse.</summary>
    public static JToken ParseCanonical(string body)
    {
        // Chỉ từ chối surrogate LẺ (high không có low theo sau, low đứng một mình).
        // Cặp surrogate hợp lệ (kể cả emoji ngoài mặt phẳng cơ bản) được chấp nhận.
        CheckNoLoneSurrogates(body, "Chuỗi chứa surrogate lẻ.");

        JToken parsed;
        try
        {
            using var reader = new JsonTextReader(new System.IO.StringReader(body))
            {
                DateParseHandling = DateParseHandling.None,
                FloatParseHandling = FloatParseHandling.Double,
            };
            parsed = JToken.Load(reader);
        }
        catch (JsonReaderException)
        {
            throw new CoreException(CoreErrorCode.NotCanonical, "Thân object không phải JSON hợp lệ.");
        }

        // Số nguyên ngoài ±(2^53-1) → number_out_of_range.
        CheckIntegerRanges(parsed);

        JToken rewritten;
        try
        {
            var canonical = Canonicalize(parsed);
            if (canonical != body)
                throw new CoreException(CoreErrorCode.NotCanonical, "Thân object không bằng chuỗi chuẩn hóa của chính nó.");
            rewritten = parsed;
        }
        catch (CoreException)
        {
            throw;
        }
        catch (Exception ex) when (!(ex is CoreException))
        {
            throw new CoreException(CoreErrorCode.NotCanonical, "Thân object không phải JSON chuẩn hóa.");
        }

        return rewritten;
    }

    /// <summary>
    /// Từ chối surrogate lẻ: high phải có low theo sau, low không được đứng một mình.
    /// Cặp hợp lệ (kể cả emoji ngoài mặt phẳng cơ bản) được chấp nhận.
    /// </summary>
    private static void CheckNoLoneSurrogates(string value, string message)
    {
        for (int i = 0; i < value.Length; i++)
        {
            char c = value[i];
            if (char.IsHighSurrogate(c))
            {
                if (i + 1 >= value.Length || !char.IsLowSurrogate(value[i + 1]))
                    throw new CoreException(CoreErrorCode.NotCanonical, message);
                i++;
            }
            else if (char.IsLowSurrogate(c))
            {
                throw new CoreException(CoreErrorCode.NotCanonical, message);
            }
        }
    }

    private static void CheckIntegerRanges(JToken token)
    {
        switch (token.Type)
        {
            case JTokenType.Integer:
                // JValue số nguyên chứa long (vừa long) hoặc BigInteger (vượt long).
                // Cả hai đều có thể vượt ±(2^53-1): TypeScript đọc thành double rồi ném
                // number_out_of_range (writeNumber thấy |v| > MAX_SAFE_INTEGER).
                var raw = ((JValue)token).Value;
                if (raw is long l)
                {
                    if (Math.Abs(l) > Numbers.MaxSafeInteger)
                        throw new CoreException(CoreErrorCode.NumberOutOfRange, "so nguyen vuot 2^53 - 1");
                }
                else if (raw is BigInteger)
                {
                    throw new CoreException(CoreErrorCode.NumberOutOfRange, "so nguyen vuot 2^53 - 1");
                }
                else
                {
                    throw new CoreException(CoreErrorCode.NumberOutOfRange, "so nguyen vuot 2^53 - 1");
                }
                break;
            case JTokenType.Array:
                foreach (var item in (JArray)token) CheckIntegerRanges(item);
                break;
            case JTokenType.Object:
                foreach (var prop in ((JObject)token).Properties()) CheckIntegerRanges(prop.Value);
                break;
        }
    }

    /// <summary>Kiểm tra chuỗi là JSON chuẩn hóa (không ném lỗi).</summary>
    public static bool IsCanonical(string body)
    {
        try
        {
            ParseCanonical(body);
            return true;
        }
        catch (CoreException)
        {
            return false;
        }
    }

    private static void WriteValue(StringBuilder sb, JToken value)
    {
        switch (value.Type)
        {
            case JTokenType.Null:
                // null KHONG DUOC xuat hien o bat ky cap nao (spec §2.5).
                throw new CoreException(CoreErrorCode.NotCanonical, "null không được phép.");
            case JTokenType.Boolean:
                sb.Append((bool)value ? "true" : "false");
                break;
            case JTokenType.Integer:
                {
                    var rawInteger = ((JValue)value).Value;
                    long l;
                    if (rawInteger is long lv) l = lv;
                    else throw new CoreException(CoreErrorCode.NumberOutOfRange, "so vuot 2^53 - 1");
                    if (Math.Abs(l) > Numbers.MaxSafeInteger)
                        throw new CoreException(CoreErrorCode.NumberOutOfRange, "so vuot 2^53 - 1");
                    sb.Append(l.ToString(CultureInfo.InvariantCulture));
                    break;
                }
            case JTokenType.Float:
                {
                    // Giống TypeScript writeNumber: NaN/Infinity → number_out_of_range;
                    // không nguyên → not_canonical; nguyên nhưng vượt miền → number_out_of_range.
                    double d = ((JValue)value).Value<double>();
                    if (double.IsNaN(d) || double.IsInfinity(d))
                        throw new CoreException(CoreErrorCode.NumberOutOfRange, "so phai la so huu han");
                    if (d != Math.Truncate(d))
                        throw new CoreException(CoreErrorCode.NotCanonical, "chỉ được ghi số nguyên");
                    if (Math.Abs(d) > Numbers.MaxSafeInteger)
                        throw new CoreException(CoreErrorCode.NumberOutOfRange, "so vuot 2^53 - 1");
                    long l = (long)d;
                    sb.Append((l == 0 ? 0 : l).ToString(CultureInfo.InvariantCulture));
                    break;
                }
            case JTokenType.String:
                WriteString(sb, value.Value<string>() ?? string.Empty);
                break;
            case JTokenType.Array:
                WriteArray(sb, (JArray)value);
                break;
            case JTokenType.Object:
                WriteObject(sb, (JObject)value);
                break;
            default:
                throw new CoreException(CoreErrorCode.NotCanonical, $"Kiểu JSON không hỗ trợ: {value.Type}");
        }
    }

    private static void WriteArray(StringBuilder sb, JArray array)
    {
        sb.Append('[');
        for (int i = 0; i < array.Count; i++)
        {
            if (i > 0) sb.Append(',');
            WriteValue(sb, array[i]!);
        }
        sb.Append(']');
    }

    private static void WriteObject(StringBuilder sb, JObject obj)
    {
        // Kiem tra key truoc khi Normalize (Normalize nem neu co lone surrogate).
        foreach (var prop in obj.Properties())
            CheckNoLoneSurrogates(prop.Name, "Khóa chứa surrogate lẻ.");
        // Sắp khóa theo byte UTF-8.
        var keys = obj.Properties().Select(p => p.Name).OrderBy(k => k, new Utf8ByteComparer()).ToList();

        sb.Append('{');
        bool first = true;
        foreach (var key in keys)
        {
            if (!first) sb.Append(',');
            first = false;
            WriteString(sb, key.Normalize(NormalizationForm.FormC));
            sb.Append(':');
            WriteValue(sb, obj[key]!);
        }
        sb.Append('}');
    }

    private static void WriteString(StringBuilder sb, string value)
    {
        // Kiem tra surrogate le truoc (Normalize se nem neu co lone surrogate).
        CheckNoLoneSurrogates(value, "Chuỗi chứa surrogate lẻ.");
        // NFC normalize.
        value = value.Normalize(NormalizationForm.FormC);
        sb.Append('"');
        foreach (char c in value)
        {
            switch (c)
            {
                case '"': sb.Append("\\\""); break;
                case '\\': sb.Append("\\\\"); break;
                case '\b': sb.Append("\\b"); break;
                case '\f': sb.Append("\\f"); break;
                case '\n': sb.Append("\\n"); break;
                case '\r': sb.Append("\\r"); break;
                case '\t': sb.Append("\\t"); break;
                default:
                    if (c < 0x20)
                    {
                        sb.Append("\\u" + ((int)c).ToString("x4"));
                    }
                    else
                    {
                        sb.Append(c);
                    }
                    break;
            }
        }
        sb.Append('"');
    }

    /// <summary>So sánh chuỗi theo byte UTF-8.</summary>
    private sealed class Utf8ByteComparer : IComparer<string>
    {
        public int Compare(string? x, string? y)
        {
            if (x is null && y is null) return 0;
            if (x is null) return -1;
            if (y is null) return 1;
            var bx = Encoding.UTF8.GetBytes(x.Normalize(NormalizationForm.FormC));
            var by = Encoding.UTF8.GetBytes(y.Normalize(NormalizationForm.FormC));
            int n = Math.Min(bx.Length, by.Length);
            for (int i = 0; i < n; i++)
            {
                if (bx[i] != by[i]) return bx[i] - by[i];
            }
            return bx.Length - by.Length;
        }
    }
}
