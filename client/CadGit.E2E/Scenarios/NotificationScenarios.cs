using System.Linq;
using System.Net.Http;
using System.Threading.Tasks;
using CadGit.Core.Net;
using CadGit.Core.Sync;
using Newtonsoft.Json.Linq;
using Xunit;

namespace CadGit.E2E.Scenarios;

/// <summary>P7-04 S25: bình luận PR và thông báo đến đúng người.</summary>
[Collection("e2e")]
[Trait("Category", "E2E")]
public class NotificationScenarios
{
    private readonly E2EFixture _fx;

    public NotificationScenarios(E2EFixture fx)
    {
        _fx = fx;
    }

    private async Task<JObject> NotificationsAsync(string cookie)
    {
        var (status, body) = await _fx.UserCallAsync(cookie, HttpMethod.Get, "notifications");
        Assert.Equal(200, status);
        return JObject.Parse(body);
    }

    [Fact]
    public async Task S25_ThongBaoDenDungNguoi_VaKhongRoRiNguoiNgoai()
    {
        using var a = await _fx.CreateVirtualUserAsync("s25a", "s25");
        await a.CreateRepoAsync("s25");
        a.EnsureLayerTracked("A");
        a.WriteEntities(VirtualUser.LayerDoc(),
            VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 5.0));
        await a.CommitAllAsync("goc");
        await a.PushAsync();

        using var b = await _fx.CreateVirtualUserAsync("s25b", "s25");
        using var c = await _fx.CreateVirtualUserAsync("s25c", "s25");
        await _fx.AdminCallAsync(HttpMethod.Put,
            $"repos/{a.Login}/s25/collaborators/{b.Login}", new { permission = "write" });
        await b.CloneAsync(a.Login, "s25");

        var cookieA = await _fx.LoginCookieAsync(a.Login, a.Password);
        var cookieB = await _fx.LoginCookieAsync(b.Login, b.Password);
        var cookieC = await _fx.LoginCookieAsync(c.Login, c.Password);

        // A push vao nhanh mac dinh: B (Write, theo doi mac dinh) nhan; A va C khong.
        a.WriteEntities(VirtualUser.LayerDoc(),
            VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 5.0),
            VirtualUser.LineEntity("102", "A", VirtualUser.Oid2, 6.0));
        await a.CommitAllAsync("them object");
        await a.PushAsync();
        var bAfterPush = await NotificationsAsync(cookieB);
        var push = ((JArray)bAfterPush["items"]!).Single(t => (string)t["kind"]! == "push");
        Assert.Equal(a.Login, (string)push["actor"]!["login"]!);
        Assert.Equal("main", (string)push["data"]!["branch"]!);
        Assert.Empty((JArray)(await NotificationsAsync(cookieA))["items"]!);
        Assert.Empty((JArray)(await NotificationsAsync(cookieC))["items"]!);

        // B mo PR; A nhan pull_open.
        var service = new SyncService(new CadGitClient(_fx.Server, b.Token), NullSyncUi.Instance);
        await b.PullAsync();
        await service.BranchAsync(b.Repo, "tinh-nang");
        await service.SwitchAsync(b.Repo, b.Wt, "tinh-nang");
        b.WriteEntities(VirtualUser.LayerDoc(),
            VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 5.0),
            VirtualUser.LineEntity("102", "A", VirtualUser.Oid2, 6.0),
            VirtualUser.LineEntity("103", "A", "cf2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f", 7.0));
        await b.CommitAllAsync("them nua");
        await b.PushAsync();
        var (openStatus, openBody) = await _fx.UserCallAsync(cookieB, HttpMethod.Post,
            $"repos/{a.Login}/s25/pulls",
            new { title = "PR thong bao", head = "tinh-nang", @base = "main" });
        Assert.Equal(201, openStatus);
        var number = (int)JObject.Parse(openBody)["number"]!;
        var aItems = (JArray)(await NotificationsAsync(cookieA))["items"]!;
        Assert.Contains(aItems, t => (string)t["kind"]! == "pull_open" && (int)t["data"]!["number"]! == number);

        // B binh luan gan object; A nhan pull_comment, B khong tu nhan.
        var (commentStatus, _) = await _fx.UserCallAsync(cookieB, HttpMethod.Post,
            $"repos/{a.Login}/s25/pulls/{number}/comments",
            new { body = "Xem lai object nay <script>x</script>", oid = VirtualUser.Oid2 });
        Assert.Equal(201, commentStatus);
        aItems = (JArray)(await NotificationsAsync(cookieA))["items"]!;
        Assert.Contains(aItems, t => (string)t["kind"]! == "pull_comment"
            && (string)t["data"]!["oid"]! == VirtualUser.Oid2);
        var bItems = (JArray)(await NotificationsAsync(cookieB))["items"]!;
        Assert.DoesNotContain(bItems, t => (string)t["kind"]! == "pull_comment");

        // A tra loi; B (tac gia PR) nhan.
        var (replyStatus, _) = await _fx.UserCallAsync(cookieA, HttpMethod.Post,
            $"repos/{a.Login}/s25/pulls/{number}/comments", new { body = "Da xem" });
        Assert.Equal(201, replyStatus);
        bItems = (JArray)(await NotificationsAsync(cookieB))["items"]!;
        Assert.Contains(bItems, t => (string)t["kind"]! == "pull_comment");

        // Nguoi ngoai: khong co thong bao, khong doc duoc binh luan cua kho private.
        Assert.Empty((JArray)(await NotificationsAsync(cookieC))["items"]!);
        var (outsiderStatus, _) = await _fx.UserCallAsync(cookieC, HttpMethod.Get,
            $"repos/{a.Login}/s25/pulls/{number}/comments");
        Assert.Equal(404, outsiderStatus);

        // Danh dau da doc.
        var (readStatus, readBody) = await _fx.UserCallAsync(cookieA, HttpMethod.Post,
            "notifications/read", new { all = true });
        Assert.Equal(200, readStatus);
        Assert.Equal(0, (int)JObject.Parse(readBody)["unreadCount"]!);
    }
}
