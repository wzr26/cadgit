using System;
using System.Collections.Generic;
using System.Globalization;
using CadGit.Core;
using CadGit.Core.Wt;
using netDxf;
using netDxf.Collections;
using netDxf.Entities;
using netDxf.Tables;
using netDxf.Units;
using Newtonsoft.Json.Linq;

namespace CadGit.Dxf;

/// <summary>Lỗi của `CadGit.Dxf` (dựng trực tiếp, vì `TreeErrors` nằm trong `CadGit.Core`).</summary>
internal static class DxfErrors
{
    public static CoreException BadSchema(string message)
        => new CoreException(CoreErrorCode.BadObject, message,
            new Dictionary<string, object?> { ["reason"] = "bad_schema" });

    public static CoreException LossyWrite(string message, Dictionary<string, object?> details)
        => new CoreException(CoreErrorCode.LossyWrite, message, details);
}

/// <summary>
/// Chuyển đổi giữa entity netDxf và `WtEntity` (dạng working tree của `CadGit.Core`:
/// tọa độ mét, góc radian, đúng như `JsonWorkingTree`).
///
/// Mọi số thực giữ nguyên (không lượng tử ở đây); `EntityConverter.ToBlob` làm
/// việc đó, giống hệt khi đọc từ AutoCAD.
/// </summary>
internal static class DxfConvert
{
    public const string AppId = "CADGIT";
    private const string SyncPrefix = "sync:";

    // ---------------------------------------------------------------- đơn vị

    public static string UnitsToSpec(DrawingUnits units) => units switch
    {
        DrawingUnits.Millimeters => "mm",
        DrawingUnits.Centimeters => "cm",
        DrawingUnits.Meters => "m",
        DrawingUnits.Kilometers => "km",
        DrawingUnits.Inches => "in",
        DrawingUnits.Feet => "ft",
        _ => throw DxfErrors.BadSchema("đơn vị bản vẽ không hỗ trợ: " + units),
    };

    public static DrawingUnits UnitsFromSpec(string units) => units switch
    {
        "mm" => DrawingUnits.Millimeters,
        "cm" => DrawingUnits.Centimeters,
        "m" => DrawingUnits.Meters,
        "km" => DrawingUnits.Kilometers,
        "in" => DrawingUnits.Inches,
        "ft" => DrawingUnits.Feet,
        _ => throw DxfErrors.BadSchema("đơn vị không hợp lệ: " + units),
    };

    // ---------------------------------------------------------------- màu sắc

    public static string ColorToSpec(AciColor color)
    {
        if (color.IsByLayer) return "bylayer";
        if (color.IsByBlock) return "byblock";
        if (color.UseTrueColor) return $"rgb:{color.R},{color.G},{color.B}";
        if (color.Index >= 1 && color.Index <= 255) return "aci:" + color.Index;
        throw DxfErrors.BadSchema("mau ACI ngoai khoang 1-255: " + color.Index);
    }

    public static AciColor ColorFromSpec(string value)
    {
        if (value == "bylayer") return AciColor.ByLayer;
        if (value == "byblock") return AciColor.ByBlock;
        if (value.StartsWith("aci:", StringComparison.Ordinal)
            && short.TryParse(value.Substring(4), NumberStyles.Integer, CultureInfo.InvariantCulture, out var index)
            && index >= 1 && index <= 255)
            return new AciColor(index);
        if (value.StartsWith("rgb:", StringComparison.Ordinal))
        {
            var parts = value.Substring(4).Split(',');
            if (parts.Length == 3
                && byte.TryParse(parts[0], NumberStyles.Integer, CultureInfo.InvariantCulture, out var r)
                && byte.TryParse(parts[1], NumberStyles.Integer, CultureInfo.InvariantCulture, out var g)
                && byte.TryParse(parts[2], NumberStyles.Integer, CultureInfo.InvariantCulture, out var b))
                return new AciColor(r, g, b);
        }
        throw DxfErrors.BadSchema("màu không hợp lệ: " + value);
    }

    // ---------------------------------------------------------------- linetype

