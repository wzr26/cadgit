using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;
using Newtonsoft.Json.Linq;

namespace CadGit.Core;

/// <summary>Một object được nạp từ kho.</summary>
public sealed class StoredObject
{
    public ObjectKind Kind { get; }
    public string Body { get; }

    public StoredObject(ObjectKind kind, string body)
    {
        Kind = kind;
        Body = body;
    }
}

/// <summary>Lỗi `bad_object` với lý do trong `details.reason` (khớp core-ts errors.ts).</summary>
internal static class TreeErrors
{
    public static CoreException BadObject(string reason, string message)
        => BadObject(reason, message, new Dictionary<string, object?>());

    public static CoreException BadObject(string reason, string message, Dictionary<string, object?> details)
    {
        details["reason"] = reason;
        return new CoreException(CoreErrorCode.BadObject, message, details);
    }

    public static CoreException BadSchema(string message)
        => BadObject("bad_schema", message);

    public static CoreException TreeInvariant(string message)
        => BadObject("tree_invariant", message);

    public static CoreException TreeInvariant(string message, Dictionary<string, object?> details)
        => BadObject("tree_invariant", message, details);

    public static CoreException MissingObject(string hash)
        => BadObject("missing_reference", "không nạp được object",
            new Dictionary<string, object?> { ["hash"] = hash });

    public static CoreException WrongKind(string hash, string expected, string actual)
        => BadObject("bad_reference_kind", "tham chieu sai loai object",
            new Dictionary<string, object?> { ["hash"] = hash, ["expected"] = expected, ["actual"] = actual });

    public static CoreException InvalidSnapshot(string message)
        => new CoreException(CoreErrorCode.InvalidSnapshot, message);

    public static CoreException InvalidSnapshot(string message, Dictionary<string, object?> details)
        => new CoreException(CoreErrorCode.InvalidSnapshot, message, details);
}

/// <summary>Thân của một bucket (spec/format.md §7.1).</summary>
public sealed class BucketBody
{
    public IReadOnlyList<KeyValuePair<string, string>> Objects { get; }

    public BucketBody(IReadOnlyList<KeyValuePair<string, string>> objects)
    {
        Objects = objects;
    }
}

/// <summary>Thân của một layer tree (spec/format.md §7.2).</summary>
public sealed class LayerBody
{
    public IReadOnlyList<KeyValuePair<string, string>> Buckets { get; }
    public string Name { get; }
    public LayerProps Props { get; }

    public LayerBody(IReadOnlyList<KeyValuePair<string, string>> buckets, string name, LayerProps props)
    {
        Buckets = buckets;
        Name = name;
        Props = props;
    }
}

/// <summary>Thân của một root (spec/format.md §7.3).</summary>
public sealed class RootBody
{
    public IReadOnlyList<KeyValuePair<string, string>> Layers { get; }

    public RootBody(IReadOnlyList<KeyValuePair<string, string>> layers)
    {
        Layers = layers;
    }
}

/// <summary>Thân của một commit (spec/format.md §8).</summary>
public sealed class CommitBody
{
    public long AuthorId { get; }
    public string AuthorName { get; }
    public string Message { get; }
    public IReadOnlyList<string> Parents { get; }
    public string Time { get; }
    public string Tree { get; }

    public CommitBody(long authorId, string authorName, string message, IReadOnlyList<string> parents, string time, string tree)
    {
        AuthorId = authorId;
        AuthorName = authorName;
        Message = message;
        Parents = parents;
        Time = time;
        Tree = tree;
    }
}

/// <summary>
/// Đọc NGHIÊM NGẶT thân object của cây và commit (spec/format.md §7 và §8),
/// và dựng lại snapshot từ cây (`flatten`).
///
/// Mỗi hàm `Parse*Body` nhận chuỗi thân và: kiểm tra thân là JSON chuẩn hóa,
/// kiểm schema (đúng kiểu, đúng khoá, không khoá lạ), rồi kiểm các quy tắc
/// còn lại. Lỗi luôn là `bad_object` kèm `details.reason`.
/// </summary>
public static class TreeReader
{
    private static readonly Regex BucketKeyPattern = new Regex("^[0-9a-f]{2}$", RegexOptions.Compiled);
    private static readonly Regex TimePattern =
        new Regex(@"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$", RegexOptions.Compiled);

