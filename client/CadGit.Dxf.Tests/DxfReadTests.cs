using System.Collections.Generic;
using System.Linq;
using CadGit.Core;
using Newtonsoft.Json.Linq;
using Xunit;

namespace CadGit.Dxf.Tests;

/// <summary>
/// Đọc fixture DXF đủ 10 kiểu: ánh xạ đúng WtEntity, hash khớp với JsonWorkingTree
/// tương đương (số lấy đúng trong file, đã kiểm tra tay từng giá trị).
/// Fixture `all10.dxf` tự dựng bằng netDxf (ghi rõ ở đây).
/// </summary>
public class DxfReadTests : DxfTestBase
{
    private DxfWorkingTree OpenFixture()
    {
        return DxfWorkingTree.Open(CopyFixture("all10.dxf", WorkDir));
    }

    [Fact]
    public void DocDu9Entity_DungHandle_Oid_Units()
    {
        using var wt = OpenFixture();
        Assert.Equal("m", wt.Units);
        var entities = wt.ListEntities(new List<string> { "A" });
        Assert.Equal(9, entities.Count);
        Assert.Equal(new[] { "25", "26", "27", "28", "29", "2A", "2B", "2C", "2D" },
            entities.Select(e => e.Handle).ToList());
        Assert.All(entities, e => Assert.Equal(Oid1, e.Oid));
        Assert.All(entities, e => Assert.Equal("A", e.LayerKey));
        Assert.All(entities, e => Assert.False(e.Unsupported));
    }

    [Fact]
    public void LayerA_DungProps()
    {
        using var wt = OpenFixture();
        var layers = wt.ListLayers();
        Assert.True(layers.ContainsKey("A"));
        Assert.Equal("A", layers["A"].Name);
        Assert.Equal("aci:3", layers["A"].Props.Color);
        Assert.Equal("dashed", layers["A"].Props.Linetype);
        Assert.Equal("lw:25", layers["A"].Props.Lineweight);
    }

    private void AssertSameBlob(string type, JObject geom)
    {
        using var wt = OpenFixture();
        var entity = wt.ListEntities(new List<string> { "A" }).First(e => e.Type == type);
        var fromDxf = entity.ToWorkingTreeObject();
        var expected = new JObject
        {
            ["type"] = type,
            ["geom"] = geom,
            ["props"] = new JObject { ["color"] = "bylayer", ["linetype"] = "bylayer", ["lineweight"] = "bylayer" },
        };
        Assert.Equal(EntityConverter.ToBlob(expected).Hash, EntityConverter.ToBlob(fromDxf).Hash);
    }

    [Fact]
    public void Line_GiongJson() => AssertSameBlob("Line", new JObject
    {
        ["start"] = new JArray(1.123456, 2.0, 0.0),
        ["end"] = new JArray(5.0, 2.0, 0.0),
    });

    [Fact]
    public void Point_GiongJson() => AssertSameBlob("Point", new JObject
    {
        ["position"] = new JArray(1.0, 2.0, 0.0),
    });

    [Fact]
    public void Circle_GiongJson() => AssertSameBlob("Circle", new JObject
    {
        ["center"] = new JArray(0.0, 0.0, 0.0),
        ["radius"] = 2.5,
    });

    [Fact]
    public void Arc_GiongJson() => AssertSameBlob("Arc", new JObject
    {
        ["center"] = new JArray(0.0, 0.0, 0.0),
        ["radius"] = 1.0,
        ["startAngle"] = 0.0,
        ["endAngle"] = System.Math.PI / 2.0,
    });

    [Fact]
    public void EllipseDayDu_GiongJson() => AssertSameBlob("Ellipse", new JObject
    {
        ["center"] = new JArray(0.0, 0.0, 0.0),
        // Vectơ đọc đúng từ file (2.5∠30°), đã kiểm tra: hypot ≈ 2.5, atan2 ≈ 30°.
        ["majorAxis"] = new JArray(2.1650635094611, 1.25, 0.0),
        ["radiusRatio"] = 0.5,
        ["closed"] = true,
    });

    [Fact]
    public void LWPolyline_GiongJson() => AssertSameBlob("LWPolyline", new JObject
    {
        ["vertices"] = new JArray(
            new JArray(0.0, 0.0, 0.0, 0.0, 0.0),
            new JArray(10.0, 0.0, 0.414213562, 0.0, 0.0),
            new JArray(10.0, 10.0, 0.0, 0.0, 0.0)),
        ["closed"] = true,
    });

    [Fact]
    public void Polyline3d_GiongJson() => AssertSameBlob("Polyline3d", new JObject
    {
        ["vertices"] = new JArray(new JArray(0.0, 0.0, 0.0), new JArray(1.0, 1.0, 1.0)),
    });

    [Fact]
    public void Text_GiongJson() => AssertSameBlob("Text", new JObject
    {
        ["position"] = new JArray(100.0, 200.0, 0.0),
        ["height"] = 2.5,
        ["rotation"] = System.Math.PI / 4.0,
        ["contents"] = "Nha A",
        ["style"] = "standard",
        ["widthFactor"] = 1.0,
        ["oblique"] = 0.0,
    });

    [Fact]
    public void MText_GiongJson() => AssertSameBlob("MText", new JObject
    {
        ["location"] = new JArray(0.0, 0.0, 0.0),
        ["height"] = 2.5,
        ["rotation"] = 0.0,
        ["contents"] = "Dong1\\PDong2",
        ["style"] = "standard",
        ["attachment"] = 5,
    });

    [Fact]
    public void SyncMacDinh_Null()
    {
        using var wt = OpenFixture();
        Assert.Null(wt.ReadSyncCommit());
    }

    [Fact]
    public void ViewportKhongLotVaoDanhSach()
    {
        // File fixture có 1 VIEWPORT (paper space): ListEntities chỉ trả model space.
        using var wt = OpenFixture();
        var entities = wt.ListEntities(new List<string> { "A", "0" });
        Assert.DoesNotContain(entities, e => e.Handle == "32");
    }
}
