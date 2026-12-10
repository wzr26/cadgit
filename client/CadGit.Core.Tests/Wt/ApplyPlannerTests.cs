using System.Collections.Generic;
using CadGit.Core.Repo;
using CadGit.Core.Wt;
using Newtonsoft.Json.Linq;
using Xunit;

namespace CadGit.Core.Tests.Wt;

/// <summary>Test ApplyPlanner: tính thao tác đưa bản vẽ về snapshot đích.</summary>
public class ApplyPlannerTests : WtTestBase
{
    private static WtEntity Entity(string handle, string? oid, string layer, string type, JObject geom)
    {
        return new WtEntity(handle, layer, oid, type, geom,
            new JObject { ["color"] = "bylayer", ["linetype"] = "bylayer", ["lineweight"] = "bylayer" }, false);
    }

    private static JObject LineGeom(double x2)
    {
        return new JObject { ["start"] = new JArray(1.0, 2.0, 0.0), ["end"] = new JArray(x2, 2.0, 0.0) };
    }

    private static Dictionary<string, LayerInfo> CurrentLayers()
    {
        return new Dictionary<string, LayerInfo> { ["A"] = LayerA() };
    }

    private static Snapshot Target(params KeyValuePair<string, SnapshotObject>[] objects)
    {
        return Snap(new Dictionary<string, LayerInfo> { ["A"] = LayerA() }, objects);
    }

    [Fact]
    public void TaoMoi_KemTaoLayer()
    {
        var target = Snap(LayersAB(), new KeyValuePair<string, SnapshotObject>(Oid1, new SnapshotObject("B", LineBlob(5.0))));
        var bodies = new Dictionary<string, string> { [LineBlob(5.0)] = LineBody(5.0) };
        var ops = CadGit.Core.Wt.ApplyPlanner.Plan(
            new List<WtEntity>(), CurrentLayers(),
            target, hash => bodies.TryGetValue(hash, out var body) ? body : null);
        Assert.Equal(2, ops.Count);
        Assert.Equal(CadGit.Core.Wt.WtOperationKind.CreateLayer, ops[0].Kind);
        Assert.Equal("B", ops[0].Key);
        Assert.Equal(CadGit.Core.Wt.WtOperationKind.Create, ops[1].Kind);
        Assert.Equal(Oid1, ops[1].Oid);
    }

    [Fact]
    public void SuaTaiCho_GiuHandle()
    {
        var oldBlob = LineBlob(5.0);
        var newBlob = LineBlob(9.0);
        var bodies = new Dictionary<string, string> { [newBlob] = LineBody(9.0) };
        var current = new List<WtEntity> { Entity("101", Oid1, "A", "Line", LineGeom(5.0)) };
        var target = Target(new KeyValuePair<string, SnapshotObject>(Oid1, new SnapshotObject("A", newBlob)));
        var ops = CadGit.Core.Wt.ApplyPlanner.Plan(current, CurrentLayers(), target,
            hash => bodies.TryGetValue(hash, out var body) ? body : null);
        Assert.Single(ops);
        Assert.Equal(CadGit.Core.Wt.WtOperationKind.Update, ops[0].Kind);
        Assert.Equal("101", ops[0].Handle);
        Assert.Equal(Oid1, ops[0].Oid);
    }

    [Fact]
    public void DoiLayer_Thanh_ChangeLayer()
    {
        var blob = LineBlob(5.0);
        var bodies = new Dictionary<string, string> { [blob] = LineBody(5.0) };
        var current = new List<WtEntity> { Entity("101", Oid1, "A", "Line", LineGeom(5.0)) };
        var target = Snap(LayersAB(), new KeyValuePair<string, SnapshotObject>(Oid1, new SnapshotObject("B", blob)));
        var ops = CadGit.Core.Wt.ApplyPlanner.Plan(current, LayersAB(), target,
            hash => bodies.TryGetValue(hash, out var body) ? body : null);
        Assert.Single(ops);
        Assert.Equal(CadGit.Core.Wt.WtOperationKind.ChangeLayer, ops[0].Kind);
        Assert.Equal("B", ops[0].Layer);
    }

    [Fact]
    public void XoaEntity_Thanh_Delete()
    {
        var current = new List<WtEntity> { Entity("101", Oid1, "A", "Line", LineGeom(5.0)) };
        var target = Target();
        var ops = CadGit.Core.Wt.ApplyPlanner.Plan(current, CurrentLayers(), target, hash => null);
        Assert.Single(ops);
        Assert.Equal(CadGit.Core.Wt.WtOperationKind.Delete, ops[0].Kind);
        Assert.Equal("101", ops[0].Handle);
    }

