using System.Collections.Generic;
using CadGit.Core.Repo;
using CadGit.Core.Wt;
using Newtonsoft.Json.Linq;
using Xunit;

namespace CadGit.Core.Tests.Wt;

/// <summary>Test RevertService: đưa mục được chọn về trạng thái của HEAD.</summary>
public class RevertServiceTests : WtTestBase
{
    private static JObject LayerDoc()
    {
        return new JObject
        {
            ["A"] = new JObject { ["name"] = "A", ["props"] = new JObject { ["color"] = "aci:7", ["linetype"] = "continuous", ["lineweight"] = "default" } },
        };
    }

    private static string LineBlob(double x2)
    {
        return EntityConverter.ToBlob(new JObject
        {
            ["type"] = "Line",
            ["geom"] = new JObject { ["start"] = new JArray(1.0, 2.0, 0.0), ["end"] = new JArray(x2, 2.0, 0.0) },
            ["props"] = new JObject { ["color"] = "bylayer", ["linetype"] = "bylayer", ["lineweight"] = "bylayer" },
        }).Hash;
    }

    private (LocalRepo Repo, JsonWorkingTree Wt, StatusResult Status) Setup()
    {
        var repo = LocalRepo.Init(RepoPath(), ConfigWith("A"));
        var path = WtPath();
        var before = LineEntity("101", "A", Oid1, 5.0);
        WriteWtFile(path, LayerDoc(), new JArray(before), null);
        var wt = JsonWorkingTree.Open(path);
        var blob = PutBlob(repo, before);
        var head = repo.CreateCommit(
            Snap(LayersAB(), new KeyValuePair<string, SnapshotObject>(Oid1, new SnapshotObject("A", blob))),
            new List<string>(), Author(), "mot", Time1, "commit");
        wt.WriteSyncCommit(head);
        WriteWtFile(path, LayerDoc(), new JArray(LineEntity("101", "A", Oid1, 9.0)), head);
        wt = JsonWorkingTree.Open(path);
        var status = StatusService.Compute(repo, wt);
        return (repo, wt, status);
    }

    [Fact]
    public void RevertModified_ApXongSach()
    {
        var (repo, wt, status) = Setup();
        Assert.Single(status.Items);
        var ops = CadGit.Core.Wt.RevertService.Revert(repo, wt, status.Items, new List<string> { status.Items[0].Id });
        Assert.Single(ops);
        wt.ApplyOperations(ops);
        Assert.Empty(StatusService.Compute(repo, wt).Items);
    }

    [Fact]
    public void RevertNew_XoaEntity()
    {
        var repo = LocalRepo.Init(RepoPath(), ConfigWith("A"));
        var path = WtPath();
        WriteWtFile(path, LayerDoc(), new JArray(), null);
        var wt = JsonWorkingTree.Open(path);
        var head = repo.CreateCommit(Snap(LayersAB()), new List<string>(), Author(), "mot", Time1, "commit");
        wt.WriteSyncCommit(head);
        WriteWtFile(path, LayerDoc(), new JArray(LineEntity("101", "A", null, 5.0)), head);
        wt = JsonWorkingTree.Open(path);

        var status = StatusService.Compute(repo, wt);
        Assert.Single(status.Items);
        var ops = CadGit.Core.Wt.RevertService.Revert(repo, wt, status.Items, new List<string> { status.Items[0].Id });
        Assert.Single(ops);
        Assert.Equal(CadGit.Core.Wt.WtOperationKind.Delete, ops[0].Kind);
        wt.ApplyOperations(ops);
        Assert.Empty(StatusService.Compute(repo, wt).Items);
    }

    [Fact]
    public void RevertDeleted_TaoLai()
    {
        var repo = LocalRepo.Init(RepoPath(), ConfigWith("A"));
        var path = WtPath();
        var before = LineEntity("101", "A", Oid1, 5.0);
        WriteWtFile(path, LayerDoc(), new JArray(before), null);
        var wt = JsonWorkingTree.Open(path);
        var blob = PutBlob(repo, before);
        var head = repo.CreateCommit(
            Snap(LayersAB(), new KeyValuePair<string, SnapshotObject>(Oid1, new SnapshotObject("A", blob))),
            new List<string>(), Author(), "mot", Time1, "commit");
        wt.WriteSyncCommit(head);
        WriteWtFile(path, LayerDoc(), new JArray(), head);
        wt = JsonWorkingTree.Open(path);

        var status = StatusService.Compute(repo, wt);
        Assert.Single(status.Items);
        var ops = CadGit.Core.Wt.RevertService.Revert(repo, wt, status.Items, new List<string> { status.Items[0].Id });
        Assert.Single(ops);
        Assert.Equal(CadGit.Core.Wt.WtOperationKind.Create, ops[0].Kind);
        wt.ApplyOperations(ops);
        Assert.Empty(StatusService.Compute(repo, wt).Items);
    }

    [Fact]
    public void KhongChon_KhongOp()
    {
        var (repo, wt, status) = Setup();
        var ops = CadGit.Core.Wt.RevertService.Revert(repo, wt, status.Items, new List<string>());
        Assert.Empty(ops);
    }

    [Fact]
    public void MucUnsupported_DuocChon_BiTuChoi()
    {
        var repo = LocalRepo.Init(RepoPath(), ConfigWith("A"));
        var path = WtPath();
        WriteWtFile(path, LayerDoc(), new JArray(), null);
        var wt = JsonWorkingTree.Open(path);
        var head = repo.CreateCommit(Snap(LayersAB()), new List<string>(), Author(), "mot", Time1, "commit");
        wt.WriteSyncCommit(head);
        var hatch = new JObject
        {
            ["handle"] = "101",
            ["layer"] = "A",
            ["type"] = "Hatch",
            ["props"] = new JObject { ["color"] = "bylayer", ["linetype"] = "bylayer", ["lineweight"] = "bylayer" },
        };
        WriteWtFile(path, LayerDoc(), new JArray(hatch), head);
        wt = JsonWorkingTree.Open(path);

        var status = StatusService.Compute(repo, wt);
        Assert.Single(status.Items);
        var error = Assert.Throws<CoreException>(() =>
            CadGit.Core.Wt.RevertService.Revert(repo, wt, status.Items, new List<string> { status.Items[0].Id }));
        Assert.Equal(CoreErrorCode.InvalidSnapshot, error.Code);
    }
}
