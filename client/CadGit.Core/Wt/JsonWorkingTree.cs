using System;
using System.Collections.Generic;
using System.IO;
using CadGit.Core.Repo;
using Newtonsoft.Json.Linq;

namespace CadGit.Core.Wt;

/// <summary>
/// Bản cài `IWorkingTree` bằng file JSON (`cadgit-wt/1`, spec/format.md §10).
/// Mô phỏng bản vẽ không cần AutoCAD (test, e2e). Tọa độ trong file là số thực;
/// việc lượng tử do `CadGit.Core` làm, giống hệt khi đọc từ AutoCAD.
/// </summary>
public sealed class JsonWorkingTree : IWorkingTree
{
    public const string FormatTag = "cadgit-wt/1";

    private readonly string _path;
    private JObject _doc;

    private JsonWorkingTree(string path, JObject doc)
    {
        _path = path;
        _doc = doc;
    }

    /// <summary>Tạo file working tree rỗng (chỉ có `format`, `units`, `syncCommit`, `layers`, `entities`).</summary>
    public static JsonWorkingTree Create(string path, string units)
    {
        if (string.IsNullOrEmpty(units))
            throw TreeErrors.BadSchema("units không được rỗng");
        var doc = new JObject
        {
            ["format"] = FormatTag,
            ["units"] = units,
            ["syncCommit"] = JValue.CreateNull(),
            ["layers"] = new JObject(),
            ["entities"] = new JArray(),
        };
        AtomicFile.WriteAllText(path, doc.ToString(Newtonsoft.Json.Formatting.None) + "\n");
        return new JsonWorkingTree(path, doc);
    }

    /// <summary>Mở file có sẵn (kiểm tra nghiêm ngặt).</summary>
    public static JsonWorkingTree Open(string path)
    {
        JToken parsed;
        try
        {
            parsed = JToken.Parse(AtomicFile.ReadAllText(path));
        }
        catch (Exception ex) when (ex is IOException || ex is Newtonsoft.Json.JsonException)
        {
            throw TreeErrors.BadObject("bad_schema", "file working tree không phải JSON: " + ex.Message);
        }
        if (!(parsed is JObject doc))
            throw TreeErrors.BadSchema("file working tree phai la object");
        Validate(doc);
        return new JsonWorkingTree(path, doc);
    }

    public string Units => (string)_doc["units"]!;

    public IReadOnlyDictionary<string, LayerInfo> ListLayers()
    {
        // Tái dùng kiểm tra của snapshot: KEY == layerKey(name), props hợp lệ.
        var snapshot = SnapshotValidator.Validate(new JObject
        {
            ["layers"] = _doc["layers"]!.DeepClone(),
            ["objects"] = new JObject(),
        });
        return snapshot.Layers;
    }

    public IReadOnlyList<WtEntity> ListEntities(IReadOnlyCollection<string> trackedLayerKeys)
    {
        var tracked = new HashSet<string>(trackedLayerKeys);
        var result = new List<WtEntity>();
        foreach (var item in (JArray)_doc["entities"]!)
        {
            var entry = (JObject)item;
            var layer = (string)entry["layer"]!;
            if (!tracked.Contains(layer)) continue;
            result.Add(ReadEntity(entry));
        }
        return result;
    }

    public void AssignOid(string handle, string oid)
    {
        AssignOids(new[] { new KeyValuePair<string, string>(handle, oid) });
    }

    public void AssignOids(IReadOnlyList<KeyValuePair<string, string>> assignments)
    {
        foreach (var pair in assignments)
        {
            if (!Names.OidPattern.IsMatch(pair.Value))
                throw TreeErrors.BadSchema("oid không hợp lệ");
            var entry = FindByHandle(pair.Key);
            if (entry == null)
                throw TreeErrors.InvalidSnapshot("không tìm thấy entity có handle: " + pair.Key);
            var xdata = entry["xdata"] as JObject;
            if (xdata == null)
            {
                xdata = new JObject();
                entry["xdata"] = xdata;
            }
            xdata["oid"] = pair.Value;
        }
        Save();
    }

