using System.Collections.Generic;
using System.IO;
using CadGit.Core.Wt;
using Newtonsoft.Json.Linq;
using Xunit;

namespace CadGit.Core.Tests.Wt;

/// <summary>Test JsonWorkingTree: đọc/ghi vòng kín, kiểm tra nghiêm ngặt, áp thao tác.</summary>
public class JsonWorkingTreeTests : WtTestBase
{
    [Fact]
    public void DocFixtureCoBan()
    {
        var path = Path.Combine(WorkDir, "wt.json");
        File.WriteAllText(path, WtFixtures.Read("wt-basic.json").ToString(Newtonsoft.Json.Formatting.None));
        var wt = JsonWorkingTree.Open(path);
        Assert.Equal("m", wt.Units);
        Assert.Null(wt.ReadSyncCommit());
        var layers = wt.ListLayers();
        Assert.Equal(3, layers.Count);
        Assert.Equal("A", layers["A"].Name);
        var entities = wt.ListEntities(new List<string> { "A", "B" });
        Assert.Equal(3, entities.Count);
        Assert.Equal("101", entities[0].Handle);
        Assert.Equal(Oid1, entities[0].Oid);
        Assert.False(entities[0].Unsupported);
        Assert.True(entities[2].Unsupported);
        Assert.Equal("Hatch", entities[2].Type);
    }

    [Fact]
    public void EntityLayerKhongTheoDoiBiBoQua()
    {
        var path = Path.Combine(WorkDir, "wt.json");
        File.WriteAllText(path, WtFixtures.Read("wt-basic.json").ToString(Newtonsoft.Json.Formatting.None));
        var wt = JsonWorkingTree.Open(path);
        var entities = wt.ListEntities(new List<string> { "A" });
        Assert.Equal(2, entities.Count);
    }

    [Fact]
    public void BanVeRong()
    {
        var path = WtPath();
        JsonWorkingTree.Create(path, "m");
        var wt = JsonWorkingTree.Open(path);
        Assert.Equal("m", wt.Units);
        Assert.Empty(wt.ListLayers());
        Assert.Empty(wt.ListEntities(new List<string> { "A" }));
    }

    [Fact]
    public void HandleTrungBiTuChoi()
    {
        var path = WtPath();
        WriteWtFile(path,
            (JObject)WtFixtures.Read("wt-basic.json")["layers"]!,
            new JArray(
                LineEntity("101", "A", null, 5.0),
                LineEntity("101", "A", null, 6.0)));
        Assert.Throws<CoreException>(() => JsonWorkingTree.Open(path));
    }

    [Fact]
    public void OidSaiBiTuChoi()
    {
        var path = WtPath();
        var entity = LineEntity("101", "A", "khong-phai-oid", 5.0);
        WriteWtFile(path, LayerDoc(), new JArray(entity));
        Assert.Throws<CoreException>(() => JsonWorkingTree.Open(path));
    }

    [Fact]
    public void AssignOidVaGhiDiemDongBo()
    {
        var path = WtPath();
        WriteWtFile(path, LayerDoc(), new JArray(LineEntity("101", "A", null, 5.0)));
        var wt = JsonWorkingTree.Open(path);
        wt.AssignOid("101", Oid1);
        wt.WriteSyncCommit(BlobA);
        var reopened = JsonWorkingTree.Open(path);
        var entities = reopened.ListEntities(new List<string> { "A" });
        Assert.Equal(Oid1, entities[0].Oid);
        Assert.Equal(BlobA, reopened.ReadSyncCommit());
    }

    [Fact]
    public void ApplyOperations_TaoSuaXoaDoiLayer()
    {
        var path = WtPath();
        WriteWtFile(path, LayerDoc(), new JArray(LineEntity("101", "A", Oid1, 5.0)));
        var wt = JsonWorkingTree.Open(path);

        wt.ApplyOperations(new List<CadGit.Core.Wt.WtOperation>
        {
            CadGit.Core.Wt.WtOperation.ChangeLayer("101", Oid1, "B"),
        });
        Assert.Equal("B", wt.ListEntities(new List<string> { "A", "B" })[0].LayerKey);

        var geom = new JObject { ["start"] = new JArray(1.0, 2.0, 0.0), ["end"] = new JArray(9.0, 2.0, 0.0) };
        var props = new JObject { ["color"] = "aci:1", ["linetype"] = "bylayer", ["lineweight"] = "bylayer" };
        wt.ApplyOperations(new List<CadGit.Core.Wt.WtOperation>
        {
            CadGit.Core.Wt.WtOperation.Update("101", Oid1, "B", "Line", geom, props),
        });
        var updated = wt.ListEntities(new List<string> { "A", "B" })[0];
        Assert.Equal("aci:1", (string)updated.Props!["color"]!);

        wt.ApplyOperations(new List<CadGit.Core.Wt.WtOperation>
        {
            CadGit.Core.Wt.WtOperation.Delete("101", Oid1),
        });
        Assert.Empty(wt.ListEntities(new List<string> { "A", "B" }));
    }

    [Fact]
    public void ApplyOperations_TaoMoiGanHandle()
    {
        var path = WtPath();
        WriteWtFile(path, LayerDoc(), new JArray());
        var wt = JsonWorkingTree.Open(path);
        var geom = new JObject { ["start"] = new JArray(0.0, 0.0, 0.0), ["end"] = new JArray(1.0, 0.0, 0.0) };
        var props = new JObject { ["color"] = "bylayer", ["linetype"] = "bylayer", ["lineweight"] = "bylayer" };
        wt.ApplyOperations(new List<CadGit.Core.Wt.WtOperation>
        {
            CadGit.Core.Wt.WtOperation.Create(Oid2, "A", "Line", geom, props),
        });
        var entities = wt.ListEntities(new List<string> { "A" });
        Assert.Single(entities);
        Assert.Equal(Oid2, entities[0].Oid);
        Assert.False(string.IsNullOrEmpty(entities[0].Handle));
    }

    private static JObject LayerDoc()
    {
        return new JObject
        {
            ["A"] = new JObject { ["name"] = "A", ["props"] = new JObject { ["color"] = "aci:7", ["linetype"] = "continuous", ["lineweight"] = "default" } },
            ["B"] = new JObject { ["name"] = "B", ["props"] = new JObject { ["color"] = "aci:3", ["linetype"] = "dashed", ["lineweight"] = "lw:25" } },
        };
    }
}
