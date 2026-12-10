using System;
using System.Collections.Generic;
using System.IO;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using Xunit;

namespace CadGit.Core.Tests;

/// <summary>Mỗi dòng A → H ở bảng lỗi P2-01b là một test riêng.</summary>
public class ErrorCaseTests
{
    private static JToken ParseSafe(string json)
    {
        using var reader = new JsonTextReader(new StringReader(json))
        {
            DateParseHandling = DateParseHandling.None,
            FloatParseHandling = FloatParseHandling.Double,
        };
        return JToken.Load(reader);
    }

    private static JObject Wt(string json) => (JObject)ParseSafe(json);

    // A: null lồng nhau bị từ chối ở mọi cấp.
    [Fact]
    public void A_NestedNullRejected()
    {
        var ex = Assert.Throws<CoreException>(() => CanonicalJson.ParseCanonical("{\"a\":null}"));
        Assert.Equal(CoreErrorCode.NotCanonical, ex.Code);
    }

    [Fact]
    public void A_NullValueRejectedOnWrite()
    {
        var token = new JObject { ["a"] = JValue.CreateNull() };
        var ex = Assert.Throws<CoreException>(() => CanonicalJson.Canonicalize(token));
        Assert.Equal(CoreErrorCode.NotCanonical, ex.Code);
    }

    // B: số nguyên ngoài ±(2^53−1) → number_out_of_range (kể cả vừa long).
    [Theory]
    [InlineData("9007199254740993")]
    [InlineData("-9007199254740993")]
    [InlineData("12345678901234567890")]
    public void B_BigIntegerRejected(string number)
    {
        var ex = Assert.Throws<CoreException>(() => CanonicalJson.ParseCanonical(number));
        Assert.Equal(CoreErrorCode.NumberOutOfRange, ex.Code);
    }

    // C: cặp surrogate hợp lệ (emoji) được nhận, ghi lại nguyên ký tự.
    [Fact]
    public void C_EmojiPairAccepted()
    {
        const string body = "{\"a\":\"😀\"}";
        var parsed = CanonicalJson.ParseCanonical(body);
        Assert.NotNull(parsed);
        Assert.Equal(body, CanonicalJson.Canonicalize(parsed));
    }

    [Fact]
    public void C_LoneSurrogateInEntityRejected()
    {
        // Surrogate le THAT (dung truc tiep, khong qua doc JSON text vi Newtonsoft
        // sanitize thanh U+FFFD ngay khi doc). ToBlob phai tu choi.
        var wt = new JObject
        {
            ["type"] = new JValue("Text"),
            ["geom"] = new JObject
            {
                ["position"] = new JArray(0, 0, 0),
                ["height"] = new JValue(1),
                ["rotation"] = new JValue(0),
                ["contents"] = new JValue("x\ud800y"),
                ["style"] = new JValue("standard"),
            },
            ["props"] = new JObject
            {
                ["color"] = new JValue("bylayer"),
                ["linetype"] = new JValue("bylayer"),
                ["lineweight"] = new JValue("bylayer"),
            },
        };
        var ex = Assert.Throws<CoreException>(() => EntityConverter.ToBlob(wt));
        Assert.Equal(CoreErrorCode.NotCanonical, ex.Code);
    }

    // C: surrogate lẻ vẫn bị từ chối.
    [Fact]
    public void C_LoneSurrogateRejected()
    {
        var ex = Assert.Throws<CoreException>(() => CanonicalJson.ParseCanonical("\"\\ud800\""));
        Assert.Equal(CoreErrorCode.NotCanonical, ex.Code);
    }

    // D: ellipse đầy đủ theo tham số (end − start ≈ 2π) → closed:true, bỏ hai tham số.
    [Fact]
    public void D_FullEllipseBecomesClosed()
    {
        var wt = Wt("{\"type\":\"Ellipse\",\"geom\":{\"center\":[0,0,0],\"majorAxis\":[5,0,0],\"radiusRatio\":0.5},\"props\":{\"color\":\"bylayer\",\"linetype\":\"bylayer\",\"lineweight\":\"bylayer\"}}");
        ((JObject)wt["geom"]!).Add("startParam", 0.0);
        ((JObject)wt["geom"]!).Add("endParam", 6.283185307179586);
        var (body, _) = EntityConverter.ToBlob(wt);
        Assert.Contains("\"closed\":true", body);
        Assert.DoesNotContain("startParam", body);
        Assert.DoesNotContain("endParam", body);
    }

