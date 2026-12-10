using System;
using System.Collections.Generic;
using System.Threading;
using CadGit.Core.Net;
using CadGit.Core.Repo;
using CadGit.Core.Wt;

namespace CadGit.Core.Sync;

/// <summary>
/// Toàn bộ luồng cộng tác (clone, fetch, pull, push, merge, resolve, switch,
/// branch, commit, revert) gom một chỗ để CLI và plugin AutoCAD dùng chung
/// (docs/plan/plan.md §6.6–§6.10).
///
/// Mọi thay đổi working tree đi qua `ApplyPlanner`; điểm đồng bộ của bản vẽ
/// (`WriteSyncCommit`) và `sync.json` được ghi sau cùng (bẫy plan §6.9:
/// hỏng giữa chừng thì lần `status` sau phát hiện lệch).
/// </summary>
public sealed class SyncService
{
    private readonly CadGitClient _client;
    private readonly ISyncUi _ui;

    public SyncService(CadGitClient client, ISyncUi ui)
    {
        _client = client;
        _ui = ui;
    }

    // ---------------------------------------------------------------- clone

    /// <summary>
    /// Clone: lấy repo, tải toàn bộ object tới đầu nhánh, dựng kho + bản vẽ.
    /// `wt` là working tree trống đã tạo với đúng units (CLI tạo sau khi biết
    /// units từ server). Theo dõi tất cả layer có trong HEAD.
    /// </summary>
    public async System.Threading.Tasks.Task<string> CloneAsync(
        LocalRepo repo, IWorkingTree wt, string owner, string repoName, CancellationToken ct = default)
    {
        var info = await _client.GetRepoAsync(owner, repoName, ct, _ui.Progress).ConfigureAwait(false);
        if (wt.Units != info.Units)
            throw new CoreException(CoreErrorCode.UnitsMismatch, "đơn vị bản vẽ khác kho bản vẽ");
        var head = await CloneFetchAsync(repo, owner, repoName, info, ct).ConfigureAwait(false);
        ApplyClone(repo, wt, head);
        return head;
    }

    /// <summary>
    /// Nửa mạng của clone: tải object/ref, ghi kho + config. KHÔNG chạm
    /// working tree, nên chạy được trên luồng nền với plugin AutoCAD.
    /// </summary>
    public async System.Threading.Tasks.Task<string> CloneFetchAsync(
        LocalRepo repo, string owner, string repoName, RepoInfo info, CancellationToken ct = default)
    {
        var refs = await _client.GetRefsAsync(owner, repoName, ct, _ui.Progress).ConfigureAwait(false);
        var head = FindRef(refs, "refs/heads/" + info.DefaultBranch);
        if (head == null)
            throw TreeErrors.InvalidSnapshot("nhánh mặc định chưa có commit");

        var fetched = await _client.FetchAsync(owner, repoName, new List<string> { head }, new List<string>(), ct, _ui.Progress).ConfigureAwait(false);
        foreach (var wire in fetched.Objects)
            repo.Objects.Put(wire.ToObjectKind(), wire.Body);
        foreach (var r in refs.Refs)
            repo.Refs.WriteRemote(ShortName(r.Name), r.Commit);

        repo.Refs.WriteBranch(info.DefaultBranch, head, "clone");
        repo.Refs.SetHeadToBranch(info.DefaultBranch, "clone");
        repo.Config.Remote = new RemoteConfig { Url = string.Empty, Owner = owner, Repo = repoName };
        repo.Config.TrackedLayers.Clear();
        var snapshot = repo.LoadSnapshot(head);
        foreach (var key in snapshot.Layers.Keys)
            repo.Config.TrackedLayers.Add(key);
        repo.SaveConfig();
        return head;
    }

    /// <summary>
    /// Nửa áp của clone: ghi cây vào working tree + điểm đồng bộ. Gọi trên
    /// luồng có quyền sửa bản vẽ (plugin: luồng chính + LockDocument).
    /// </summary>
    public void ApplyClone(LocalRepo repo, IWorkingTree wt, string head)
    {
        ApplyAndSync(repo, wt, head, head, "clone");
    }

    // ---------------------------------------------------------------- fetch