    public static string LinetypeToSpec(Linetype linetype)
    {
        if (linetype == null || linetype.IsByLayer) return "bylayer";
        if (linetype.IsByBlock) return "byblock";
        return Names.LowerAscii(linetype.Name);
    }

    public static Linetype LinetypeFromSpec(DxfDocument doc, string value, bool allowByLayer)
    {
        if (value == "bylayer")
        {
            if (!allowByLayer) throw DxfErrors.BadSchema("linetype layer không được là bylayer");
            return Linetype.ByLayer;
        }
        if (value == "byblock")
        {
            if (!allowByLayer) throw DxfErrors.BadSchema("linetype layer không được là byblock");
            return Linetype.ByBlock;
        }
        if (!Names.IsFoldedName(value)) throw DxfErrors.BadSchema("tên linetype không hợp lệ: " + value);
        foreach (var existing in doc.Linetypes)
        {
            if (string.Equals(existing.Name, value, StringComparison.OrdinalIgnoreCase)) return existing;
        }
        var created = new Linetype(value);
        doc.Linetypes.Add(created);
        return created;
    }

    // ---------------------------------------------------------------- lineweight

    public static string LineweightToSpec(Lineweight weight) => weight switch
    {
        Lineweight.ByLayer => "bylayer",
        Lineweight.ByBlock => "byblock",
        Lineweight.Default => "default",
        _ => "lw:" + (int)weight,
    };

    public static Lineweight LineweightFromSpec(string value, bool allowByLayer)
    {
        if (value == "bylayer")
        {
            if (!allowByLayer) throw DxfErrors.BadSchema("lineweight layer không được là bylayer");
            return Lineweight.ByLayer;
        }
        if (value == "byblock")
        {
            if (!allowByLayer) throw DxfErrors.BadSchema("lineweight layer không được là byblock");
            return Lineweight.ByBlock;
        }
        if (value == "default") return Lineweight.Default;
        if (Names.IsLineweightValue(value)
            && int.TryParse(value.Substring(3), NumberStyles.Integer, CultureInfo.InvariantCulture, out var n))
            return (Lineweight)n;
        throw DxfErrors.BadSchema("lineweight không hợp lệ: " + value);
    }

    // ---------------------------------------------------------------- oid

    /// <summary>Đọc `oid` từ XData `CADGIT` (bản ghi chuỗi 1000 đầu tiên).</summary>
    public static string? ReadOid(XDataDictionary xdata)
    {
        if (!xdata.TryGetValue(AppId, out var app)) return null;
        foreach (var record in app.XDataRecord)
        {
            if (record.Code == XDataCode.String && record.Value is string text)
            {
                if (!Names.OidPattern.IsMatch(text))
                    throw DxfErrors.BadSchema("entity.xdata.oid không hợp lệ");
                return text;
            }
        }
        return null;
    }

    /// <summary>Ghi `oid` vào XData `CADGIT` (đúng một bản ghi chuỗi).</summary>
    public static void WriteOid(DxfDocument doc, XDataDictionary xdata, string oid)
    {
        if (!Names.OidPattern.IsMatch(oid))
            throw DxfErrors.BadSchema("oid không hợp lệ");
        EnsureAppId(doc);
        var app = new XData(doc.ApplicationRegistries[AppId]);
        app.XDataRecord.Add(new XDataRecord(XDataCode.String, oid));
        xdata[AppId] = app;
    }

    public static void EnsureAppId(DxfDocument doc)
    {
        if (!doc.ApplicationRegistries.Contains(AppId))
            doc.ApplicationRegistries.Add(new ApplicationRegistry(AppId));
    }

    // ---------------------------------------------------------------- sync

