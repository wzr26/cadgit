using System;
using System.Collections.Generic;
using System.Linq;
using Newtonsoft.Json;

namespace CadGit.Core.Net;

/// <summary>Một object phụ thuộc cần xem lại (`GET .../impact-flags`, P7-07).</summary>
public sealed class ImpactFlagInfo
{
    [JsonProperty("id")]
    public long Id { get; set; }

    [JsonProperty("targetOid")]
    public string TargetOid { get; set; } = string.Empty;

    /// <summary>KEY của layer chứa object phụ thuộc (chữ hoa).</summary>
    [JsonProperty("targetLayer")]
    public string? TargetLayer { get; set; }

    [JsonProperty("sourceOid")]
    public string SourceOid { get; set; } = string.Empty;

    [JsonProperty("sourceCommit")]
    public string SourceCommit { get; set; } = string.Empty;

    [JsonProperty("state")]
    public string State { get; set; } = string.Empty;
}

/// <summary>Kết quả `GET .../impact-flags`.</summary>
public sealed class ImpactFlagList
{
    [JsonProperty("total")]
    public int Total { get; set; }

    [JsonProperty("flags")]
    public List<ImpactFlagInfo> Flags { get; set; } = new List<ImpactFlagInfo>();
}

/// <summary>
/// Tóm tắt cờ "cần xem lại" cho `CG_PULL`: chỉ đếm object thuộc layer mà bản
/// vẽ cục bộ đang theo dõi (logic thuần, test không cần AutoCAD).
/// </summary>
public static class ImpactSummary
{
    /// <summary>Số cờ đang mở có layer đích nằm trong <paramref name="trackedLayerKeys"/> (so KEY không phân biệt hoa thường).</summary>
    public static int CountTracked(IEnumerable<ImpactFlagInfo> flags, IEnumerable<string> trackedLayerKeys)
    {
        var tracked = new HashSet<string>(trackedLayerKeys, StringComparer.OrdinalIgnoreCase);
        return flags.Count(flag =>
            flag.State == "open" && flag.TargetLayer != null && tracked.Contains(flag.TargetLayer));
    }

    /// <summary>Dòng báo cho người dùng; rỗng khi không có gì cần xem.</summary>
    public static string Describe(int trackedCount, string serverUrl, string owner, string repo)
    {
        if (trackedCount <= 0) return string.Empty;
        string url = serverUrl.TrimEnd('/') + "/" + Uri.EscapeDataString(owner) + "/" + Uri.EscapeDataString(repo);
        return "Có " + trackedCount + " object cần xem lại thuộc layer đang theo dõi" +
               " (thực địa đổi gần chúng). Xem trên web: " + url +
               " (tab Bản vẽ, mục \"Cần xem lại\").";
    }
}
