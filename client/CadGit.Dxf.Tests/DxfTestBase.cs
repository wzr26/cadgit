using System;
using System.Collections.Generic;
using System.IO;
using CadGit.Core;
using CadGit.Core.Repo;
using CadGit.Core.Wt;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using Xunit;

namespace CadGit.Dxf.Tests;

/// <summary>Dùng chung cho test DXF: thư mục tạm duy nhất, fixture tự dựng, repo tạm.</summary>
public abstract class DxfTestBase : IDisposable
{
    protected const string Oid1 = "3f2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f";
    protected const string Oid2 = "bf2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f";
    protected const string Oid3 = "cf2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f";
    protected const string Time1 = "2026-10-26T10:00:00Z";

    protected readonly string WorkDir;
    private bool _disposed;

    protected DxfTestBase()
    {
        WorkDir = Path.Combine(Path.GetTempPath(), "cadgit dxf", "kho kiem thu " + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(WorkDir);
    }

    public virtual void Dispose()
    {
        if (_disposed) return;
        _disposed = true;
        try
        {
            if (Directory.Exists(WorkDir)) Directory.Delete(WorkDir, true);
        }
        catch (IOException)
        {
        }
    }

    protected string WtPath(string name = "ban-ve.dxf") => Path.Combine(WorkDir, name);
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

    protected static string FixturePath(string name)
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir != null)
        {
            var candidate = Path.Combine(dir.FullName, "client", "CadGit.Dxf.Tests", "fixtures", name);
            if (File.Exists(candidate)) return candidate;
            dir = dir.Parent;
        }
        throw new FileNotFoundException("Khong tim thay fixture " + name);
    }

    protected static string CopyFixture(string name, string workDir, string? target = null)
    {
        var dest = Path.Combine(workDir, target ?? name);
        File.Copy(FixturePath(name), dest);
        return dest;
    }

    protected static string BlobOf(JObject wtEntity)
    {
        return EntityConverter.ToBlob(wtEntity).Hash;
    }

    protected static LayerInfo LayerA() => new LayerInfo("A", new LayerProps("aci:7", "continuous", "default", null));

    protected static JObject WtLine(double x2, string? oid = null)
    {
        var geom = new JObject
        {
            ["start"] = new JArray(1.0, 2.0, 0.0),
            ["end"] = new JArray(x2, 2.0, 0.0),
        };
        return WtObject("Line", geom, oid);
    }

    protected static JObject WtObject(string type, JObject geom, string? oid = null)
    {
        var entry = new JObject
        {
            ["type"] = type,
            ["geom"] = geom,
            ["props"] = new JObject { ["color"] = "bylayer", ["linetype"] = "bylayer", ["lineweight"] = "bylayer" },
        };
        if (oid != null) entry["xdata"] = new JObject { ["oid"] = oid };
        return entry;
    }

    protected static string Sha256File(string path)
    {
        using var stream = File.OpenRead(path);
        var bytes = System.Security.Cryptography.SHA256.HashData(stream);
        return Convert.ToHexString(bytes).ToLowerInvariant();
    }
}
