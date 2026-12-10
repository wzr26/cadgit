using System.Collections.Generic;
using Newtonsoft.Json.Linq;
using Xunit;

namespace CadGit.Core.Tests;

/// <summary>Test merge base: vector mergebase/canonical.json.</summary>
public class MergeBaseTests
{
    private static readonly JArray Cases = (JArray)TestUtil.ParseFile("mergebase/canonical.json");

    public static IEnumerable<object[]> CaseNames()
    {
        for (int i = 0; i < Cases.Count; i++)
            yield return new object[] { i };
    }

    [Fact]
    public void VectorCoItNhat10Ca()
    {
        Assert.True(Cases.Count >= 10, "mergebase/canonical.json co " + Cases.Count + " ca");
    }

    [Theory]
    [MemberData(nameof(CaseNames))]
    public void MergeBaseChoRaDungKetQua(int index)
    {
        var testCase = Cases[index]!;
        var parents = (JObject)testCase["parents"]!;
        System.Func<string, IReadOnlyList<string>> graph = hash =>
        {
            var token = parents[hash];
            if (token == null) return new List<string>();
            var list = new List<string>();
            foreach (var item in (JArray)token) list.Add((string)item!);
            return list;
        };
        var expected = testCase["expected"];
        var actual = CommitGraph.MergeBase((string)testCase["a"]!, (string)testCase["b"]!, graph);
        if (expected == null || expected.Type == JTokenType.Null)
            Assert.Null(actual);
        else
            Assert.Equal((string)expected!, actual);
    }
}
