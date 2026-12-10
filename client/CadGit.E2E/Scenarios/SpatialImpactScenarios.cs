using System.Linq;
using System.Net.Http;
using System.Threading.Tasks;
using Newtonsoft.Json.Linq;
using Xunit;

namespace CadGit.E2E.Scenarios;

/// <summary>Kịch bản S26: cảnh báo ảnh hưởng theo không gian (P7-07). Bản vẽ dựng sẵn (fixture).</summary>
[Collection("e2e")]
[Trait("Category", "E2E")]
public class SpatialImpactScenarios
{
    private const string OidWall = VirtualUser.Oid1;
    private const string OidDoorNear = VirtualUser.Oid2;
    private const string OidDoorFar = "cf2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f";

    private readonly E2EFixture _fx;

    public SpatialImpactScenarios(E2EFixture fx)
    {
        _fx = fx;
    }

    private static JObject Seg(string handle, string layer, string oid, double x1, double y1, double x2, double y2)
    {
        return new JObject
        {
            ["handle"] = handle,
            ["layer"] = layer,
            ["type"] = "Line",
            ["geom"] = new JObject { ["start"] = new JArray(x1, y1, 0.0), ["end"] = new JArray(x2, y2, 0.0) },
            ["props"] = new JObject { ["color"] = "bylayer", ["linetype"] = "bylayer", ["lineweight"] = "bylayer" },
            ["xdata"] = new JObject { ["oid"] = oid },
        };
    }

    private async Task<JArray> FlagsAsync(string cookie, string owner, string repo, string state)
    {
        var (status, body) = await _fx.UserCallAsync(cookie, HttpMethod.Get, $"repos/{owner}/{repo}/impact-flags?state={state}");
        Assert.Equal(200, status);
        return (JArray)JObject.Parse(body)["flags"]!;
    }

    [Fact]
    public async Task S26_NguonDoi_CoCuaB_BSuaDichThanhDaXem()
    {
        using var a = await _fx.CreateVirtualUserAsync("s26a", "s26");
        using var b = await _fx.CreateVirtualUserAsync("s26b", "s26");
        await a.CreateRepoAsync("s26");
        a.EnsureLayerTracked("HIEN_TRANG_TUONG");
        a.EnsureLayerTracked("THIET_KE_CUA");
        var layers = VirtualUser.LayerDoc("HIEN_TRANG_TUONG", "THIET_KE_CUA");
        string cookieA = await _fx.LoginCookieAsync(a.Login, a.Password);
        string cookieB = await _fx.LoginCookieAsync(b.Login, b.Password);

        // Admin của kho cấu hình quy tắc; đơn vị bản vẽ là mét.
        var (ruleStatus, ruleBody) = await _fx.UserCallAsync(cookieA, HttpMethod.Post, $"repos/{a.Login}/s26/impact-rules",
            new { sourcePattern = "HIEN_TRANG_*", targetPattern = "THIET_KE_*", distance = 2 });
        Assert.True(ruleStatus == 201, ruleBody);

        // Tường thăm dò, một cửa sát tường (trong d = 2) và một cửa ở xa.
        a.WriteEntities(layers,
            Seg("101", "HIEN_TRANG_TUONG", OidWall, 0, 0, 10, 0),
            Seg("102", "THIET_KE_CUA", OidDoorNear, 4, 0.5, 5, 0.5),
            Seg("103", "THIET_KE_CUA", OidDoorFar, 50, 50, 51, 50));
        await a.CommitAllAsync("goc");
        await a.PushAsync();

        await _fx.AdminCallAsync(HttpMethod.Put, $"repos/{a.Login}/s26/collaborators/{b.Login}", new { permission = "write" });
        await b.CloneAsync(a.Login, "s26");
        b.SetRemote(a.Login, "s26");
        b.EnsureLayerTracked("HIEN_TRANG_TUONG");
        b.EnsureLayerTracked("THIET_KE_CUA");
        Assert.Empty(await FlagsAsync(cookieB, a.Login, "s26", "open"));

        // A: thăm dò dịch tường 30 cm.
        a.WriteEntities(layers,
            Seg("101", "HIEN_TRANG_TUONG", OidWall, 0, 0.3, 10, 0.3),
            Seg("102", "THIET_KE_CUA", OidDoorNear, 4, 0.5, 5, 0.5),
            Seg("103", "THIET_KE_CUA", OidDoorFar, 50, 50, 51, 50));
        string sourceCommit = await a.CommitAllAsync("tuong dich 30 cm");
        await a.PushAsync();

        // B thấy cờ qua API: cửa gần có cờ, cửa xa không.
        var open = await FlagsAsync(cookieB, a.Login, "s26", "open");
        Assert.Single(open);
        Assert.Equal(OidDoorNear, (string)open[0]["targetOid"]!);
        Assert.Equal(OidWall, (string)open[0]["sourceOid"]!);
        Assert.Equal(sourceCommit, (string)open[0]["sourceCommit"]!);
        Assert.Equal("open", (string)open[0]["state"]!);
        Assert.Equal(0.2, (double)open[0]["distance"]!, 6);
        Assert.DoesNotContain(open, flag => (string)flag["targetOid"]! == OidDoorFar);

        // B kéo về, sửa cửa gần rồi push: cờ thành "đã xem".
        var pulled = await b.PullAsync();
        Assert.Equal(CadGit.Core.Sync.PullOutcome.FastForward, pulled.Outcome);
        b.WriteEntities(layers,
            Seg("101", "HIEN_TRANG_TUONG", OidWall, 0, 0.3, 10, 0.3),
            Seg("102", "THIET_KE_CUA", OidDoorNear, 4, 1.0, 5, 1.0),
            Seg("103", "THIET_KE_CUA", OidDoorFar, 50, 50, 51, 50));
        string fixCommit = await b.CommitAllAsync("sua cua theo tuong moi");
        await b.PushAsync();

        Assert.Empty(await FlagsAsync(cookieA, a.Login, "s26", "open"));
        var resolved = await FlagsAsync(cookieA, a.Login, "s26", "resolved");
        Assert.Single(resolved);
        Assert.Equal("resolved", (string)resolved[0]["state"]!);
        Assert.Equal(fixCommit, (string)resolved[0]["resolvedCommit"]!);
        Assert.Equal(JTokenType.Null, resolved[0]["resolvedBy"]!.Type);
    }
}
