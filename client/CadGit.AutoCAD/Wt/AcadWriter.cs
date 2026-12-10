using System;
using Autodesk.AutoCAD.DatabaseServices;
using Autodesk.AutoCAD.Geometry;
using CadGit.AutoCAD.Mapping;
using Newtonsoft.Json.Linq;

namespace CadGit.AutoCAD.Wt
{
    /// <summary>
    /// DTO → tạo/cập nhật entity. Mọi quyết định (màu, OCS, căn lề) ở lớp
    /// Mapping; lớp này chỉ chép dữ liệu + mở đúng đối tượng.
    ///
    /// - Sửa TẠI CHỖ để giữ handle; đổi kiểu mới xóa + tạo lại rồi gắn lại
    ///   đúng `oid` (plan §6.9).
    /// - Ghi đúng giá trị đã lượng tử (`n/10⁶`, `n/10⁹`): đọc lại + lượng tử
    ///   phải ra đúng `n` (ổn định ghi–đọc, plan §6.2). Vì geom working-tree
    ///   đã là số thực sau `FromBlob` (n/10⁶), ghi thẳng, KHÔNG làm tròn thêm.
    /// - Mọi hàm NHẬN `Transaction` hiện hành, không tự mở; caller giữ
    ///   `DocumentLock` (mọi ghi bản vẽ nằm trong hoặc nhận Transaction).
    /// </summary>
    public static class AcadWriter
    {
        // ---------------------------------------------------------------- tạo

        public static Entity Create(string type, JObject geom, JObject props, Database db, Transaction tr, ObjectId layerId)
        {
            Entity entity = type switch
            {
                "Line" => CreateLine(AcadConverter.WtToLine(geom)),
                "Point" => CreatePoint(AcadConverter.WtToPoint(geom)),
                "Circle" => CreateCircle(AcadConverter.WtToCircle(geom)),
                "Arc" => CreateArc(AcadConverter.WtToArc(geom)),
                "Ellipse" => CreateEllipse(AcadConverter.WtToEllipse(geom)),
                "LWPolyline" => CreateLwPolyline(AcadConverter.WtToLwPolyline(geom)),
                "Polyline2d" => CreatePolyline2d(AcadConverter.WtToPolyline2d(geom), db),
                "Polyline3d" => CreatePolyline3d(AcadConverter.WtToPolyline3d(geom)),
                "Text" => CreateText(AcadConverter.WtToText(geom), db, tr),
                "MText" => CreateMText(AcadConverter.WtToMText(geom), db, tr),
                _ => throw new MappingException("kiểu không hỗ trợ: " + type),
            };
            entity.LayerId = layerId;
            ApplyProps(entity, props, db, tr);
            return entity;
        }

        private static Line CreateLine(AcadLine d) =>
            new Line(new Point3d(d.Sx, d.Sy, d.Sz), new Point3d(d.Ex, d.Ey, d.Ez));

        private static DBPoint CreatePoint(AcadPoint d) =>
            new DBPoint(new Point3d(d.X, d.Y, d.Z));

        private static Circle CreateCircle(AcadCircle d)
        {
            var c = new Circle(new Point3d(d.Cx, d.Cy, d.Cz), Vector3d.ZAxis, d.Radius);
            c.Normal = new Vector3d(d.Nx, d.Ny, d.Nz);
            return c;
        }

        private static Arc CreateArc(AcadArc d)
        {
            var a = new Arc(new Point3d(d.Cx, d.Cy, d.Cz), d.Radius, d.StartAngle, d.EndAngle);
            a.Normal = new Vector3d(d.Nx, d.Ny, d.Nz);
            return a;
        }

        private static Ellipse CreateEllipse(AcadEllipse d)
        {
            var e = new Ellipse(
                new Point3d(d.Cx, d.Cy, d.Cz),
                new Vector3d(d.Nx, d.Ny, d.Nz),
                new Vector3d(d.MaxX, d.MaxY, d.MaxZ),
                d.RadiusRatio,
                d.IsClosed ? 0.0 : d.StartParam,
                d.IsClosed ? Math.PI * 2.0 : d.EndParam);
            return e;
        }

