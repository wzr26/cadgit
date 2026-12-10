using System;
using System.Collections.Generic;
using System.Net.Http;
using System.Text;
using System.Threading.Tasks;
using CadGit.Core.Net;
using Newtonsoft.Json.Linq;
using Xunit;

namespace CadGit.Core.Tests.Net;

/// <summary>
/// `Fact` chỉ chạy khi có `CADGIT_TEST_SERVER` và `CADGIT_TEST_TOKEN`;
/// thiếu thì báo bỏ qua có chủ đích (xUnit v2 không có SkipException dùng được).
/// </summary>
public sealed class IntegrationFactAttribute : Xunit.FactAttribute
{
    public IntegrationFactAttribute()
    {
        var server = Environment.GetEnvironmentVariable("CADGIT_TEST_SERVER");
        var token = Environment.GetEnvironmentVariable("CADGIT_TEST_TOKEN");
        if (string.IsNullOrEmpty(server) || string.IsNullOrEmpty(token))
            Skip = "Bo qua: thieu CADGIT_TEST_SERVER hoac CADGIT_TEST_TOKEN";
    }
}

/// <summary>
/// Test tích hợp với server thật: chỉ chạy khi có `CADGIT_TEST_SERVER`
/// (gốc server, ví dụ `http://host.docker.internal:3499`) và
/// `CADGIT_TEST_TOKEN`. Thiếu thì báo bỏ qua có chủ đích, không fail.
/// </summary>
[Trait("Category", "Integration")]
public class IntegrationTests
{
    private static (string Server, string Token) RequireEnv()
    {
        var server = Environment.GetEnvironmentVariable("CADGIT_TEST_SERVER");
        var token = Environment.GetEnvironmentVariable("CADGIT_TEST_TOKEN");
        return (server!, token!);
    }

    private static async Task<JObject> AdminPostAsync(string server, string token, string path, JObject payload)
    {
        using var http = new HttpClient();
        http.DefaultRequestHeaders.Authorization =
            new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", token);
        var response = await http.PostAsync(server + "/api/v1" + path,
            new StringContent(payload.ToString(Newtonsoft.Json.Formatting.None), Encoding.UTF8, "application/json"));
        var text = await response.Content.ReadAsStringAsync();
        if ((int)response.StatusCode == 409) throw new InvalidOperationException("Trung: " + path);
        response.EnsureSuccessStatusCode();
        return (JObject)JToken.Parse(text);
    }

    [IntegrationFact]
    public async Task Me_TraVeLogin()
    {
        var (server, token) = RequireEnv();
        using var client = new CadGitClient(server, token);
        var me = await client.GetMeAsync();
        Assert.False(string.IsNullOrEmpty(me.Login));
    }

    [IntegrationFact]
    public async Task DayDu_Push_Fetch()
    {
        var (server, token) = RequireEnv();
        using var client = new CadGitClient(server, token);
        var me = await client.GetMeAsync();

        var repoName = "p205";
        try
        {
            await AdminPostAsync(server, token, "/repos", new JObject
            {
                ["name"] = repoName,
                ["visibility"] = "private",
                ["units"] = "m",
            });
        }
        catch (InvalidOperationException)
        {
            using var http = new HttpClient();
            http.DefaultRequestHeaders.Authorization =
                new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", token);
            var delete = await http.DeleteAsync(server + "/api/v1/repos/" + me.Login + "/" + repoName + "?confirm=" + me.Login + "/" + repoName);
            delete.EnsureSuccessStatusCode();
            await AdminPostAsync(server, token, "/repos", new JObject
            {
                ["name"] = repoName,
                ["visibility"] = "private",
                ["units"] = "m",
            });
        }

        var permission = await client.GetPermissionAsync(me.Login, repoName);
        Assert.Equal("admin", permission.Permission);

        var blob = EntityConverter.ToBlob(new JObject
        {
            ["type"] = "Line",
            ["geom"] = new JObject { ["start"] = new JArray(1.0, 2.0, 0.0), ["end"] = new JArray(5.0, 2.0, 0.0) },
            ["props"] = new JObject { ["color"] = "bylayer", ["linetype"] = "bylayer", ["lineweight"] = "bylayer" },
        });
        var bucketBody = "{\"objects\":[[\"" + SampleOid() + "\",\"" + blob.Hash + "\"]],\"t\":\"bucket\",\"v\":1}";
        var bucketHash = ObjectHash.Hash(ObjectKind.Tree, bucketBody);
        var layerBody = "{\"buckets\":[[\"" + SampleOid().Substring(0, 2) + "\",\"" + bucketHash + "\"]],\"name\":\"A\",\"props\":{\"color\":\"aci:7\",\"linetype\":\"continuous\",\"lineweight\":\"default\"},\"t\":\"layer\",\"v\":1}";
        var layerHash = ObjectHash.Hash(ObjectKind.Tree, layerBody);
        var rootBody = "{\"layers\":[[\"A\",\"" + layerHash + "\"]],\"t\":\"root\",\"v\":1}";
        var rootHash = ObjectHash.Hash(ObjectKind.Tree, rootBody);
        var commitBody = "{\"author\":{\"id\":" + me.Id + ",\"name\":\"" + me.Login + "\"},\"message\":\"mot\",\"parents\":[],\"time\":\"2026-10-26T10:00:00Z\",\"tree\":\"" + rootHash + "\",\"v\":1}";
        var commitHash = ObjectHash.Hash(ObjectKind.Commit, commitBody);

        var missing = await client.HasObjectsAsync(me.Login, repoName,
            new List<string> { blob.Hash, bucketHash, layerHash, rootHash, commitHash });
        Assert.Equal(5, missing.Count);

        var put = await client.PutObjectsAsync(me.Login, repoName, new List<WireObject>
        {
            new WireObject { Hash = commitHash, Kind = "commit", Body = commitBody },
            new WireObject { Hash = rootHash, Kind = "tree", Body = rootBody },
            new WireObject { Hash = layerHash, Kind = "tree", Body = layerBody },
            new WireObject { Hash = bucketHash, Kind = "tree", Body = bucketBody },
            new WireObject { Hash = blob.Hash, Kind = "blob", Body = blob.Body },
        });
        Assert.Equal(5, put.Accepted);

        var updated = await client.UpdateRefAsync(me.Login, repoName, "refs/heads/main", null, commitHash);
        Assert.Equal(commitHash, updated.Commit);

        var refs = await client.GetRefsAsync(me.Login, repoName);
        Assert.Contains(refs.Refs, r => r.Name == "refs/heads/main" && r.Commit == commitHash);

        var fetched = await client.FetchAsync(me.Login, repoName, new List<string> { commitHash }, new List<string>());
        Assert.True(fetched.Objects.Count >= 5);

        var conflict = await Assert.ThrowsAsync<NonFastForwardException>(() =>
            client.UpdateRefAsync(me.Login, repoName, "refs/heads/main", new string('b', 64), commitHash));
        Assert.Equal(commitHash, conflict.Current);
    }

    private static string SampleOid() => "3f2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f";
}