    /// <summary>Tải object còn thiếu và cập nhật `refs/remotes/origin/*`.</summary>
    public async System.Threading.Tasks.Task FetchAsync(LocalRepo repo, string owner, string repoName, CancellationToken ct = default)
    {
        var remote = RemoteOf(repo);
        var refs = await _client.GetRefsAsync(remote.Owner, remote.Repo, ct, _ui.Progress).ConfigureAwait(false);
        var localHeads = CollectLocalHeads(repo);
        var want = new List<string>();
        foreach (var r in refs.Refs)
        {
            if (!repo.Objects.Has(r.Commit)) want.Add(r.Commit);
        }
        if (want.Count > 0)
        {
            var fetched = await _client.FetchAsync(remote.Owner, remote.Repo, want, localHeads, ct, _ui.Progress).ConfigureAwait(false);
            foreach (var wire in fetched.Objects)
                repo.Objects.Put(wire.ToObjectKind(), wire.Body);
        }
        foreach (var r in refs.Refs)
            repo.Refs.WriteRemote(ShortName(r.Name), r.Commit);
    }

    // ---------------------------------------------------------------- push

    /// <summary>
    /// Đẩy nhánh hiện tại: gửi object còn thiếu (theo thứ tự protocol §3) rồi
    /// cập nhật ref. 409 → ném `NonFastForwardException` ("hãy pull trước"),
    /// không để lại trạng thái dở (ref remote cục bộ không đổi).
    /// </summary>
    public async System.Threading.Tasks.Task<PushResult> PushAsync(LocalRepo repo, CancellationToken ct = default)
    {
        var remote = RemoteOf(repo);
        var head = repo.Refs.ReadHead();
        if (head.Hash == null || head.Branch == null)
            throw TreeErrors.InvalidSnapshot("HEAD chưa có commit để push");
        var timings = new Dictionary<string, long>
        {
            ["refs"] = 0,
            ["collect"] = 0,
            ["has"] = 0,
            ["read"] = 0,
            ["post"] = 0,
            ["upload"] = 0,
            ["total"] = 0,
        };
        var clock = System.Diagnostics.Stopwatch.StartNew();
        var serverRefs = await _client.GetRefsAsync(remote.Owner, remote.Repo, ct, _ui.Progress).ConfigureAwait(false);
        timings["refs"] = clock.ElapsedMilliseconds;
        clock.Restart();
        var serverHead = FindRef(serverRefs, "refs/heads/" + head.Branch);
        if (serverHead == head.Hash)
        {
            timings["total"] = timings["refs"];
            return new PushResult(false, 0, head.Hash, timings);
        }

        var unsent = await CollectUnsentAsync(repo, remote, head.Hash, ct).ConfigureAwait(false);
        var needed = unsent.Objects;
        timings["collect"] = clock.ElapsedMilliseconds;
        clock.Restart();
        // P7-05 (D48): chỉ cảnh báo trước khi gửi; người dùng chọn tiếp thì làm bình thường.
        if (_ui is IForeignLayerPrompt prompt && unsent.Commits.Count > 0)
        {
            var touched = new SortedSet<string>(StringComparer.Ordinal);
            foreach (var commitHash in unsent.Commits)
            {
                var parents = repo.ReadCommit(commitHash).Parents;
                var before = parents.Count == 0 ? EmptySnapshot() : repo.LoadSnapshot(parents[0]);
                foreach (var key in ForeignLayers.TouchedLayers(Diff.DiffSnapshots(before, repo.LoadSnapshot(commitHash))))
                    touched.Add(key);
            }
            var foreign = await CheckForeignLayersAsync(repo, touched, ct).ConfigureAwait(false);
            if (foreign.Count > 0 && !await prompt.ConfirmForeignLayersAsync(foreign, ct).ConfigureAwait(false))
                throw new OperationCanceledException("Đã dừng push theo yêu cầu (sửa layer của đội khác).", ct);
        }
        timings["collect"] = timings["collect"] + clock.ElapsedMilliseconds;
        clock.Restart();
        int sent = 0;
        if (needed.Count > 0)
        {
            var missing = await _client.HasObjectsAsync(remote.Owner, remote.Repo, needed, ct, _ui.Progress).ConfigureAwait(false);
            timings["has"] = clock.ElapsedMilliseconds;
            clock.Restart();
            if (missing.Count > 0)
            {
                var wires = new List<WireObject>(missing.Count);
                foreach (var hash in missing)
                {
                    var stored = repo.Objects.Get(hash);
                    wires.Add(new WireObject { Hash = hash, Kind = stored.Kind.ToString().ToLowerInvariant(), Body = stored.Body });
                }
                timings["read"] = clock.ElapsedMilliseconds;
                clock.Restart();
                await _client.PutObjectsAsync(remote.Owner, remote.Repo, wires, ct, _ui.Progress).ConfigureAwait(false);
                timings["post"] = clock.ElapsedMilliseconds;
                clock.Restart();
                sent = missing.Count;
            }
            timings["upload"] = timings["read"] + timings["post"];
            clock.Restart();
        }
        var updated = await _client.UpdateRefAsync(remote.Owner, remote.Repo, "refs/heads/" + head.Branch, serverHead, head.Hash, ct, _ui.Progress).ConfigureAwait(false);
        timings["refs"] = timings["refs"] + clock.ElapsedMilliseconds;
        repo.Refs.WriteRemote(head.Branch, updated.Commit ?? head.Hash);
        timings["total"] = timings["refs"] + timings["collect"] + timings["has"] + timings["upload"];
        return new PushResult(true, sent, head.Hash, timings);
    }

