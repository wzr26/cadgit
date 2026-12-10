using System;
using System.Collections.Generic;
using CadGit.Core.Repo;

namespace CadGit.Core.Wt;

/// <summary>Loại thay đổi trong working tree (docs/plan/plan.md §6.5).</summary>
public static class StatusKind
{
    public const string New = "new";
    public const string Modified = "modified";
    public const string Moved = "moved";
    public const string Deleted = "deleted";
    public const string Unsupported = "unsupported";
    public const string LayerModified = "layer-modified";
    public const string Conflicted = "conflicted";
}

/// <summary>
/// Một mục thay đổi. `Id` là định danh chọn (`handle:{handle}` cho entity trong
/// bản vẽ, `oid:{oid}` cho mục đã xóa, `layer:{KEY}` cho layer).
/// </summary>
public sealed class StatusItem
{
    public string Id { get; }
    public string Kind { get; }
    public string? Oid { get; }
    public string? Handle { get; }

    /// <summary>Layer KEY hiện tại trong bản vẽ (null với mục đã xóa).</summary>
    public string? Layer { get; }

    public string? OldLayer { get; }

    /// <summary>Blob hiện tại trong bản vẽ (null với đã xóa/không hỗ trợ/layer).</summary>
    public string? Blob { get; }

    public string? OldBlob { get; }

    /// <summary>Thông tin layer cũ (null khi layer mới). Chỉ dùng cho layer-modified.</summary>
    public LayerInfo? OldLayerInfo { get; }

    /// <summary>Thông tin layer mới. Chỉ dùng cho layer-modified.</summary>
    public LayerInfo? NewLayerInfo { get; }

    public StatusItem(string id, string kind, string? oid, string? handle, string? layer, string? oldLayer, string? blob, string? oldBlob, LayerInfo? oldLayerInfo, LayerInfo? newLayerInfo)
    {
        Id = id;
        Kind = kind;
        Oid = oid;
        Handle = handle;
        Layer = layer;
        OldLayer = oldLayer;
        Blob = blob;
        OldBlob = oldBlob;
        OldLayerInfo = oldLayerInfo;
        NewLayerInfo = newLayerInfo;
    }
}

/// <summary>Kết quả `StatusService.Compute`: danh sách mục + cảnh báo (ví dụ COPY không rõ gốc).</summary>
public sealed class StatusResult
{
    public IReadOnlyList<StatusItem> Items { get; }
    public IReadOnlyList<string> Warnings { get; }

    public StatusResult(IReadOnlyList<StatusItem> items, IReadOnlyList<string> warnings)
    {
        Items = items;
        Warnings = warnings;
    }
}

