using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using CadGit.Core.Repo;
using Xunit;

namespace CadGit.Core.Tests.Repo;

/// <summary>Test kho cục bộ: bố cục, commit, log, chịu lỗi, đồng thời, trạng thái.</summary>
public class LocalRepoTests : RepoTestBase
{
    private const string Oid1 = "3f2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f";
    private const string Oid2 = "bf2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f";
    private const string BlobA = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    private const string BlobB = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
    private const string Time1 = "2026-10-26T10:00:00Z";

    private static Snapshot Snap(params KeyValuePair<string, SnapshotObject>[] entries)
    {
        var layers = new SortedDictionary<string, LayerInfo>(Utf8StringComparer.Instance)
        {
            ["A"] = new LayerInfo("A", new LayerProps("aci:7", "continuous", "default", null)),
        };
        var objects = new SortedDictionary<string, SnapshotObject>(Utf8StringComparer.Instance);
        foreach (var entry in entries) objects[entry.Key] = entry.Value;
        return new Snapshot(layers, objects);
    }

    private static CommitAuthor Author() => new CommitAuthor(12, "Tham do");

    [Fact]
    public void BoCucThuMucSauInit()
    {
        var dir = RepoDir();
        LocalRepo.Init(dir, DefaultConfig());
        var files = Directory.EnumerateFiles(dir, "*", SearchOption.AllDirectories)
            .Select(f => f.Substring(dir.Length).TrimStart(Path.DirectorySeparatorChar)
                .Replace(Path.DirectorySeparatorChar, '/'))
            .OrderBy(f => f, StringComparer.Ordinal)
            .ToList();
        var expected = new List<string> { "config.json", "HEAD", "index.json", "sync.json" };
        expected.Sort(StringComparer.Ordinal);
        Assert.Equal(expected, files);
        Assert.True(Directory.Exists(Path.Combine(dir, "refs", "heads")));
        Assert.True(Directory.Exists(Path.Combine(dir, "refs", "remotes", "origin")));
        Assert.True(Directory.Exists(Path.Combine(dir, "objects")));
        Assert.True(Directory.Exists(Path.Combine(dir, "logs")));
    }

    [Fact]
    public void BoCucThuMucSauMotCommit()
    {
        var dir = RepoDir();
        var repo = LocalRepo.Init(dir, DefaultConfig());
        var hash = repo.CreateCommit(
            Snap(new KeyValuePair<string, SnapshotObject>(Oid1, new SnapshotObject("A", BlobA))),
            new List<string>(), Author(), "ban dau", Time1, "commit");
        Assert.Equal(hash, repo.Refs.ReadBranch("main"));
        Assert.True(File.Exists(Path.Combine(dir, "refs", "heads", "main")));
        Assert.True(repo.Objects.Has(hash));
        Assert.True(Reflog.Read(Path.Combine(dir, "logs", "HEAD")).Count >= 1);
        var commit = repo.ReadCommit(hash);
        Assert.Empty(commit.Parents);
        Assert.True(
            Directory.EnumerateFiles(Path.Combine(dir, "objects"), "*.json", SearchOption.AllDirectories).Count() >= 3,
            "phai co it nhat tree + commit");
    }

    [Fact]
    public void MoLaiKhoThayDungDuLieu()
    {
        var dir = RepoDir();
        var repo = LocalRepo.Init(dir, DefaultConfig());
        var hash = repo.CreateCommit(
            Snap(new KeyValuePair<string, SnapshotObject>(Oid1, new SnapshotObject("A", BlobA))),
            new List<string>(), Author(), "ban dau", Time1, "commit");

        var reopened = LocalRepo.Open(dir);
        Assert.Equal(hash, reopened.Refs.ReadHead().Hash);
        Assert.Equal("main", reopened.Refs.ReadHead().Branch);
        Assert.Equal("m", reopened.Config.Units);
        Assert.Equal(new List<string> { hash }, reopened.Log(hash, null));
        var snapshot = reopened.LoadSnapshot(hash);
        Assert.Equal(BlobA, snapshot.Objects[Oid1].Blob);
    }

    [Fact]
    public void CommitGocKhongCha()
    {
        var repo = LocalRepo.Init(RepoDir(), DefaultConfig());
        var hash = repo.CreateCommit(
            Snap(new KeyValuePair<string, SnapshotObject>(Oid1, new SnapshotObject("A", BlobA))),
            new List<string>(), Author(), "ban dau", Time1, "commit");
        var body = repo.Objects.Get(hash).Body;
        var parsed = TreeReader.ParseCommitBody(body);
        Assert.Empty(parsed.Parents);
        Assert.Equal(12, parsed.AuthorId);
        Assert.Equal("Tham do", parsed.AuthorName);
        Assert.Equal("ban dau", parsed.Message);
        Assert.Equal(Time1, parsed.Time);
    }

