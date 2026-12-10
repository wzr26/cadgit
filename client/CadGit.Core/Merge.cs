using System;
using System.Collections.Generic;

namespace CadGit.Core;

/// <summary>Trạng thái của một object trong snapshot (cặp layer + blob độc lập).</summary>
public sealed class ObjectState
{
    public string Layer { get; }
    public string Blob { get; }

    public ObjectState(string layer, string blob)
    {
        Layer = layer;
        Blob = blob;
    }
}

/// <summary>Loại xung đột (spec/protocol.md §6.3 và §6.5).</summary>
public static class ConflictKind
{
    public const string AddAdd = "add-add";
    public const string DeleteEdit = "delete-edit";
    public const string EditDelete = "edit-delete";
    public const string EditEdit = "edit-edit";
    public const string LayerLayer = "layer-layer";
    public const string LayerProps = "layer-props";
}

/// <summary>Một xung đột.</summary>
public sealed class Conflict
{
    /// <summary>`oid` của object xung đột; null với xung đột `layer-props`.</summary>
    public string? Oid { get; }

    /// <summary>KEY của layer xung đột; null với xung đột của object.</summary>
    public string? Layer { get; }

    public string Kind { get; }
    public object? Base { get; }
    public object? Ours { get; }
    public object? Theirs { get; }

    public Conflict(string? oid, string? layer, string kind, object? @base, object? ours, object? theirs)
    {
        Oid = oid;
        Layer = layer;
        Kind = kind;
        Base = @base;
        Ours = ours;
        Theirs = theirs;
    }
}

/// <summary>Kết quả gộp.</summary>
public sealed class MergeResult
{
    public Snapshot Merged { get; }
    public IReadOnlyList<Conflict> Conflicts { get; }

    public MergeResult(Snapshot merged, IReadOnlyList<Conflict> conflicts)
    {
        Merged = merged;
        Conflicts = conflicts;
    }
}

/// <summary>Lựa chọn khi giải xung đột (spec/protocol.md §6.9).</summary>
public enum ConflictChoice
{
    KeepOurs,
    TakeTheirs,
    KeepBoth,
}

/// <summary>Gộp ba chiều theo object và giải xung đột (spec/protocol.md §6 và §6.9).</summary>
public static class Merge
{
    private static bool SameState(ObjectState? a, ObjectState? b)
    {
        if (a == null || b == null) return a == null && b == null;
        return a.Layer == b.Layer && a.Blob == b.Blob;
    }

    private static bool SameState(LayerInfo? a, LayerInfo? b)
    {
        if (a == null || b == null) return a == null && b == null;
        return SameLayerInfo(a, b);
    }

    private static bool SameLayerInfo(LayerInfo a, LayerInfo b)
    {
        if (a.Name != b.Name) return false;
        if (a.Props.Color != b.Props.Color) return false;
        if (a.Props.Linetype != b.Props.Linetype) return false;
        if (a.Props.Lineweight != b.Props.Lineweight) return false;
        return (a.Props.Description ?? string.Empty) == (b.Props.Description ?? string.Empty);
    }

    private static ObjectState? ToState(SnapshotObject? obj)
        => obj == null ? null : new ObjectState(obj.Layer, obj.Blob);