/// <summary>So sánh working tree với cây của HEAD (docs/plan/plan.md §6.5, protocol §8).</summary>
public static class StatusService
{
    /// <summary>
    /// Tính trạng thái. Ném `units_mismatch` khi đơn vị bản vẽ khác repo, ném
    /// `sync_mismatch` khi điểm đồng bộ lệch HEAD (kịch bản S14: commit sau đó
    /// sẽ bị từ chối vì không có trạng thái đáng tin).
    /// </summary>
    public static StatusResult Compute(LocalRepo repo, IWorkingTree wt)
    {
        if (wt.Units != repo.Config.Units)
        {
            throw new CoreException(CoreErrorCode.UnitsMismatch,
                "đơn vị bản vẽ (" + wt.Units + ") khác kho bản vẽ (" + repo.Config.Units + ")",
                new Dictionary<string, object?> { ["working"] = wt.Units, ["repo"] = repo.Config.Units });
        }

        var headHash = repo.Refs.ReadHead().Hash;
        var sync = wt.ReadSyncCommit();
        if (sync != headHash)
        {
            throw new CoreException(CoreErrorCode.SyncMismatch,
                "điểm đồng bộ lệch HEAD: bản vẽ phản ánh " + (sync ?? "null") + ", HEAD là " + (headHash ?? "null"),
                new Dictionary<string, object?> { ["sync"] = sync, ["head"] = headHash });
        }

        var head = headHash == null ? EmptySnapshot() : repo.LoadSnapshot(headHash);
        var tracked = new HashSet<string>(repo.Config.TrackedLayers);
        var index = repo.ReadIndex();

        var items = new List<StatusItem>();
        var warnings = new List<string>();

        // ---- entity: nhóm theo oid để xử lý COPY (plan §6.1).
        var entities = wt.ListEntities(tracked);
        var byOid = new Dictionary<string, List<WtEntity>>();
        var noOid = new List<WtEntity>();
        foreach (var entity in entities)
        {
            if (entity.Oid == null) noOid.Add(entity);
            else
            {
                if (!byOid.TryGetValue(entity.Oid, out var group))
                {
                    group = new List<WtEntity>();
                    byOid[entity.Oid] = group;
                }
                group.Add(entity);
            }
        }

        var observed = new HashSet<string>();
        foreach (var single in noOid)
            items.Add(NewItem(single, null));

        foreach (var pair in byOid)
        {
            var oid = pair.Key;
            var group = pair.Value;
            WtEntity winner;
            var losers = new List<WtEntity>();
            if (group.Count == 1)
            {
                winner = group[0];
            }
            else
            {
                winner = ResolveCopy(oid, group, index, warnings);
                foreach (var loser in group)
                {
                    if (!ReferenceEquals(loser, winner)) losers.Add(loser);
                }
            }
            observed.Add(oid);

            var winnerItem = WinnerItem(winner, oid, head);
            if (winnerItem != null) items.Add(winnerItem);
            foreach (var loser in losers)
                items.Add(NewItem(loser, null));
        }

        // ---- deleted: oid trong HEAD (layer được theo dõi) mà bản vẽ không còn.
        var deleted = new List<string>();
        foreach (var pair in head.Objects)
        {
            if (!tracked.Contains(pair.Value.Layer)) continue;
            if (!observed.Contains(pair.Key)) deleted.Add(pair.Key);
        }
        deleted.Sort(Names.CompareCodePoints);
        foreach (var oid in deleted)
        {
            var headObject = head.Objects[oid];
            items.Add(new StatusItem("oid:" + oid, StatusKind.Deleted, oid, null,
                null, headObject.Layer, null, headObject.Blob, null, null));
        }

        // ---- layer: layer mới hoặc đổi props (chỉ layer được theo dõi).
        var wtLayers = wt.ListLayers();
        var layerKeys = new List<string>();
        foreach (var key in wtLayers.Keys)
        {
            if (tracked.Contains(key)) layerKeys.Add(key);
        }
        layerKeys.Sort(Names.CompareCodePoints);
        foreach (var key in layerKeys)
        {
            var info = wtLayers[key];
            if (!head.Layers.TryGetValue(key, out var headInfo))
            {
                items.Add(new StatusItem("layer:" + key, StatusKind.LayerModified, null, null,
                    key, null, null, null, null, info));
            }
            else if (!Diff.SameLayerInfo(headInfo, info))
            {
                items.Add(new StatusItem("layer:" + key, StatusKind.LayerModified, null, null,
                    key, null, null, null, headInfo, info));
            }
        }

        // ---- conflicted: oid trong conflicts.json lấn át mục thường.
        var conflicts = repo.ReadConflicts();
        var conflictedOids = new HashSet<string>();
        foreach (var conflict in conflicts)
        {
            if (conflict.Oid != null) conflictedOids.Add(conflict.Oid);
        }
        if (conflictedOids.Count > 0)
        {
            var kept = new List<StatusItem>();
            var handled = new HashSet<string>();
            foreach (var item in items)
            {
                if (item.Oid != null && conflictedOids.Contains(item.Oid) && item.Kind != StatusKind.Deleted)
                {
                    kept.Add(new StatusItem(item.Id, StatusKind.Conflicted, item.Oid, item.Handle,
                        item.Layer, item.OldLayer, item.Blob, item.OldBlob, null, null));
                    handled.Add(item.Oid);
                }
                else
                {
                    kept.Add(item);
                }
            }
            foreach (var oid in conflictedOids)
            {
                if (handled.Contains(oid)) continue;
                string? layer = null;
                string? blob = null;
                if (head.Objects.TryGetValue(oid, out var headObject))
                {
                    layer = headObject.Layer;
                    blob = headObject.Blob;
                }
                kept.Add(new StatusItem("oid:" + oid, StatusKind.Conflicted, oid, null,
                    layer, layer, blob, blob, null, null));
            }
            items = kept;
        }

        return new StatusResult(items, warnings);
    }

