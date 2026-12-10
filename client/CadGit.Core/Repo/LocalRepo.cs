using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

namespace CadGit.Core.Repo;

/// <summary>Tác giả của commit (spec/format.md §8).</summary>
public sealed class CommitAuthor
{
    public long Id { get; }
    public string Name { get; }

    public CommitAuthor(long id, string name)
    {
        Id = id;
        Name = name;
    }
}

/// <summary>Một dòng `index.json`: trạng thái lần quét gần nhất của một oid (plan §6.4).</summary>
public sealed class IndexEntry
{
    [JsonProperty("handle")]
    public long? Handle { get; set; }

    [JsonProperty("layer")]
    public string Layer { get; set; } = string.Empty;

    [JsonProperty("blob")]
    public string Blob { get; set; } = string.Empty;
}

/// <summary>`sync.json`: commit mà bản vẽ đang phản ánh (plan §6.4, §6.9).</summary>
public sealed class SyncState
{
    [JsonProperty("commit")]
    public string? Commit { get; set; }
}

/// <summary>Trạng thái trong `conflicts.json` (giống ObjectState/LayerInfo của Merge).</summary>
public sealed class ConflictStateDto
{
    [JsonProperty("layer")]
    public string? Layer { get; set; }

    [JsonProperty("blob")]
    public string? Blob { get; set; }

    [JsonProperty("name")]
    public string? Name { get; set; }

    [JsonProperty("props")]
    public JObject? Props { get; set; }
}

/// <summary>Một xung đột trong `conflicts.json`.</summary>
public sealed class ConflictDto
{
    [JsonProperty("oid")]
    public string? Oid { get; set; }

    [JsonProperty("layer")]
    public string? Layer { get; set; }

    [JsonProperty("kind")]
    public string Kind { get; set; } = string.Empty;

    [JsonProperty("base")]
    public ConflictStateDto? Base { get; set; }

    [JsonProperty("ours")]
    public ConflictStateDto? Ours { get; set; }

    [JsonProperty("theirs")]
    public ConflictStateDto? Theirs { get; set; }
}

/// <summary>
/// Kho `.cadgit` đặt cạnh file làm việc (docs/plan/plan.md §6.4): đủ để tạo
/// commit, đọc lịch sử và quản lý ref/nhánh mà không cần mạng, không cần AutoCAD.
///
/// Mọi thao tác ghi giữ <see cref="RepoLock"/> và ghi tệp nguyên tử
/// (file tạm + đổi tên). Plugin AutoCAD (net48) dùng chính lớp này nên chỉ
/// dùng API có trong netstandard2.0.
/// </summary>
public sealed class LocalRepo
{
    private readonly string _repoDir;
    private readonly Dictionary<string, int> _generationCache = new Dictionary<string, int>();

    public string RepoDir => _repoDir;
    public ObjectStore Objects { get; }
    public RefStore Refs { get; }
    public RepoConfig Config { get; private set; }

    /// <summary>Số mục trong bộ nhớ đệm generation (để test).</summary>
    public int GenerationCacheCount => _generationCache.Count;

    private LocalRepo(string repoDir, RepoConfig config)
    {
        _repoDir = repoDir;
        Config = config;
        Objects = new ObjectStore(repoDir);
        Refs = new RefStore(repoDir);
    }

    private string ConfigPath => Path.Combine(_repoDir, "config.json");
    private string IndexPath => Path.Combine(_repoDir, "index.json");
    private string SyncPath => Path.Combine(_repoDir, "sync.json");
    private string MergeHeadPath => Path.Combine(_repoDir, "MERGE_HEAD");
    private string ConflictsPath => Path.Combine(_repoDir, "conflicts.json");

    /// <summary>Tạo kho mới tại `repoDir` (thư mục `.cadgit`).</summary>
    public static LocalRepo Init(string repoDir, RepoConfig config)
    {
        var full = Path.GetFullPath(repoDir);
        config.Format = 1;
        Directory.CreateDirectory(full);
        Directory.CreateDirectory(Path.Combine(full, "refs", "heads"));
        Directory.CreateDirectory(Path.Combine(full, "refs", "remotes", "origin"));
        Directory.CreateDirectory(Path.Combine(full, "objects"));
        Directory.CreateDirectory(Path.Combine(full, "logs"));
        config.Write(Path.Combine(full, "config.json"));
        AtomicFile.WriteAllText(Path.Combine(full, "HEAD"), "ref: refs/heads/main\n");
        AtomicFile.WriteAllText(Path.Combine(full, "index.json"), "{}\n");
        AtomicFile.WriteAllText(Path.Combine(full, "sync.json"), "{\"commit\":null}\n");
        return new LocalRepo(full, config);
    }

