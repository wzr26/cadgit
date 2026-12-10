using System.Collections.Generic;
using System.IO;
using System.Text.RegularExpressions;

namespace CadGit.Core.Repo;

/// <summary>Kết quả đọc HEAD: trỏ nhánh hay tách rời (detached).</summary>
public sealed class HeadState
{
    /// <summary>Null khi nhánh chưa có commit nào (unborn).</summary>
    public string? Hash { get; }

    /// <summary>Tên nhánh khi HEAD trỏ nhánh, null khi detached.</summary>
    public string? Branch { get; }

    public HeadState(string? hash, string? branch)
    {
        Hash = hash;
        Branch = branch;
    }
}

/// <summary>
/// Ref của kho (spec/protocol.md §1, plan §6.3): HEAD, `refs/heads/*`,
/// `refs/remotes/origin/*` và reflog `logs/HEAD`.
///
/// HEAD là `ref: refs/heads/main` hoặc hash trần (detached).
/// </summary>
public sealed class RefStore
{
    private static readonly Regex BranchPattern =
        new Regex("^[A-Za-z0-9][A-Za-z0-9._/-]{0,98}[A-Za-z0-9_]$", RegexOptions.Compiled);

    private static readonly Regex SingleCharPattern =
        new Regex("^[A-Za-z0-9]$", RegexOptions.Compiled);

    private readonly string _repoDir;
    private readonly string _logsDir;

    public RefStore(string repoDir)
    {
        _repoDir = repoDir;
        _logsDir = Path.Combine(repoDir, "logs");
    }

    /// <summary>Tên nhánh hợp lệ (spec/protocol.md §1).</summary>
    public static bool IsValidBranchName(string name)
    {
        if (SingleCharPattern.IsMatch(name)) return true;
        if (!BranchPattern.IsMatch(name)) return false;
        if (name.Contains("//")) return false;
        if (name.Contains("..")) return false;
        if (name.EndsWith(".lock")) return false;
        return true;
    }

    private string HeadPath => Path.Combine(_repoDir, "HEAD");
    private string BranchPath(string name) => Path.Combine(_repoDir, "refs", "heads", name.Replace('/', Path.DirectorySeparatorChar));
    private string RemotePath(string name) => Path.Combine(_repoDir, "refs", "remotes", "origin", name.Replace('/', Path.DirectorySeparatorChar));

    private static string ReadHashFile(string path)
    {
        var content = AtomicFile.ReadAllText(path).Trim();
        if (!Names.HashPattern.IsMatch(content))
            throw TreeErrors.BadSchema("ref không trỏ tới commit hợp lệ: " + path);
        return content;
    }

    /// <summary>Đọc HEAD: hash đang trỏ tới (null khi nhánh chưa có commit) + tên nhánh.</summary>
    public HeadState ReadHead()
    {
        if (!File.Exists(HeadPath))
            throw TreeErrors.InvalidSnapshot("thieu HEAD");
        var content = AtomicFile.ReadAllText(HeadPath).Trim();
        if (content.StartsWith("ref: "))
        {
            var target = content.Substring("ref: ".Length).Trim();
            if (!target.StartsWith("refs/heads/"))
                throw TreeErrors.BadSchema("HEAD tro toi ref la: " + target);
            var branch = target.Substring("refs/heads/".Length);
            if (!IsValidBranchName(branch))
                throw TreeErrors.BadSchema("tên nhánh trong HEAD không hợp lệ: " + branch);
            var path = BranchPath(branch);
            if (!File.Exists(path)) return new HeadState(null, branch);
            return new HeadState(ReadHashFile(path), branch);
        }
        if (!Names.HashPattern.IsMatch(content))
            throw TreeErrors.BadSchema("HEAD không hợp lệ");
        return new HeadState(content, null);
    }

    /// <summary>HEAD trỏ sang nhánh (ghi reflog). Từ chối tên nhánh không hợp lệ.</summary>
    public void SetHeadToBranch(string branch, string note)
    {
        RequireValidBranch(branch);
        var before = ReadHead().Hash ?? Reflog.ZeroHash;
        AtomicFile.WriteAllText(HeadPath, "ref: refs/heads/" + branch + "\n");
        var after = ReadHead().Hash ?? Reflog.ZeroHash;
        Reflog.Append(Path.Combine(_logsDir, "HEAD"), before, after, note);
    }

