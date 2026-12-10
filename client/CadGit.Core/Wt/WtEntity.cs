using Newtonsoft.Json.Linq;

namespace CadGit.Core.Wt;

/// <summary>
/// Một entity trong working tree (bản vẽ, trừu tượng hóa AutoCAD).
/// Ảnh chụp chỉ đọc: `JsonWorkingTree` đổi bằng `AssignOid`/`ApplyOperations`.
/// </summary>
public sealed class WtEntity
{
    /// <summary>Handle: định danh trong bản vẽ (AutoCAD) hay khóa trong file (JSON).</summary>
    public string Handle { get; }

    /// <summary>KEY của layer chứa (đã gấp chữ).</summary>
    public string LayerKey { get; }

    /// <summary>`oid` trong XData (vắng nghĩa là entity mới).</summary>
    public string? Oid { get; }

    /// <summary>Kiểu entity (`Line`, `Hatch`...).</summary>
    public string Type { get; }

    /// <summary>Hình học dạng working tree (số thực); vắng khi kiểu không hỗ trợ.</summary>
    public JToken? Geom { get; }

    /// <summary>Thuộc tính (màu, linetype, lineweight); có thể vắng.</summary>
    public JObject? Props { get; }

    /// <summary>True khi kiểu không nằm trong 10 kiểu của spec/format.md §6.</summary>
    public bool Unsupported { get; }

    public WtEntity(string handle, string layerKey, string? oid, string type, JToken? geom, JObject? props, bool unsupported)
    {
        Handle = handle;
        LayerKey = layerKey;
        Oid = oid;
        Type = type;
        Geom = geom;
        Props = props;
        Unsupported = unsupported;
    }

    /// <summary>Đối tượng working tree cho `EntityConverter.ToBlob` (không gồm handle).</summary>
    public JObject ToWorkingTreeObject()
    {
        return new JObject
        {
            ["type"] = Type,
            ["geom"] = Geom?.DeepClone(),
            ["props"] = Props?.DeepClone() ?? new JObject(),
        };
    }
}
