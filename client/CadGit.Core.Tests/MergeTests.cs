using System;
using System.Collections.Generic;
using System.Diagnostics;
using Newtonsoft.Json.Linq;
using Xunit;

namespace CadGit.Core.Tests;

/// <summary>Test merge: vector merge/canonical.json, bất biến đầu vào, thuộc tính ngẫu nhiên, thời gian.</summary>
public class MergeTests
{
    private static readonly JArray Cases = (JArray)TestUtil.ParseFile("merge/canonical.json");

    public static IEnumerable<object[]> CaseNames()
    {
        for (int i = 0; i < Cases.Count; i++)
            yield return new object[] { i };
    }

    [Fact]
    public void VectorCoItNhat25Ca()
    {
        Assert.True(Cases.Count >= 25, "merge/canonical.json co " + Cases.Count + " ca");
    }

    [Theory]
    [MemberData(nameof(CaseNames))]
    public void MergeSnapshotsChoRaDungKetQuaGhiTrongVector(int index)
    {
        var testCase = Cases[index]!;
        var name = (string)testCase["name"]!;
        var @base = SnapshotValidator.Validate(testCase["base"]);
        var ours = SnapshotValidator.Validate(testCase["ours"]);
        var theirs = SnapshotValidator.Validate(testCase["theirs"]);
        var result = Merge.MergeSnapshots(@base, ours, theirs);

        var expected = (JObject)testCase["expected"]!;
        Assert.Equal(
            TestUtil.Canonical(expected["merged"]!),
            TestUtil.Canonical(SnapshotValidator.ToJObject(result.Merged)));
        AssertConflictsEqual((JArray)expected["conflicts"]!, result.Conflicts, name);
    }

    [Fact]
    public void CaS20KhongCoXungDot()
    {
        JToken? found = null;
        foreach (var item in Cases)
        {
            if ((string)item!["name"]! == "S20-move-layer-vs-edit-content") found = item;
        }
        Assert.True(found != null, "thieu ca S20");
        var expected = (JObject)found!["expected"]!;
        Assert.Empty((JArray)expected["conflicts"]!);
    }

    [Fact]
    public void MergeKhongSuaSnapshotDauVao()
    {
        var @base = SnapshotOf(Oid1, "A", Blob0);
        var ours = SnapshotOf(Oid1, "B", Blob1);
        var theirs = SnapshotOf(Oid1, "C", Blob2);
        var baseBefore = TestUtil.Canonical(SnapshotValidator.ToJObject(@base));
        var oursBefore = TestUtil.Canonical(SnapshotValidator.ToJObject(ours));
        var theirsBefore = TestUtil.Canonical(SnapshotValidator.ToJObject(theirs));
        Merge.MergeSnapshots(@base, ours, theirs);
        Assert.Equal(baseBefore, TestUtil.Canonical(SnapshotValidator.ToJObject(@base)));
        Assert.Equal(oursBefore, TestUtil.Canonical(SnapshotValidator.ToJObject(ours)));
        Assert.Equal(theirsBefore, TestUtil.Canonical(SnapshotValidator.ToJObject(theirs)));
    }

    [Fact]
    public void GopHaiSnapshot10000ObjectVoi100ThayDoiMoiBenDuoi500Ms()
    {
        var layers = LayersAB();
        var objects = new SortedDictionary<string, SnapshotObject>(Utf8StringComparer.Instance);
        for (int i = 0; i < 10000; i++)
            objects[RandomOids[i % RandomOids.Count]] = new SnapshotObject("A", BlobOf(i));
        var @base = new Snapshot(layers, objects);

        var oursObjects = CopyObjects(objects);
        var theirsObjects = CopyObjects(objects);
        for (int i = 0; i < 100; i++)
        {
            var oid = RandomOids[i % RandomOids.Count];
            oursObjects[oid] = new SnapshotObject("A", BlobOf(900000 + i));
            theirsObjects[oid] = new SnapshotObject("B", BlobOf(800000 + i));
        }
        var ours = new Snapshot(layers, oursObjects);
        var theirs = new Snapshot(layers, theirsObjects);

        var stopwatch = Stopwatch.StartNew();
        var result = Merge.MergeSnapshots(@base, ours, theirs);
        stopwatch.Stop();

        Assert.True(stopwatch.ElapsedMilliseconds < 500,
            "gop mat " + stopwatch.ElapsedMilliseconds + " ms, " + result.Conflicts.Count + " xung dot");
    }

