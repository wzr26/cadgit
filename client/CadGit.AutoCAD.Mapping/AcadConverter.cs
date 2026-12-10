using System;
using System.Collections.Generic;
using Newtonsoft.Json.Linq;

namespace CadGit.AutoCAD.Mapping
{
    /// <summary>
    /// DTO AutoCAD ↔ geom working-tree (`JObject` số thực, đúng tên trường
    /// `format.md` §6). Bỏ trường giá trị mặc định (giữ hash ổn định).
    /// Lượng tử do `CadGit.Core` làm lúc `ToBlob`.
    /// </summary>
    public static class AcadConverter
    {
        public const int MaxVertices = 100000;
        public const int MaxContents = 100000;

        // ---------------------------------------------------------------- DTO -> WT

        public static JObject LineToWt(AcadLine d) => new JObject
        {
            ["start"] = Pt(d.Sx, d.Sy, d.Sz),
            ["end"] = Pt(d.Ex, d.Ey, d.Ez),
        };

        public static JObject PointToWt(AcadPoint d) => new JObject
        {
            ["position"] = Pt(d.X, d.Y, d.Z),
        };

        public static JObject CircleToWt(AcadCircle d)
        {
            RequirePositive(d.Radius, "radius");
            var g = new JObject { ["center"] = Pt(d.Cx, d.Cy, d.Cz), ["radius"] = d.Radius };
            AddNormal(g, d.Nx, d.Ny, d.Nz);
            return g;
        }

        public static JObject ArcToWt(AcadArc d)
        {
            RequirePositive(d.Radius, "radius");
            var g = new JObject
            {
                ["center"] = Pt(d.Cx, d.Cy, d.Cz),
                ["radius"] = d.Radius,
                ["startAngle"] = d.StartAngle,
                ["endAngle"] = d.EndAngle,
            };
            AddNormal(g, d.Nx, d.Ny, d.Nz);
            return g;
        }

        public static JObject EllipseToWt(AcadEllipse d)
        {
            if (d.RadiusRatio <= 0.0 || d.RadiusRatio > 1.0)
                throw new MappingException("radiusRatio ngoài (0,1]: " + d.RadiusRatio);
            var g = new JObject
            {
                ["center"] = Pt(d.Cx, d.Cy, d.Cz),
                ["majorAxis"] = Pt(d.MaxX, d.MaxY, d.MaxZ),
                ["radiusRatio"] = d.RadiusRatio,
            };
            if (d.IsClosed) g["closed"] = true;
            else
            {
                g["startParam"] = d.StartParam;
                g["endParam"] = d.EndParam;
            }
            AddNormal(g, d.Nx, d.Ny, d.Nz);
            return g;
        }

        public static JObject LwPolylineToWt(AcadLwPolyline d)
        {
            if (d.Vertices.Count < 1) throw new MappingException("LWPolyline thiếu đỉnh");
            if (d.Vertices.Count > MaxVertices) throw new MappingException("LWPolyline quá nhiều đỉnh");
            var verts = new JArray();
            foreach (var v in d.Vertices)
                verts.Add(new JArray(v.X, v.Y, v.Bulge, v.StartWidth, v.EndWidth));
            var g = new JObject { ["vertices"] = verts };
            if (d.Closed) g["closed"] = true;
            if (d.Elevation != 0.0) g["elevation"] = d.Elevation;
            AddNormalOcs(g, d.Nx, d.Ny, d.Nz);
            return g;
        }

        public static JObject Polyline2dToWt(AcadPolyline2d d)
        {
            if (d.Vertices.Count < 1) throw new MappingException("Polyline2d thiếu đỉnh");
            if (d.Vertices.Count > MaxVertices) throw new MappingException("Polyline2d quá nhiều đỉnh");
            var verts = new JArray();
            foreach (var v in d.Vertices)
                verts.Add(new JArray(v.X, v.Y, v.Bulge));
            var g = new JObject { ["vertices"] = verts };
            if (d.Closed) g["closed"] = true;
            if (d.Elevation != 0.0) g["elevation"] = d.Elevation;
            AddNormalOcs(g, d.Nx, d.Ny, d.Nz);
            return g;
        }