    // E: kiểm tra schema entity — mỗi ca phải bad_object (bad_schema).
    public static IEnumerable<object[]> InvalidEntityCases()
    {
        yield return new object[] { "{\"type\":\"Circle\",\"geom\":{\"center\":[0,0,0],\"radius\":0},\"props\":{\"color\":\"bylayer\",\"linetype\":\"bylayer\",\"lineweight\":\"bylayer\"}}" };
        yield return new object[] { "{\"type\":\"Circle\",\"geom\":{\"center\":[0,0,0],\"radius\":-1},\"props\":{\"color\":\"bylayer\",\"linetype\":\"bylayer\",\"lineweight\":\"bylayer\"}}" };
        yield return new object[] { "{\"type\":\"Ellipse\",\"geom\":{\"center\":[0,0,0],\"majorAxis\":[1,0,0],\"radiusRatio\":0,\"closed\":true},\"props\":{\"color\":\"bylayer\",\"linetype\":\"bylayer\",\"lineweight\":\"bylayer\"}}" };
        yield return new object[] { "{\"type\":\"MText\",\"geom\":{\"location\":[0,0,0],\"height\":1,\"rotation\":0,\"contents\":\"x\",\"style\":\"standard\",\"attachment\":0},\"props\":{\"color\":\"bylayer\",\"linetype\":\"bylayer\",\"lineweight\":\"bylayer\"}}" };
        yield return new object[] { "{\"type\":\"Point\",\"geom\":{\"position\":[0,0,0]},\"props\":{\"color\":\"purple\",\"linetype\":\"bylayer\",\"lineweight\":\"bylayer\"}}" };
    }

    [Theory]
    [MemberData(nameof(InvalidEntityCases))]
    public void E_InvalidEntitiesRejected(string wtJson)
    {
        var ex = Assert.Throws<CoreException>(() => EntityConverter.ToBlob(Wt(wtJson)));
        Assert.Equal(CoreErrorCode.BadObject, ex.Code);
        Assert.Equal("bad_schema", ex.Details["reason"]);
    }

    // F: thiếu trường → bad_object, không bao giờ NullReferenceException.
    [Fact]
    public void F_MissingFieldRejected()
    {
        var wt = Wt("{\"type\":\"Line\",\"geom\":{\"start\":[0,0,0]},\"props\":{\"color\":\"bylayer\",\"linetype\":\"bylayer\",\"lineweight\":\"bylayer\"}}");
        var ex = Assert.Throws<CoreException>(() => EntityConverter.ToBlob(wt));
        Assert.Equal(CoreErrorCode.BadObject, ex.Code);
    }

    // G: FromBlob tồn tại và vòng blob → entity → blob giữ nguyên hash (E1).
    [Fact]
    public void G_FromBlobRoundtrip()
    {
        const string body = "{\"geom\":{\"end\":[5000000,2000000,0],\"start\":[1000000,2000000,0]},\"props\":{\"color\":\"bylayer\",\"linetype\":\"bylayer\",\"lineweight\":\"bylayer\"},\"type\":\"Line\",\"v\":1}";
        var wt = EntityConverter.FromBlob(body);
        Assert.Equal("Line", (string)wt["type"]!);
        var (again, hash) = EntityConverter.ToBlob(wt);
        Assert.Equal(body, again);
        Assert.Equal("ba9bad7c8185c565e8d7fc05b7125d949d4b6f156ee0136c2cdb04aff9445d51", hash);
    }

    // H: không còn #nullable disable trong CadGit.Core.
    [Fact]
    public void H_NoNullableDisable()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir != null)
        {
            var candidate = Path.Combine(dir.FullName, "client", "CadGit.Core");
            if (Directory.Exists(candidate))
            {
                foreach (var file in Directory.GetFiles(candidate, "*.cs"))
                {
                    var text = File.ReadAllText(file);
                    Assert.DoesNotContain("#nullable disable", text);
                }
                return;
            }
            dir = dir.Parent;
        }
        throw new DirectoryNotFoundException("Khong tim thay client/CadGit.Core");
    }
}
