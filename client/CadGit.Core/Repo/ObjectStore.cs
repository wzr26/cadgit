using System.Collections.Generic;
using System.IO;

namespace CadGit.Core.Repo;

/// <summary>
/// Kho object bất biến theo nội dung (docs/plan/plan.md §6.4).
/// Mỗi object một tệp `objects/aa/bbbb….json` (aa = 2 ký tự hash đầu):
/// dòng 1 là `kind`, phần còn lại là `body` (chuỗi JSON chuẩn hóa).
/// </summary>
public sealed class ObjectStore
{
    private readonly string _objectsDir;

    public ObjectStore(string repoDir)
    {
        _objectsDir = Path.Combine(repoDir, "objects");
    }

    private string PathOf(string hash)
    {
        return Path.Combine(_objectsDir, hash.Substring(0, 2), hash.Substring(2) + ".json");
    }

    /// <summary>
    /// Ghi một object: kiểm tra chuẩn hóa, tự tính hash. Ghi trùng không lỗi
    /// (lũy đẳng — bỏ qua nếu tệp đã có).
    /// </summary>
    public string Put(ObjectKind kind, string body)
    {
        // Kiểm tra chuẩn hóa trước khi băm (mọi kind đều là JSON chuẩn hóa).
        CanonicalJson.ParseCanonical(body);
        var hash = ObjectHash.Hash(kind, body);
        var path = PathOf(hash);
        if (File.Exists(path)) return hash;
        var kindName = kind.ToString().ToLowerInvariant();
        AtomicFile.WriteAllText(path, kindName + "\n" + body);
        return hash;
    }

    /// <summary>Đọc một object; thiếu thì `missing_reference`, hỏng thì `hash_mismatch`.</summary>
    public StoredObject Get(string hash)
    {
        if (!Names.HashPattern.IsMatch(hash))
            throw TreeErrors.BadObject("bad_hash_format", "mã băm không hợp lệ",
                new Dictionary<string, object?> { ["hash"] = hash });
        var path = PathOf(hash);
        if (!File.Exists(path))
            throw TreeErrors.MissingObject(hash);
        string content;
        try
        {
            content = File.ReadAllText(path);
        }
        catch (IOException ex)
        {
            throw TreeErrors.BadObject("hash_mismatch", "không đọc được object: " + ex.Message,
                new Dictionary<string, object?> { ["hash"] = hash });
        }
        var newline = content.IndexOf('\n');
        if (newline < 0)
            throw TreeErrors.BadObject("hash_mismatch", "object bi cat cut",
                new Dictionary<string, object?> { ["hash"] = hash });
        var kindName = content.Substring(0, newline);
        var body = content.Substring(newline + 1);
        var kind = ParseKindName(kindName, hash);
        var actual = ObjectHash.Hash(kind, body);
        if (actual != hash)
        {
            throw TreeErrors.BadObject("hash_mismatch", "object bi hong",
                new Dictionary<string, object?> { ["hash"] = hash });
        }
        return new StoredObject(kind, body);
    }

    /// <summary>Object đã có trong kho chưa.</summary>
    public bool Has(string hash)
    {
        if (!Names.HashPattern.IsMatch(hash)) return false;
        return File.Exists(PathOf(hash));
    }

    /// <summary>Liệt kê mọi object trong kho (hash theo thứ tự byte).</summary>
    public List<KeyValuePair<string, ObjectKind>> Enumerate()
    {
        var result = new List<KeyValuePair<string, ObjectKind>>();
        if (!Directory.Exists(_objectsDir)) return result;
        foreach (var file in Directory.EnumerateFiles(_objectsDir, "*.json", SearchOption.AllDirectories))
        {
            var fileName = Path.GetFileNameWithoutExtension(file);
            var dirName = Path.GetFileName(Path.GetDirectoryName(file));
            if (dirName == null || dirName.Length != 2 || fileName.Length != 62) continue;
            var hash = dirName + fileName;
            if (!Names.HashPattern.IsMatch(hash)) continue;
            var firstLine = ReadFirstLine(file);
            if (firstLine == null) continue;
            ObjectKind kind;
            try
            {
                kind = ParseKindName(firstLine, hash);
            }
            catch (CoreException)
            {
                continue;
            }
            result.Add(new KeyValuePair<string, ObjectKind>(hash, kind));
        }
        result.Sort((a, b) => Names.CompareCodePoints(a.Key, b.Key));
        return result;
    }

    private static string? ReadFirstLine(string path)
    {
        try
        {
            using var reader = new StreamReader(path);
            return reader.ReadLine();
        }
        catch (IOException)
        {
            return null;
        }
    }

    private static ObjectKind ParseKindName(string kindName, string hash)
    {
        switch (kindName)
        {
            case "blob": return ObjectKind.Blob;
            case "tree": return ObjectKind.Tree;
            case "commit": return ObjectKind.Commit;
            default:
                throw TreeErrors.BadSchema("kind không hợp lệ: " + kindName);
        }
    }
}