    /// <summary>
    /// Đọc điểm đồng bộ trong XData `CADGIT` của layer `0` (D37):
    /// đúng một nhóm `1000` giá trị `sync:&lt;64 hex&gt;`; không có thì `null`.
    /// </summary>
    public static string? ReadSyncCommit(Layer layerZero)
    {
        if (!layerZero.XData.TryGetValue(AppId, out var app)) return null;
        string? found = null;
        foreach (var record in app.XDataRecord)
        {
            if (record.Code != XDataCode.String || !(record.Value is string text)) continue;
            if (!text.StartsWith(SyncPrefix, StringComparison.Ordinal)) continue;
            if (found != null)
                throw DxfErrors.BadSchema("diem dong bo bi trung trong layer 0");
            var hash = text.Substring(SyncPrefix.Length);
            if (!Names.HashPattern.IsMatch(hash))
                throw DxfErrors.BadSchema("điểm đồng bộ không hợp lệ trong layer 0");
            found = hash;
        }
        return found;
    }

    /// <summary>Ghi điểm đồng bộ vào XData `CADGIT` của layer `0`, giữ nguyên các bản ghi khác.</summary>
    public static void WriteSyncCommit(DxfDocument doc, Layer layerZero, string? commit)
    {
        if (commit != null && !Names.HashPattern.IsMatch(commit))
            throw DxfErrors.BadSchema("syncCommit không hợp lệ");
        EnsureAppId(doc);
        XData kept = new XData(doc.ApplicationRegistries[AppId]);
        if (layerZero.XData.TryGetValue(AppId, out var existing))
        {
            foreach (var record in existing.XDataRecord)
            {
                if (record.Code == XDataCode.String && record.Value is string text && text.StartsWith(SyncPrefix, StringComparison.Ordinal))
                    continue;
                kept.XDataRecord.Add(new XDataRecord(record.Code, record.Value));
            }
        }
        if (commit != null)
            kept.XDataRecord.Add(new XDataRecord(XDataCode.String, SyncPrefix + commit));
        if (kept.XDataRecord.Count == 0)
            layerZero.XData.Remove(AppId);
        else
            layerZero.XData[AppId] = kept;
    }

    // ---------------------------------------------------------------- entity

    private static double Rad(double degrees) => degrees * Math.PI / 180.0;

    private static double Deg(double radians) => radians * 180.0 / Math.PI;

    private static JArray Pt(Vector3 p) => new JArray(p.X, p.Y, p.Z);

    private static Vector3 ToVector3(JToken token, string what)
    {
        var array = token as JArray;
        if (array == null || array.Count != 3)
            throw DxfErrors.BadSchema(what + " phai la mang 3 so");
        return new Vector3(ToDouble(array[0], what), ToDouble(array[1], what), ToDouble(array[2], what));
    }

    private static double ToDouble(JToken token, string what)
    {
        if (token is JValue value && (value.Type == JTokenType.Float || value.Type == JTokenType.Integer))
            return value.Value<double>();
        throw DxfErrors.BadSchema(what + " phai la so");
    }

    private static JObject PropsOf(EntityObject entity) => new JObject
    {
        ["color"] = ColorToSpec(entity.Color),
        ["linetype"] = LinetypeToSpec(entity.Linetype),
        ["lineweight"] = LineweightToSpec(entity.Lineweight),
    };

    private static void ApplyProps(DxfDocument doc, EntityObject entity, JObject props)
    {
        entity.Color = ColorFromSpec(RequireString(props, "color"));
        entity.Linetype = LinetypeFromSpec(doc, RequireString(props, "linetype"), true);
        entity.Lineweight = LineweightFromSpec(RequireString(props, "lineweight"), true);
    }

    private static string RequireString(JObject obj, string name)
    {
        if (obj[name] is JValue value && value.Type == JTokenType.String)
            return (string)value.Value!;
        throw DxfErrors.BadSchema("thieu truong chuoi: " + name);
    }

    private static JObject? NormalOf(Vector3 normal)
    {
        if (normal.X == 0.0 && normal.Y == 0.0 && normal.Z == 1.0) return null;
        return new JObject { ["normal"] = new JArray(normal.X, normal.Y, normal.Z) };
    }

