using System;
using System.IO;
using System.Text.RegularExpressions;
using CadGit.AutoCAD.Mapping;
using CadGit.Core;
using Newtonsoft.Json.Linq;
using Xunit;

namespace CadGit.AutoCAD.Mapping.Tests
{
    /// <summary>Giá trị tính tay cho từng kiểu (bulge, cung, căn lề, ByColor...).</summary>
    public sealed class HandComputedTests
    {
        [Fact]
        public void LwPolyline_Bulge_Closed_Elevation_Normal()
        {
            var d = new AcadLwPolyline { Closed = true, Elevation = 12.5, Nx = 0, Ny = 0, Nz = 1 };
            d.Vertices.Add(new AcadLwVertex { X = 0, Y = 0, Bulge = 1.0, StartWidth = 0, EndWidth = 0 });
            d.Vertices.Add(new AcadLwVertex { X = 10, Y = 0, Bulge = -0.5, StartWidth = 2, EndWidth = 3 });
            d.Vertices.Add(new AcadLwVertex { X = 10, Y = 10, Bulge = 0, StartWidth = 0, EndWidth = 0 });
            var g = AcadConverter.LwPolylineToWt(d);
            Assert.Equal(3, ((Newtonsoft.Json.Linq.JArray)g["vertices"]!).Count);
            Assert.True((bool)((Newtonsoft.Json.Linq.JValue)g["closed"]!).Value!);
            Assert.Equal(12.5, (double)((Newtonsoft.Json.Linq.JValue)g["elevation"]!).Value!);
            Assert.Null(g["normal"]);
            var back = AcadConverter.WtToLwPolyline(g);
            Assert.Equal(1.0, back.Vertices[0].Bulge);
            Assert.Equal(2.0, back.Vertices[1].StartWidth);
        }

        [Fact]
        public void Arc_GocAm_ChuanHoaVeBlob()
        {
            var g = AcadConverter.ArcToWt(new AcadArc { Cx = 1, Cy = 2, Cz = 3, Radius = 5, StartAngle = -Math.PI / 2, EndAngle = Math.PI, Nx = 0, Ny = 0, Nz = 1 });
            var blob = CadGit.Core.EntityConverter.ToBlob(WtBuilder.Entity("Arc", g, WtBuilder.Props()));
            var wt = CadGit.Core.EntityConverter.FromBlob(blob.Body);
            // Góc âm được chuẩn hóa về [0,2π): 3π/2.
            var geom = (Newtonsoft.Json.Linq.JObject)wt["geom"]!;
            Assert.Equal(3 * Math.PI / 2, (double)((Newtonsoft.Json.Linq.JValue)geom["startAngle"]!).Value!, 9);
        }

        [Fact]
        public void Ellipse_DayDu_BoThamSo()
        {
            var g = AcadConverter.EllipseToWt(new AcadEllipse
            {
                Cx = 0, Cy = 0, Cz = 0, MaxX = 10, MaxY = 0, MaxZ = 0,
                RadiusRatio = 0.5, IsClosed = true, Nx = 0, Ny = 0, Nz = 1,
            });
            Assert.Null(g["startParam"]);
            Assert.Null(g["endParam"]);
            Assert.True((bool)((Newtonsoft.Json.Linq.JValue)g["closed"]!).Value!);
        }

        [Fact]
        public void Text_CanLe_BatBuocAlignPoint()
        {
            var d = new AcadText { X = 1, Y = 2, Z = 3, Height = 10, Contents = "Nha", Style = "Standard", HAlign = 1, HasAlignPoint = false, Nx = 0, Ny = 0, Nz = 1 };
            Assert.Throws<MappingException>(() => AcadConverter.TextToWt(d));
            d.HasAlignPoint = true;
            d.Ax = 5; d.Ay = 6; d.Az = 0;
            var g = AcadConverter.TextToWt(d);
            Assert.NotNull(g["alignPoint"]);
            var bad = new AcadText { X = 1, Y = 2, Z = 3, Height = 10, Contents = "Nha", Style = "Standard", HasAlignPoint = true, Ax = 5, Ay = 6, Az = 0, Nx = 0, Ny = 0, Nz = 1 };
            Assert.Throws<MappingException>(() => AcadConverter.TextToWt(bad));
        }

