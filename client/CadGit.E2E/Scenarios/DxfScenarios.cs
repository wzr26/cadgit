using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using CadGit.Core;
using CadGit.Core.Net;
using CadGit.Core.Sync;
using CadGit.Core.Wt;
using Xunit;

namespace CadGit.E2E.Scenarios;

/// <summary>
/// 5 kịch bản e2e chạy trên DXF thật (nhãn E2E-Dxf, task P4-02 bước 6):
/// S01, S02, S03, S09, S10. Mỗi test một repo riêng, không dùng chung trạng thái.
/// </summary>
[Collection("e2e")]
[Trait("Category", "E2E-Dxf")]
public class DxfScenarios
{
    private readonly E2EFixture _fx;

    public DxfScenarios(E2EFixture fx)
    {
        _fx = fx;
    }

    [Fact]
    public async Task D01_Clone_CoDungCayCuaA()
    {
        using var a = await _fx.CreateVirtualUserAsync("d01a", "dxf01", "dxf");
        await a.CreateRepoAsync("d01");
        a.EnsureLayerTracked("A");
        a.WriteEntities(VirtualUser.LayerDoc(),
            VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 5.0),
            VirtualUser.LineEntity("102", "A", VirtualUser.Oid2, 6.0));
        await a.CommitAllAsync("goc");
        Assert.True((await a.PushAsync()).Pushed);