    private static Vector3 ReadNormal(JToken? token)
    {
        if (token == null) return new Vector3(0, 0, 1);
        var array = token as JArray;
        if (array == null || array.Count != 3)
            throw DxfErrors.BadSchema("normal phai la mang 3 so");
        return new Vector3(ToDouble(array[0], "normal"), ToDouble(array[1], "normal"), ToDouble(array[2], "normal"));
    }

    /// <summary>Đọc entity thành `WtEntity`. Kiểu không nằm trong 10 kiểu spec → `unsupported`.</summary>
    public static WtEntity ToWtEntity(EntityObject entity, string layerKey)
    {
        string? oid = ReadOid(entity.XData);
        var props = PropsOf(entity);
        string type;
        JObject? geom;
        bool supported = true;
        switch (entity)
        {
            case Line line:
                type = "Line";
                geom = new JObject { ["start"] = Pt(line.StartPoint), ["end"] = Pt(line.EndPoint) };
                break;
            case Point point:
                type = "Point";
                geom = new JObject { ["position"] = Pt(point.Position) };
                break;
            case Circle circle:
                type = "Circle";
                geom = new JObject { ["center"] = Pt(circle.Center), ["radius"] = circle.Radius };
                AddNormal(geom, circle.Normal);
                break;
            case Arc arc:
                type = "Arc";
                geom = new JObject
                {
                    ["center"] = Pt(arc.Center),
                    ["radius"] = arc.Radius,
                    ["startAngle"] = Rad(arc.StartAngle),
                    ["endAngle"] = Rad(arc.EndAngle),
                };
                AddNormal(geom, arc.Normal);
                break;
            case Ellipse ellipse:
                if (ellipse.MajorAxis <= 0.0 || ellipse.MinorAxis < 0.0)
                {
                    type = "Ellipse";
                    geom = null;
                    supported = false;
                    break;
                }
                type = "Ellipse";
                // netDxf luu truong truc day du (duong kinh): ban truc = MajorAxis / 2.
                double semiMajor = ellipse.MajorAxis / 2.0;
                if (semiMajor <= 0.0 || ellipse.MinorAxis < 0.0)
                {
                    geom = null;
                    supported = false;
                    break;
                }
                double rot = Rad(ellipse.Rotation);
                geom = new JObject
                {
                    ["center"] = Pt(ellipse.Center),
                    ["majorAxis"] = new JArray(
                        semiMajor * Math.Cos(rot),
                        semiMajor * Math.Sin(rot),
                        0.0),
                    ["radiusRatio"] = ellipse.MinorAxis / ellipse.MajorAxis,
                };
                if (ellipse.IsFullEllipse)
                    geom["closed"] = true;
                else
                {
                    geom["startParam"] = Rad(ellipse.StartAngle);
                    geom["endParam"] = Rad(ellipse.EndAngle);
                }
                AddNormal(geom, ellipse.Normal);
                break;
            case Polyline2D poly2d:
                if (poly2d.SmoothType != PolylineSmoothType.NoSmooth)
                {
                    type = "LWPolyline";
                    geom = null;
                    supported = false;
                    break;
                }
                type = "LWPolyline";
                geom = LwGeom(poly2d.Vertexes, poly2d.IsClosed, poly2d.Elevation);
                AddNormal(geom, poly2d.Normal);
                break;
            case Polyline3D poly3d:
                if (poly3d.SmoothType != PolylineSmoothType.NoSmooth)
                {
                    type = "Polyline3d";
                    geom = null;
                    supported = false;
                    break;
                }
                type = "Polyline3d";
                var vertices = new JArray();
                foreach (var position in poly3d.Vertexes)
                    vertices.Add(Pt(position));
                geom = new JObject { ["vertices"] = vertices };
                if (poly3d.IsClosed) geom["closed"] = true;
                break;
            case Text text:
                if (text.Alignment != TextAlignment.BaselineLeft)
                {
                    // netDxf Text không có điểm căn lề thứ hai (D37 quy tắc 3).
                    type = "Text";
                    geom = null;
                    supported = false;
                    break;
                }
                type = "Text";
                geom = new JObject
                {
                    ["position"] = Pt(text.Position),
                    ["height"] = text.Height,
                    ["rotation"] = Rad(text.Rotation),
                    ["contents"] = text.Value,
                    ["style"] = Names.LowerAscii(text.Style.Name),
                    ["widthFactor"] = text.WidthFactor,
                    ["oblique"] = text.ObliqueAngle,
                };
                AddNormal(geom, text.Normal);
                break;
            case MText mtext:
                type = "MText";
                geom = new JObject
                {
                    ["location"] = Pt(mtext.Position),
                    ["height"] = mtext.Height,
                    ["rotation"] = Rad(mtext.Rotation),
                    ["contents"] = mtext.Value,
                    ["style"] = Names.LowerAscii(mtext.Style.Name),
                    ["width"] = mtext.RectangleWidth,
                    ["attachment"] = (int)mtext.AttachmentPoint,
                };
                AddNormal(geom, mtext.Normal);
                break;
            default:
                type = entity.Type.ToString().ToUpperInvariant();
                geom = null;
                supported = false;
                break;
        }
        return new WtEntity(entity.Handle, layerKey, oid, type, geom, props, !supported);
    }

