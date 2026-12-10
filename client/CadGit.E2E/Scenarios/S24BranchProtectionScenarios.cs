using System;
using System.Linq;
using System.Net.Http;
using System.Threading.Tasks;
using CadGit.Core.Net;
using CadGit.Core.Sync;
using Newtonsoft.Json.Linq;
using Xunit;

namespace CadGit.E2E.Scenarios;

/// <summary>P7-03 (S24): nhánh được bảo vệ chỉ nhận thay đổi qua pull request.</summary>
[Collection("e2e")]
[Trait("Category", "E2E")]
public class S24BranchProtectionScenarios
{
    private readonly E2EFixture _fx;

    public S24BranchProtectionScenarios(E2EFixture fx)
    {
        _fx = fx;
    }

    [Fact]
    public async Task S24_NhanhBaoVe_PushTrucTiepBi403_MergeQuaPrDuoc()
    {
        using var a = await _fx.CreateVirtualUserAsync("s24a", "s24");
        await a.CreateRepoAsync("s24");
        a.EnsureLayerTracked("A");
        a.WriteEntities(VirtualUser.LayerDoc(),
            VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 5.0));
        await a.CommitAllAsync("goc");
        await a.PushAsync();
        var mainHead = a.Repo.Refs.ReadHead().Hash!;

        using var b = await _fx.CreateVirtualUserAsync("s24b", "s24");
        await _fx.AdminCallAsync(HttpMethod.Put,
            $"repos/{a.Login}/s24/collaborators/{b.Login}", new { permission = "write" });
        await b.CloneAsync(a.Login, "s24");

        // Admin đặt quy tắc: main chỉ nhận thay đổi qua pull request.
        var cookieA = await _fx.LoginCookieAsync(a.Login, a.Password);
        var (ruleStatus, _) = await _fx.UserCallAsync(cookieA, HttpMethod.Put,
            $"repos/{a.Login}/s24/branch-protection/{Uri.EscapeDataString("main")}",
            new { requirePullRequest = true, requiredApprovals = 0 });
        Assert.Equal(200, ruleStatus);

        // Write (B) push thẳng vào main: 403 protected_branch.
        b.WriteEntities(VirtualUser.LayerDoc(),
            VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 70.0));
        await b.CommitAllAsync("sua truc tiep len main");
        var direct = await Assert.ThrowsAsync<CadGitApiException>(() => b.PushAsync());
        Assert.Equal(403, direct.Status);

        // Xóa nhánh bảo vệ qua API cũng bị 403.
        var (delStatus, delBody) = await _fx.UserCallAsync(cookieA, HttpMethod.Post,
            $"repos/{a.Login}/s24/git/refs/update",
            new { @ref = "refs/heads/main", old = mainHead, @new = (string?)null });
        Assert.Equal(403, delStatus);
        Assert.Equal("protected_branch", (string)JObject.Parse(delBody)["error"]!["code"]!);

        // B đưa thay đổi qua nhánh riêng, mở PR, merge: thành công.
        var service = new SyncService(new CadGitClient(_fx.Server, b.Token), NullSyncUi.Instance);
        await service.BranchAsync(b.Repo, "tinh-nang-s24");
        await service.SwitchAsync(b.Repo, b.Wt, "tinh-nang-s24");
        await b.PushAsync();

        var cookieB = await _fx.LoginCookieAsync(b.Login, b.Password);
        var (openStatus, openBody) = await _fx.UserCallAsync(cookieB, HttpMethod.Post,
            $"repos/{a.Login}/s24/pulls",
            new { title = "qua pull request", head = "tinh-nang-s24", @base = "main" });
        Assert.Equal(201, openStatus);
        var number = (int)JObject.Parse(openBody)["number"]!;

        var (mergeStatus, mergeBody) = await _fx.UserCallAsync(cookieB, HttpMethod.Post,
            $"repos/{a.Login}/s24/pulls/{number}/merge", null);
        Assert.Equal(200, mergeStatus);
        var mergeCommit = (string)JObject.Parse(mergeBody)["mergeCommit"]!;

        var refs = await _fx.AdminCallAsync(HttpMethod.Get, $"repos/{a.Login}/s24/git/refs");
        var main = refs["refs"]!.First(t => t["name"]!.ToString() == "refs/heads/main");
        Assert.Equal(mergeCommit, main["commit"]!.ToString());
    }
}
