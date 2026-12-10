using System;
using System.Collections.Generic;
using System.IO;
using CadGit.Core.Wt;
using Newtonsoft.Json.Linq;
using Xunit;

namespace CadGit.Dxf.Tests;

/// <summary>
/// `DxfWorkingTree.ImportFrom` (P4-04): nhập DXF do AutoCAD lưu, không sửa
/// file nguồn, chỉ chép object được hỗ trợ ở model space.
/// </summary>
public class DxfImportTests : DxfTestBase
{
    private string CopyAcadFixture()
    {
        return CopyFixture("acad-mini.dxf", WorkDir, "nguon.dxf");
    }

    [Fact]
    public void ImportAcad_NguonKhongDoi_CopyDuocLineCircle()
    {
        var source = CopyAcadFixture();
        var before = Sha256File(source);
        var dest = WtPath("nhap.dxf");
        using (var wt = DxfWorkingTree.Create(dest, "in"))
        {
            var result = wt.ImportFrom(source, new DxfImportOptions());
            Assert.True(result.Copied >= 3, "mong doi it nhat 2 Line + 1 Circle, duoc " + result.Copied);
            Assert.True(result.CopiedLayers.Count > 0);
            // Khoi Label Block co INSERT: khong explode thi bo qua.
            Assert.True(result.SkippedByType.ContainsKey("INSERT"));
        }
        Assert.Equal(before, Sha256File(source));
    }

    [Fact]
    public void ImportDonViTheoNguon_KhiKhongTruyenUnits()
    {
        var source = CopyAcadFixture();
        Assert.Equal("in", DxfWorkingTree.ReadUnits(source));
    }

    [Fact]
    public void ImportLocLayer_ChiChepLayerDuocChon()
    {
        var source = CopyAcadFixture();
        var dest = WtPath("loc.dxf");
        using (var wt = DxfWorkingTree.Create(dest, "in"))
        {
            var result = wt.ImportFrom(source, new DxfImportOptions { Layers = new List<string> { "KHONG-CO" } });
            Assert.Equal(0, result.Copied);
        }
    }

    [Fact]
    public void ImportTuChoiDichDaCoDuLieu()
    {
        var source = CopyAcadFixture();
        var dest = WtPath("dich.dxf");
        using (var wt = DxfWorkingTree.Create(dest, "in"))
        {
            wt.ApplyOperations(new List<WtOperation> { WtOperation.CreateLayer("A", LayerA()) });
            var ex = Assert.Throws<CadGit.Core.CoreException>(() =>
                wt.ImportFrom(source, new DxfImportOptions()));
            Assert.Contains("đã có dữ liệu", ex.Message);
        }
    }

    [Fact]
    public void ImportExplodeBlocks_TachInsert()
    {
        // Dung netDxf dung Block + Insert (khong can AutoCAD).
        var source = Path.Combine(WorkDir, "khoi.dxf");
        var doc = new netDxf.DxfDocument();
        var block = new netDxf.Blocks.Block("B1");
        block.Entities.Add(new netDxf.Entities.Line(new netDxf.Vector3(0, 0, 0), new netDxf.Vector3(3, 0, 0)));
        block.Entities.Add(new netDxf.Entities.Line(new netDxf.Vector3(0, 0, 0), new netDxf.Vector3(0, 4, 0)));
        doc.Blocks.Add(block);
        var insert = new netDxf.Entities.Insert(block);
        insert.Layer = doc.Layers["0"];
        doc.Entities.Add(insert);
        Assert.True(doc.Save(source));

        var plain = WtPath("tron.dxf");
        using (var wt = DxfWorkingTree.Create(plain, "m"))
        {
            var result = wt.ImportFrom(source, new DxfImportOptions { Layers = new List<string> { "0" } });
            Assert.Equal(0, result.Copied);
            Assert.Equal(1, result.SkippedByType["INSERT"]);
        }

        var exploded = WtPath("tach.dxf");
        using (var wt = DxfWorkingTree.Create(exploded, "m"))
        {
            var result = wt.ImportFrom(source, new DxfImportOptions
            {
                Layers = new List<string> { "0" },
                ExplodeBlocks = true,
            });
            Assert.Equal(2, result.Copied);
        }
    }
}
