using System.Collections.Generic;
using System.IO;
using System.Threading.Tasks;
using CadGit.Core.Sync;
using Xunit;

namespace CadGit.E2E.Scenarios;

/// <summary>
/// Nhập DXF ngoài rồi commit, push (P4-04, E2E-Dxf): ba lệnh đưa bản vẽ thật
/// của AutoCAD lên server, không cần script ngoài.
/// </summary>
[Collection("e2e")]
[Trait("Category", "E2E-Dxf")]
public class DxfImportScenarios
{
    private readonly E2EFixture _fx;

    public DxfImportScenarios(E2EFixture fx)
    {
        _fx = fx;
    }

    private static string FixturePath(string name)
    {
        var dir = new DirectoryInfo(System.AppContext.BaseDirectory);
        while (dir != null)
        {
            var candidate = Path.Combine(dir.FullName, "client", "CadGit.Dxf.Tests", "fixtures", name);
            if (File.Exists(candidate)) return candidate;
            dir = dir.Parent;
        }
        throw new FileNotFoundException("Khong tim thay fixture " + name);
    }

    [Fact]
    public async Task D11_NhapDxfNgoai_CommitPushLenServer()
    {
        using var a = await _fx.CreateVirtualUserAsync("d11a", "dxf11", "dxf");
        await a.CreateRepoAsync("d11");
        a.SetRemote(a.Login, "d11");

        // Fixture AutoCAD de $INSUNITS = inches: dong bo don vi repo + ban ve.
        a.Repo.Config.Units = "in";
        a.Repo.SaveConfig();
        File.Delete(a.WtPath);
        Dxf.DxfWorkingTree.Create(a.WtPath, "in").Dispose();
        a.ReloadWt();

        // Nhập DXF do AutoCAD lưu: file nguồn không bị sửa.
        var source = FixturePath("acad-mini.dxf");
        var before = System.Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(File.OpenRead(source))).ToLowerInvariant();
        Dxf.DxfImportResult imported;
        using (var wt = Dxf.DxfWorkingTree.Open(a.WtPath))
        {
            imported = wt.ImportFrom(source, new Dxf.DxfImportOptions());
        }
        Assert.True(imported.Copied >= 3, "mong doi it nhat 2 Line + 1 Circle, duoc " + imported.Copied);
        var after = System.Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(File.OpenRead(source))).ToLowerInvariant();
        Assert.Equal(before, after);

        // Nạp lại working tree (phiên bản trong bộ nhớ của VirtualUser còn trống).
        a.ReloadWt();
        foreach (var layer in imported.CopiedLayers)
            a.EnsureLayerTracked(layer);
        await a.CommitAllAsync("nhap ban ve AutoCAD");
        var snap = a.Repo.LoadSnapshot(a.Repo.Refs.ReadHead().Hash!);
        Assert.Equal(imported.Copied, snap.Objects.Count);
        var pushed = await a.PushAsync();
        Assert.True(pushed.Pushed);
    }
}