    /// <summary>
    /// Gộp ba chiều ba snapshot (spec/protocol.md §6.2–§6.5).
    /// Hàm thuần: không sửa các snapshot đầu vào.
    /// </summary>
    public static MergeResult MergeSnapshots(Snapshot @base, Snapshot ours, Snapshot theirs)
    {
        var baseSnapshot = SnapshotValidator.Validate(SnapshotValidator.ToJObject(@base));
        var oursSnapshot = SnapshotValidator.Validate(SnapshotValidator.ToJObject(ours));
        var theirsSnapshot = SnapshotValidator.Validate(SnapshotValidator.ToJObject(theirs));

        var mergedLayers = new SortedDictionary<string, LayerInfo>(Utf8StringComparer.Instance);
        var mergedObjects = new SortedDictionary<string, ObjectState>(Utf8StringComparer.Instance);
        var conflicts = new List<Conflict>();

        // ---------------------------------------------------------------- layer
        var layerKeys = new SortedSet<string>(Utf8StringComparer.Instance);
        foreach (var key in baseSnapshot.Layers.Keys) layerKeys.Add(key);
        foreach (var key in oursSnapshot.Layers.Keys) layerKeys.Add(key);
        foreach (var key in theirsSnapshot.Layers.Keys) layerKeys.Add(key);

        foreach (var key in layerKeys)
        {
            baseSnapshot.Layers.TryGetValue(key, out var baseInfo);
            oursSnapshot.Layers.TryGetValue(key, out var ourInfo);
            theirsSnapshot.Layers.TryGetValue(key, out var theirInfo);

            // §6.4: phiên bản 1 không có thao tác gỡ layer khỏi theo dõi, nên một layer
            // có ở base mà vắng ở một bên là dữ liệu không hợp lệ.
            if (baseInfo != null && (ourInfo == null || theirInfo == null))
            {
                throw TreeErrors.InvalidSnapshot("layer bi go khoi theo doi o mot ben",
                    new Dictionary<string, object?> { ["layer"] = key });
            }

            var merged = MergeValue(baseInfo, ourInfo, theirInfo, SameState);
            if (merged.IsConflict)
            {
                conflicts.Add(new Conflict(null, key, ConflictKind.LayerProps, baseInfo, ourInfo, theirInfo));
                // §6.5: merged giữ trạng thái của ours.
                if (ourInfo != null) mergedLayers[key] = ourInfo;
                continue;
            }
            if (merged.HasValue) mergedLayers[key] = merged.Value!;
        }

        // ---------------------------------------------------------------- object
        var oids = new SortedSet<string>(Utf8StringComparer.Instance);
        foreach (var oid in baseSnapshot.Objects.Keys) oids.Add(oid);
        foreach (var oid in oursSnapshot.Objects.Keys) oids.Add(oid);
        foreach (var oid in theirsSnapshot.Objects.Keys) oids.Add(oid);

        foreach (var oid in oids)
        {
            baseSnapshot.Objects.TryGetValue(oid, out var baseObject);
            oursSnapshot.Objects.TryGetValue(oid, out var ourObject);
            theirsSnapshot.Objects.TryGetValue(oid, out var theirObject);

            var baseState = ToState(baseObject);
            var ourState = ToState(ourObject);
            var theirState = ToState(theirObject);

            var layerResult = MergeValue(
                baseState?.Layer, ourState?.Layer, theirState?.Layer, (a, b) => a == b);
            var blobResult = MergeValue(
                baseState?.Blob, ourState?.Blob, theirState?.Blob, (a, b) => a == b);

            // §6.3.1: cả hai thành phần vắng thì object bị xoá khỏi kết quả.
            bool layerAbsent = layerResult.IsAbsent;
            bool blobAbsent = blobResult.IsAbsent;
            if (layerAbsent && blobAbsent) continue;

            bool layerConflict = layerResult.IsConflict;
            bool blobConflict = blobResult.IsConflict;

            // §6.3.2: đúng một trong hai thành phần vắng còn thành phần kia có giá trị
            // là xung đột.
            bool halfAbsent = layerAbsent != blobAbsent;

            string? kind = null;
            if (halfAbsent)
            {
                kind = ourState == null ? ConflictKind.DeleteEdit : ConflictKind.EditDelete;
            }
            else if (baseState == null)
            {
                if (ourState == null) { /* chỉ theirs thêm */ }
                else if (theirState == null) { /* chỉ ours thêm */ }
                else kind = SameState(ourState, theirState) ? null : ConflictKind.AddAdd;
            }
            else if (ourState == null)
            {
                kind = SameState(theirState, baseState) ? null : ConflictKind.DeleteEdit;
            }
            else if (theirState == null)
            {
                kind = SameState(ourState, baseState) ? null : ConflictKind.EditDelete;
            }
            else if (blobConflict)
            {
                kind = ConflictKind.EditEdit;
            }
            else if (layerConflict)
            {
                kind = ConflictKind.LayerLayer;
            }

            if (kind != null)
            {
                conflicts.Add(new Conflict(oid, null, kind, baseState, ourState, theirState));
                // §6.5: merged giữ trạng thái của ours (kể cả khi ours xoá).
                if (ourState != null) mergedObjects[oid] = ourState;
                continue;
            }

            var layer = layerResult.HasValue ? layerResult.Value : null;
            var blob = blobResult.HasValue ? blobResult.Value : null;
            if (layer != null && blob != null)
                mergedObjects[oid] = new ObjectState(layer, blob);
        }

        // §6.4: object trong kết quả phải tham chiếu tới layer có trong kết quả.
        foreach (var entry in mergedObjects)
        {
            if (!mergedLayers.ContainsKey(entry.Value.Layer))
            {
                throw TreeErrors.InvalidSnapshot("object tham chiếu tới layer không có trong kết quả",
                    new Dictionary<string, object?> { ["oid"] = entry.Key, ["layer"] = entry.Value.Layer });
            }
        }

        // §6.5: xung đột của object sắp theo oid; xung đột layer-props đứng cuối,
        // sắp theo KEY.
        var objectConflicts = new List<Conflict>();
        var layerConflicts = new List<Conflict>();
        foreach (var conflict in conflicts)
        {
            if (conflict.Oid != null) objectConflicts.Add(conflict);
            else layerConflicts.Add(conflict);
        }
        objectConflicts.Sort((a, b) => Names.CompareCodePoints(a.Oid!, b.Oid!));
        layerConflicts.Sort((a, b) => Names.CompareCodePoints(a.Layer!, b.Layer!));

        var ordered = new List<Conflict>(objectConflicts.Count + layerConflicts.Count);
        ordered.AddRange(objectConflicts);
        ordered.AddRange(layerConflicts);

        var mergedSnapshot = new Snapshot(
            ToSnapshotLayers(mergedLayers),
            ToSnapshotObjects(mergedObjects));
        return new MergeResult(mergedSnapshot, ordered);
    }

