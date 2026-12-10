using System;
using System.Collections.Generic;
using System.IO;
using CadGit.Core.Repo;
using CadGit.Core.Wt;
using Newtonsoft.Json.Linq;
using Xunit;

namespace CadGit.Core.Tests.Wt;

/// <summary>Test StatusService: mỗi dòng bảng §6.5 và các kịch bản S6, S9, S10, S14, S15.</summary>
public class StatusServiceTests : WtTestBase
{
    private static JObject WtEntity(string handle, string layer, string? oid, string type, JObject geom)
    {
        var entry = new JObject
        {
            ["handle"] = handle,
            ["layer"] = layer,
            ["type"] = type,
            ["geom"] = geom,
            ["props"] = new JObject { ["color"] = "bylayer", ["linetype"] = "bylayer", ["lineweight"] = "bylayer" },
        };
        if (oid != null) entry["xdata"] = new JObject { ["oid"] = oid };
        return entry;
    }

    private static JObject LineGeom(double x2)
    {
        return new JObject { ["start"] = new JArray(1.0, 2.0, 0.0), ["end"] = new JArray(x2, 2.0, 0.0) };
    }

    private void WriteWt(string path, JArray entities, string? sync, bool includeB = true)
    {
        var layers = new JObject
        {
            ["A"] = new JObject { ["name"] = "A", ["props"] = new JObject { ["color"] = "aci:7", ["linetype"] = "continuous", ["lineweight"] = "default" } },
        };
        if (includeB)
            layers["B"] = new JObject { ["name"] = "B", ["props"] = new JObject { ["color"] = "aci:3", ["linetype"] = "dashed", ["lineweight"] = "lw:25" } };
        WriteWtFile(path, layers, entities, sync);
    }

    private static SnapshotObject Obj(string layer, string blob) => new SnapshotObject(layer, blob);

    private static string CommitAll(LocalRepo repo, JsonWorkingTree wt, Snapshot snap, string message = "mot")
    {
        var hash = repo.CreateCommit(snap, new List<string>(), Author(), message, Time1, "commit");
        wt.WriteSyncCommit(hash);
        return hash;
    }

    private static StatusItem Single(System.Collections.Generic.IReadOnlyList<StatusItem> items)
    {
        Assert.Single(items);
        return items[0];
    }

    [Fact]
    public void New_KhongOid()
    {
        var repo = LocalRepo.Init(RepoPath(), ConfigWith("A"));
        var path = WtPath();
        WriteWt(path, new JArray(), null);
        var wt = JsonWorkingTree.Open(path);
        var head = CommitAll(repo, wt, Snap(LayersAB()));
        WriteWt(path, new JArray(WtEntity("101", "A", null, "Line", LineGeom(5.0))), head);
        wt = JsonWorkingTree.Open(path);

        var result = StatusService.Compute(repo, wt);
        var item = Single(result.Items);
        Assert.Equal(StatusKind.New, item.Kind);
        Assert.Equal("handle:101", item.Id);
        Assert.Null(item.Oid);
        Assert.Equal("A", item.Layer);
        Assert.Equal(BlobOf(WtEntity("x", "A", null, "Line", LineGeom(5.0))), item.Blob);
    }

    [Fact]
    public void New_OidLa()
    {
        var repo = LocalRepo.Init(RepoPath(), ConfigWith("A"));
        var path = WtPath();
        WriteWt(path, new JArray(), null);
        var wt = JsonWorkingTree.Open(path);
        var head = CommitAll(repo, wt, Snap(LayersAB()));
        WriteWt(path, new JArray(WtEntity("101", "A", Oid1, "Line", LineGeom(5.0))), head);
        wt = JsonWorkingTree.Open(path);

        var item = Single(StatusService.Compute(repo, wt).Items);
        Assert.Equal(StatusKind.New, item.Kind);
        Assert.Equal(Oid1, item.Oid);
    }

