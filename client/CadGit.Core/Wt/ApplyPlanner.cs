using System;
using System.Collections.Generic;
using Newtonsoft.Json.Linq;

namespace CadGit.Core.Wt;

/// <summary>
/// Tính danh sách thao tác để đưa working tree về một snapshot đích
/// (docs/plan/plan.md §6.9): tạo/sửa tại chỗ (giữ handle), xóa, đổi layer.
/// Đổi kiểu entity thì xóa rồi tạo lại (gắn lại đúng `oid`).
///
/// Hàm thuần: không đụng bản vẽ. Kẻ gọi áp bằng `IWorkingTree.ApplyOperations`.
/// Entity không `oid` trong bản vẽ hiện tại được giữ nguyên (không xóa):
/// đó là thay đổi chưa commit, chỉ xóa khi revert tường minh.
/// </summary>
public static class ApplyPlanner
{
    /// <param name="current">Entity hiện tại trong bản vẽ.</param>
    /// <param name="currentLayers">Layer hiện tại trong bản vẽ, theo KEY.</param>
    /// <param name="target">Snapshot đích.</param>
    /// <param name="blobLoader">Nạp thân blob theo hash (null khi thiếu).</param>
    public static IReadOnlyList<WtOperation> Plan(
        IReadOnlyList<WtEntity> current,
        IReadOnlyDictionary<string, LayerInfo> currentLayers,
        Snapshot target,
        Func<string, string?> blobLoader)
    {
        var ops = new List<WtOperation>();

        // ---- layer trước: tạo mới, cập nhật props.
        var layerKeys = new List<string>(target.Layers.Keys);
        layerKeys.Sort(Names.CompareCodePoints);
        foreach (var key in layerKeys)
        {
            var info = target.Layers[key];
            if (!currentLayers.TryGetValue(key, out var currentInfo))
            {
                ops.Add(WtOperation.CreateLayer(key, info));
            }
            else if (!Diff.SameLayerInfo(currentInfo, info))
            {
                ops.Add(WtOperation.UpdateLayerProps(key, info));
            }
        }

        var byOid = new Dictionary<string, WtEntity>();
        foreach (var entity in current)
        {
            if (entity.Oid != null && !byOid.ContainsKey(entity.Oid))
                byOid[entity.Oid] = entity;
        }

        var deletes = new List<WtOperation>();
        var creates = new List<WtOperation>();
        var moves = new List<WtOperation>();
        var updates = new List<WtOperation>();

        var oids = new List<string>(target.Objects.Keys);
        oids.Sort(Names.CompareCodePoints);
        foreach (var oid in oids)
        {
            var state = target.Objects[oid];
            var body = blobLoader(state.Blob);
            if (body == null)
                throw TreeErrors.MissingObject(state.Blob);
            var type = ReadBlobType(body);
            var payload = EntityConverter.FromBlob(body);

            if (!byOid.TryGetValue(oid, out var entity))
            {
                creates.Add(WtOperation.Create(oid, state.Layer,
                    type, payload["geom"]!, (JObject)payload["props"]!));
                continue;
            }
            if (entity.Unsupported || entity.Type != type)
            {
                // Đổi kiểu (hoặc trước đây không đọc được): xóa rồi tạo lại.
                deletes.Add(WtOperation.Delete(entity.Handle, oid));
                creates.Add(WtOperation.Create(oid, state.Layer,
                    type, payload["geom"]!, (JObject)payload["props"]!));
                continue;
            }
            var currentBlob = TryBlobOf(entity);
            if (currentBlob == null || currentBlob != state.Blob)
            {
                updates.Add(WtOperation.Update(entity.Handle, oid, state.Layer,
                    type, payload["geom"]!, (JObject)payload["props"]!));
            }
            else if (entity.LayerKey != state.Layer)
            {
                moves.Add(WtOperation.ChangeLayer(entity.Handle, oid, state.Layer));
            }
        }

        var targetOids = new HashSet<string>(target.Objects.Keys);
        foreach (var entity in current)
        {
            if (entity.Oid != null && !targetOids.Contains(entity.Oid))
                deletes.Add(WtOperation.Delete(entity.Handle, entity.Oid));
        }

        ops.AddRange(deletes);
        ops.AddRange(creates);
        ops.AddRange(moves);
        ops.AddRange(updates);
        return ops;
    }

    private static string ReadBlobType(string body)
    {
        var parsed = JToken.Parse(body);
        if (!(parsed is JObject blob))
            throw TreeErrors.BadSchema("blob phai la object");
        var type = blob["type"];
        if (type == null || type.Type != JTokenType.String)
            throw TreeErrors.BadSchema("blob thieu type");
        return (string)type!;
    }

    private static string? TryBlobOf(WtEntity entity)
    {
        try
        {
            return EntityConverter.ToBlob(entity.ToWorkingTreeObject()).Hash;
        }
        catch (CoreException)
        {
            // Entity hiện tại hỏng (không lượng tử được): cứ ghi đè bằng đích.
            return null;
        }
    }
}
