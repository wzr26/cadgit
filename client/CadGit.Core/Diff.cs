using System;
using System.Collections.Generic;

namespace CadGit.Core;

/// <summary>Loại thay đổi của một object (spec/protocol.md §7).</summary>
public static class ChangeKind
{
    public const string Add = "add";
    public const string Delete = "delete";
    public const string Modify = "modify";
    public const string Move = "move";
}

/// <summary>Một thay đổi của object.</summary>
public sealed class Change
{
    public string Oid { get; }
    public string Kind { get; }
    public string? OldLayer { get; }
    public string? NewLayer { get; }
    public string? OldBlob { get; }
    public string? NewBlob { get; }

    public Change(string oid, string kind, string? oldLayer, string? newLayer, string? oldBlob, string? newBlob)
    {
        Oid = oid;
        Kind = kind;
        OldLayer = oldLayer;
        NewLayer = newLayer;
        OldBlob = oldBlob;
        NewBlob = newBlob;
    }
}

/// <summary>
/// Một thay đổi của layer. Theo spec/protocol.md §7 chỉ có `add` và `modify`:
/// layer bị xoá không được ghi trong `layerChanges`.
/// </summary>
public sealed class LayerChange
{
    public string Layer { get; }
    public string Kind { get; }
    public LayerInfo? Old { get; }
    public LayerInfo New { get; }

    public LayerChange(string layer, string kind, LayerInfo? old, LayerInfo New)
    {
        Layer = layer;
        Kind = kind;
        Old = old;
        this.New = New;
    }
}

/// <summary>Kết quả so sánh.</summary>
public sealed class DiffResult
{
    public IReadOnlyList<Change> Changes { get; }
    public IReadOnlyList<LayerChange> LayerChanges { get; }

    public DiffResult(IReadOnlyList<Change> changes, IReadOnlyList<LayerChange> layerChanges)
    {
        Changes = changes;
        LayerChanges = layerChanges;
    }
}

/// <summary>So sánh hai snapshot hoặc hai cây (spec/protocol.md §7).</summary>
public static class Diff
{
    internal static bool SameLayerInfo(LayerInfo a, LayerInfo b)
    {
        if (a.Name != b.Name) return false;
        if (a.Props.Color != b.Props.Color) return false;
        if (a.Props.Linetype != b.Props.Linetype) return false;
        if (a.Props.Lineweight != b.Props.Lineweight) return false;
        return (a.Props.Description ?? string.Empty) == (b.Props.Description ?? string.Empty);
    }

    private static LayerInfo LayerInfoFrom(string name, LayerProps props)
    {
        return new LayerInfo(name, props);
    }

    private static Change? Classify(string oid, SnapshotObject? oldObject, SnapshotObject? newObject)
    {
        if (oldObject == null && newObject != null)
        {
            return new Change(oid, ChangeKind.Add, null, newObject.Layer, null, newObject.Blob);
        }
        if (oldObject != null && newObject == null)
        {
            return new Change(oid, ChangeKind.Delete, oldObject.Layer, null, oldObject.Blob, null);
        }
        if (oldObject == null || newObject == null) return null;

        if (oldObject.Blob != newObject.Blob)
        {
            // Đổi nội dung, kể cả khi đổi cả layer: vẫn là "modify".
            return new Change(oid, ChangeKind.Modify, oldObject.Layer, newObject.Layer, oldObject.Blob, newObject.Blob);
        }
        if (oldObject.Layer != newObject.Layer)
        {
            return new Change(oid, ChangeKind.Move, oldObject.Layer, newObject.Layer, oldObject.Blob, newObject.Blob);
        }
        return null;
    }

    /// <summary>So sánh hai snapshot (spec/protocol.md §7).</summary>
    public static DiffResult DiffSnapshots(Snapshot from, Snapshot to)
    {
        var oids = new SortedSet<string>(Utf8StringComparer.Instance);
        foreach (var key in from.Objects.Keys) oids.Add(key);
        foreach (var key in to.Objects.Keys) oids.Add(key);
        var changes = new List<Change>();
        foreach (var oid in oids)
        {
            from.Objects.TryGetValue(oid, out var oldObject);
            to.Objects.TryGetValue(oid, out var newObject);
            var change = Classify(oid, oldObject, newObject);
            if (change != null) changes.Add(change);
        }

        var layerKeys = new SortedSet<string>(Utf8StringComparer.Instance);
        foreach (var key in from.Layers.Keys) layerKeys.Add(key);
        foreach (var key in to.Layers.Keys) layerKeys.Add(key);
        var layerChanges = new List<LayerChange>();
        foreach (var key in layerKeys)
        {
            from.Layers.TryGetValue(key, out var oldInfo);
            to.Layers.TryGetValue(key, out var newInfo);
            if (newInfo == null) continue; // layer bị xoá: §7 không có "delete"
            if (oldInfo == null)
            {
                layerChanges.Add(new LayerChange(key, ChangeKind.Add, null, newInfo));
            }
            else if (!SameLayerInfo(oldInfo, newInfo))
            {
                layerChanges.Add(new LayerChange(key, ChangeKind.Modify, oldInfo, newInfo));
            }
        }

        return new DiffResult(changes, layerChanges);
    }

