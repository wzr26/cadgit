using System.Collections.Generic;
using System.Linq;
using System.Net.Http;
using System.Threading.Tasks;
using CadGit.Core;
using CadGit.Core.Net;
using CadGit.Core.Sync;
using Newtonsoft.Json.Linq;
using Xunit;

namespace CadGit.E2E.Scenarios;

/// <summary>Nhóm cộng tác lõi S01–S08, S10, S11 (mỗi test một repo riêng).</summary>
[Collection("e2e")]
[Trait("Category", "E2E")]
public class CoreScenarios
{
    private readonly E2EFixture _fx;

    public CoreScenarios(E2EFixture fx)
    {
        _fx = fx;
    }

    private static string LineBlob(double x2)
    {
        return VirtualUser.LineEntity("x", "A", null, x2).ToString();
    }

    [Fact]
    public async Task S01_Clone_CoDungCayCuaA()
    {
        using var a = await _fx.CreateVirtualUserAsync("s01a", "s01");
        await a.CreateRepoAsync("s01");
        a.EnsureLayerTracked("A");
        a.WriteEntities(VirtualUser.LayerDoc(),
            VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 5.0),
            VirtualUser.LineEntity("102", "A", VirtualUser.Oid2, 6.0));
        await a.CommitAllAsync("goc");
        var pushed = await a.PushAsync();
        Assert.True(pushed.Pushed);