    [Fact]
    public void Modified()
    {
        var repo = LocalRepo.Init(RepoPath(), ConfigWith("A"));
        var path = WtPath();
        var before = WtEntity("101", "A", Oid1, "Line", LineGeom(5.0));
        WriteWt(path, new JArray(before), null);
        var wt = JsonWorkingTree.Open(path);
        var head = CommitAll(repo, wt, Snap(LayersAB(),
            new KeyValuePair<string, SnapshotObject>(Oid1, Obj("A", BlobOf(before)))));
        WriteWt(path, new JArray(WtEntity("101", "A", Oid1, "Line", LineGeom(7.0))), head);
        wt = JsonWorkingTree.Open(path);

        var item = Single(StatusService.Compute(repo, wt).Items);
        Assert.Equal(StatusKind.Modified, item.Kind);
        Assert.Equal("handle:101", item.Id);
        Assert.Equal(Oid1, item.Oid);
        Assert.Equal("A", item.Layer);
        Assert.Equal("A", item.OldLayer);
        Assert.Equal(BlobOf(WtEntity("x", "A", null, "Line", LineGeom(7.0))), item.Blob);
        Assert.Equal(BlobOf(before), item.OldBlob);
    }

    [Fact]
    public void S10_Moved()
    {
        var repo = LocalRepo.Init(RepoPath(), ConfigWith("A", "B"));
        var path = WtPath();
        var before = WtEntity("101", "A", Oid1, "Line", LineGeom(5.0));
        WriteWt(path, new JArray(before), null);
        var wt = JsonWorkingTree.Open(path);
        var head = CommitAll(repo, wt, Snap(LayersAB(),
            new KeyValuePair<string, SnapshotObject>(Oid1, Obj("A", BlobOf(before)))));
        var after = WtEntity("101", "B", Oid1, "Line", LineGeom(5.0));
        WriteWt(path, new JArray(after), head);
        wt = JsonWorkingTree.Open(path);

        var item = Single(StatusService.Compute(repo, wt).Items);
        Assert.Equal(StatusKind.Moved, item.Kind);
        Assert.Equal("B", item.Layer);
        Assert.Equal("A", item.OldLayer);
        Assert.Equal(item.Blob, item.OldBlob);
    }

    [Fact]
    public void Modified_Va_Moved_Thanh_Modified()
    {
        var repo = LocalRepo.Init(RepoPath(), ConfigWith("A", "B"));
        var path = WtPath();
        var before = WtEntity("101", "A", Oid1, "Line", LineGeom(5.0));
        WriteWt(path, new JArray(before), null);
        var wt = JsonWorkingTree.Open(path);
        var head = CommitAll(repo, wt, Snap(LayersAB(),
            new KeyValuePair<string, SnapshotObject>(Oid1, Obj("A", BlobOf(before)))));
        WriteWt(path, new JArray(WtEntity("101", "B", Oid1, "Line", LineGeom(7.0))), head);
        wt = JsonWorkingTree.Open(path);

        var item = Single(StatusService.Compute(repo, wt).Items);
        Assert.Equal(StatusKind.Modified, item.Kind);
        Assert.Equal("B", item.Layer);
    }

    [Fact]
    public void Deleted()
    {
        var repo = LocalRepo.Init(RepoPath(), ConfigWith("A"));
        var path = WtPath();
        var before = WtEntity("101", "A", Oid1, "Line", LineGeom(5.0));
        WriteWt(path, new JArray(before), null);
        var wt = JsonWorkingTree.Open(path);
        var head = CommitAll(repo, wt, Snap(LayersAB(),
            new KeyValuePair<string, SnapshotObject>(Oid1, Obj("A", BlobOf(before)))));
        WriteWt(path, new JArray(), head);
        wt = JsonWorkingTree.Open(path);

        var item = Single(StatusService.Compute(repo, wt).Items);
        Assert.Equal(StatusKind.Deleted, item.Kind);
        Assert.Equal("oid:" + Oid1, item.Id);
        Assert.Equal(Oid1, item.Oid);
        Assert.Null(item.Handle);
        Assert.Equal("A", item.OldLayer);
        Assert.Equal(BlobOf(before), item.OldBlob);
    }

    [Fact]
    public void EntityLayerKhongTheoDoiBiBoQua()
    {
        var repo = LocalRepo.Init(RepoPath(), ConfigWith("A"));
        var path = WtPath();
        WriteWt(path, new JArray(WtEntity("101", "B", null, "Line", LineGeom(5.0))), null);
        var wt = JsonWorkingTree.Open(path);
        CommitAll(repo, wt, Snap(LayersAB()));

        var result = StatusService.Compute(repo, wt);
        Assert.Empty(result.Items);
    }

