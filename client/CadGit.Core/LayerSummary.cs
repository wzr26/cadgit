using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;
using CadGit.Core.Repo;

namespace CadGit.Core;

/// <summary>Tóm tắt thay đổi của một layer (P5-12).</summary>
public sealed class LayerSummaryEntry
{
    /// <summary>KEY của layer (chuẩn hóa, dùng để sắp xếp).</summary>
    public string Key { get; }

    /// <summary>Tên hiển thị gốc của layer.</summary>
    public string Name { get; }

    public int Added { get; }
    public int Modified { get; }
    public int Deleted { get; }
    public int MovedIn { get; }
    public int MovedOut { get; }

    /// <summary>Layer đổi thuộc tính (màu, linetype, lineweight, mô tả).</summary>
    public bool PropsChanged { get; }

    /// <summary>Layer mới (chưa có ở phía gốc).</summary>
    public bool IsNewLayer { get; }

    /// <summary>Tác giả các commit mới đã chạm layer này (đã sắp xếp, không trùng).</summary>
    public IReadOnlyList<string> Authors { get; }

    public LayerSummaryEntry(
        string key, string name, int added, int modified, int deleted, int movedIn, int movedOut,
        bool propsChanged, bool isNewLayer, IReadOnlyList<string> authors)
    {
        Key = key;
        Name = name;
        Added = added;
        Modified = modified;
        Deleted = deleted;
        MovedIn = movedIn;
        MovedOut = movedOut;
        PropsChanged = propsChanged;
        IsNewLayer = isNewLayer;
        Authors = authors;
    }

    /// <summary>Ví dụ: "HIEN_TRANG: +2, sửa 3, −1 (tham-do)".</summary>
    public string Format()
    {
        var parts = new List<string>();
        var inv = CultureInfo.InvariantCulture;
        if (IsNewLayer) parts.Add("layer mới");
        if (Added > 0) parts.Add("+" + Added.ToString(inv));
        if (Modified > 0) parts.Add("sửa " + Modified.ToString(inv));
        if (Deleted > 0) parts.Add("−" + Deleted.ToString(inv));
        if (MovedIn > 0) parts.Add("chuyển vào " + MovedIn.ToString(inv));
        if (MovedOut > 0) parts.Add("chuyển ra " + MovedOut.ToString(inv));
        if (PropsChanged) parts.Add("đổi thuộc tính layer");
        var text = Name + ": " + string.Join(", ", parts);
        if (Authors.Count > 0) text += " (" + string.Join(", ", Authors) + ")";
        return text;
    }
}

/// <summary>Tóm tắt thay đổi theo layer giữa hai điểm của lịch sử.</summary>
public sealed class ChangeSummary
{
    public IReadOnlyList<LayerSummaryEntry> Layers { get; }

    /// <summary>Số commit mới.</summary>
    public int CommitCount { get; }

    /// <summary>Tác giả mọi commit mới (đã sắp xếp, không trùng).</summary>
    public IReadOnlyList<string> Authors { get; }

    public ChangeSummary(IReadOnlyList<LayerSummaryEntry> layers, int commitCount, IReadOnlyList<string> authors)
    {
        Layers = layers;
        CommitCount = commitCount;
        Authors = authors;
    }

    /// <summary>Không có layer nào đổi.</summary>
    public bool IsEmpty => Layers.Count == 0;

    /// <summary>Các dòng chữ để in ra dòng lệnh hoặc hộp xem trước; rỗng khi không có gì để báo.</summary>
    public IReadOnlyList<string> FormatLines()
    {
        var lines = new List<string>();
        if (CommitCount == 0 && IsEmpty) return lines;
        var head = "Thay đổi theo layer từ " + CommitCount.ToString(CultureInfo.InvariantCulture) + " commit mới";
        if (Authors.Count > 0) head += " (" + string.Join(", ", Authors) + ")";
        lines.Add(head + (IsEmpty ? ": không đổi layer nào." : ":"));
        foreach (var layer in Layers) lines.Add("  " + layer.Format());
        return lines;
    }

