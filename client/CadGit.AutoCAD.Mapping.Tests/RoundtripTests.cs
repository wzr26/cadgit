using System;
using System.Collections.Generic;
using CadGit.AutoCAD.Mapping;
using CadGit.Core;
using Newtonsoft.Json.Linq;
using Xunit;

namespace CadGit.AutoCAD.Mapping.Tests
{
    /// <summary>
    /// Vòng kín DTO → blob → DTO' → blob' (điều kiện pull không sinh
    /// `modified` giả, P5-02 bước 2): ≥ 1000 entity ngẫu nhiên seed cố định,
    /// cả 10 kiểu, hash giữ nguyên.
    /// </summary>
    public sealed class RoundtripTests
    {
        private const int TotalPerType = 120;

        private static JObject BlobOf(string type, JObject geom, JObject props) =>
            JObject.Parse(EntityConverter.ToBlob(WtBuilder.Entity(type, geom, props)).Body);

        private static string HashOf(string type, JObject geom, JObject props) =>
            EntityConverter.ToBlob(WtBuilder.Entity(type, geom, props)).Hash;

        private static void CheckClosed(string type, Func<Random, (JObject Geom, JObject Props)> make, Func<JObject, JObject> back)
        {
            var rng = new Random(20261029);
            for (int i = 0; i < TotalPerType; i++)
            {
                var (geom, props) = make(rng);
                string h1 = HashOf(type, geom, props);
                var wt = EntityConverter.FromBlob(BlobOf(type, geom, props).ToString(Newtonsoft.Json.Formatting.None));
                string h2 = HashOf(type, back((JObject)wt["geom"]!), (JObject)wt["props"]!);
                Assert.Equal(h1, h2);
            }
        }

        private static double R(Random rng, double lo, double hi) => lo + rng.NextDouble() * (hi - lo);

        private static (double, double, double) Normal(Random rng)
        {
            // 80% normal mặc định, còn lại vectơ đơn vị ngẫu nhiên.
            if (rng.NextDouble() < 0.8) return (0.0, 0.0, 1.0);
            double x = R(rng, -1, 1), y = R(rng, -1, 1), z = R(rng, -1, 1);
            double len = Math.Sqrt(x * x + y * y + z * z);
            if (len == 0.0) return (0.0, 0.0, 1.0);
            return (x / len, y / len, z / len);
        }

        private static JObject RandProps(Random rng)
        {
            string[] colors = { "bylayer", "byblock", "aci:1", "aci:7", "aci:256-x" };
            string color = colors[rng.Next(colors.Length)];
            if (color == "aci:256-x") color = "rgb:" + rng.Next(256) + "," + rng.Next(256) + "," + rng.Next(256);
            string[] lts = { "bylayer", "continuous", "dashed", "DASHDOT" };
            string lt = lts[rng.Next(lts.Length)];
            if (lt == "DASHDOT") lt = "dashdot";
            string[] lws = { "bylayer", "default", "lw:0", "lw:25", "lw:211" };
            return WtBuilder.Props(color, lt, lws[rng.Next(lws.Length)]);
        }

        [Fact]
        public void Line_Closed()
        {
            CheckClosed("Line",
                rng => (AcadConverter.LineToWt(new AcadLine { Sx = R(rng, -8000, 8000), Sy = R(rng, -4000, 4000), Sz = R(rng, -100, 100), Ex = R(rng, -8000, 8000), Ey = R(rng, -4000, 4000), Ez = R(rng, -100, 100) }), RandProps(rng)),
                g => AcadConverter.LineToWt(AcadConverter.WtToLine(g)));
        }

        [Fact]
        public void Point_Closed()
        {
            CheckClosed("Point",
                rng => (AcadConverter.PointToWt(new AcadPoint { X = R(rng, -8000, 8000), Y = R(rng, -4000, 4000), Z = R(rng, -100, 100) }), RandProps(rng)),
                g => AcadConverter.PointToWt(AcadConverter.WtToPoint(g)));
        }