        public static JObject Polyline3dToWt(AcadPolyline3d d)
        {
            if (d.Vertices.Count > MaxVertices) throw new MappingException("Polyline3d quá nhiều đỉnh");
            var verts = new JArray();
            foreach (var v in d.Vertices)
            {
                if (v == null || v.Length != 3) throw new MappingException("đỉnh Polyline3d phải có 3 tọa độ");
                verts.Add(Pt(v[0], v[1], v[2]));
            }
            var g = new JObject { ["vertices"] = verts };
            if (d.Closed) g["closed"] = true;
            return g;
        }

        public static JObject TextToWt(AcadText d)
        {
            RequireContents(d.Contents);
            if (d.Height <= 0.0) throw new MappingException("chiều cao chữ phải > 0");
            bool aligned = d.HAlign != 0 || d.VAlign != 0;
            if (aligned && !d.HasAlignPoint)
                throw new MappingException("thiếu alignPoint khi căn lề");
            if (!aligned && d.HasAlignPoint)
                throw new MappingException("thừa alignPoint khi không căn lề");
            var g = new JObject
            {
                ["position"] = Pt(d.X, d.Y, d.Z),
                ["height"] = d.Height,
                ["rotation"] = d.Rotation,
                ["contents"] = d.Contents,
                ["style"] = PropMapping.FoldName(d.Style),
            };
            if (d.WidthFactor != 1.0) g["widthFactor"] = d.WidthFactor;
            if (d.Oblique != 0.0) g["oblique"] = d.Oblique;
            if (d.HAlign != 0) g["hAlign"] = d.HAlign;
            if (d.VAlign != 0) g["vAlign"] = d.VAlign;
            if (aligned) g["alignPoint"] = Pt(d.Ax, d.Ay, d.Az);
            if (d.MirrorX) g["mirrorX"] = true;
            if (d.MirrorY) g["mirrorY"] = true;
            AddNormal(g, d.Nx, d.Ny, d.Nz);
            return g;
        }

        public static JObject MTextToWt(AcadMText d)
        {
            RequireContents(d.Contents);
            if (d.Height <= 0.0) throw new MappingException("chiều cao chữ phải > 0");
            if (d.Attachment < 1 || d.Attachment > 9)
                throw new MappingException("attachment ngoài 1-9: " + d.Attachment);
            var g = new JObject
            {
                ["location"] = Pt(d.X, d.Y, d.Z),
                ["height"] = d.Height,
                ["rotation"] = d.Rotation,
                ["contents"] = d.Contents,
                ["style"] = PropMapping.FoldName(d.Style),
            };
            if (d.Width != 0.0) g["width"] = d.Width;
            if (d.Attachment != 1) g["attachment"] = d.Attachment;
            AddNormal(g, d.Nx, d.Ny, d.Nz);
            return g;
        }

        // ---------------------------------------------------------------- WT -> DTO

        public static AcadLine WtToLine(JObject g) => new AcadLine
        {
            Sx = Num(Req(g, "start"), 0), Sy = Num(Req(g, "start"), 1), Sz = Num(Req(g, "start"), 2),
            Ex = Num(Req(g, "end"), 0), Ey = Num(Req(g, "end"), 1), Ez = Num(Req(g, "end"), 2),
        };

        public static AcadPoint WtToPoint(JObject g) => new AcadPoint
        {
            X = Num(Req(g, "position"), 0), Y = Num(Req(g, "position"), 1), Z = Num(Req(g, "position"), 2),
        };

        public static AcadCircle WtToCircle(JObject g)
        {
            var (nx, ny, nz) = ReadNormal(g);
            return new AcadCircle
            {
                Cx = Num(Req(g, "center"), 0), Cy = Num(Req(g, "center"), 1), Cz = Num(Req(g, "center"), 2),
                Radius = Num(g, "radius"), Nx = nx, Ny = ny, Nz = nz,
            };
        }

