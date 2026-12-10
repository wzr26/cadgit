using System;
using System.Collections.Generic;
using System.Net;
using System.Threading;
using CadGit.Core.Net;
using Newtonsoft.Json.Linq;

namespace CadGit.Core.Tests.Sync;

/// <summary>
/// Server giả trong bộ nhớ: kho object + ref, kiểm tra đúng protocol
/// (tính lại hash khi nhận, CAS + fast-forward khi cập nhật ref).
/// Lớp con của `CadGitClient` đúng như task yêu cầu.
/// </summary>
internal sealed class FakeCadGitClient : CadGitClient
{
    public readonly Dictionary<string, WireObject> Objects = new Dictionary<string, WireObject>();
    public readonly Dictionary<string, string> Refs = new Dictionary<string, string>();
    public string DefaultBranch = "main";
    public int PutCalls;
    public int PutBatches;

    public FakeCadGitClient()
        : base("http://fake", "token-fake")
    {
    }

    public override System.Threading.Tasks.Task<MeInfo> GetMeAsync(CancellationToken ct = default, IProgress<SyncProgress>? progress = null)
    {
        return System.Threading.Tasks.Task.FromResult(new MeInfo { Id = 1, Login = "a" });
    }

    public override System.Threading.Tasks.Task<RepoInfo> GetRepoAsync(string owner, string repo, CancellationToken ct = default, IProgress<SyncProgress>? progress = null)
    {
        return System.Threading.Tasks.Task.FromResult(new RepoInfo
        {
            Id = 1,
            Name = repo,
            Visibility = "private",
            DefaultBranch = DefaultBranch,
            Units = "m",
        });
    }

    public override System.Threading.Tasks.Task<PermissionInfo> GetPermissionAsync(string owner, string repo, CancellationToken ct = default, IProgress<SyncProgress>? progress = null)
    {
        return System.Threading.Tasks.Task.FromResult(new PermissionInfo { Permission = "admin", Sources = new List<string> { "owner" } });
    }

    public override System.Threading.Tasks.Task<RefsResponse> GetRefsAsync(string owner, string repo, CancellationToken ct = default, IProgress<SyncProgress>? progress = null)
    {
        var response = new RefsResponse { DefaultBranch = DefaultBranch };
        var names = new List<string>(Refs.Keys);
        names.Sort(Names.CompareCodePoints);
        foreach (var name in names)
            response.Refs.Add(new RefInfo { Name = name, Commit = Refs[name] });
        return System.Threading.Tasks.Task.FromResult(response);
    }

    public override System.Threading.Tasks.Task<IReadOnlyList<string>> HasObjectsAsync(string owner, string repo, IReadOnlyList<string> hashes, CancellationToken ct = default, IProgress<SyncProgress>? progress = null)
    {
        var missing = new List<string>();
        foreach (var hash in hashes)
        {
            if (!Objects.ContainsKey(hash)) missing.Add(hash);
        }
        return System.Threading.Tasks.Task.FromResult<IReadOnlyList<string>>(missing);
    }

    public override System.Threading.Tasks.Task<PutResponse> PutObjectsAsync(string owner, string repo, IReadOnlyList<WireObject> objects, CancellationToken ct = default, IProgress<SyncProgress>? progress = null)
    {
        PutCalls++;
        PutBatches++;
        int accepted = 0, existing = 0;
        foreach (var o in objects)
        {
            var recomputed = ObjectHash.Hash(o.ToObjectKind(), o.Body);
            if (recomputed != o.Hash)
                throw new CadGitApiException(422, "bad_object", "hash khong khop", JToken.FromObject(new { reason = "hash_mismatch" }));
            if (Objects.ContainsKey(o.Hash)) existing++;
            else
            {
                Objects[o.Hash] = o;
                accepted++;
            }
        }
        progress?.Report(new SyncProgress("upload", objects.Count, objects.Count));
        return System.Threading.Tasks.Task.FromResult(new PutResponse { Accepted = accepted, Existing = existing });
    }

    public override System.Threading.Tasks.Task<UpdateRefResponse> UpdateRefAsync(string owner, string repo, string @ref, string? oldHash, string? newHash, CancellationToken ct = default, IProgress<SyncProgress>? progress = null)
    {
        Refs.TryGetValue(@ref, out var current);
        if (current != oldHash)
            throw new NonFastForwardException("ref da bi nguoi khac cap nhat", current);
        if (newHash == null)
        {
            Refs.Remove(@ref);
            return System.Threading.Tasks.Task.FromResult(new UpdateRefResponse { Ref = @ref, Commit = null });
        }
        if (oldHash != null && !IsAncestor(oldHash, newHash))
            throw new NonFastForwardException("khong phai fast-forward", current);
        Refs[@ref] = newHash;
        return System.Threading.Tasks.Task.FromResult(new UpdateRefResponse { Ref = @ref, Commit = newHash });
    }