    /// <summary>Nạp một object cây và kiểm tra nó là loại `tree`.</summary>
    private static string LoadTree(string hash, Func<string, StoredObject?> load)
    {
        var loaded = load(hash);
        if (loaded == null) throw TreeErrors.MissingObject(hash);
        if (loaded.Kind != ObjectKind.Tree)
            throw TreeErrors.WrongKind(hash, "tree", loaded.Kind.ToString().ToLowerInvariant());
        return loaded.Body;
    }

    /// <summary>Đọc một root từ kho (nghiêm ngặt).</summary>
    public static RootBody ReadRoot(string root, Func<string, StoredObject?> load)
        => ParseRootBody(LoadTree(root, load));

    /// <summary>Đọc một layer tree từ kho (nghiêm ngặt).</summary>
    public static LayerBody ReadLayer(string hash, Func<string, StoredObject?> load)
        => ParseLayerBody(LoadTree(hash, load));

    /// <summary>Đọc một bucket từ kho (nghiêm ngặt).</summary>
    public static BucketBody ReadBucket(string hash, Func<string, StoredObject?> load)
        => ParseBucketBody(LoadTree(hash, load));

    /// <summary>
    /// Dựng lại snapshot từ một cây. Cây sai bị từ chối (không âm thầm sửa).
    /// </summary>
    public static Snapshot Flatten(string root, Func<string, StoredObject?> load)
    {
        var rootBody = ReadRoot(root, load);

        var layers = new SortedDictionary<string, LayerInfo>(Utf8StringComparer.Instance);
        var objects = new SortedDictionary<string, SnapshotObject>(Utf8StringComparer.Instance);
        var seenOids = new Dictionary<string, string>();

        foreach (var layerEntry in rootBody.Layers)
        {
            var layerBody = ReadLayer(layerEntry.Value, load);

            // Bất biến 6: KEY của root khớp layerKey(tên) của layer tree.
            var expectedKey = Names.LayerKey(layerBody.Name);
            if (expectedKey != layerEntry.Key)
            {
                throw TreeErrors.TreeInvariant("KEY của root không khớp layerKey(tên)",
                    new Dictionary<string, object?>
                    {
                        ["key"] = layerEntry.Key,
                        ["name"] = layerBody.Name,
                        ["expected"] = expectedKey,
                    });
            }

            var props = layerBody.Props;
            layers[layerEntry.Key] = new LayerInfo(layerBody.Name, props);

            foreach (var bucketEntry in layerBody.Buckets)
            {
                var bucketBody = ReadBucket(bucketEntry.Value, load);
                foreach (var objectEntry in bucketBody.Objects)
                {
                    // Bất biến 2: bucket của oid đúng bằng hai ký tự đầu.
                    if (Names.BucketOf(objectEntry.Key) != bucketEntry.Key)
                    {
                        throw TreeErrors.TreeInvariant("bucket của oid không đúng",
                            new Dictionary<string, object?> { ["oid"] = objectEntry.Key, ["bucketKey"] = bucketEntry.Key });
                    }
                    // Bất biến 1: một oid chỉ xuất hiện tối đa một lần trong cả cây.
                    if (seenOids.ContainsKey(objectEntry.Key))
                    {
                        throw TreeErrors.TreeInvariant("oid xuat hien o hai lan trong cay",
                            new Dictionary<string, object?> { ["oid"] = objectEntry.Key });
                    }
                    seenOids[objectEntry.Key] = layerEntry.Key;
                    objects[objectEntry.Key] = new SnapshotObject(layerEntry.Key, objectEntry.Value);
                }
            }
        }

        return new Snapshot(layers, objects);
    }

    // ---------------------------------------------------------------- doc than

    /// <summary>Kiểm tra thân là JSON chuẩn hóa (ánh xạ mã lỗi theo core-ts parseChecked).</summary>
    private static JToken ParseChecked(string body)
    {
        try
        {
            return CanonicalJson.ParseCanonical(body);
        }
        catch (CoreException ex) when (ex.Code == CoreErrorCode.NotCanonical)
        {
            throw TreeErrors.BadObject("not_canonical", "Thân object không phải JSON chuẩn hóa.");
        }
    }

