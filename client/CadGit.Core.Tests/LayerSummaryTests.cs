using System.Collections.Generic;
using CadGit.Core.Repo;
using CadGit.Core.Tests.Repo;
using Xunit;

namespace CadGit.Core.Tests;

/// <summary>Test tóm tắt thay đổi theo layer (P5-12); số liệu tính tay từ snapshot nhỏ tự dựng (fixture).</summary>
public class LayerSummaryTests : RepoTestBase
{
    private static string Blob(char c) => new string(c, 64);

    private static string Oid(int n) => "3f2a9c10-7b1e-4d2a-9c55-" + n.ToString("D12");

    private static LayerInfo Info(string name, string color = "aci:7", string? description = null) =>
        new LayerInfo(name, new LayerProps(color, "continuous", "default", description));

    private static Snapshot Snap(
        IEnumerable<LayerInfo> layers, params (int oid, string layer, char blob)[] objects)
    {
        var layerMap = new SortedDictionary<string, LayerInfo>(Utf8StringComparer.Instance);
        foreach (var layer in layers) layerMap[layer.Name] = layer;
        var objectMap = new SortedDictionary<string, SnapshotObject>(Utf8StringComparer.Instance);
        foreach (var o in objects) objectMap[Oid(o.oid)] = new SnapshotObject(o.layer, Blob(o.blob));
        return new Snapshot(layerMap, objectMap);
    }

    private static readonly LayerInfo HienTrang = Info("HIEN_TRANG");
    private static readonly LayerInfo ThietKe = Info("THIET_KE");

    private static ChangeSummary Summarize(Snapshot from, Snapshot to) =>
        LayerSummary.Compute(Diff.DiffSnapshots(from, to), null);

    [Fact]
    public void KhongDoiGiLaRong()
    {
        var snap = Snap(new[] { HienTrang }, (1, "HIEN_TRANG", 'a'));
        var summary = Summarize(snap, snap);
        Assert.True(summary.IsEmpty);
        Assert.Empty(summary.Layers);
    }

    [Fact]
    public void ThemSuaXoaTinhTay()
    {
        // from: o1..o6 trong HIEN_TRANG. to: o1,o2 giữ; o3,o4,o5 đổi blob; o6 bị xóa; thêm o7,o8.
        var from = Snap(new[] { HienTrang },
            (1, "HIEN_TRANG", 'a'), (2, "HIEN_TRANG", 'a'), (3, "HIEN_TRANG", 'a'),
            (4, "HIEN_TRANG", 'a'), (5, "HIEN_TRANG", 'a'), (6, "HIEN_TRANG", 'a'));
        var to = Snap(new[] { HienTrang },
            (1, "HIEN_TRANG", 'a'), (2, "HIEN_TRANG", 'a'), (3, "HIEN_TRANG", 'b'),
            (4, "HIEN_TRANG", 'b'), (5, "HIEN_TRANG", 'b'),
            (7, "HIEN_TRANG", 'c'), (8, "HIEN_TRANG", 'c'));
        var summary = Summarize(from, to);
        var entry = Assert.Single(summary.Layers);
        Assert.Equal(2, entry.Added);
        Assert.Equal(3, entry.Modified);
        Assert.Equal(1, entry.Deleted);
        Assert.Equal(0, entry.MovedIn);
        Assert.Equal(0, entry.MovedOut);
        Assert.Equal("HIEN_TRANG: +2, sửa 3, −1", entry.Format());
    }

    [Fact]
    public void ChuyenLayerTinhVaoVaRaOHaiLayer()
    {
        var from = Snap(new[] { HienTrang, ThietKe }, (1, "HIEN_TRANG", 'a'), (2, "HIEN_TRANG", 'a'));
        var to = Snap(new[] { HienTrang, ThietKe }, (1, "THIET_KE", 'a'), (2, "HIEN_TRANG", 'a'));
        var summary = Summarize(from, to);
        Assert.Equal(2, summary.Layers.Count);
        Assert.Equal("HIEN_TRANG: chuyển ra 1", summary.Layers[0].Format());
        Assert.Equal("THIET_KE: chuyển vào 1", summary.Layers[1].Format());
    }

    [Fact]
    public void SuaKemDoiLayerTinhSuaOLayerMoiVaChuyenRaChuyenVao()
    {
        var from = Snap(new[] { HienTrang, ThietKe }, (1, "HIEN_TRANG", 'a'));
        var to = Snap(new[] { HienTrang, ThietKe }, (1, "THIET_KE", 'b'));
        var summary = Summarize(from, to);
        Assert.Equal("HIEN_TRANG: chuyển ra 1", summary.Layers[0].Format());
        Assert.Equal("THIET_KE: sửa 1, chuyển vào 1", summary.Layers[1].Format());
    }

