using System;
using System.IO;
using System.Threading;

namespace CadGit.Core.Repo;

/// <summary>Ghi tệp nguyên tử: ghi file tạm cùng thư mục rồi đổi tên.
/// Mọi tệp trong kho đều ghi bằng cách này (không có tệp nào ghi trực tiếp).</summary>
internal static class AtomicFile
{
    private const int MaxAttempts = 3;
    private const int RetryDelayMs = 20;

    /// <summary>Ghi đè (hoặc tạo mới) một tệp: file tạm + đổi tên nguyên tử.</summary>
    public static void WriteAllText(string path, string content)
    {
        var directory = Path.GetDirectoryName(path);
        if (!string.IsNullOrEmpty(directory))
            Directory.CreateDirectory(directory);
        var temp = path + ".tmp-" + Guid.NewGuid().ToString("N");
        File.WriteAllText(temp, content);
        try
        {
            MoveOver(temp, path);
        }
        catch
        {
            TryDelete(temp);
            throw;
        }
    }

    private static void MoveOver(string temp, string path)
    {
        IOException? last = null;
        for (int attempt = 0; attempt < MaxAttempts; attempt++)
        {
            try
            {
                // Windows: đổi tên đè tệp đang mở có thể thất bại — thử lại ngắn.
                if (File.Exists(path))
                    File.Replace(temp, path, null);
                else
                    File.Move(temp, path);
                return;
            }
            catch (IOException ex)
            {
                last = ex;
                Thread.Sleep(RetryDelayMs);
            }
        }
        throw last!;
    }

    public static string ReadAllText(string path)
    {
        return File.ReadAllText(path);
    }

    private static void TryDelete(string path)
    {
        try
        {
            if (File.Exists(path)) File.Delete(path);
        }
        catch (IOException)
        {
            // File tạm sót lại vô hại (P2-06/CLI có thể dọn sau).
        }
    }
}

/// <summary>
/// Khóa ghi của kho: hai tiến trình (hoặc hai luồng) không ghi cùng lúc.
/// Mutex đặt tên theo mã băm đường dẫn kho nên hai `LocalRepo` trên cùng thư
/// mục dùng chung một khóa. Giữ khóa trong suốt một thao tác ghi (kể cả cặp
/// đọc–ghi như cập nhật ref) để không xen kẽ.
/// </summary>
public sealed class RepoLock : IDisposable
{
    private readonly Mutex _mutex;
    private bool _disposed;

    private RepoLock(Mutex mutex)
    {
        _mutex = mutex;
    }

    /// <summary>Giữ khóa ghi của kho; hết timeout thì ném `sync_mismatch`.</summary>
    public static RepoLock Acquire(string repoDir, TimeSpan timeout)
    {
        var name = MutexName(repoDir);
        var mutex = new Mutex(false, name);
        bool taken = false;
        try
        {
            taken = mutex.WaitOne(timeout);
        }
        catch (AbandonedMutexException)
        {
            // Tiến trình giữ khóa chết giữa chừng: khóa đã thuộc về ta.
            taken = true;
        }
        if (!taken)
        {
            mutex.Dispose();
            throw new CoreException(CoreErrorCode.SyncMismatch, "kho đang được ghi bởi tiến trình khác");
        }
        return new RepoLock(mutex);
    }

    /// <summary>Tên mutex chỉ gồm hex nên hợp lệ trên mọi đường dẫn, kể cả dấu cách và tiếng Việt.</summary>
    internal static string MutexName(string repoDir)
    {
        var full = Path.GetFullPath(repoDir);
        using var sha = System.Security.Cryptography.SHA256.Create();
        var bytes = System.Text.Encoding.UTF8.GetBytes(full);
        var hash = sha.ComputeHash(bytes);
        var sb = new System.Text.StringBuilder("Local\\CadGit_");
        foreach (var b in hash) sb.Append(b.ToString("x2"));
        return sb.ToString();
    }

    public void Dispose()
    {
        if (_disposed) return;
        _disposed = true;
        try
        {
            _mutex.ReleaseMutex();
        }
        catch (ApplicationException)
        {
            // Không giữ khóa (đã timeout ở lần acquire lỗi) — bỏ qua.
        }
        _mutex.Dispose();
    }
}
