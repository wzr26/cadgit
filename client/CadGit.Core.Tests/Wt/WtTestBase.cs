using System;
using System.Collections.Generic;
using System.IO;
using CadGit.Core.Repo;
using CadGit.Core.Wt;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using Xunit;

namespace CadGit.Core.Tests.Wt;

/// <summary>Dùng chung cho test Wt: thư mục tạm duy nhất (dấu cách + tiếng Việt), builder snapshot/entity, fixture tự dựng.</summary>
public abstract class WtTestBase : IDisposable
{
    protected const string Oid1 = "3f2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f";
    protected const string Oid2 = "bf2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f";
    protected const string Oid3 = "cf2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f";
    protected const string BlobA = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    protected const string BlobB = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
    protected const string Time1 = "2026-10-26T10:00:00Z";

    protected readonly string WorkDir;
    private bool _disposed;

    protected WtTestBase()
    {
        WorkDir = Path.Combine(Path.GetTempPath(), "cadgit wt", "kho kiem thu " + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(WorkDir);
    }

    public void Dispose()
    {
        if (_disposed) return;
        _disposed = true;
        try
        {
            if (Directory.Exists(WorkDir))
                Directory.Delete(WorkDir, true);
        }
        catch (IOException)
        {
        }
    }

    protected static JToken ParseSafe(string json)
    {
        using var reader = new JsonTextReader(new StringReader(json))
        {
            DateParseHandling = DateParseHandling.None,
            FloatParseHandling = FloatParseHandling.Double,
        };
        return JToken.Load(reader);
    }

    protected string WtPath(string name = "ban-ve.json") => Path.Combine(WorkDir, name);
    protected string RepoPath(string name = "ve.cadgit") => Path.Combine(WorkDir, name);

    protected static RepoConfig ConfigWith(params string[] tracked)
    {
        return new RepoConfig
        {
            Remote = null,
            TrackedLayers = new List<string>(tracked),
            Units = "m",
            AutoSave = true,
            Format = 1,
        };
    }

    protected static CommitAuthor Author() => new CommitAuthor(12, "Tham do");

    /// <summary>Snapshot từ layer và danh sách (oid, layer, blob).</summary>
    protected static Snapshot Snap(
        IReadOnlyDictionary<string, LayerInfo> layers,
        params KeyValuePair<string, SnapshotObject>[] objects)
    {
        var layerDict = new SortedDictionary<string, LayerInfo>(Utf8StringComparer.Instance);
        foreach (var pair in layers) layerDict[pair.Key] = pair.Value;
        var objectDict = new SortedDictionary<string, SnapshotObject>(Utf8StringComparer.Instance);
        foreach (var pair in objects) objectDict[pair.Key] = pair.Value;
        return new Snapshot(layerDict, objectDict);
    }

    protected static LayerInfo LayerA() => new LayerInfo("A", new LayerProps("aci:7", "continuous", "default", null));
    protected static LayerInfo LayerB() => new LayerInfo("B", new LayerProps("aci:3", "dashed", "lw:25", null));

    protected static Dictionary<string, LayerInfo> LayersAB()
    {
        return new Dictionary<string, LayerInfo> { ["A"] = LayerA(), ["B"] = LayerB() };
    }

    /// <summary>Entity Line WT đơn giản.</summary>
    protected static JObject LineEntity(string handle, string layer, string? oid, double x2)
    {
        var entry = new JObject
        {
            ["handle"] = handle,
            ["layer"] = layer,
            ["type"] = "Line",
            ["geom"] = new JObject
            {
                ["start"] = new JArray(1.0, 2.0, 0.0),
                ["end"] = new JArray(x2, 2.0, 0.0),
            },
            ["props"] = new JObject
            {
                ["color"] = "bylayer",
                ["linetype"] = "bylayer",
                ["lineweight"] = "bylayer",
            },
        };
        if (oid != null) entry["xdata"] = new JObject { ["oid"] = oid };
        return entry;
    }

    /// <summary>Ghi file working tree JSON từ layer và entity cho sẵn.</summary>
    protected void WriteWtFile(string path, JObject layers, JArray entities, string? syncCommit = null)
    {
        var doc = new JObject
        {
            ["format"] = JsonWorkingTree.FormatTag,
            ["units"] = "m",
            ["syncCommit"] = syncCommit == null ? JValue.CreateNull() : new JValue(syncCommit),
            ["layers"] = layers,
            ["entities"] = entities,
        };
        File.WriteAllText(path, doc.ToString(Formatting.None) + "\n");
    }

    protected static string PutBlob(LocalRepo repo, JObject wtEntity)
    {
        var (body, hash) = EntityConverter.ToBlob(wtEntity);
        repo.Objects.Put(ObjectKind.Blob, body);
        return hash;
    }

    protected static string BlobOf(JObject wtEntity)
    {
        return EntityConverter.ToBlob(wtEntity).Hash;
    }
}

/// <summary>Đọc fixture working tree tự dựng (`Wt/fixtures/*.json`).</summary>
public static class WtFixtures
{
    public static string Root()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir != null)
        {
            var candidate = Path.Combine(dir.FullName, "client", "CadGit.Core.Tests", "Wt", "fixtures");
            if (Directory.Exists(candidate)) return candidate;
            dir = dir.Parent;
        }
        throw new DirectoryNotFoundException("Khong tim thay Wt/fixtures");
    }

    public static JObject Read(string name)
    {
        var text = File.ReadAllText(Path.Combine(Root(), name));
        using var reader = new JsonTextReader(new StringReader(text))
        {
            DateParseHandling = DateParseHandling.None,
            FloatParseHandling = FloatParseHandling.Double,
        };
        return (JObject)JToken.Load(reader);
    }
}
