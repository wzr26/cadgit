using System.Collections.Generic;
using System.IO;
using System.Linq;
using CadGit.Core;
using CadGit.Core.Repo;
using CadGit.Core.Wt;
using netDxf;
using netDxf.Entities;
using Newtonsoft.Json.Linq;
using Xunit;

namespace CadGit.Dxf.Tests;

/// <summary>
/// Chống ghi mất dữ liệu (D37 quy tắc 2): file có proxy entity hoặc object lạ
/// (fixture `weird.dxf` tự dựng, chèn tay như probe lượt trước) thì mọi thao
/// tác ghi báo `lossy_write`, file gốc giữ nguyên từng byte; đọc và status
/// vẫn chạy bình thường.
/// </summary>
public class DxfLossyTests : DxfTestBase
{
    private string OpenWeird()
    {
        return CopyFixture("weird.dxf", WorkDir, "la.dxf");
    }

    [Fact]
    public void DocVaStatus_TrenFileLa_VanChay()
    {
        var path = OpenWeird();
        using var wt = DxfWorkingTree.Open(path);
        var repo = LocalRepo.Init(RepoPath(), ConfigWith("A"));
        // Proxy entity và XRECORD bị netDxf bỏ khi đọc: chỉ còn 9 entity thường
        // (đều New) + 1 mục layer-modified cho layer A (HEAD còn trống).
        var status = StatusService.Compute(repo, wt);
        Assert.Equal(10, status.Items.Count);
        Assert.Equal(9, status.Items.Count(i => i.Kind == StatusKind.New));
        Assert.Equal(StatusKind.LayerModified, status.Items.Single(i => i.Kind == StatusKind.LayerModified).Kind);
    }

    [Fact]
    public void GhiLenFileLa_BaoLossy_FileGiuNguyen()
    {
        var path = OpenWeird();
        var before = Sha256File(path);
        using (var wt = DxfWorkingTree.Open(path))
        {
            var ex = Assert.Throws<CoreException>(() => wt.ApplyOperations(new List<WtOperation>
            {
                WtOperation.CreateLayer("B", new LayerInfo("B", new LayerProps("aci:3", "dashed", "lw:25", null))),
            }));
            Assert.Equal(CoreErrorCode.LossyWrite, ex.Code);
        }
        Assert.Equal(before, Sha256File(path));
        using (var wt = DxfWorkingTree.Open(path))
        {
            var ex = Assert.Throws<CoreException>(() => wt.WriteSyncCommit(new string('b', 64)));
            Assert.Equal(CoreErrorCode.LossyWrite, ex.Code);
        }
        Assert.Equal(before, Sha256File(path));
    }

    [Fact]
    public void AssignOid_TrenFileLa_BaoLossy()
    {
        var path = OpenWeird();
        var before = Sha256File(path);
        using var wt = DxfWorkingTree.Open(path);
        var handle = wt.ListEntities(new List<string> { "A" }).First().Handle;
        var ex = Assert.Throws<CoreException>(() => wt.AssignOid(handle, Oid2));
        Assert.Equal(CoreErrorCode.LossyWrite, ex.Code);
        Assert.Equal(before, Sha256File(path));
    }

    [Fact]
    public void TextCanLe_KhiDoc_Unsupported_KhiAp_LossyWrite()
    {
        var path = WtPath();
        using (var wt = DxfWorkingTree.Create(path, "m"))
        {
            wt.ApplyOperations(new List<WtOperation> { WtOperation.CreateLayer("A", LayerA()) });
        }
        // Dựng Text căn lề bằng netDxf trực tiếp (DxfWorkingTree không tạo ra nó).
        {
            var doc = DxfDocument.Load(path)!;
            var layer = doc.Layers["A"];
            var text = new Text("Can le", new Vector3(5, 5, 0), 2.5)
            {
                Layer = layer,
                Alignment = TextAlignment.MiddleCenter,
            };
            doc.Entities.Add(text);
            doc.Save(path);
        }
        using (var wt = DxfWorkingTree.Open(path))
        {
            var single = Assert.Single(wt.ListEntities(new List<string> { "A" }));
            Assert.True(single.Unsupported);
            var ex = Assert.Throws<CoreException>(() => wt.ApplyOperations(new List<WtOperation>
            {
                WtOperation.Update(single.Handle, Oid1, "A", "Text", WtTextCanLe()["geom"]!, (JObject)WtTextCanLe()["props"]!),
            }));
            Assert.Equal(CoreErrorCode.LossyWrite, ex.Code);
        }
    }

    private static JObject WtTextCanLe()
    {
        return new JObject
        {
            ["type"] = "Text",
            ["geom"] = new JObject
            {
                ["position"] = new JArray(5.0, 5.0, 0.0),
                ["height"] = 2.5,
                ["rotation"] = 0.0,
                ["contents"] = "Can le",
                ["style"] = "standard",
                ["widthFactor"] = 1.0,
                ["oblique"] = 0.0,
                ["hAlign"] = 2,
                ["vAlign"] = 1,
                ["alignPoint"] = new JArray(5.0, 5.0, 0.0),
            },
            ["props"] = new JObject { ["color"] = "bylayer", ["linetype"] = "bylayer", ["lineweight"] = "bylayer" },
        };
    }
}