    private void AssertConflictsEqual(JArray expected, IReadOnlyList<Conflict> actual, string name)
    {
        Assert.Equal(expected.Count, actual.Count);
        for (int i = 0; i < expected.Count; i++)
        {
            var item = expected[i]!;
            Assert.Equal(JsonString(item["oid"]), actual[i].Oid);
            Assert.Equal(JsonString(item["layer"]), actual[i].Layer);
            Assert.Equal((string)item["kind"]!, actual[i].Kind);
            AssertStateEqual(item["base"], actual[i].Base, name + " [" + i + "] base");
            AssertStateEqual(item["ours"], actual[i].Ours, name + " [" + i + "] ours");
            AssertStateEqual(item["theirs"], actual[i].Theirs, name + " [" + i + "] theirs");
        }
    }

    private static void AssertStateEqual(JToken? expected, object? actual, string message)
    {
        if (expected == null || expected.Type == JTokenType.Null)
        {
            Assert.True(actual == null, message + ": expected null");
            return;
        }
        Assert.True(actual != null, message + ": expected non-null");
        if (expected["blob"] != null)
        {
            var state = Assert.IsType<ObjectState>(actual);
            Assert.Equal((string)expected["layer"]!, state.Layer);
            Assert.Equal((string)expected["blob"]!, state.Blob);
        }
        else
        {
            var info = Assert.IsType<LayerInfo>(actual);
            TestUtil.AssertLayerInfoEqual(info, expected, message);
        }
    }

    private static string? JsonString(JToken? token)
        => token == null || token.Type == JTokenType.Null ? null : (string)token!;

    // ---------------------------------------------------------------- co dinh

    private const string Oid1 = "3f2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f";
    private const string Blob0 = "0000000000000000000000000000000000000000000000000000000000000000";
    private const string Blob1 = "1111111111111111111111111111111111111111111111111111111111111111";
    private const string Blob2 = "2222222222222222222222222222222222222222222222222222222222222222";

    private static LayerProps PropsA => new LayerProps("aci:7", "continuous", "default", null);
    private static LayerProps PropsB => new LayerProps("aci:3", "dashed", "lw:25", null);

    private static IReadOnlyDictionary<string, LayerInfo> LayersABC()
    {
        return new SortedDictionary<string, LayerInfo>(Utf8StringComparer.Instance)
        {
            ["A"] = new LayerInfo("A", PropsA),
            ["B"] = new LayerInfo("B", PropsA),
            ["C"] = new LayerInfo("C", PropsB),
        };
    }

    private static IReadOnlyDictionary<string, LayerInfo> LayersAB()
    {
        return new SortedDictionary<string, LayerInfo>(Utf8StringComparer.Instance)
        {
            ["A"] = new LayerInfo("A", PropsA),
            ["B"] = new LayerInfo("B", PropsA),
        };
    }

    private static Snapshot SnapshotOf(string oid, string layer, string blob)
    {
        return new Snapshot(
            LayersABC(),
            new SortedDictionary<string, SnapshotObject>(Utf8StringComparer.Instance)
            {
                [oid] = new SnapshotObject(layer, blob),
            });
    }

    private static SortedDictionary<string, SnapshotObject> CopyObjects(
        IReadOnlyDictionary<string, SnapshotObject> objects)
    {
        var copy = new SortedDictionary<string, SnapshotObject>(Utf8StringComparer.Instance);
        foreach (var entry in objects) copy[entry.Key] = entry.Value;
        return copy;
    }

    // ---------------------------------------------------------------- ngau nhien

