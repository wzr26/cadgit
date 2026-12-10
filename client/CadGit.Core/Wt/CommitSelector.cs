using System;
using System.Collections.Generic;

namespace CadGit.Core.Wt;

/// <summary>
/// Chọn thay đổi để commit: cây mới = cây HEAD + chỉ các thay đổi được tick
/// (docs/plan/plan.md §6.6, spec/protocol.md §8). Thay đổi không tick ở lại bản vẽ.
///
/// Xóa ghi theo oid ở HEAD (không phụ thuộc layer đang active). Object mới được
/// tick mà chưa có `oid` (hoặc `oid` đã có chủ) thì nhận `oid` mới.
/// </summary>
public static class CommitSelector
{
    /// <summary>
    /// Dựng snapshot mới từ HEAD và các mục được chọn (`selectedIds` theo
    /// `StatusItem.Id`). Hàm thuần: không sửa HEAD hay danh sách mục.
    /// </summary>
    public static Snapshot BuildSnapshot(Snapshot head, IReadOnlyList<StatusItem> items, IReadOnlyCollection<string> selectedIds)
    {
        var selected = new HashSet<string>(selectedIds);
        var byId = new Dictionary<string, StatusItem>();
        foreach (var item in items)
            byId[item.Id] = item;
        foreach (var id in selected)
        {
            if (!byId.ContainsKey(id))
                throw TreeErrors.InvalidSnapshot("mục được chọn không tồn tại: " + id);
        }

        var layers = new SortedDictionary<string, LayerInfo>(Utf8StringComparer.Instance);
        foreach (var pair in head.Layers) layers[pair.Key] = pair.Value;
        var objects = new SortedDictionary<string, SnapshotObject>(Utf8StringComparer.Instance);
        foreach (var pair in head.Objects) objects[pair.Key] = pair.Value;

        // Layer trước (object mới có thể cần layer mới), rồi tới object.
        foreach (var item in items)
        {
            if (!selected.Contains(item.Id)) continue;
            if (item.Kind != StatusKind.LayerModified) continue;
            if (item.NewLayerInfo == null)
                throw TreeErrors.InvalidSnapshot("thieu thong tin layer: " + item.Id);
            layers[item.Layer!] = item.NewLayerInfo;
        }

        foreach (var item in items)
        {
            if (!selected.Contains(item.Id)) continue;
            switch (item.Kind)
            {
                case StatusKind.LayerModified:
                    break;
                case StatusKind.New:
                    {
                        if (item.Layer == null || item.Blob == null)
                            throw TreeErrors.InvalidSnapshot("thieu layer/blob: " + item.Id);
                        var oid = item.Oid;
                        if (oid == null || objects.ContainsKey(oid))
                            oid = Guid.NewGuid().ToString("D");
                        objects[oid] = new SnapshotObject(item.Layer, item.Blob);
                        break;
                    }
                case StatusKind.Modified:
                case StatusKind.Moved:
                    {
                        if (item.Oid == null || item.Layer == null || item.Blob == null)
                            throw TreeErrors.InvalidSnapshot("thieu oid/layer/blob: " + item.Id);
                        objects[item.Oid] = new SnapshotObject(item.Layer, item.Blob);
                        break;
                    }
                case StatusKind.Deleted:
                    {
                        if (item.Oid == null)
                            throw TreeErrors.InvalidSnapshot("thieu oid: " + item.Id);
                        objects.Remove(item.Oid);
                        break;
                    }
                default:
                    throw TreeErrors.InvalidSnapshot("không thể commit mục " + item.Kind + ": " + item.Id);
            }
        }

        return SnapshotValidator.Validate(SnapshotValidator.ToJObject(new Snapshot(layers, objects)));
    }
}
