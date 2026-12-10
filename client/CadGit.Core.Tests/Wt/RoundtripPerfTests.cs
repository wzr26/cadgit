using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using CadGit.Core.Repo;
using CadGit.Core.Wt;
using Newtonsoft.Json.Linq;
using Xunit;

namespace CadGit.Core.Tests.Wt;

/// <summary>
/// Vòng kín lượng tử → áp → đọc lại (plan §6.2: không được sinh `modified` giả)
/// và hiệu năng status (T4). Fixture sinh từ `entities.json` (dữ liệu thật của
/// vector, chỉ jitter số và đổi layer/props/handle/oid; ghi rõ ở đây).
/// </summary>
public class RoundtripPerfTests : WtTestBase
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

    private static readonly JArray Templates = LoadTemplates();

    private static JArray LoadTemplates()
    {
        var path = Path.Combine(VectorLoader.FindVectorsRoot(), "canonical", "entities.json");
        using var reader = new Newtonsoft.Json.JsonTextReader(new StringReader(File.ReadAllText(path)))
        {
            DateParseHandling = Newtonsoft.Json.DateParseHandling.None,
            FloatParseHandling = Newtonsoft.Json.FloatParseHandling.Double,
        };
        return (JArray)JToken.Load(reader);
    }

    private static readonly string[] ColorPool = new[] { "bylayer", "byblock", "aci:1", "aci:200", "aci:255", "rgb:1,2,3", "rgb:255,128,0" };
    private static readonly string[] LinetypePool = new[] { "bylayer", "byblock", "continuous", "dashed", "dotted" };
    private static readonly string[] LineweightPool = new[] { "bylayer", "byblock", "default", "lw:0", "lw:25", "lw:211" };

    private static double Delta(Mulberry32 random, double range) => (random.Next() * 2.0 - 1.0) * range;
    private static double Scale(Mulberry32 random) => 0.5 + random.Next();

    private static double D(JToken? token) => ((JValue)token!).Value<double>();

    private static void JitterPoint(JArray point, Mulberry32 random, double range)
    {
        for (int i = 0; i < point.Count; i++)
            point[i] = D(point[i]) + Delta(random, range);
    }

    private static double JitterNumber(double value, Mulberry32 random, double range)
        => value + Delta(random, range);

    /// <summary>Sinh entity working tree hợp lệ từ mẫu vector (giữ nguyên tính hợp lệ).</summary>
    private static JObject GenerateEntity(JObject template, int index, Mulberry32 random)
    {
        var entity = (JObject)template.DeepClone();
        var type = (string)entity["type"]!;
        var geom = (JObject)entity["geom"]!;

        double coord() => Delta(random, 50.0);
        switch (type)
        {
            case "Line":
                JitterPoint((JArray)geom["start"]!, random, 50.0);
                JitterPoint((JArray)geom["end"]!, random, 50.0);
                break;
            case "Point":
                JitterPoint((JArray)geom["position"]!, random, 50.0);
                break;
            case "Circle":
                JitterPoint((JArray)geom["center"]!, random, 50.0);
                geom["radius"] = D(geom["radius"]) * Scale(random);
                break;
            case "Arc":
                JitterPoint((JArray)geom["center"]!, random, 50.0);
                geom["radius"] = D(geom["radius"]) * Scale(random);
                geom["startAngle"] = JitterNumber(D(geom["startAngle"]), random, 0.5);
                geom["endAngle"] = JitterNumber(D(geom["endAngle"]), random, 0.5);
                break;
            case "Ellipse":
                // Giữ nguyên radiusRatio và tham số (ranh giới closed 1e-9).
                foreach (var key in new[] { "center", "majorAxis" })
                {
                    var point = (JArray)geom[key]!;
                    for (int i = 0; i < point.Count; i++)
                        point[i] = D(point[i]) * Scale(random);
                }
                break;
            case "LWPolyline":
                foreach (var vertex in (JArray)geom["vertices"]!)
                {
                    var v = (JArray)vertex;
                    v[0] = D(v[0]) + coord();
                    v[1] = D(v[1]) + coord();
                }
                if (geom["elevation"] != null)
                    geom["elevation"] = D(geom["elevation"]) + coord();
                break;
            case "Polyline2d":
                foreach (var vertex in (JArray)geom["vertices"]!)
                {
                    var v = (JArray)vertex;
                    v[0] = D(v[0]) + coord();
                    v[1] = D(v[1]) + coord();
                }
                if (geom["elevation"] != null)
                    geom["elevation"] = D(geom["elevation"]) + coord();
                break;
            case "Polyline3d":
                foreach (var vertex in (JArray)geom["vertices"]!)
                    JitterPoint((JArray)vertex, random, 50.0);
                break;
            case "Text":
                JitterPoint((JArray)geom["position"]!, random, 50.0);
                geom["height"] = D(geom["height"]) * Scale(random);
                geom["rotation"] = JitterNumber(D(geom["rotation"]), random, 0.5);
                if (geom["alignPoint"] != null)
                    JitterPoint((JArray)geom["alignPoint"]!, random, 50.0);
                break;
            case "MText":
                JitterPoint((JArray)geom["location"]!, random, 50.0);
                geom["height"] = D(geom["height"]) * Scale(random);
                geom["rotation"] = JitterNumber(D(geom["rotation"]), random, 0.5);
                break;
            default:
                throw new InvalidOperationException("Kieu mau la: " + type);
        }

        if (entity["props"] == null)
            entity["props"] = new JObject();
        var props = (JObject)entity["props"]!;
        props["color"] = ColorPool[(int)(random.Next() * ColorPool.Length)];
        props["linetype"] = LinetypePool[(int)(random.Next() * LinetypePool.Length)];
        props["lineweight"] = LineweightPool[(int)(random.Next() * LineweightPool.Length)];

        entity["handle"] = "E" + index;
        entity["layer"] = index % 2 == 0 ? "A" : "B";
        entity["xdata"] = new JObject { ["oid"] = string.Format("00000000-0000-4000-8000-{0:000000000000}", index) };
        return entity;
    }

    [Fact]
    public void VongKin_ApSnapshot_DocLai_DungHash()
    {
        const int count = 600;
        var random = new Mulberry32(20261026);
        var entities = new JArray();
        var seenTypes = new HashSet<string>();
        for (int i = 0; i < count; i++)
        {
            var template = (JObject)Templates[i % Templates.Count]!["in"]!;
            var entity = GenerateEntity(template, i, random);
            seenTypes.Add((string)entity["type"]!);
            entities.Add(entity);
        }
        Assert.Equal(10, seenTypes.Count);

        // Snapshot đích từ chính các entity này.
        var repo = LocalRepo.Init(RepoPath(), ConfigWith("A", "B"));
        var layers = new JObject
        {
            ["A"] = new JObject { ["name"] = "A", ["props"] = new JObject { ["color"] = "aci:7", ["linetype"] = "continuous", ["lineweight"] = "default" } },
            ["B"] = new JObject { ["name"] = "B", ["props"] = new JObject { ["color"] = "aci:3", ["linetype"] = "dashed", ["lineweight"] = "lw:25" } },
        };
        var snapshotToken = new JObject { ["layers"] = layers, ["objects"] = new JObject() };
        var objects = (JObject)snapshotToken["objects"]!;
        foreach (var item in entities)
        {
            var entry = (JObject)item;
            var wtObject = new JObject
            {
                ["type"] = entry["type"]!.DeepClone(),
                ["geom"] = entry["geom"]!.DeepClone(),
                ["props"] = entry["props"]!.DeepClone(),
            };
            var (body, hash) = EntityConverter.ToBlob(wtObject);
            repo.Objects.Put(ObjectKind.Blob, body);
            var oid = (string)((JObject)entry["xdata"]!)["oid"]!;
            objects[oid] = new JObject { ["layer"] = entry["layer"]!.DeepClone(), ["blob"] = hash };
        }
        var target = SnapshotValidator.Validate(snapshotToken);

        var head = repo.CreateCommit(target, new List<string>(), Author(), "nap 600", Time1, "commit");

        // Bản vẽ trống → áp snapshot đích → đọc lại phải ra đúng hash.
        var path = WtPath();
        WriteWtFile(path, new JObject(), new JArray(), null);
        var wt = JsonWorkingTree.Open(path);
        var plan = CadGit.Core.Wt.ApplyPlanner.Plan(
            wt.ListEntities(new List<string> { "A", "B" }),
            wt.ListLayers(), target, hash => repo.Objects.Has(hash) ? repo.Objects.Get(hash).Body : null);
        wt.ApplyOperations(plan);
        wt.WriteSyncCommit(head);

        var reread = JsonWorkingTree.Open(path).ListEntities(new List<string> { "A", "B" });
        Assert.Equal(count, reread.Count);
        foreach (var entity in reread)
        {
            var again = EntityConverter.ToBlob(entity.ToWorkingTreeObject()).Hash;
            Assert.Equal(target.Objects[entity.Oid!].Blob, again);
        }
        Assert.Empty(StatusService.Compute(repo, JsonWorkingTree.Open(path)).Items);
    }

    [Fact]
    public void Status10000_Duoi3Giay()
    {
        const int count = 10000;
        var repo = LocalRepo.Init(RepoPath(), ConfigWith("A"));
        var path = WtPath();
        var entities = new JArray();
        var objects = new JObject();
        for (int i = 0; i < count; i++)
        {
            var oid = string.Format("00000000-0000-4000-8000-{0:000000000000}", i);
            var geom = new JObject
            {
                ["start"] = new JArray(i * 1.0, 2.0, 0.0),
                ["end"] = new JArray(i * 1.0 + 5.0, 2.0, 0.0),
            };
            var wtObject = new JObject
            {
                ["type"] = "Line",
                ["geom"] = geom,
                ["props"] = new JObject { ["color"] = "bylayer", ["linetype"] = "bylayer", ["lineweight"] = "bylayer" },
            };
            var blob = EntityConverter.ToBlob(wtObject).Hash;
            objects[oid] = new JObject { ["layer"] = "A", ["blob"] = blob };
            entities.Add(new JObject
            {
                ["handle"] = (100000 + i).ToString(),
                ["layer"] = "A",
                ["xdata"] = new JObject { ["oid"] = oid },
                ["type"] = "Line",
                ["geom"] = geom,
                ["props"] = new JObject { ["color"] = "bylayer", ["linetype"] = "bylayer", ["lineweight"] = "bylayer" },
            });
        }
        var snapshot = SnapshotValidator.Validate(new JObject
        {
            ["layers"] = new JObject
            {
                ["A"] = new JObject { ["name"] = "A", ["props"] = new JObject { ["color"] = "aci:7", ["linetype"] = "continuous", ["lineweight"] = "default" } },
            },
            ["objects"] = objects,
        });
        var layers = new JObject
        {
            ["A"] = new JObject { ["name"] = "A", ["props"] = new JObject { ["color"] = "aci:7", ["linetype"] = "continuous", ["lineweight"] = "default" } },
        };
        WriteWtFile(path, layers, entities, null);
        var wt = JsonWorkingTree.Open(path);
        var head = repo.CreateCommit(snapshot, new List<string>(), Author(), "nap 10000", Time1, "commit");
        wt.WriteSyncCommit(head);

        var stopwatch = Stopwatch.StartNew();
        var result = StatusService.Compute(repo, wt);
        stopwatch.Stop();
        Assert.Empty(result.Items);
        Assert.True(stopwatch.ElapsedMilliseconds < 3000, "status mat " + stopwatch.ElapsedMilliseconds + " ms");
    }
}