    // ---------------------------------------------------------------- pull

    /// <summary>
    /// Pull = fetch + gộp nhánh remote vào nhánh hiện tại: fast-forward thì chỉ
    /// áp; ngược lại gộp ba chiều. Có xung đột → ghi `MERGE_HEAD` +
    /// `conflicts.json`, áp trạng thái gộp vào bản vẽ, trả `Conflicts`.
    /// Từ chối khi thay đổi chưa commit chồng lên nội dung sẽ bị ghi.
    /// </summary>
    public async System.Threading.Tasks.Task<PullResult> PullAsync(
        LocalRepo repo, IWorkingTree wt, CommitAuthor author, string? message = null, CancellationToken ct = default)
    {
        var remote = RemoteOf(repo);
        var head = repo.Refs.ReadHead();
        if (head.Hash == null || head.Branch == null)
            throw TreeErrors.InvalidSnapshot("HEAD chưa có commit");
        await FetchAsync(repo, remote.Owner, remote.Repo, ct).ConfigureAwait(false);
        return PullApply(repo, wt, author, message);
    }

    /// <summary>
    /// Nửa áp của pull: chỉ dùng object/ref đã fetch (KHÔNG mạng), nên gọi
    /// được trên luồng chính của plugin. `PullAsync` = `FetchAsync` +
    /// `PullApply`.
    /// </summary>
    public PullResult PullApply(
        LocalRepo repo, IWorkingTree wt, CommitAuthor author, string? message = null)
    {
        var head = repo.Refs.ReadHead();
        if (head.Hash == null || head.Branch == null)
            throw TreeErrors.InvalidSnapshot("HEAD chưa có commit");

        var remoteHash = repo.Refs.ReadRemote(head.Branch);
        if (remoteHash == null)
            throw TreeErrors.InvalidSnapshot("nhánh remote chưa có: origin/" + head.Branch);
        if (remoteHash == head.Hash)
            return new PullResult(PullOutcome.UpToDate, head.Hash, null);

        if (CommitGraph.IsAncestor(head.Hash, remoteHash, ParentsOf(repo)))
            return FastForward(repo, wt, head.Branch, remoteHash);

        return MergeInto(repo, wt, author, message ?? "Merge branch '" + head.Branch + "'", head.Hash, remoteHash);
    }

    /// <summary>Gộp nhánh cục bộ vào nhánh hiện tại (không fetch).</summary>
    public System.Threading.Tasks.Task<PullResult> MergeAsync(
        LocalRepo repo, IWorkingTree wt, string branch, CommitAuthor author, string? message = null, CancellationToken ct = default)
    {
        var head = repo.Refs.ReadHead();
        if (head.Hash == null)
            throw TreeErrors.InvalidSnapshot("HEAD chưa có commit");
        var theirs = repo.Refs.ReadBranch(branch);
        if (theirs == null)
            throw TreeErrors.InvalidSnapshot("nhánh không tồn tại: " + branch);
        if (theirs == head.Hash)
            return System.Threading.Tasks.Task.FromResult(new PullResult(PullOutcome.UpToDate, head.Hash, null));
        if (CommitGraph.IsAncestor(head.Hash, theirs, ParentsOf(repo)))
            return System.Threading.Tasks.Task.FromResult(FastForward(repo, wt, head.Branch ?? branch, theirs));
        return System.Threading.Tasks.Task.FromResult(
            MergeInto(repo, wt, author, message ?? "Merge branch '" + branch + "'", head.Hash, theirs));
    }

    // ---------------------------------------------------------------- resolve

