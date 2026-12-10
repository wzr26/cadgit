using System;
using System.Collections.Generic;
using System.Linq;
using CadGit.Core;
using CadGit.Core.Repo;
using CadGit.Core.Wt;
using Newtonsoft.Json.Linq;
using Xunit;

namespace CadGit.Dxf.Tests;

/// <summary>
/// Vòng kín ổn định với ≥ 500 entity ngẫu nhiên (seed cố định): ghi → đọc lại →
/// hash không đổi, commit rồi status sạch, mở lại vẫn sạch.
/// </summary>
public class DxfRoundtripTests : DxfTestBase
{
    private sealed class Mulberry32
    {
        private uint _state;
        public Mulberry32(long seed) { _state = unchecked((uint)seed); }
        public double Next()
        {
            _state = unchecked(_state + 0x6D2B79F5u);
            uint t = _state;
            t = unchecked((t ^ (t >> 15)) * (t | 1u));
            t ^= unchecked(t + unchecked((t ^ (t >> 7)) * (t | 61u)));
            return (t ^ (t >> 14)) / 4294967296.0;
        }
    }

    private static double Q(double value) => Math.Round(value * 1000000.0) / 1000000.0;

    private static string NewOid(Mulberry32 random)
    {
        // UUID v4 viết thường: vá trực tiếp trên chuỗi hex (tránh thứ tự byte
        // little-endian của Guid .NET khi đặt bit version/variant).
        var chars = new char[32];
        for (int i = 0; i < 32; i++) chars[i] = "0123456789abcdef"[(int)(random.Next() * 16.0)];
        chars[12] = '4';
        chars[16] = '8';
        var hex = new string(chars);
        return hex.Substring(0, 8) + "-" + hex.Substring(8, 4) + "-" + hex.Substring(12, 4) + "-"
            + hex.Substring(16, 4) + "-" + hex.Substring(20, 12);
    }

