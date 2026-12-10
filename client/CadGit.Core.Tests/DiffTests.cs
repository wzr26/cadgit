using System;
using System.Collections.Generic;
using Newtonsoft.Json.Linq;
using Xunit;

namespace CadGit.Core.Tests;

/// <summary>Test diff: vector diff/canonical.json, diffTrees và số lần nạp tăng dần.</summary>
public class DiffTests
{
    private static readonly JArray Cases = (JArray)TestUtil.ParseFile("diff/canonical.json");

    public static IEnumerable<object[]> CaseNames()
    {
        for (int i = 0; i < Cases.Count; i++)
            yield return new object[] { i };
    }

    [Fact]
    public void VectorCoItNhat15Ca()
    {
        Assert.True(Cases.Count >= 15, "diff/canonical.json co " + Cases.Count + " ca");
    }

    [Theory]
    [MemberData(nameof(CaseNames))]
    public void DiffSnapshotsChoRaDungKetQua(int index)
    {
        var testCase = Cases[index]!;
        var name = (string)testCase["name"]!;
        var from = SnapshotValidator.Validate(testCase["from"]);
        var to = SnapshotValidator.Validate(testCase["to"]);
        var diff = Diff.DiffSnapshots(from, to);
        AssertChangesEqual((JArray)testCase["changes"]!, diff.Changes, name);
        AssertLayerChangesEqual((JArray)testCase["layerChanges"]!, diff.LayerChanges, name);
    }

    [Theory]
    [MemberData(nameof(CaseNames))]
    public void DiffTreesChoRaCungKetQuaVoiDiffSnapshots(int index)
    {
        var testCase = Cases[index]!;
        var name = (string)testCase["name"]!;
        var from = SnapshotValidator.Validate(testCase["from"]);
        var to = SnapshotValidator.Validate(testCase["to"]);
        var builtFrom = TreeBuilder.BuildTree(from);
        var builtTo = TreeBuilder.BuildTree(to);
        var store = StoreOf(builtFrom, builtTo);
        var diff = Diff.DiffTrees(builtFrom.Root, builtTo.Root, store.Load);
        AssertChangesEqual((JArray)testCase["changes"]!, diff.Changes, name);
        AssertLayerChangesEqual((JArray)testCase["layerChanges"]!, diff.LayerChanges, name);
    }

    [Fact]
    public void DiffTreesVoiCayRongMoiThuLaAdd()
    {
        var snapshot = SnapshotValidator.Validate(TestUtil.Parse(
            "{\"layers\":{\"A\":{\"name\":\"A\",\"props\":{\"color\":\"aci:7\",\"linetype\":\"continuous\",\"lineweight\":\"default\"}}}," +
            "\"objects\":{}}"));
        var built = TreeBuilder.BuildTree(snapshot);
        var store = StoreOf(built);
        var diff = Diff.DiffTrees(null, built.Root, store.Load);
        Assert.Empty(diff.Changes);
        Assert.Single(diff.LayerChanges);
        Assert.Equal("add", diff.LayerChanges[0].Kind);
    }

    [Fact]
    public void Sua1ObjectTrongCay10000ObjectChiNapVaiObject()
    {
        var random = new Mulberry32(99);
        var before = BigSnapshot(random, 10000, 20);
        var afterObjects = new SortedDictionary<string, SnapshotObject>(Utf8StringComparer.Instance);
        foreach (var entry in before.Objects) afterObjects[entry.Key] = entry.Value;
        string? first = null;
        foreach (var key in afterObjects.Keys) { first = key; break; }
        Assert.True(first != null);
        afterObjects[first!] = new SnapshotObject(afterObjects[first!]!.Layer, new string('f', 64));
        var after = new Snapshot(before.Layers, afterObjects);

        var builtBefore = TreeBuilder.BuildTree(before);
        var builtAfter = TreeBuilder.BuildTree(after);
        var store = StoreOf(builtBefore, builtAfter);

        var diff = Diff.DiffTrees(builtBefore.Root, builtAfter.Root, store.Load);
        Assert.Single(diff.Changes);
        Assert.Equal("modify", diff.Changes[0].Kind);

        // "3 + so layer": 3 la root + layer tree doi + bucket doi.
        Assert.True(store.Loads.Count <= 3 + 20, "nap " + store.Loads.Count + " lan");
        // Va khong phu thuoc so object.
        Assert.True(store.Loads.Count < 30, "nap " + store.Loads.Count + " lan");
    }

