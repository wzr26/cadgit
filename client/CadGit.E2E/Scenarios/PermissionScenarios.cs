using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Threading.Tasks;
using CadGit.Core;
using CadGit.Core.Net;
using CadGit.Core.Repo;
using CadGit.Core.Sync;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using Xunit;

namespace CadGit.E2E.Scenarios;

/// <summary>Kịch bản phân quyền và chống giả mạo S12, S13, S16–S19.</summary>
[Collection("e2e")]
[Trait("Category", "E2E")]
public class PermissionScenarios
{
    private readonly E2EFixture _fx;

    public PermissionScenarios(E2EFixture fx)
    {
        _fx = fx;
    }

    [Fact]
    public async Task S12_ChiCoQuyenDoc_PushBi403()
    {
        using var a = await _fx.CreateVirtualUserAsync("s12a", "s12");
        await a.CreateRepoAsync("s12");
        a.EnsureLayerTracked("A");
        a.WriteEntities(VirtualUser.LayerDoc(), VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 5.0));
        await a.CommitAllAsync("goc");
        await a.PushAsync();

        using var b = await _fx.CreateVirtualUserAsync("s12b", "s12");
        await _fx.AdminCallAsync(HttpMethod.Put,
            $"repos/{a.Login}/s12/collaborators/{b.Login}", new { permission = "read" });
        await b.CloneAsync(a.Login, "s12");