        [Fact]
        public void MText_GiuNguyenMa_P()
        {
            var g = AcadConverter.MTextToWt(new AcadMText { X = 0, Y = 0, Z = 0, Height = 2.5, Contents = "Dong 1\\PDong 2", Style = "Standard", Nx = 0, Ny = 0, Nz = 1 });
            Assert.Equal("Dong 1\\PDong 2", (string)((Newtonsoft.Json.Linq.JValue)g["contents"]!).Value!);
        }

        [Fact]
        public void Props_ByColor_LineweightEnum()
        {
            Assert.Equal("rgb:10,20,30", PropMapping.ColorFromRgb(10, 20, 30));
            Assert.Equal("bylayer", PropMapping.ColorFromAci(256));
            Assert.Equal("byblock", PropMapping.ColorFromAci(0));
            Assert.Equal("aci:7", PropMapping.ColorFromAci(7));
            Assert.Equal("bylayer", PropMapping.LineweightFromHundredths(-1));
            Assert.Equal("byblock", PropMapping.LineweightFromHundredths(-2));
            Assert.Equal("default", PropMapping.LineweightFromHundredths(-3));
            Assert.Equal("lw:25", PropMapping.LineweightFromHundredths(25));
            Assert.Equal(25, PropMapping.LineweightToHundredths("lw:25"));
            Assert.Throws<MappingException>(() => PropMapping.LineweightFromHundredths(212));
            Assert.Throws<MappingException>(() => PropMapping.ColorFromAci(257));
        }

        [Fact]
        public void FoldName_NfcTruocRoiGap()
        {
            Assert.Equal("continuous", PropMapping.FoldName("Continuous"));
            Assert.Equal("standard", PropMapping.FoldName("STANDARD"));
            Assert.Equal("NHA", PropMapping.LayerKey("Nha"));
        }

        [Fact]
        public void Ocs_DefaultNormal_DongNhat()
        {
            var (x, y, z) = OcsTransform.ToWcs(3.0, 4.0, 5.0, 0, 0, 1);
            Assert.Equal((3.0, 4.0, 5.0), (x, y, z));
            var (ox, oy, elev) = OcsTransform.ToOcs(3.0, 4.0, 5.0, 0, 0, 1);
            Assert.Equal((3.0, 4.0, 5.0), (ox, oy, elev));
        }

        [Fact]
        public void Ocs_Xoay90_VongKin()
        {
            // Pháp tuyến (1,0,0): mặt phẳng YZ.
            var (x, y, z) = OcsTransform.ToWcs(2.0, 3.0, 7.0, 1, 0, 0);
            var (ox, oy, elev) = OcsTransform.ToOcs(x, y, z, 1, 0, 0);
            Assert.Equal(2.0, ox, 9);
            Assert.Equal(3.0, oy, 9);
            Assert.Equal(7.0, elev, 9);
        }

        // P5-09: trục OCS phải là trục đơn vị. Thuật toán AutoCAD: Ax = Wz×N (hoặc
        // Wy×N khi |Nx|,|Ny| < 1/64), rồi chuẩn hóa Ax; Ay = N×Ax, chuẩn hóa Ay.
        private static readonly double[][] PhapTuyen =
        {
            new[] { 0.6, 0.0, 0.8 },      // nhánh Wz, Ax = (0,0.6,0) trước khi chuẩn hóa
            new[] { 0.01, 0.01, 0.9999 }, // nhánh Wy
            new[] { 0.0, 0.0, -1.0 },     // nhánh Wy, pháp tuyến âm
        };