        [Fact]
        public void Circle_Closed()
        {
            CheckClosed("Circle",
                rng =>
                {
                    var (nx, ny, nz) = Normal(rng);
                    return (AcadConverter.CircleToWt(new AcadCircle { Cx = R(rng, -8000, 8000), Cy = R(rng, -4000, 4000), Cz = R(rng, -100, 100), Radius = R(rng, 0.001, 5000), Nx = nx, Ny = ny, Nz = nz }), RandProps(rng));
                },
                g => AcadConverter.CircleToWt(AcadConverter.WtToCircle(g)));
        }

        [Fact]
        public void Arc_Closed()
        {
            CheckClosed("Arc",
                rng =>
                {
                    var (nx, ny, nz) = Normal(rng);
                    double a = R(rng, -Math.PI * 2, Math.PI * 4);
                    return (AcadConverter.ArcToWt(new AcadArc { Cx = R(rng, -8000, 8000), Cy = R(rng, -4000, 4000), Cz = R(rng, -50, 50), Radius = R(rng, 0.001, 5000), StartAngle = a, EndAngle = a + R(rng, 0.01, Math.PI * 2), Nx = nx, Ny = ny, Nz = nz }), RandProps(rng));
                },
                g => AcadConverter.ArcToWt(AcadConverter.WtToArc(g)));
        }

        [Fact]
        public void Ellipse_Closed()
        {
            CheckClosed("Ellipse",
                rng =>
                {
                    var (nx, ny, nz) = Normal(rng);
                    bool full = rng.Next(2) == 0;
                    return (AcadConverter.EllipseToWt(new AcadEllipse
                    {
                        Cx = R(rng, -8000, 8000), Cy = R(rng, -4000, 4000), Cz = R(rng, -50, 50),
                        MaxX = R(rng, 1, 3000), MaxY = R(rng, -3000, 3000), MaxZ = R(rng, -100, 100),
                        RadiusRatio = R(rng, 0.01, 1.0),
                        IsClosed = full,
                        StartParam = full ? 0.0 : R(rng, -Math.PI, Math.PI),
                        EndParam = full ? 0.0 : R(rng, -Math.PI, Math.PI) + R(rng, 0.05, 3.0),
                        Nx = nx, Ny = ny, Nz = nz,
                    }), RandProps(rng));
                },
                g => AcadConverter.EllipseToWt(AcadConverter.WtToEllipse(g)));
        }

        [Fact]
        public void LWPolyline_Closed()
        {
            CheckClosed("LWPolyline",
                rng =>
                {
                    var (nx, ny, nz) = Normal(rng);
                    var d = new AcadLwPolyline
                    {
                        Closed = rng.Next(2) == 0,
                        Elevation = rng.Next(3) == 0 ? 0.0 : R(rng, -50, 50),
                        Nx = nx, Ny = ny, Nz = nz,
                    };
                    int n = rng.Next(1, 12);
                    for (int i = 0; i < n; i++)
                        d.Vertices.Add(new AcadLwVertex { X = R(rng, -8000, 8000), Y = R(rng, -4000, 4000), Bulge = R(rng, -2, 2), StartWidth = R(rng, 0, 5), EndWidth = R(rng, 0, 5) });
                    return (AcadConverter.LwPolylineToWt(d), RandProps(rng));
                },
                g => AcadConverter.LwPolylineToWt(AcadConverter.WtToLwPolyline(g)));
        }