    /// <summary>
    /// Giải xung đột theo lựa chọn từng oid (`choices[oid]`; layer-props dùng
    /// khóa `"layer:KEY"`), áp kết quả vào bản vẽ. `newOid` sinh oid cho
    /// `keep-both` (mặc định Guid mới).
    /// </summary>
    public async System.Threading.Tasks.Task<Snapshot> ResolveAsync(
        LocalRepo repo, IWorkingTree wt, IReadOnlyDictionary<string, ConflictChoice> choices, Func<string>? newOid = null, CancellationToken ct = default)
    {
        var session = MergeSession.Load(repo);
        if (session == null)
            throw TreeErrors.InvalidSnapshot("không có merge đang dở");
        var merged = Merge.MergeSnapshots(
            repo.LoadSnapshot(session.Base),
            repo.LoadSnapshot(session.Head),
            repo.LoadSnapshot(session.Theirs));
        var remaining = new List<Conflict>(merged.Conflicts);
        var current = merged.Merged;
        foreach (var conflict in merged.Conflicts)
        {
            var key = conflict.Oid ?? ("layer:" + conflict.Layer);
            if (!choices.TryGetValue(key, out var choice))
                continue;
            current = Merge.ResolveConflict(current, conflict, choice, choice == ConflictChoice.KeepBoth ? (newOid ?? DefaultNewOid)() : null);
            remaining.Remove(conflict);
        }
        repo.WriteConflicts(remaining);
        var plan = ApplyPlanner.Plan(
            wt.ListEntities(repo.Config.TrackedLayers), wt.ListLayers(), current, LoaderOf(repo));
        wt.ApplyOperations(plan);
        await System.Threading.Tasks.Task.CompletedTask.ConfigureAwait(false);
        return current;
    }

    /// <summary>
    /// Hoàn tất merge: yêu cầu hết xung đột, commit 2 cha (HEAD, MERGE_HEAD),
    /// xóa `MERGE_HEAD`/`conflicts.json`, ghi điểm đồng bộ.
    /// </summary>
    public System.Threading.Tasks.Task<string> FinishMergeAsync(
        LocalRepo repo, IWorkingTree wt, string message, CommitAuthor author, CancellationToken ct = default)
    {
        var session = MergeSession.Load(repo);
        if (session == null)
            throw TreeErrors.InvalidSnapshot("không có merge đang dở");
        var status = StatusService.Compute(repo, wt);
        foreach (var item in status.Items)
        {
            if (item.Kind == StatusKind.Conflicted)
                throw TreeErrors.InvalidSnapshot("còn xung đột chưa giải: " + item.Id);
        }
        var ids = new List<string>();
        foreach (var item in status.Items) ids.Add(item.Id);
        var head = repo.LoadSnapshot(session.Head);
        var merged = CommitSelector.BuildSnapshot(head, status.Items, ids);
        foreach (var treeObject in TreeBuilder.BuildTree(merged).Objects)
            repo.Objects.Put(treeObject.Kind, treeObject.Body);
        foreach (var oid in merged.Objects.Keys)
        {
            var entry = FindEntity(repo, wt, oid);
            if (entry != null)
            {
                var (body, hash) = EntityConverter.ToBlob(entry.ToWorkingTreeObject());
                if (hash == merged.Objects[oid].Blob)
                    repo.Objects.Put(ObjectKind.Blob, body);
            }
        }
        var commit = repo.CreateCommit(merged, new List<string> { session.Theirs }, author, message, Reflog.NowUtc(), "merge");
        repo.WriteMergeHead(null);
        repo.WriteConflicts(new List<Conflict>());
        ApplyAndSync(repo, wt, commit, commit, "merge");
        return System.Threading.Tasks.Task.FromResult(commit);
    }

    // ---------------------------------------------------------------- branch

    /// <summary>Tạo nhánh từ HEAD.</summary>
    public System.Threading.Tasks.Task<string> BranchAsync(LocalRepo repo, string name, CancellationToken ct = default)
    {
        var head = repo.Refs.ReadHead().Hash;
        if (head == null)
            throw TreeErrors.InvalidSnapshot("chưa có commit");
        repo.Refs.WriteBranch(name, head, "branch " + name);
        return System.Threading.Tasks.Task.FromResult(head);
    }