    private static void RequireExactKeys(JObject obj, string[] keys, string what)
    {
        if (obj.Count != keys.Length)
            throw TreeErrors.BadSchema(what + " không khớp schema.");
        foreach (var key in keys)
        {
            if (!obj.ContainsKey(key))
                throw TreeErrors.BadSchema(what + " không khớp schema.");
        }
    }

    private static string RequireString(JToken? token, string what)
    {
        if (token is JValue v && v.Type == JTokenType.String)
            return v.Value<string>()!;
        throw TreeErrors.BadSchema(what + " không khớp schema.");
    }

    private static long RequireInteger(JToken? token, string what)
    {
        if (token is JValue v && v.Type == JTokenType.Integer && v.Value is long l)
            return l;
        throw TreeErrors.BadSchema(what + " không khớp schema.");
    }

    private static string RequireHash(JToken? token, string what)
    {
        var value = RequireString(token, what);
        if (!Names.HashPattern.IsMatch(value))
            throw TreeErrors.BadSchema(what + " không khớp schema.");
        return value;
    }

    private static string RequireOid(JToken? token, string what)
    {
        var value = RequireString(token, what);
        if (!Names.OidPattern.IsMatch(value))
            throw TreeErrors.BadSchema(what + " không khớp schema.");
        return value;
    }

    private static KeyValuePair<string, string> RequirePair(JToken? token, string what, Func<JToken?, string, string> first)
    {
        if (!(token is JArray arr) || arr.Count != 2)
            throw TreeErrors.BadSchema(what + " không khớp schema.");
        return new KeyValuePair<string, string>(first(arr[0], what), RequireHash(arr[1], what));
    }

    /// <summary>Đọc thân một bucket (spec/format.md §7.1).</summary>
    public static BucketBody ParseBucketBody(string body)
    {
        var parsed = ParseChecked(body);
        if (!(parsed is JObject obj))
            throw TreeErrors.BadSchema("Bucket không khớp schema.");
        RequireExactKeys(obj, new[] { "objects", "t", "v" }, "Bucket");
        if (!(obj["objects"] is JArray objects))
            throw TreeErrors.BadSchema("Bucket không khớp schema.");
        if (RequireString(obj["t"], "Bucket.t") != "bucket")
            throw TreeErrors.BadSchema("Bucket không khớp schema.");
        if (RequireInteger(obj["v"], "Bucket.v") != 1)
            throw TreeErrors.BadSchema("Bucket không khớp schema.");

        var entries = new List<KeyValuePair<string, string>>(objects.Count);
        foreach (var item in objects)
            entries.Add(RequirePair(item, "bucket.objects", RequireOid));

        if (entries.Count == 0)
            throw TreeErrors.TreeInvariant("Bucket không được rỗng.");

        CheckSortedUnique(entries.ConvertAll(e => e.Key), "bucket.objects");

        var prefix = entries[0].Key.Substring(0, 2);
        foreach (var entry in entries)
        {
            if (entry.Key.Substring(0, 2) != prefix)
            {
                throw TreeErrors.TreeInvariant("Moi oid trong mot bucket phai co cung tien to.",
                    new Dictionary<string, object?> { ["oid"] = entry.Key });
            }
        }

        return new BucketBody(entries);
    }

    /// <summary>Đọc thân một layer tree (spec/format.md §7.2).</summary>
    public static LayerBody ParseLayerBody(string body)
    {
        var parsed = ParseChecked(body);
        if (!(parsed is JObject obj))
            throw TreeErrors.BadSchema("Layer tree không khớp schema.");
        RequireExactKeys(obj, new[] { "buckets", "name", "props", "t", "v" }, "Layer tree");
        if (!(obj["buckets"] is JArray buckets))
            throw TreeErrors.BadSchema("Layer tree không khớp schema.");
        var name = RequireString(obj["name"], "Layer tree.name");
        if (name.Length < 1 || name.Length > 255)
            throw TreeErrors.BadSchema("Layer tree không khớp schema.");
        if (!(obj["props"] is JObject propsObj))
            throw TreeErrors.BadSchema("Layer tree không khớp schema.");
        if (RequireString(obj["t"], "Layer tree.t") != "layer")
            throw TreeErrors.BadSchema("Layer tree không khớp schema.");
        if (RequireInteger(obj["v"], "Layer tree.v") != 1)
            throw TreeErrors.BadSchema("Layer tree không khớp schema.");

        var props = ReadTreeProps(propsObj);
        if (!Names.IsLayerName(name))
            throw TreeErrors.BadSchema("Tên layer không hợp lệ.");
        if (name.Normalize(NormalizationForm.FormC) != name)
            throw TreeErrors.BadSchema("Ten layer phai o dang NFC.");

        var entries = new List<KeyValuePair<string, string>>(buckets.Count);
        foreach (var item in buckets)
            entries.Add(RequirePair(item, "layer.buckets", RequireBucketKey));
        CheckSortedUnique(entries.ConvertAll(e => e.Key), "layer.buckets");

        return new LayerBody(entries, name, props);
    }

