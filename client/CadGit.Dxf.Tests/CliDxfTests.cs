using System;
using System.Collections.Generic;
using System.IO;
using CadGit.Core.Wt;
using Newtonsoft.Json.Linq;
using Xunit;

namespace CadGit.Dxf.Tests;

/// <summary>
/// CLI với `--wt dxf:` (P4-02): init tạo DXF thật, add/status/commit/log chạy
/// qua `DxfWorkingTree`. Chạy trong tiến trình như `CliTests` của P2-06.
/// </summary>
[Collection("cli-env")]
public class CliDxfTests : DxfTestBase
{
    private readonly string? _oldHome;
    private readonly string? _oldWt;
    private readonly string? _oldToken;
    private readonly string? _oldServer;

    public CliDxfTests()
    {
        _oldHome = Environment.GetEnvironmentVariable("CADGIT_HOME");
        _oldWt = Environment.GetEnvironmentVariable("CADGIT_WT");
        _oldToken = Environment.GetEnvironmentVariable("CADGIT_TOKEN");
        _oldServer = Environment.GetEnvironmentVariable("CADGIT_SERVER");
        Environment.SetEnvironmentVariable("CADGIT_HOME", Path.Combine(WorkDir, "home"));
        Environment.SetEnvironmentVariable("CADGIT_WT", "dxf:" + Path.Combine(WorkDir, "ban-ve.dxf"));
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
    public void InitDxf_RoiStatusSach()
    {
        Assert.Equal(0, Run("init", "--units", "m").Code);
        Assert.True(File.Exists(Path.Combine(WorkDir, "ban-ve.dxf")));
        var (code, stdout, _) = Run("status");
        Assert.Equal(0, code);
        Assert.True(string.IsNullOrWhiteSpace(stdout));
    }

    [Fact]
    public void AddDxf_RoiCommit_LogThay()
    {
        Assert.Equal(0, Run("init", "--units", "m").Code);
        FakeLogin();
        var wtPath = Path.Combine(WorkDir, "ban-ve.dxf");
        using (var wt = DxfWorkingTree.Open(wtPath))
        {
            wt.ApplyOperations(new List<WtOperation> { WtOperation.CreateLayer("A", LayerA()) });
        }
        Assert.Equal(0, Run("add", "A").Code);

        using (var wt = DxfWorkingTree.Open(wtPath))
        {
            wt.ApplyOperations(new List<WtOperation>
            {
                WtOperation.Create(Oid1, "A", "Line",
                    new JObject
                    {
                        ["start"] = new JArray(1.0, 2.0, 0.0),
                        ["end"] = new JArray(5.0, 2.0, 0.0),
                    },
                    new JObject { ["color"] = "bylayer", ["linetype"] = "bylayer", ["lineweight"] = "bylayer" }),
            });
        }

        var (statusCode, statusOut, _) = Run("status");
        Assert.Equal(0, statusCode);
        Assert.Contains("new", statusOut);

        var (commitCode, _, _) = Run("commit", "-m", "ban dau dxf");
        Assert.Equal(0, commitCode);

        var (logCode, logOut, _) = Run("log");
        Assert.Equal(0, logCode);
        Assert.Contains("ban dau dxf", logOut);

        var (diffCode, diffOut, _) = Run("diff");
        Assert.Equal(0, diffCode);
        Assert.True(string.IsNullOrWhiteSpace(diffOut));
    }
}