    /// <summary>
    /// Chuyển nhánh: từ chối khi working copy bẩn chồng lên nội dung sẽ bị ghi;
    /// áp cây nhánh đích, đổi HEAD, ghi điểm đồng bộ.
    /// </summary>
    public async System.Threading.Tasks.Task<string> SwitchAsync(LocalRepo repo, IWorkingTree wt, string name, CancellationToken ct = default)
    {
        var target = repo.Refs.ReadBranch(name);
        if (target == null)
            throw TreeErrors.InvalidSnapshot("nhánh không tồn tại: " + name);
        var head = repo.Refs.ReadHead();
        if (head.Hash == target)
        {
            repo.Refs.SetHeadToBranch(name, "switch " + name);
            return target;
        }
        var status = StatusService.Compute(repo, wt);
        var targetSnapshot = repo.LoadSnapshot(target);
        var plan = ApplyPlanner.Plan(
            wt.ListEntities(repo.Config.TrackedLayers), wt.ListLayers(), targetSnapshot, LoaderOf(repo));
        RejectIfDirtyOverlap(status, plan);
        wt.ApplyOperations(plan);
        repo.Refs.SetHeadToBranch(name, "switch " + name);
        wt.WriteSyncCommit(target);
        repo.WriteSync(new SyncState { Commit = target });
        RebuildIndex(repo, wt);
        await System.Threading.Tasks.Task.CompletedTask.ConfigureAwait(false);
        return target;
    }

    // ---------------------------------------------------------------- local

    /// <summary>
    /// Commit cục bộ từ working tree: status → put blob → dựng snapshot theo
    /// lựa chọn → commit → ghi điểm đồng bộ. `selectedIds` null nghĩa là tất cả
    /// (trừ unsupported/conflicted).
    /// </summary>
    public async System.Threading.Tasks.Task<string> CommitAsync(
        LocalRepo repo, IWorkingTree wt, IReadOnlyCollection<string>? selectedIds, string message, CommitAuthor author, CancellationToken ct = default)
    {
        var head = repo.Refs.ReadHead();
        var headSnapshot = head.Hash == null ? EmptySnapshot() : repo.LoadSnapshot(head.Hash);
        var status = StatusService.Compute(repo, wt);
        var ids = new List<string>();
        if (selectedIds == null)
        {
            foreach (var item in status.Items)
            {
                if (item.Kind != StatusKind.Unsupported && item.Kind != StatusKind.Conflicted)
                    ids.Add(item.Id);
            }
        }
        else
        {
            ids.AddRange(selectedIds);
        }
        var byHandle = IndexEntities(wt, repo);
        foreach (var item in status.Items)
        {
            if (!ids.Contains(item.Id)) continue;
            if ((item.Kind == StatusKind.New || item.Kind == StatusKind.Modified || item.Kind == StatusKind.Moved) && item.Handle != null)
            {
                if (byHandle.TryGetValue(item.Handle, out var entity))
                {
                    var (blobBody, blobHash) = EntityConverter.ToBlob(entity.ToWorkingTreeObject());
                    repo.Objects.Put(ObjectKind.Blob, blobBody);
                }
            }
        }
        var merged = CommitSelector.BuildSnapshot(headSnapshot, status.Items, ids);
        AssignNewOids(wt, status, new HashSet<string>(ids), merged, byHandle, headSnapshot);
        var extra = new List<string>();
        var hash = repo.CreateCommit(merged, extra, author, message, Reflog.NowUtc(), "commit");
        wt.WriteSyncCommit(hash);
        repo.WriteSync(new SyncState { Commit = hash });
        RebuildIndex(repo, wt);
        await System.Threading.Tasks.Task.CompletedTask.ConfigureAwait(false);
        return hash;
    }

    /// <summary>
    /// Gán `oid` cho object mới ngay trong bản vẽ (plan §6.6), nếu không lần
    /// status sau vẫn thấy `new` và commit sau sẽ trùng lặp. Một lần ghi duy
    /// nhất (`AssignOids`); từ điển `(layer, blob) → hàng đợi oid` thay cho
    /// vòng quét O(n²); object đã có đúng `oid` thì bỏ qua.
    /// </summary>
    internal static void AssignNewOids(
        IWorkingTree wt,
        StatusResult status,
        HashSet<string> selected,
        Snapshot merged,
        Dictionary<string, WtEntity> byHandle,
        Snapshot head)
    {
        // Oid đã có trong HEAD không gán lại; hàng đợi theo (layer, blob) để
        // hai object giống hệt nhau vẫn nhận hai oid khác nhau.
        var usedOids = new HashSet<string>();
        foreach (var pair in head.Objects) usedOids.Add(pair.Key);
        var queueByContent = new Dictionary<(string Layer, string Blob), Queue<string>>();
        foreach (var pair in merged.Objects)
        {
            if (!queueByContent.TryGetValue((pair.Value.Layer, pair.Value.Blob), out var queue))
            {
                queue = new Queue<string>();
                queueByContent[(pair.Value.Layer, pair.Value.Blob)] = queue;
            }
            queue.Enqueue(pair.Key);
        }
        var assignments = new List<KeyValuePair<string, string>>();
        foreach (var item in status.Items)
        {
            var handle = item.Handle;
            if (handle == null || !selected.Contains(item.Id) || item.Kind != StatusKind.New) continue;
            if (item.Layer == null || item.Blob == null) continue;
            if (!queueByContent.TryGetValue((item.Layer, item.Blob), out var queue)) continue;
            string? chosen = null;
            while (queue.Count > 0)
            {
                var candidate = queue.Dequeue();
                if (usedOids.Add(candidate)) { chosen = candidate; break; }
            }
            if (chosen == null) continue;
            // Object đã có đúng oid (vd commit trước gán dở): bỏ qua ghi.
            if (byHandle.TryGetValue(handle, out var entity) && entity.Oid == chosen) continue;
            assignments.Add(new KeyValuePair<string, string>(handle, chosen));
        }
        if (assignments.Count > 0) wt.AssignOids(assignments);
    }

