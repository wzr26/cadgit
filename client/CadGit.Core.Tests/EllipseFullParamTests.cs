using System.IO;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using Xunit;

namespace CadGit.Core.Tests;

/// <summary>Ellipse đầy đủ bằng tham số: C# và core-ts cho cùng blob và cùng hash (P1-01b).</summary>
public class EllipseFullParamTests
{
    private const string PropsJson = "{\"color\":\"bylayer\",\"linetype\":\"bylayer\",\"lineweight\":\"bylayer\"}";

    private static JObject Wt(string geomJson)
    {
        using var reader = new JsonTextReader(new StringReader("{\"type\":\"Ellipse\",\"geom\":" + geomJson + ",\"props\":" + PropsJson + "}"))
        {
            DateParseHandling = DateParseHandling.None,
            FloatParseHandling = FloatParseHandling.Double,
        };
        return JObject.Load(reader);
    }

    private static void AssertBlob(string geomJson, string expectedBody, string expectedHash)
    {
        var (body, hash) = EntityConverter.ToBlob(Wt(geomJson));
        Assert.Equal(expectedBody, body);
        Assert.Equal(expectedHash, hash);
    }

    private const string ClosedBody = "{\"geom\":{\"center\":[0,0,0],\"closed\":true,\"majorAxis\":[1000000,0,0],\"radiusRatio\":500000000},\"props\":{\"color\":\"bylayer\",\"linetype\":\"bylayer\",\"lineweight\":\"bylayer\"},\"type\":\"Ellipse\",\"v\":1}";
    private const string ClosedHash = "db876a8680b121736ad19b5dd7a9b3b030f9eff78d31bf1b7a8bcaecf82bdd23";

    [Fact]
    public void Full_0_To_2Pi()
    {
        AssertBlob(
            "{\"center\":[0,0,0],\"majorAxis\":[1,0,0],\"radiusRatio\":0.5,\"startParam\":0.0,\"endParam\":6.283185307179586}",
            ClosedBody,
            ClosedHash);
    }

    [Fact]
    public void Full_1_To_1Plus2Pi()
    {
        AssertBlob(
            "{\"center\":[0,0,0],\"majorAxis\":[1,0,0],\"radiusRatio\":0.5,\"startParam\":1.0,\"endParam\":7.283185307179586}",
            ClosedBody,
            ClosedHash);
    }

    [Fact]
    public void Full_NegPi_To_Pi()
    {
        AssertBlob(
            "{\"center\":[0,0,0],\"majorAxis\":[1,0,0],\"radiusRatio\":0.5,\"startParam\":-3.141592653589793,\"endParam\":3.141592653589793}",
            ClosedBody,
            ClosedHash);
    }

    [Fact]
    public void Full_2Pi_Plus_5e_10()
    {
        AssertBlob(
            "{\"center\":[0,0,0],\"majorAxis\":[1,0,0],\"radiusRatio\":0.5,\"startParam\":0.0,\"endParam\":6.283185307679586}",
            ClosedBody,
            ClosedHash);
    }

    [Fact]
    public void Open_2Pi_Plus_1e_6()
    {
        AssertBlob(
            "{\"center\":[0,0,0],\"majorAxis\":[1,0,0],\"radiusRatio\":0.5,\"startParam\":0.0,\"endParam\":6.283186307179586}",
            "{\"geom\":{\"center\":[0,0,0],\"endParam\":1000,\"majorAxis\":[1000000,0,0],\"radiusRatio\":500000000,\"startParam\":0},\"props\":{\"color\":\"bylayer\",\"linetype\":\"bylayer\",\"lineweight\":\"bylayer\"},\"type\":\"Ellipse\",\"v\":1}",
            "f20fa32fd7d50c508add514b3bacfb143eab1d90188efcd7578bdeb877e6d19c");
    }

    [Fact]
    public void Open_0_To_1_5()
    {
        AssertBlob(
            "{\"center\":[0,0,0],\"majorAxis\":[1,0,0],\"radiusRatio\":0.5,\"startParam\":0.0,\"endParam\":1.5}",
            "{\"geom\":{\"center\":[0,0,0],\"endParam\":1500000000,\"majorAxis\":[1000000,0,0],\"radiusRatio\":500000000,\"startParam\":0},\"props\":{\"color\":\"bylayer\",\"linetype\":\"bylayer\",\"lineweight\":\"bylayer\"},\"type\":\"Ellipse\",\"v\":1}",
            "9dac91a779deb9c4900fd12b9879240cb57f63474b3626bd1f54ad4d575d39bb");
    }
}
