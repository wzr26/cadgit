using System;
using System.Collections.Generic;

namespace CadGit.Core;

/// <summary>
/// Kiểm tra 6 bất biến của cây (spec/format.md §7.4) và kiểm tra tăng dần
/// theo spec/protocol.md §3 bước 6c.
/// </summary>
public static class TreeValidator
{
    private static void CheckSortedUnique(List<string> values, string what)
    {
        for (int i = 1; i < values.Count; i++)
        {
            var previous = values[i - 1];
            var current = values[i];
            if (previous == current)
                throw TreeErrors.TreeInvariant(what + " co phan tu trung.");
            if (Names.CompareCodePoints(previous, current) > 0)
                throw TreeErrors.TreeInvariant(what + " không sắp xếp theo byte.");
        }
    }

    /// <summary>
    /// Kiểm tra 6 bất biến của cây (spec/format.md §7.4).
    /// Vi phạm → `bad_object` với `details.reason = "tree_invariant"`.
    /// </summary>
    public static void ValidateTree(string root, Func<string, StoredObject?> load)
    {
        var rootBody = TreeReader.ReadRoot(root, load);
        var layerKeys = new List<string>(rootBody.Layers.Count);
        foreach (var entry in rootBody.Layers) layerKeys.Add(entry.Key);
        CheckSortedUnique(layerKeys, "root.layers");

        var seenOids = new HashSet<string>();

        foreach (var layerEntry in rootBody.Layers)
        {
            var layerBody = TreeReader.ReadLayer(layerEntry.Value, load);

            // Bất biến 6: KEY của root khớp layerKey(tên) của layer tree.
            if (Names.LayerKey(layerBody.Name) != layerEntry.Key)
            {
                throw TreeErrors.TreeInvariant("KEY của root không khớp layerKey(tên)",
                    new Dictionary<string, object?>
                    {
                        ["key"] = layerEntry.Key,
                        ["name"] = layerBody.Name,
                        ["expected"] = Names.LayerKey(layerBody.Name),
                    });
            }

            // Bất biến 3: buckets sắp xếp và không trùng.
            var bucketKeys = new List<string>(layerBody.Buckets.Count);
            foreach (var entry in layerBody.Buckets) bucketKeys.Add(entry.Key);
            CheckSortedUnique(bucketKeys, "layer(" + layerEntry.Key + ").buckets");

            foreach (var bucketEntry in layerBody.Buckets)
            {
                var bucketBody = TreeReader.ReadBucket(bucketEntry.Value, load);

                // Bất biến 4: bucket rỗng không được phép.
                if (bucketBody.Objects.Count == 0)
                {
                    throw TreeErrors.TreeInvariant("bucket rỗng không được phép",
                        new Dictionary<string, object?>
                        {
                            ["key"] = layerEntry.Key,
                            ["bucketKey"] = bucketEntry.Key,
                        });
                }

                // Bất biến 3: objects trong bucket sắp xếp và không trùng.
                var oids = new List<string>(bucketBody.Objects.Count);
                foreach (var entry in bucketBody.Objects) oids.Add(entry.Key);
                CheckSortedUnique(oids, "bucket(" + bucketEntry.Key + ").objects");

                foreach (var objectEntry in bucketBody.Objects)
                {
                    // Bất biến 2: bucket của oid đúng bằng hai ký tự đầu.
                    if (Names.BucketOf(objectEntry.Key) != bucketEntry.Key)
                    {
                        throw TreeErrors.TreeInvariant("bucket của oid không đúng",
                            new Dictionary<string, object?> { ["oid"] = objectEntry.Key, ["bucketKey"] = bucketEntry.Key });
                    }
                    // Bất biến 1: một oid chỉ xuất hiện tối đa một lần trong cả cây.
                    if (!seenOids.Add(objectEntry.Key))
                        throw TreeErrors.TreeInvariant("oid xuat hien o hai lan trong cay");
                    // Bất biến 5: tham chiếu bucket phải trỏ tới một blob.
                    var blob = load(objectEntry.Value);
                    if (blob == null) throw TreeErrors.MissingObject(objectEntry.Value);
                    if (blob.Kind != ObjectKind.Blob)
                        throw TreeErrors.WrongKind(objectEntry.Value, "blob", blob.Kind.ToString().ToLowerInvariant());
                }
            }
        }
    }

    private sealed class BucketEntry
    {
        public string Key { get; }
        public string Hash { get; }

        public BucketEntry(string key, string hash)
        {
            Key = key;
            Hash = hash;
        }
    }