    /// <summary>Đưa mục được chọn về trạng thái HEAD (dùng `RevertService`).</summary>
    public async System.Threading.Tasks.Task<IReadOnlyList<WtOperation>> RevertAsync(
        LocalRepo repo, IWorkingTree wt, IReadOnlyList<string> selectedIds, CancellationToken ct = default)
    {
        var status = StatusService.Compute(repo, wt);
        var ops = RevertService.Revert(repo, wt, status.Items, selectedIds);
        wt.ApplyOperations(ops);
        await System.Threading.Tasks.Task.CompletedTask.ConfigureAwait(false);
        return ops;
    }

    // ---------------------------------------------------------------- nen

    private PullResult FastForward(
        LocalRepo repo, IWorkingTree wt, string branch, string remoteHash)
    {
        var status = StatusService.Compute(repo, wt);
        var target = repo.LoadSnapshot(remoteHash);
        var plan = ApplyPlanner.Plan(
            wt.ListEntities(repo.Config.TrackedLayers), wt.ListLayers(), target, LoaderOf(repo));
        RejectIfDirtyOverlap(status, plan);
        wt.ApplyOperations(plan);
        repo.Refs.WriteBranch(branch, remoteHash, "fast-forward");
        wt.WriteSyncCommit(remoteHash);
        repo.WriteSync(new SyncState { Commit = remoteHash });
        RebuildIndex(repo, wt);
        return new PullResult(PullOutcome.FastForward, remoteHash, null);
    }

    private PullResult MergeInto(
        LocalRepo repo, IWorkingTree wt, CommitAuthor author, string message, string headHash, string theirsHash)
    {
        var mergeBase = repo.MergeBase(headHash, theirsHash);
        var baseSnapshot = mergeBase == null ? EmptySnapshot() : repo.LoadSnapshot(mergeBase);
        var result = Merge.MergeSnapshots(baseSnapshot, repo.LoadSnapshot(headHash), repo.LoadSnapshot(theirsHash));
        if (result.Conflicts.Count == 0)
        {
            foreach (var treeObject in TreeBuilder.BuildTree(result.Merged).Objects)
                repo.Objects.Put(treeObject.Kind, treeObject.Body);
            var commit = repo.CreateCommit(result.Merged, new List<string> { theirsHash }, author, message, Reflog.NowUtc(), "merge");
            ApplyAndSync(repo, wt, commit, commit, "merge");
            return new PullResult(PullOutcome.Merged, commit, null);
        }
        repo.WriteMergeHead(theirsHash);
        repo.WriteConflicts(new List<Conflict>(result.Conflicts));
        var plan = ApplyPlanner.Plan(
            wt.ListEntities(repo.Config.TrackedLayers), wt.ListLayers(), result.Merged, LoaderOf(repo));
        wt.ApplyOperations(plan);
        return new PullResult(PullOutcome.Conflicts, headHash,
            new MergeSession(mergeBase ?? EmptyRoot(repo), headHash, theirsHash, new List<Conflict>(result.Conflicts)));
    }

    private void ApplyAndSync(
        LocalRepo repo, IWorkingTree wt, string newHead, string syncCommit, string note)
    {
        var snapshot = repo.LoadSnapshot(newHead);
        var plan = ApplyPlanner.Plan(
            wt.ListEntities(repo.Config.TrackedLayers), wt.ListLayers(), snapshot, LoaderOf(repo));
        wt.ApplyOperations(plan);
        wt.WriteSyncCommit(syncCommit);
        var head = repo.Refs.ReadHead();
        if (head.Branch != null && (head.Hash == null || head.Hash != newHead))
            repo.Refs.WriteBranch(head.Branch, newHead, note);
        repo.WriteSync(new SyncState { Commit = syncCommit });
        RebuildIndex(repo, wt);
    }