    private static StatusItem? WinnerItem(WtEntity winner, string oid, Snapshot head)
    {
        if (!head.Objects.TryGetValue(oid, out var headObject))
            return NewItem(winner, oid);
        var blob = BlobOf(winner);
        if (blob == null)
            return UnsupportedItem(winner);
        if (blob != headObject.Blob)
        {
            // Đổi nội dung (kể cả đổi cả layer): "modified" (như Diff.classify).
            return new StatusItem("handle:" + winner.Handle, StatusKind.Modified, oid, winner.Handle,
                winner.LayerKey, headObject.Layer, blob, headObject.Blob, null, null);
        }
        if (winner.LayerKey != headObject.Layer)
        {
            return new StatusItem("handle:" + winner.Handle, StatusKind.Moved, oid, winner.Handle,
                winner.LayerKey, headObject.Layer, blob, headObject.Blob, null, null);
        }
        return null;
    }

    private static StatusItem NewItem(WtEntity entity, string? keepOid)
    {
        var blob = BlobOf(entity);
        if (blob == null)
            return UnsupportedItem(entity);
        return new StatusItem("handle:" + entity.Handle, StatusKind.New, keepOid, entity.Handle,
            entity.LayerKey, null, blob, null, null, null);
    }

    private static StatusItem UnsupportedItem(WtEntity entity)
    {
        return new StatusItem("handle:" + entity.Handle, StatusKind.Unsupported, entity.Oid, entity.Handle,
            entity.LayerKey, null, null, null, null, null);
    }

    private static string? BlobOf(WtEntity entity)
    {
        if (entity.Unsupported) return null;
        return EntityConverter.ToBlob(entity.ToWorkingTreeObject()).Hash;
    }

    /// <summary>
    /// Chọn entity giữ `oid` khi COPY (plan §6.1): entity có handle khớp `index`
    /// giữ; các entity còn lại là mới. Không xác định được thì giữ handle nhỏ
    /// nhất (so byte) và ghi cảnh báo.
    /// </summary>
    private static WtEntity ResolveCopy(string oid, List<WtEntity> group, Dictionary<string, IndexEntry> index, List<string> warnings)
    {
        if (index.TryGetValue(oid, out var entry) && entry.Handle != null)
        {
            var indexed = entry.Handle.Value.ToString(System.Globalization.CultureInfo.InvariantCulture);
            foreach (var entity in group)
            {
                if (entity.Handle == indexed) return entity;
            }
        }
        var winner = group[0];
        foreach (var entity in group)
        {
            if (Names.CompareCodePoints(entity.Handle, winner.Handle) < 0) winner = entity;
        }
        warnings.Add("COPY trung oid " + oid + ": giu handle " + winner.Handle);
        return winner;
    }

    private static Snapshot EmptySnapshot()
    {
        return new Snapshot(
            new SortedDictionary<string, LayerInfo>(Utf8StringComparer.Instance),
            new SortedDictionary<string, SnapshotObject>(Utf8StringComparer.Instance));
    }
}
