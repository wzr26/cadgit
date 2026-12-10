using System;
using System.Collections.Generic;
using Newtonsoft.Json.Linq;

namespace CadGit.Core;

/// <summary>
/// Mô hình và kiểm tra entity (spec/format.md §6, §10).
///
/// Hai tầng kiểm tra, đúng như `core-ts/src/entities.ts`:
///  - working tree: hình dạng đủ để lượng tử (thiếu trường, sai kiểu là lỗi);
///  - blob: schema nghiêm ngặt (strict, không khóa lạ, giá trị mặc định phải bỏ,
///    miền giá trị), sai là `bad_object` / `bad_schema`.
/// </summary>
public static class Entities
{
    public const long MaxBodyBytes = 1024 * 1024;
    public const int MaxContentsLength = 100000;
    public const int MaxVertices = 100000;

    public static readonly string[] Types = new[]
    {
        "Line", "Point", "Circle", "Arc", "Ellipse",
        "LWPolyline", "Polyline2d", "Polyline3d", "Text", "MText",
    };

    internal static CoreException BadSchema(string message)
        => new CoreException(CoreErrorCode.BadObject, message, new Dictionary<string, object?> { ["reason"] = "bad_schema" });

    internal static CoreException TooLarge(string message, long limit, long actual)
        => new CoreException(CoreErrorCode.EntityTooLarge, message, new Dictionary<string, object?> { ["limit"] = limit, ["actual"] = actual });

    public static void CheckBodySize(string body)
    {
        long bytes = System.Text.Encoding.UTF8.GetByteCount(body);
        if (bytes > MaxBodyBytes)
            throw TooLarge("than blob qua 1 MiB", MaxBodyBytes, bytes);
    }

    // ---------------------------------------------------------------- truy cap
    public static JObject RequireObject(JToken? token, string path)
    {
        if (token is JObject o) return o;
        throw BadSchema(path + " phai la object");
    }

    public static JArray RequireArray(JToken? token, string path)
    {
        if (token is JArray a) return a;
        throw BadSchema(path + " phai la mang");
    }

    public static string RequireString(JToken? token, string path)
    {
        if (token is JValue v && v.Type == JTokenType.String)
            return v.Value<string>()!;
        throw BadSchema(path + " phai la chuoi");
    }

    public static bool RequireBool(JToken? token, string path)
    {
        if (token is JValue v && v.Type == JTokenType.Boolean)
            return v.Value<bool>();
        throw BadSchema(path + " phai la boolean");
    }

    /// <summary>Số thực của bản vẽ (kể cả NaN/Infinity: lớp lượng tử sẽ quyết định mã lỗi).</summary>
    public static double RequireNumber(JToken? token, string path)
    {
        if (token is JValue v && (v.Type == JTokenType.Integer || v.Type == JTokenType.Float))
        {
            // Newtonsoft doc so nguyen vuot long thanh BigInteger; Value<double>()
            // nem InvalidCastException cho BigInteger nen phai doi tuong minh.
            if (v.Value is System.Numerics.BigInteger bi) return (double)bi;
            return v.Value<double>();
        }
        throw BadSchema(path + " phai la so");
    }

    /// <summary>Số nguyên (long, hoặc double nguyên) — dùng cho hAlign/vAlign/attachment của working tree.</summary>
    public static JToken RequireIntegerToken(JToken? token, string path)
    {
        if (token is JValue v)
        {
            if (v.Type == JTokenType.Integer)
                return new JValue(v.Value<long>());
            if (v.Type == JTokenType.Float)
            {
                double d = v.Value<double>();
                if (d == Math.Truncate(d) && Math.Abs(d) <= Numbers.MaxSafeInteger)
                    return new JValue((long)d);
            }
        }
        throw BadSchema(path + " phai la so nguyen");
    }

    /// <summary>Số nguyên trong blob (đã lượng tử): long trong miền, hoặc double nguyên trong miền.</summary>
    public static long RequireBlobLong(JToken? token, string path)
    {
        if (token is JValue v)
        {
            if (v.Type == JTokenType.Integer && v.Value is long l && Math.Abs(l) <= Numbers.MaxSafeInteger)
                return l;
            if (v.Type == JTokenType.Float)
            {
                double d = v.Value<double>();
                if (d == Math.Truncate(d) && Math.Abs(d) <= Numbers.MaxSafeInteger)
                    return (long)d;
            }
        }
        throw BadSchema(path + " phai la so nguyen trong mien");
    }