    [Fact]
    public void VongKin500_NgauNhien_OnDinh()
    {
        const int count = 500;
        var random = new Mulberry32(20261027);
        string[] layers = { "A", "B", "C" };
        var layerInfos = new Dictionary<string, LayerInfo>();
        var ops = new List<WtOperation>();
        int created = 0;
        var kinds = new HashSet<string>();
        int guard = 0;
        while (created < count && guard++ < count * 20)
        {
            int kind = (int)(random.Next() * 10.0);
            string layer = layers[(int)(random.Next() * 3.0)];
            if (!layerInfos.ContainsKey(layer))
                layerInfos[layer] = new LayerInfo(layer, new LayerProps("aci:7", "continuous", "default", null));
            double x = Q(random.Next() * 2000.0 - 1000.0);
            double y = Q(random.Next() * 2000.0 - 1000.0);
            JObject geom;
            string type;
            switch (kind)
            {
                case 0:
                    type = "Line";
                    geom = new JObject { ["start"] = new JArray(x, y, 0.0), ["end"] = new JArray(Q(x + 9.5), y, 0.0) };
                    break;
                case 1:
                    type = "Point";
                    geom = new JObject { ["position"] = new JArray(x, y, 0.0) };
                    break;
                case 2:
                    type = "Circle";
                    geom = new JObject { ["center"] = new JArray(x, y, 0.0), ["radius"] = Q(0.5 + random.Next() * 50.0) };
                    break;
                case 3:
                    type = "Arc";
                    geom = new JObject
                    {
                        ["center"] = new JArray(x, y, 0.0),
                        ["radius"] = Q(0.5 + random.Next() * 50.0),
                        ["startAngle"] = random.Next() * 2.0 * Math.PI,
                        ["endAngle"] = random.Next() * 2.0 * Math.PI,
                    };
                    break;
                case 4:
                    type = "Ellipse";
                    geom = new JObject
                    {
                        ["center"] = new JArray(x, y, 0.0),
                        ["majorAxis"] = new JArray(Q(1.0 + random.Next() * 20.0), Q(random.Next() * 10.0), 0.0),
                        ["radiusRatio"] = 0.25 + random.Next() * 0.5,
                        ["closed"] = true,
                    };
                    break;
                case 5:
                    type = "LWPolyline";
                    geom = new JObject
                    {
                        ["vertices"] = new JArray(
                            new JArray(x, y, 0.0, 0.0, 0.0),
                            new JArray(Q(x + 3.25), y, 0.414213562, 0.0, 0.0),
                            new JArray(Q(x + 3.25), Q(y + 7.5), 0.0, 0.0, 0.0)),
                        ["closed"] = true,
                    };
                    break;
                case 6:
                    type = "Polyline2d";
                    geom = new JObject
                    {
                        ["vertices"] = new JArray(new JArray(x, y, 0.0), new JArray(Q(x + 4.0), Q(y + 1.0), 0.0)),
                    };
                    break;
                case 7:
                    type = "Polyline3d";
                    geom = new JObject
                    {
                        ["vertices"] = new JArray(new JArray(x, y, 0.0), new JArray(Q(x + 1.0), Q(y + 2.0), 3.0)),
                    };
                    break;
                case 8:
                    type = "Text";
                    geom = new JObject
                    {
                        ["position"] = new JArray(x, y, 0.0),
                        ["height"] = Q(1.0 + random.Next() * 5.0),
                        ["rotation"] = random.Next() * 2.0 * Math.PI,
                        ["contents"] = "Ký hiệu " + created,
                        ["style"] = "standard",
                    };
                    break;
                default:
                    type = "MText";
                    geom = new JObject
                    {
                        ["location"] = new JArray(x, y, 0.0),
                        ["height"] = Q(1.0 + random.Next() * 5.0),
                        ["rotation"] = 0.0,
                        ["contents"] = "Ghi chú\\P" + created,
                        ["style"] = "standard",
                        ["attachment"] = 1 + (created % 9),
                    };
                    break;
            }
            var props = new JObject { ["color"] = "bylayer", ["linetype"] = "bylayer", ["lineweight"] = "bylayer" };
            var oid = NewOid(random);
            // Bỏ qua entity mà core từ chối (giữ đúng vòng kín, không nới điều kiện).
            try
            {
                EntityConverter.ToBlob(new JObject { ["type"] = type, ["geom"] = geom, ["props"] = props });
            }
            catch (CoreException)
            {
                continue;
            }
            ops.Add(WtOperation.Create(oid, layer, type, geom, props));
            kinds.Add(type);
            created++;
        }
        Assert.Equal(count, ops.Count);
        Assert.True(kinds.Count >= 9, "thieu kieu entity: " + kinds.Count);

        var wtPath = WtPath();
        using (var wt = DxfWorkingTree.Create(wtPath, "m"))
        {
            foreach (var key in layerInfos.Keys.OrderBy(k => k, StringComparer.Ordinal))
                wt.ApplyOperations(new List<WtOperation> { WtOperation.CreateLayer(key, layerInfos[key]) });
            const int batch = 100;
            for (int i = 0; i < ops.Count; i += batch)
                wt.ApplyOperations(ops.Skip(i).Take(batch).ToList());
        }

        var before = new Dictionary<string, string>();
        using (var wt = DxfWorkingTree.Open(wtPath))
        {
            foreach (var entity in wt.ListEntities(new List<string>(layerInfos.Keys)))
                before[entity.Oid!] = EntityConverter.ToBlob(entity.ToWorkingTreeObject()).Hash;
        }
        Assert.Equal(count, before.Count);

        using (var wt = DxfWorkingTree.Open(wtPath))
        {
            foreach (var entity in wt.ListEntities(new List<string>(layerInfos.Keys)))
                Assert.Equal(before[entity.Oid!], EntityConverter.ToBlob(entity.ToWorkingTreeObject()).Hash);
        }

        var repo = LocalRepo.Init(RepoPath(), ConfigWith(layerInfos.Keys.ToArray()));
        List<string> ids;
        using (var wt = DxfWorkingTree.Open(wtPath))
        {
            var status = StatusService.Compute(repo, wt);
            ids = new List<string>();
            foreach (var item in status.Items) ids.Add(item.Id);
            var headSnapshot = new Snapshot(
                new SortedDictionary<string, LayerInfo>(Utf8StringComparer.Instance),
                new SortedDictionary<string, SnapshotObject>(Utf8StringComparer.Instance));
            var merged = CommitSelector.BuildSnapshot(headSnapshot, status.Items, ids);
            foreach (var oid in merged.Objects.Keys)
            {
                var (body, hash) = EntityConverter.ToBlob(FindEntity(wt, oid).ToWorkingTreeObject());
                if (hash == merged.Objects[oid].Blob)
                    repo.Objects.Put(ObjectKind.Blob, body);
            }
            var head = repo.CreateCommit(merged, new List<string>(), new CommitAuthor(12, "Kiểm thử"), "nap 500", Time1, "commit");
            wt.WriteSyncCommit(head);
        }
        using (var wt = DxfWorkingTree.Open(wtPath))
        {
            Assert.Empty(StatusService.Compute(repo, wt).Items);
        }
    }

    private static WtEntity FindEntity(DxfWorkingTree wt, string oid)
    {
        foreach (var entity in wt.ListEntities(new List<string> { "A", "B", "C" }))
        {
            if (entity.Oid == oid) return entity;
        }
        throw new InvalidOperationException("khong tim thay " + oid);
    }
}
