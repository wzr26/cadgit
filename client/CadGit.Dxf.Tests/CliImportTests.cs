using System;
using System.IO;
using Xunit;

namespace CadGit.Dxf.Tests;

/// <summary>
/// CLI `import` và `remote set` (P4-04): nhập DXF ngoài rồi commit; gắn remote
/// thay cho sửa `config.json` tay. Chạy trong tiến trình như `CliDxfTests`.
/// </summary>
[Collection("cli-env")]
public class CliImportTests : DxfTestBase
{
    private readonly string? _oldHome;
    private readonly string? _oldWt;
    private readonly string? _oldToken;
    private readonly string? _oldServer;

    public CliImportTests()
    {
        _oldHome = Environment.GetEnvironmentVariable("CADGIT_HOME");
        _oldWt = Environment.GetEnvironmentVariable("CADGIT_WT");
        _oldToken = Environment.GetEnvironmentVariable("CADGIT_TOKEN");
        _oldServer = Environment.GetEnvironmentVariable("CADGIT_SERVER");
        Environment.SetEnvironmentVariable("CADGIT_HOME", Path.Combine(WorkDir, "home"));
        Environment.SetEnvironmentVariable("CADGIT_WT", null);
        Environment.SetEnvironmentVariable("CADGIT_TOKEN", null);
        Environment.SetEnvironmentVariable("CADGIT_SERVER", null);
    }

    public override void Dispose()
    {
        Environment.SetEnvironmentVariable("CADGIT_HOME", _oldHome);
        Environment.SetEnvironmentVariable("CADGIT_WT", _oldWt);
        Environment.SetEnvironmentVariable("CADGIT_TOKEN", _oldToken);
        Environment.SetEnvironmentVariable("CADGIT_SERVER", _oldServer);
        base.Dispose();
    }

    private static (int Code, string Out, string Err) Run(params string[] args)
    {
        var stdout = new StringWriter();
        var stderr = new StringWriter();
        int code = CadGit.Cli.CliApp.Run(args, stdout, stderr);
        return (code, stdout.ToString(), stderr.ToString());
    }

    private static void FakeLogin()
    {
        var config = new CadGit.Cli.CliConfig { Server = "http://x", AuthorId = 12, AuthorName = "a" };
        config.Save();
    }

    [Fact]
    public void ImportRoiCommit_RaCommitDauTien()
    {
        var source = CopyFixture("acad-mini.dxf", WorkDir, "nguon.dxf");
        var before = Sha256File(source);
        var dest = Path.Combine(WorkDir, "ban-ve.dxf");
        var repoDir = Path.Combine(WorkDir, "ve.cadgit");

        var (importCode, importOut, importErr) = Run(
            "--wt", "dxf:" + dest, "--repo", repoDir,
            "import", source);
        Assert.True(importCode == 0, importErr);
        Assert.Contains("Đã nhập", importOut);
        Assert.True(File.Exists(dest));

        FakeLogin();
        var (statusCode, statusOut, _) = Run("--wt", "dxf:" + dest, "--repo", repoDir, "status");
        Assert.Equal(0, statusCode);
        Assert.Contains("new", statusOut);

        var (commitCode, commitOut, commitErr) = Run(
            "--wt", "dxf:" + dest, "--repo", repoDir, "commit", "-m", "nhap ban ve AutoCAD");
        Assert.True(commitCode == 0, commitErr);
        Assert.Contains("Đã commit", commitOut);

        var (logCode, logOut, _) = Run("--wt", "dxf:" + dest, "--repo", repoDir, "log");
        Assert.Equal(0, logCode);
        Assert.Contains("nhap ban ve AutoCAD", logOut);

        Assert.Equal(before, Sha256File(source));
    }

    [Fact]
    public void ImportSaiDonVi_BaoLoiRoRang()
    {
        var source = CopyFixture("acad-mini.dxf", WorkDir, "nguon.dxf");
        var dest = Path.Combine(WorkDir, "ban-ve.dxf");
        var (code, _, err) = Run(
            "--wt", "dxf:" + dest, "--repo", Path.Combine(WorkDir, "ve.cadgit"),
            "import", source, "--units", "doi");
        Assert.NotEqual(0, code);
        Assert.Contains("đơn vị", err);
    }

    [Fact]
    public void RemoteSet_GhiVaoConfig()
    {
        var dest = Path.Combine(WorkDir, "ban-ve.dxf");
        var repoDir = Path.Combine(WorkDir, "ve.cadgit");
        Assert.Equal(0, Run("--wt", "dxf:" + dest, "--repo", repoDir, "init", "--units", "m").Code);
        var (code, stdout, err) = Run("--wt", "dxf:" + dest, "--repo", repoDir, "remote", "set", "mo-than-a/hien-trang");
        Assert.True(code == 0, err);
        Assert.Contains("mo-than-a/hien-trang", stdout);
        var repo = CadGit.Core.Repo.LocalRepo.Open(repoDir);
        Assert.Equal("mo-than-a", repo.Config.Remote!.Owner);
        Assert.Equal("hien-trang", repo.Config.Remote!.Repo);
    }

    [Fact]
    public void RemoteSet_SaiDinhDang_BaoLoi()
    {
        var dest = Path.Combine(WorkDir, "ban-ve.dxf");
        var repoDir = Path.Combine(WorkDir, "ve.cadgit");
        Assert.Equal(0, Run("--wt", "dxf:" + dest, "--repo", repoDir, "init", "--units", "m").Code);
        var (code, _, err) = Run("--wt", "dxf:" + dest, "--repo", repoDir, "remote", "set", "khong-dau-gach");
        Assert.NotEqual(0, code);
        Assert.Contains("owner", err);
    }

    [Fact]
    public void InitVoiRemote_GanRemoteNgay()
    {
        var dest = Path.Combine(WorkDir, "ban-ve.dxf");
        var repoDir = Path.Combine(WorkDir, "ve.cadgit");
        var (code, _, err) = Run(
            "--wt", "dxf:" + dest, "--repo", repoDir,
            "init", "--units", "m", "--remote", "mo-than-a/hien-trang");
        Assert.True(code == 0, err);
        var repo = CadGit.Core.Repo.LocalRepo.Open(repoDir);
        Assert.Equal("mo-than-a", repo.Config.Remote!.Owner);
    }
}