    /// <summary>P7-05: các layer server coi là "của đội khác"; `CheckFails` giả lập server cũ/mất mạng.</summary>
    public readonly HashSet<string> ForeignOwned = new HashSet<string>();
    public readonly List<IReadOnlyList<string>> CheckCalls = new List<IReadOnlyList<string>>();
    public Exception? CheckFails;

    public override System.Threading.Tasks.Task<IReadOnlyList<ForeignLayerInfo>> CheckLayerOwnersAsync(string owner, string repo, IReadOnlyList<string> layers, CancellationToken ct = default)
    {
        CheckCalls.Add(new List<string>(layers));
        if (CheckFails != null) throw CheckFails;
        var found = new List<ForeignLayerInfo>();
        foreach (var layer in layers)
        {
            if (ForeignOwned.Contains(layer)) found.Add(new ForeignLayerInfo { Layer = layer, Owners = "binh" });
        }
        return System.Threading.Tasks.Task.FromResult<IReadOnlyList<ForeignLayerInfo>>(found);
    }

    public override System.Threading.Tasks.Task<FetchResult> FetchAsync(string owner, string repo, IReadOnlyList<string> want, IReadOnlyList<string> have, CancellationToken ct = default, IProgress<SyncProgress>? progress = null)
    {
        var haveSet = new HashSet<string>(have);
        foreach (var h in want) haveSet.Add(h);
        var reachable = Reachable(want);
        foreach (var h in Reachable(have)) reachable.Remove(h);
        var wires = new List<WireObject>();
        var added = new HashSet<string>();
        foreach (var hash in reachable)
        {
            if (Objects.TryGetValue(hash, out var o) && added.Add(hash)) wires.Add(o);
        }
        foreach (var hash in reachable)
        {
            if (!Objects.TryGetValue(hash, out var o)) continue;
            if (o.Kind != "commit") continue;
            var tree = (string)JObject.Parse(o.Body)["tree"]!;
            CollectTree(tree, wires, added);
        }
        return System.Threading.Tasks.Task.FromResult(new FetchResult(wires, new List<string>(reachable)));
    }

    private bool IsAncestor(string ancestor, string descendant)
    {
        var visited = new HashSet<string>();
        var stack = new List<string> { descendant };
        while (stack.Count > 0)
        {
            var hash = stack[stack.Count - 1];
            stack.RemoveAt(stack.Count - 1);
            if (hash == ancestor) return true;
            if (!visited.Add(hash)) continue;
            if (Objects.TryGetValue(hash, out var o) && o.Kind == "commit")
            {
                foreach (var parent in (JArray)JObject.Parse(o.Body)["parents"]!)
                    stack.Add((string)parent!);
            }
        }
        return false;
    }

    private HashSet<string> Reachable(IReadOnlyList<string> starts)
    {
        var result = new HashSet<string>();
        var stack = new List<string>(starts);
        while (stack.Count > 0)
        {
            var hash = stack[stack.Count - 1];
            stack.RemoveAt(stack.Count - 1);
            if (!result.Add(hash)) continue;
            if (Objects.TryGetValue(hash, out var o) && o.Kind == "commit")
            {
                foreach (var parent in (JArray)JObject.Parse(o.Body)["parents"]!)
                    stack.Add((string)parent!);
            }
        }
        return result;
    }

    private void CollectTree(string rootHash, List<WireObject> wires, HashSet<string> added)
    {
        var seen = new HashSet<string>();
        var stack = new List<string> { rootHash };
        while (stack.Count > 0)
        {
            var hash = stack[stack.Count - 1];
            stack.RemoveAt(stack.Count - 1);
            if (!seen.Add(hash)) continue;
            if (!Objects.TryGetValue(hash, out var o)) continue;
            if (added.Add(hash)) wires.Add(o);
            var body = JObject.Parse(o.Body);
            var t = (string?)body["t"];
            if (t == "root")
            {
                foreach (var layer in (JArray)body["layers"]!)
                    stack.Add((string)((JArray)layer!)[1]!);
            }
            else if (t == "layer")
            {
                foreach (var bucket in (JArray)body["buckets"]!)
                    stack.Add((string)((JArray)bucket!)[1]!);
            }
            else if (t == "bucket")
            {
                foreach (var entry in (JArray)body["objects"]!)
                    stack.Add((string)((JArray)entry!)[1]!);
            }
        }
    }
}
