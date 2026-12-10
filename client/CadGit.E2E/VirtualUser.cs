using System;
using System.Collections.Generic;
using System.IO;
using System.Net.Http;
using System.Threading.Tasks;
using CadGit.Core;
using CadGit.Core.Net;
using CadGit.Core.Repo;
using CadGit.Core.Sync;
using CadGit.Core.Wt;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using Xunit;

namespace CadGit.E2E;

/// <summary>
/// "Người dùng ảo": thư mục tạm riêng, access token riêng, `LocalRepo` +
/// `JsonWorkingTree` riêng; mọi thao tác gọi thẳng `SyncService` (giống plugin
/// và CLI sẽ làm). Mỗi kịch bản dùng repo riêng, không dùng chung trạng thái.
/// </summary>
public sealed class VirtualUser : IDisposable
{
    public const string Oid1 = "3f2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f";
    public const string Oid2 = "bf2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f";
    public const string Time1 = "2026-10-26T10:00:00Z";

    private readonly string _workDir;
    private readonly long _userId;
    private readonly string _wtKind;
    public LocalRepo Repo { get; private set; }
    public IWorkingTree Wt { get; private set; }
    public string WtPath { get; }
    public string Login { get; }
    public string Token { get; }
    public string Password { get; }

    private readonly CadGitClient _client;
    private readonly SyncService _service;

