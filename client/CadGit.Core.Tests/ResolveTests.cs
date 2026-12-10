using System.Collections.Generic;
using Newtonsoft.Json.Linq;
using Xunit;

namespace CadGit.Core.Tests;

/// <summary>Test giải xung đột: vector resolve/canonical.json.</summary>
public class ResolveTests
{
    private static readonly JArray Cases = (JArray)TestUtil.ParseFile("resolve/canonical.json");

    public static IEnumerable<object[]> CaseNames()
    {
        for (int i = 0; i < Cases.Count; i++)
            yield return new object[] { i };
    }

    [Fact]
    public void VectorCoItNhat10Ca()
    {
        Assert.True(Cases.Count >= 10, "resolve/canonical.json co " + Cases.Count + " ca");
    }

    [Theory]
    [MemberData(nameof(CaseNames))]
    public void ResolveConflictChoRaDungSnapshot(int index)
    {
        var testCase = Cases[index]!;
        var merged = SnapshotValidator.Validate(testCase["merged"]);
        var conflict = ParseConflict((JObject)testCase["conflict"]!);
        var choice = ParseChoice((string)testCase["choice"]!);
        var newOidToken = testCase["newOid"];
        var newOid = newOidToken == null || newOidToken.Type == JTokenType.Null
            ? null : (string)newOidToken!;
        var resolved = Merge.ResolveConflict(merged, conflict, choice, newOid);
        Assert.Equal(
            TestUtil.Canonical(testCase["expected"]!),
            TestUtil.Canonical(SnapshotValidator.ToJObject(resolved)));
    }

    private static Conflict ParseConflict(JObject token)
    {
        var oidToken = token["oid"];
        var layerToken = token["layer"];
        return new Conflict(
            oidToken == null || oidToken.Type == JTokenType.Null ? null : (string)oidToken!,
            layerToken == null || layerToken.Type == JTokenType.Null ? null : (string)layerToken!,
            (string)token["kind"]!,
            ParseState(token["base"]),
            ParseState(token["ours"]),
            ParseState(token["theirs"]));
    }

    private static object? ParseState(JToken? token)
    {
        if (token == null || token.Type == JTokenType.Null) return null;
        if (token["blob"] != null)
            return new ObjectState((string)token["layer"]!, (string)token["blob"]!);
        var props = (JObject)token["props"]!;
        var descriptionToken = props["description"];
        return new LayerInfo(
            (string)token["name"]!,
            new LayerProps(
                (string)props["color"]!,
                (string)props["linetype"]!,
                (string)props["lineweight"]!,
                descriptionToken == null ? null : (string)descriptionToken!));
    }

    private static ConflictChoice ParseChoice(string choice)
    {
        switch (choice)
        {
            case "keep-ours": return ConflictChoice.KeepOurs;
            case "take-theirs": return ConflictChoice.TakeTheirs;
            case "keep-both": return ConflictChoice.KeepBoth;
            default: throw new Xunit.Sdk.XunitException("choice la: " + choice);
        }
    }
}
