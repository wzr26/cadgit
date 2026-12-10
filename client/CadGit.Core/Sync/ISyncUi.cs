using System;
using System.Threading;
using CadGit.Core.Net;

namespace CadGit.Core.Sync;

/// <summary>
/// Giao diện người dùng cho `SyncService` (báo tiến độ, cảnh báo).
/// CLI và plugin mỗi bên cài một bản; `SyncService` không dùng `Console`
/// và không `Environment.Exit` để gọi được từ luồng UI của AutoCAD.
/// </summary>
public interface ISyncUi
{
    IProgress<SyncProgress> Progress { get; }
    void Warn(string message);
}

/// <summary>`ISyncUi` không làm gì (dùng trong test).</summary>
public sealed class NullSyncUi : ISyncUi
{
    public static readonly NullSyncUi Instance = new NullSyncUi();

    public IProgress<SyncProgress> Progress { get; } = new Progress<SyncProgress>(_ => { });

    public void Warn(string message)
    {
    }
}