    public string Format() => string.Join("\n", FormatLines());
}

/// <summary>Diff của một commit mới và tác giả của nó (đầu vào của `LayerSummary.Compute`).</summary>
public sealed class CommitDiff
{
    public string Author { get; }
    public DiffResult Diff { get; }

    public CommitDiff(string author, DiffResult diff)
    {
        Author = author;
        Diff = diff;
    }
}

/// <summary>
/// Tóm tắt thay đổi theo layer (P5-12, L3). `Compute` là hàm thuần: nhận kết quả
/// diff đã có (`Diff.DiffSnapshots`/`DiffTrees`), không tự so sánh lại.
/// </summary>
public static class LayerSummary
{
    private sealed class Counter
    {
        public int Added, Modified, Deleted, MovedIn, MovedOut;
        public bool PropsChanged, IsNewLayer;
        public SortedSet<string> Authors = new SortedSet<string>(Utf8StringComparer.Instance);
    }

    /// <summary>
    /// `total`: diff tổng từ gốc tới đầu remote (quyết định các con số).
    /// `perCommit`: diff từng commit mới so với cha đầu tiên, chỉ để gán tác giả cho layer
    /// (null thì không có tác giả theo layer). `nameOf` đổi KEY layer thành tên hiển thị.
    /// Một object "modify" mà đổi cả layer tính là sửa ở layer mới, đồng thời chuyển ra khỏi layer cũ
    /// và chuyển vào layer mới.
    /// </summary>
    public static ChangeSummary Compute(
        DiffResult total,
        IReadOnlyList<CommitDiff>? perCommit,
        Func<string, string>? nameOf = null,
        int? commitCount = null,
        IEnumerable<string>? authors = null)
    {
        var map = new Dictionary<string, Counter>();
        Counter Of(string key)
        {
            if (!map.TryGetValue(key, out var c))
            {
                c = new Counter();
                map[key] = c;
            }
            return c;
        }

        foreach (var change in total.Changes)
        {
            switch (change.Kind)
            {
                case ChangeKind.Add:
                    Of(change.NewLayer!).Added++;
                    break;
                case ChangeKind.Delete:
                    Of(change.OldLayer!).Deleted++;
                    break;
                case ChangeKind.Modify:
                    Of(change.NewLayer!).Modified++;
                    if (change.OldLayer != change.NewLayer)
                    {
                        Of(change.OldLayer!).MovedOut++;
                        Of(change.NewLayer!).MovedIn++;
                    }
                    break;
                case ChangeKind.Move:
                    Of(change.OldLayer!).MovedOut++;
                    Of(change.NewLayer!).MovedIn++;
                    break;
            }
        }
        foreach (var lc in total.LayerChanges)
        {
            var c = Of(lc.Layer);
            if (lc.Kind == ChangeKind.Add) c.IsNewLayer = true;
            else c.PropsChanged = true;
        }

        var allAuthors = new SortedSet<string>(Utf8StringComparer.Instance);
        if (authors != null) foreach (var a in authors) allAuthors.Add(a);
        if (perCommit != null)
        {
            foreach (var cd in perCommit)
            {
                allAuthors.Add(cd.Author);
                var touched = new HashSet<string>();
                foreach (var ch in cd.Diff.Changes)
                {
                    if (ch.OldLayer != null) touched.Add(ch.OldLayer);
                    if (ch.NewLayer != null) touched.Add(ch.NewLayer);
                }
                foreach (var lc in cd.Diff.LayerChanges) touched.Add(lc.Layer);
                foreach (var key in touched)
                    if (map.TryGetValue(key, out var c)) c.Authors.Add(cd.Author);
            }
        }

        var keys = new List<string>(map.Keys);
        keys.Sort(Utf8StringComparer.Instance.Compare);
        var entries = new List<LayerSummaryEntry>();
        foreach (var key in keys)
        {
            var c = map[key];
            // Layer bị chạm nhưng triệt tiêu (vd. thêm rồi xóa) không có con số nào: bỏ qua.
            if (c.Added + c.Modified + c.Deleted + c.MovedIn + c.MovedOut == 0 && !c.PropsChanged && !c.IsNewLayer)
                continue;
            entries.Add(new LayerSummaryEntry(
                key, nameOf != null ? nameOf(key) : key,
                c.Added, c.Modified, c.Deleted, c.MovedIn, c.MovedOut,
                c.PropsChanged, c.IsNewLayer, c.Authors.ToList()));
        }
        int count = commitCount ?? (perCommit != null ? perCommit.Count : 0);
        return new ChangeSummary(entries, count, allAuthors.ToList());
    }