        using var b = await _fx.CreateVirtualUserAsync("s01b", "s01");
        // B khong co quyen tren repo private cua A: cap quyen doc truoc.
        await _fx.AdminCallAsync(System.Net.Http.HttpMethod.Put,
            $"repos/{a.Login}/s01/collaborators/{b.Login}", new { permission = "read" });
        await b.CloneAsync(a.Login, "s01");
        var snapA = a.Repo.LoadSnapshot(a.Repo.Refs.ReadHead().Hash!);
        var snapB = b.Repo.LoadSnapshot(b.Repo.Refs.ReadHead().Hash!);
        Assert.Equal(
            CadGit.Core.SnapshotValidator.ToJObject(snapA).ToString(Newtonsoft.Json.Formatting.None),
            CadGit.Core.SnapshotValidator.ToJObject(snapB).ToString(Newtonsoft.Json.Formatting.None));
    }

    [Fact]
    public async Task S02_SuaKhacNhau_Push409_PullTuGop()
    {
        using var a = await _fx.CreateVirtualUserAsync("s02a", "s02");
        await a.CreateRepoAsync("s02");
        a.EnsureLayerTracked("A");
        a.WriteEntities(VirtualUser.LayerDoc(),
            VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 5.0),
            VirtualUser.LineEntity("102", "A", VirtualUser.Oid2, 6.0));
        await a.CommitAllAsync("goc");
        await a.PushAsync();

        using var b = await _fx.CreateVirtualUserAsync("s02b", "s02");
        await _fx.AdminCallAsync(System.Net.Http.HttpMethod.Put,
            $"repos/{a.Login}/s02/collaborators/{b.Login}", new { permission = "write" });
        await b.CloneAsync(a.Login, "s02");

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
    public async Task S03_SuaCungObject_GiuCuaToi()
    {
        using var a = await _fx.CreateVirtualUserAsync("s03a", "s03");
        await a.CreateRepoAsync("s03");
        a.EnsureLayerTracked("A");
        a.WriteEntities(VirtualUser.LayerDoc(), VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 5.0));
        await a.CommitAllAsync("goc");
        await a.PushAsync();
        var headA0 = a.Repo.Refs.ReadHead().Hash!;

        using var b = await _fx.CreateVirtualUserAsync("s03b", "s03");
        await _fx.AdminCallAsync(System.Net.Http.HttpMethod.Put,
            $"repos/{a.Login}/s03/collaborators/{b.Login}", new { permission = "write" });
        await b.CloneAsync(a.Login, "s03");

        a.WriteEntities(VirtualUser.LayerDoc(), VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 50.0));
        await a.CommitAllAsync("sua A");
        var headA = (await a.PushAsync()).Head;

        b.WriteEntities(VirtualUser.LayerDoc(), VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 70.0));
        await b.CommitAllAsync("sua B");
        await Assert.ThrowsAsync<NonFastForwardException>(() => b.PushAsync());

        var pulled = await b.PullAsync();
        Assert.Equal(PullOutcome.Conflicts, pulled.Outcome);
        var resolved = await b.ResolveAsync(new Dictionary<string, ConflictChoice> { [VirtualUser.Oid1] = ConflictChoice.KeepOurs });
        Assert.Single(resolved.Objects);
        var merged = await b.FinishMergeAsync("gop");
        var parents = b.Repo.ReadCommit(merged).Parents;
        Assert.Equal(2, parents.Count);
        var log = b.Repo.Log(merged, null);
        Assert.Contains(headA, log);
        Assert.Contains(headA0, log);
    }

    [Fact]
    public async Task S04_XoaSua_BaoXungDot()
    {
        using var a = await _fx.CreateVirtualUserAsync("s04a", "s04");
        await a.CreateRepoAsync("s04");
        a.EnsureLayerTracked("A");
        a.WriteEntities(VirtualUser.LayerDoc(), VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 5.0));
        await a.CommitAllAsync("goc");
        await a.PushAsync();

        using var b = await _fx.CreateVirtualUserAsync("s04b", "s04");
        await _fx.AdminCallAsync(System.Net.Http.HttpMethod.Put,
            $"repos/{a.Login}/s04/collaborators/{b.Login}", new { permission = "write" });
        await b.CloneAsync(a.Login, "s04");

        a.WriteEntities(VirtualUser.LayerDoc());
        await a.CommitAllAsync("xoa");
        await a.PushAsync();

        b.WriteEntities(VirtualUser.LayerDoc(), VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 70.0));
        await b.CommitAllAsync("sua");
        await Assert.ThrowsAsync<NonFastForwardException>(() => b.PushAsync());

        var pulled = await b.PullAsync();
        Assert.Equal(PullOutcome.Conflicts, pulled.Outcome);
        Assert.Equal("edit-delete", pulled.Session!.Conflicts[0].Kind);
    }

    [Fact]
    public async Task S05_ThemKhacNhau_GopDuCaHai()
    {
        using var a = await _fx.CreateVirtualUserAsync("s05a", "s05");
        await a.CreateRepoAsync("s05");
        a.EnsureLayerTracked("A");
        a.WriteEntities(VirtualUser.LayerDoc(), VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 5.0));
        await a.CommitAllAsync("goc");
        await a.PushAsync();

        using var b = await _fx.CreateVirtualUserAsync("s05b", "s05");
        await _fx.AdminCallAsync(System.Net.Http.HttpMethod.Put,
            $"repos/{a.Login}/s05/collaborators/{b.Login}", new { permission = "write" });
        await b.CloneAsync(a.Login, "s05");

        a.WriteEntities(VirtualUser.LayerDoc(),
            VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 5.0),
            VirtualUser.LineEntity("103", "A", null, 9.0));
        await a.CommitAllAsync("them X");
        await a.PushAsync();

        b.WriteEntities(VirtualUser.LayerDoc(),
            VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 5.0),
            VirtualUser.LineEntity("104", "A", null, 8.0));
        await b.CommitAllAsync("them Y");
        await Assert.ThrowsAsync<NonFastForwardException>(() => b.PushAsync());

        var pulled = await b.PullAsync();
        Assert.Equal(PullOutcome.Merged, pulled.Outcome);
        Assert.Equal(3, b.Repo.LoadSnapshot(pulled.Head).Objects.Count);
    }

    [Fact]
    public async Task S07_HaiPushDongThoi_DungMotThang()
    {
        using var a = await _fx.CreateVirtualUserAsync("s07a", "s07");
        await a.CreateRepoAsync("s07");
        a.EnsureLayerTracked("A");
        a.WriteEntities(VirtualUser.LayerDoc(), VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 5.0));
        await a.CommitAllAsync("goc");
        await a.PushAsync();

        int conflicts = 0;
        for (int i = 0; i < 10; i++)
        {
            using var x = await _fx.CreateVirtualUserAsync("s07x", $"s07r{i}");
            using var y = await _fx.CreateVirtualUserAsync("s07y", $"s07r{i}");
            await _fx.AdminCallAsync(System.Net.Http.HttpMethod.Put,
                $"repos/{a.Login}/s07/collaborators/{x.Login}", new { permission = "write" });
            await _fx.AdminCallAsync(System.Net.Http.HttpMethod.Put,
                $"repos/{a.Login}/s07/collaborators/{y.Login}", new { permission = "write" });
            await x.CloneAsync(a.Login, "s07");
            await y.CloneAsync(a.Login, "s07");
            x.WriteEntities(VirtualUser.LayerDoc(), VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 50.0 + i));
            y.WriteEntities(VirtualUser.LayerDoc(), VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 70.0 + i));
            await x.CommitAllAsync($"sua X lan {i}");
            await y.CommitAllAsync($"sua Y lan {i}");
            var pushX = x.PushAsync();
            var pushY = y.PushAsync();
            int ok = 0;
            foreach (var task in new[] { pushX, pushY })
            {
                try
                {
                    await task;
                    ok++;
                }
                catch (NonFastForwardException)
                {
                    conflicts++;
                }
            }
            Assert.Equal(1, ok);
            // Dua nhanh ve trang thai moi nhat de lan sau bat dau tu HEAD chung.
            await a.PullAsync();
        }
        Assert.Equal(10, conflicts);
    }

    [Fact]
    public async Task S08_GuiLaiLo_KhongTrungKhongHong()
    {
        using var a = await _fx.CreateVirtualUserAsync("s08a", "s08");
        await a.CreateRepoAsync("s08");
        a.EnsureLayerTracked("A");
        a.WriteEntities(VirtualUser.LayerDoc(), VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 5.0));
        await a.CommitAllAsync("goc");
        var first = await a.PushAsync();
        Assert.True(first.Pushed);
        Assert.True(first.SentObjects > 0);
        var second = await a.PushAsync();
        Assert.False(second.Pushed);
        Assert.Equal(0, second.SentObjects);
    }

    [Fact]
    public async Task S10_DoiLayer_LichSuLienMach()
    {
        using var a = await _fx.CreateVirtualUserAsync("s10a", "s10");
        await a.CreateRepoAsync("s10");
        a.EnsureLayerTracked("A");
        a.EnsureLayerTracked("B");
        var layers = new Newtonsoft.Json.Linq.JObject
        {
            ["A"] = new Newtonsoft.Json.Linq.JObject { ["name"] = "A", ["props"] = new Newtonsoft.Json.Linq.JObject { ["color"] = "aci:7", ["linetype"] = "continuous", ["lineweight"] = "default" } },
            ["B"] = new Newtonsoft.Json.Linq.JObject { ["name"] = "B", ["props"] = new Newtonsoft.Json.Linq.JObject { ["color"] = "aci:3", ["linetype"] = "dashed", ["lineweight"] = "lw:25" } },
        };
        a.WriteEntities(layers, VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 5.0));
        await a.CommitAllAsync("goc");
        var oldSnapshot = a.Repo.LoadSnapshot(a.Repo.Refs.ReadHead().Hash!);
        var oldBlob = oldSnapshot.Objects[VirtualUser.Oid1].Blob;
        await a.PushAsync();

        a.WriteEntities(layers, VirtualUser.LineEntity("101", "B", VirtualUser.Oid1, 5.0));
        var status = a.Status();
        Assert.Single(status.Items);
        Assert.Equal(CadGit.Core.Wt.StatusKind.Moved, status.Items[0].Kind);
        await a.CommitAllAsync("doi layer");
        await a.PushAsync();

        using var c = await _fx.CreateVirtualUserAsync("s10c", "s10");
        await _fx.AdminCallAsync(System.Net.Http.HttpMethod.Put,
            $"repos/{a.Login}/s10/collaborators/{c.Login}", new { permission = "read" });
        await c.CloneAsync(a.Login, "s10");
        var snap = c.Repo.LoadSnapshot(c.Repo.Refs.ReadHead().Hash!);
        Assert.Equal("B", snap.Objects[VirtualUser.Oid1].Layer);
        Assert.Equal(oldBlob, snap.Objects[VirtualUser.Oid1].Blob);
    }

    [Fact]
    public async Task S21_PushNhanhMoi_KhongCoObjectMoi_CliExit0()
    {
        // P4-04b: nhánh mới trỏ vào commit đã có trên server. Trước khi sửa,
        // CLI sập KeyNotFoundException ở bước tính timings SAU khi ref đã đổi.
        using var a = await _fx.CreateVirtualUserAsync("s21a", "s21");
        await a.CreateRepoAsync("s21");
        a.EnsureLayerTracked("A");
        a.WriteEntities(VirtualUser.LayerDoc(), VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 5.0));
        await a.CommitAllAsync("goc");
        await a.PushAsync();
        var head = a.Repo.Refs.ReadHead().Hash!;

        var service = new SyncService(
            new CadGitClient(_fx.Server, a.Token), CadGit.Core.Sync.NullSyncUi.Instance);
        await service.BranchAsync(a.Repo, "thu-push-rong");
        await service.SwitchAsync(a.Repo, a.Wt, "thu-push-rong");

        var oldServer = System.Environment.GetEnvironmentVariable("CADGIT_SERVER");
        var oldToken = System.Environment.GetEnvironmentVariable("CADGIT_TOKEN");
        var oldHome = System.Environment.GetEnvironmentVariable("CADGIT_HOME");
        int code;
        string stderr;
        try
        {
            System.Environment.SetEnvironmentVariable("CADGIT_SERVER", _fx.Server);
            System.Environment.SetEnvironmentVariable("CADGIT_TOKEN", a.Token);
            System.Environment.SetEnvironmentVariable("CADGIT_HOME", a.WtPath + ".home");
            var stdout = new System.IO.StringWriter();
            var err = new System.IO.StringWriter();
            code = CadGit.Cli.CliApp.Run(
                new[] { "--wt", a.WtPath, "--repo", a.Repo.RepoDir, "push" }, stdout, err);
            stderr = err.ToString();
        }
        finally
        {
            System.Environment.SetEnvironmentVariable("CADGIT_SERVER", oldServer);
            System.Environment.SetEnvironmentVariable("CADGIT_TOKEN", oldToken);
            System.Environment.SetEnvironmentVariable("CADGIT_HOME", oldHome);
        }

        Assert.True(code == 0, "push phai exit 0, stderr: " + stderr);
        var refs = await _fx.AdminCallAsync(
            System.Net.Http.HttpMethod.Get, $"repos/{a.Login}/s21/git/refs");
        var branch = refs["refs"]!.First(token =>
            token["name"]!.ToString() == "refs/heads/thu-push-rong");
        Assert.Equal(head, branch["commit"]!.ToString());
    }

    [Fact]
    public async Task S11_NhanhMerge_HaiChaDungThuTu()
    {
        using var a = await _fx.CreateVirtualUserAsync("s11a", "s11");
        await a.CreateRepoAsync("s11");
        a.EnsureLayerTracked("A");
        a.WriteEntities(VirtualUser.LayerDoc(), VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 5.0));
        await a.CommitAllAsync("goc");
        await a.PushAsync();

        var service = new SyncService(
            new CadGitClient(_fx.Server, a.Token), CadGit.Core.Sync.NullSyncUi.Instance);
        await service.BranchAsync(a.Repo, "thiet-ke");
        await service.SwitchAsync(a.Repo, a.Wt, "thiet-ke");
        a.WriteEntities(VirtualUser.LayerDoc(), VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 50.0));
        await a.CommitAllAsync("sua tren nhanh");
        var branchHead = a.Repo.Refs.ReadHead().Hash!;
        await service.SwitchAsync(a.Repo, a.Wt, "main");
        a.WriteEntities(VirtualUser.LayerDoc(),
            VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 5.0),
            VirtualUser.LineEntity("102", "A", VirtualUser.Oid2, 6.0));
        await a.CommitAllAsync("sua tren main");
        var mainHead = a.Repo.Refs.ReadHead().Hash!;
        var result = await service.MergeAsync(a.Repo, a.Wt, "thiet-ke", a.AuthorForCalls);
        Assert.Equal(PullOutcome.Merged, result.Outcome);
        Assert.Equal(new List<string> { mainHead, branchHead }, a.Repo.ReadCommit(result.Head).Parents);
        await a.PushAsync();
    }

    /// <summary>P7-01 S22: PR khong xung dot thi merge duoc tren server.</summary>
    [Fact]
    public async Task S22_PullRequestKhongXungDot_MergeDuoc()
    {
        using var a = await _fx.CreateVirtualUserAsync("s22a", "s22");
        await a.CreateRepoAsync("s22");
        a.EnsureLayerTracked("A");
        a.WriteEntities(VirtualUser.LayerDoc(),
            VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 5.0));
        await a.CommitAllAsync("goc");
        await a.PushAsync();
        var baseHead = a.Repo.Refs.ReadHead().Hash!;

        var service = new SyncService(new CadGitClient(_fx.Server, a.Token), NullSyncUi.Instance);
        await service.BranchAsync(a.Repo, "tinh-nang");
        await service.SwitchAsync(a.Repo, a.Wt, "tinh-nang");
        a.WriteEntities(VirtualUser.LayerDoc(),
            VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 5.0),
            VirtualUser.LineEntity("102", "A", VirtualUser.Oid2, 7.0));
        await a.CommitAllAsync("them object moi");
        await a.PushAsync();

        var cookie = await _fx.LoginCookieAsync(a.Login, a.Password);
        var (openStatus, openBody) = await _fx.UserCallAsync(cookie, HttpMethod.Post,
            $"repos/{a.Login}/s22/pulls",
            new { title = "PR khong xung dot", head = "tinh-nang", @base = "main" });
        Assert.Equal(201, openStatus);
        var number = (int)JObject.Parse(openBody)["number"]!;

        var (mergeStatus, mergeBody) = await _fx.UserCallAsync(cookie, HttpMethod.Post,
            $"repos/{a.Login}/s22/pulls/{number}/merge", null);
        Assert.Equal(200, mergeStatus);
        var merged = JObject.Parse(mergeBody);
        Assert.Equal("merged", (string)merged["state"]!);
        var mergeCommit = (string)merged["mergeCommit"]!;
        Assert.False(string.IsNullOrEmpty(mergeCommit));

        var refs = await _fx.AdminCallAsync(HttpMethod.Get, $"repos/{a.Login}/s22/git/refs");
        var main = refs["refs"]!.First(t => t["name"]!.ToString() == "refs/heads/main");
        Assert.Equal(mergeCommit, main["commit"]!.ToString());
        Assert.NotEqual(baseHead, main["commit"]!.ToString());
    }

    /// <summary>P7-01 S23: PR xung dot bi tu choi voi 409 merge_conflict.</summary>
    [Fact]
    public async Task S23_PullRequestXungDot_BiTuChoi()
    {
        using var a = await _fx.CreateVirtualUserAsync("s23a", "s23");
        await a.CreateRepoAsync("s23");
        a.EnsureLayerTracked("A");
        a.WriteEntities(VirtualUser.LayerDoc(),
            VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 5.0));
        await a.CommitAllAsync("goc");
        await a.PushAsync();

        using var b = await _fx.CreateVirtualUserAsync("s23b", "s23");
        await _fx.AdminCallAsync(HttpMethod.Put,
            $"repos/{a.Login}/s23/collaborators/{b.Login}", new { permission = "write" });
        await b.CloneAsync(a.Login, "s23");

        var service = new SyncService(new CadGitClient(_fx.Server, b.Token), NullSyncUi.Instance);
        await service.BranchAsync(b.Repo, "xung-dot");
        await service.SwitchAsync(b.Repo, b.Wt, "xung-dot");
        b.WriteEntities(VirtualUser.LayerDoc(),
            VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 70.0));
        await b.CommitAllAsync("sua tren nhanh");
        await b.PushAsync();

        a.WriteEntities(VirtualUser.LayerDoc(),
            VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 90.0));
        await a.CommitAllAsync("sua tren main");
        await a.PushAsync();

        var cookie = await _fx.LoginCookieAsync(b.Login, b.Password);
        var (openStatus, openBody) = await _fx.UserCallAsync(cookie, HttpMethod.Post,
            $"repos/{a.Login}/s23/pulls",
            new { title = "PR xung dot", head = "xung-dot", @base = "main" });
        Assert.Equal(201, openStatus);
        var number = (int)JObject.Parse(openBody)["number"]!;

        var (detailStatus, detailBody) = await _fx.UserCallAsync(cookie, HttpMethod.Get,
            $"repos/{a.Login}/s23/pulls/{number}");
        Assert.Equal(200, detailStatus);
        Assert.False((bool)JObject.Parse(detailBody)["mergeable"]!);

        var (mergeStatus, mergeBody) = await _fx.UserCallAsync(cookie, HttpMethod.Post,
            $"repos/{a.Login}/s23/pulls/{number}/merge", null);
        Assert.Equal(409, mergeStatus);
        var error = JObject.Parse(mergeBody)["error"]!;
        Assert.Equal("merge_conflict", (string)error["code"]!);
        var conflicts = (JArray)error["details"]!["conflicts"]!;
        Assert.Contains(conflicts, c => (string)c["oid"]! == VirtualUser.Oid1);

        var (afterStatus, afterBody) = await _fx.UserCallAsync(cookie, HttpMethod.Get,
            $"repos/{a.Login}/s23/pulls/{number}");
        Assert.Equal(200, afterStatus);
        Assert.Equal("open", (string)JObject.Parse(afterBody)["state"]!);
    }
}