    [Fact]
    public void DiffTreesTrungVoiDiffSnapshotsTren100CapNgauNhien()
    {
        var random = new Mulberry32(20261022);
        for (int round = 0; round < 100; round++)
        {
            var before = RandomSnapshot(random, round);
            var after = RandomSnapshot(random, round + 1000);
            var builtBefore = TreeBuilder.BuildTree(before);
            var builtAfter = TreeBuilder.BuildTree(after);
            var store = StoreOf(builtBefore, builtAfter);
            var incremental = Diff.DiffTrees(builtBefore.Root, builtAfter.Root, store.Load);
            var direct = Diff.DiffSnapshots(before, after);
            Assert.Equal(direct.Changes.Count, incremental.Changes.Count);
            Assert.Equal(direct.LayerChanges.Count, incremental.LayerChanges.Count);
            for (int i = 0; i < direct.Changes.Count; i++)
                AssertChangeEqual(direct.Changes[i], incremental.Changes[i], "vong " + round);
            for (int i = 0; i < direct.LayerChanges.Count; i++)
                AssertLayerChangeEqual(direct.LayerChanges[i], incremental.LayerChanges[i], "vong " + round);
        }
    }

    private static void AssertChangesEqual(JArray expected, IReadOnlyList<Change> actual, string message)
    {
        Assert.Equal(expected.Count, actual.Count);
        for (int i = 0; i < expected.Count; i++)
            AssertChangeEqual(expected[i]!, actual[i], message + " [" + i + "]");
    }

    private static void AssertChangeEqual(JToken expected, Change actual, string message)
    {
        Assert.Equal(JsonString(expected["oid"]), actual.Oid);
        Assert.Equal(JsonString(expected["change"]), actual.Kind);
        Assert.Equal(JsonString(expected["oldLayer"]), actual.OldLayer);
        Assert.Equal(JsonString(expected["newLayer"]), actual.NewLayer);
        Assert.Equal(JsonString(expected["oldBlob"]), actual.OldBlob);
        Assert.Equal(JsonString(expected["newBlob"]), actual.NewBlob);
    }

    private static void AssertChangeEqual(Change expected, Change actual, string message)
    {
        Assert.Equal(expected.Oid, actual.Oid);
        Assert.Equal(expected.Kind, actual.Kind);
        Assert.Equal(expected.OldLayer, actual.OldLayer);
        Assert.Equal(expected.NewLayer, actual.NewLayer);
        Assert.Equal(expected.OldBlob, actual.OldBlob);
        Assert.Equal(expected.NewBlob, actual.NewBlob);
    }

    private static void AssertLayerChangesEqual(JArray expected, IReadOnlyList<LayerChange> actual, string message)
    {
        Assert.Equal(expected.Count, actual.Count);
        for (int i = 0; i < expected.Count; i++)
            AssertLayerChangeEqual(expected[i]!, actual[i], message + " [" + i + "]");
    }

    private static void AssertLayerChangeEqual(JToken expected, LayerChange actual, string message)
    {
        Assert.Equal(JsonString(expected["layer"]), actual.Layer);
        Assert.Equal(JsonString(expected["change"]), actual.Kind);
        var oldToken = expected["old"];
        if (oldToken == null || oldToken.Type == JTokenType.Null) Assert.Null(actual.Old);
        else
        {
            Assert.NotNull(actual.Old);
            TestUtil.AssertLayerInfoEqual(actual.Old!, oldToken, message);
        }
        TestUtil.AssertLayerInfoEqual(actual.New, expected["new"]!, message);
    }