    /// <summary>Mở kho đã có (ném lỗi khi thiếu file hoặc format lạ).</summary>
    public static LocalRepo Open(string repoDir)
    {
        var full = Path.GetFullPath(repoDir);
        if (!Directory.Exists(full) || !File.Exists(Path.Combine(full, "HEAD")))
            throw TreeErrors.InvalidSnapshot("không phải kho .cadgit: " + full);
        var config = RepoConfig.Read(Path.Combine(full, "config.json"));
        return new LocalRepo(full, config);
    }

    /// <summary>Giữ khóa ghi của kho trong một khối `using`.</summary>
    public RepoLock Lock()
    {
        return RepoLock.Acquire(_repoDir, TimeSpan.FromSeconds(30));
    }

    /// <summary>Ghi `config.json` hiện tại xuống đĩa (giữ khóa ghi).</summary>
    public void SaveConfig()
    {
        using (Lock())
        {
            Config.Write(ConfigPath);
        }
    }

    // ---------------------------------------------------------------- commit

    /// <summary>
    /// Dựng thân commit chuẩn hóa từ các thành phần (chưa ghi kho).
    /// Dùng chung cho `CreateCommit` và kiểm tra "ngắt giữa chừng".
    /// </summary>
    public static KeyValuePair<string, string> BuildCommitObject(
        string rootHash, List<string> parents, CommitAuthor author, string message, string time)
    {
        if (author.Id <= 0)
            throw TreeErrors.BadSchema("author.id phai la so nguyen duong");
        if (author.Name.Length < 1 || author.Name.Length > 200)
            throw TreeErrors.BadSchema("author.name phai dai 1-200 ky tu");
        var normalized = message.Normalize(NormalizationForm.FormC);
        if (normalized.Length < 1 || normalized.Length > 5000 || normalized.Trim().Length == 0)
            throw TreeErrors.BadSchema("message không hợp lệ");
        if (parents.Count > 2)
            throw TreeErrors.BadSchema("commit co toi da 2 cha");
        for (int i = 1; i < parents.Count; i++)
        {
            if (parents[i - 1] == parents[i])
                throw TreeErrors.BadSchema("commit không được có hai cha giống nhau");
        }
        foreach (var parent in parents)
        {
            if (!Names.HashPattern.IsMatch(parent))
                throw TreeErrors.BadSchema("mã băm cha không hợp lệ");
        }
        if (!Names.HashPattern.IsMatch(rootHash))
            throw TreeErrors.BadSchema("mã băm tree không hợp lệ");

        var parentsArray = new JArray();
        foreach (var parent in parents) parentsArray.Add(parent);
        var body = CanonicalJson.Canonicalize(new JObject
        {
            ["author"] = new JObject { ["id"] = author.Id, ["name"] = author.Name },
            ["message"] = normalized,
            ["parents"] = parentsArray,
            ["time"] = time,
            ["tree"] = rootHash,
            ["v"] = 1,
        });
        // Kiểm tra lại bằng bộ đọc nghiêm ngặt (bắt time rác, message lệch...).
        TreeReader.ParseCommitBody(body);
        var hash = ObjectHash.Hash(ObjectKind.Commit, body);
        return new KeyValuePair<string, string>(hash, body);
    }