    [Fact]
    public void Unsupported()
    {
        var repo = LocalRepo.Init(RepoPath(), ConfigWith("A"));
        var path = WtPath();
        WriteWt(path, new JArray(), null);
        var wt = JsonWorkingTree.Open(path);
        var head = CommitAll(repo, wt, Snap(LayersAB()));
        var hatch = new JObject
        {
            ["handle"] = "101",
            ["layer"] = "A",
            ["type"] = "Hatch",
            ["props"] = new JObject { ["color"] = "bylayer", ["linetype"] = "bylayer", ["lineweight"] = "bylayer" },
        };
        WriteWt(path, new JArray(hatch), head);
        wt = JsonWorkingTree.Open(path);

        var item = Single(StatusService.Compute(repo, wt).Items);
        Assert.Equal(StatusKind.Unsupported, item.Kind);
    }

    [Fact]
    public void LayerModified_DoiProps()
    {
        var repo = LocalRepo.Init(RepoPath(), ConfigWith("A"));
        var path = WtPath();
        WriteWt(path, new JArray(), null);
        var wt = JsonWorkingTree.Open(path);
        var head = CommitAll(repo, wt, Snap(LayersAB()));
        var layers = new JObject
        {
            ["A"] = new JObject { ["name"] = "A", ["props"] = new JObject { ["color"] = "aci:1", ["linetype"] = "continuous", ["lineweight"] = "default" } },
        };
        WriteWtFile(path, layers, new JArray(), head);
        wt = JsonWorkingTree.Open(path);

        var item = Single(StatusService.Compute(repo, wt).Items);
        Assert.Equal(StatusKind.LayerModified, item.Kind);
        Assert.Equal("layer:A", item.Id);
        Assert.Equal("aci:7", item.OldLayerInfo!.Props.Color);
        Assert.Equal("aci:1", item.NewLayerInfo!.Props.Color);
    }

    [Fact]
    public void LayerModified_LayerMoi()
    {
        var repo = LocalRepo.Init(RepoPath(), ConfigWith("A", "B"));
        var path = WtPath();
        WriteWt(path, new JArray(), null, includeB: false);
        var wt = JsonWorkingTree.Open(path);
        var head = CommitAll(repo, wt, Snap(new Dictionary<string, LayerInfo> { ["A"] = LayerA() }));
        var layers = new JObject
        {
            ["A"] = new JObject { ["name"] = "A", ["props"] = new JObject { ["color"] = "aci:7", ["linetype"] = "continuous", ["lineweight"] = "default" } },
            ["B"] = new JObject { ["name"] = "B", ["props"] = new JObject { ["color"] = "aci:3", ["linetype"] = "dashed", ["lineweight"] = "lw:25" } },
        };
        var entities = new JArray(WtEntity("101", "B", Oid1, "Line", LineGeom(5.0)));
        WriteWtFile(path, layers, entities, head);
        wt = JsonWorkingTree.Open(path);

        var result = StatusService.Compute(repo, wt);
        Assert.Equal(2, result.Items.Count);
        var layerItem = result.Items[1];
        Assert.Equal(StatusKind.LayerModified, layerItem.Kind);
        Assert.Null(layerItem.OldLayerInfo);
        Assert.Equal("B", layerItem.NewLayerInfo!.Name);
        Assert.Equal(StatusKind.New, result.Items[0].Kind);
    }

    [Fact]
    public void UnitsMismatch()
    {
        var repo = LocalRepo.Init(RepoPath(), ConfigWith("A"));
        var path = WtPath();
        File.WriteAllText(path, "{\"format\":\"cadgit-wt/1\",\"units\":\"mm\",\"syncCommit\":null,\"layers\":{},\"entities\":[]}\n");
        var wt = JsonWorkingTree.Open(path);
        var error = Assert.Throws<CoreException>(() => StatusService.Compute(repo, wt));
        Assert.Equal(CoreErrorCode.UnitsMismatch, error.Code);
    }