        [Fact]
        public void Ocs_PhapTuyenNghieng_TrucDonVi()
        {
            foreach (var n in PhapTuyen)
            {
                var ax = OcsTransform.ToWcs(1.0, 0.0, 0.0, n[0], n[1], n[2]);
                var ay = OcsTransform.ToWcs(0.0, 1.0, 0.0, n[0], n[1], n[2]);
                double[] vx = { ax.X, ax.Y, ax.Z };
                double[] vy = { ay.X, ay.Y, ay.Z };
                double len = Math.Sqrt(n[0] * n[0] + n[1] * n[1] + n[2] * n[2]);
                double[] un = { n[0] / len, n[1] / len, n[2] / len };
                Assert.Equal(1.0, Norm(vx), 12);
                Assert.Equal(1.0, Norm(vy), 12);
                Assert.Equal(0.0, Dot(vx, vy), 12);
                Assert.Equal(0.0, Dot(vx, un), 12);
                Assert.Equal(0.0, Dot(vy, un), 12);
            }
        }

        [Fact]
        public void Ocs_PhapTuyenNghieng_KhuHoi()
        {
            foreach (var n in PhapTuyen)
            {
                foreach (var (x, y, e) in new[] { (2.5, -7.25, 0.0), (-3.0, 4.0, 5.5), (0.5, 0.25, -12.0) })
                {
                    var w = OcsTransform.ToWcs(x, y, e, n[0], n[1], n[2]);
                    var back = OcsTransform.ToOcs(w.X, w.Y, w.Z, n[0], n[1], n[2]);
                    Assert.Equal(x, back.X, 9);
                    Assert.Equal(y, back.Y, 9);
                    Assert.Equal(e, back.Elevation, 9);
                }
            }
        }

        [Fact]
        public void Ocs_GiaTriTinhTay()
        {
            // N = (0,6; 0; 0,8) thuộc nhánh Wz (|Nx| = 0,6 >= 1/64).
            // Wz×N = (0; 0,6; 0) -> chuẩn hóa Ax = (0; 1; 0).
            // Ay = N×Ax = (0,6·0 − 0,8·1; 0,8·0 − 0,6·0; 0,6·1 − 0·0) = (−0,8; 0; 0,6).
            var n = new[] { 0.6, 0.0, 0.8 };
            var ax = OcsTransform.ToWcs(1.0, 0.0, 0.0, n[0], n[1], n[2]);
            var ay = OcsTransform.ToWcs(0.0, 1.0, 0.0, n[0], n[1], n[2]);
            Assert.Equal(0.0, ax.X, 12);
            Assert.Equal(1.0, ax.Y, 12);
            Assert.Equal(0.0, ax.Z, 12);
            Assert.Equal(-0.8, ay.X, 12);
            Assert.Equal(0.0, ay.Y, 12);
            Assert.Equal(0.6, ay.Z, 12);
        }

        [Fact]
        public void Polyline2d_GiuBulge_KhuHoi()
        {
            var d = new AcadPolyline2d { Closed = false, Elevation = 2.5, Nx = 0, Ny = 0, Nz = 1 };
            d.Vertices.Add(new AcadPline2dVertex { X = 0, Y = 0, Bulge = 0.41421356 }); // cung 90 độ
            d.Vertices.Add(new AcadPline2dVertex { X = 10, Y = 0, Bulge = -1.0 });      // nửa vòng, chiều kim đồng hồ
            d.Vertices.Add(new AcadPline2dVertex { X = 10, Y = 10, Bulge = 0.0 });
            var g = AcadConverter.Polyline2dToWt(d);
            var back = AcadConverter.WtToPolyline2d(g);
            Assert.Equal(0.41421356, back.Vertices[0].Bulge, 12);
            Assert.Equal(-1.0, back.Vertices[1].Bulge);
            Assert.Equal(0.0, back.Vertices[2].Bulge);

            // Blob canonical: bulge lượng tử q9 (roundHalfEven(x·1e9)).
            var body = JObject.Parse(CadGit.Core.EntityConverter.ToBlob(WtBuilder.Entity("Polyline2d", g, WtBuilder.Props())).Body);
            var verts = (JArray)body["geom"]!["vertices"]!;
            Assert.Equal(414213560L, Convert.ToInt64(((JValue)verts[0]![2]!).Value));
            Assert.Equal(-1000000000L, Convert.ToInt64(((JValue)verts[1]![2]!).Value));
            Assert.Equal(0L, Convert.ToInt64(((JValue)verts[2]![2]!).Value));
        }