        public static AcadArc WtToArc(JObject g)
        {
            var (nx, ny, nz) = ReadNormal(g);
            return new AcadArc
            {
                Cx = Num(Req(g, "center"), 0), Cy = Num(Req(g, "center"), 1), Cz = Num(Req(g, "center"), 2),
                Radius = Num(g, "radius"), StartAngle = Num(g, "startAngle"), EndAngle = Num(g, "endAngle"),
                Nx = nx, Ny = ny, Nz = nz,
            };
        }

        public static AcadEllipse WtToEllipse(JObject g)
        {
            var (nx, ny, nz) = ReadNormal(g);
            bool closed = g["closed"] is JValue cv && cv.Type == JTokenType.Boolean && (bool)cv.Value!;
            var d = new AcadEllipse
            {
                Cx = Num(Req(g, "center"), 0), Cy = Num(Req(g, "center"), 1), Cz = Num(Req(g, "center"), 2),
                MaxX = Num(Req(g, "majorAxis"), 0), MaxY = Num(Req(g, "majorAxis"), 1), MaxZ = Num(Req(g, "majorAxis"), 2),
                RadiusRatio = Num(g, "radiusRatio"), IsClosed = closed, Nx = nx, Ny = ny, Nz = nz,
            };
            if (!closed)
            {
                d.StartParam = Num(g, "startParam");
                d.EndParam = Num(g, "endParam");
            }
            return d;
        }

        public static AcadLwPolyline WtToLwPolyline(JObject g)
        {
            var d = new AcadLwPolyline();
            foreach (var item in ReqArray(g, "vertices"))
            {
                var v = (JArray)item;
                d.Vertices.Add(new AcadLwVertex
                {
                    X = Num(v, 0), Y = Num(v, 1), Bulge = Num(v, 2),
                    StartWidth = v.Count > 3 ? Num(v, 3) : 0.0,
                    EndWidth = v.Count > 4 ? Num(v, 4) : 0.0,
                });
            }
            d.Closed = IsTrue(g, "closed");
            d.Elevation = g["elevation"] is JValue ev ? ToDouble(ev) : 0.0;
            var (nx, ny, nz) = ReadNormal(g);
            d.Nx = nx; d.Ny = ny; d.Nz = nz;
            return d;
        }

        public static AcadPolyline2d WtToPolyline2d(JObject g)
        {
            var d = new AcadPolyline2d();
            foreach (var item in ReqArray(g, "vertices"))
            {
                var v = (JArray)item;
                d.Vertices.Add(new AcadPline2dVertex { X = Num(v, 0), Y = Num(v, 1), Bulge = Num(v, 2) });
            }
            d.Closed = IsTrue(g, "closed");
            d.Elevation = g["elevation"] is JValue ev ? ToDouble(ev) : 0.0;
            var (nx, ny, nz) = ReadNormal(g);
            d.Nx = nx; d.Ny = ny; d.Nz = nz;
            return d;
        }

        public static AcadPolyline3d WtToPolyline3d(JObject g)
        {
            var d = new AcadPolyline3d();
            foreach (var item in ReqArray(g, "vertices"))
            {
                var v = (JArray)item;
                d.Vertices.Add(new[] { Num(v, 0), Num(v, 1), Num(v, 2) });
            }
            d.Closed = IsTrue(g, "closed");
            return d;
        }

        public static AcadText WtToText(JObject g)
        {
            var d = new AcadText
            {
                X = Num(Req(g, "position"), 0), Y = Num(Req(g, "position"), 1), Z = Num(Req(g, "position"), 2),
                Height = Num(g, "height"), Rotation = g["rotation"] is JValue rv ? ToDouble(rv) : 0.0,
                Contents = Str(g, "contents"), Style = Str(g, "style"),
                WidthFactor = g["widthFactor"] is JValue wv ? ToDouble(wv) : 1.0,
                Oblique = g["oblique"] is JValue ov ? ToDouble(ov) : 0.0,
                HAlign = g["hAlign"] is JValue hv ? ToInt(hv) : 0,
                VAlign = g["vAlign"] is JValue vv ? ToInt(vv) : 0,
            };
            if (d.HAlign != 0 || d.VAlign != 0)
            {
                var ap = Req(g, "alignPoint");
                d.HasAlignPoint = true;
                d.Ax = Num(ap, 0); d.Ay = Num(ap, 1); d.Az = Num(ap, 2);
            }
            d.MirrorX = IsTrue(g, "mirrorX");
            d.MirrorY = IsTrue(g, "mirrorY");
            var (nx, ny, nz) = ReadNormal(g);
            d.Nx = nx; d.Ny = ny; d.Nz = nz;
            return d;
        }

