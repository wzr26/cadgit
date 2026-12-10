using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;
using CadGit.Core.Net;
using Newtonsoft.Json.Linq;
using Xunit;

namespace CadGit.Core.Tests.Net;

/// <summary>Test CadGitClient với handler giả (không cần mạng, không cần server).</summary>
public class ClientTests
{
    private static JObject ErrorBody(string code, string message = "loi", JToken? details = null)
    {
        var error = new JObject { ["code"] = code, ["message"] = message };
        if (details != null) error["details"] = details;
        return new JObject { ["error"] = error };
    }

    private static async Task<string> ReadBodyAsync(HttpRequestMessage request)
    {
        Assert.NotNull(request.Content);
        return await request.Content!.ReadAsStringAsync();
    }

    [Fact]
    public async Task GetMe_TraVe_ThongTin()
    {
        var handler = new FakeHandler();
        handler.EnqueueJson(HttpStatusCode.OK, JObject.Parse("{\"id\":12,\"login\":\"chu\",\"kind\":\"user\",\"isSiteAdmin\":false}"));
        using var client = new CadGitClient("http://x", "token", handler);
        var me = await client.GetMeAsync();
        Assert.Equal(12, me.Id);
        Assert.Equal("chu", me.Login);
        Assert.Equal("http://x/api/v1/me", handler.Requests[0].RequestUri!.ToString());
        Assert.Equal("Bearer", handler.Requests[0].Headers.Authorization!.Scheme);
    }

    [Fact]
    public async Task SaiDang_MaLoi_Thanh_NgoaiLe()
    {
        foreach (var status in new[] { HttpStatusCode.Unauthorized, HttpStatusCode.Forbidden, HttpStatusCode.NotFound })
        {
            var handler = new FakeHandler();
            handler.EnqueueJson(status, ErrorBody("khong_co_quyen", "het"));
            using var client = new CadGitClient("http://x", "token", handler);
            var ex = await Assert.ThrowsAsync<CadGitApiException>(() => client.GetMeAsync());
            Assert.Equal((int)status, ex.Status);
            Assert.Equal("khong_co_quyen", ex.Code);
        }
    }

    [Fact]
    public async Task UpdateRef_409_NonFastForward_CoCurrent()
    {
        var handler = new FakeHandler();
        handler.EnqueueJson((HttpStatusCode)409, ErrorBody("non_fast_forward", "cu", new JObject { ["current"] = new string('c', 64) }));
        using var client = new CadGitClient("http://x", "token", handler);
        var ex = await Assert.ThrowsAsync<NonFastForwardException>(() =>
            client.UpdateRefAsync("o", "r", "refs/heads/main", new string('a', 64), new string('b', 64)));
        Assert.Equal(409, ex.Status);
        Assert.Equal(new string('c', 64), ex.Current);
        Assert.Single(handler.Requests);
    }

    [Fact]
    public async Task UpdateRef_KhongTuThuLai()
    {
        var handler = new FakeHandler();
        handler.EnqueueJson(HttpStatusCode.ServiceUnavailable, ErrorBody("loi", "ban"));
        handler.EnqueueJson(HttpStatusCode.ServiceUnavailable, ErrorBody("loi", "ban"));
        handler.EnqueueJson(HttpStatusCode.OK, JObject.Parse("{\"ref\":\"refs/heads/main\",\"commit\":null}"));
        using var client = new CadGitClient("http://x", "token", handler);
        await Assert.ThrowsAsync<CadGitApiException>(() =>
            client.UpdateRefAsync("o", "r", "refs/heads/main", null, new string('b', 64)));
        Assert.Single(handler.Requests);
    }

    [Fact]
    public async Task Get_TuThuLai_ToiDa3Lan()
    {
        var handler = new FakeHandler();
        handler.EnqueueJson(HttpStatusCode.BadGateway, ErrorBody("loi", "1"));
        handler.EnqueueJson(HttpStatusCode.BadGateway, ErrorBody("loi", "2"));
        handler.EnqueueJson(HttpStatusCode.OK, JObject.Parse("{\"id\":1,\"login\":\"a\",\"kind\":\"user\"}"));
        using var client = new CadGitClient("http://x", "token", handler);
        var me = await client.GetMeAsync();
        Assert.Equal("a", me.Login);
        Assert.Equal(3, handler.Requests.Count);
    }