    /// <summary>Đọc thân một root (spec/format.md §7.3).</summary>
    public static RootBody ParseRootBody(string body)
    {
        var parsed = ParseChecked(body);
        if (!(parsed is JObject obj))
            throw TreeErrors.BadSchema("Root không khớp schema.");
        RequireExactKeys(obj, new[] { "layers", "t", "v" }, "Root");
        if (!(obj["layers"] is JArray layers))
            throw TreeErrors.BadSchema("Root không khớp schema.");
        if (RequireString(obj["t"], "Root.t") != "root")
            throw TreeErrors.BadSchema("Root không khớp schema.");
        if (RequireInteger(obj["v"], "Root.v") != 1)
            throw TreeErrors.BadSchema("Root không khớp schema.");

        var entries = new List<KeyValuePair<string, string>>(layers.Count);
        foreach (var item in layers)
        {
            if (!(item is JArray arr) || arr.Count != 2)
                throw TreeErrors.BadSchema("Root không khớp schema.");
            var key = RequireString(arr[0], "root.layers");
            if (key.Length < 1)
                throw TreeErrors.BadSchema("Root không khớp schema.");
            entries.Add(new KeyValuePair<string, string>(key, RequireHash(arr[1], "root.layers")));
        }
        CheckSortedUnique(entries.ConvertAll(e => e.Key), "root.layers");

        return new RootBody(entries);
    }

    /// <summary>Đọc thân một commit (spec/format.md §8).</summary>
    public static CommitBody ParseCommitBody(string body)
    {
        var parsed = ParseChecked(body);
        if (!(parsed is JObject obj))
            throw TreeErrors.BadSchema("Commit không khớp schema.");
        RequireExactKeys(obj, new[] { "author", "message", "parents", "time", "tree", "v" }, "Commit");
        if (!(obj["author"] is JObject author))
            throw TreeErrors.BadSchema("Commit không khớp schema.");
        if (author.Count != 2 || !author.ContainsKey("id") || !author.ContainsKey("name"))
            throw TreeErrors.BadSchema("Commit không khớp schema.");
        var authorId = RequireInteger(author["id"], "Commit.author.id");
        if (authorId <= 0)
            throw TreeErrors.BadSchema("Commit không khớp schema.");
        var authorName = RequireString(author["name"], "Commit.author.name");
        if (authorName.Length < 1 || authorName.Length > 200)
            throw TreeErrors.BadSchema("Commit không khớp schema.");
        var message = RequireString(obj["message"], "Commit.message");
        if (message.Length < 1 || message.Length > 5000)
            throw TreeErrors.BadSchema("Commit không khớp schema.");
        if (!(obj["parents"] is JArray parentsToken))
            throw TreeErrors.BadSchema("Commit không khớp schema.");
        if (parentsToken.Count > 2)
            throw TreeErrors.BadSchema("Commit không khớp schema.");
        var time = RequireString(obj["time"], "Commit.time");
        if (!IsRealTimestamp(time))
            throw TreeErrors.BadSchema("Time không phải ngày giờ có thật.");
        var tree = RequireHash(obj["tree"], "Commit.tree");
        if (RequireInteger(obj["v"], "Commit.v") != 1)
            throw TreeErrors.BadSchema("Commit không khớp schema.");

        var parents = new List<string>(parentsToken.Count);
        foreach (var item in parentsToken)
            parents.Add(RequireHash(item, "Commit.parents"));
        // Cha trùng nhau là lỗi schema, không phải bất biến của cây.
        for (int i = 1; i < parents.Count; i++)
        {
            if (parents[i - 1] == parents[i])
                throw TreeErrors.BadSchema("Commit không được có hai cha giống nhau.");
        }

        var normalizedMessage = message.Normalize(NormalizationForm.FormC);
        if (normalizedMessage.Trim().Length == 0)
            throw TreeErrors.BadSchema("Message không được chỉ gồm khoảng trắng.");

        return new CommitBody(authorId, authorName, normalizedMessage, parents, time, tree);
    }

