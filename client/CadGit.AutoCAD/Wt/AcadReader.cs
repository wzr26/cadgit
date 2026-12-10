using System;
using Autodesk.AutoCAD.DatabaseServices;
using Autodesk.AutoCAD.Geometry;
using CadGit.AutoCAD.Mapping;
using Newtonsoft.Json.Linq;

namespace CadGit.AutoCAD.Wt
{
    /// <summary>
    /// Entity đọc từ bản vẽ: handle, layer, oid, kiểu, geom + props working-tree.
    /// `Unsupported` = kiểu ngoài 10 kiểu format §6 (không version, chỉ cảnh báo).
    /// </summary>
    public sealed class ReadEntity
    {
        public string Handle { get; }
        public string LayerKey { get; }
        public string LayerName { get; }
        public string? Oid { get; }
        public string Type { get; }
        public JObject? Geom { get; }
        public JObject Props { get; }
        public bool Unsupported { get; }
        public string? OrigLinetype { get; }
        public string? OrigStyle { get; }

        public ReadEntity(string handle, string layerKey, string layerName, string? oid, string type, JObject? geom, JObject props, bool unsupported, string? origLinetype, string? origStyle)
        {
            Handle = handle;
            LayerKey = layerKey;
            LayerName = layerName;
            Oid = oid;
            Type = type;
            Geom = geom;
            Props = props;
            Unsupported = unsupported;
            OrigLinetype = origLinetype;
            OrigStyle = origStyle;
        }
    }

    /// <summary>
    /// Entity → DTO thuần. Mọi quyết định (màu, OCS, căn lề) gọi vào
    /// `CadGit.AutoCAD.Mapping`; lớp này chỉ chép dữ liệu AutoCAD.
    /// Chỉ đọc (không mở ForWrite, không cần `LockDocument`).
    /// </summary>
    public static class AcadReader
    {
        public static ReadEntity Read(Entity entity, Transaction tr)
        {
            string handle = entity.Handle.ToString();
            string layerName = LayerNameOf(entity, tr);
            string layerKey = PropMapping.LayerKey(layerName);
            string? oid = OidXData.ReadOid(entity, tr);
            var (origLt, origSt) = OidXData.ReadResourceNames(entity, tr);
            JObject props = ReadProps(entity, tr);

            // P5-11: switch theo tên lớp CLR; trường Type ghi tên kiểu theo spec §6
            // (LWPolyline, Point, Text), không phải tên lớp CLR.
            string clrName = entity.GetType().Name;
            string name = EntityTypeNames.ToWtType(clrName);
            try
            {
                JObject? geom = clrName switch
                {
                    nameof(Line) => AcadConverter.LineToWt(ReadLine((Line)entity)),
                    nameof(DBPoint) => AcadConverter.PointToWt(new AcadPoint { X = ((DBPoint)entity).Position.X, Y = ((DBPoint)entity).Position.Y, Z = ((DBPoint)entity).Position.Z }),
                    nameof(Circle) => AcadConverter.CircleToWt(ReadCircle((Circle)entity)),
                    nameof(Arc) => AcadConverter.ArcToWt(ReadArc((Arc)entity)),
                    nameof(Ellipse) => AcadConverter.EllipseToWt(ReadEllipse((Ellipse)entity)),
                    nameof(Polyline) => AcadConverter.LwPolylineToWt(ReadLwPolyline((Polyline)entity)),
                    nameof(Polyline2d) => AcadConverter.Polyline2dToWt(ReadPolyline2d((Polyline2d)entity, tr)),
                    nameof(Polyline3d) => AcadConverter.Polyline3dToWt(ReadPolyline3d((Polyline3d)entity, tr)),
                    nameof(DBText) => AcadConverter.TextToWt(ReadText((DBText)entity, tr)),
                    nameof(MText) => AcadConverter.MTextToWt(ReadMText((MText)entity, tr)),
                    _ => null,
                };
                if (geom == null)
                    return new ReadEntity(handle, layerKey, layerName, oid, name, null, props, true, origLt, origSt);
                return new ReadEntity(handle, layerKey, layerName, oid, name, geom, props, false, origLt, origSt);
            }
            catch (MappingException)
            {
                // Giá trị ngoài schema (vd Text căn lề thiếu điểm): coi như
                // không hỗ trợ thay vì làm sập lần quét.
                return new ReadEntity(handle, layerKey, layerName, oid, name, null, props, true, origLt, origSt);
            }
        }

