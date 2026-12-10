using System.Collections.Generic;
using CadGit.Core.Wt;

namespace CadGit.Core.Sync;

/// <summary>Kết quả pull: cập nhật, gộp sạch, hoặc dừng ở xung đột.</summary>
public enum PullOutcome
{
    UpToDate,
    FastForward,
    Merged,
    Conflicts,
}

/// <summary>Kết quả `SyncService.PullAsync`.</summary>
public sealed class PullResult
{
    public PullOutcome Outcome { get; }
    public string Head { get; }
    public MergeSession? Session { get; }

    public PullResult(PullOutcome outcome, string head, MergeSession? session)
    {
        Outcome = outcome;
        Head = head;
        Session = session;
    }
}

/// <summary>Kết quả `SyncService.PushAsync`.</summary>
public sealed class PushResult
{
    /// <summary>False khi đã cập nhật (không gửi gì).</summary>
    public bool Pushed { get; }

    public int SentObjects { get; }
    public string Head { get; }

    /// <summary>
    /// Thời gian từng pha (ms), chỉ để chẩn đoán hiệu năng (P4-04a): `collect`,
    /// `has`, `upload`, `refs`, `total`. Rỗng khi không bật `CADGIT_TIMING`.
    /// </summary>
    public IReadOnlyDictionary<string, long> Timings { get; }

    public PushResult(bool pushed, int sentObjects, string head,
        IReadOnlyDictionary<string, long>? timings = null)
    {
        Pushed = pushed;
        SentObjects = sentObjects;
        Head = head;
        Timings = timings ?? new Dictionary<string, long>();
    }
}

/// <summary>
/// Phiên merge đang dở (sống trong `MERGE_HEAD` + `conflicts.json` nên CLI
/// gọi nhiều tiến trình vẫn tiếp tục được). Tải lại bằng `MergeSession.Load`.
/// </summary>
public sealed class MergeSession
{
    public string Base { get; }
    public string Head { get; }
    public string Theirs { get; }
    public IReadOnlyList<Conflict> Conflicts { get; }

    public MergeSession(string @base, string head, string theirs, IReadOnlyList<Conflict> conflicts)
    {
        Base = @base;
        Head = head;
        Theirs = theirs;
        Conflicts = conflicts;
    }

    /// <summary>
    /// Tải phiên merge đang dở từ kho (null khi không merge).
    /// Gốc chung tính lại từ đồ thị (khớp lần merge ban đầu).
    /// </summary>
    public static MergeSession? Load(Repo.LocalRepo repo)
    {
        var theirs = repo.ReadMergeHead();
        if (theirs == null) return null;
        var headHash = repo.Refs.ReadHead().Hash;
        if (headHash == null)
            throw TreeErrors.InvalidSnapshot("HEAD chưa có commit");
        var mergeBase = repo.MergeBase(headHash, theirs);
        return new MergeSession(
            mergeBase ?? EmptySnapshotRoot(repo),
            headHash,
            theirs,
            repo.ReadConflicts());
    }

    private static string EmptySnapshotRoot(Repo.LocalRepo repo)
    {
        var empty = new Snapshot(
            new SortedDictionary<string, LayerInfo>(Utf8StringComparer.Instance),
            new SortedDictionary<string, SnapshotObject>(Utf8StringComparer.Instance));
        var built = TreeBuilder.BuildTree(empty);
        foreach (var treeObject in built.Objects)
            repo.Objects.Put(treeObject.Kind, treeObject.Body);
        return built.Root;
    }
}
