using System;
using System.Collections.Generic;
using CadGit.Core.Repo;

namespace CadGit.Core.Wt;

/// <summary>
/// Đưa các mục được chọn về trạng thái của HEAD: trả về danh sách thao tác
/// (kẻ gọi áp bằng `IWorkingTree.ApplyOperations`).
///
/// Quy tắc: mục `new` được chọn → xóa entity; các mục còn lại → lọc thao tác
/// của `ApplyPlanner` về đích HEAD. Mục `unsupported`/`conflicted` được chọn
/// thì từ chối (không tự đoán ý người dùng).
/// </summary>
public static class RevertService
{
    public static IReadOnlyList<WtOperation> Revert(
        LocalRepo repo,
        IWorkingTree wt,
        IReadOnlyList<StatusItem> items,
        IReadOnlyCollection<string> selectedIds)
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

        var headHash = repo.Refs.ReadHead().Hash;
        var head = headHash == null ? EmptyHead() : repo.LoadSnapshot(headHash);
        var tracked = repo.Config.TrackedLayers;
        var current = wt.ListEntities(tracked);
        var currentLayers = wt.ListLayers();

        string? BlobLoader(string hash)
        {
            return repo.Objects.Has(hash) ? repo.Objects.Get(hash).Body : null;
        }

        var plan = ApplyPlanner.Plan(current, currentLayers, head, BlobLoader);
        var ops = new List<WtOperation>();

        foreach (var item in items)
        {
            if (!selected.Contains(item.Id)) continue;
            switch (item.Kind)
            {
                case StatusKind.New:
                    ops.Add(WtOperation.Delete(item.Handle, null));
                    break;
                case StatusKind.Modified:
                case StatusKind.Moved:
                case StatusKind.Deleted:
                    foreach (var op in plan)
                    {
                        if (MatchesEntity(op, item)) ops.Add(op);
                    }
                    break;
                case StatusKind.LayerModified:
                    foreach (var op in plan)
                    {
                        if (MatchesLayer(op, item)) ops.Add(op);
                    }
                    break;
                default:
                    throw TreeErrors.InvalidSnapshot("không thể revert mục " + item.Kind + ": " + item.Id);
            }
        }

        return ops;
    }

    private static bool MatchesEntity(WtOperation op, StatusItem item)
    {
        if (item.Oid != null && op.Oid == item.Oid) return true;
        if (item.Handle != null && op.Handle == item.Handle) return true;
        return false;
    }

    private static bool MatchesLayer(WtOperation op, StatusItem item)
    {
        return (op.Kind == WtOperationKind.CreateLayer || op.Kind == WtOperationKind.UpdateLayerProps)
            && op.Key == item.Layer;
    }

    private static Snapshot EmptyHead()
    {
        return new Snapshot(
            new SortedDictionary<string, LayerInfo>(Utf8StringComparer.Instance),
            new SortedDictionary<string, SnapshotObject>(Utf8StringComparer.Instance));
    }
}