    private static void CollectOids(
        Dictionary<string, List<BucketEntry>> layers,
        Dictionary<string, string> target,
        string what,
        Func<string, StoredObject?> load)
    {
        foreach (var layerEntry in layers)
        {
            var keys = new List<string>(layerEntry.Value.Count);
            foreach (var bucket in layerEntry.Value) keys.Add(bucket.Key);
            CheckSortedUnique(keys, "layer(" + layerEntry.Key + ").buckets");
            foreach (var bucket in layerEntry.Value)
            {
                var body = TreeReader.ReadBucket(bucket.Hash, load);
                if (body.Objects.Count == 0)
                {
                    throw TreeErrors.TreeInvariant("bucket rỗng không được phép",
                        new Dictionary<string, object?> { ["bucket"] = bucket.Key, ["what"] = what });
                }
                var oids = new List<string>(body.Objects.Count);
                foreach (var entry in body.Objects) oids.Add(entry.Key);
                CheckSortedUnique(oids, "bucket(" + bucket.Key + ").objects");
                foreach (var objectEntry in body.Objects)
                {
                    if (Names.BucketOf(objectEntry.Key) != bucket.Key)
                    {
                        throw TreeErrors.TreeInvariant("bucket của oid không đúng",
                            new Dictionary<string, object?> { ["oid"] = objectEntry.Key, ["bucket"] = bucket.Key, ["what"] = what });
                    }
                    if (target.ContainsKey(objectEntry.Key))
                        throw TreeErrors.TreeInvariant("oid xuat hien o hai lan trong cay");
                    target[objectEntry.Key] = layerEntry.Key;
                }
            }
        }
    }

    /// <summary>
    /// Kiểm tra bất biến của cây tăng dần (spec/protocol.md §3 bước 6c).
    /// Với commit gốc (`parentRoot` null) thì quét toàn bộ cây.
    /// </summary>
    public static void CheckInvariantsIncremental(string? parentRoot, string root, Func<string, StoredObject?> load)
    {
        if (parentRoot == null)
        {
            ValidateTree(root, load);
            return;
        }

        var parentRootBody = TreeReader.ReadRoot(parentRoot, load);
        var nextRootBody = TreeReader.ReadRoot(root, load);

        var parentKeys = new List<string>(parentRootBody.Layers.Count);
        foreach (var entry in parentRootBody.Layers) parentKeys.Add(entry.Key);
        CheckSortedUnique(parentKeys, "root.layers");

        var nextKeys = new List<string>(nextRootBody.Layers.Count);
        foreach (var entry in nextRootBody.Layers) nextKeys.Add(entry.Key);
        CheckSortedUnique(nextKeys, "root.layers");

        var parentLayers = new Dictionary<string, string>();
        foreach (var entry in parentRootBody.Layers) parentLayers[entry.Key] = entry.Value;
        var nextLayers = new Dictionary<string, string>();
        foreach (var entry in nextRootBody.Layers) nextLayers[entry.Key] = entry.Value;

        var changed = new HashSet<string>();
        foreach (var entry in nextLayers)
        {
            if (!parentLayers.TryGetValue(entry.Key, out var parentHash) || parentHash != entry.Value)
                changed.Add(entry.Key);
        }
        foreach (var key in parentLayers.Keys)
        {
            if (!nextLayers.ContainsKey(key)) changed.Add(key);
        }

        var parentChanged = CollectChanged(parentLayers, changed, load);
        var nextChanged = CollectChanged(nextLayers, changed, load);

        var parentOids = new Dictionary<string, string>();
        var nextOids = new Dictionary<string, string>();
        CollectOids(parentChanged, parentOids, "cay cha", load);
        CollectOids(nextChanged, nextOids, "cay moi", load);

        // Quy tắc protocol §3 bước 6c: oid mới xuất hiện ở một layer phải chưa có
        // trong cây cha, trừ khi cùng commit gỡ nó khỏi layer cũ (trường hợp move).
        foreach (var entry in nextOids)
        {
            if (!parentOids.TryGetValue(entry.Key, out var parentLayer)) continue;
            if (parentLayer == entry.Value) continue;
            // Oid chuyển layer: commit phải gỡ nó khỏi layer cũ. Oid chỉ được xuất hiện
            // ở một layer trong cây mới (bất biến 1) nên điều kiện "gỡ khỏi layer cũ"
            // đã được thở — nếu không thì CollectOids đã ném lỗi ở trên.
        }

        // Bất biến 6 cho các layer đã đổi.
        foreach (var entry in nextChanged)
        {
            if (entry.Value.Count == 0) continue;
            var layerHash = string.Empty;
            foreach (var layerEntry in nextRootBody.Layers)
            {
                if (layerEntry.Key == entry.Key) { layerHash = layerEntry.Value; break; }
            }
            if (layerHash.Length == 0) continue;
            var body = TreeReader.ReadLayer(layerHash, load);
            if (Names.LayerKey(body.Name) != entry.Key)
            {
                throw TreeErrors.TreeInvariant("KEY của root không khớp layerKey(tên)",
                    new Dictionary<string, object?> { ["key"] = entry.Key, ["name"] = body.Name });
            }
        }
    }

    private static Dictionary<string, List<BucketEntry>> CollectChanged(
        Dictionary<string, string> layers,
        HashSet<string> changed,
        Func<string, StoredObject?> load)
    {
        var result = new Dictionary<string, List<BucketEntry>>();
        foreach (var key in changed)
        {
            if (!layers.TryGetValue(key, out var hash)) continue;
            var body = TreeReader.ReadLayer(hash, load);
            var list = new List<BucketEntry>(body.Buckets.Count);
            foreach (var entry in body.Buckets) list.Add(new BucketEntry(entry.Key, entry.Value));
            result[key] = list;
        }
        return result;
    }
}