    /// <summary>
    /// Tạo commit từ snapshot: dựng cây, ghi object, cha là HEAD (+ cha phụ khi
    /// merge), cập nhật nhánh hiện tại và reflog.
    ///
    /// Từ chối khi cây không đổi và không phải merge (commit thường rỗng vô
    /// nghĩa). Commit merge (có cha phụ) được phép trùng cây với HEAD: nó ghi
    /// nhận việc gộp, đúng như Git.
    ///
    /// Ghi object TRƯỚC, cập nhật ref SAU: ngắt giữa chừng chỉ để lại object mồ
    /// côi (vô hại, như git), không bao giờ để lại ref trỏ tới commit chưa có.
    /// </summary>
    public string CreateCommit(
        Snapshot snapshot, List<string> extraParents, CommitAuthor author, string message, string time, string note)
    {
        using (Lock())
        {
            var built = TreeBuilder.BuildTree(snapshot);
            foreach (var treeObject in built.Objects)
                Objects.Put(treeObject.Kind, treeObject.Body);

            var head = Refs.ReadHead();
            var parents = new List<string>();
            if (head.Hash != null)
            {
                var headCommit = TreeReader.ParseCommitBody(Objects.Get(head.Hash).Body);
                if (headCommit.Tree == built.Root && extraParents.Count == 0)
                    throw TreeErrors.InvalidSnapshot("không có gì để commit");
                parents.Add(head.Hash);
            }
            parents.AddRange(extraParents);

            var commit = BuildCommitObject(built.Root, parents, author, message, time);
            Objects.Put(ObjectKind.Commit, commit.Value);

            var branch = head.Branch;
            if (branch != null)
                Refs.WriteBranch(branch, commit.Key, note);
            else
                Refs.SetHeadDetached(commit.Key, note);
            return commit.Key;
        }
    }

    /// <summary>Đọc một commit từ kho (kiểm nghiêm ngặt).</summary>
    public CommitBody ReadCommit(string hash)
    {
        return TreeReader.ParseCommitBody(Objects.Get(hash).Body);
    }

    /// <summary>Dựng lại snapshot của một commit.</summary>
    public Snapshot LoadSnapshot(string commitHash)
    {
        var commit = ReadCommit(commitHash);
        return TreeReader.Flatten(commit.Tree, GetFromStore);
    }

    private StoredObject? GetFromStore(string hash)
    {
        return Objects.Has(hash) ? Objects.Get(hash) : null;
    }

    // ---------------------------------------------------------------- log

    /// <summary>
    /// Lịch sử từ `from` (duyệt cha theo thứ tự, bỏ qua commit đã thăm),
    /// tối đa `limit` mục. `limit` null nghĩa là không giới hạn.
    /// </summary>
    public List<string> Log(string from, int? limit)
    {
        var result = new List<string>();
        var visited = new HashSet<string>();
        var stack = new List<string> { from };
        while (stack.Count > 0)
        {
            if (limit != null && result.Count >= limit) break;
            var hash = stack[stack.Count - 1];
            stack.RemoveAt(stack.Count - 1);
            if (!visited.Add(hash)) continue;
            if (!Objects.Has(hash))
                throw TreeErrors.MissingObject(hash);
            result.Add(hash);
            var commit = ReadCommit(hash);
            for (int i = commit.Parents.Count - 1; i >= 0; i--)
                stack.Add(commit.Parents[i]);
        }
        return result;
    }

    /// <summary>`generation` của một commit, có bộ nhớ đệm theo instance.</summary>
    public int Generation(string commit)
    {
        if (_generationCache.TryGetValue(commit, out var cached)) return cached;
        var value = CommitGraph.Generation(commit, ParentsOf);
        _generationCache[commit] = value;
        return value;
    }

    /// <summary>Tổ tiên chung gần nhất của hai commit (dùng kho cục bộ).</summary>
    public string? MergeBase(string a, string b)
    {
        return CommitGraph.MergeBase(a, b, ParentsOf);
    }

    private IReadOnlyList<string> ParentsOf(string hash)
    {
        return ReadCommit(hash).Parents;
    }

    // ---------------------------------------------------------------- trang thai

    /// <summary>Đọc `index.json` (oid → handle/layer/blob của lần quét gần nhất).</summary>
    public Dictionary<string, IndexEntry> ReadIndex()
    {
        if (!File.Exists(IndexPath)) return new Dictionary<string, IndexEntry>();
        var parsed = JsonConvert.DeserializeObject<Dictionary<string, IndexEntry>>(AtomicFile.ReadAllText(IndexPath));
        return parsed ?? new Dictionary<string, IndexEntry>();
    }

    public void WriteIndex(Dictionary<string, IndexEntry> index)
    {
        using (Lock())
        {
            AtomicFile.WriteAllText(IndexPath, JsonConvert.SerializeObject(index, Formatting.Indented));
        }
    }