    /// <summary>
    /// Tóm tắt những gì nhánh remote mang tới so với HEAD cục bộ. Gốc so sánh là merge base
    /// (khi pull nhanh chính là HEAD; khi hai bên rẽ nhánh thì chỉ phần remote đóng góp, không
    /// lẫn thay đổi cục bộ). Trả về null khi remote không có commit mới (đã mới nhất hoặc HEAD đi trước).
    /// Chỉ đọc kho cục bộ, không mạng.
    /// </summary>
    public static ChangeSummary? ForRemote(LocalRepo repo, string headHash, string remoteHash)
    {
        if (headHash == remoteHash) return null;
        var mine = new HashSet<string>(repo.Log(headHash, null));
        var fresh = new List<string>();
        foreach (var hash in repo.Log(remoteHash, null))
            if (!mine.Contains(hash)) fresh.Add(hash);
        if (fresh.Count == 0) return null;

        string? mergeBase = repo.MergeBase(headHash, remoteHash);
        var remoteSnap = repo.LoadSnapshot(remoteHash);
        var baseSnap = mergeBase != null ? repo.LoadSnapshot(mergeBase) : EmptySnapshot();
        var total = Diff.DiffSnapshots(baseSnap, remoteSnap);

        var perCommit = new List<CommitDiff>();
        var authors = new List<string>();
        foreach (var hash in fresh)
        {
            var body = repo.ReadCommit(hash);
            authors.Add(body.AuthorName);
            // Commit gộp: diff so với cha đầu tiên sẽ gán nhầm cả công của nhánh kia cho người gộp.
            if (body.Parents.Count > 1) continue;
            var parentSnap = body.Parents.Count == 0 ? EmptySnapshot() : repo.LoadSnapshot(body.Parents[0]);
            perCommit.Add(new CommitDiff(body.AuthorName, Diff.DiffSnapshots(parentSnap, repo.LoadSnapshot(hash))));
        }

        Func<string, string> nameOf = key =>
        {
            if (remoteSnap.Layers.TryGetValue(key, out var info)) return info.Name;
            if (baseSnap.Layers.TryGetValue(key, out var oldInfo)) return oldInfo.Name;
            return key;
        };
        return Compute(total, perCommit, nameOf, fresh.Count, authors);
    }

    /// <summary>
    /// `ForRemote` cho nhánh đang đứng và `origin/&lt;nhánh&gt;`; null khi HEAD rời, chưa có commit,
    /// chưa có nhánh remote hoặc không có commit mới.
    /// </summary>
    public static ChangeSummary? ForCurrentBranch(LocalRepo repo)
    {
        var head = repo.Refs.ReadHead();
        if (head.Hash == null || head.Branch == null) return null;
        var remote = repo.Refs.ReadRemote(head.Branch);
        if (remote == null) return null;
        return ForRemote(repo, head.Hash, remote);
    }

    private static Snapshot EmptySnapshot() =>
        new Snapshot(
            new SortedDictionary<string, LayerInfo>(Utf8StringComparer.Instance),
            new SortedDictionary<string, SnapshotObject>(Utf8StringComparer.Instance));
}
