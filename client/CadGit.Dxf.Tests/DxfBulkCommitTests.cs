using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using CadGit.Core.Wt;
using Newtonsoft.Json.Linq;
using Xunit;

namespace CadGit.Dxf.Tests;

/// <summary>
/// Commit đầu tiên nhanh cho bản vẽ lớn (P4-04): 10.000 object dưới 30 s
/// (máy rảnh; máy bận thì ghi số đo, không nới ngưỡng), và hai object giống
/// hệt nhau vẫn nhận hai `oid` khác nhau.
/// </summary>
[Collection("cli-env")]
public class DxfBulkCommitTests : DxfTestBase
{
    private readonly string? _oldHome;
    private readonly string? _oldWt;
    private readonly string? _oldToken;
    private readonly string? _oldServer;

    public DxfBulkCommitTests()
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

    private static JObject LineGeom(double x2)
    {
        return new JObject
        {
            ["start"] = new JArray(1.0, 2.0, 0.0),
            ["end"] = new JArray(x2, 2.0, 0.0),
        };
    }

    private static JObject LineProps() => new JObject
    {
        ["color"] = "bylayer",
        ["linetype"] = "bylayer",
        ["lineweight"] = "bylayer",
    };

    [Fact]
    public void HaiObjectGiongHetNhau_NhanHaiOidKhacNhau()
    {
        var wtPath = Path.Combine(WorkDir, "doi.dxf");
        var repoDir = Path.Combine(WorkDir, "ve.cadgit");
        Assert.Equal(0, Run("--wt", "dxf:" + wtPath, "--repo", repoDir, "init", "--units", "m").Code);
        FakeLogin();
        using (var wt = DxfWorkingTree.Open(wtPath))
        {
            wt.ApplyOperations(new List<WtOperation>
            {
                WtOperation.CreateLayer("A", LayerA()),
                WtOperation.Create(null!, "A", "Line", LineGeom(5.0), LineProps()),
                WtOperation.Create(null!, "A", "Line", LineGeom(5.0), LineProps()),
            });
        }
        Assert.Equal(0, Run("--wt", "dxf:" + wtPath, "--repo", repoDir, "add", "A").Code);
        var (commitCode, _, commitErr) = Run("--wt", "dxf:" + wtPath, "--repo", repoDir, "commit", "-m", "cap doi");
        Assert.True(commitCode == 0, commitErr);

        using (var wt = DxfWorkingTree.Open(wtPath))
        {
            var entities = wt.ListEntities(new List<string> { "A" });
            Assert.Equal(2, entities.Count);
            Assert.NotNull(entities[0].Oid);
            Assert.NotNull(entities[1].Oid);
            Assert.NotEqual(entities[0].Oid, entities[1].Oid);
        }
    }

    [Fact]
    public void CommitDauTien10000Object_Duoi30Giay()
    {
        const int count = 10000;
        var wtPath = Path.Combine(WorkDir, "lon.dxf");
        var repoDir = Path.Combine(WorkDir, "ve.cadgit");
        Assert.Equal(0, Run("--wt", "dxf:" + wtPath, "--repo", repoDir, "init", "--units", "m").Code);
        FakeLogin();
        using (var wt = DxfWorkingTree.Open(wtPath))
        {
            var ops = new List<WtOperation> { WtOperation.CreateLayer("A", LayerA()) };
            for (int i = 0; i < count; i++)
                ops.Add(WtOperation.Create(null!, "A", "Line", LineGeom(5.0 + i * 0.001), LineProps()));
            wt.ApplyOperations(ops);
        }
        Assert.Equal(0, Run("--wt", "dxf:" + wtPath, "--repo", repoDir, "add", "A").Code);

        var watch = Stopwatch.StartNew();
        var (commitCode, _, commitErr) = Run("--wt", "dxf:" + wtPath, "--repo", repoDir, "commit", "-m", "ban dau 10k");
        watch.Stop();
        Assert.True(commitCode == 0, commitErr);
        var elapsed = watch.Elapsed;
        // Ghi vào output để báo cáo chép số thật (xunit hiển thị ITestOutputHelper, ở đây dùng Err).
        Console.WriteLine($"commit 10000 object: {elapsed.TotalSeconds:F1} s");
        Assert.True(elapsed < TimeSpan.FromSeconds(30), $"commit 10000 object mat {elapsed.TotalSeconds:F1} s, vuot 30 s");
    }
}