        private static Polyline CreateLwPolyline(AcadLwPolyline d)
        {
            var poly = new Polyline();
            poly.Normal = new Vector3d(d.Nx, d.Ny, d.Nz);
            poly.Elevation = d.Elevation;
            for (int i = 0; i < d.Vertices.Count; i++)
            {
                var v = d.Vertices[i];
                poly.AddVertexAt(i, new Point2d(v.X, v.Y), v.Bulge, v.StartWidth, v.EndWidth);
            }
            poly.Closed = d.Closed;
            return poly;
        }

        private static Polyline2d CreatePolyline2d(AcadPolyline2d d, Database db)
        {
            var poly = new Polyline2d();
            poly.Normal = new Vector3d(d.Nx, d.Ny, d.Nz);
            poly.Elevation = d.Elevation;
            poly.Closed = d.Closed;
            foreach (var v in d.Vertices)
            {
                var vertex = new Vertex2d(new Point3d(v.X, v.Y, 0.0), v.Bulge, 0.0, 0.0, 0.0);
                poly.AppendVertex(vertex);
            }
            return poly;
        }

        private static Polyline3d CreatePolyline3d(AcadPolyline3d d)
        {
            var poly = new Polyline3d();
            poly.Closed = d.Closed;
            foreach (var v in d.Vertices)
                poly.AppendVertex(new PolylineVertex3d(new Point3d(v[0], v[1], v[2])));
            return poly;
        }

        private static DBText CreateText(AcadText d, Database db, Transaction tr)
        {
            var text = new DBText();
            text.Position = new Point3d(d.X, d.Y, d.Z);
            text.Height = d.Height;
            text.Rotation = d.Rotation;
            text.TextString = d.Contents;
            text.TextStyleId = ResolveTextStyle(db, tr, d.Style);
            text.WidthFactor = d.WidthFactor;
            text.Oblique = d.Oblique;
            text.HorizontalMode = (TextHorizontalMode)d.HAlign;
            text.VerticalMode = (TextVerticalMode)d.VAlign;
            if (d.HasAlignPoint)
            {
                var (ox, oy, _) = OcsTransform.ToOcs(d.Ax, d.Ay, 0.0, d.Nx, d.Ny, d.Nz);
                text.AlignmentPoint = new Point3d(ox, oy, d.Az);
            }
            text.IsMirroredInX = d.MirrorX;
            text.IsMirroredInY = d.MirrorY;
            text.Normal = new Vector3d(d.Nx, d.Ny, d.Nz);
            return text;
        }

        private static MText CreateMText(AcadMText d, Database db, Transaction tr)
        {
            var text = new MText();
            text.Location = new Point3d(d.X, d.Y, d.Z);
            text.Contents = d.Contents;
            text.TextHeight = d.Height;
            text.Rotation = d.Rotation;
            text.TextStyleId = ResolveTextStyle(db, tr, d.Style);
            text.Width = d.Width;
            text.Attachment = (AttachmentPoint)d.Attachment;
            text.Normal = new Vector3d(d.Nx, d.Ny, d.Nz);
            return text;
        }

        // ---------------------------------------------------------------- sửa tại chỗ

