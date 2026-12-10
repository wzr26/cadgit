using System;
using System.Collections.Generic;

namespace CadGit.Core;

/// <summary>
/// Mã lỗi ổn định của CadGit.Core (khớp với spec/protocol.md §10).
/// </summary>
public static class CoreErrorCode
{
    public const string NotCanonical = "not_canonical";
    public const string BadSchema = "bad_schema";
    public const string BadHashFormat = "bad_hash_format";
    public const string HashMismatch = "hash_mismatch";
    public const string NumberOutOfRange = "number_out_of_range";
    public const string EntityTooLarge = "entity_too_large";
    public const string InvalidSnapshot = "invalid_snapshot";
    public const string UnitsMismatch = "units_mismatch";
    public const string BadObject = "bad_object";
    public const string DirtyConflict = "dirty_conflict";
    public const string SyncMismatch = "sync_mismatch";
    public const string LossyWrite = "lossy_write";
}

/// <summary>Lỗi của CadGit.Core, mang mã ổn định và chi tiết.</summary>
public sealed class CoreException : Exception
{
    public string Code { get; }
    public IReadOnlyDictionary<string, object?> Details { get; }

    public CoreException(string code, string message, IReadOnlyDictionary<string, object?>? details = null)
        : base(message)
    {
        Code = code;
        Details = details ?? new Dictionary<string, object?>();
    }
}