        public static string LayerNameOf(Entity entity, Transaction tr)
        {
            var record = (LayerTableRecord)tr.GetObject(entity.LayerId, OpenMode.ForRead);
            return record.Name;
        }

        public static JObject ReadProps(Entity entity, Transaction tr)
        {
            return new JObject
            {
                ["color"] = ReadColor(entity),
                ["linetype"] = ReadLinetype(entity, tr),
                ["lineweight"] = PropMapping.LineweightFromHundredths((int)entity.LineWeight),
            };
        }

        private static string ReadColor(Entity entity)
        {
            var color = entity.Color;
            if (color.IsByLayer) return "bylayer";
            if (color.IsByBlock) return "byblock";
            if (color.IsByColor)
                return PropMapping.ColorFromRgb(color.Red, color.Green, color.Blue);
            return PropMapping.ColorFromAci(color.ColorIndex);
        }

        private static string ReadLinetype(Entity entity, Transaction tr)
        {
            var record = (LinetypeTableRecord)tr.GetObject(entity.LinetypeId, OpenMode.ForRead);
            string name = record.Name;
            if (name.Equals("ByLayer", StringComparison.OrdinalIgnoreCase)) return "bylayer";
            if (name.Equals("ByBlock", StringComparison.OrdinalIgnoreCase)) return "byblock";
            return PropMapping.FoldName(name);
        }

        private static string StyleNameOf(ObjectId styleId, Transaction tr)
        {
            var record = (TextStyleTableRecord)tr.GetObject(styleId, OpenMode.ForRead);
            return PropMapping.FoldName(record.Name);
        }

        private static AcadLine ReadLine(Line line) => new AcadLine
        {
            Sx = line.StartPoint.X, Sy = line.StartPoint.Y, Sz = line.StartPoint.Z,
            Ex = line.EndPoint.X, Ey = line.EndPoint.Y, Ez = line.EndPoint.Z,
        };

        private static AcadCircle ReadCircle(Circle c) => new AcadCircle
        {
            Cx = c.Center.X, Cy = c.Center.Y, Cz = c.Center.Z,
            Radius = c.Radius, Nx = c.Normal.X, Ny = c.Normal.Y, Nz = c.Normal.Z,
        };

        private static AcadArc ReadArc(Arc a) => new AcadArc
        {
            Cx = a.Center.X, Cy = a.Center.Y, Cz = a.Center.Z,
            Radius = a.Radius, StartAngle = a.StartAngle, EndAngle = a.EndAngle,
            Nx = a.Normal.X, Ny = a.Normal.Y, Nz = a.Normal.Z,
        };

        private static AcadEllipse ReadEllipse(Ellipse e)
        {
            double span = NormalizeAngle(e.EndParam - e.StartParam);
            bool closed = Math.Abs(span - 2.0 * Math.PI) < 1e-9 || Math.Abs(span) < 1e-9;
            return new AcadEllipse
            {
                Cx = e.Center.X, Cy = e.Center.Y, Cz = e.Center.Z,
                MaxX = e.MajorAxis.X, MaxY = e.MajorAxis.Y, MaxZ = e.MajorAxis.Z,
                RadiusRatio = e.RadiusRatio,
                IsClosed = closed,
                StartParam = closed ? 0.0 : e.StartParam,
                EndParam = closed ? 0.0 : e.EndParam,
                Nx = e.Normal.X, Ny = e.Normal.Y, Nz = e.Normal.Z,
            };
        }

        private static AcadLwPolyline ReadLwPolyline(Polyline poly)
        {
            var d = new AcadLwPolyline
            {
                Closed = poly.Closed,
                Elevation = poly.Elevation,
                Nx = poly.Normal.X, Ny = poly.Normal.Y, Nz = poly.Normal.Z,
            };
            for (int i = 0; i < poly.NumberOfVertices; i++)
            {
                Point2d pt = poly.GetPoint2dAt(i);
                d.Vertices.Add(new AcadLwVertex
                {
                    X = pt.X, Y = pt.Y,
                    Bulge = poly.GetBulgeAt(i),
                    StartWidth = poly.GetStartWidthAt(i),
                    EndWidth = poly.GetEndWidthAt(i),
                });
            }
            return d;
        }