    public static JArray RequirePoint(JToken? token, string path)
    {
        var a = RequireArray(token, path);
        if (a.Count != 3) throw BadSchema(path + " phai co dung 3 phan tu");
        return a;
    }

    public static void CheckNoExtraKeys(JObject obj, ISet<string> allowed, string what)
    {
        foreach (var prop in obj.Properties())
        {
            if (!allowed.Contains(prop.Name))
                throw BadSchema(what + " co khoa la: " + prop.Name);
        }
    }

    // ---------------------------------------------------------------- props
    private static readonly ISet<string> BlobPropsKeys = new HashSet<string> { "color", "linetype", "lineweight" };

    /// <summary>Kiểm tra props của working tree (thiếu thì mặc định bylayer).</summary>
    public static (string Color, string Linetype, string Lineweight) ReadWorkingTreeProps(JToken? token)
    {
        var props = RequireObject(token, "props");
        string color = "bylayer";
        string linetype = "bylayer";
        string lineweight = "bylayer";
        if (props["color"] != null)
        {
            color = RequireString(props["color"], "props.color");
            if (!Names.IsEntityColor(color)) throw BadSchema("màu không hợp lệ");
        }
        if (props["linetype"] != null)
        {
            linetype = RequireString(props["linetype"], "props.linetype");
            if (!Names.IsLinetypeName(linetype)) throw BadSchema("linetype không hợp lệ");
        }
        if (props["lineweight"] != null)
        {
            lineweight = RequireString(props["lineweight"], "props.lineweight");
            if (!Names.IsEntityLineweight(lineweight)) throw BadSchema("lineweight không hợp lệ");
        }
        return (color, linetype, lineweight);
    }

    /// <summary>Kiểm tra props của blob (strict, đủ 3 trường, đúng cú pháp entity).</summary>
    public static void ValidateBlobProps(JObject props)
    {
        CheckNoExtraKeys(props, BlobPropsKeys, "props");
        string color = RequireString(props["color"], "props.color");
        string linetype = RequireString(props["linetype"], "props.linetype");
        string lineweight = RequireString(props["lineweight"], "props.lineweight");
        if (!Names.IsEntityColor(color)) throw BadSchema("màu không hợp lệ");
        if (!Names.IsEntityLinetype(linetype)) throw BadSchema("linetype không hợp lệ");
        if (!Names.IsEntityLineweight(lineweight)) throw BadSchema("lineweight không hợp lệ");
    }

    // ---------------------------------------------------------------- blob
    private static JArray BlobPoint(JToken? token, string path)
    {
        var a = RequireArray(token, path);
        if (a.Count != 3) throw BadSchema(path + " phai co dung 3 phan tu");
        foreach (var item in a) RequireBlobLong(item, path);
        return a;
    }

    private static void BlobNormal(JToken? token)
    {
        if (token == null) return;
        var a = BlobPoint(token, "normal");
        long x = RequireBlobLong(a[0], "normal[0]");
        long y = RequireBlobLong(a[1], "normal[1]");
        long z = RequireBlobLong(a[2], "normal[2]");
        if (x == 0 && y == 0 && z == Numbers.Q9Scale)
            throw BadSchema("normal mặc định [0,0,1000000000] phải được bỏ khỏi blob");
    }

    private static void BlobElevation(JToken? token)
    {
        if (token == null) return;
        if (RequireBlobLong(token, "elevation") == 0)
            throw BadSchema("elevation mặc định 0 phải được bỏ khỏi blob");
    }

    private static bool BlobClosed(JToken? token)
    {
        if (token == null) return false;
        if (token is JValue v && v.Type == JTokenType.Boolean && v.Value<bool>())
            return true;
        throw BadSchema("closed chỉ được ghi khi giá trị là true");
    }