    [Fact]
    public async Task Loi429_TuThuLai()
    {
        var handler = new FakeHandler();
        handler.EnqueueJson((HttpStatusCode)429, ErrorBody("rate_limited", "doi"));
        handler.EnqueueJson(HttpStatusCode.OK, JObject.Parse("{\"missing\":[]}"));
        using var client = new CadGitClient("http://x", "token", handler);
        var missing = await client.HasObjectsAsync("o", "r", new List<string> { new string('a', 64) });
        Assert.Empty(missing);
        Assert.Equal(2, handler.Requests.Count);
    }

    [Fact]
    public async Task HasObjects_Tren10000_ChiaNho()
    {
        var handler = new FakeHandler();
        handler.EnqueueJson(HttpStatusCode.OK, JObject.Parse("{\"missing\":[]}"));
        handler.EnqueueJson(HttpStatusCode.OK, JObject.Parse("{\"missing\":[]}"));
        using var client = new CadGitClient("http://x", "token", handler);
        var hashes = new List<string>();
        for (int i = 0; i < 10001; i++) hashes.Add(i.ToString("x64"));
        var missing = await client.HasObjectsAsync("o", "r", hashes);
        Assert.Empty(missing);
        Assert.Equal(2, handler.Requests.Count);
    }

    [Fact]
    public async Task MangDut_ThuLai3Lan_RoiNem()
    {
        var handler = new FakeHandler();
        handler.EnqueueError(new HttpRequestException("dut"));
        handler.EnqueueError(new HttpRequestException("dut"));
        handler.EnqueueError(new HttpRequestException("dut"));
        using var client = new CadGitClient("http://x", "token", handler);
        var ex = await Assert.ThrowsAsync<CadGitApiException>(() => client.GetMeAsync());
        Assert.Equal("network_error", ex.Code);
        Assert.Equal(0, ex.Status);
        Assert.Equal(3, handler.Requests.Count);
    }

    [Fact]
    public async Task Timeout_Thanh_LoiTimeout()
    {
        var handler = new FakeHandler();
        for (int i = 0; i < 3; i++)
        {
            handler.Enqueue(async (_, ct) =>
            {
                await Task.Delay(5000, ct).ConfigureAwait(false);
                return new HttpResponseMessage(HttpStatusCode.OK);
            });
        }
        using var client = new CadGitClient("http://x", "token", handler, timeoutSeconds: 1);
        var ex = await Assert.ThrowsAsync<CadGitApiException>(() => client.GetMeAsync());
        Assert.Equal("timeout", ex.Code);
        Assert.Equal(3, handler.Requests.Count);
    }

    [Fact]
    public async Task HuyBo_Thanh_LoiCancelled()
    {
        var handler = new FakeHandler();
        handler.Enqueue(async (_, ct) =>
        {
            await Task.Delay(5000, ct).ConfigureAwait(false);
            return new HttpResponseMessage(HttpStatusCode.OK);
        });
        using var client = new CadGitClient("http://x", "token", handler);
        using var cts = new CancellationTokenSource();
        cts.CancelAfter(50);
        var ex = await Assert.ThrowsAsync<CadGitApiException>(() => client.GetMeAsync(cts.Token));
        Assert.Equal("cancelled", ex.Code);
    }

    [Fact]
    public async Task PutObjects_GiuThuTuPhuThuoc()
    {
        var handler = new FakeHandler();
        handler.EnqueueJson(HttpStatusCode.OK, JObject.Parse("{\"accepted\":5,\"existing\":0}"));
        using var client = new CadGitClient("http://x", "token", handler);
        var objects = new List<WireObject>
        {
            Wire("c", "commit"),
            Wire("r", "root"),
            Wire("l", "layer"),
            Wire("b", "bucket"),
            Wire("g", "blob"),
        };
        var result = await client.PutObjectsAsync("o", "r", objects);
        Assert.Equal(5, result.Accepted);
        Assert.Single(handler.Requests);
        var sent = JObject.Parse(await ReadBodyAsync(handler.Requests[0]))["objects"] as JArray;
        var kinds = new List<string>();
        foreach (var item in sent!)
            kinds.Add((string)((JObject)item)["kind"]! + ":" + (string)((JObject)item)["hash"]!);
        Assert.Equal(new List<string>
        {
            "blob:" + new string('g', 64),
            "tree:" + new string('b', 64),
            "tree:" + new string('l', 64),
            "tree:" + new string('r', 64),
            "commit:" + new string('c', 64),
        }, kinds);
    }