        using var b = await _fx.CreateVirtualUserAsync("d01b", "dxf01", "dxf");
        await _fx.AdminCallAsync(System.Net.Http.HttpMethod.Put,
            $"repos/{a.Login}/d01/collaborators/{b.Login}", new { permission = "read" });
        await b.CloneAsync(a.Login, "d01");
        var snapA = a.Repo.LoadSnapshot(a.Repo.Refs.ReadHead().Hash!);
        var snapB = b.Repo.LoadSnapshot(b.Repo.Refs.ReadHead().Hash!);
        Assert.Equal(
            CadGit.Core.SnapshotValidator.ToJObject(snapA).ToString(Newtonsoft.Json.Formatting.None),
            CadGit.Core.SnapshotValidator.ToJObject(snapB).ToString(Newtonsoft.Json.Formatting.None));
        Assert.Equal(2, snapB.Objects.Count);
    }

    [Fact]
    public async Task D02_SuaKhacNhau_Push409_PullTuGop()
    {
        using var a = await _fx.CreateVirtualUserAsync("d02a", "dxf02", "dxf");
        await a.CreateRepoAsync("d02");
        a.EnsureLayerTracked("A");
        a.WriteEntities(VirtualUser.LayerDoc(),
            VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 5.0),
            VirtualUser.LineEntity("102", "A", VirtualUser.Oid2, 6.0));
        await a.CommitAllAsync("goc");
        await a.PushAsync();

        using var b = await _fx.CreateVirtualUserAsync("d02b", "dxf02", "dxf");
        await _fx.AdminCallAsync(System.Net.Http.HttpMethod.Put,
            $"repos/{a.Login}/d02/collaborators/{b.Login}", new { permission = "write" });
        await b.CloneAsync(a.Login, "d02");

        a.WriteEntities(VirtualUser.LayerDoc(),
            VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 50.0),
            VirtualUser.LineEntity("102", "A", VirtualUser.Oid2, 6.0));
        await a.CommitAllAsync("sua 1");
        await a.PushAsync();

        b.WriteEntities(VirtualUser.LayerDoc(),
            VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 5.0),
            VirtualUser.LineEntity("102", "A", VirtualUser.Oid2, 60.0));
        await b.CommitAllAsync("sua 2");
        await Assert.ThrowsAsync<NonFastForwardException>(() => b.PushAsync());

        var pulled = await b.PullAsync();
        Assert.Equal(PullOutcome.Merged, pulled.Outcome);
        Assert.True((await b.PushAsync()).Pushed);
        var snap = b.Repo.LoadSnapshot(b.Repo.Refs.ReadHead().Hash!);
        Assert.Equal(2, snap.Objects.Count);
    }

    [Fact]
    public async Task D03_SuaCungObject_GiuCuaToi()
    {
        using var a = await _fx.CreateVirtualUserAsync("d03a", "dxf03", "dxf");
        await a.CreateRepoAsync("d03");
        a.EnsureLayerTracked("A");
        a.WriteEntities(VirtualUser.LayerDoc(), VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 5.0));
        await a.CommitAllAsync("goc");
        await a.PushAsync();

        using var b = await _fx.CreateVirtualUserAsync("d03b", "dxf03", "dxf");
        await _fx.AdminCallAsync(System.Net.Http.HttpMethod.Put,
            $"repos/{a.Login}/d03/collaborators/{b.Login}", new { permission = "write" });
        await b.CloneAsync(a.Login, "d03");

        a.WriteEntities(VirtualUser.LayerDoc(), VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 50.0));
        await a.CommitAllAsync("sua A");
        await a.PushAsync();

        b.WriteEntities(VirtualUser.LayerDoc(), VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 70.0));
        await b.CommitAllAsync("sua B");
        await Assert.ThrowsAsync<NonFastForwardException>(() => b.PushAsync());

        var pulled = await b.PullAsync();
        Assert.Equal(PullOutcome.Conflicts, pulled.Outcome);
        var resolved = await b.ResolveAsync(new Dictionary<string, ConflictChoice> { [VirtualUser.Oid1] = ConflictChoice.KeepOurs });
        Assert.Single(resolved.Objects);
        var merged = await b.FinishMergeAsync("gop");
        Assert.Equal(2, b.Repo.ReadCommit(merged).Parents.Count);
        Assert.True((await b.PushAsync()).Pushed);
    }

    [Fact]
    public async Task D09_Copy_ThanhObjectMoi()
    {
        using var a = await _fx.CreateVirtualUserAsync("d09a", "dxf09", "dxf");
        await a.CreateRepoAsync("d09");
        a.EnsureLayerTracked("A");
        a.WriteEntities(VirtualUser.LayerDoc(), VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 5.0));
        await a.CommitAllAsync("goc");
        await a.PushAsync();

        // COPY: thêm entity cùng oid (handle do netDxf tự gán, khác nhau).
        // Không có index khớp nên giữ handle nhỏ nhất + cảnh báo; bản copy thành New.
        a.WriteEntities(VirtualUser.LayerDoc(),
            VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 5.0),
            VirtualUser.LineEntity("102", "A", VirtualUser.Oid1, 9.0));
        var status = a.Status();
        Assert.Single(status.Items);
        Assert.Equal(StatusKind.New, status.Items[0].Kind);
        Assert.NotEmpty(status.Warnings);
        await a.CommitAllAsync("copy");
        var snap = a.Repo.LoadSnapshot(a.Repo.Refs.ReadHead().Hash!);
        Assert.Equal(2, snap.Objects.Count);
        Assert.True(snap.Objects.ContainsKey(VirtualUser.Oid1));
        await a.PushAsync();

        using var b = await _fx.CreateVirtualUserAsync("d09b", "dxf09", "dxf");
        await _fx.AdminCallAsync(System.Net.Http.HttpMethod.Put,
            $"repos/{a.Login}/d09/collaborators/{b.Login}", new { permission = "read" });
        await b.CloneAsync(a.Login, "d09");
        Assert.Equal(2, b.Repo.LoadSnapshot(b.Repo.Refs.ReadHead().Hash!).Objects.Count);
    }

    [Fact]
    public async Task D10_DoiLayer_LichSuLienMach()
    {
        using var a = await _fx.CreateVirtualUserAsync("d10a", "dxf10", "dxf");
        await a.CreateRepoAsync("d10");
        a.EnsureLayerTracked("A");
        a.EnsureLayerTracked("B");
        var layers = new Newtonsoft.Json.Linq.JObject
        {
            ["A"] = new Newtonsoft.Json.Linq.JObject { ["name"] = "A", ["props"] = new Newtonsoft.Json.Linq.JObject { ["color"] = "aci:7", ["linetype"] = "continuous", ["lineweight"] = "default" } },
            ["B"] = new Newtonsoft.Json.Linq.JObject { ["name"] = "B", ["props"] = new Newtonsoft.Json.Linq.JObject { ["color"] = "aci:3", ["linetype"] = "dashed", ["lineweight"] = "lw:25" } },
        };
        a.WriteEntities(layers, VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 5.0));
        await a.CommitAllAsync("goc");
        var oldBlob = a.Repo.LoadSnapshot(a.Repo.Refs.ReadHead().Hash!).Objects[VirtualUser.Oid1].Blob;
        await a.PushAsync();

        a.WriteEntities(layers, VirtualUser.LineEntity("101", "B", VirtualUser.Oid1, 5.0));
        var moved = a.Status();
        Assert.Single(moved.Items);
        Assert.Equal(StatusKind.Moved, moved.Items[0].Kind);
        await a.CommitAllAsync("doi layer");
        await a.PushAsync();

        using var b = await _fx.CreateVirtualUserAsync("d10b", "dxf10", "dxf");
        await _fx.AdminCallAsync(System.Net.Http.HttpMethod.Put,
            $"repos/{a.Login}/d10/collaborators/{b.Login}", new { permission = "read" });
        await b.CloneAsync(a.Login, "d10");
        var snap = b.Repo.LoadSnapshot(b.Repo.Refs.ReadHead().Hash!);
        Assert.Equal("B", snap.Objects[VirtualUser.Oid1].Layer);
        Assert.Equal(oldBlob, snap.Objects[VirtualUser.Oid1].Blob);
    }
}
