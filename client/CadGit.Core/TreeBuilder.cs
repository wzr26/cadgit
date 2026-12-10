using System.Collections.Generic;
using Newtonsoft.Json.Linq;

namespace CadGit.Core;

/// <summary>Một object cây do <see cref="TreeBuilder"/> tạo ra.</summary>
public sealed class TreeObject
{
    public string Hash { get; }
    public ObjectKind Kind { get; }
    public string Body { get; }

    public TreeObject(string hash, ObjectKind kind, string body)
    {
        Hash = hash;
        Kind = kind;
        Body = body;
    }
}

/// <summary>Kết quả <see cref="TreeBuilder.BuildTree"/>: mã băm root và mọi object mới.</summary>
public sealed class BuildTreeResult
{
    /// <summary>Mã băm của root.</summary>
    public string Root { get; }

    /// <summary>
    /// Mọi object mới, theo thứ tự gửi của `spec/protocol.md` §3:
    /// bucket trước, layer tree sau, root cuối cùng.
    /// </summary>
    public IReadOnlyList<TreeObject> Objects { get; }

    public BuildTreeResult(string root, IReadOnlyList<TreeObject> objects)
    {
        Root = root;
        Objects = objects;
    }
}

/// <summary>Dựng cây từ snapshot (spec/format.md §7.1–§7.3).</summary>
public static class TreeBuilder
{
    public static BuildTreeResult BuildTree(Snapshot snapshot)
    {
        var snap = SnapshotValidator.Validate(SnapshotValidator.ToJObject(snapshot));

        // Gom object theo layer, rồi theo bucket (hai ký tự hex đầu của oid).
        var byLayer = new Dictionary<string, Dictionary<string, List<KeyValuePair<string, string>>>>();
        foreach (var entry in snap.Objects)
        {
            var bucket = Names.BucketOf(entry.Key);
            if (!byLayer.TryGetValue(entry.Value.Layer, out var buckets))
            {
                buckets = new Dictionary<string, List<KeyValuePair<string, string>>>();
                byLayer[entry.Value.Layer] = buckets;
            }
            if (!buckets.TryGetValue(bucket, out var list))
            {
                list = new List<KeyValuePair<string, string>>();
                buckets[bucket] = list;
            }
            list.Add(new KeyValuePair<string, string>(entry.Key, entry.Value.Blob));
        }

        var bucketObjects = new List<TreeObject>();
        var layerObjects = new List<TreeObject>();
        var layerEntries = new List<KeyValuePair<string, string>>();

        var layerKeys = new List<string>(snap.Layers.Keys);
        layerKeys.Sort(Utf8StringComparer.Instance);
        foreach (var key in layerKeys)
        {
            var info = snap.Layers[key];
            var bucketEntries = new List<KeyValuePair<string, string>>();

            if (byLayer.TryGetValue(key, out var buckets))
            {
                var bucketKeys = new List<string>(buckets.Keys);
                bucketKeys.Sort(Utf8StringComparer.Instance);
                foreach (var bucketKey in bucketKeys)
                {
                    var list = buckets[bucketKey];
                    var sorted = new List<KeyValuePair<string, string>>(list);
                    sorted.Sort((a, b) => Names.CompareCodePoints(a.Key, b.Key));
                    var body = CanonicalJson.Canonicalize(BucketJToken(sorted));
                    var hash = ObjectHash.Hash(ObjectKind.Tree, body);
                    bucketObjects.Add(new TreeObject(hash, ObjectKind.Tree, body));
                    bucketEntries.Add(new KeyValuePair<string, string>(bucketKey, hash));
                }
            }

            var layerBody = CanonicalJson.Canonicalize(LayerJToken(info, bucketEntries));
            var layerHash = ObjectHash.Hash(ObjectKind.Tree, layerBody);
            layerObjects.Add(new TreeObject(layerHash, ObjectKind.Tree, layerBody));
            layerEntries.Add(new KeyValuePair<string, string>(key, layerHash));
        }

        var rootBody = CanonicalJson.Canonicalize(RootJToken(layerEntries));
        var root = ObjectHash.Hash(ObjectKind.Tree, rootBody);

        var all = new List<TreeObject>(bucketObjects.Count + layerObjects.Count + 1);
        all.AddRange(bucketObjects);
        all.AddRange(layerObjects);
        all.Add(new TreeObject(root, ObjectKind.Tree, rootBody));
        return new BuildTreeResult(root, all);
    }

    private static JObject BucketJToken(List<KeyValuePair<string, string>> objects)
    {
        var arr = new JArray();
        foreach (var entry in objects)
            arr.Add(new JArray(entry.Key, entry.Value));
        return new JObject
        {
            ["objects"] = arr,
            ["t"] = "bucket",
            ["v"] = 1,
        };
    }

    private static JObject LayerJToken(LayerInfo info, List<KeyValuePair<string, string>> buckets)
    {
        var arr = new JArray();
        foreach (var entry in buckets)
            arr.Add(new JArray(entry.Key, entry.Value));
        var props = new JObject
        {
            ["color"] = info.Props.Color,
            ["linetype"] = info.Props.Linetype,
            ["lineweight"] = info.Props.Lineweight,
        };
        if (info.Props.Description != null && info.Props.Description.Length > 0)
            props["description"] = info.Props.Description;
        return new JObject
        {
            ["buckets"] = arr,
            ["name"] = info.Name,
            ["props"] = props,
            ["t"] = "layer",
            ["v"] = 1,
        };
    }

    private static JObject RootJToken(List<KeyValuePair<string, string>> layers)
    {
        var arr = new JArray();
        foreach (var entry in layers)
            arr.Add(new JArray(entry.Key, entry.Value));
        return new JObject
        {
            ["layers"] = arr,
            ["t"] = "root",
            ["v"] = 1,
        };
    }
}