    private static void RejectIfDirtyOverlap(StatusResult status, IReadOnlyList<WtOperation> plan)
    {
        var dirtyOids = new HashSet<string>();
        var dirtyHandles = new HashSet<string>();
        var dirtyLayers = new HashSet<string>();
        foreach (var item in status.Items)
        {
            if (item.Kind == StatusKind.Unsupported || item.Kind == StatusKind.Conflicted) continue;
            if (item.Oid != null) dirtyOids.Add(item.Oid);
            if (item.Handle != null) dirtyHandles.Add(item.Handle);
            if (item.Kind == StatusKind.LayerModified && item.Layer != null) dirtyLayers.Add(item.Layer);
        }
        foreach (var op in plan)
        {
            if (op.Oid != null && dirtyOids.Contains(op.Oid))
                throw new CoreException(CoreErrorCode.DirtyConflict, "bản vẽ có thay đổi chưa commit trùng vào " + op.Oid);
            if (op.Handle != null && dirtyHandles.Contains(op.Handle))
                throw new CoreException(CoreErrorCode.DirtyConflict, "bản vẽ có thay đổi chưa commit trùng vào handle " + op.Handle);
            if ((op.Kind == WtOperationKind.CreateLayer || op.Kind == WtOperationKind.UpdateLayerProps) && op.Key != null && dirtyLayers.Contains(op.Key))
                throw new CoreException(CoreErrorCode.DirtyConflict, "bản vẽ có thay đổi chưa commit ở layer " + op.Key);
        }
    }

    private static void RebuildIndex(LocalRepo repo, IWorkingTree wt)
    {
        var layers = wt.ListLayers();
        var layerKeys = new List<string>(layers.Keys);
        var index = new Dictionary<string, IndexEntry>();
        foreach (var entity in wt.ListEntities(layerKeys))
        {
            if (entity.Oid == null) continue;
            string blob = string.Empty;
            if (!entity.Unsupported)
            {
                try
                {
                    blob = EntityConverter.ToBlob(entity.ToWorkingTreeObject()).Hash;
                }
                catch (CoreException)
                {
                    blob = string.Empty;
                }
            }
            long? handle = null;
            if (long.TryParse(entity.Handle, System.Globalization.NumberStyles.HexNumber, System.Globalization.CultureInfo.InvariantCulture, out var parsed))
                handle = parsed;
            index[entity.Oid] = new IndexEntry { Handle = handle, Layer = entity.LayerKey, Blob = blob };
        }
        repo.WriteIndex(index);
    }

    private static Dictionary<string, WtEntity> IndexEntities(IWorkingTree wt, LocalRepo repo)
    {
        var result = new Dictionary<string, WtEntity>();
        foreach (var entity in wt.ListEntities(new List<string>(repo.Config.TrackedLayers)))
        {
            if (entity.Handle != null && !result.ContainsKey(entity.Handle))
                result[entity.Handle] = entity;
        }
        return result;
    }

    private static WtEntity? FindEntity(LocalRepo repo, IWorkingTree wt, string oid)
    {
        foreach (var entity in wt.ListEntities(new List<string>(repo.Config.TrackedLayers)))
        {
            if (entity.Oid == oid) return entity;
        }
        return null;
    }

    private static string DefaultNewOid() => Guid.NewGuid().ToString("D");

    private static Func<string, string?> LoaderOf(LocalRepo repo)
    {
        return hash => repo.Objects.Has(hash) ? repo.Objects.Get(hash).Body : null;
    }

    private static Func<string, IReadOnlyList<string>> ParentsOf(LocalRepo repo)
    {
        return hash => repo.ReadCommit(hash).Parents;
    }

    private static Snapshot EmptySnapshot()
    {
        return new Snapshot(
            new SortedDictionary<string, LayerInfo>(Utf8StringComparer.Instance),
            new SortedDictionary<string, SnapshotObject>(Utf8StringComparer.Instance));
    }

    private static string EmptyRoot(LocalRepo repo)
    {
        var built = TreeBuilder.BuildTree(EmptySnapshot());
        foreach (var treeObject in built.Objects)
            repo.Objects.Put(treeObject.Kind, treeObject.Body);
        return built.Root;
    }