    [Fact]
    public void DoiKieu_XoaRoiTaoLai_GiuOid()
    {
        var newBlob = CircleBlob();
        var bodies = new Dictionary<string, string> { [newBlob] = CircleBody() };
        var current = new List<WtEntity> { Entity("101", Oid1, "A", "Line", LineGeom(5.0)) };
        var target = Target(new KeyValuePair<string, SnapshotObject>(Oid1, new SnapshotObject("A", newBlob)));
        var ops = CadGit.Core.Wt.ApplyPlanner.Plan(current, CurrentLayers(), target,
            hash => bodies.TryGetValue(hash, out var body) ? body : null);
        Assert.Equal(2, ops.Count);
        Assert.Equal(CadGit.Core.Wt.WtOperationKind.Delete, ops[0].Kind);
        Assert.Equal(CadGit.Core.Wt.WtOperationKind.Create, ops[1].Kind);
        Assert.Equal(Oid1, ops[1].Oid);
        Assert.Equal("Circle", ops[1].Type);
    }

    [Fact]
    public void GiongHet_KhongOp()
    {
        var blob = LineBlob(5.0);
        var bodies = new Dictionary<string, string> { [blob] = LineBody(5.0) };
        var current = new List<WtEntity> { Entity("101", Oid1, "A", "Line", LineGeom(5.0)) };
        var target = Target(new KeyValuePair<string, SnapshotObject>(Oid1, new SnapshotObject("A", blob)));
        var ops = CadGit.Core.Wt.ApplyPlanner.Plan(current, CurrentLayers(), target,
            hash => bodies.TryGetValue(hash, out var body) ? body : null);
        Assert.Empty(ops);
    }

    [Fact]
    public void BlobThieu_BaoLoi()
    {
        var current = new List<WtEntity>();
        var target = Target(new KeyValuePair<string, SnapshotObject>(Oid1, new SnapshotObject("A", BlobA)));
        var error = Assert.Throws<CoreException>(() =>
            CadGit.Core.Wt.ApplyPlanner.Plan(current, CurrentLayers(), target, hash => null));
        Assert.Equal(CoreErrorCode.BadObject, error.Code);
    }

    [Fact]
    public void EntityMoiKhongOid_DuocGiuNguyen()
    {
        var current = new List<WtEntity> { Entity("101", null, "A", "Line", LineGeom(5.0)) };
        var target = Target();
        var ops = CadGit.Core.Wt.ApplyPlanner.Plan(current, CurrentLayers(), target, hash => null);
        Assert.Empty(ops);
    }

    [Fact]
    public void DoiPropsLayer_Thanh_UpdateLayerProps()
    {
        var current = new Dictionary<string, LayerInfo> { ["A"] = LayerA() };
        var changed = new LayerInfo("A", new LayerProps("aci:1", "continuous", "default", null));
        var target = Snap(new Dictionary<string, LayerInfo> { ["A"] = changed });
        var ops = CadGit.Core.Wt.ApplyPlanner.Plan(new List<WtEntity>(), current, target, hash => null);
        Assert.Single(ops);
        Assert.Equal(CadGit.Core.Wt.WtOperationKind.UpdateLayerProps, ops[0].Kind);
        Assert.Equal("aci:1", ops[0].Info!.Props.Color);
    }

    private static string LineBlob(double x2)
    {
        var entity = new JObject
        {
            ["type"] = "Line",
            ["geom"] = LineGeom(x2),
            ["props"] = new JObject { ["color"] = "bylayer", ["linetype"] = "bylayer", ["lineweight"] = "bylayer" },
        };
        return EntityConverter.ToBlob(entity).Hash;
    }

    private static string LineBody(double x2)
    {
        var entity = new JObject
        {
            ["type"] = "Line",
            ["geom"] = LineGeom(x2),
            ["props"] = new JObject { ["color"] = "bylayer", ["linetype"] = "bylayer", ["lineweight"] = "bylayer" },
        };
        return EntityConverter.ToBlob(entity).Body;
    }

    private static string CircleBlob()
    {
        var entity = new JObject
        {
            ["type"] = "Circle",
            ["geom"] = new JObject { ["center"] = new JArray(0.0, 0.0, 0.0), ["radius"] = 2.5 },
            ["props"] = new JObject { ["color"] = "bylayer", ["linetype"] = "bylayer", ["lineweight"] = "bylayer" },
        };
        return EntityConverter.ToBlob(entity).Hash;
    }

    private static string CircleBody()
    {
        var entity = new JObject
        {
            ["type"] = "Circle",
            ["geom"] = new JObject { ["center"] = new JArray(0.0, 0.0, 0.0), ["radius"] = 2.5 },
            ["props"] = new JObject { ["color"] = "bylayer", ["linetype"] = "bylayer", ["lineweight"] = "bylayer" },
        };
        return EntityConverter.ToBlob(entity).Body;
    }
}