    private static string RequireBucketKey(JToken? token, string what)
    {
        var value = RequireString(token, what);
        if (!BucketKeyPattern.IsMatch(value))
            throw TreeErrors.BadSchema(what + " không khớp schema.");
        return value;
    }

    private static LayerProps ReadTreeProps(JObject propsObj)
    {
        if (propsObj.Count < 3 || propsObj.Count > 4)
            throw TreeErrors.BadSchema("Layer tree không khớp schema.");
        foreach (var key in new[] { "color", "linetype", "lineweight" })
        {
            if (!propsObj.ContainsKey(key))
                throw TreeErrors.BadSchema("Layer tree không khớp schema.");
        }
        var color = RequireString(propsObj["color"], "props.color");
        var linetype = RequireString(propsObj["linetype"], "props.linetype");
        var lineweight = RequireString(propsObj["lineweight"], "props.lineweight");
        if (!Names.IsLayerColor(color))
            throw TreeErrors.BadSchema("Màu của layer không hợp lệ.");
        if (!Names.IsLayerLinetype(linetype))
            throw TreeErrors.BadSchema("Linetype của layer không hợp lệ.");
        if (!Names.IsLayerLineweight(lineweight))
            throw TreeErrors.BadSchema("Lineweight của layer không hợp lệ.");
        string? description = null;
        if (propsObj.ContainsKey("description"))
        {
            description = RequireString(propsObj["description"], "props.description");
            if (description.Length > 255)
                throw TreeErrors.BadSchema("Layer tree không khớp schema.");
        }
        foreach (var prop in propsObj.Properties())
        {
            if (prop.Name != "color" && prop.Name != "linetype" && prop.Name != "lineweight" && prop.Name != "description")
                throw TreeErrors.BadSchema("Layer tree không khớp schema.");
        }
        return new LayerProps(color, linetype, lineweight, description);
    }

    /// <summary>Kiểm tra danh sách sắp tăng theo byte và không trùng.</summary>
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

    /// <summary>Kiểm tra `time` là ngày giờ có thật (lịch Gregory mở rộng, như Date.UTC).</summary>
    private static bool IsRealTimestamp(string value)
    {
        var match = TimePattern.Match(value);
        if (!match.Success) return false;
        int year = int.Parse(value.Substring(0, 4), System.Globalization.CultureInfo.InvariantCulture);
        int month = int.Parse(value.Substring(5, 2), System.Globalization.CultureInfo.InvariantCulture);
        int day = int.Parse(value.Substring(8, 2), System.Globalization.CultureInfo.InvariantCulture);
        int hour = int.Parse(value.Substring(11, 2), System.Globalization.CultureInfo.InvariantCulture);
        int minute = int.Parse(value.Substring(14, 2), System.Globalization.CultureInfo.InvariantCulture);
        int second = int.Parse(value.Substring(17, 2), System.Globalization.CultureInfo.InvariantCulture);
        if (month < 1 || month > 12) return false;
        if (hour > 23 || minute > 59 || second > 59) return false;
        int days = DaysInMonth(year, month);
        return day >= 1 && day <= days;
    }

    private static int DaysInMonth(int year, int month)
    {
        switch (month)
        {
            case 2: return IsLeapYear(year) ? 29 : 28;
            case 4:
            case 6:
            case 9:
            case 11: return 30;
            default: return 31;
        }
    }

    private static bool IsLeapYear(int year)
    {
        int y = ((year % 400) + 400) % 400;
        if (y % 400 == 0) return true;
        if (y % 100 == 0) return false;
        return y % 4 == 0;
    }
}