        b.WriteEntities(VirtualUser.LayerDoc(), VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 50.0));
        await b.CommitAllAsync("sua");
        var ex = await Assert.ThrowsAsync<CadGitApiException>(() => b.PushAsync());
        Assert.Equal(403, ex.Status);
    }

    [Fact]
    public async Task S13_AuthorGia_Bi422()
    {
        using var a = await _fx.CreateVirtualUserAsync("s13a", "s13");
        await a.CreateRepoAsync("s13");
        a.EnsureLayerTracked("A");
        a.WriteEntities(VirtualUser.LayerDoc(), VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 5.0));
        var head = await a.CommitAllAsync("goc");
        await a.PushAsync();

        // Dung object tay, bo qua SyncService: commit co author.id gia.
        // Server kiem tra ngay khi upload (422 bad_object author_mismatch).
        var tree = a.Repo.ReadCommit(head).Tree;
        var fake = LocalRepo_BuildCommit(tree, new List<string> { head }, 999001, "ke-gia-mao", "commit gia");
        using var client = new CadGitClient(_fx.Server, a.Token);
        var ex = await Assert.ThrowsAsync<CadGitApiException>(() =>
            client.PutObjectsAsync(a.Login, "s13", new List<WireObject>
            {
                new WireObject { Hash = fake.Key, Kind = "commit", Body = fake.Value },
            }));
        Assert.Equal(422, ex.Status);
        Assert.Equal("bad_object", ex.Code);
        Assert.Equal("author_mismatch", (string)ex.Details!["reason"]!);
    }

    private static KeyValuePair<string, string> LocalRepo_BuildCommit(
        string tree, List<string> parents, long authorId, string authorName, string message)
    {
        return CadGit.Core.Repo.LocalRepo.BuildCommitObject(
            tree, parents, new CommitAuthor(authorId, authorName), message, VirtualUser.Time1);
    }

    [Fact]
    public async Task S16_TeamWrite_PushDuoc_RoiTeam_PushBiChan()
    {
        using var owner = await _fx.CreateVirtualUserAsync("s16o", "s16");
        var ownerCookie = await _fx.LoginCookieAsync(owner.Login, owner.Password);
        using var http0 = new HttpClient { BaseAddress = new System.Uri(_fx.Server.TrimEnd('/') + "/api/v1/") };
        async Task<JToken> CreateOrg(string orgLogin)
        {
            using var req = new HttpRequestMessage(HttpMethod.Post, "orgs");
            req.Headers.Add("Cookie", ownerCookie);
            req.Content = new StringContent(JsonConvert.SerializeObject(new { login = orgLogin }), System.Text.Encoding.UTF8, "application/json");
            using var res = await http0.SendAsync(req);
            var text = await res.Content.ReadAsStringAsync();
            if (!res.IsSuccessStatusCode)
                throw new System.InvalidOperationException($"tao org that bai ({(int)res.StatusCode}): {text}");
            return JToken.Parse(text);
        }
        var org = await CreateOrg($"org{owner.Login}");
        string orgLogin = (string)org["login"]!;
        using var member = await _fx.CreateVirtualUserAsync("s16m", "s16");
        await _fx.AdminCallAsync(HttpMethod.Put, $"orgs/{orgLogin}/members/{member.Login}", new { role = "member" });
        var team = await _fx.AdminCallAsync(HttpMethod.Post, $"orgs/{orgLogin}/teams", new { name = "Team Viet" });
        string slug = (string)team["slug"]!;
        // Repo to chuc do owner tao.
        var repoCookie = ownerCookie;
        using var http = new HttpClient { BaseAddress = new System.Uri(_fx.Server.TrimEnd('/') + "/api/v1/") };
        async Task<JToken> Call(HttpMethod method, string path, object? body, string cookie)
        {
            using var req = new HttpRequestMessage(method, path);
            req.Headers.Add("Cookie", cookie);
            if (body != null)
                req.Content = new StringContent(JsonConvert.SerializeObject(body), System.Text.Encoding.UTF8, "application/json");
            using var res = await http.SendAsync(req);
            var text = await res.Content.ReadAsStringAsync();
            if (!res.IsSuccessStatusCode)
                throw new System.InvalidOperationException($"{method} {path} -> {(int)res.StatusCode}: {text}");
            return text.Length == 0 ? JValue.CreateNull() : JToken.Parse(text);
        }
        await Call(HttpMethod.Post, $"orgs/{orgLogin}/repos", new { name = "s16", units = "m", visibility = "private" }, repoCookie);
        await Call(HttpMethod.Put, $"orgs/{orgLogin}/teams/{slug}/repos/{orgLogin}/s16", new { permission = "write" }, repoCookie);
        await Call(HttpMethod.Put, $"orgs/{orgLogin}/teams/{slug}/members/{member.Login}", null, repoCookie);

        // Owner nap commit dau tien truc tiep (repo rong khong clone duoc).
        owner.Repo.Config.Remote = new CadGit.Core.Repo.RemoteConfig { Url = _fx.Server, Owner = orgLogin, Repo = "s16" };
        owner.Repo.SaveConfig();
        owner.EnsureLayerTracked("A");
        owner.WriteEntities(VirtualUser.LayerDoc(), VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 5.0));
        await owner.CommitAllAsync("khoi tao");
        await owner.PushAsync();

        await member.CloneAsync(orgLogin, "s16");
        member.EnsureLayerTracked("A");
        member.WriteEntities(VirtualUser.LayerDoc(),
            VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 5.0),
            VirtualUser.LineEntity("102", "A", VirtualUser.Oid2, 6.0));
        await member.CommitAllAsync("them");
        Assert.True((await member.PushAsync()).Pushed);

        // Roi team: push lai bi chan.
        await _fx.AdminCallAsync(HttpMethod.Delete, $"orgs/{orgLogin}/teams/{slug}/members/{member.Login}");
        member.WriteEntities(VirtualUser.LayerDoc(), VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 60.0));
        await member.CommitAllAsync("sua sau khi roi");
        var ex = await Assert.ThrowsAsync<CadGitApiException>(() => member.PushAsync());
        Assert.True(ex.Status == 403 || ex.Status == 404, $"ma {ex.Status} khong dung");
    }

    [Fact]
    public async Task S17_CollaboratorRead_CloneFetchDuoc_Push403_KhongThayRepoKhac()
    {
        using var a = await _fx.CreateVirtualUserAsync("s17a", "s17");
        await a.CreateRepoAsync("s17a-repo");
        await a.CreateRepoAsync("s17b-rieng");
        a.SetRemote(a.Login, "s17a-repo");
        a.EnsureLayerTracked("A");
        a.WriteEntities(VirtualUser.LayerDoc(), VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 5.0));
        await a.CommitAllAsync("goc");
        await a.PushAsync();

        using var b = await _fx.CreateVirtualUserAsync("s17b", "s17");
        await _fx.AdminCallAsync(HttpMethod.Put,
            $"repos/{a.Login}/s17a-repo/collaborators/{b.Login}", new { permission = "read" });
        await b.CloneAsync(a.Login, "s17a-repo");

        b.WriteEntities(VirtualUser.LayerDoc(), VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 50.0));
        await b.CommitAllAsync("sua");
        var ex = await Assert.ThrowsAsync<CadGitApiException>(() => b.PushAsync());
        Assert.Equal(403, ex.Status);

        // Repo khac cua A: B khong thay (404).
        var cookie = await _fx.LoginCookieAsync(b.Login, b.Password);
        var (status, _) = await _fx.UserCallAsync(cookie, HttpMethod.Get, $"repos/{a.Login}/s17b-rieng");
        Assert.Equal(404, status);
    }

    [Fact]
    public async Task S18_PrivateAnDanh404_PublicDocDuoc_PushBiChan()
    {
        using var a = await _fx.CreateVirtualUserAsync("s18a", "s18");
        await a.CreateRepoAsync("s18");
        a.EnsureLayerTracked("A");
        a.WriteEntities(VirtualUser.LayerDoc(), VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 5.0));
        await a.CommitAllAsync("goc");
        await a.PushAsync();

        Assert.Equal(404, await _fx.AnonymousGetStatusAsync($"repos/{a.Login}/s18"));
        Assert.Equal(404, await _fx.AnonymousGetStatusAsync($"repos/{a.Login}/s18/branches"));
        using var raw = new HttpClient { BaseAddress = new System.Uri(_fx.Server.TrimEnd('/') + "/api/v1/") };
        using var fetch = await raw.PostAsync($"repos/{a.Login}/s18/git/fetch",
            new StringContent("{\"want\":[],\"have\":[]}", System.Text.Encoding.UTF8, "application/json"));
        Assert.Equal(HttpStatusCode.NotFound, fetch.StatusCode);

        // Repo public: an danh doc duoc; nguoi da dang nhap khong quyen van doc duoc nhung push bi 403.
        // (Noi dung khoi tao khac repo private de co commit moi.)
        await a.CreateRepoAsync("s18-pub", "public");
        a.EnsureLayerTracked("A");
        a.WriteEntities(VirtualUser.LayerDoc(), VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 6.0));
        await a.CommitAllAsync("khoi tao public");
        await a.PushAsync();
        Assert.Equal(200, await _fx.AnonymousGetStatusAsync($"repos/{a.Login}/s18-pub"));
        using var b = await _fx.CreateVirtualUserAsync("s18b", "s18");
        await b.CloneAsync(a.Login, "s18-pub");
        b.WriteEntities(VirtualUser.LayerDoc(), VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 50.0));
        await b.CommitAllAsync("sua public");
        var denied = await Assert.ThrowsAsync<CadGitApiException>(() => b.PushAsync());
        Assert.Equal(403, denied.Status);
    }

    [Fact]
    public async Task S19_SiteAdminPushDuoc_CoTenTrongEvents()
    {
        using var owner = await _fx.CreateVirtualUserAsync("s19o", "s19");
        var ownerCookie0 = await _fx.LoginCookieAsync(owner.Login, owner.Password);
        using var http0 = new HttpClient { BaseAddress = new System.Uri(_fx.Server.TrimEnd('/') + "/api/v1/") };
        JToken org;
        using (var req = new HttpRequestMessage(HttpMethod.Post, "orgs"))
        {
            req.Headers.Add("Cookie", ownerCookie0);
            req.Content = new StringContent(JsonConvert.SerializeObject(new { login = $"org{owner.Login}" }), System.Text.Encoding.UTF8, "application/json");
            using var res = await http0.SendAsync(req);
            var text = await res.Content.ReadAsStringAsync();
            if (!res.IsSuccessStatusCode)
                throw new System.InvalidOperationException($"tao org that bai ({(int)res.StatusCode}): {text}");
            org = JToken.Parse(text);
        }
        string orgLogin = (string)org["login"]!;
        var ownerCookie = ownerCookie0;
        using var http = new HttpClient { BaseAddress = new System.Uri(_fx.Server.TrimEnd('/') + "/api/v1/") };
        async Task<JToken> Call(HttpMethod method, string path, object? body, string cookie)
        {
            using var req = new HttpRequestMessage(method, path);
            req.Headers.Add("Cookie", cookie);
            if (body != null)
                req.Content = new StringContent(JsonConvert.SerializeObject(body), System.Text.Encoding.UTF8, "application/json");
            using var res = await http.SendAsync(req);
            var text = await res.Content.ReadAsStringAsync();
            if (!res.IsSuccessStatusCode)
                throw new System.InvalidOperationException($"{method} {path} -> {(int)res.StatusCode}: {text}");
            return text.Length == 0 ? JValue.CreateNull() : JToken.Parse(text);
        }
        await Call(HttpMethod.Post, $"orgs/{orgLogin}/repos", new { name = "s19", units = "m", visibility = "private" }, ownerCookie);

        // Owner nap commit dau tien truc tiep (repo rong khong clone duoc).
        owner.Repo.Config.Remote = new CadGit.Core.Repo.RemoteConfig { Url = _fx.Server, Owner = orgLogin, Repo = "s19" };
        owner.Repo.SaveConfig();
        owner.EnsureLayerTracked("A");
        owner.WriteEntities(VirtualUser.LayerDoc(), VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 1.0));
        await owner.CommitAllAsync("khoi tao");
        await owner.PushAsync();

        // Site admin khong co quyen gi trong to chuc van push duoc.
        var adminPassword = System.Environment.GetEnvironmentVariable("CADGIT_E2E_ADMIN_PASSWORD")!;
        var adminToken = await _fx.CreateTokenAsync(_fx.AdminLogin, adminPassword, "e2e-s19");
        var adminId = await _fx.GetUserIdAsync(adminToken);
        using var admin = new VirtualUser(_fx.Server, adminId, _fx.AdminLogin, adminPassword, adminToken, "s19admin");
        await admin.CloneAsync(orgLogin, "s19");
        admin.EnsureLayerTracked("A");
        admin.WriteEntities(VirtualUser.LayerDoc(), VirtualUser.LineEntity("101", "A", VirtualUser.Oid1, 5.0));
        await admin.CommitAllAsync("admin sua");
        Assert.True((await admin.PushAsync()).Pushed);

        var events = await Call(HttpMethod.Get, $"repos/{orgLogin}/s19/events", null, ownerCookie);
        var found = events.Any(e => (string?)e["type"] == "push");
        Assert.True(found);
    }
}