        private static double Norm(double[] v) => Math.Sqrt(Dot(v, v));

        private static double Dot(double[] a, double[] b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    }

    /// <summary>
    /// P5-09 (test nguồn, giống SelfTestSourceTests): plugin phải kiểm loại polyline
    /// và ghi bulge của đỉnh Polyline2d, không ghi số 0 cố định.
    /// </summary>
    public sealed class PolylineSourceTests
    {
        [Fact]
        public void AcadReaderKiemPolyTypeVaDinhThuong()
        {
            string text = File.ReadAllText(Path.Combine(FindRepoRoot(), "client", "CadGit.AutoCAD", "Wt", "AcadReader.cs"));
            Assert.Contains("PolyType != Poly2dType.SimplePoly", text);
            Assert.Contains("PolyType != Poly3dType.SimplePoly", text);
            Assert.Contains("VertexType", text);
            Assert.Contains("vertex.Bulge", text);
        }

        [Fact]
        public void AcadWriterKhongGhiBulgeCoDinhBangKhong()
        {
            string text = File.ReadAllText(Path.Combine(FindRepoRoot(), "client", "CadGit.AutoCAD", "Wt", "AcadWriter.cs"));
            var hardZero = new Regex(@"new Vertex2d\([^;]*,\s*0\.0,\s*0\.0,\s*0\.0,\s*0\.0\)");
            Assert.False(hardZero.IsMatch(text), "AcadWriter con tao Vertex2d voi bulge 0.0 co dinh.");
            Assert.Contains("v.Bulge", text);
        }

        // P5-10: bề rộng đỉnh Polyline2d không được version nên phải giữ lại.
        [Fact]
        public void UpdatePolyline2d_GiuBeRongDinhVaSuaTaiCho()
        {
            string text = File.ReadAllText(Path.Combine(FindRepoRoot(), "client", "CadGit.AutoCAD", "Wt", "AcadWriter.cs"));
            string body = MethodBody(text, "private static void UpdatePolyline2d(");
            Assert.DoesNotContain("0.0, 0.0, 0.0)", body);
            Assert.Contains("StartWidth", body);
            Assert.Contains("EndWidth", body);
            Assert.Contains("Vertex2dType.SimpleVertex", body);
            Assert.Contains("Position", body);
            Assert.Contains("Bulge", body);
        }

        private static string MethodBody(string source, string signature)
        {
            int start = source.IndexOf(signature, StringComparison.Ordinal);
            Assert.True(start >= 0, "Khong tim thay " + signature);
            int open = source.IndexOf('{', start);
            Assert.True(open >= 0, "Khong tim thay dau { cua " + signature);
            int depth = 0;
            for (int i = open; i < source.Length; i++)
            {
                if (source[i] == '{') depth++;
                else if (source[i] == '}')
                {
                    depth--;
                    if (depth == 0) return source.Substring(open, i - open + 1);
                }
            }
            throw new InvalidOperationException("Khong tim thay cuoi " + signature);
        }

        private static string FindRepoRoot()
        {
            var dir = new DirectoryInfo(AppContext.BaseDirectory);
            while (dir != null)
            {
                if (File.Exists(Path.Combine(dir.FullName, "client", "CadGit.AutoCAD", "PluginApp.cs")))
                    return dir.FullName;
                dir = dir.Parent;
            }
            throw new DirectoryNotFoundException("Khong tim thay thu muc goc repo tu " + AppContext.BaseDirectory);
        }
    }
}
