using System;
using System.Collections.Generic;
using System.Text;
using System.Threading;
using CadGit.Core.Net;

namespace CadGit.Core.Sync;

/// <summary>
/// Giao diện tùy chọn của `ISyncUi` (P7-05, D48): hỏi người dùng "tiếp tục hay dừng"
/// khi sắp gửi commit sửa layer của đội khác. Chỉ là cảnh báo: người dùng chọn tiếp
/// thì làm bình thường. `ISyncUi` nào không cài giao diện này thì `SyncService`
/// không kiểm tra gì (không thêm lời gọi mạng).
/// </summary>
public interface IForeignLayerPrompt
{
    /// <summary>`true` = tiếp tục, `false` = dừng. Không được giữ transaction AutoCAD khi hỏi.</summary>
    System.Threading.Tasks.Task<bool> ConfirmForeignLayersAsync(IReadOnlyList<ForeignLayerInfo> layers, CancellationToken ct);
}

/// <summary>Quy ước chữ và tính toán cho cảnh báo sửa layer của đội khác.</summary>
public static class ForeignLayers
{
    /// <summary>Layer mà một diff chạm vào (object thêm/sửa/xóa/chuyển vào/chuyển ra, hoặc thuộc tính layer đổi).</summary>
    public static ISet<string> TouchedLayers(DiffResult diff)
    {
        var keys = new SortedSet<string>(StringComparer.Ordinal);
        foreach (var change in diff.Changes)
        {
            if (change.OldLayer != null) keys.Add(change.OldLayer);
            if (change.NewLayer != null) keys.Add(change.NewLayer);
        }
        foreach (var change in diff.LayerChanges) keys.Add(change.Layer);
        return keys;
    }

    /// <summary>Câu cảnh báo tiếng Việt.</summary>
    public static string Message(IReadOnlyList<ForeignLayerInfo> layers)
    {
        var text = new StringBuilder("Bạn đang sửa layer của đội khác: ");
        for (int i = 0; i < layers.Count; i++)
        {
            if (i > 0) text.Append(", ");
            text.Append(layers[i].Layer);
            if (!string.IsNullOrEmpty(layers[i].Owners)) text.Append(" (chủ: ").Append(layers[i].Owners).Append(')');
        }
        return text.ToString();
    }
}