        /// <summary>
        /// Sửa entity tại chỗ theo geom mới. Đổi kiểu → false (caller xóa +
        /// tạo lại rồi gắn lại `oid`).
        /// </summary>
        public static bool UpdateInPlace(Entity entity, string type, JObject geom, JObject props, Database db, Transaction tr)
        {
            // P5-11: so kiểu đã ánh xạ (LWPolyline, Point, Text) với kiểu của blob.
            if (EntityTypeNames.ToWtType(entity.GetType().Name) != type) return false;
            switch (type)
            {
                case "Line":
                    var line = AcadConverter.WtToLine(geom);
                    var ln = (Line)entity;
                    ln.StartPoint = new Point3d(line.Sx, line.Sy, line.Sz);
                    ln.EndPoint = new Point3d(line.Ex, line.Ey, line.Ez);
                    break;
                case "Point":
                    var pt = AcadConverter.WtToPoint(geom);
                    ((DBPoint)entity).Position = new Point3d(pt.X, pt.Y, pt.Z);
                    break;
                case "Circle":
                    var c = AcadConverter.WtToCircle(geom);
                    var circle = (Circle)entity;
                    circle.Center = new Point3d(c.Cx, c.Cy, c.Cz);
                    circle.Radius = c.Radius;
                    circle.Normal = new Vector3d(c.Nx, c.Ny, c.Nz);
                    break;
                case "Arc":
                    var a = AcadConverter.WtToArc(geom);
                    var arc = (Arc)entity;
                    arc.Center = new Point3d(a.Cx, a.Cy, a.Cz);
                    arc.Radius = a.Radius;
                    arc.StartAngle = a.StartAngle;
                    arc.EndAngle = a.EndAngle;
                    arc.Normal = new Vector3d(a.Nx, a.Ny, a.Nz);
                    break;
                case "Ellipse":
                    var e = AcadConverter.WtToEllipse(geom);
                    ((Ellipse)entity).Set(
                        new Point3d(e.Cx, e.Cy, e.Cz),
                        new Vector3d(e.Nx, e.Ny, e.Nz),
                        new Vector3d(e.MaxX, e.MaxY, e.MaxZ),
                        e.RadiusRatio,
                        e.IsClosed ? 0.0 : e.StartParam,
                        e.IsClosed ? Math.PI * 2.0 : e.EndParam);
                    break;
                case "LWPolyline":
                    UpdateLwPolyline((Polyline)entity, AcadConverter.WtToLwPolyline(geom));
                    break;
                case "Polyline2d":
                    UpdatePolyline2d((Polyline2d)entity, AcadConverter.WtToPolyline2d(geom), tr);
                    break;
                case "Polyline3d":
                    UpdatePolyline3d((Polyline3d)entity, AcadConverter.WtToPolyline3d(geom), tr);
                    break;
                case "Text":
                    UpdateText((DBText)entity, AcadConverter.WtToText(geom), db, tr);
                    break;
                case "MText":
                    UpdateMText((MText)entity, AcadConverter.WtToMText(geom), db, tr);
                    break;
                default:
                    return false;
            }
            ApplyProps(entity, props, db, tr);
            return true;
        }

        private static void UpdateLwPolyline(Polyline poly, AcadLwPolyline d)
        {
            poly.Normal = new Vector3d(d.Nx, d.Ny, d.Nz);
            poly.Elevation = d.Elevation;
            while (poly.NumberOfVertices > d.Vertices.Count)
                poly.RemoveVertexAt(poly.NumberOfVertices - 1);
            for (int i = 0; i < d.Vertices.Count; i++)
            {
                var v = d.Vertices[i];
                if (i < poly.NumberOfVertices)
                {
                    poly.SetPointAt(i, new Point2d(v.X, v.Y));
                    poly.SetBulgeAt(i, v.Bulge);
                    poly.SetStartWidthAt(i, v.StartWidth);
                    poly.SetEndWidthAt(i, v.EndWidth);
                }
                else
                {
                    poly.AddVertexAt(i, new Point2d(v.X, v.Y), v.Bulge, v.StartWidth, v.EndWidth);
                }
            }
            poly.Closed = d.Closed;
        }