        private static AcadPolyline2d ReadPolyline2d(Polyline2d poly, Transaction tr)
        {
            var d = new AcadPolyline2d
            {
                Closed = poly.Closed,
                Elevation = poly.Elevation,
                Nx = poly.Normal.X, Ny = poly.Normal.Y, Nz = poly.Normal.Z,
            };
            // P5-09: fit/spline không nằm trong spec (unsupported, như đường MappingException).
            if (poly.PolyType != Poly2dType.SimplePoly)
                throw new MappingException("Polyline2d fit/spline: chưa hỗ trợ");
            foreach (ObjectId id in poly)
            {
                var vertex = (Vertex2d)tr.GetObject(id, OpenMode.ForRead);
                if (vertex.VertexType != Vertex2dType.SimpleVertex) continue;
                d.Vertices.Add(new AcadPline2dVertex { X = vertex.Position.X, Y = vertex.Position.Y, Bulge = vertex.Bulge });
            }
            return d;
        }

        private static AcadPolyline3d ReadPolyline3d(Polyline3d poly, Transaction tr)
        {
            // P5-09: như Polyline2d, chỉ SimplePoly và đỉnh thường.
            if (poly.PolyType != Poly3dType.SimplePoly)
                throw new MappingException("Polyline3d fit/spline: chưa hỗ trợ");
            var d = new AcadPolyline3d { Closed = poly.Closed };
            foreach (ObjectId id in poly)
            {
                var vertex = (PolylineVertex3d)tr.GetObject(id, OpenMode.ForRead);
                if (vertex.VertexType != Vertex3dType.SimpleVertex) continue;
                Point3d p = vertex.Position;
                d.Vertices.Add(new[] { p.X, p.Y, p.Z });
            }
            return d;
        }

        private static AcadText ReadText(DBText text, Transaction tr)
        {
            int h = (int)text.HorizontalMode;
            int v = (int)text.VerticalMode;
            bool aligned = h != 0 || v != 0;
            // Điểm căn lề: XY theo OCS (như insertion point), Z giữ nguyên
            // WCS (đúng tuyệt đối khi normal mặc định; xấp xỉ có ghi nhận
            // khi normal xoay — xem báo cáo P5-02).
            var (ax, ay, _) = OcsTransform.ToWcs(
                text.AlignmentPoint.X, text.AlignmentPoint.Y, 0.0,
                text.Normal.X, text.Normal.Y, text.Normal.Z);
            return new AcadText
            {
                X = text.Position.X, Y = text.Position.Y, Z = text.Position.Z,
                Height = text.Height, Rotation = text.Rotation,
                Contents = text.TextString ?? string.Empty,
                Style = StyleNameOf(text.TextStyleId, tr),
                WidthFactor = text.WidthFactor, Oblique = text.Oblique,
                HAlign = h, VAlign = v,
                HasAlignPoint = aligned,
                Ax = ax, Ay = ay, Az = aligned ? text.AlignmentPoint.Z : 0.0,
                MirrorX = text.IsMirroredInX, MirrorY = text.IsMirroredInY,
                Nx = text.Normal.X, Ny = text.Normal.Y, Nz = text.Normal.Z,
            };
        }

        private static AcadMText ReadMText(MText text, Transaction tr) => new AcadMText
        {
            X = text.Location.X, Y = text.Location.Y, Z = text.Location.Z,
            Width = text.Width, Height = text.TextHeight, Rotation = text.Rotation,
            Contents = text.Contents ?? string.Empty,
            Style = StyleNameOf(text.TextStyleId, tr),
            Attachment = (int)text.Attachment,
            Nx = text.Normal.X, Ny = text.Normal.Y, Nz = text.Normal.Z,
        };

        private static double NormalizeAngle(double a)
        {
            double twoPi = 2.0 * Math.PI;
            a %= twoPi;
            if (a < 0.0) a += twoPi;
            return a;
        }
    }
}