    /// <summary>Kiểm tra thân blob khớp schema (spec/format.md §6).</summary>
    public static void ValidateBlob(JObject blob)
    {
        string type = RequireString(blob["type"], "type");
        if (Array.IndexOf(Types, type) < 0) throw BadSchema("kiểu entity không hỗ trợ");
        if (RequireBlobLong(blob["v"], "v") != 1) throw BadSchema("v phai la 1");
        CheckNoExtraKeys(blob, new HashSet<string> { "geom", "props", "type", "v" }, "blob");
        JObject geom = RequireObject(blob["geom"], "geom");
        ValidateBlobProps(RequireObject(blob["props"], "props"));

        switch (type)
        {
            case "Line":
                CheckNoExtraKeys(geom, new HashSet<string> { "start", "end" }, "geom");
                BlobPoint(geom["start"], "geom.start");
                BlobPoint(geom["end"], "geom.end");
                break;
            case "Point":
                CheckNoExtraKeys(geom, new HashSet<string> { "position" }, "geom");
                BlobPoint(geom["position"], "geom.position");
                break;
            case "Circle":
                CheckNoExtraKeys(geom, new HashSet<string> { "center", "radius", "normal" }, "geom");
                BlobPoint(geom["center"], "geom.center");
                if (RequireBlobLong(geom["radius"], "geom.radius") <= 0)
                    throw BadSchema("radius phai > 0");
                BlobNormal(geom["normal"]);
                break;
            case "Arc":
                CheckNoExtraKeys(geom, new HashSet<string> { "center", "radius", "startAngle", "endAngle", "normal" }, "geom");
                BlobPoint(geom["center"], "geom.center");
                if (RequireBlobLong(geom["radius"], "geom.radius") <= 0)
                    throw BadSchema("radius phai > 0");
                RequireBlobLong(geom["startAngle"], "geom.startAngle");
                RequireBlobLong(geom["endAngle"], "geom.endAngle");
                BlobNormal(geom["normal"]);
                break;
            case "Ellipse":
                CheckNoExtraKeys(geom, new HashSet<string> { "center", "majorAxis", "radiusRatio", "closed", "startParam", "endParam", "normal" }, "geom");
                BlobPoint(geom["center"], "geom.center");
                BlobPoint(geom["majorAxis"], "geom.majorAxis");
                {
                    long ratio = RequireBlobLong(geom["radiusRatio"], "geom.radiusRatio");
                    if (ratio <= 0 || ratio > 1000000000)
                        throw BadSchema("radiusRatio phai 0 < r <= 1e9");
                }
                {
                    bool closed = BlobClosed(geom["closed"]);
                    bool hasStart = geom["startParam"] != null;
                    bool hasEnd = geom["endParam"] != null;
                    if (closed)
                    {
                        if (hasStart || hasEnd)
                            throw BadSchema("startParam và endParam chỉ ghi khi ellipse không closed");
                    }
                    else
                    {
                        if (!hasStart || !hasEnd)
                            throw BadSchema("startParam và endParam chỉ ghi khi ellipse không closed");
                        RequireBlobLong(geom["startParam"], "geom.startParam");
                        RequireBlobLong(geom["endParam"], "geom.endParam");
                    }
                }
                BlobNormal(geom["normal"]);
                break;
            case "LWPolyline":
                CheckNoExtraKeys(geom, new HashSet<string> { "vertices", "closed", "elevation", "normal" }, "geom");
                ValidateBlobVertices(RequireArray(geom["vertices"], "geom.vertices"), 5, "geom.vertices");
                BlobClosed(geom["closed"]);
                BlobElevation(geom["elevation"]);
                BlobNormal(geom["normal"]);
                break;
            case "Polyline2d":
                CheckNoExtraKeys(geom, new HashSet<string> { "vertices", "closed", "elevation", "normal" }, "geom");
                ValidateBlobVertices(RequireArray(geom["vertices"], "geom.vertices"), 3, "geom.vertices");
                BlobClosed(geom["closed"]);
                BlobElevation(geom["elevation"]);
                BlobNormal(geom["normal"]);
                break;
            case "Polyline3d":
                CheckNoExtraKeys(geom, new HashSet<string> { "vertices", "closed" }, "geom");
                {
                    var vertices = RequireArray(geom["vertices"], "geom.vertices");
                    if (vertices.Count < 1) throw BadSchema("vertices phai co it nhat 1 dinh");
                    foreach (var v in vertices) BlobPoint(v, "geom.vertices[]");
                }
                BlobClosed(geom["closed"]);
                break;
            case "Text":
                CheckNoExtraKeys(geom, new HashSet<string> { "position", "height", "rotation", "contents", "style", "widthFactor", "oblique", "hAlign", "vAlign", "alignPoint", "mirrorX", "mirrorY", "normal" }, "geom");
                BlobPoint(geom["position"], "geom.position");
                RequireBlobLong(geom["height"], "geom.height");
                RequireBlobLong(geom["rotation"], "geom.rotation");
                RequireString(geom["contents"], "geom.contents");
                {
                    string style = RequireString(geom["style"], "geom.style");
                    if (!Names.IsFoldedName(style)) throw BadSchema("style phai da gap chu ASCII");
                }
                ValidateDefaultAbsent(geom["widthFactor"], 1000000000L, "geom.widthFactor");
                ValidateDefaultAbsent(geom["oblique"], 0L, "geom.oblique");
                ValidateDefaultAbsent(geom["hAlign"], 0L, "geom.hAlign");
                ValidateDefaultAbsent(geom["vAlign"], 0L, "geom.vAlign");
                {
                    bool aligned = geom["hAlign"] != null || geom["vAlign"] != null;
                    bool hasAlignPoint = geom["alignPoint"] != null;
                    if (aligned != hasAlignPoint)
                        throw BadSchema("alignPoint bắt buộc khi hAlign hoặc vAlign khác 0, và không được có khi cả hai bằng 0");
                    if (hasAlignPoint) BlobPoint(geom["alignPoint"], "geom.alignPoint");
                }
                ValidateLiteralTrue(geom["mirrorX"], "geom.mirrorX");
                ValidateLiteralTrue(geom["mirrorY"], "geom.mirrorY");
                BlobNormal(geom["normal"]);
                break;
            case "MText":
                CheckNoExtraKeys(geom, new HashSet<string> { "location", "width", "height", "rotation", "contents", "style", "attachment", "normal" }, "geom");
                BlobPoint(geom["location"], "geom.location");
                ValidateDefaultAbsent(geom["width"], 0L, "geom.width");
                RequireBlobLong(geom["height"], "geom.height");
                RequireBlobLong(geom["rotation"], "geom.rotation");
                RequireString(geom["contents"], "geom.contents");
                {
                    string style = RequireString(geom["style"], "geom.style");
                    if (!Names.IsFoldedName(style)) throw BadSchema("style phai da gap chu ASCII");
                }
                if (geom["attachment"] != null)
                {
                    long attachment = RequireBlobLong(geom["attachment"], "geom.attachment");
                    if (attachment < 1 || attachment > 9 || attachment == 1)
                        throw BadSchema("attachment phải 1-9 và mặc định 1 phải được bỏ");
                }
                BlobNormal(geom["normal"]);
                break;
        }
    }