    /// <summary>HEAD tách rời tại một commit (ghi reflog).</summary>
    public void SetHeadDetached(string hash, string note)
    {
        RequireHash(hash);
        var before = ReadHead().Hash ?? Reflog.ZeroHash;
        AtomicFile.WriteAllText(HeadPath, hash + "\n");
        Reflog.Append(Path.Combine(_logsDir, "HEAD"), before, hash, note);
    }

    /// <summary>Đọc một nhánh (null khi chưa có).</summary>
    public string? ReadBranch(string name)
    {
        RequireValidBranch(name);
        var path = BranchPath(name);
        if (!File.Exists(path)) return null;
        return ReadHashFile(path);
    }

    /// <summary>Ghi một nhánh (ghi reflog khi là nhánh đang checkout).</summary>
    public void WriteBranch(string name, string hash, string note)
    {
        RequireValidBranch(name);
        RequireHash(hash);
        var path = BranchPath(name);
        var before = File.Exists(path) ? ReadHashFile(path) : Reflog.ZeroHash;
        AtomicFile.WriteAllText(path, hash + "\n");
        var head = ReadHead();
        if (head.Branch == name)
            Reflog.Append(Path.Combine(_logsDir, "HEAD"), before, hash, note);
    }

    /// <summary>Xóa một nhánh; không xóa được nhánh đang checkout.</summary>
    public void DeleteBranch(string name)
    {
        RequireValidBranch(name);
        var head = ReadHead();
        if (head.Branch == name)
            throw TreeErrors.InvalidSnapshot("không xóa được nhánh đang checkout: " + name);
        var path = BranchPath(name);
        if (!File.Exists(path))
            throw TreeErrors.InvalidSnapshot("nhánh không tồn tại: " + name,
                new Dictionary<string, object?> { ["branch"] = name });
        File.Delete(path);
    }

    /// <summary>Liệt kê các nhánh (sắp theo byte).</summary>
    public List<string> ListBranches()
    {
        return ListUnder(Path.Combine(_repoDir, "refs", "heads"));
    }

    /// <summary>Đọc ref remote `refs/remotes/origin/*` (null khi chưa có).</summary>
    public string? ReadRemote(string name)
    {
        RequireValidBranch(name);
        var path = RemotePath(name);
        if (!File.Exists(path)) return null;
        return ReadHashFile(path);
    }

    /// <summary>Ghi ref remote (cập nhật khi fetch/pull).</summary>
    public void WriteRemote(string name, string hash)
    {
        RequireValidBranch(name);
        RequireHash(hash);
        AtomicFile.WriteAllText(RemotePath(name), hash + "\n");
    }

    /// <summary>Liệt kê các nhánh remote đã fetch (sắp theo byte).</summary>
    public List<string> ListRemotes()
    {
        return ListUnder(Path.Combine(_repoDir, "refs", "remotes", "origin"));
    }

    private static List<string> ListUnder(string directory)
    {
        var result = new List<string>();
        if (!Directory.Exists(directory)) return result;
        foreach (var file in Directory.EnumerateFiles(directory, "*", SearchOption.AllDirectories))
        {
            var relative = file.Substring(directory.Length).TrimStart(Path.DirectorySeparatorChar);
            var name = relative.Replace(Path.DirectorySeparatorChar, '/');
            if (name.EndsWith(".lock")) continue;
            if (IsValidBranchName(name)) result.Add(name);
        }
        result.Sort(Names.CompareCodePoints);
        return result;
    }

    private static void RequireValidBranch(string name)
    {
        if (!IsValidBranchName(name))
            throw TreeErrors.BadSchema("tên nhánh không hợp lệ: " + name);
    }

    private static void RequireHash(string hash)
    {
        if (!Names.HashPattern.IsMatch(hash))
            throw TreeErrors.BadSchema("mã băm commit không hợp lệ");
    }
}
