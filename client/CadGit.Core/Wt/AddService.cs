using CadGit.Core.Repo;

namespace CadGit.Core.Wt;

/// <summary>Theo dõi layer: thêm layer vào `trackedLayers` (docs/plan/plan.md §6.5).</summary>
public static class AddService
{
    /// <summary>
    /// Thêm một layer vào danh sách theo dõi (nhận tên gốc hoặc KEY, so không
    /// phân biệt hoa thường như AutoCAD). Layer phải tồn tại trong bản vẽ.
    /// </summary>
    public static void AddLayer(LocalRepo repo, IWorkingTree wt, string layerNameOrKey)
    {
        var wanted = Names.LayerKey(layerNameOrKey);
        var layers = wt.ListLayers();
        string? found = null;
        foreach (var key in layers.Keys)
        {
            if (key == wanted)
            {
                found = key;
                break;
            }
        }
        if (found == null)
        {
            throw TreeErrors.InvalidSnapshot("layer không tồn tại trong bản vẽ: " + layerNameOrKey,
                new System.Collections.Generic.Dictionary<string, object?> { ["layer"] = layerNameOrKey });
        }
        if (!repo.Config.TrackedLayers.Contains(found))
        {
            repo.Config.TrackedLayers.Add(found);
            repo.SaveConfig();
        }
    }
}