    /// <summary>Đọc `sync.json` (commit mà bản vẽ đang phản ánh).</summary>
    public SyncState ReadSync()
    {
        if (!File.Exists(SyncPath)) return new SyncState();
        var parsed = JsonConvert.DeserializeObject<SyncState>(AtomicFile.ReadAllText(SyncPath));
        return parsed ?? new SyncState();
    }

    public void WriteSync(SyncState sync)
    {
        using (Lock())
        {
            AtomicFile.WriteAllText(SyncPath, JsonConvert.SerializeObject(sync, Formatting.Indented));
        }
    }

    /// <summary>Đọc `MERGE_HEAD` (null khi không merge).</summary>
    public string? ReadMergeHead()
    {
        if (!File.Exists(MergeHeadPath)) return null;
        var content = AtomicFile.ReadAllText(MergeHeadPath).Trim();
        return content.Length == 0 ? null : content;
    }

    public void WriteMergeHead(string? hash)
    {
        using (Lock())
        {
            if (hash == null)
            {
                if (File.Exists(MergeHeadPath)) File.Delete(MergeHeadPath);
                return;
            }
            if (!Names.HashPattern.IsMatch(hash))
                throw TreeErrors.BadSchema("mã băm MERGE_HEAD không hợp lệ");
            AtomicFile.WriteAllText(MergeHeadPath, hash + "\n");
        }
    }

    /// <summary>Đọc `conflicts.json` (danh sách rỗng khi không merge).</summary>
    public List<Conflict> ReadConflicts()
    {
        var result = new List<Conflict>();
        if (!File.Exists(ConflictsPath)) return result;
        var dtos = JsonConvert.DeserializeObject<List<ConflictDto>>(AtomicFile.ReadAllText(ConflictsPath));
        if (dtos == null) return result;
        foreach (var dto in dtos) result.Add(ConflictFromDto(dto));
        return result;
    }

    public void WriteConflicts(List<Conflict> conflicts)
    {
        using (Lock())
        {
            var dtos = new List<ConflictDto>();
            foreach (var conflict in conflicts) dtos.Add(ConflictToDto(conflict));
            AtomicFile.WriteAllText(ConflictsPath, JsonConvert.SerializeObject(dtos, Formatting.Indented));
        }
    }

    private static Conflict ConflictFromDto(ConflictDto dto)
    {
        return new Conflict(dto.Oid, dto.Layer, dto.Kind, StateFromDto(dto.Base), StateFromDto(dto.Ours), StateFromDto(dto.Theirs));
    }

    private static object? StateFromDto(ConflictStateDto? dto)
    {
        if (dto == null) return null;
        if (dto.Blob != null)
            return new ObjectState(dto.Layer ?? string.Empty, dto.Blob);
        if (dto.Name != null && dto.Props != null)
        {
            var descriptionToken = dto.Props["description"];
            return new LayerInfo(
                dto.Name,
                new LayerProps(
                    (string?)dto.Props["color"] ?? string.Empty,
                    (string?)dto.Props["linetype"] ?? string.Empty,
                    (string?)dto.Props["lineweight"] ?? string.Empty,
                    descriptionToken == null ? null : (string?)descriptionToken));
        }
        throw TreeErrors.BadSchema("trạng thái xung đột không hợp lệ");
    }

    private static ConflictDto ConflictToDto(Conflict conflict)
    {
        return new ConflictDto
        {
            Oid = conflict.Oid,
            Layer = conflict.Layer,
            Kind = conflict.Kind,
            Base = StateToDto(conflict.Base),
            Ours = StateToDto(conflict.Ours),
            Theirs = StateToDto(conflict.Theirs),
        };
    }

    private static ConflictStateDto? StateToDto(object? state)
    {
        if (state == null) return null;
        if (state is ObjectState objectState)
            return new ConflictStateDto { Layer = objectState.Layer, Blob = objectState.Blob };
        if (state is LayerInfo layerInfo)
        {
            var props = new JObject
            {
                ["color"] = layerInfo.Props.Color,
                ["linetype"] = layerInfo.Props.Linetype,
                ["lineweight"] = layerInfo.Props.Lineweight,
            };
            if (layerInfo.Props.Description != null)
                props["description"] = layerInfo.Props.Description;
            return new ConflictStateDto { Name = layerInfo.Name, Props = props };
        }
        throw TreeErrors.BadSchema("trạng thái xung đột không hợp lệ");
    }
}