    [Fact]
    public async Task PutObjects_ChiaLoTheoSoLuong()
    {
        var handler = new FakeHandler();
        handler.EnqueueJson(HttpStatusCode.OK, JObject.Parse("{\"accepted\":5000,\"existing\":0}"));
        handler.EnqueueJson(HttpStatusCode.OK, JObject.Parse("{\"accepted\":1,\"existing\":0}"));
        using var client = new CadGitClient("http://x", "token", handler);
        var objects = new List<WireObject>();
        for (int i = 0; i < 5001; i++)
            objects.Add(new WireObject { Hash = i.ToString("x64"), Kind = "blob", Body = "{\"t\":\"x\",\"v\":1}" });
        var result = await client.PutObjectsAsync("o", "r", objects);
        Assert.Equal(5001, result.Accepted);
        Assert.Equal(2, handler.Requests.Count);
        var first = JObject.Parse(await ReadBodyAsync(handler.Requests[0]));
        var second = JObject.Parse(await ReadBodyAsync(handler.Requests[1]));
        Assert.Equal(5000, ((JArray)first["objects"]!).Count);
        Assert.Single((JArray)second["objects"]!);
    }

    [Fact]
    public async Task PutObjects_413_CheDoiThuLaiMotLan()
    {
        var handler = new FakeHandler();
        handler.EnqueueJson((HttpStatusCode)413, ErrorBody("payload_too_large", "to"));
        handler.EnqueueJson(HttpStatusCode.OK, JObject.Parse("{\"accepted\":1,\"existing\":0}"));
        handler.EnqueueJson(HttpStatusCode.OK, JObject.Parse("{\"accepted\":1,\"existing\":0}"));
        using var client = new CadGitClient("http://x", "token", handler);
        var result = await client.PutObjectsAsync("o", "r", new List<WireObject>
        {
            new WireObject { Hash = new string('a', 64), Kind = "blob", Body = "{\"t\":\"x\",\"v\":1}" },
            new WireObject { Hash = new string('b', 64), Kind = "blob", Body = "{\"t\":\"x\",\"v\":1}" },
        });
        Assert.Equal(2, result.Accepted);
        Assert.Equal(3, handler.Requests.Count);
    }

    [Fact]
    public async Task PutObjects_CommitChaDungTruocCon_DuHashNguoc()
    {
        // Child hash nho hon parent: sap theo bam se dao; client phai topo lai
        // (spec/protocol.md §3 buoc 5; P4-01 S11 flake).
        var handler = new FakeHandler();
        handler.EnqueueJson(HttpStatusCode.OK, JObject.Parse("{\"accepted\":2,\"existing\":0}"));
        using var client = new CadGitClient("http://x", "token", handler);
        string parentHash = new string('f', 64);
        string childHash = new string('a', 64);
        var result = await client.PutObjectsAsync("o", "r", new List<WireObject>
        {
            new WireObject { Hash = childHash, Kind = "commit", Body = "{\"parents\":[\"" + parentHash + "\"]}" },
            new WireObject { Hash = parentHash, Kind = "commit", Body = "{\"parents\":[]}" },
        });
        Assert.Equal(2, result.Accepted);
        Assert.Single(handler.Requests);
        var sent = JObject.Parse(await ReadBodyAsync(handler.Requests[0]))["objects"] as JArray;
        Assert.Equal(2, sent!.Count);
        Assert.Equal(parentHash, (string)((JObject)sent[0]!)["hash"]!);
        Assert.Equal(childHash, (string)((JObject)sent[1]!)["hash"]!);
    }

    [Fact]
    public async Task Fetch_LapLai_MoRongHave()
    {
        var handler = new FakeHandler();
        var commit1 = new string('1', 64);
        var commit2 = new string('2', 64);
        handler.EnqueueJson(HttpStatusCode.OK, JObject.Parse(
            "{\"objects\":[{\"hash\":\"" + commit1 + "\",\"kind\":\"commit\",\"body\":\"{}\"}],\"commits\":[\"" + commit1 + "\"],\"complete\":false}"));
        handler.EnqueueJson(HttpStatusCode.OK, JObject.Parse(
            "{\"objects\":[],\"commits\":[],\"complete\":true}"));
        using var client = new CadGitClient("http://x", "token", handler);
        var result = await client.FetchAsync("o", "r", new List<string> { commit2 }, new List<string>());
        Assert.Single(result.Objects);
        Assert.Equal(2, handler.Requests.Count);
        var second = JObject.Parse(await ReadBodyAsync(handler.Requests[1]));
        var have = new List<string>();
        foreach (var h in (JArray)second["have"]!) have.Add((string)h!);
        Assert.Contains(commit1, have);
    }

