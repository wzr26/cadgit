using System.Linq;
using System.Net.Http;
using System.Threading.Tasks;
using Newtonsoft.Json.Linq;
using Xunit;

namespace CadGit.E2E.Scenarios;

/// <summary>Kịch bản theo dõi layer (P7-06, D48): một lần đổi nhánh mặc định là một thông báo.</summary>
[Collection("e2e")]
[Trait("Category", "E2E")]
public class LayerWatchScenarios
{
    private const string OidA = "df2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f";
    private const string OidB = "ef2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f";

    private readonly E2EFixture _fx;

    public LayerWatchScenarios(E2EFixture fx)
    {
        _fx = fx;
    }

    private async Task<JArray> LayerNotesAsync(string cookie, string kind)
    {
        var (status, body) = await _fx.UserCallAsync(cookie, HttpMethod.Get, "notifications");
        Assert.Equal(200, status);
        return new JArray(((JArray)JObject.Parse(body)["items"]!).Where(t => (string)t["kind"]! == kind));
    }

    /// <summary>
    /// S28: B theo dõi `HIEN_TRANG_*`. A push một lần, đổi 3 object của layer đó và 1 object layer
    /// khác. B nhận đúng một thông báo `layer_watch` với số đếm đúng (3 sửa, không tính layer khác);
    /// A (người gây ra) không nhận.
    /// </summary>
    [Fact]
    public async Task S28_TheoDoiLayer_MotPushLaMotThongBao_SoDemDung()
    {
        using var a = await _fx.CreateVirtualUserAsync("s28a", "s28");
        await a.CreateRepoAsync("s28");
        a.EnsureLayerTracked("HIEN_TRANG_A");
        a.EnsureLayerTracked("TK_B");
        var layers = VirtualUser.LayerDoc("HIEN_TRANG_A", "TK_B");
        JObject[] Drawing(double x2) => new[]
        {
            VirtualUser.LineEntity("101", "HIEN_TRANG_A", VirtualUser.Oid1, x2),
            VirtualUser.LineEntity("102", "HIEN_TRANG_A", OidA, x2),
            VirtualUser.LineEntity("103", "HIEN_TRANG_A", OidB, x2),
            VirtualUser.LineEntity("104", "TK_B", VirtualUser.Oid2, x2),
        };
        a.WriteEntities(layers, Drawing(5.0));
        var baseCommit = await a.CommitAllAsync("goc");
        await a.PushAsync();

        using var b = await _fx.CreateVirtualUserAsync("s28b", "s28");
        await _fx.AdminCallAsync(HttpMethod.Put,
            $"repos/{a.Login}/s28/collaborators/{b.Login}", new { permission = "write" });
        var cookieA = await _fx.LoginCookieAsync(a.Login, a.Password);
        var cookieB = await _fx.LoginCookieAsync(b.Login, b.Password);

        var (putB, _) = await _fx.UserCallAsync(cookieB, HttpMethod.Put,
            $"repos/{a.Login}/s28/layer-subscriptions/HIEN_TRANG_*");
        Assert.Equal(200, putB);
        var (putA, _) = await _fx.UserCallAsync(cookieA, HttpMethod.Put,
            $"repos/{a.Login}/s28/layer-subscriptions/HIEN_TRANG_*");
        Assert.Equal(200, putA);

        a.WriteEntities(layers, Drawing(50.0));
        var changed = await a.CommitAllAsync("doi 3 object hien trang va 1 object thiet ke");
        var pushed = await a.PushAsync();
        Assert.True(pushed.Pushed);

        var notes = await LayerNotesAsync(cookieB, "layer_watch");
        var note = Assert.Single(notes);
        Assert.Equal(a.Login, (string)note["actor"]!["login"]!);
        Assert.Equal(baseCommit, (string)note["data"]!["from"]!);
        Assert.Equal(changed, (string)note["data"]!["to"]!);
        Assert.Equal(3, (int)note["data"]!["totals"]!["modified"]!);
        Assert.Equal(0, (int)note["data"]!["totals"]!["added"]!);
        Assert.Equal(0, (int)note["data"]!["totals"]!["removed"]!);
        var layerList = (JArray)note["data"]!["layers"]!;
        var only = Assert.Single(layerList);
        Assert.Equal("HIEN_TRANG_A", (string)only["layer"]!);
        Assert.Equal(3, (int)only["modified"]!);

        Assert.Empty(await LayerNotesAsync(cookieA, "layer_watch"));
    }
}