    public void ApplyOperations(IReadOnlyList<WtOperation> ops)
    {
        foreach (var op in ops)
        {
            switch (op.Kind)
            {
                case WtOperationKind.CreateLayer:
                    ApplyCreateLayer(op);
                    break;
                case WtOperationKind.UpdateLayerProps:
                    ApplyUpdateLayerProps(op);
                    break;
                case WtOperationKind.Create:
                    ApplyCreate(op);
                    break;
                case WtOperationKind.Update:
                    ApplyUpdate(op);
                    break;
                case WtOperationKind.ChangeLayer:
                    ApplyChangeLayer(op);
                    break;
                case WtOperationKind.Delete:
                    ApplyDelete(op);
                    break;
                default:
                    throw TreeErrors.BadSchema("thao tac la: " + op.Kind);
            }
        }
        Validate(_doc);
        Save();
    }

    public string? ReadSyncCommit()
    {
        var token = _doc["syncCommit"];
        if (token == null || token.Type == JTokenType.Null) return null;
        return (string)token!;
    }

    public void WriteSyncCommit(string? commit)
    {
        if (commit != null && !Names.HashPattern.IsMatch(commit))
            throw TreeErrors.BadSchema("syncCommit không hợp lệ");
        _doc["syncCommit"] = commit == null ? JValue.CreateNull() : new JValue(commit);
        Save();
    }

    // ---------------------------------------------------------------- doc

    private void Save()
    {
        AtomicFile.WriteAllText(_path, _doc.ToString(Newtonsoft.Json.Formatting.None) + "\n");
    }

    private JObject? FindByHandle(string handle)
    {
        foreach (var item in (JArray)_doc["entities"]!)
        {
            var entry = (JObject)item;
            if ((string)entry["handle"]! == handle) return entry;
        }
        return null;
    }

    private static WtEntity ReadEntity(JObject entry)
    {
        var type = (string)entry["type"]!;
        bool supported = Array.IndexOf(Entities.Types, type) >= 0;
        var geom = entry["geom"];
        var props = entry["props"] as JObject;
        string? oid = null;
        var xdata = entry["xdata"] as JObject;
        if (xdata != null && xdata["oid"] != null)
            oid = (string)xdata["oid"]!;
        return new WtEntity((string)entry["handle"]!, (string)entry["layer"]!, oid, type, geom, props, !supported);
    }

    private void ApplyCreateLayer(WtOperation op)
    {
        var layers = (JObject)_doc["layers"]!;
        if (layers[op.Key!] != null)
            throw TreeErrors.InvalidSnapshot("layer đã tồn tại: " + op.Key);
        layers[op.Key!] = LayerToJson(op.Info!);
    }

    private void ApplyUpdateLayerProps(WtOperation op)
    {
        var layers = (JObject)_doc["layers"]!;
        var existing = layers[op.Key!] as JObject;
        if (existing == null)
            throw TreeErrors.InvalidSnapshot("layer không tồn tại: " + op.Key);
        layers[op.Key!] = LayerToJson(op.Info!);
    }

    private static JObject LayerToJson(LayerInfo info)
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

    private void ApplyCreate(WtOperation op)
    {
        var entities = (JArray)_doc["entities"]!;
        var handle = SmallestUnusedHandle(entities);
        var entry = new JObject
        {
            ["handle"] = handle,
            ["layer"] = op.Layer!,
            ["xdata"] = new JObject { ["oid"] = op.Oid! },
            ["type"] = op.Type!,
            ["geom"] = op.Geom!.DeepClone(),
            ["props"] = op.Props!.DeepClone(),
        };
        entities.Add(entry);
    }

    private void ApplyUpdate(WtOperation op)
    {
        var entry = FindByHandle(op.Handle!);
        if (entry == null)
            throw TreeErrors.InvalidSnapshot("không tìm thấy entity có handle: " + op.Handle);
        entry["layer"] = op.Layer!;
        var xdata = entry["xdata"] as JObject;
        if (xdata == null)
        {
            xdata = new JObject();
            entry["xdata"] = xdata;
        }
        xdata["oid"] = op.Oid!;
        entry["type"] = op.Type!;
        entry["geom"] = op.Geom!.DeepClone();
        entry["props"] = op.Props!.DeepClone();
    }

    private void ApplyChangeLayer(WtOperation op)
    {
        var entry = FindByHandle(op.Handle!);
        if (entry == null)
            throw TreeErrors.InvalidSnapshot("không tìm thấy entity có handle: " + op.Handle);
        entry["layer"] = op.Layer!;
    }