    [Fact]
    public void CommitThuongMotChaVaMergeHaiChaDungThuTu()
    {
        var repo = LocalRepo.Init(RepoDir(), DefaultConfig());
        var first = repo.CreateCommit(
            Snap(new KeyValuePair<string, SnapshotObject>(Oid1, new SnapshotObject("A", BlobA))),
            new List<string>(), Author(), "mot", Time1, "commit");
        var second = repo.CreateCommit(
            Snap(new KeyValuePair<string, SnapshotObject>(Oid1, new SnapshotObject("A", BlobB))),
            new List<string>(), Author(), "hai", Time1, "commit");
        Assert.Equal(new List<string> { first }, repo.ReadCommit(second).Parents);

        repo.Refs.WriteBranch("nhanh", first, "re nhanh");
        var merged = repo.CreateCommit(
            Snap(new KeyValuePair<string, SnapshotObject>(Oid2, new SnapshotObject("A", BlobA))),
            new List<string> { first }, Author(), "gop", Time1, "merge");
        Assert.Equal(new List<string> { second, first }, repo.ReadCommit(merged).Parents);
    }

    [Fact]
    public void TuChoiCommitKhongDoiCay()
    {
        var repo = LocalRepo.Init(RepoDir(), DefaultConfig());
        var snapshot = Snap(new KeyValuePair<string, SnapshotObject>(Oid1, new SnapshotObject("A", BlobA)));
        repo.CreateCommit(snapshot, new List<string>(), Author(), "mot", Time1, "commit");
        var error = Assert.Throws<CoreException>(() =>
            repo.CreateCommit(snapshot, new List<string>(), Author(), "hai", Time1, "commit"));
        Assert.Equal(CoreErrorCode.InvalidSnapshot, error.Code);
    }

    [Theory]
    [InlineData(0, "Ten", "msg", "2026-10-26T10:00:00Z")]
    [InlineData(12, "", "msg", "2026-10-26T10:00:00Z")]
    [InlineData(12, "Ten", "   ", "2026-10-26T10:00:00Z")]
    [InlineData(12, "Ten", "msg", "khong-phai-time")]
    [InlineData(12, "Ten", "msg", "2026-02-30T10:00:00Z")]
    public void TacGiaThoiGianLoiNhanSaiBiTuChoi(long id, string name, string message, string time)
    {
        var repo = LocalRepo.Init(RepoDir(), DefaultConfig());
        var error = Assert.Throws<CoreException>(() =>
            repo.CreateCommit(
                Snap(new KeyValuePair<string, SnapshotObject>(Oid1, new SnapshotObject("A", BlobA))),
                new List<string>(), new CommitAuthor(id, name), message, time, "commit"));
        Assert.Equal(CoreErrorCode.BadObject, error.Code);
    }

    [Fact]
    public void BaChaBiTuChoi()
    {
        var repo = LocalRepo.Init(RepoDir(), DefaultConfig());
        repo.CreateCommit(
            Snap(new KeyValuePair<string, SnapshotObject>(Oid1, new SnapshotObject("A", BlobA))),
            new List<string>(), Author(), "goc", Time1, "commit");
        var error = Assert.Throws<CoreException>(() =>
            repo.CreateCommit(
                Snap(new KeyValuePair<string, SnapshotObject>(Oid1, new SnapshotObject("A", BlobB))),
                new List<string> { new string('1', 64), new string('2', 64) },
                Author(), "msg", Time1, "commit"));
        Assert.Equal(CoreErrorCode.BadObject, error.Code);
    }

    [Fact]
    public void LogTheoThuTuDungVaGioiHan()
    {
        var repo = LocalRepo.Init(RepoDir(), DefaultConfig());
        var first = repo.CreateCommit(
            Snap(new KeyValuePair<string, SnapshotObject>(Oid1, new SnapshotObject("A", BlobA))),
            new List<string>(), Author(), "mot", Time1, "commit");
        var second = repo.CreateCommit(
            Snap(new KeyValuePair<string, SnapshotObject>(Oid1, new SnapshotObject("A", BlobB))),
            new List<string>(), Author(), "hai", Time1, "commit");
        Assert.Equal(new List<string> { second, first }, repo.Log(second, null));
        Assert.Equal(new List<string> { second }, repo.Log(second, 1));
        Assert.Equal(0, repo.Generation(first));
        Assert.Equal(1, repo.Generation(second));
        Assert.True(repo.GenerationCacheCount >= 2);
        Assert.Equal(1, repo.Generation(second));
    }

    [Fact]
    public void MergeBaseTrenDoThiReNhanh()
    {
        var repo = LocalRepo.Init(RepoDir(), DefaultConfig());
        var root = repo.CreateCommit(
            Snap(new KeyValuePair<string, SnapshotObject>(Oid1, new SnapshotObject("A", BlobA))),
            new List<string>(), Author(), "goc", Time1, "commit");
        var left = repo.CreateCommit(
            Snap(new KeyValuePair<string, SnapshotObject>(Oid1, new SnapshotObject("A", BlobB))),
            new List<string>(), Author(), "trai", Time1, "commit");
        repo.Refs.WriteBranch("phai", root, "re phai");
        repo.Refs.SetHeadToBranch("phai", "doi");
        var right = repo.CreateCommit(
            Snap(new KeyValuePair<string, SnapshotObject>(Oid2, new SnapshotObject("A", BlobA))),
            new List<string>(), Author(), "phai", Time1, "commit");
        Assert.Equal(root, repo.MergeBase(left, right));
    }