    public VirtualUser(string server, long userId, string login, string password, string token, string tag, string wtKind = "json")
    {
        Login = login;
        Password = password;
        Token = token;
        ServerUrl = server;
        _userId = userId;
        _wtKind = wtKind;
        _workDir = Path.Combine(Path.GetTempPath(), "cadgit e2e", tag + "-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(_workDir);
        WtPath = Path.Combine(_workDir, wtKind == "dxf" ? "drawing.dxf" : "drawing.json");
        var repoDir = Path.Combine(_workDir, "repo.cadgit");
        Repo = LocalRepo.Init(repoDir, new RepoConfig
        {
            Remote = null,
            TrackedLayers = new List<string>(),
            Units = "m",
            AutoSave = true,
            Format = 1,
        });
        Wt = CreateWt(WtPath, "m", wtKind);
        _client = new CadGitClient(server, token);
        _service = new SyncService(_client, NullSyncUi.Instance);
        AuthorForCalls = new CommitAuthor(_userId, login);
    }

    private static IWorkingTree CreateWt(string path, string units, string wtKind)
    {
        if (wtKind == "dxf") return Dxf.DxfWorkingTree.Create(path, units);
        return JsonWorkingTree.Create(path, units);
    }

    private static IWorkingTree OpenWt(string path, string wtKind)
    {
        if (wtKind == "dxf") return Dxf.DxfWorkingTree.Open(path);
        return JsonWorkingTree.Open(path);
    }

    public CommitAuthor AuthorForCalls { get; }

    public void Dispose()
    {
        _client.Dispose();
        try
        {
            if (Directory.Exists(_workDir)) Directory.Delete(_workDir, true);
        }
        catch (IOException)
        {
        }
    }

    public static JObject LayerDoc(params string[] names)
    {
        var layers = new JObject();
        foreach (var name in names.Length == 0 ? new[] { "A" } : names)
        {
            layers[name] = new JObject
            {
                ["name"] = name,
                ["props"] = new JObject { ["color"] = "aci:7", ["linetype"] = "continuous", ["lineweight"] = "default" },
            };
        }
        return layers;
    }

    public static JObject LineEntity(string handle, string layer, string? oid, double x2)
    {
        var entry = new JObject
        {
            ["handle"] = handle,
            ["layer"] = layer,
            ["type"] = "Line",
            ["geom"] = new JObject { ["start"] = new JArray(1.0, 2.0, 0.0), ["end"] = new JArray(x2, 2.0, 0.0) },
            ["props"] = new JObject { ["color"] = "bylayer", ["linetype"] = "bylayer", ["lineweight"] = "bylayer" },
        };
        if (oid != null) entry["xdata"] = new JObject { ["oid"] = oid };
        return entry;
    }

    /// <summary>Ghi lại toàn bộ bản vẽ (giữ nguyên syncCommit hiện tại).</summary>
    public void WriteEntities(JObject layers, params JObject[] entities)
    {
        if (_wtKind == "dxf")
        {
            WriteEntitiesDxf(layers, entities);
            return;
        }
        var doc = new JObject
        {
            ["format"] = JsonWorkingTree.FormatTag,
            ["units"] = "m",
            ["syncCommit"] = Wt.ReadSyncCommit() == null ? JValue.CreateNull() : new JValue(Wt.ReadSyncCommit()),
            ["layers"] = layers,
            ["entities"] = new JArray(entities),
        };
        File.WriteAllText(WtPath, doc.ToString(Formatting.None) + "\n");
        Wt = JsonWorkingTree.Open(WtPath);
    }

    /// <summary>
    /// Dựng lại file DXF từ layers/entities cho trước (giữ syncCommit): xóa file
    /// cũ, tạo mới, thêm layer, thêm entity (oid mới nếu thiếu), ghi syncCommit.
    /// </summary>
    private void WriteEntitiesDxf(JObject layers, JObject[] entities)
    {
        string? sync = Wt.ReadSyncCommit();
        if (File.Exists(WtPath)) File.Delete(WtPath);
        var wt = Dxf.DxfWorkingTree.Create(WtPath, "m");
        var layerOps = new List<WtOperation>();
        foreach (var property in layers.Properties())
        {
            var info = (JObject)property.Value;
            var props = (JObject)info["props"]!;
            layerOps.Add(WtOperation.CreateLayer(
                Names.LayerKey((string)info["name"]!),
                new LayerInfo(
                    (string)info["name"]!,
                    new LayerProps(
                        (string)props["color"]!,
                        (string)props["linetype"]!,
                        (string)props["lineweight"]!,
                        props["description"] == null ? null : (string?)props["description"]))));
        }
        if (layerOps.Count > 0) wt.ApplyOperations(layerOps);
        var createOps = new List<WtOperation>();
        foreach (var entry in entities)
        {
            var geom = (JObject)entry["geom"]!;
            var props = (JObject)entry["props"]!;
            var oid = entry["xdata"]?["oid"] == null ? null : (string?)entry["xdata"]!["oid"];
            createOps.Add(WtOperation.Create(
                oid ?? Guid.NewGuid().ToString("D"),
                (string)entry["layer"]!,
                (string)entry["type"]!,
                geom,
                props));
        }
        if (createOps.Count > 0) wt.ApplyOperations(createOps);
        wt.WriteSyncCommit(sync);
        Wt = Dxf.DxfWorkingTree.Open(WtPath);
    }

    public void EnsureLayerTracked(string key)
    {
        if (!Repo.Config.TrackedLayers.Contains(key))
        {
            Repo.Config.TrackedLayers.Add(key);
            Repo.SaveConfig();
        }
    }

    /// <summary>Đọc lại bản vẽ từ đĩa (sau khi sửa file trực tiếp trong test).</summary>
    public void ReloadWt()
    {
        Wt = OpenWt(WtPath, _wtKind);
    }

    public async Task<string> CommitAllAsync(string message)
    {
        return await _service.CommitAsync(Repo, Wt, null, message, AuthorForCalls);
    }

    public async Task<PushResult> PushAsync() => await _service.PushAsync(Repo);

    public async Task<PullResult> PullAsync() => await _service.PullAsync(Repo, Wt, AuthorForCalls);

    public async Task<Snapshot> ResolveAsync(IReadOnlyDictionary<string, ConflictChoice> choices)
    {
        return await _service.ResolveAsync(Repo, Wt, choices);
    }

    public async Task<string> FinishMergeAsync(string message)
    {
        return await _service.FinishMergeAsync(Repo, Wt, message, AuthorForCalls);
    }

    public StatusResult Status() => StatusService.Compute(Repo, Wt);

    public async Task<string> CloneAsync(string owner, string repo)
    {
        return await _service.CloneAsync(Repo, Wt, owner, repo);
    }

    /// <summary>Tạo repo cá nhân trên server (POST /repos, cần email đã xác thực).</summary>
    public async Task CreateRepoAsync(string name, string visibility = "private")
    {
        using var http = new HttpClient { BaseAddress = new Uri(ServerUrl.TrimEnd('/') + "/api/v1/") };
        http.DefaultRequestHeaders.Authorization =
            new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", Token);
        var body = new JObject { ["name"] = name, ["visibility"] = visibility, ["units"] = "m" };
        using var response = await http.PostAsync("repos",
            new StringContent(body.ToString(Formatting.None), System.Text.Encoding.UTF8, "application/json"));
        var text = await response.Content.ReadAsStringAsync();
        if (!response.IsSuccessStatusCode)
            throw new InvalidOperationException($"tao repo {name} that bai ({(int)response.StatusCode}): {text}");
        Repo.Config.Remote = new RemoteConfig { Url = ServerUrl, Owner = Login, Repo = name };
        Repo.SaveConfig();
    }

    public string ServerUrl { get; }

    /// <summary>Chuyển remote cục bộ sang repo khác (một user tạo nhiều repo).</summary>
    public void SetRemote(string owner, string repo)
    {
        Repo.Config.Remote = new RemoteConfig { Url = ServerUrl, Owner = owner, Repo = repo };
        Repo.SaveConfig();
    }
}