    private static void AddNormal(JObject geom, Vector3 normal)
    {
        var token = NormalOf(normal);
        if (token != null) geom["normal"] = token["normal"];
    }

    private static JObject LwGeom(IList<Polyline2DVertex> vertexes, bool closed, double elevation)
    {
        var vertices = new JArray();
        foreach (var vertex in vertexes)
        {
            vertices.Add(new JArray(
                vertex.Position.X, vertex.Position.Y,
                vertex.Bulge, vertex.StartWidth, vertex.EndWidth));
        }
        var geom = new JObject { ["vertices"] = vertices };
        if (closed) geom["closed"] = true;
        if (elevation != 0.0) geom["elevation"] = elevation;
        return geom;
    }

    /// <summary>Tạo entity netDxf mới từ thao tác `Create` (đích đã kiểm tra hợp lệ ở core).</summary>
    public static EntityObject CreateEntity(DxfDocument doc, Layer layer, string type, JObject geom, JObject props)
    {
        EntityObject entity = type switch
        {
            "Line" => new Line(ToVector3(geom["start"]!, "start"), ToVector3(geom["end"]!, "end")),
            "Point" => new Point(ToVector3(geom["position"]!, "position")),
            "Circle" => NewCircle(geom),
            "Arc" => NewArc(geom),
            "Ellipse" => NewEllipse(geom),
            "LWPolyline" => NewPolyline2D(geom, 5),
            "Polyline2d" => NewPolyline2D(geom, 3),
            "Polyline3d" => NewPolyline3d(geom),
            "Text" => NewText(doc, geom),
            "MText" => NewMText(doc, geom),
            _ => throw new CoreException(CoreErrorCode.InvalidSnapshot, "kiểu entity không hỗ trợ để tạo: " + type),
        };
        entity.Layer = layer;
        ApplyProps(doc, entity, props);
        ApplyNormal(entity, geom["normal"]);
        return entity;
    }