    private static void AssertLayerChangeEqual(LayerChange expected, LayerChange actual, string message)
    {
        Assert.Equal(expected.Layer, actual.Layer);
        Assert.Equal(expected.Kind, actual.Kind);
        if (expected.Old == null) Assert.Null(actual.Old);
        else
        {
            Assert.NotNull(actual.Old);
            Assert.Equal(TestUtil.CanonicalLayerInfo(expected.Old), TestUtil.CanonicalLayerInfo(actual.Old!));
        }
        Assert.Equal(TestUtil.CanonicalLayerInfo(expected.New), TestUtil.CanonicalLayerInfo(actual.New));
    }

    private static string? JsonString(JToken? token)
        => token == null || token.Type == JTokenType.Null ? null : (string)token!;

    private sealed class CountingStore
    {
        private readonly Dictionary<string, StoredObject> _map;
        public readonly List<string> Loads = new List<string>();

        public CountingStore(Dictionary<string, StoredObject> map)
        {
            _map = map;
        }

        public StoredObject? Load(string hash)
        {
            Loads.Add(hash);
            _map.TryGetValue(hash, out var loaded);
            return loaded;
        }
    }

    private static CountingStore StoreOf(params BuildTreeResult[] built)
    {
        var map = new Dictionary<string, StoredObject>();
        foreach (var result in built)
        {
            foreach (var treeObject in result.Objects)
                map[treeObject.Hash] = new StoredObject(ObjectKind.Tree, treeObject.Body);
        }
        return new CountingStore(map);
    }

    // ---------------------------------------------------------------- sinh ngau nhien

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

    private static string MakeOid(Mulberry32 random)
    {
        const string hex = "0123456789abcdef";
        var chars = new char[32];
        for (int i = 0; i < 32; i++)
        {
            if (i == 12) chars[i] = '4';
            else if (i == 16) chars[i] = hex[8 + (int)(random.Next() * 4)];
            else chars[i] = hex[(int)(random.Next() * 16)];
        }
        var s = new string(chars);
        return s.Substring(0, 8) + "-" + s.Substring(8, 4) + "-" + s.Substring(12, 4) + "-" + s.Substring(16, 4) + "-" + s.Substring(20);
    }

    private static string MakeHash(long seed) => seed.ToString("x").PadLeft(64, '0');

    private static Snapshot RandomSnapshot(Mulberry32 random, long salt)
    {
        var layers = new SortedDictionary<string, LayerInfo>(Utf8StringComparer.Instance);
        int layerCount = 1 + (int)(random.Next() * 4);
        for (int i = 0; i < layerCount; i++)
        {
            var name = "L" + i;
            layers[name.ToUpperInvariant()] = new LayerInfo(name, new LayerProps("aci:7", "continuous", "default", null));
        }
        var objects = new SortedDictionary<string, SnapshotObject>(Utf8StringComparer.Instance);
        var layerKeys = new List<string>(layers.Keys);
        int objectCount = (int)(random.Next() * 12);
        for (int i = 0; i < objectCount; i++)
        {
            var oid = MakeOid(random);
            var layer = layerKeys[(int)(random.Next() * layerKeys.Count)];
            objects[oid] = new SnapshotObject(layer, MakeHash(salt + i));
        }
        return new Snapshot(layers, objects);
    }

    private static Snapshot BigSnapshot(Mulberry32 random, int objectCount, int layerCount)
    {
        var layers = new SortedDictionary<string, LayerInfo>(Utf8StringComparer.Instance);
        for (int i = 0; i < layerCount; i++)
        {
            var name = "L" + i;
            layers[name.ToUpperInvariant()] = new LayerInfo(name, new LayerProps("aci:7", "continuous", "default", null));
        }
        var objects = new SortedDictionary<string, SnapshotObject>(Utf8StringComparer.Instance);
        var layerKeys = new List<string>(layers.Keys);
        for (int i = 0; i < objectCount; i++)
        {
            var oid = MakeOid(random);
            objects[oid] = new SnapshotObject(layerKeys[i % layerKeys.Count], MakeHash(i));
        }
        return new Snapshot(layers, objects);
    }
}
