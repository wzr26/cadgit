using System;
using System.Collections.Generic;
using Newtonsoft.Json.Linq;
using Xunit;

namespace CadGit.Core.Tests;

/// <summary>Test cây: vector tree/canonical.json, tree/rejects.json và §9.3.</summary>
public class TreeTests
{
    private static readonly JArray CanonicalCases = (JArray)TestUtil.ParseFile("tree/canonical.json");
    private static readonly JArray RejectCases = (JArray)TestUtil.ParseFile("tree/rejects.json");

    public static IEnumerable<object[]> CanonicalNames()
    {
        for (int i = 0; i < CanonicalCases.Count; i++)
            yield return new object[] { i };
    }

    public static IEnumerable<object[]> RejectNames()
    {
        for (int i = 0; i < RejectCases.Count; i++)
            yield return new object[] { i };
    }

    [Fact]
    public void VectorCoItNhat12Ca()
    {
        Assert.True(CanonicalCases.Count >= 12, "tree/canonical.json co " + CanonicalCases.Count + " ca");
    }

    [Fact]
    public void CaDauTienLaCua93VaCoMaBamRootDung()
    {
        Assert.Equal("spec-9-3", (string)CanonicalCases[0]!["name"]!);
        Assert.Equal(
            "edb0968d7ddce177659b2f23bdea43dab68d8f86a8b3ff7b5d4c0a046311ee40",
            (string)CanonicalCases[0]!["root"]!);
    }

    [Theory]
    [MemberData(nameof(CanonicalNames))]
    public void BuildTreeChoRaDungRootVaDanhSachObject(int index)
    {
        var testCase = CanonicalCases[index]!;
        var snapshot = SnapshotValidator.Validate(testCase["snapshot"]);
        var built = TreeBuilder.BuildTree(snapshot);

        Assert.Equal((string)testCase["root"]!, built.Root);
        var expected = (JArray)testCase["objects"]!;
        Assert.Equal(expected.Count, built.Objects.Count);
        for (int i = 0; i < expected.Count; i++)
        {
            Assert.Equal((string)expected[i]!["kind"]!, built.Objects[i].Kind == ObjectKind.Tree ? "tree" : built.Objects[i].Kind.ToString());
            Assert.Equal((string)expected[i]!["body"]!, built.Objects[i].Body);
            Assert.Equal((string)expected[i]!["hash"]!, built.Objects[i].Hash);
        }
    }

    [Theory]
    [MemberData(nameof(CanonicalNames))]
    public void MoiObjectTrongVectorCoMaBamDung(int index)
    {
        var testCase = CanonicalCases[index]!;
        foreach (var item in (JArray)testCase["objects"]!)
        {
            var hash = (string)item!["hash"]!;
            Assert.Matches("^[0-9a-f]{64}$", hash);
            Assert.Equal("tree", (string)item!["kind"]!);
            Assert.Equal(ObjectHash.Hash(ObjectKind.Tree, (string)item!["body"]!), hash);
        }
    }

    [Theory]
    [MemberData(nameof(CanonicalNames))]
    public void FlattenCuaBuildTreeTraVeSnapshotBanDau(int index)
    {
        var testCase = CanonicalCases[index]!;
        var snapshot = SnapshotValidator.Validate(testCase["snapshot"]);
        var built = TreeBuilder.BuildTree(snapshot);
        var store = StoreOf(testCase, withBlobs: false);
        var back = TreeReader.Flatten(built.Root, store.Load);
        Assert.Equal(
            TestUtil.Canonical(testCase["snapshot"]!),
            TestUtil.Canonical(SnapshotValidator.ToJObject(back)));
    }

    [Theory]
    [MemberData(nameof(CanonicalNames))]
    public void ValidateTreeChapNhanCayDung(int index)
    {
        var testCase = CanonicalCases[index]!;
        var snapshot = SnapshotValidator.Validate(testCase["snapshot"]);
        var built = TreeBuilder.BuildTree(snapshot);
        var store = StoreOf(testCase, withBlobs: true);
        TreeValidator.ValidateTree(built.Root, store.Load);
    }

    [Theory]
    [MemberData(nameof(CanonicalNames))]
    public void KiemTraTangDanVoiCommitGocVaCungRoot(int index)
    {
        var testCase = CanonicalCases[index]!;
        var snapshot = SnapshotValidator.Validate(testCase["snapshot"]);
        var built = TreeBuilder.BuildTree(snapshot);
        var store = StoreOf(testCase, withBlobs: true);
        TreeValidator.CheckInvariantsIncremental(null, built.Root, store.Load);
        TreeValidator.CheckInvariantsIncremental(built.Root, built.Root, store.Load);
    }

    [Fact]
    public void VectorRejectCoItNhat25Ca()
    {
        Assert.True(RejectCases.Count >= 25, "tree/rejects.json co " + RejectCases.Count + " ca");
    }

    [Theory]
    [MemberData(nameof(RejectNames))]
    public void MoiCaRejectDeuBiTuChoiDungMaVaLyDo(int index)
    {
        var testCase = RejectCases[index]!;
        var name = (string)testCase["name"]!;
        var map = new Dictionary<string, StoredObject>();
        foreach (var item in (JArray)testCase["objects"]!)
        {
            map[(string)item!["hash"]!] = new StoredObject(
                TestUtil.ParseKind((string)item!["kind"]!), (string)item!["body"]!);
        }
        StoredObject? Load(string hash)
        {
            map.TryGetValue(hash, out var loaded);
            return loaded;
        }

        var rootHash = (string)testCase["root"]!;
        map.TryGetValue(rootHash, out var root);
        CoreException? thrown = null;
        try
        {
            if (root != null && root.Kind == ObjectKind.Commit)
            {
                TreeReader.ParseCommitBody(root.Body);
            }
            else
            {
                try
                {
                    TreeReader.Flatten(rootHash, Load);
                }
                catch (CoreException error)
                {
                    thrown = error;
                }
                if (thrown == null)
                {
                    // `flatten` khong bat loi: thu `validateTree` (bat bien day du hon).
                    TreeValidator.ValidateTree(rootHash, Load);
                }
            }
        }
        catch (CoreException error)
        {
            thrown = error;
        }

        Assert.True(thrown != null, "ca \"" + name + "\" phai bi tu choi");
        var expected = (JObject)testCase["error"]!;
        Assert.Equal((string)expected["code"]!, thrown!.Code);
        thrown.Details.TryGetValue("reason", out var reason);
        Assert.Equal((string)expected["reason"]!, (string?)reason);
    }

    private sealed class Store
    {
        private readonly Dictionary<string, StoredObject> _map;
        public readonly List<string> Loads = new List<string>();

        public Store(Dictionary<string, StoredObject> map)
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

    private static Store StoreOf(JToken testCase, bool withBlobs)
    {
        var map = new Dictionary<string, StoredObject>();
        foreach (var item in (JArray)testCase["objects"]!)
        {
            map[(string)item!["hash"]!] = new StoredObject(
                TestUtil.ParseKind((string)item!["kind"]!), (string)item!["body"]!);
        }
        if (withBlobs)
        {
            var snapshot = SnapshotValidator.Validate(testCase["snapshot"]);
            var built = TreeBuilder.BuildTree(snapshot);
            var buckets = new Dictionary<string, string>();
            foreach (var treeObject in built.Objects) buckets[treeObject.Hash] = treeObject.Body;
            foreach (var entry in snapshot.Objects)
            {
                if (!map.ContainsKey(entry.Value.Blob))
                    map[entry.Value.Blob] = new StoredObject(ObjectKind.Blob, string.Empty);
            }
        }
        return new Store(map);
    }
}
