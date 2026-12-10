using System.Collections.Generic;
using CadGit.Core.Repo;
using CadGit.Core.Wt;
using Newtonsoft.Json.Linq;
using Xunit;

namespace CadGit.Core.Tests.Wt;

/// <summary>Test CommitSelector: chọn thay đổi để commit theo protocol §8.</summary>
public class CommitSelectorTests : WtTestBase
{
    private static StatusItem Obj(string id, string kind, string? oid, string? handle, string? layer, string? oldLayer, string? blob, string? oldBlob)
    {
        return new StatusItem(id, kind, oid, handle, layer, oldLayer, blob, oldBlob, null, null);
    }

    private static StatusItem LayerMod(string key, LayerInfo? oldInfo, LayerInfo newInfo)
    {
        return new StatusItem("layer:" + key, StatusKind.LayerModified, null, null, key, null, null, null, oldInfo, newInfo);
    }

    private static Snapshot EmptyHead()
    {
        return Snap(new Dictionary<string, LayerInfo>());
    }

    private static string LineBlob(double x2)
    {
        var entity = new JObject
        {
            ["type"] = "Line",
            ["geom"] = new JObject { ["start"] = new JArray(1.0, 2.0, 0.0), ["end"] = new JArray(x2, 2.0, 0.0) },
            ["props"] = new JObject { ["color"] = "bylayer", ["linetype"] = "bylayer", ["lineweight"] = "bylayer" },
        };
        return EntityConverter.ToBlob(entity).Hash;
    }

    [Fact]
    public void IdLa_KhongTonTai_BiTuChoi()
    {
        var error = Assert.Throws<CoreException>(() =>
            CadGit.Core.Wt.CommitSelector.BuildSnapshot(EmptyHead(), new List<StatusItem>(), new List<string> { "handle:999" }));
        Assert.Equal(CoreErrorCode.InvalidSnapshot, error.Code);
    }

    [Fact]
    public void MucUnsupported_DuocChon_BiTuChoi()
    {
        var items = new List<StatusItem> { Obj("handle:101", StatusKind.Unsupported, Oid1, "101", "A", null, null, null) };
        var error = Assert.Throws<CoreException>(() =>
            CadGit.Core.Wt.CommitSelector.BuildSnapshot(EmptyHead(), items, new List<string> { "handle:101" }));
        Assert.Equal(CoreErrorCode.InvalidSnapshot, error.Code);
    }

    [Fact]
    public void MucConflicted_DuocChon_BiTuChoi()
    {
        var items = new List<StatusItem> { Obj("handle:101", StatusKind.Conflicted, Oid1, "101", "A", "A", BlobA, BlobB) };
        var error = Assert.Throws<CoreException>(() =>
            CadGit.Core.Wt.CommitSelector.BuildSnapshot(EmptyHead(), items, new List<string> { "handle:101" }));
        Assert.Equal(CoreErrorCode.InvalidSnapshot, error.Code);
    }

    [Fact]
    public void New_ChuaCoOid_NhanOidMoi()
    {
        var head = Snap(LayersAB());
        var blob = LineBlob(5.0);
        var items = new List<StatusItem> { Obj("handle:101", StatusKind.New, null, "101", "A", null, blob, null) };
        var merged = CadGit.Core.Wt.CommitSelector.BuildSnapshot(head, items, new List<string> { "handle:101" });
        Assert.Single(merged.Objects);
        string? oid = null;
        foreach (var pair in merged.Objects) oid = pair.Key;
        Assert.True(System.Guid.TryParse(oid, out _));
        Assert.Equal("A", merged.Objects[oid!].Layer);
        Assert.Equal(blob, merged.Objects[oid!].Blob);
    }

    [Fact]
    public void New_CoOidChuaDung_TaiDung()
    {
        var head = Snap(LayersAB());
        var blob = LineBlob(5.0);
        var items = new List<StatusItem> { Obj("handle:101", StatusKind.New, Oid1, "101", "A", null, blob, null) };
        var merged = CadGit.Core.Wt.CommitSelector.BuildSnapshot(head, items, new List<string> { "handle:101" });
        Assert.True(merged.Objects.ContainsKey(Oid1));
    }

    [Fact]
    public void HaiNew_CungOid_NguoiSauNhanOidMoi()
    {
        var head = Snap(LayersAB());
        var blob = LineBlob(5.0);
        var items = new List<StatusItem>
        {
            Obj("handle:101", StatusKind.New, Oid1, "101", "A", null, blob, null),
            Obj("handle:102", StatusKind.New, Oid1, "102", "A", null, blob, null),
        };
        var merged = CadGit.Core.Wt.CommitSelector.BuildSnapshot(head, items, new List<string> { "handle:101", "handle:102" });
        Assert.Equal(2, merged.Objects.Count);
        Assert.True(merged.Objects.ContainsKey(Oid1));
    }

    [Fact]
    public void Deleted_GoKhoiSnapshot()
    {
        var head = Snap(LayersAB(), new KeyValuePair<string, SnapshotObject>(Oid1, new SnapshotObject("A", BlobA)));
        var items = new List<StatusItem> { Obj("oid:" + Oid1, StatusKind.Deleted, Oid1, null, null, "A", null, BlobA) };
        var merged = CadGit.Core.Wt.CommitSelector.BuildSnapshot(head, items, new List<string> { "oid:" + Oid1 });
        Assert.Empty(merged.Objects);
    }

    [Fact]
    public void KhongChon_GiuNguyen()
    {
        var head = Snap(LayersAB(), new KeyValuePair<string, SnapshotObject>(Oid1, new SnapshotObject("A", BlobA)));
        var items = new List<StatusItem>
        {
            Obj("handle:101", StatusKind.Modified, Oid1, "101", "A", "A", BlobB, BlobA),
            Obj("handle:102", StatusKind.New, null, "102", "A", null, BlobB, null),
        };
        var merged = CadGit.Core.Wt.CommitSelector.BuildSnapshot(head, items, new List<string>());
        Assert.Equal(BlobA, merged.Objects[Oid1].Blob);
        Assert.Single(merged.Objects);
    }

    [Fact]
    public void LayerMoi_DuocThem()
    {
        var head = Snap(new Dictionary<string, LayerInfo> { ["A"] = LayerA() });
        var items = new List<StatusItem> { LayerMod("B", null, LayerB()) };
        var merged = CadGit.Core.Wt.CommitSelector.BuildSnapshot(head, items, new List<string> { "layer:B" });
        Assert.Equal("B", merged.Layers["B"].Name);
    }
}
