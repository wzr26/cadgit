using System.Collections.Generic;
using System.Linq;
using CadGit.Core;
using CadGit.Core.Wt;
using Newtonsoft.Json.Linq;
using Xunit;

namespace CadGit.Dxf.Tests;

/// <summary>Tạo/sửa/xóa entity và layer, sync commit trên layer 0.</summary>
public class DxfWriteTests : DxfTestBase
{
    private DxfWorkingTree NewDrawing()
    {
        return DxfWorkingTree.Create(WtPath(), "m");
    }

    [Fact]
    public void Init_MacDinh()
    {
        using var wt = NewDrawing();
        Assert.Equal("m", wt.Units);
        Assert.Null(wt.ReadSyncCommit());
        Assert.Empty(wt.ListEntities(new List<string> { "A" }));
    }

    [Fact]
    public void UnitsKhongHoTro_BaoLoi()
    {
        Assert.Throws<CoreException>(() => DxfWorkingTree.Create(WtPath(), "furlong"));
    }

    [Fact]
    public void AssignOid_RoiDocLai()
    {
        using var wt = NewDrawing();
        wt.ApplyOperations(new List<WtOperation>
        {
            WtOperation.CreateLayer("A", LayerA()),
            WtOperation.Create(Oid1, "A", "Line", WtLine(5.0)["geom"]!, (JObject)WtLine(5.0)["props"]!),
        });
        var handle = wt.ListEntities(new List<string> { "A" }).Single().Handle;
        wt.AssignOid(handle, Oid2);
        using var reopened = DxfWorkingTree.Open(WtPath());
        Assert.Equal(Oid2, reopened.ListEntities(new List<string> { "A" }).Single().Oid);
    }

    [Fact]
    public void SyncCommit_GhiDocLai_XoaDuoc()
    {
        using var wt = NewDrawing();
        var hash = new string('a', 64);
        wt.WriteSyncCommit(hash);
        using (var reopened = DxfWorkingTree.Open(WtPath()))
            Assert.Equal(hash, reopened.ReadSyncCommit());
        wt.WriteSyncCommit(null);
        using (var reopened = DxfWorkingTree.Open(WtPath()))
            Assert.Null(reopened.ReadSyncCommit());
    }

    [Fact]
    public void ApplyUpdate_SuaTaiCho_GiuHandle()
    {
        using var wt = NewDrawing();
        wt.ApplyOperations(new List<WtOperation>
        {
            WtOperation.CreateLayer("A", LayerA()),
            WtOperation.Create(Oid1, "A", "Line", WtLine(5.0)["geom"]!, (JObject)WtLine(5.0)["props"]!),
        });
        var handle = wt.ListEntities(new List<string> { "A" }).Single().Handle;
        wt.ApplyOperations(new List<WtOperation>
        {
            WtOperation.Update(handle, Oid1, "A", "Line", WtLine(9.0)["geom"]!, (JObject)WtLine(9.0)["props"]!),
        });
        using var reopened = DxfWorkingTree.Open(WtPath());
        var single = Assert.Single(reopened.ListEntities(new List<string> { "A" }));
        Assert.Equal(handle, single.Handle);
        Assert.Equal(BlobOf(WtLine(9.0)), BlobOf(single.ToWorkingTreeObject()));
    }

    [Fact]
    public void ApplyDelete_Va_ChangeLayer()
    {
        using var wt = NewDrawing();
        wt.ApplyOperations(new List<WtOperation>
        {
            WtOperation.CreateLayer("A", LayerA()),
            WtOperation.CreateLayer("B", new LayerInfo("B", new LayerProps("aci:3", "dashed", "lw:25", null))),
            WtOperation.Create(Oid1, "A", "Line", WtLine(5.0)["geom"]!, (JObject)WtLine(5.0)["props"]!),
            WtOperation.Create(Oid2, "A", "Line", WtLine(6.0)["geom"]!, (JObject)WtLine(6.0)["props"]!),
        });
        var first = wt.ListEntities(new List<string> { "A" }).First(e => e.Oid == Oid1);
        var second = wt.ListEntities(new List<string> { "A" }).First(e => e.Oid == Oid2);
        wt.ApplyOperations(new List<WtOperation>
        {
            WtOperation.ChangeLayer(first.Handle, Oid1, "B"),
            WtOperation.Delete(second.Handle, Oid2),
        });
        using var reopened = DxfWorkingTree.Open(WtPath());
        Assert.Empty(reopened.ListEntities(new List<string> { "A" }));
        var moved = Assert.Single(reopened.ListEntities(new List<string> { "B" }));
        Assert.Equal(Oid1, moved.Oid);
    }

    [Fact]
    public void UpdateLayerProps_DoiMau()
    {
        using var wt = NewDrawing();
        wt.ApplyOperations(new List<WtOperation> { WtOperation.CreateLayer("A", LayerA()) });
        wt.ApplyOperations(new List<WtOperation>
        {
            WtOperation.UpdateLayerProps("A", new LayerInfo("A", new LayerProps("aci:3", "dashed", "lw:25", null))),
        });
        using var reopened = DxfWorkingTree.Open(WtPath());
        Assert.Equal("aci:3", reopened.ListLayers()["A"].Props.Color);
    }
}
