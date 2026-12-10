using System.Collections.Generic;
using System.IO;
using CadGit.Core.Repo;
using Xunit;

namespace CadGit.Core.Tests.Repo;

/// <summary>Test ref: HEAD, nhánh, remote, reflog, tên nhánh.</summary>
public class RefStoreTests : RepoTestBase
{
    private LocalRepo Opened()
    {
        return LocalRepo.Init(RepoDir(), DefaultConfig());
    }

    [Fact]
    public void InitHeadTroNhanhMainChuaCoCommit()
    {
        var repo = Opened();
        Assert.Equal("ref: refs/heads/main", File.ReadAllText(Path.Combine(RepoDir(), "HEAD")).Trim());
        var head = repo.Refs.ReadHead();
        Assert.Null(head.Hash);
        Assert.Equal("main", head.Branch);
    }

    [Theory]
    [InlineData("a")]
    [InlineData("main")]
    [InlineData("feature/x")]
    [InlineData("a-b_c.d/e")]
    [InlineData("X1")]
    public void TenNhanhHopLeDuocChapNhan(string name)
    {
        Assert.True(RefStore.IsValidBranchName(name), name);
    }

    [Theory]
    [InlineData("")]
    [InlineData("-a")]
    [InlineData("a//b")]
    [InlineData("a..b")]
    [InlineData("a.lock")]
    [InlineData("a.")]
    public void TenNhanhKhongHopLeBiTuChoi(string name)
    {
        Assert.False(RefStore.IsValidBranchName(name), name);
        var repo = Opened();
        Assert.Throws<CoreException>(() => repo.Refs.WriteBranch(name, new string('1', 64), "ghi"));
    }

    [Fact]
    public void GhiVaDocNhanh()
    {
        var repo = Opened();
        Assert.Null(repo.Refs.ReadBranch("main"));
        repo.Refs.WriteBranch("main", new string('1', 64), "khoi tao");
        Assert.Equal(new string('1', 64), repo.Refs.ReadBranch("main"));
        var head = repo.Refs.ReadHead();
        Assert.Equal(new string('1', 64), head.Hash);
        Assert.Equal("main", head.Branch);
    }

    [Fact]
    public void HeadTachRoi()
    {
        var repo = Opened();
        repo.Refs.SetHeadDetached(new string('2', 64), "tach");
        var head = repo.Refs.ReadHead();
        Assert.Equal(new string('2', 64), head.Hash);
        Assert.Null(head.Branch);
    }

    [Fact]
    public void KhongXoaDuocNhanhDangCheckout()
    {
        var repo = Opened();
        repo.Refs.WriteBranch("main", new string('1', 64), "khoi tao");
        var error = Assert.Throws<CoreException>(() => repo.Refs.DeleteBranch("main"));
        Assert.Equal(CoreErrorCode.InvalidSnapshot, error.Code);
    }

    [Fact]
    public void XoaNhanhKhacDuoc()
    {
        var repo = Opened();
        repo.Refs.WriteBranch("main", new string('1', 64), "khoi tao");
        repo.Refs.WriteBranch("phu", new string('2', 64), "tao phu");
        repo.Refs.DeleteBranch("phu");
        Assert.Null(repo.Refs.ReadBranch("phu"));
        Assert.Equal(new List<string> { "main" }, repo.Refs.ListBranches());
    }

    [Fact]
    public void LietKeNhanhLongNhau()
    {
        var repo = Opened();
        repo.Refs.WriteBranch("main", new string('1', 64), "khoi tao");
        repo.Refs.WriteBranch("feature/x", new string('2', 64), "tao x");
        Assert.Equal(new List<string> { "feature/x", "main" }, repo.Refs.ListBranches());
    }

    [Fact]
    public void RemoteDocGhiLietKe()
    {
        var repo = Opened();
        Assert.Null(repo.Refs.ReadRemote("main"));
        repo.Refs.WriteRemote("main", new string('3', 64));
        Assert.Equal(new string('3', 64), repo.Refs.ReadRemote("main"));
        Assert.Equal(new List<string> { "main" }, repo.Refs.ListRemotes());
    }

    [Fact]
    public void ReflogGhiMoiLanHeadDoi()
    {
        var repo = Opened();
        repo.Refs.WriteBranch("main", new string('1', 64), "khoi tao tu tap kiem");
        var entries = Reflog.Read(Path.Combine(RepoDir(), "logs", "HEAD"));
        Assert.Single(entries);
        Assert.Equal(Reflog.ZeroHash, entries[0].OldHash);
        Assert.Equal(new string('1', 64), entries[0].NewHash);
        Assert.Equal("khoi tao tu tap kiem", entries[0].Note);
    }
}
