using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Threading;
using CadGit.Core;
using CadGit.Core.Repo;
using CadGit.Core.Wt;
using Newtonsoft.Json.Linq;
using Xunit;

namespace CadGit.Dxf.Tests;

/// <summary>
/// `Fact` AutoCAD: chỉ chạy trên Windows khi có `accoreconsole.exe`;
/// thiếu thì báo bỏ qua có chủ đích (theo mẫu `IntegrationFactAttribute`, P2-05).
/// </summary>
public sealed class AutoCadFactAttribute : Xunit.FactAttribute
{
    public AutoCadFactAttribute()
    {
        if (!System.Runtime.InteropServices.RuntimeInformation.IsOSPlatform(System.Runtime.InteropServices.OSPlatform.Windows))
            Skip = "Bo qua: test AutoCAD chi chay tren Windows.";
        else if (!System.IO.File.Exists(@"C:\Program Files\Autodesk\AutoCAD 2024\accoreconsole.exe"))
            Skip = "Bo qua: khong thay accoreconsole.exe (AutoCAD 2024).";
    }
}

/// <summary>
/// Kiểm tra bằng AutoCAD thật (`accoreconsole.exe`): DXF do cadgit ghi mở được,
/// `DXFOUT` rồi đọc lại bằng DxfWorkingTree thì oid/điểm đồng bộ còn nguyên,
/// `status` sạch. Không nạp DLL của cadgit vào AutoCAD nên Smart App Control
/// không ảnh hưởng. Chạy trên Windows; tự bỏ qua khi thiếu accoreconsole.
/// </summary>
[Trait("Category", "AutoCAD")]
public class DxfAccoreTests : DxfTestBase
{
    private const string AccorePath = @"C:\Program Files\Autodesk\AutoCAD 2024\accoreconsole.exe";

    [AutoCadFact]
    public void AcadMoDuoc_Dxfout_RoiDocLai_Sach()
    {

        var inPath = Path.Combine(WorkDir, "vao.dxf");
        var outPath = Path.Combine(WorkDir, "ra.dxf");
        var scrPath = Path.Combine(WorkDir, "chay.scr");

        string head;
        using (var wt = DxfWorkingTree.Create(inPath, "m"))
        {
            wt.ApplyOperations(new List<WtOperation>
            {
                WtOperation.CreateLayer("A", LayerA()),
                WtOperation.Create(Oid1, "A", "Line", WtLine(5.0)["geom"]!, (JObject)WtLine(5.0)["props"]!),
                WtOperation.Create(Oid2, "A", "Circle", CircleGeom(), (JObject)WtLine(5.0)["props"]!),
            });
            var repo = LocalRepo.Init(RepoPath(), ConfigWith("A"));
            var status = StatusService.Compute(repo, wt);
            var ids = status.Items.Select(i => i.Id).ToList();
            var empty = new Snapshot(
                new SortedDictionary<string, LayerInfo>(Utf8StringComparer.Instance),
                new SortedDictionary<string, SnapshotObject>(Utf8StringComparer.Instance));
            var merged = CommitSelector.BuildSnapshot(empty, status.Items, ids);
            foreach (var oid in merged.Objects.Keys)
            {
                var entity = wt.ListEntities(new List<string> { "A" }).First(e => e.Oid == oid);
                var (body, hash) = EntityConverter.ToBlob(entity.ToWorkingTreeObject());
                if (hash == merged.Objects[oid].Blob)
                    repo.Objects.Put(ObjectKind.Blob, body);
            }
            head = repo.CreateCommit(merged, new List<string>(), new CommitAuthor(12, "Kiểm thử"), "nap", Time1, "commit");
            wt.WriteSyncCommit(head);
        }

        File.WriteAllText(scrPath,
            "_OPEN \"" + inPath + "\"\r\n" +
            "_DXFOUT \"" + outPath + "\"\r\n" +
            "16\r\n" +
            "_QUIT\r\n" +
            "_Y\r\n");
        RunAccore(scrPath, outPath, TimeSpan.FromSeconds(180));
        Assert.True(File.Exists(outPath), "accoreconsole khong tao ra file out.dxf");

        using (var wt = DxfWorkingTree.Open(outPath))
        {
            var entities = wt.ListEntities(new List<string> { "A" });
            Assert.Equal(2, entities.Count);
            var byOid = entities.ToDictionary(e => e.Oid!);
            Assert.True(byOid.ContainsKey(Oid1));
            Assert.True(byOid.ContainsKey(Oid2));
            Assert.Equal(head, wt.ReadSyncCommit());
            var repo = LocalRepo.Open(RepoPath());
            Assert.Empty(StatusService.Compute(repo, wt).Items);
        }
    }

    private static JObject CircleGeom()
    {
        return new JObject
        {
            ["center"] = new JArray(10.0, 10.0, 0.0),
            ["radius"] = 2.5,
        };
    }

    private static void RunAccore(string scriptPath, string outPath, TimeSpan timeout)
    {
        // accoreconsole tự động hóa đôi khi không ghi file ra (không ổn định
        // khi vừa khởi động); thử lại tối đa 3 lần, lần cuối mới báo lỗi kèm log.
        // Khẳng định cuối vẫn chặt như cũ, không nới điều kiện.
        Exception? lastError = null;
        for (int attempt = 1; attempt <= 3; attempt++)
        {
            try
            {
                RunAccoreOnce(scriptPath, timeout);
                var info = new FileInfo(outPath);
                if (info.Exists && info.Length > 0) return;
                lastError = new InvalidOperationException("accoreconsole exit 0 nhung khong tao ra file out (lan " + attempt + ")");
            }
            catch (InvalidOperationException ex)
            {
                lastError = ex;
            }
            catch (Xunit.Sdk.XunitException ex)
            {
                lastError = ex;
            }
            Thread.Sleep(2000);
        }
        throw new Xunit.Sdk.XunitException("accoreconsole that bai ca 3 lan. Lan cuoi: " + lastError?.Message);
    }

    private static void RunAccoreOnce(string scriptPath, TimeSpan timeout)
    {
        using var process = new Process();
        process.StartInfo = new ProcessStartInfo
        {
            FileName = AccorePath,
            Arguments = "/s \"" + scriptPath + "\" /l en-US",
            UseShellExecute = false,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            CreateNoWindow = true,
        };
        var output = new System.Text.StringBuilder();
        process.OutputDataReceived += (_, e) => { if (e.Data != null) output.AppendLine(e.Data); };
        process.ErrorDataReceived += (_, e) => { if (e.Data != null) output.AppendLine(e.Data); };
        if (!process.Start())
            throw new InvalidOperationException("khong chay duoc accoreconsole.exe");
        process.BeginOutputReadLine();
        process.BeginErrorReadLine();
        if (!process.WaitForExit((int)timeout.TotalMilliseconds))
        {
            try { process.Kill(true); } catch (InvalidOperationException) { }
            throw new Xunit.Sdk.XunitException("accoreconsole qua thoi gian " + timeout.TotalSeconds + " giay. Output:\n" + output);
        }
        if (process.ExitCode != 0)
            throw new Xunit.Sdk.XunitException("accoreconsole exit " + process.ExitCode + ". Output:\n" + output);
    }
}
