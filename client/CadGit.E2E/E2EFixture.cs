using System;
using System.Collections.Generic;
using System.Net.Http;
using System.Text;
using System.Threading.Tasks;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using Xunit;

namespace CadGit.E2E;

/// <summary>
/// Fixture dùng chung cho E2E: server thật do `scripts/e2e.ps1` dựng sẵn
/// (DB `cadgit_e2e`, cổng riêng, `SESSION_SECRET` ngẫu nhiên mỗi lần).
/// Container test không có Node nên không tự khởi động server được;
/// fixture chỉ kiểm tra biến môi trường và cung cấp API quản trị.
/// </summary>
public sealed class E2EFixture : IAsyncLifetime
{
    public string Server { get; }
    public string AdminLogin { get; }
    private readonly string _adminPassword;
    private readonly HttpClient _http;

    public E2EFixture()
    {
        Server = Environment.GetEnvironmentVariable("CADGIT_E2E_SERVER")
            ?? throw new InvalidOperationException("Thieu CADGIT_E2E_SERVER (chay qua scripts/e2e.ps1)");
        AdminLogin = Environment.GetEnvironmentVariable("CADGIT_E2E_ADMIN") ?? "e2eadmin";
        _adminPassword = Environment.GetEnvironmentVariable("CADGIT_E2E_ADMIN_PASSWORD")
            ?? throw new InvalidOperationException("Thieu CADGIT_E2E_ADMIN_PASSWORD (chay qua scripts/e2e.ps1)");
        _http = new HttpClient(new HttpClientHandler { UseCookies = false }) { BaseAddress = new Uri(Server.TrimEnd('/') + "/api/v1/") };
    }

    public Task InitializeAsync() => Task.CompletedTask;

    public Task DisposeAsync()
    {
        _http.Dispose();
        return Task.CompletedTask;
    }

    private static string Json(object value) => JsonConvert.SerializeObject(value);

    /// <summary>Đăng nhập, trả về cookie phiên (`cadgit_session=...`).</summary>
    public async Task<string> LoginCookieAsync(string login, string password)
    {
        using var response = await _http.PostAsync("auth/login",
            new StringContent(Json(new { username = login, password }), Encoding.UTF8, "application/json"));
        var text = await response.Content.ReadAsStringAsync();
        if (!response.IsSuccessStatusCode)
            throw new InvalidOperationException($"login {login} that bai ({(int)response.StatusCode}): {text}");
        if (!response.Headers.TryGetValues("Set-Cookie", out var cookies))
            throw new InvalidOperationException("login khong tra Set-Cookie");
        foreach (var cookie in cookies)
        {
            var semi = cookie.IndexOf(';');
            var pair = semi < 0 ? cookie : cookie.Substring(0, semi);
            if (pair.StartsWith("cadgit_session=", StringComparison.Ordinal))
                return pair;
        }
        throw new InvalidOperationException("login khong tra cadgit_session");
    }

    public async Task<string> AdminCookieAsync() => await LoginCookieAsync(AdminLogin, _adminPassword);

    private static void AddCookie(HttpRequestMessage request, string cookie)
    {
        request.Headers.Add("Cookie", cookie);
    }

    /// <summary>Tạo người dùng bằng API quản trị (site admin). Mật khẩu ≥ 10 ký tự.</summary>
    public async Task<UserRef> CreateUserAsync(string login, string password, string email)
    {
        var cookie = await AdminCookieAsync();
        using var request = new HttpRequestMessage(HttpMethod.Post, "admin/users");
        AddCookie(request, cookie);
        request.Content = new StringContent(Json(new { login, password, email }), Encoding.UTF8, "application/json");
        using var response = await _http.SendAsync(request);
        var text = await response.Content.ReadAsStringAsync();
        if (!response.IsSuccessStatusCode)
            throw new InvalidOperationException($"tao user {login} that bai ({(int)response.StatusCode}): {text}");
        var body = JObject.Parse(text);
        return new UserRef((long)body["id"]!, (string)body["login"]!);
    }

    /// <summary>Tạo access token cho người dùng (đăng nhập lấy cookie rồi gọi /me/tokens).</summary>
    public async Task<string> CreateTokenAsync(string login, string password, string name)
    {
        var cookie = await LoginCookieAsync(login, password);
        using var request = new HttpRequestMessage(HttpMethod.Post, "me/tokens");
        AddCookie(request, cookie);
        request.Content = new StringContent(Json(new { name }), Encoding.UTF8, "application/json");
        using var response = await _http.SendAsync(request);
        var text = await response.Content.ReadAsStringAsync();
        if (!response.IsSuccessStatusCode)
            throw new InvalidOperationException($"tao token cho {login} that bai ({(int)response.StatusCode}): {text}");
        return (string)JObject.Parse(text)["token"]!;
    }

    /// <summary>Gọi API mang quyền admin (tạo org/team/repo tổ chức...).</summary>
    public async Task<JToken> AdminCallAsync(HttpMethod method, string path, object? body = null)
    {
        var cookie = await AdminCookieAsync();
        using var request = new HttpRequestMessage(method, path);
        AddCookie(request, cookie);
        if (body != null)
            request.Content = new StringContent(Json(body), Encoding.UTF8, "application/json");
        using var response = await _http.SendAsync(request);
        var text = await response.Content.ReadAsStringAsync();
        if (!response.IsSuccessStatusCode)
            throw new InvalidOperationException($"{method} {path} that bai ({(int)response.StatusCode}): {text}");
        return text.Length == 0 ? JValue.CreateNull() : JToken.Parse(text);
    }

    /// <summary>Gọi API với cookie người dùng (để kiểm tra mã lỗi 403/404/422...).</summary>
    public async Task<(int Status, string Body)> UserCallAsync(string cookie, HttpMethod method, string path, object? body = null)
    {
        using var request = new HttpRequestMessage(method, path);
        AddCookie(request, cookie);
        if (body != null)
            request.Content = new StringContent(Json(body), Encoding.UTF8, "application/json");
        using var response = await _http.SendAsync(request);
        var text = await response.Content.ReadAsStringAsync();
        return ((int)response.StatusCode, text);
    }

    /// <summary>Id tài khoản của một bearer token (qua GET /me).</summary>
    public async Task<long> GetUserIdAsync(string token)
    {
        using var client = new CadGit.Core.Net.CadGitClient(Server, token);
        var me = await client.GetMeAsync();
        return me.Id;
    }
    /// <summary>GET không đăng nhập (kiểm tra 404 repo private).</summary>
    public async Task<int> AnonymousGetStatusAsync(string path)
    {
        using var response = await _http.GetAsync(path);
        return (int)response.StatusCode;
    }

    private static int _userSeq = 0;

    /// <summary>Tạo người dùng + token + working copy tạm, tất cả trong một gọi.</summary>
    public async Task<VirtualUser> CreateVirtualUserAsync(string prefix, string tag, string wtKind = "json")
    {
        int n = System.Threading.Interlocked.Increment(ref _userSeq);
        string login = $"{prefix}{n}";
        string password = $"Mat-khau-e2e-{n:0000}-x";
        var user = await CreateUserAsync(login, password, $"{login}@example.test");
        string token = await CreateTokenAsync(login, password, "e2e");
        return new VirtualUser(Server, user.Id, login, password, token, $"{tag}-{prefix}{n}", wtKind);
    }
}

public sealed record UserRef(long Id, string Login);

[CollectionDefinition("e2e")]
public sealed class E2ECollection : ICollectionFixture<E2EFixture>
{
}