        private static void UpdatePolyline2d(Polyline2d poly, AcadPolyline2d d, Transaction tr)
        {
            // Bề rộng đầu/cuối của đỉnh Polyline2d không được version (format §4.3)
            // nên phải giữ lại. Chép id ra collection trước rồi mới sửa cấu trúc.
            var ids = new ObjectIdCollection();
            foreach (ObjectId id in poly) ids.Add(id);
            var simpleIds = new ObjectIdCollection();
            var widths = new System.Collections.Generic.List<double[]>();
            foreach (ObjectId id in ids)
            {
                var existing = (Vertex2d)tr.GetObject(id, OpenMode.ForRead);
                if (existing.VertexType != Vertex2dType.SimpleVertex) continue;
                simpleIds.Add(id);
                widths.Add(new[] { existing.StartWidth, existing.EndWidth });
            }

            poly.Normal = new Vector3d(d.Nx, d.Ny, d.Nz);
            poly.Elevation = d.Elevation;
            poly.Closed = d.Closed;

            if (simpleIds.Count == ids.Count && simpleIds.Count == d.Vertices.Count)
            {
                // Số đỉnh không đổi: sửa tại chỗ, không Erase/Append → giữ handle
                // của từng đỉnh và tự nhiên giữ nguyên StartWidth/EndWidth.
                for (int i = 0; i < d.Vertices.Count; i++)
                {
                    var v = d.Vertices[i];
                    var vertex = (Vertex2d)tr.GetObject(simpleIds[i], OpenMode.ForWrite);
                    vertex.Position = new Point3d(v.X, v.Y, 0.0);
                    vertex.Bulge = v.Bulge;
                }
                return;
            }

            // Số đỉnh đổi: dựng lại như cũ (giữ entity + handle), nhưng đỉnh mới
            // thứ i nhận bề rộng của đỉnh cũ thứ i; đỉnh thừa lấy của đỉnh cũ cuối.
            foreach (ObjectId id in ids)
            {
                var vertex = (DBObject)tr.GetObject(id, OpenMode.ForWrite);
                vertex.Erase();
            }
            for (int i = 0; i < d.Vertices.Count; i++)
            {
                var v = d.Vertices[i];
                double sw = 0.0, ew = 0.0;
                if (widths.Count > 0)
                {
                    int w = i < widths.Count ? i : widths.Count - 1;
                    sw = widths[w][0];
                    ew = widths[w][1];
                }
                poly.AppendVertex(new Vertex2d(new Point3d(v.X, v.Y, 0.0), v.Bulge, sw, ew, 0.0));
            }
        }

        private static void UpdatePolyline3d(Polyline3d poly, AcadPolyline3d d, Transaction tr)
        {
            var ids = new ObjectIdCollection();
            foreach (ObjectId id in poly) ids.Add(id);
            foreach (ObjectId id in ids)
            {
                var vertex = (DBObject)tr.GetObject(id, OpenMode.ForWrite);
                vertex.Erase();
            }
            poly.Closed = d.Closed;
            foreach (var v in d.Vertices)
                poly.AppendVertex(new PolylineVertex3d(new Point3d(v[0], v[1], v[2])));
        }

        private static void UpdateText(DBText text, AcadText d, Database db, Transaction tr)
        {
            text.Position = new Point3d(d.X, d.Y, d.Z);
            text.Height = d.Height;
            text.Rotation = d.Rotation;
            text.TextString = d.Contents;
            text.TextStyleId = ResolveTextStyle(db, tr, d.Style);
            text.WidthFactor = d.WidthFactor;
            text.Oblique = d.Oblique;
            text.HorizontalMode = (TextHorizontalMode)d.HAlign;
            text.VerticalMode = (TextVerticalMode)d.VAlign;
            if (d.HasAlignPoint)
            {
                var (ox, oy, _) = OcsTransform.ToOcs(d.Ax, d.Ay, 0.0, d.Nx, d.Ny, d.Nz);
                text.AlignmentPoint = new Point3d(ox, oy, d.Az);
            }
            text.IsMirroredInX = d.MirrorX;
            text.IsMirroredInY = d.MirrorY;
            text.Normal = new Vector3d(d.Nx, d.Ny, d.Nz);
        }

        private static void UpdateMText(MText text, AcadMText d, Database db, Transaction tr)
        {
            text.Location = new Point3d(d.X, d.Y, d.Z);
            text.Contents = d.Contents;
            text.TextHeight = d.Height;
            text.Rotation = d.Rotation;
            text.TextStyleId = ResolveTextStyle(db, tr, d.Style);
            text.Width = d.Width;
            text.Attachment = (AttachmentPoint)d.Attachment;
            text.Normal = new Vector3d(d.Nx, d.Ny, d.Nz);
        }

