using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using CadGit.Core.Sync;
using CadGit.Core.Wt;
using Newtonsoft.Json.Linq;
using Xunit;

namespace CadGit.E2E.Scenarios;

/// <summary>Kịch bản working tree S06, S09, S14, S15, S20.</summary>
[Collection("e2e")]
[Trait("Category", "E2E")]
public class WorkingTreeScenarios
{
    private readonly E2EFixture _fx;

    public WorkingTreeScenarios(E2EFixture fx)
    {
        _fx = fx;
    }

    [Fact]
    public async Task S06_ChiTick1Trong3()
    {
        using var a = await _fx.CreateVirtualUserAsync("s06a", "s06");
        await a.CreateRepoAsync("s06");
        a.EnsureLayerTracked("A");
        a.WriteEntities(VirtualUser.LayerDoc(),
            VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 5.0));
        await a.CommitAllAsync("goc");
        await a.PushAsync();

        a.WriteEntities(VirtualUser.LayerDoc(),
            VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 50.0),
            VirtualUser.LineEntity("102", "A", null, 6.0),
            VirtualUser.LineEntity("103", "A", null, 7.0));
        var status = a.Status();
        Assert.Equal(3, status.Items.Count);
        var ticked = status.Items.First(i => i.Oid == VirtualUser.Oid1 && i.Kind == StatusKind.Modified).Id;
        var service = new SyncService(
            new CadGit.Core.Net.CadGitClient(_fx.Server, a.Token), NullSyncUi.Instance);
        var hash = await service.CommitAsync(a.Repo, a.Wt, new List<string> { ticked }, "chi mot", a.AuthorForCalls);
        var snap = a.Repo.LoadSnapshot(hash);
        Assert.Single(snap.Objects);
        var rest = a.Status();
        Assert.Equal(2, rest.Items.Count);
        await a.PushAsync();
    }

    [Fact]
    public async Task S09_Copy_ThanhObjectMoi()
    {
        using var a = await _fx.CreateVirtualUserAsync("s09a", "s09");
        await a.CreateRepoAsync("s09");
        a.EnsureLayerTracked("A");
        a.WriteEntities(VirtualUser.LayerDoc(), VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 5.0));
        await a.CommitAllAsync("goc");
        await a.PushAsync();

        a.WriteEntities(VirtualUser.LayerDoc(),
            VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 5.0),
            VirtualUser.LineEntity("102", "A", VirtualUser.Oid1, 9.0));
        var status = a.Status();
        var copy = status.Items.FirstOrDefault(i => i.Handle == "102");
        Assert.NotNull(copy);
        Assert.Equal(StatusKind.New, copy!.Kind);
        await a.CommitAllAsync("copy");
        var snap = a.Repo.LoadSnapshot(a.Repo.Refs.ReadHead().Hash!);
        Assert.Equal(2, snap.Objects.Count);
        Assert.True(snap.Objects.ContainsKey(VirtualUser.Oid1));
        await a.PushAsync();

        using var b = await _fx.CreateVirtualUserAsync("s09b", "s09");
        await _fx.AdminCallAsync(System.Net.Http.HttpMethod.Put,
            $"repos/{a.Login}/s09/collaborators/{b.Login}", new { permission = "read" });
        await b.CloneAsync(a.Login, "s09");
        Assert.Equal(2, b.Repo.LoadSnapshot(b.Repo.Refs.ReadHead().Hash!).Objects.Count);
    }

    [Fact]
    public async Task S14_LenhSync_PhatHienLech()
    {
        using var a = await _fx.CreateVirtualUserAsync("s14a", "s14");
        await a.CreateRepoAsync("s14");
        a.EnsureLayerTracked("A");
        a.WriteEntities(VirtualUser.LayerDoc(), VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 5.0));
        await a.CommitAllAsync("goc");
        await a.PushAsync();

        a.WriteEntities(VirtualUser.LayerDoc(), VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 50.0));
        await a.CommitAllAsync("sua");
        await a.PushAsync();
        var head = a.Repo.Refs.ReadHead().Hash!;

        // Gia lap UNDO: dua diem dong bo ban ve ve commit cu trong khi sync.json o moi.
        var doc = JObject.Parse(System.IO.File.ReadAllText(a.WtPath));
        var parent = a.Repo.ReadCommit(head).Parents[0];
        doc["syncCommit"] = parent;
        System.IO.File.WriteAllText(a.WtPath, doc.ToString(Newtonsoft.Json.Formatting.None) + "\n");
        a.ReloadWt();

        var ex = Assert.Throws<CadGit.Core.CoreException>(() => a.Status());
        Assert.Equal(CadGit.Core.CoreErrorCode.SyncMismatch, ex.Code);
        var service = new SyncService(
            new CadGit.Core.Net.CadGitClient(_fx.Server, a.Token), NullSyncUi.Instance);
        var ex2 = await Assert.ThrowsAsync<CadGit.Core.CoreException>(() =>
            service.CommitAsync(a.Repo, a.Wt, null, "khong duoc", a.AuthorForCalls));
        Assert.Equal(CadGit.Core.CoreErrorCode.SyncMismatch, ex2.Code);
    }

    [Fact]
    public async Task S15_ChonLocTheoLayer()
    {
        using var a = await _fx.CreateVirtualUserAsync("s15a", "s15");
        await a.CreateRepoAsync("s15");
        a.EnsureLayerTracked("A");
        a.EnsureLayerTracked("B");
        var layers = new JObject
        {
            ["A"] = new JObject { ["name"] = "A", ["props"] = new JObject { ["color"] = "aci:7", ["linetype"] = "continuous", ["lineweight"] = "default" } },
            ["B"] = new JObject { ["name"] = "B", ["props"] = new JObject { ["color"] = "aci:3", ["linetype"] = "dashed", ["lineweight"] = "lw:25" } },
        };
        a.WriteEntities(layers,
            VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 5.0),
            VirtualUser.LineEntity("102", "B", VirtualUser.Oid2, 6.0));
        await a.CommitAllAsync("goc");
        var oldBlob2 = a.Repo.LoadSnapshot(a.Repo.Refs.ReadHead().Hash!).Objects[VirtualUser.Oid2].Blob;
        await a.PushAsync();

        a.WriteEntities(layers, VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 50.0));
        var status = a.Status();
        Assert.Equal(2, status.Items.Count);
        var suaA = status.Items.FirstOrDefault(i => i.Oid == VirtualUser.Oid1);
        Assert.NotNull(suaA);
        var service = new SyncService(
            new CadGit.Core.Net.CadGitClient(_fx.Server, a.Token), NullSyncUi.Instance);
        var hash = await service.CommitAsync(a.Repo, a.Wt, new List<string> { suaA!.Id }, "chi sua A", a.AuthorForCalls);
        var snap = a.Repo.LoadSnapshot(hash);
        // Oid chua tick (bi xoa) van giu trong snapshot; chi Oid1 doi blob.
        Assert.Equal(oldBlob2, snap.Objects[VirtualUser.Oid2].Blob);
        Assert.NotEqual(
            a.Repo.LoadSnapshot(a.Repo.ReadCommit(hash).Parents[0]).Objects[VirtualUser.Oid1].Blob,
            snap.Objects[VirtualUser.Oid1].Blob);
        var rest = a.Status();
        Assert.Single(rest.Items);
        Assert.Equal(StatusKind.Deleted, rest.Items[0].Kind);
        await a.PushAsync();
    }

    [Fact]
    public async Task S20_DoiLayerVaSuaHinh_KhongXungDot()
    {
        using var a = await _fx.CreateVirtualUserAsync("s20a", "s20");
        await a.CreateRepoAsync("s20");
        a.EnsureLayerTracked("A");
        a.EnsureLayerTracked("B");
        var layers = new JObject
        {
            ["A"] = new JObject { ["name"] = "A", ["props"] = new JObject { ["color"] = "aci:7", ["linetype"] = "continuous", ["lineweight"] = "default" } },
            ["B"] = new JObject { ["name"] = "B", ["props"] = new JObject { ["color"] = "aci:3", ["linetype"] = "dashed", ["lineweight"] = "lw:25" } },
        };
        a.WriteEntities(layers, VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 5.0));
        await a.CommitAllAsync("goc");
        await a.PushAsync();

        using var b = await _fx.CreateVirtualUserAsync("s20b", "s20");
        await _fx.AdminCallAsync(System.Net.Http.HttpMethod.Put,
            $"repos/{a.Login}/s20/collaborators/{b.Login}", new { permission = "write" });
        await b.CloneAsync(a.Login, "s20");

        a.WriteEntities(layers, VirtualUser.LineEntity("101", "B", VirtualUser.Oid1, 5.0));
        await a.CommitAllAsync("doi layer");
        await a.PushAsync();

        b.WriteEntities(layers, VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 70.0));
        await b.CommitAllAsync("sua hinh");
        await Assert.ThrowsAsync<CadGit.Core.Net.NonFastForwardException>(() => b.PushAsync());

        var pulled = await b.PullAsync();
        Assert.Equal(PullOutcome.Merged, pulled.Outcome);
        var snap = b.Repo.LoadSnapshot(pulled.Head);
        Assert.Equal("B", snap.Objects[VirtualUser.Oid1].Layer);
    }
}
