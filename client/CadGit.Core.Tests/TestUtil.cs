using System;
using System.IO;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using Xunit;

namespace CadGit.Core.Tests;

/// <summary>Dùng chung cho các test cây/diff/merge: đọc JSON, chuẩn hóa, dựng store.</summary>
internal static class TestUtil
{
    public static string VectorsRoot => VectorLoader.FindVectorsRoot();

    public static JToken Parse(string json)
    {
        using var reader = new JsonTextReader(new StringReader(json))
        {
            DateParseHandling = DateParseHandling.None,
            FloatParseHandling = FloatParseHandling.Double,
        };
        return JToken.Load(reader);
    }

    public static JToken ParseFile(string relativePath)
        => Parse(File.ReadAllText(Path.Combine(VectorsRoot, relativePath)));

    public static string Canonical(JToken token) => CanonicalJson.Canonicalize(token);

    public static ObjectKind ParseKind(string kind)
    {
        switch (kind)
        {
            case "blob": return ObjectKind.Blob;
            case "tree": return ObjectKind.Tree;
            case "commit": return ObjectKind.Commit;
            default: throw new Exception("kind la: " + kind);
        }
    }

    public static JObject LayerInfoToJToken(LayerInfo info)
    {
        var props = new JObject
        {
            ["color"] = info.Props.Color,
            ["linetype"] = info.Props.Linetype,
            ["lineweight"] = info.Props.Lineweight,
        };
        if (info.Props.Description != null)
            props["description"] = info.Props.Description;
        return new JObject { ["name"] = info.Name, ["props"] = props };
    }

    public static string CanonicalLayerInfo(LayerInfo info) => Canonical(LayerInfoToJToken(info));

    public static void AssertLayerInfoEqual(LayerInfo actual, JToken expected, string message)
    {
        Assert.Equal(Canonical(expected), CanonicalLayerInfo(actual));
    }
}
