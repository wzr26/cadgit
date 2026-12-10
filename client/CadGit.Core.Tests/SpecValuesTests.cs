using System;
using System.IO;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using Xunit;

namespace CadGit.Core.Tests;

/// <summary>15 giá trị chuẩn gõ cứng, chép từ spec/format.md §9 (không tự tính).</summary>
public class SpecValuesTests
{
    private static JObject ParseWt(string json)
    {
        using var reader = new JsonTextReader(new StringReader(json))
        {
            DateParseHandling = DateParseHandling.None,
            FloatParseHandling = FloatParseHandling.Double,
        };
        return JObject.Load(reader);
    }

    // §9.1: roundHalfEven — 6 giá trị.
    [Theory]
    [InlineData(0.5, 0)]
    [InlineData(1.5, 2)]
    [InlineData(2.5, 2)]
    [InlineData(-0.5, 0)]
    [InlineData(-1.5, -2)]
    [InlineData(-2.5, -2)]
    public void RoundHalfEven_Spec91(double input, long expected)
    {
        Assert.Equal(expected, Numbers.RoundHalfEven(input));
    }

    // §9.2: 5 blob (body và hash chép từ spec).
    [Fact]
    public void E1_Line()
    {
        var wt = ParseWt("{\"type\":\"Line\",\"geom\":{\"start\":[1,2,0],\"end\":[5,2,0]},\"props\":{\"color\":\"bylayer\",\"linetype\":\"bylayer\",\"lineweight\":\"bylayer\"}}");
        var (body, hash) = EntityConverter.ToBlob(wt);
        Assert.Equal("{\"geom\":{\"end\":[5000000,2000000,0],\"start\":[1000000,2000000,0]},\"props\":{\"color\":\"bylayer\",\"linetype\":\"bylayer\",\"lineweight\":\"bylayer\"},\"type\":\"Line\",\"v\":1}", body);
        Assert.Equal("ba9bad7c8185c565e8d7fc05b7125d949d4b6f156ee0136c2cdb04aff9445d51", hash);
    }

    [Fact]
    public void E2_Circle()
    {
        var wt = ParseWt("{\"type\":\"Circle\",\"geom\":{\"center\":[10.5,-3.25,0],\"radius\":2.5},\"props\":{\"color\":\"aci:3\",\"linetype\":\"continuous\",\"lineweight\":\"lw:25\"}}");
        var (body, hash) = EntityConverter.ToBlob(wt);
        Assert.Equal("{\"geom\":{\"center\":[10500000,-3250000,0],\"radius\":2500000},\"props\":{\"color\":\"aci:3\",\"linetype\":\"continuous\",\"lineweight\":\"lw:25\"},\"type\":\"Circle\",\"v\":1}", body);
        Assert.Equal("e98b6b3199250758aefccd5103832037fe60d51bc8c0f9f4e584991569ac611b", hash);
    }

    [Fact]
    public void E3_Arc()
    {
        var wt = ParseWt("{\"type\":\"Arc\",\"geom\":{\"center\":[0,0,0],\"radius\":1,\"startAngle\":0,\"endAngle\":1.5707963267948966},\"props\":{\"color\":\"bylayer\",\"linetype\":\"bylayer\",\"lineweight\":\"bylayer\"}}");
        var (body, hash) = EntityConverter.ToBlob(wt);
        Assert.Equal("{\"geom\":{\"center\":[0,0,0],\"endAngle\":1570796327,\"radius\":1000000,\"startAngle\":0},\"props\":{\"color\":\"bylayer\",\"linetype\":\"bylayer\",\"lineweight\":\"bylayer\"},\"type\":\"Arc\",\"v\":1}", body);
        Assert.Equal("128a59f94e8d14c46688cae21174d7688ed37a58cbcecaddcfe1efecc5514b66", hash);
    }

    [Fact]
    public void E4_LWPolyline()
    {
        var wt = ParseWt("{\"type\":\"LWPolyline\",\"geom\":{\"closed\":true,\"vertices\":[[0,0,0,0,0],[10,0,0.414213562,0,0],[10,10,0,0,0]]},\"props\":{\"color\":\"rgb:255,128,0\",\"linetype\":\"bylayer\",\"lineweight\":\"bylayer\"}}");
        var (body, hash) = EntityConverter.ToBlob(wt);
        Assert.Equal("{\"geom\":{\"closed\":true,\"vertices\":[[0,0,0,0,0],[10000000,0,414213562,0,0],[10000000,10000000,0,0,0]]},\"props\":{\"color\":\"rgb:255,128,0\",\"linetype\":\"bylayer\",\"lineweight\":\"bylayer\"},\"type\":\"LWPolyline\",\"v\":1}", body);
        Assert.Equal("360234e1ba8ae4ee9bd8ad0987bb5a3ac3ba3bac34d55e1d955b8eda96ac7f9f", hash);
    }

