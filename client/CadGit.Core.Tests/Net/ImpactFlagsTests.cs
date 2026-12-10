using System.Collections.Generic;
using System.Net;
using System.Threading.Tasks;
using CadGit.Core.Net;
using Newtonsoft.Json.Linq;
using Xunit;

namespace CadGit.Core.Tests.Net;

/// <summary>P7-07: cờ "cần xem lại" cho CG_PULL (handler giả, không cần server).</summary>
public class ImpactFlagsTests
{
    private const string Body =
        "{\"total\":3,\"flags\":[" +
        "{\"id\":1,\"targetOid\":\"a\",\"targetLayer\":\"THIET_KE_CUA\",\"sourceOid\":\"s1\",\"sourceCommit\":\"c1\",\"state\":\"open\"}," +
        "{\"id\":2,\"targetOid\":\"b\",\"targetLayer\":\"THIET_KE_DEN\",\"sourceOid\":\"s1\",\"sourceCommit\":\"c1\",\"state\":\"open\"}," +
        "{\"id\":3,\"targetOid\":\"c\",\"targetLayer\":\"THIET_KE_CUA\",\"sourceOid\":\"s2\",\"sourceCommit\":\"c2\",\"state\":\"resolved\"}]}";

    [Fact]
    public async Task GetImpactFlags_GoiDungDuongDan_VaDocDuocDanhSach()
    {
        var handler = new FakeHandler();
        handler.EnqueueJson(HttpStatusCode.OK, JObject.Parse(Body));
        using var client = new CadGitClient("http://x", "token", handler);
        var list = await client.GetImpactFlagsAsync("mo-than-a", "du-an");
        Assert.Equal(3, list.Total);
        Assert.Equal(3, list.Flags.Count);
        Assert.Equal("THIET_KE_CUA", list.Flags[0].TargetLayer);
        Assert.Equal("http://x/api/v1/repos/mo-than-a/du-an/impact-flags?state=open&limit=5000", handler.Requests[0].RequestUri!.ToString());
    }

    [Fact]
    public async Task CountTracked_ChiDemCoDangMo_ThuocLayerDangTheoDoi_KhongPhanBietHoaThuong()
    {
        var handler = new FakeHandler();
        handler.EnqueueJson(HttpStatusCode.OK, JObject.Parse(Body));
        using var client = new CadGitClient("http://x", "token", handler);
        var list = await client.GetImpactFlagsAsync("o", "r");
        Assert.Equal(1, ImpactSummary.CountTracked(list.Flags, new[] { "thiet_ke_cua", "HIEN_TRANG_TUONG" }));
        Assert.Equal(2, ImpactSummary.CountTracked(list.Flags, new[] { "THIET_KE_CUA", "THIET_KE_DEN" }));
        Assert.Equal(0, ImpactSummary.CountTracked(list.Flags, new string[0]));
        Assert.Equal(0, ImpactSummary.CountTracked(new List<ImpactFlagInfo>(), new[] { "A" }));
    }

    [Fact]
    public void Describe_RongKhiKhongCo_CoDuongDanWebKhiCo()
    {
        Assert.Equal(string.Empty, ImpactSummary.Describe(0, "http://x", "o", "r"));
        string text = ImpactSummary.Describe(2, "http://x/", "mo-than-a", "du-an");
        Assert.Contains("2 object cần xem lại", text);
        Assert.Contains("http://x/mo-than-a/du-an", text);
        Assert.Contains("Cần xem lại", text);
    }
}
