using System.Linq;
using System.Net.Http;
using System.Threading.Tasks;
using CadGit.Core.Net;
using CadGit.Core.Sync;
using Newtonsoft.Json.Linq;
using Xunit;

namespace CadGit.E2E.Scenarios;

/// <summary>Kịch bản chủ sở hữu layer (P7-05, D48): chỉ cảnh báo, không bao giờ chặn.</summary>
[Collection("e2e")]
[Trait("Category", "E2E")]
public class LayerOwnerScenarios
{
    private readonly E2EFixture _fx;

    public LayerOwnerScenarios(E2EFixture fx)
    {
        _fx = fx;
    }

    /// <summary>
    /// S27: hai người, hai layer. B sửa layer của A rồi push được; commit có `foreignLayers`
    /// là layer của A. B sửa layer của mình thì không có cờ.
    /// </summary>
    [Fact]
    public async Task S27_SuaLayerCuaDoiKhac_PushDuoc_CoCo()
    {
        using var a = await _fx.CreateVirtualUserAsync("s27a", "s27");
        await a.CreateRepoAsync("s27");
        a.EnsureLayerTracked("HT_A");
        a.EnsureLayerTracked("TK_B");
        var layers = VirtualUser.LayerDoc("HT_A", "TK_B");
        a.WriteEntities(layers,
            VirtualUser.LineEntity("101", "HT_A", VirtualUser.Oid1, 5.0),
            VirtualUser.LineEntity("102", "TK_B", VirtualUser.Oid2, 6.0));
        await a.CommitAllAsync("goc");
        await a.PushAsync();

        using var b = await _fx.CreateVirtualUserAsync("s27b", "s27");
        await _fx.AdminCallAsync(HttpMethod.Put,
            $"repos/{a.Login}/s27/collaborators/{b.Login}", new { permission = "write" });
        await _fx.AdminCallAsync(HttpMethod.Put,
            $"repos/{a.Login}/s27/layer-owners/HT_A", new { owners = new[] { new { kind = "user", login = a.Login } } });
        await _fx.AdminCallAsync(HttpMethod.Put,
            $"repos/{a.Login}/s27/layer-owners/TK_B", new { owners = new[] { new { kind = "user", login = b.Login } } });
        await b.CloneAsync(a.Login, "s27");

        var cookieB = await _fx.LoginCookieAsync(b.Login, b.Password);

        // Kiểm trước (plugin/CLI dùng): layer nào trong số này không thuộc B.
        var service = new SyncService(new CadGitClient(_fx.Server, b.Token), NullSyncUi.Instance);
        var check = await service.CheckForeignLayersAsync(b.Repo, new[] { "HT_A", "TK_B" });
        Assert.Equal(new[] { "HT_A" }, check.Select(item => item.Layer).ToArray());

        // B sửa layer của mình: không có cờ.
        b.WriteEntities(layers,
            VirtualUser.LineEntity("101", "HT_A", VirtualUser.Oid1, 5.0),
            VirtualUser.LineEntity("102", "TK_B", VirtualUser.Oid2, 60.0));
        var own = await b.CommitAllAsync("sua layer cua minh");
        await b.PushAsync();
        Assert.Empty(await ForeignLayersOf(cookieB, a.Login, own));

        // B sửa layer của A: push vẫn được, commit có cờ cho layer của A.
        b.WriteEntities(layers,
            VirtualUser.LineEntity("101", "HT_A", VirtualUser.Oid1, 50.0),
            VirtualUser.LineEntity("102", "TK_B", VirtualUser.Oid2, 60.0));
        var foreign = await b.CommitAllAsync("sua layer cua doi khac");
        var pushed = await b.PushAsync();
        Assert.True(pushed.Pushed);
        Assert.Equal(new[] { "HT_A" }, await ForeignLayersOf(cookieB, a.Login, foreign));

        var refs = await _fx.AdminCallAsync(HttpMethod.Get, $"repos/{a.Login}/s27/git/refs");
        var main = refs["refs"]!.First(t => t["name"]!.ToString() == "refs/heads/main");
        Assert.Equal(foreign, main["commit"]!.ToString());
    }

    private async Task<string[]> ForeignLayersOf(string cookie, string owner, string hash)
    {
        var (status, body) = await _fx.UserCallAsync(cookie, HttpMethod.Get, $"repos/{owner}/s27/commits/{hash}");
        Assert.Equal(200, status);
        return ((JArray)JObject.Parse(body)["foreignLayers"]!).Select(token => token.ToString()).ToArray();
    }
}