    [Fact]
    public void E5_Text()
    {
        var wt = ParseWt("{\"type\":\"Text\",\"geom\":{\"position\":[100,200,0],\"height\":2.5,\"rotation\":0,\"contents\":\"Nh\\u00e0 A\",\"style\":\"Standard\"},\"props\":{\"color\":\"bylayer\",\"linetype\":\"bylayer\",\"lineweight\":\"bylayer\"}}");
        var (body, hash) = EntityConverter.ToBlob(wt);
        Assert.Equal("{\"geom\":{\"contents\":\"Nhà A\",\"height\":2500000,\"position\":[100000000,200000000,0],\"rotation\":0,\"style\":\"standard\"},\"props\":{\"color\":\"bylayer\",\"linetype\":\"bylayer\",\"lineweight\":\"bylayer\"},\"type\":\"Text\",\"v\":1}", body);
        Assert.Equal("57b1b876845efe6f3289f8d7f4297932a1a218987de9aa6b248e917ed227fb72", hash);
    }

    // §9.3: bucket, layer, root, commit (body và hash chép từ spec).
    [Fact]
    public void Tree_Bucket()
    {
        const string body = "{\"objects\":[[\"3f2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f\",\"ba9bad7c8185c565e8d7fc05b7125d949d4b6f156ee0136c2cdb04aff9445d51\"]],\"t\":\"bucket\",\"v\":1}";
        Assert.Equal("d99a462d3a5fa7a2878218b4d2f30ad909195f604a0dcab6e601032a5a06abe2", ObjectHash.Hash(ObjectKind.Tree, body));
    }

    [Fact]
    public void Tree_Layer()
    {
        const string body = "{\"buckets\":[[\"3f\",\"d99a462d3a5fa7a2878218b4d2f30ad909195f604a0dcab6e601032a5a06abe2\"]],\"name\":\"Nha\",\"props\":{\"color\":\"aci:3\",\"linetype\":\"continuous\",\"lineweight\":\"default\"},\"t\":\"layer\",\"v\":1}";
        Assert.Equal("3ba967e21bef9a3af2bc768761ddd34caefdb500d5fadeee60530f7a7afd85aa", ObjectHash.Hash(ObjectKind.Tree, body));
    }

    [Fact]
    public void Tree_Root()
    {
        const string body = "{\"layers\":[[\"NHA\",\"3ba967e21bef9a3af2bc768761ddd34caefdb500d5fadeee60530f7a7afd85aa\"]],\"t\":\"root\",\"v\":1}";
        Assert.Equal("edb0968d7ddce177659b2f23bdea43dab68d8f86a8b3ff7b5d4c0a046311ee40", ObjectHash.Hash(ObjectKind.Tree, body));
    }

    [Fact]
    public void Commit()
    {
        const string body = "{\"author\":{\"id\":12,\"name\":\"Thăm dò\"},\"message\":\"Hiện trạng 01/2020\",\"parents\":[],\"time\":\"2026-10-16T09:00:00Z\",\"tree\":\"edb0968d7ddce177659b2f23bdea43dab68d8f86a8b3ff7b5d4c0a046311ee40\",\"v\":1}";
        var parsed = CanonicalJson.ParseCanonical(body);
        Assert.NotNull(parsed);
        Assert.Equal("fc7b5d6811e36a6b6a4bbd079e429c577e059208206cb05ec25c2a6d7b1e680c", ObjectHash.Hash(ObjectKind.Commit, body));
    }

    [Fact]
    public void AllHardcodedHashesAre64HexChars()
    {
        // Bao ve lop loi go tay: moi chuoi hex dai trong file nay phai dung 64 ky tu.
        // (oid co gach noi nen cac doan cua no ngan hon 40 ky tu, khong bi quet.)
        var path = Path.Combine(AppContext.BaseDirectory, "..", "..", "..", "..", "SpecValuesTests.cs");
        var full = Path.GetFullPath(path);
        if (!File.Exists(full))
        {
            full = FindSelf();
        }
        var text = File.ReadAllText(full);
        var matches = System.Text.RegularExpressions.Regex.Matches(text, "[0-9a-f]{40,}");
        Assert.True(matches.Count >= 9, "expected at least 9 long hex literals, found " + matches.Count);
        foreach (System.Text.RegularExpressions.Match m in matches)
        {
            Assert.True(m.Value.Length == 64, "hash literal must be 64 hex chars, got " + m.Value.Length + ": " + m.Value);
        }
    }

    private static string FindSelf()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir != null)
        {
            var candidate = Path.Combine(dir.FullName, "client", "CadGit.Core.Tests", "SpecValuesTests.cs");
            if (File.Exists(candidate)) return candidate;
            dir = dir.Parent;
        }
        throw new DirectoryNotFoundException("Khong tim thay SpecValuesTests.cs");
    }
}