    /// <summary>Sửa entity tại chỗ theo thao tác `Update` (giữ handle, giữ XData ứng dụng khác).</summary>
    public static void UpdateEntity(DxfDocument doc, EntityObject entity, string type, JObject geom, JObject props)
    {
        switch (entity)
        {
            case Line line when type == "Line":
                line.StartPoint = ToVector3(geom["start"]!, "start");
                line.EndPoint = ToVector3(geom["end"]!, "end");
                break;
            case Point point when type == "Point":
                point.Position = ToVector3(geom["position"]!, "position");
                break;
            case Circle circle when type == "Circle":
                circle.Center = ToVector3(geom["center"]!, "center");
                circle.Radius = ToDouble(geom["radius"]!, "radius");
                ApplyNormal(entity, geom["normal"]);
                break;
            case Arc arc when type == "Arc":
                arc.Center = ToVector3(geom["center"]!, "center");
                arc.Radius = ToDouble(geom["radius"]!, "radius");
                arc.StartAngle = Deg(ToDouble(geom["startAngle"]!, "startAngle"));
                arc.EndAngle = Deg(ToDouble(geom["endAngle"]!, "endAngle"));
                ApplyNormal(entity, geom["normal"]);
                break;
            case Ellipse ellipse when type == "Ellipse":
                ApplyEllipse(ellipse, geom);
                ApplyNormal(entity, geom["normal"]);
                break;
            case Polyline2D poly2d when type == "LWPolyline" || type == "Polyline2d":
                ApplyPolyline2D(poly2d, geom, type == "Polyline2d" ? 3 : 5);
                ApplyNormal(entity, geom["normal"]);
                break;
            case Polyline3D poly3d when type == "Polyline3d":
                ApplyPolyline3d(poly3d, geom);
                break;
            case Text text when type == "Text":
                ApplyText(doc, text, geom);
                ApplyNormal(entity, geom["normal"]);
                break;
            case MText mtext when type == "MText":
                ApplyMText(doc, mtext, geom);
                ApplyNormal(entity, geom["normal"]);
                break;
            default:
                throw new CoreException(CoreErrorCode.InvalidSnapshot,
                    "không sửa được entity kiểu " + entity.Type + " thành " + type);
        }
        ApplyProps(doc, entity, props);
    }

    private static void ApplyNormal(EntityObject entity, JToken? normal)
    {
        entity.Normal = ReadNormal(normal);
    }

    // ---------------------------------------------------------------- hình học

    private static Circle NewCircle(JObject geom)
    {
        var circle = new Circle(ToVector3(geom["center"]!, "center"), ToDouble(geom["radius"]!, "radius"));
        ApplyNormal(circle, geom["normal"]);
        return circle;
    }

    private static Arc NewArc(JObject geom)
    {
        var arc = new Arc(
            ToVector3(geom["center"]!, "center"),
            ToDouble(geom["radius"]!, "radius"),
            Deg(ToDouble(geom["startAngle"]!, "startAngle")),
            Deg(ToDouble(geom["endAngle"]!, "endAngle")));
        ApplyNormal(arc, geom["normal"]);
        return arc;
    }

    private static Ellipse NewEllipse(JObject geom)
    {
        var major = ToVector3(geom["majorAxis"]!, "majorAxis");
        // netDxf luu truong truc day du (duong kinh): nhan doi ban truc.
        double length = 2.0 * Math.Sqrt(major.X * major.X + major.Y * major.Y);
        if (length <= 0.0)
            throw DxfErrors.BadSchema("majorAxis phai co do dai duong");
        double ratio = ToDouble(geom["radiusRatio"]!, "radiusRatio");
        if (ratio <= 0.0)
            throw DxfErrors.BadSchema("radiusRatio phai duong");
        var ellipse = new Ellipse(ToVector3(geom["center"]!, "center"), length, length * ratio);
        ellipse.Rotation = Deg(Math.Atan2(major.Y, major.X));
        if (geom["closed"] != null)
        {
            ellipse.StartAngle = 0.0;
            ellipse.EndAngle = 360.0;
        }
        else
        {
            ellipse.StartAngle = Deg(ToDouble(geom["startParam"]!, "startParam"));
            ellipse.EndAngle = Deg(ToDouble(geom["endParam"]!, "endParam"));
        }
        ApplyNormal(ellipse, geom["normal"]);
        return ellipse;
    }

    private static void ApplyEllipse(Ellipse ellipse, JObject geom)
    {
        var major = ToVector3(geom["majorAxis"]!, "majorAxis");
        double length = Math.Sqrt(major.X * major.X + major.Y * major.Y);
        if (length <= 0.0)
            throw DxfErrors.BadSchema("majorAxis phai co do dai duong");
        double ratio = ToDouble(geom["radiusRatio"]!, "radiusRatio");
        if (ratio <= 0.0)
            throw DxfErrors.BadSchema("radiusRatio phai duong");
        ellipse.Center = ToVector3(geom["center"]!, "center");
        ellipse.SetAxis(length, length * ratio);
        ellipse.Rotation = Deg(Math.Atan2(major.Y, major.X));
        if (geom["closed"] != null)
        {
            ellipse.StartAngle = 0.0;
            ellipse.EndAngle = 360.0;
        }
        else
        {
            ellipse.StartAngle = Deg(ToDouble(geom["startParam"]!, "startParam"));
            ellipse.EndAngle = Deg(ToDouble(geom["endParam"]!, "endParam"));
        }
    }