    [Fact]
    public async Task Loi422_BadObject_CoReason()
    {
        var handler = new FakeHandler();
        handler.EnqueueJson((HttpStatusCode)422, ErrorBody("bad_object", "sai", new JObject { ["reason"] = "bad_schema" }));
        using var client = new CadGitClient("http://x", "token", handler);
        var ex = await Assert.ThrowsAsync<CadGitApiException>(() =>
            client.HasObjectsAsync("o", "r", new List<string> { new string('a', 64) }));
        Assert.Equal(422, ex.Status);
        Assert.Equal("bad_object", ex.Code);
        Assert.Equal("bad_schema", (string)ex.Details!["reason"]!);
    }

    [Fact]
    public async Task PhanHoiLa_Thanh_BadResponse()
    {
        var handler = new FakeHandler();
        handler.EnqueueRaw(HttpStatusCode.OK, "khong-phai-json");
        using var client = new CadGitClient("http://x", "token", handler);
        var ex = await Assert.ThrowsAsync<CadGitApiException>(() => client.GetMeAsync());
        Assert.Equal("bad_response", ex.Code);
    }

    [Fact]
    public async Task LoiKhongDungDang_Thanh_HttpMa()
    {
        var handler = new FakeHandler();
        handler.EnqueueRaw(HttpStatusCode.NotFound, "trang trang");
        using var client = new CadGitClient("http://x", "token", handler);
        var ex = await Assert.ThrowsAsync<CadGitApiException>(() => client.GetMeAsync());
        Assert.Equal(404, ex.Status);
        Assert.Equal("http_404", ex.Code);
    }

    [Fact]
    public void KhongGoiDongBo_TrongNet()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir != null)
        {
            var candidate = Path.Combine(dir.FullName, "client", "CadGit.Core", "Net");
            if (Directory.Exists(candidate))
            {
                foreach (var file in Directory.GetFiles(candidate, "*.cs"))
                {
                    var text = File.ReadAllText(file);
                    Assert.DoesNotContain(".Result", text);
                    Assert.DoesNotContain(".Wait(", text);
                    Assert.DoesNotContain("GetAwaiter().GetResult", text);
                }
                return;
            }
            dir = dir.Parent;
        }
        throw new DirectoryNotFoundException("Khong tim thay client/CadGit.Core/Net");
    }

    [Fact]
    public void Await_KhongDeadlock_TrenLuongDon()
    {
        var handler = new FakeHandler();
        handler.Enqueue(async (_, __) =>
        {
            await Task.Delay(20).ConfigureAwait(false);
            return new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent("{\"id\":1,\"login\":\"a\",\"kind\":\"user\"}", System.Text.Encoding.UTF8, "application/json"),
            };
        });
        using var client = new CadGitClient("http://x", "token", handler);
        var previous = SynchronizationContext.Current;
        SynchronizationContext.SetSynchronizationContext(new SingleThreadContext());
        try
        {
            var task = client.GetMeAsync();
            // Cố ý chặn có timeout: nếu client giữ SynchronizationContext ở
            // bất kỳ await nào thì deadlock và test đỏ sau 10 giây (không treo).
#pragma warning disable xUnit1031
            bool done = task.Wait(TimeSpan.FromSeconds(10));
#pragma warning restore xUnit1031
            Assert.True(done, "deadlock: await giu SynchronizationContext");
#pragma warning disable xUnit1031
            Assert.Equal("a", task.Result.Login);
#pragma warning restore xUnit1031
        }
        finally
        {
            SynchronizationContext.SetSynchronizationContext(previous);
        }
    }

    private static WireObject Wire(string hashSuffix, string kind)
    {
        string hash = hashSuffix[0].ToString().PadLeft(64, hashSuffix[0]);
        string wireKind = kind == "commit" || kind == "blob" ? kind : "tree";
        string body = kind switch
        {
            "bucket" => "{\"objects\":[],\"t\":\"bucket\",\"v\":1}",
            "layer" => "{\"buckets\":[],\"name\":\"A\",\"props\":{\"color\":\"aci:7\",\"linetype\":\"continuous\",\"lineweight\":\"default\"},\"t\":\"layer\",\"v\":1}",
            "root" => "{\"layers\":[],\"t\":\"root\",\"v\":1}",
            "commit" => "{\"author\":{\"id\":1,\"name\":\"A\"},\"message\":\"m\",\"parents\":[],\"time\":\"2026-10-26T10:00:00Z\",\"tree\":\"" + new string('0', 64) + "\",\"v\":1}",
            _ => "{\"type\":\"Point\",\"geom\":{\"position\":[0,0,0]},\"props\":{\"color\":\"bylayer\",\"linetype\":\"bylayer\",\"lineweight\":\"bylayer\"},\"v\":1}",
        };
        return new WireObject { Hash = hash, Kind = wireKind, Body = body };
    }
}