    private static RemoteConfig RemoteOf(LocalRepo repo)
    {
        if (repo.Config.Remote == null)
            throw TreeErrors.InvalidSnapshot("kho bản vẽ chưa có remote");
        return repo.Config.Remote;
    }

    /// <summary>Mọi commit hash cục bộ đã có (từ các nhánh + HEAD) để làm `have` khi fetch.</summary>
    private static List<string> CollectLocalHeads(LocalRepo repo)
    {
        var heads = new HashSet<string>();
        var head = repo.Refs.ReadHead().Hash;
        if (head != null) heads.Add(head);
        foreach (var branch in repo.Refs.ListBranches())
        {
            var hash = repo.Refs.ReadBranch(branch);
            if (hash != null) heads.Add(hash);
        }
        return new List<string>(heads);
    }

    /// <summary>
    /// Liệt kê object cần gửi: đi lùi từ HEAD cho tới commit server đã có,
    /// thu tree và blob mà các commit chưa có tham chiếu (protocol §6.7 bước 2).
    /// </summary>
    private sealed class UnsentSet
    {
        public List<string> Objects = new List<string>();
        public List<string> Commits = new List<string>();
    }

    /// <summary>
    /// Kiểm trước (P7-05, D48): trong các khóa layer, những layer có chủ mà người gọi không
    /// thuộc chủ đó. KHÔNG BAO GIỜ làm hỏng việc chính: mất mạng, hết hạn 8 giây, server cũ
    /// chưa có endpoint, hay lỗi bất kỳ đều trả danh sách rỗng. Chỉ việc người dùng hủy mới ném.
    /// </summary>
    public async System.Threading.Tasks.Task<IReadOnlyList<ForeignLayerInfo>> CheckForeignLayersAsync(
        LocalRepo repo, IReadOnlyCollection<string> layerKeys, CancellationToken ct = default)
    {
        var none = new List<ForeignLayerInfo>();
        if (layerKeys.Count == 0 || repo.Config.Remote == null) return none;
        var remote = repo.Config.Remote;
        using (var limited = CancellationTokenSource.CreateLinkedTokenSource(ct))
        {
            limited.CancelAfter(TimeSpan.FromSeconds(8));
            try
            {
                return await _client.CheckLayerOwnersAsync(remote.Owner, remote.Repo, new List<string>(layerKeys), limited.Token).ConfigureAwait(false);
            }
            catch (Exception)
            {
                ct.ThrowIfCancellationRequested();
                return none;
            }
        }
    }

    private async System.Threading.Tasks.Task<UnsentSet> CollectUnsentAsync(LocalRepo repo, RemoteConfig remote, string head, CancellationToken ct)
    {
        var unknown = new List<string>();
        var visited = new HashSet<string>();
        var stack = new List<string> { head };
        while (stack.Count > 0)
        {
            var hash = stack[stack.Count - 1];
            stack.RemoveAt(stack.Count - 1);
            if (!visited.Add(hash)) continue;
            var missing = await _client.HasObjectsAsync(remote.Owner, remote.Repo, new List<string> { hash }, ct, _ui.Progress).ConfigureAwait(false);
            if (missing.Count == 0) continue;
            unknown.Add(hash);
            foreach (var parent in repo.ReadCommit(hash).Parents)
                stack.Add(parent);
        }

        var all = new List<string>();
        var seen = new HashSet<string>();
        foreach (var commitHash in unknown)
        {
            var snapshot = repo.LoadSnapshot(commitHash);
            var built = TreeBuilder.BuildTree(snapshot);
            foreach (var treeObject in built.Objects)
            {
                if (seen.Add(treeObject.Hash)) all.Add(treeObject.Hash);
            }
            foreach (var pair in snapshot.Objects)
            {
                if (seen.Add(pair.Value.Blob)) all.Add(pair.Value.Blob);
            }
            if (seen.Add(commitHash)) all.Add(commitHash);
        }
        return new UnsentSet { Objects = all, Commits = unknown };
    }

    private static string? FindRef(RefsResponse refs, string name)
    {
        foreach (var r in refs.Refs)
        {
            if (r.Name == name) return r.Commit;
        }
        return null;
    }

    private static string ShortName(string full)
    {
        const string heads = "refs/heads/";
        const string remotes = "refs/remotes/origin/";
        if (full.StartsWith(heads)) return full.Substring(heads.Length);
        if (full.StartsWith(remotes)) return full.Substring(remotes.Length);
        return full;
    }
}