    private static Polyline2D NewPolyline2D(JObject geom, int vertexSize)
    {
        var source = geom["vertices"] as JArray;
        if (source == null)
            throw DxfErrors.BadSchema("vertices phai la mang");
        var vertexes = new List<Polyline2DVertex>();
        foreach (var item in source)
        {
            var vertex = item as JArray;
            if (vertex == null || vertex.Count != vertexSize)
                throw DxfErrors.BadSchema("dinh polyline sai dinh dang");
            var created = new Polyline2DVertex(ToDouble(vertex[0], "x"), ToDouble(vertex[1], "y"), ToDouble(vertex[2], "bulge"));
            if (vertexSize == 5)
            {
                created.StartWidth = ToDouble(vertex[3], "sw");
                created.EndWidth = ToDouble(vertex[4], "ew");
            }
            vertexes.Add(created);
        }
        var polyline = new Polyline2D(vertexes);
        if (geom["closed"] != null) polyline.IsClosed = true;
        if (geom["elevation"] != null) polyline.Elevation = ToDouble(geom["elevation"]!, "elevation");
        ApplyNormal(polyline, geom["normal"]);
        return polyline;
    }

    private static void ApplyPolyline2D(Polyline2D polyline, JObject geom, int vertexSize)
    {
        var fresh = NewPolyline2D(geom, vertexSize);
        polyline.Vertexes.Clear();
        foreach (var vertex in fresh.Vertexes)
            polyline.Vertexes.Add(new Polyline2DVertex(vertex.Position, vertex.Bulge)
            {
                StartWidth = vertex.StartWidth,
                EndWidth = vertex.EndWidth,
            });
        polyline.IsClosed = fresh.IsClosed;
        polyline.Elevation = fresh.Elevation;
    }

    private static Polyline3D NewPolyline3d(JObject geom)
    {
        var source = geom["vertices"] as JArray;
        if (source == null)
            throw DxfErrors.BadSchema("vertices phai la mang");
        var points = new List<Vector3>();
        foreach (var item in source)
            points.Add(ToVector3(item, "vertex"));
        var polyline = new Polyline3D(points);
        if (geom["closed"] != null) polyline.IsClosed = true;
        return polyline;
    }

    private static void ApplyPolyline3d(Polyline3D polyline, JObject geom)
    {
        var fresh = NewPolyline3d(geom);
        polyline.Vertexes.Clear();
        foreach (var position in fresh.Vertexes)
            polyline.Vertexes.Add(position);
        polyline.IsClosed = fresh.IsClosed;
    }

    private static Text NewText(DxfDocument doc, JObject geom)
    {
        if (Aligned(geom))
            throw new CoreException(CoreErrorCode.LossyWrite, "Text căn lề không được hỗ trợ trên đường DXF",
                new Dictionary<string, object?> { ["type"] = "Text" });
        var text = new Text(RequireContents(geom), ToVector3(geom["position"]!, "position"), ToDouble(geom["height"]!, "height"));
        text.Rotation = Deg(ToDouble(geom["rotation"]!, "rotation"));
        text.Style = FindOrCreateStyle(doc, RequireString(geom, "style"));
        if (geom["widthFactor"] != null) text.WidthFactor = ToDouble(geom["widthFactor"]!, "widthFactor");
        if (geom["oblique"] != null) text.ObliqueAngle = ToDouble(geom["oblique"]!, "oblique");
        if (IsTrue(geom["mirrorX"])) text.IsBackward = true;
        if (IsTrue(geom["mirrorY"])) text.IsUpsideDown = true;
        ApplyNormal(text, geom["normal"]);
        return text;
    }