        // ---------------------------------------------------------------- props

        private static void ApplyEntityColor(Entity entity, string spec)
        {
            if (spec == "bylayer")
            {
                entity.ColorIndex = 256;
                return;
            }
            if (spec == "byblock")
            {
                entity.ColorIndex = 0;
                return;
            }
            int? aci = PropMapping.ColorToAci(spec);
            if (aci.HasValue)
            {
                entity.ColorIndex = (short)aci.Value;
                return;
            }
            var (r, g, b) = PropMapping.ColorToRgb(spec);
            entity.Color = Autodesk.AutoCAD.Colors.Color.FromRgb((byte)r, (byte)g, (byte)b);
        }

        private static void ApplyProps(Entity entity, JObject props, Database db, Transaction tr)
        {
            string color = Str(props, "color", "bylayer");
            string linetype = Str(props, "linetype", "bylayer");
            string lineweight = Str(props, "lineweight", "bylayer");
            ApplyEntityColor(entity, color);
            entity.LinetypeId = ResolveLinetype(db, tr, linetype, out _);
            entity.LineWeight = (LineWeight)PropMapping.LineweightToHundredths(lineweight);
        }

        /// <summary>
        /// Linetype theo tên: thử mở trực tiếp; thiếu thì nạp từ
        /// `acad.lin`/`acadiso.lin`; không có nữa → `Continuous` + cảnh báo
        /// (plan §6.9). Blob giữ tên gốc nên lần sau không `modified` giả.
        /// </summary>
        public static ObjectId ResolveLinetype(Database db, Transaction tr, string spec, out bool substituted)
        {
            substituted = false;
            if (spec == "bylayer") return db.ByLayerLinetype;
            if (spec == "byblock") return db.ByBlockLinetype;
            var table = (LinetypeTable)tr.GetObject(db.LinetypeTableId, OpenMode.ForRead);
            foreach (ObjectId id in table)
            {
                var record = (LinetypeTableRecord)tr.GetObject(id, OpenMode.ForRead);
                if (PropMapping.FoldName(record.Name) == spec) return id;
            }
            // Thử nạp từ file định nghĩa chuẩn.
            foreach (string file in new[] { "acad.lin", "acadiso.lin" })
            {
                try
                {
                    db.LoadLineTypeFile(spec, file);
                    foreach (ObjectId id in table)
                    {
                        var record = (LinetypeTableRecord)tr.GetObject(id, OpenMode.ForRead);
                        if (PropMapping.FoldName(record.Name) == spec) return id;
                    }
                }
                catch (Autodesk.AutoCAD.Runtime.Exception)
                {
                }
            }
            substituted = true;
            CadGitLog.Warn("missing linetype " + spec + ", using Continuous for now");
            return db.ContinuousLinetype;
        }

        /// <summary>Text style: thiếu → `Standard` + cảnh báo (plan §6.9).</summary>
        public static ObjectId ResolveTextStyle(Database db, Transaction tr, string spec, out bool substituted)
        {
            substituted = false;
            var table = (TextStyleTable)tr.GetObject(db.TextStyleTableId, OpenMode.ForRead);
            // `Has` phân biệt hoa/thường nên quét tay để khớp tên đã gấp.
            foreach (ObjectId id in table)
            {
                var record = (TextStyleTableRecord)tr.GetObject(id, OpenMode.ForRead);
                if (PropMapping.FoldName(record.Name) == spec) return id;
            }
            substituted = true;
            CadGitLog.Warn("missing text style " + spec + ", using Standard for now");
            return db.Textstyle;
        }

        private static ObjectId ResolveTextStyle(Database db, Transaction tr, string spec) =>
            ResolveTextStyle(db, tr, spec, out _);

        private static string Str(JObject props, string name, string fallback)
        {
            if (props[name] is JValue v && v.Type == JTokenType.String)
                return (string)v.Value!;
            return fallback;
        }
    }
}