    [Fact]
    public void S14_SyncLech_CommitBiTuChoi()
    {
        var repo = LocalRepo.Init(RepoPath(), ConfigWith("A"));
        var path = WtPath();
        WriteWt(path, new JArray(), null);
        var wt = JsonWorkingTree.Open(path);
        var head = CommitAll(repo, wt, Snap(LayersAB()));
        WriteWt(path, new JArray(WtEntity("101", "A", null, "Line", LineGeom(5.0))), "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
        wt = JsonWorkingTree.Open(path);

        var error = Assert.Throws<CoreException>(() => StatusService.Compute(repo, wt));
        Assert.Equal(CoreErrorCode.SyncMismatch, error.Code);
    }

    [Fact]
    public void S9_Copy_HandleTrungIndexGiuOid()
    {
        var repo = LocalRepo.Init(RepoPath(), ConfigWith("A"));
        var path = WtPath();
        var original = WtEntity("101", "A", Oid1, "Line", LineGeom(5.0));
        WriteWt(path, new JArray(original), null);
        var wt = JsonWorkingTree.Open(path);
        var head = CommitAll(repo, wt, Snap(LayersAB(),
            new KeyValuePair<string, SnapshotObject>(Oid1, Obj("A", BlobOf(original)))));
        repo.WriteIndex(new Dictionary<string, IndexEntry>
        {
            [Oid1] = new IndexEntry { Handle = 101, Layer = "A", Blob = BlobOf(original) },
        });
        var copy = WtEntity("102", "A", Oid1, "Line", LineGeom(5.0));
        WriteWt(path, new JArray(original, copy), head);
        wt = JsonWorkingTree.Open(path);

        var result = StatusService.Compute(repo, wt);
        Assert.Single(result.Items);
        var item = result.Items[0];
        Assert.Equal(StatusKind.New, item.Kind);
        Assert.Equal("handle:102", item.Id);
        Assert.Empty(result.Warnings);
    }

    [Fact]
    public void S9_Copy_KhongRoGoc_GiuHandleNhoNhatVaCanhBao()
    {
        var repo = LocalRepo.Init(RepoPath(), ConfigWith("A"));
        var path = WtPath();
        WriteWt(path, new JArray(), null);
        var wt = JsonWorkingTree.Open(path);
        var head = CommitAll(repo, wt, Snap(LayersAB()));
        var first = WtEntity("B7", "A", Oid1, "Line", LineGeom(5.0));
        var second = WtEntity("B3", "A", Oid1, "Line", LineGeom(5.0));
        WriteWt(path, new JArray(first, second), head);
        wt = JsonWorkingTree.Open(path);

        var result = StatusService.Compute(repo, wt);
        Assert.Equal(2, result.Items.Count);
        var keeper = result.Items[0];
        Assert.Equal(StatusKind.New, keeper.Kind);
        Assert.Equal(Oid1, keeper.Oid);
        Assert.Equal("handle:B3", keeper.Id);
        var newcomer = result.Items[1];
        Assert.Equal(StatusKind.New, newcomer.Kind);
        Assert.Null(newcomer.Oid);
        Assert.Single(result.Warnings);
    }

    [Fact]
    public void S6_ChiTick1Trong3_HaiCaiConLaiVanModified()
    {
        var repo = LocalRepo.Init(RepoPath(), ConfigWith("A"));
        var path = WtPath();
        var e1 = WtEntity("101", "A", Oid1, "Line", LineGeom(5.0));
        var e2 = WtEntity("102", "A", Oid2, "Line", LineGeom(6.0));
        var e3 = WtEntity("103", "A", Oid3, "Line", LineGeom(7.0));
        WriteWt(path, new JArray(e1, e2, e3), null);
        var wt = JsonWorkingTree.Open(path);
        var head = CommitAll(repo, wt, Snap(LayersAB(),
            new KeyValuePair<string, SnapshotObject>(Oid1, Obj("A", BlobOf(e1))),
            new KeyValuePair<string, SnapshotObject>(Oid2, Obj("A", BlobOf(e2))),
            new KeyValuePair<string, SnapshotObject>(Oid3, Obj("A", BlobOf(e3)))));

        var changed = new JArray(
            WtEntity("101", "A", Oid1, "Line", LineGeom(50.0)),
            WtEntity("102", "A", Oid2, "Line", LineGeom(60.0)),
            WtEntity("103", "A", Oid3, "Line", LineGeom(70.0)));
        WriteWt(path, changed, head);
        wt = JsonWorkingTree.Open(path);

        var before = StatusService.Compute(repo, wt);
        Assert.Equal(3, before.Items.Count);
        var selected = new List<string> { before.Items[0].Id };
        var merged = CadGit.Core.Wt.CommitSelector.BuildSnapshot(
            repo.LoadSnapshot(head), before.Items, selected);
        Assert.Equal(BlobOf(WtEntity("x", "A", null, "Line", LineGeom(50.0))), merged.Objects[Oid1].Blob);
        Assert.Equal(BlobOf(e2), merged.Objects[Oid2].Blob);

        var newHead = repo.CreateCommit(merged, new List<string>(), Author(), "mot phan", Time1, "commit");
        wt.WriteSyncCommit(newHead);
        var after = StatusService.Compute(repo, wt);
        Assert.Equal(2, after.Items.Count);
        Assert.All(after.Items, item => Assert.Equal(StatusKind.Modified, item.Kind));
    }

    [Fact]
    public void S15_XoaB_SuaA_ChiTickA()
    {
        var repo = LocalRepo.Init(RepoPath(), ConfigWith("A"));
        var path = WtPath();
        var a = WtEntity("101", "A", Oid1, "Line", LineGeom(5.0));
        var b = WtEntity("102", "A", Oid2, "Line", LineGeom(6.0));
        WriteWt(path, new JArray(a, b), null);
        var wt = JsonWorkingTree.Open(path);
        var blobB = BlobOf(b);
        var head = CommitAll(repo, wt, Snap(LayersAB(),
            new KeyValuePair<string, SnapshotObject>(Oid1, Obj("A", BlobOf(a))),
            new KeyValuePair<string, SnapshotObject>(Oid2, Obj("A", blobB))));

        var changed = new JArray(WtEntity("101", "A", Oid1, "Line", LineGeom(50.0)));
        WriteWt(path, changed, head);
        wt = JsonWorkingTree.Open(path);

        var status = StatusService.Compute(repo, wt);
        Assert.Equal(2, status.Items.Count);
        var tickA = new List<string>();
        foreach (var item in status.Items)
        {
            if (item.Oid == Oid1) tickA.Add(item.Id);
        }
        Assert.Single(tickA);
        var merged = CadGit.Core.Wt.CommitSelector.BuildSnapshot(
            repo.LoadSnapshot(head), status.Items, tickA);
        Assert.Equal(BlobOf(WtEntity("x", "A", null, "Line", LineGeom(50.0))), merged.Objects[Oid1].Blob);
        Assert.Equal(blobB, merged.Objects[Oid2].Blob);

        var newHead = repo.CreateCommit(merged, new List<string>(), Author(), "sua A", Time1, "commit");
        var loaded = repo.LoadSnapshot(newHead);
        Assert.Equal(blobB, loaded.Objects[Oid2].Blob);
    }

    [Fact]
    public void Conflicted()
    {
        var repo = LocalRepo.Init(RepoPath(), ConfigWith("A"));
        var path = WtPath();
        var before = WtEntity("101", "A", Oid1, "Line", LineGeom(5.0));
        WriteWt(path, new JArray(before), null);
        var wt = JsonWorkingTree.Open(path);
        var head = CommitAll(repo, wt, Snap(LayersAB(),
            new KeyValuePair<string, SnapshotObject>(Oid1, Obj("A", BlobOf(before)))));
        WriteWt(path, new JArray(WtEntity("101", "A", Oid1, "Line", LineGeom(7.0))), head);
        wt = JsonWorkingTree.Open(path);
        repo.WriteConflicts(new List<Conflict>
        {
            new Conflict(Oid1, null, ConflictKind.EditEdit,
                new ObjectState("A", BlobOf(before)),
                new ObjectState("A", BlobOf(before)),
                new ObjectState("A", BlobA)),
        });

        var item = Single(StatusService.Compute(repo, wt).Items);
        Assert.Equal(StatusKind.Conflicted, item.Kind);
        Assert.Equal(Oid1, item.Oid);
    }

    [Fact]
    public void RepoRong_TatCaMoi()
    {
        var repo = LocalRepo.Init(RepoPath(), ConfigWith("A"));
        var path = WtPath();
        WriteWt(path, new JArray(WtEntity("101", "A", null, "Line", LineGeom(5.0))), null);
        var wt = JsonWorkingTree.Open(path);

        var result = StatusService.Compute(repo, wt);
        Assert.Equal(2, result.Items.Count);
        Assert.Equal(StatusKind.New, result.Items[0].Kind);
        Assert.Equal(StatusKind.LayerModified, result.Items[1].Kind);
    }
}