    private sealed class MergeOutcome<T>
    {
        public bool HasValue { get; }
        public T? Value { get; }
        public bool IsAbsent => !HasValue && !IsConflict;
        public bool IsConflict { get; }

        private MergeOutcome(bool hasValue, T? value, bool isConflict)
        {
            HasValue = hasValue;
            Value = value;
            IsConflict = isConflict;
        }

        public static MergeOutcome<T> OfValue(T value) => new MergeOutcome<T>(true, value, false);
        public static MergeOutcome<T> Absent() => new MergeOutcome<T>(false, default, false);
        public static MergeOutcome<T> Conflict() => new MergeOutcome<T>(false, default, true);
    }

    private static bool EqualValue<T>(T? a, T? b, Func<T, T, bool> equals)
    {
        // "Vắng" (null) cũng là một giá trị so được.
        if (a == null || b == null) return a == null && b == null;
        return equals(a, b);
    }

    private static MergeOutcome<T> MergeValue<T>(T? @base, T? ours, T? theirs, Func<T, T, bool> equals)
        where T : class
    {
        if (EqualValue(ours, theirs, equals))
            return ours == null ? MergeOutcome<T>.Absent() : MergeOutcome<T>.OfValue(ours);
        if (EqualValue(ours, @base, equals))
            return theirs == null ? MergeOutcome<T>.Absent() : MergeOutcome<T>.OfValue(theirs);
        if (EqualValue(theirs, @base, equals))
            return ours == null ? MergeOutcome<T>.Absent() : MergeOutcome<T>.OfValue(ours);
        return MergeOutcome<T>.Conflict();
    }

    private static IReadOnlyDictionary<string, LayerInfo> ToSnapshotLayers(
        SortedDictionary<string, LayerInfo> layers)
    {
        var result = new SortedDictionary<string, LayerInfo>(Utf8StringComparer.Instance);
        foreach (var entry in layers) result[entry.Key] = entry.Value;
        return result;
    }