        [Fact]
        public void Polyline2d_Closed()
        {
            CheckClosed("Polyline2d",
                rng =>
                {
                    var (nx, ny, nz) = Normal(rng);
                    var d = new AcadPolyline2d
                    {
                        Closed = rng.Next(2) == 0,
                        Elevation = rng.Next(3) == 0 ? 0.0 : R(rng, -50, 50),
                        Nx = nx, Ny = ny, Nz = nz,
                    };
                    int n = rng.Next(2, 10);
                    for (int i = 0; i < n; i++)
                        d.Vertices.Add(new AcadPline2dVertex { X = R(rng, -8000, 8000), Y = R(rng, -4000, 4000) });
                    return (AcadConverter.Polyline2dToWt(d), RandProps(rng));
                },
                g => AcadConverter.Polyline2dToWt(AcadConverter.WtToPolyline2d(g)));
        }

        [Fact]
        public void Polyline3d_Closed()
        {
            CheckClosed("Polyline3d",
                rng =>
                {
                    var d = new AcadPolyline3d { Closed = rng.Next(2) == 0 };
                    int n = rng.Next(2, 10);
                    for (int i = 0; i < n; i++)
                        d.Vertices.Add(new[] { R(rng, -8000, 8000), R(rng, -4000, 4000), R(rng, -100, 100) });
                    return (AcadConverter.Polyline3dToWt(d), RandProps(rng));
                },
                g => AcadConverter.Polyline3dToWt(AcadConverter.WtToPolyline3d(g)));
        }

        [Fact]
        public void Text_Closed()
        {
            string[] samples = { "NHA-12", "Duong <>&\"'", "Tang 1 – sảnh", "A B" };
            CheckClosed("Text",
                rng =>
                {
                    var (nx, ny, nz) = Normal(rng);
                    bool aligned = rng.Next(2) == 0;
                    return (AcadConverter.TextToWt(new AcadText
                    {
                        X = R(rng, -8000, 8000), Y = R(rng, -4000, 4000), Z = R(rng, -50, 50),
                        Height = R(rng, 0.1, 500), Rotation = R(rng, -Math.PI, Math.PI * 3),
                        Contents = samples[rng.Next(samples.Length)],
                        Style = rng.Next(2) == 0 ? "Standard" : "MyStyle",
                        WidthFactor = rng.Next(3) == 0 ? 1.0 : R(rng, 0.1, 3.0),
                        Oblique = rng.Next(3) == 0 ? 0.0 : R(rng, -0.5, 0.5),
                        HAlign = aligned ? rng.Next(1, 6) : 0,
                        VAlign = aligned ? rng.Next(1, 4) : 0,
                        HasAlignPoint = aligned,
                        Ax = R(rng, -8000, 8000), Ay = R(rng, -4000, 4000), Az = R(rng, -50, 50),
                        MirrorX = rng.Next(8) == 0, MirrorY = rng.Next(8) == 0,
                        Nx = nx, Ny = ny, Nz = nz,
                    }), RandProps(rng));
                },
                g => AcadConverter.TextToWt(AcadConverter.WtToText(g)));
        }

        [Fact]
        public void MText_Closed()
        {
            CheckClosed("MText",
                rng =>
                {
                    var (nx, ny, nz) = Normal(rng);
                    return (AcadConverter.MTextToWt(new AcadMText
                    {
                        X = R(rng, -8000, 8000), Y = R(rng, -4000, 4000), Z = R(rng, -50, 50),
                        Width = rng.Next(2) == 0 ? 0.0 : R(rng, 10, 2000),
                        Height = R(rng, 0.1, 500), Rotation = R(rng, -Math.PI, Math.PI * 3),
                        Contents = rng.Next(2) == 0 ? "Dong 1\\PDong 2" : "{\\fArial|b0|i0|c0|p34;Nha A}",
                        Style = "Standard",
                        Attachment = rng.Next(1, 10),
                        Nx = nx, Ny = ny, Nz = nz,
                    }), RandProps(rng));
                },
                g => AcadConverter.MTextToWt(AcadConverter.WtToMText(g)));
        }

        [Fact]
        public void Total_Reaches_1000()
        {
            Assert.True(TotalPerType * 10 >= 1000);
        }
    }
}
