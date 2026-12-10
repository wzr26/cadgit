using System;
using System.Collections.Generic;
using System.Linq;
using CadGit.Core;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using Xunit;

namespace CadGit.Dxf.Tests;

/// <summary>
/// P8-05 (B5): fixture `acad-ocs.dxf` do AutoCAD 2024 dựng bằng
/// `make-acad-ocs.ps1`/`.scr` từ bản vẽ trống của `cadgit init` (không dùng
/// nội dung mẫu của Autodesk). Mỗi kiểu có một entity pháp tuyến (0;0;−1) và
/// một entity pháp tuyến nghiêng (0,6;0;0,8); đường DXF phải đổi tâm về WCS
/// đúng như thuật toán trục tùy ý của AutoCAD.
///
/// Giá trị WCS tính tay (OCS (x;y;0) → WCS):
///   N=(0;0;−1): Ax=(−1;0;0), Ay=(0;1;0).
///     Circle OCS (4;3;0) → (−4;3;0); Arc OCS (6;5;0) → (−6;5;0).
///   N=(0,6;0;0,8): Ax=(0;1;0), Ay=(−0,8;0;0,6).
///     Circle OCS (2;1;0) → (−0,8;2;0,6); Arc OCS (3;4;0) → (−3,2;3;2,4).
/// </summary>
public class DxfOcsTests : DxfTestBase
{
    [Fact]
    public void CircleVaArc_PhapTuyenNguocVaNghieng_TamVeWcs()
    {
        using var wt = DxfWorkingTree.Open(CopyFixture("acad-ocs.dxf", WorkDir));
        var entities = wt.ListEntities(new List<string> { "0" });
        Assert.Equal(4, entities.Count);
        Assert.All(entities, e => Assert.False(e.Unsupported));

        var actual = entities
            .Select(e => new
            {
                Hash = BlobOf(e.ToWorkingTreeObject()),
                Geom = e.Geom?.ToString(Formatting.None) ?? "(null)",
            })
            .OrderBy(x => x.Hash, StringComparer.Ordinal)
            .ToList();

        var expected = new[]
        {
            ExpectedHash("Circle", new[] { -4.0, 3.0, 0.0 }, 2.0, new[] { 0.0, 0.0, -1.0 }, arc: false),
            ExpectedHash("Arc", new[] { -6.0, 5.0, 0.0 }, 1.5, new[] { 0.0, 0.0, -1.0 }, arc: true),
            ExpectedHash("Circle", new[] { -0.8, 2.0, 0.6 }, 2.0, new[] { 0.6, 0.0, 0.8 }, arc: false),
            ExpectedHash("Arc", new[] { -3.2, 3.0, 2.4 }, 1.0, new[] { 0.6, 0.0, 0.8 }, arc: true),
        }.OrderBy(h => h, StringComparer.Ordinal).ToList();

        Assert.True(expected.SequenceEqual(actual.Select(x => x.Hash)),
            "hash qua đường DXF không khớp giá trị WCS tính tay.\nMong đợi:\n"
            + string.Join("\n", expected)
            + "\nThực tế:\n"
            + string.Join("\n", actual.Select(x => x.Hash + "  " + x.Geom)));
    }

    private static string ExpectedHash(string type, double[] center, double radius, double[] normal, bool arc)
    {
        var geom = new JObject
        {
            ["center"] = new JArray(center[0], center[1], center[2]),
            ["radius"] = radius,
        };
        if (arc)
        {
            geom["startAngle"] = 0.0;
            geom["endAngle"] = Math.PI / 2.0;
        }
        // Pháp tuyến khác mặc định (0;0;1) nên blob luôn có trường `normal`.
        geom["normal"] = new JArray(normal[0], normal[1], normal[2]);
        var entity = new JObject
        {
            ["type"] = type,
            ["geom"] = geom,
            ["props"] = new JObject
            {
                ["color"] = "bylayer",
                ["linetype"] = "bylayer",
                ["lineweight"] = "bylayer",
            },
        };
        return EntityConverter.ToBlob(entity).Hash;
    }
}