        public static AcadMText WtToMText(JObject g)
        {
            var (nx, ny, nz) = ReadNormal(g);
            return new AcadMText
            {
                X = Num(Req(g, "location"), 0), Y = Num(Req(g, "location"), 1), Z = Num(Req(g, "location"), 2),
                Width = g["width"] is JValue wv ? ToDouble(wv) : 0.0,
                Height = Num(g, "height"),
                Rotation = g["rotation"] is JValue rv ? ToDouble(rv) : 0.0,
                Contents = Str(g, "contents"), Style = Str(g, "style"),
                Attachment = g["attachment"] is JValue av ? ToInt(av) : 1,
                Nx = nx, Ny = ny, Nz = nz,
            };
        }

        // ---------------------------------------------------------------- phu tro

        private static JArray Pt(double x, double y, double z) => new JArray(x, y, z);

        private static void RequirePositive(double v, string name)
        {
            if (!(v > 0.0)) throw new MappingException(name + " phải > 0");
        }

        private static void RequireContents(string s)
        {
            if (s == null) throw new MappingException("thiếu contents");
            if (s.Length > MaxContents) throw new MappingException("contents quá dài");
        }

        private static void AddNormal(JObject g, double nx, double ny, double nz)
        {
            if (nx == 0.0 && ny == 0.0 && nz == 1.0) return;
            g["normal"] = new JArray(nx, ny, nz);
        }

        private static void AddNormalOcs(JObject g, double nx, double ny, double nz) =>
            AddNormal(g, nx, ny, nz);

        private static (double, double, double) ReadNormal(JObject g)
        {
            if (g["normal"] is JArray n && n.Count == 3)
                return (ToDouble(n[0]), ToDouble(n[1]), ToDouble(n[2]));
            return (0.0, 0.0, 1.0);
        }

        private static JArray Req(JObject g, string name)
        {
            if (g[name] is JArray a) return a;
            throw new MappingException("thiếu mảng " + name);
        }

        private static JArray ReqArray(JObject g, string name) => Req(g, name);

        private static double Num(JObject g, string name)
        {
            if (g[name] is JValue v) return ToDouble(v);
            throw new MappingException("thiếu số " + name);
        }

        private static double Num(JToken token, string name)
        {
            if (token is JValue v) return ToDouble(v);
            throw new MappingException("thiếu số " + name);
        }

        private static double Num(JArray arr, int index)
        {
            if (arr.Count > index && arr[index] is JValue v) return ToDouble(v);
            throw new MappingException("thiếu phần tử " + index);
        }

        private static double ToDouble(JToken token)
        {
            if (token is JValue v)
            {
                if (v.Type == JTokenType.Integer) return (double)((JValue)v).Value<long>();
                if (v.Type == JTokenType.Float) return (double)((JValue)v).Value<double>();
            }
            throw new MappingException("không phải số");
        }

        private static int ToInt(JToken token)
        {
            if (token is JValue v)
            {
                if (v.Type == JTokenType.Integer)
                {
                    long n = (long)((JValue)v).Value<long>();
                    if (n >= int.MinValue && n <= int.MaxValue) return (int)n;
                }
                if (v.Type == JTokenType.Float)
                {
                    double d = (double)((JValue)v).Value<double>();
                    if (d == Math.Floor(d) && d >= int.MinValue && d <= int.MaxValue) return (int)d;
                }
            }
            throw new MappingException("không phải số nguyên");
        }

        private static string Str(JObject g, string name)
        {
            if (g[name] is JValue v && v.Type == JTokenType.String)
                return (string)v.Value!;
            throw new MappingException("thiếu chuỗi " + name);
        }

        private static bool IsTrue(JObject g, string name) =>
            g[name] is JValue v && v.Type == JTokenType.Boolean && (bool)v.Value!;
    }
}