    /// <summary>
    /// So sánh hai cây, tăng dần (spec/protocol.md §3 bước 6c và §7).
    /// `from` null nghĩa là cây rỗng (commit gốc), mọi thứ đều là `add`.
    /// </summary>
    public static DiffResult DiffTrees(string? from, string to, Func<string, StoredObject?> load)
    {
        if (from == null)
        {
            var snapshot = TreeReader.Flatten(to, load);
            return DiffSnapshots(EmptySnapshot(), snapshot);
        }
        if (from == to)
        {
            return new DiffResult(new List<Change>(), new List<LayerChange>());
        }

        var parentRoot = TreeReader.ReadRoot(from, load);
        var nextRoot = TreeReader.ReadRoot(to, load);

        var parentLayers = new Dictionary<string, string>();
        foreach (var entry in parentRoot.Layers) parentLayers[entry.Key] = entry.Value;
        var nextLayers = new Dictionary<string, string>();
        foreach (var entry in nextRoot.Layers) nextLayers[entry.Key] = entry.Value;

        var parentSide = new Dictionary<string, SnapshotObject>();
        var nextSide = new Dictionary<string, SnapshotObject>();
        var layerChanges = new List<LayerChange>();

        var layerKeys = new SortedSet<string>(Utf8StringComparer.Instance);
        foreach (var key in parentLayers.Keys) layerKeys.Add(key);
        foreach (var key in nextLayers.Keys) layerKeys.Add(key);
        foreach (var key in layerKeys)
        {
            parentLayers.TryGetValue(key, out var parentHash);
            nextLayers.TryGetValue(key, out var nextHash);

            // Nhánh cây có cùng mã băm: bỏ qua, không nạp.
            if (parentHash == nextHash) continue;

            LayerBody? parentLayer = parentHash != null ? TreeReader.ReadLayer(parentHash, load) : null;
            LayerBody? nextLayer = nextHash != null ? TreeReader.ReadLayer(nextHash, load) : null;

            if (nextLayer != null)
            {
                var newInfo = LayerInfoFrom(nextLayer.Name, nextLayer.Props);
                if (parentLayer == null)
                {
                    layerChanges.Add(new LayerChange(key, ChangeKind.Add, null, newInfo));
                }
                else
                {
                    var oldInfo = LayerInfoFrom(parentLayer.Name, parentLayer.Props);
                    if (!SameLayerInfo(oldInfo, newInfo))
                        layerChanges.Add(new LayerChange(key, ChangeKind.Modify, oldInfo, newInfo));
                }
            }

            var parentBuckets = new Dictionary<string, string>();
            if (parentLayer != null)
            {
                foreach (var entry in parentLayer.Buckets) parentBuckets[entry.Key] = entry.Value;
            }
            var nextBuckets = new Dictionary<string, string>();
            if (nextLayer != null)
            {
                foreach (var entry in nextLayer.Buckets) nextBuckets[entry.Key] = entry.Value;
            }
            var bucketKeys = new SortedSet<string>(Utf8StringComparer.Instance);
            foreach (var bucketKey in parentBuckets.Keys) bucketKeys.Add(bucketKey);
            foreach (var bucketKey in nextBuckets.Keys) bucketKeys.Add(bucketKey);

            foreach (var bucketKey in bucketKeys)
            {
                parentBuckets.TryGetValue(bucketKey, out var parentBucketHash);
                nextBuckets.TryGetValue(bucketKey, out var nextBucketHash);
                if (parentBucketHash == nextBucketHash) continue;

                BucketBody? parentBucket = parentBucketHash != null ? TreeReader.ReadBucket(parentBucketHash, load) : null;
                BucketBody? nextBucket = nextBucketHash != null ? TreeReader.ReadBucket(nextBucketHash, load) : null;

                if (parentBucket != null)
                {
                    foreach (var entry in parentBucket.Objects)
                        parentSide[entry.Key] = new SnapshotObject(key, entry.Value);
                }
                if (nextBucket != null)
                {
                    foreach (var entry in nextBucket.Objects)
                        nextSide[entry.Key] = new SnapshotObject(key, entry.Value);
                }
            }
        }

        var oids = new SortedSet<string>(Utf8StringComparer.Instance);
        foreach (var key in parentSide.Keys) oids.Add(key);
        foreach (var key in nextSide.Keys) oids.Add(key);
        var changes = new List<Change>();
        foreach (var oid in oids)
        {
            parentSide.TryGetValue(oid, out var oldObject);
            nextSide.TryGetValue(oid, out var newObject);
            var change = Classify(oid, oldObject, newObject);
            if (change != null) changes.Add(change);
        }

        layerChanges.Sort((a, b) => Names.CompareCodePoints(a.Layer, b.Layer));
        return new DiffResult(changes, layerChanges);
    }

    private static Snapshot EmptySnapshot()
    {
        return new Snapshot(
            new SortedDictionary<string, LayerInfo>(Utf8StringComparer.Instance),
            new SortedDictionary<string, SnapshotObject>(Utf8StringComparer.Instance));
    }
}