    private static void ApplyText(DxfDocument doc, Text text, JObject geom)
    {
        if (Aligned(geom))
            throw new CoreException(CoreErrorCode.LossyWrite, "Text căn lề không được hỗ trợ trên đường DXF",
                new Dictionary<string, object?> { ["type"] = "Text" });
        text.Position = ToVector3(geom["position"]!, "position");
        text.Height = ToDouble(geom["height"]!, "height");
        text.Rotation = Deg(ToDouble(geom["rotation"]!, "rotation"));
        text.Value = RequireContents(geom);
        text.Style = FindOrCreateStyle(doc, RequireString(geom, "style"));
        text.WidthFactor = geom["widthFactor"] != null ? ToDouble(geom["widthFactor"]!, "widthFactor") : 1.0;
        text.ObliqueAngle = geom["oblique"] != null ? ToDouble(geom["oblique"]!, "oblique") : 0.0;
        text.IsBackward = IsTrue(geom["mirrorX"]);
        text.IsUpsideDown = IsTrue(geom["mirrorY"]);
    }

    private static bool Aligned(JObject geom)
    {
        return ToInt(geom["hAlign"], 0) != 0 || ToInt(geom["vAlign"], 0) != 0;
    }

    private static int ToInt(JToken? token, int fallback)
    {
        if (token == null) return fallback;
        if (token is JValue value && value.Type == JTokenType.Integer)
            return value.Value<int>();
        throw DxfErrors.BadSchema("trường số nguyên không hợp lệ");
    }

    private static bool IsTrue(JToken? token)
    {
        return token is JValue value && value.Type == JTokenType.Boolean && value.Value<bool>();
    }

    private static string RequireContents(JObject geom)
    {
        var value = RequireString(geom, "contents");
        return value.Normalize(System.Text.NormalizationForm.FormC);
    }

    private static MText NewMText(DxfDocument doc, JObject geom)
    {
        var mtext = new MText(ToVector3(geom["location"]!, "location"), ToDouble(geom["height"]!, "height"));
        mtext.Rotation = Deg(ToDouble(geom["rotation"]!, "rotation"));
        mtext.Value = RequireContents(geom);
        mtext.Style = FindOrCreateStyle(doc, RequireString(geom, "style"));
        if (geom["width"] != null) mtext.RectangleWidth = ToDouble(geom["width"]!, "width");
        int attachment = ToInt(geom["attachment"], 1);
        if (attachment < 1 || attachment > 9)
            throw DxfErrors.BadSchema("attachment phai tu 1 den 9");
        mtext.AttachmentPoint = (MTextAttachmentPoint)attachment;
        ApplyNormal(mtext, geom["normal"]);
        return mtext;
    }

    private static void ApplyMText(DxfDocument doc, MText mtext, JObject geom)
    {
        mtext.Position = ToVector3(geom["location"]!, "location");
        mtext.Height = ToDouble(geom["height"]!, "height");
        mtext.Rotation = Deg(ToDouble(geom["rotation"]!, "rotation"));
        mtext.Value = RequireContents(geom);
        mtext.Style = FindOrCreateStyle(doc, RequireString(geom, "style"));
        mtext.RectangleWidth = geom["width"] != null ? ToDouble(geom["width"]!, "width") : 0.0;
        int attachment = ToInt(geom["attachment"], 1);
        if (attachment < 1 || attachment > 9)
            throw DxfErrors.BadSchema("attachment phai tu 1 den 9");
        mtext.AttachmentPoint = (MTextAttachmentPoint)attachment;
    }

    private static TextStyle FindOrCreateStyle(DxfDocument doc, string name)
    {
        if (!Names.IsFoldedName(name)) throw DxfErrors.BadSchema("tên style không hợp lệ: " + name);
        foreach (var existing in doc.TextStyles)
        {
            if (string.Equals(existing.Name, name, StringComparison.OrdinalIgnoreCase)) return existing;
        }
        var created = new TextStyle(name, "txt.shx");
        doc.TextStyles.Add(created);
        return created;
    }
}
