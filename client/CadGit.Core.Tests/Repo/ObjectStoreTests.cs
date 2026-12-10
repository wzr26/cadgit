using System;
using System.Collections.Generic;
using System.IO;
using CadGit.Core.Repo;
using Xunit;

namespace CadGit.Core.Tests.Repo;

/// <summary>Dùng chung: thư mục tạm duy nhất cho mỗi test (tên có dấu cách và tiếng Việt).</summary>
public abstract class RepoTestBase : IDisposable
{
    protected readonly string WorkDir;
    private bool _disposed;

    protected RepoTestBase()
    {
        WorkDir = Path.Combine(
            Path.GetTempPath(), "cadgit test", "kho kiem thu " + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(WorkDir);
    }

    protected string RepoDir(string name = "ve.cadgit") => Path.Combine(WorkDir, name);

    protected static RepoConfig DefaultConfig()
    {
        return new RepoConfig
        {
            Remote = null,
            TrackedLayers = new List<string> { "A" },
            Units = "m",
            AutoSave = true,
            Format = 1,
        };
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
            // Dọn dẹp best-effort; thư mục tạm sót lại vô hại.
        }
    }
}

/// <summary>Test kho object: ghi/đọc, lũy đẳng, phát hiện hỏng, liệt kê, hiệu năng.</summary>
public class ObjectStoreTests : RepoTestBase
{
    private ObjectStore Store()
    {
        var repo = LocalRepo.Init(RepoDir(), DefaultConfig());
        return repo.Objects;
    }

    private static string BlobBody(int i)
    {
        return "{\"n\":" + i + ",\"t\":\"p\",\"v\":1}";
    }

    [Fact]
    public void PutRoiGetLai()
    {
        var store = Store();
        var hash = store.Put(ObjectKind.Blob, BlobBody(1));
        var loaded = store.Get(hash);
        Assert.Equal(ObjectKind.Blob, loaded.Kind);
        Assert.Equal(BlobBody(1), loaded.Body);
        Assert.True(store.Has(hash));
    }

    [Fact]
    public void GhiTrungKhongLoi()
    {
        var store = Store();
        var first = store.Put(ObjectKind.Blob, BlobBody(2));
        var second = store.Put(ObjectKind.Blob, BlobBody(2));
        Assert.Equal(first, second);
    }

    [Fact]
    public void BodyKhongChuanHoaBiTuChoi()
    {
        var store = Store();
        var error = Assert.Throws<CoreException>(() => store.Put(ObjectKind.Blob, "{\"a\": 1}"));
        Assert.Equal(CoreErrorCode.NotCanonical, error.Code);
    }

    [Fact]
    public void HashSaiBiPhatHienKhiGet()
    {
        var store = Store();
        var hash = store.Put(ObjectKind.Blob, BlobBody(3));
        var path = Path.Combine(RepoDir(), "objects", hash.Substring(0, 2), hash.Substring(2) + ".json");
        File.WriteAllText(path, "blob\n" + BlobBody(999));
        var error = Assert.Throws<CoreException>(() => store.Get(hash));
        Assert.Equal(CoreErrorCode.BadObject, error.Code);
        Assert.Equal("hash_mismatch", error.Details["reason"] as string);
    }

    [Fact]
    public void FileCatCutBiPhatHienKhiGet()
    {
        var store = Store();
        var hash = store.Put(ObjectKind.Blob, BlobBody(4));
        var path = Path.Combine(RepoDir(), "objects", hash.Substring(0, 2), hash.Substring(2) + ".json");
        File.WriteAllText(path, "blob");
        var error = Assert.Throws<CoreException>(() => store.Get(hash));
        Assert.Equal(CoreErrorCode.BadObject, error.Code);
    }

    [Fact]
    public void GetHashKhongTonTai()
    {
        var store = Store();
        var error = Assert.Throws<CoreException>(() => store.Get(new string('a', 64)));
        Assert.Equal(CoreErrorCode.BadObject, error.Code);
        Assert.Equal("missing_reference", error.Details["reason"] as string);
    }

    [Fact]
    public void EnumerateLietKeDuVaSapXep()
    {
        var store = Store();
        var hashes = new List<string>();
        for (int i = 0; i < 5; i++)
            hashes.Add(store.Put(ObjectKind.Blob, BlobBody(100 + i)));
        var listed = store.Enumerate();
        Assert.Equal(5, listed.Count);
        var sorted = new List<string>(hashes);
        sorted.Sort(Names.CompareCodePoints);
        for (int i = 0; i < 5; i++)
        {
            Assert.Equal(sorted[i], listed[i].Key);
            Assert.Equal(ObjectKind.Blob, listed[i].Value);
        }
    }

    [Fact]
    public void Doc10000ObjectDuoi2Giay()
    {
        var store = Store();
        var hashes = new List<string>();
        for (int i = 0; i < 10000; i++)
            hashes.Add(store.Put(ObjectKind.Blob, BlobBody(i)));
        var stopwatch = System.Diagnostics.Stopwatch.StartNew();
        foreach (var hash in hashes)
        {
            var loaded = store.Get(hash);
            Assert.Equal(ObjectKind.Blob, loaded.Kind);
        }
        stopwatch.Stop();
        Assert.True(stopwatch.ElapsedMilliseconds < 2000, "doc mat " + stopwatch.ElapsedMilliseconds + " ms");
    }
}
