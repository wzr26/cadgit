using System;
using System.Security.Cryptography;
using System.Text;

namespace CadGit.Core;

/// <summary>Loại object trong kho.</summary>
public enum ObjectKind
{
    Blob,
    Tree,
    Commit,
}

/// <summary>Mã băm object (spec/format.md §5).</summary>
public static class ObjectHash
{
    /// <summary>Tiền tố của mã băm theo loại object.</summary>
    public static string HashPrefix(ObjectKind kind)
    {
        var name = kind.ToString().ToLowerInvariant();
        return $"cadgit/{name}/v1\n";
    }

    /// <summary>Tính mã băm SHA-256 của một object.</summary>
    public static string Hash(ObjectKind kind, string body)
    {
        using var sha = SHA256.Create();
        var prefixBytes = Encoding.UTF8.GetBytes(HashPrefix(kind));
        var bodyBytes = Encoding.UTF8.GetBytes(body);
        sha.TransformBlock(prefixBytes, 0, prefixBytes.Length, null, 0);
        sha.TransformFinalBlock(bodyBytes, 0, bodyBytes.Length);
        var hash = sha.Hash!;
        var sb = new StringBuilder(hash.Length * 2);
        foreach (var b in hash) sb.Append(b.ToString("x2"));
        return sb.ToString();
    }
}