    [Fact]
    public void DoiThuocTinhLayerKhongDoiObject()
    {
        var from = Snap(new[] { Info("HIEN_TRANG", "aci:7") }, (1, "HIEN_TRANG", 'a'));
        var to = Snap(new[] { Info("HIEN_TRANG", "aci:1") }, (1, "HIEN_TRANG", 'a'));
        var summary = Summarize(from, to);
        var entry = Assert.Single(summary.Layers);
        Assert.True(entry.PropsChanged);
        Assert.Equal("HIEN_TRANG: đổi thuộc tính layer", entry.Format());
    }

    [Fact]
    public void LayerMoiKhongCoObjectVanDuocBao()
    {
        var from = Snap(new[] { HienTrang }, (1, "HIEN_TRANG", 'a'));
        var to = Snap(new[] { HienTrang, ThietKe }, (1, "HIEN_TRANG", 'a'));
        var summary = Summarize(from, to);
        var entry = Assert.Single(summary.Layers);
        Assert.Equal("THIET_KE: layer mới", entry.Format());
    }

    [Fact]
    public void TacGiaTheoLayerTuTungCommit()
    {
        var s0 = Snap(new[] { HienTrang, ThietKe }, (1, "HIEN_TRANG", 'a'));
        var s1 = Snap(new[] { HienTrang, ThietKe }, (1, "HIEN_TRANG", 'a'), (2, "HIEN_TRANG", 'a'));
        var s2 = Snap(new[] { HienTrang, ThietKe },
            (1, "HIEN_TRANG", 'a'), (2, "HIEN_TRANG", 'a'), (3, "THIET_KE", 'a'));
        var perCommit = new List<CommitDiff>
        {
            new CommitDiff("tham-do", Diff.DiffSnapshots(s0, s1)),
            new CommitDiff("thiet-ke", Diff.DiffSnapshots(s1, s2)),
        };
        var summary = LayerSummary.Compute(Diff.DiffSnapshots(s0, s2), perCommit);
        Assert.Equal(2, summary.CommitCount);
        Assert.Equal(new[] { "tham-do", "thiet-ke" }, summary.Authors);
        Assert.Equal("HIEN_TRANG: +1 (tham-do)", summary.Layers[0].Format());
        Assert.Equal("THIET_KE: +1 (thiet-ke)", summary.Layers[1].Format());
        Assert.Equal(3, summary.FormatLines().Count);
        Assert.Equal("Thay đổi theo layer từ 2 commit mới (tham-do, thiet-ke):", summary.FormatLines()[0]);
    }

    [Fact]
    public void ForRemoteTrenKhoThatGopHaiBen()
    {
        var repo = LocalRepo.Init(RepoDir(), DefaultConfig());
        var author = new CommitAuthor(1, "a");
        string t = "2026-11-25T10:00:00Z";
        var baseHash = repo.CreateCommit(
            Snap(new[] { HienTrang, ThietKe }, (1, "HIEN_TRANG", 'a')), new List<string>(), author, "g", t, "commit");
        // Nhánh remote (do tham-do): thêm o2 vào HIEN_TRANG.
        var remoteHash = BuildOn(repo, baseHash, "remote", new CommitAuthor(2, "tham-do"),
            Snap(new[] { HienTrang, ThietKe }, (1, "HIEN_TRANG", 'a'), (2, "HIEN_TRANG", 'b')));
        // Nhánh cục bộ: thêm o3 vào THIET_KE.
        repo.Refs.WriteBranch("main", baseHash, "reset");
        var localHash = repo.CreateCommit(
            Snap(new[] { HienTrang, ThietKe }, (1, "HIEN_TRANG", 'a'), (3, "THIET_KE", 'c')),
            new List<string>(), author, "c", t, "commit");

        var summary = LayerSummary.ForRemote(repo, localHash, remoteHash);
        Assert.NotNull(summary);
        Assert.Equal(1, summary!.CommitCount);
        // Chỉ phần remote đóng góp: không lẫn o3 của nhánh cục bộ.
        var entry = Assert.Single(summary.Layers);
        Assert.Equal("HIEN_TRANG: +1 (tham-do)", entry.Format());

        Assert.Null(LayerSummary.ForRemote(repo, localHash, localHash));
        Assert.Null(LayerSummary.ForRemote(repo, remoteHash, baseHash));
    }

    private static string BuildOn(LocalRepo repo, string parent, string branch, CommitAuthor author, Snapshot snap)
    {
        repo.Refs.WriteBranch("main", parent, "reset");
        var hash = repo.CreateCommit(snap, new List<string>(), author, "r", "2026-11-25T11:00:00Z", "commit");
        repo.Refs.WriteBranch(branch, hash, "branch");
        return hash;
    }
}
