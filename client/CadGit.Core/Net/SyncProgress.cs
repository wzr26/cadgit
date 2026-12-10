namespace CadGit.Core.Net;

/// <summary>Tiến độ đồng bộ, báo qua `IProgress&lt;SyncProgress&gt;`.</summary>
public sealed class SyncProgress
{
    /// <summary>Giai đoạn: `has`, `upload`, `fetch`.</summary>
    public string Phase { get; }

    public int Done { get; }
    public int Total { get; }

    public SyncProgress(string phase, int done, int total)
    {
        Phase = phase;
        Done = done;
        Total = total;
    }
}