    private void ApplyDelete(WtOperation op)
    {
        var entities = (JArray)_doc["entities"]!;
        for (int i = 0; i < entities.Count; i++)
        {
            var entry = (JObject)entities[i]!;
            bool match = false;
            if (op.Handle != null && (string)entry["handle"]! == op.Handle) match = true;
            if (!match && op.Oid != null)
            {
                var xdata = entry["xdata"] as JObject;
                if (xdata != null && (string?)xdata["oid"] == op.Oid) match = true;
            }
            if (match)
            {
                entities.RemoveAt(i);
                return;
            }
        }
        throw TreeErrors.InvalidSnapshot("không tìm thấy entity để xóa");
    }

    private static string SmallestUnusedHandle(JArray entities)
    {
        var used = new HashSet<string>();
        foreach (var item in entities)
            used.Add((string)((JObject)item)["handle"]!);
        for (int n = 1; ; n++)
        {
            var candidate = n.ToString(System.Globalization.CultureInfo.InvariantCulture);
            if (!used.Contains(candidate)) return candidate;
        }
    }

    /// <summary>Kiểm tra nghiêm ngặt file working tree (spec/format.md §10).</summary>
    private static void Validate(JObject doc)
    {
        if ((string?)doc["format"] != FormatTag)
            throw TreeErrors.BadSchema("format phai la " + FormatTag);
        if (doc["units"] is not JValue unitsValue || unitsValue.Type != JTokenType.String || ((string)unitsValue!).Length == 0)
            throw TreeErrors.BadSchema("units phải là chuỗi không rỗng");
        var sync = doc["syncCommit"];
        if (sync != null && sync.Type != JTokenType.Null)
        {
            if (sync.Type != JTokenType.String || !Names.HashPattern.IsMatch((string)sync!))
                throw TreeErrors.BadSchema("syncCommit phai la null hoac hash");
        }
        if (!(doc["layers"] is JObject))
            throw TreeErrors.BadSchema("layers phai la object");
        if (!(doc["entities"] is JArray entities))
            throw TreeErrors.BadSchema("entities phai la mang");

        // Tái dùng kiểm tra layer của snapshot (KEY, tên, props).
        SnapshotValidator.Validate(new JObject
        {
            ["layers"] = doc["layers"]!.DeepClone(),
            ["objects"] = new JObject(),
        });

        var layers = (JObject)doc["layers"]!;
        var handles = new HashSet<string>();
        foreach (var item in entities)
        {
            if (!(item is JObject entry))
                throw TreeErrors.BadSchema("entity phai la object");
            var handle = entry["handle"] as JValue;
            if (handle == null || handle.Type != JTokenType.String || ((string)handle!).Length == 0)
                throw TreeErrors.BadSchema("entity.handle phải là chuỗi không rỗng");
            if (!handles.Add((string)handle!))
                throw TreeErrors.BadSchema("entity.handle trung: " + (string)handle!);
            if (entry["layer"] is not JValue layerValue || layerValue.Type != JTokenType.String || layers[(string)layerValue!] == null)
                throw TreeErrors.BadSchema("entity.layer phai la layer co trong file");
            var xdata = entry["xdata"];
            if (xdata != null && xdata.Type != JTokenType.Null)
            {
                if (!(xdata is JObject xdataObj))
                    throw TreeErrors.BadSchema("entity.xdata phai la object");
                if (xdataObj["oid"] != null && xdataObj["oid"]!.Type != JTokenType.Null)
                {
                    if (xdataObj["oid"]!.Type != JTokenType.String || !Names.OidPattern.IsMatch((string)xdataObj["oid"]!))
                        throw TreeErrors.BadSchema("entity.xdata.oid không hợp lệ");
                }
            }
            if (entry["type"] is not JValue typeValue || typeValue.Type != JTokenType.String || ((string)typeValue!).Length == 0)
                throw TreeErrors.BadSchema("entity.type phải là chuỗi không rỗng");
            if (entry["props"] != null && entry["props"]!.Type != JTokenType.Null && !(entry["props"] is JObject))
                throw TreeErrors.BadSchema("entity.props phai la object");
        }
    }
}