    private sealed class Mulberry32
    {
        private uint _state;

        public Mulberry32(long seed)
        {
            _state = unchecked((uint)seed);
        }

        public double Next()
        {
            _state = unchecked(_state + 0x6D2B79F5u);
            uint t = _state;
            t = unchecked((t ^ (t >> 15)) * (t | 1u));
            t ^= unchecked(t + unchecked((t ^ (t >> 7)) * (t | 61u)));
            return (t ^ (t >> 14)) / 4294967296.0;
        }
    }

    private static readonly List<string> RandomOids = BuildRandomOids();

    private static List<string> BuildRandomOids()
    {
        const string hex = "0123456789abcdef";
        var result = new List<string>();
        for (int i = 0; i < 24; i++)
        {
            var chars = new char[32];
            for (int j = 0; j < 32; j++)
            {
                if (j == 12) chars[j] = '4';
                else if (j == 16) chars[j] = hex[8 + (i % 4)];
                else chars[j] = hex[(i * 7 + j) % 16];
            }
            var s = new string(chars);
            result.Add(s.Substring(0, 8) + "-" + s.Substring(8, 4) + "-" + s.Substring(12, 4) + "-" + s.Substring(16, 4) + "-" + s.Substring(20));
        }
        return result;
    }

    private static string BlobOf(long seed) => seed.ToString("x").PadLeft(64, '0');

    private static Snapshot RandomSide(Mulberry32 random, Snapshot @base, long salt)
    {
        var objects = CopyObjects(@base.Objects);
        var layerKeys = new List<string>(LayersABC().Keys);
        foreach (var oid in RandomOids)
        {
            double roll = random.Next();
            if (roll < 0.1)
            {
                if (!objects.ContainsKey(oid))
                {
                    objects[oid] = new SnapshotObject(
                        layerKeys[(int)(random.Next() * layerKeys.Count)],
                        BlobOf(salt + (int)(random.Next() * 1000)));
                }
            }
            else if (roll < 0.2)
            {
                objects.Remove(oid);
            }
            else if (roll < 0.45)
            {
                if (objects.TryGetValue(oid, out var current))
                    objects[oid] = new SnapshotObject(current.Layer, BlobOf(salt + (int)(random.Next() * 1000)));
            }
            else if (roll < 0.6)
            {
                if (objects.TryGetValue(oid, out var current))
                {
                    objects[oid] = new SnapshotObject(
                        layerKeys[(int)(random.Next() * layerKeys.Count)], current.Blob);
                }
            }
        }
        return new Snapshot(LayersABC(), objects);
    }

    private static void ExpectRule62(
        Snapshot @base, Snapshot ours, Snapshot theirs, Snapshot merged, string oid)
    {
        @base.Objects.TryGetValue(oid, out var b);
        ours.Objects.TryGetValue(oid, out var o);
        theirs.Objects.TryGetValue(oid, out var t);
        merged.Objects.TryGetValue(oid, out var m);

        string? bv = b?.Blob; string? ov = o?.Blob; string? tv = t?.Blob;
        string? bl = b?.Layer; string? ol = o?.Layer; string? tl = t?.Layer;

        var layer = MergeComponentValue(bl, ol, tl);
        var blob = MergeComponentValue(bv, ov, tv);

        if (layer == null || blob == null)
        {
            // Khong xung dot thi khong the xay ra; neu xung dot thi merged giu ours.
            if (o == null) Assert.Null(m);
            else
            {
                Assert.NotNull(m);
                Assert.Equal(o.Layer, m!.Layer);
                Assert.Equal(o.Blob, m.Blob);
            }
            return;
        }

        Assert.NotNull(m);
        Assert.Equal(layer, m!.Layer);
        Assert.Equal(blob, m.Blob);
    }

    private static string? MergeComponentValue(string? bv, string? ov, string? tv)
    {
        if (Same(ov, tv)) return ov;
        if (Same(ov, bv)) return tv;
        if (Same(tv, bv)) return ov;
        return null; // xung dot
    }