    private static IReadOnlyDictionary<string, SnapshotObject> ToSnapshotObjects(
        SortedDictionary<string, ObjectState> objects)
    {
        var result = new SortedDictionary<string, SnapshotObject>(Utf8StringComparer.Instance);
        foreach (var entry in objects)
            result[entry.Key] = new SnapshotObject(entry.Value.Layer, entry.Value.Blob);
        return result;
    }

    /// <summary>
    /// Giải một xung đột (spec/protocol.md §6.9).
    /// Hàm thuần: trả về snapshot mới, không sửa snapshot đầu vào.
    /// </summary>
    public static Snapshot ResolveConflict(
        Snapshot merged, Conflict conflict, ConflictChoice choice, string? newOid = null)
    {
        var snapshot = SnapshotValidator.Validate(SnapshotValidator.ToJObject(merged));

        if (conflict.Kind == ConflictKind.LayerProps)
        {
            var key = conflict.Layer;
            if (key == null)
                throw TreeErrors.InvalidSnapshot("xung dot layer phai co KEY");
            var layers = new SortedDictionary<string, LayerInfo>(Utf8StringComparer.Instance);
            foreach (var entry in snapshot.Layers) layers[entry.Key] = entry.Value;
            if (choice == ConflictChoice.TakeTheirs)
            {
                if (!(conflict.Theirs is LayerInfo theirInfo))
                    throw TreeErrors.InvalidSnapshot("không lấy được thuộc tính layer");
                layers[key] = theirInfo;
            }
            return new Snapshot(layers, CopyObjects(snapshot));
        }

        var oid = conflict.Oid;
        if (oid == null)
            throw TreeErrors.InvalidSnapshot("xung dot object phai co oid");

        var objects = CopyObjects(snapshot);

        if (choice == ConflictChoice.KeepOurs)
        {
            return new Snapshot(CopyLayers(snapshot), objects);
        }

        if (choice == ConflictChoice.TakeTheirs)
        {
            if (conflict.Theirs == null)
            {
                objects.Remove(oid);
            }
            else
            {
                if (!(conflict.Theirs is ObjectState theirState))
                    throw TreeErrors.InvalidSnapshot("không lấy được trạng thái theirs");
                objects[oid] = new SnapshotObject(theirState.Layer, theirState.Blob);
            }
            return new Snapshot(CopyLayers(snapshot), objects);
        }

        // keep-both
        if (conflict.Kind == ConflictKind.DeleteEdit || conflict.Kind == ConflictKind.EditDelete)
        {
            // Giữ phiên bản còn tồn tại.
            if (conflict.Kind == ConflictKind.DeleteEdit && conflict.Theirs is ObjectState theirs)
                objects[oid] = new SnapshotObject(theirs.Layer, theirs.Blob);
            return new Snapshot(CopyLayers(snapshot), objects);
        }

        if (newOid == null)
            throw TreeErrors.InvalidSnapshot("keep-both can co oid moi");
        if (!(conflict.Theirs is ObjectState theirState2))
            throw TreeErrors.InvalidSnapshot("không có trạng thái theirs để giữ cả hai bên");
        objects[newOid] = new SnapshotObject(theirState2.Layer, theirState2.Blob);

        return new Snapshot(CopyLayers(snapshot), objects);
    }

    private static SortedDictionary<string, LayerInfo> CopyLayers(Snapshot snapshot)
    {
        var layers = new SortedDictionary<string, LayerInfo>(Utf8StringComparer.Instance);
        foreach (var entry in snapshot.Layers) layers[entry.Key] = entry.Value;
        return layers;
    }

    private static SortedDictionary<string, SnapshotObject> CopyObjects(Snapshot snapshot)
    {
        var objects = new SortedDictionary<string, SnapshotObject>(Utf8StringComparer.Instance);
        foreach (var entry in snapshot.Objects) objects[entry.Key] = entry.Value;
        return objects;
    }
}