    [Fact]
    public void NgatGiuaChungKhongDeLaiRefTreo()
    {
        var dir = RepoDir();
        var repo = LocalRepo.Init(dir, DefaultConfig());
        var first = repo.CreateCommit(
            Snap(new KeyValuePair<string, SnapshotObject>(Oid1, new SnapshotObject("A", BlobA))),
            new List<string>(), Author(), "mot", Time1, "commit");

        // Gia lap: ghi object commit xong thi "chet" (khong cap nhat ref).
        var built = TreeBuilder.BuildTree(
            Snap(new KeyValuePair<string, SnapshotObject>(Oid1, new SnapshotObject("A", BlobB))));
        foreach (var treeObject in built.Objects)
            repo.Objects.Put(treeObject.Kind, treeObject.Body);
        var pending = LocalRepo.BuildCommitObject(built.Root, new List<string> { first }, Author(), "hai", Time1);
        repo.Objects.Put(ObjectKind.Commit, pending.Value);

        var reopened = LocalRepo.Open(dir);
        Assert.Equal(first, reopened.Refs.ReadHead().Hash);
        Assert.True(reopened.Objects.Has(pending.Key));
        Assert.Equal(new List<string> { first }, reopened.Log(first, null));
    }

    [Fact]
    public async Task HaiTacVuSongSongDeuKetThucNhatQuan()
    {
        var dir = RepoDir();
        var repo = LocalRepo.Init(dir, DefaultConfig());
        repo.CreateCommit(
            Snap(new KeyValuePair<string, SnapshotObject>(Oid1, new SnapshotObject("A", BlobA))),
            new List<string>(), Author(), "goc", Time1, "commit");

        var first = Task.Run(() =>
        {
            var r = LocalRepo.Open(dir);
            return r.CreateCommit(
                Snap(new KeyValuePair<string, SnapshotObject>(Oid1, new SnapshotObject("A", BlobB))),
                new List<string>(), Author(), "nhanh mot", Time1, "commit");
        });
        var second = Task.Run(() =>
        {
            var r = LocalRepo.Open(dir);
            return r.CreateCommit(
                Snap(new KeyValuePair<string, SnapshotObject>(Oid2, new SnapshotObject("A", BlobA))),
                new List<string>(), Author(), "nhanh hai", Time1, "commit");
        });
        await Task.WhenAll(first, second);

        var reopened = LocalRepo.Open(dir);
        var head = reopened.Refs.ReadHead().Hash;
        Assert.NotNull(head);
        var log = reopened.Log(head!, null);
        Assert.Equal(3, log.Count);
        // Lich su thang hang (khong mat commit nao).
        Assert.Contains(first.Result, log);
        Assert.Contains(second.Result, log);
    }

    [Fact]
    public void IndexSyncMergeHeadConflictsCoKieu()
    {
        var repo = LocalRepo.Init(RepoDir(), DefaultConfig());
        repo.WriteIndex(new Dictionary<string, IndexEntry>
        {
            [Oid1] = new IndexEntry { Handle = 42, Layer = "A", Blob = BlobA },
        });
        repo.WriteSync(new SyncState { Commit = new string('1', 64) });
        repo.WriteMergeHead(new string('2', 64));
        repo.WriteConflicts(new List<Conflict>
        {
            new Conflict(Oid1, null, ConflictKind.EditEdit,
                new ObjectState("A", BlobA), new ObjectState("A", BlobB), new ObjectState("A", BlobA)),
        });

        var reopened = LocalRepo.Open(RepoDir());
        var index = reopened.ReadIndex();
        Assert.Equal(42, index[Oid1].Handle);
        Assert.Equal("A", index[Oid1].Layer);
        Assert.Equal(BlobA, index[Oid1].Blob);
        Assert.Equal(new string('1', 64), reopened.ReadSync().Commit);
        Assert.Equal(new string('2', 64), reopened.ReadMergeHead());
        var conflicts = reopened.ReadConflicts();
        Assert.Single(conflicts);
        Assert.Equal(ConflictKind.EditEdit, conflicts[0].Kind);
        var theirs = Assert.IsType<ObjectState>(conflicts[0].Theirs);
        Assert.Equal(BlobA, theirs.Blob);

        reopened.WriteMergeHead(null);
        Assert.Null(LocalRepo.Open(RepoDir()).ReadMergeHead());
    }

    [Fact]
    public void ConfigFormatLaTuChoi()
    {
        var dir = RepoDir();
        LocalRepo.Init(dir, DefaultConfig());
        var configPath = Path.Combine(dir, "config.json");
        File.WriteAllText(configPath, "{\"remote\":null,\"trackedLayers\":[],\"units\":\"m\",\"autoSave\":true,\"format\":99}");
        Assert.Throws<CoreException>(() => LocalRepo.Open(dir));
    }
}