    private static bool Same(string? x, string? y)
        => x == null || y == null ? x == y : x == y;

    private const int RandomRounds = 500;

    [Fact]
    public void ThuocTinhA_MergeBX_XBangXVaKhongXungDot()
    {
        var random = new Mulberry32(20261022);
        for (int round = 0; round < RandomRounds; round++)
        {
            var @base = RandomSide(random, new Snapshot(LayersABC(),
                new SortedDictionary<string, SnapshotObject>(Utf8StringComparer.Instance)), round * 31);
            var x = RandomSide(random, @base, round * 31 + 7);
            var result = Merge.MergeSnapshots(@base, x, x);
            Assert.Empty(result.Conflicts);
            Assert.Equal(TestUtil.Canonical(SnapshotValidator.ToJObject(x)),
                TestUtil.Canonical(SnapshotValidator.ToJObject(result.Merged)));
        }
    }

    [Fact]
    public void ThuocTinhB_MergeBB_TBangT()
    {
        var random = new Mulberry32(20261023);
        for (int round = 0; round < RandomRounds; round++)
        {
            var @base = RandomSide(random, new Snapshot(LayersABC(),
                new SortedDictionary<string, SnapshotObject>(Utf8StringComparer.Instance)), round * 37);
            var t = RandomSide(random, @base, round * 37 + 11);
            var result = Merge.MergeSnapshots(@base, @base, t);
            Assert.Equal(TestUtil.Canonical(SnapshotValidator.ToJObject(t)),
                TestUtil.Canonical(SnapshotValidator.ToJObject(result.Merged)));
        }
    }

    [Fact]
    public void ThuocTinhC_MergeBOB_BangO()
    {
        var random = new Mulberry32(20261024);
        for (int round = 0; round < RandomRounds; round++)
        {
            var @base = RandomSide(random, new Snapshot(LayersABC(),
                new SortedDictionary<string, SnapshotObject>(Utf8StringComparer.Instance)), round * 41);
            var o = RandomSide(random, @base, round * 41 + 13);
            var result = Merge.MergeSnapshots(@base, o, @base);
            Assert.Equal(TestUtil.Canonical(SnapshotValidator.ToJObject(o)),
                TestUtil.Canonical(SnapshotValidator.ToJObject(result.Merged)));
        }
    }

    [Fact]
    public void ThuocTinhD_MoiOidKhongXungDotDeuTuanQuyTac62()
    {
        var random = new Mulberry32(20261025);
        for (int round = 0; round < RandomRounds; round++)
        {
            var @base = RandomSide(random, new Snapshot(LayersABC(),
                new SortedDictionary<string, SnapshotObject>(Utf8StringComparer.Instance)), round * 43);
            var ours = RandomSide(random, @base, round * 43 + 17);
            var theirs = RandomSide(random, @base, round * 43 + 19);
            var result = Merge.MergeSnapshots(@base, ours, theirs);
            var conflicted = new HashSet<string>();
            foreach (var conflict in result.Conflicts)
            {
                if (conflict.Oid != null) conflicted.Add(conflict.Oid);
            }
            foreach (var entry in result.Merged.Objects)
            {
                if (conflicted.Contains(entry.Key)) continue;
                ExpectRule62(@base, ours, theirs, result.Merged, entry.Key);
            }
        }
    }

    [Fact]
    public void ThuocTinhE_MergedLuonLaSnapshotHopLe()
    {
        var random = new Mulberry32(20261026);
        for (int round = 0; round < RandomRounds; round++)
        {
            var @base = RandomSide(random, new Snapshot(LayersABC(),
                new SortedDictionary<string, SnapshotObject>(Utf8StringComparer.Instance)), round * 47);
            var ours = RandomSide(random, @base, round * 47 + 23);
            var theirs = RandomSide(random, @base, round * 47 + 29);
            var result = Merge.MergeSnapshots(@base, ours, theirs);
            var validated = SnapshotValidator.Validate(SnapshotValidator.ToJObject(result.Merged));
            Assert.NotNull(validated);
        }
    }
}