    private static void ValidateBlobVertices(JArray vertices, int size, string path)
    {
        if (vertices.Count < 1) throw BadSchema(path + " phai co it nhat 1 dinh");
        if (vertices.Count > MaxVertices) throw TooLarge("so dinh qua gioi han", MaxVertices, vertices.Count);
        foreach (var v in vertices)
        {
            var tuple = RequireArray(v, path + "[]");
            if (tuple.Count != size) throw BadSchema(path + "[] phai co dung " + size + " phan tu");
            foreach (var item in tuple) RequireBlobLong(item, path + "[]");
        }
    }

    private static void ValidateDefaultAbsent(JToken? token, long defaultValue, string path)
    {
        if (token == null) return;
        if (RequireBlobLong(token, path) == defaultValue)
            throw BadSchema(path + " mang giá trị mặc định phải được bỏ khỏi blob");
    }

    private static void ValidateLiteralTrue(JToken? token, string path)
    {
        if (token == null) return;
        if (!(token is JValue v) || v.Type != JTokenType.Boolean || !v.Value<bool>())
            throw BadSchema(path + " chỉ được ghi khi giá trị là true");
    }

    /// <summary>Kiểm tra giới hạn kích thước của working tree (spec/format.md §6).</summary>
    public static void AssertWorkingTreeLimits(JObject entity)
    {
        var geom = entity["geom"] as JObject;
        if (geom == null) return;
        if (geom["contents"] is JValue cv && cv.Type == JTokenType.String)
        {
            string contents = cv.Value<string>()!;
            if (contents.Length > MaxContentsLength)
                throw TooLarge("contents qua gioi han", MaxContentsLength, contents.Length);
        }
        if (geom["vertices"] is JArray vertices && vertices.Count > MaxVertices)
            throw TooLarge("so dinh qua gioi han", MaxVertices, vertices.Count);
    }
}
