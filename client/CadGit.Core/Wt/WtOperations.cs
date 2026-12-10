using Newtonsoft.Json.Linq;

namespace CadGit.Core.Wt;

/// <summary>Loại thao tác áp vào working tree (docs/plan/plan.md §6.9).</summary>
public static class WtOperationKind
{
    public const string CreateLayer = "create-layer";
    public const string UpdateLayerProps = "update-layer-props";
    public const string Create = "create";
    public const string Update = "update";
    public const string ChangeLayer = "change-layer";
    public const string Delete = "delete";
}

/// <summary>
/// Một thao tác áp vào working tree. Chỉ các trường của đúng loại mới có giá trị:
/// layer: `Key` + `Info`; entity: `Handle` (trừ `Create`), `Oid`, `Layer`/`Type`/
/// `Geom`/`Props` (trừ `Delete`/`ChangeLayer`).
///
/// `Create` không mang handle: nơi áp tự gán (AutoCAD gán handle thật, JSON gán
/// số nguyên nhỏ nhất chưa dùng). `Update` giữ handle (sửa tại chỗ).
/// </summary>
public sealed class WtOperation
{
    public string Kind { get; }
    public string? Key { get; }
    public LayerInfo? Info { get; }
    public string? Handle { get; }
    public string? Oid { get; }
    public string? Layer { get; }
    public string? Type { get; }
    public JToken? Geom { get; }
    public JObject? Props { get; }

    private WtOperation(string kind, string? key, LayerInfo? info, string? handle, string? oid, string? layer, string? type, JToken? geom, JObject? props)
    {
        Kind = kind;
        Key = key;
        Info = info;
        Handle = handle;
        Oid = oid;
        Layer = layer;
        Type = type;
        Geom = geom;
        Props = props;
    }

    public static WtOperation CreateLayer(string key, LayerInfo info)
        => new WtOperation(WtOperationKind.CreateLayer, key, info, null, null, null, null, null, null);

    public static WtOperation UpdateLayerProps(string key, LayerInfo info)
        => new WtOperation(WtOperationKind.UpdateLayerProps, key, info, null, null, null, null, null, null);

    public static WtOperation Create(string oid, string layer, string type, JToken geom, JObject props)
        => new WtOperation(WtOperationKind.Create, null, null, null, oid, layer, type, geom, props);

    public static WtOperation Update(string handle, string oid, string layer, string type, JToken geom, JObject props)
        => new WtOperation(WtOperationKind.Update, null, null, handle, oid, layer, type, geom, props);

    public static WtOperation ChangeLayer(string handle, string oid, string newLayer)
        => new WtOperation(WtOperationKind.ChangeLayer, null, null, handle, oid, newLayer, null, null, null);

    public static WtOperation Delete(string? handle, string? oid)
        => new WtOperation(WtOperationKind.Delete, null, null, handle, oid, null, null, null, null);
}
