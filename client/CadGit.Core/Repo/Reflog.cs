using System;
using System.Collections.Generic;
using System.IO;

namespace CadGit.Core.Repo;

/// <summary>Một dòng reflog: thời gian, hash cũ, hash mới, ghi chú.</summary>
public sealed class ReflogEntry
{
    public string Time { get; }
    public string OldHash { get; }
    public string NewHash { get; }
    public string Note { get; }

    public ReflogEntry(string time, string oldHash, string newHash, string note)
    {
        Time = time;
        OldHash = oldHash;
        NewHash = newHash;
        Note = note;
    }
}

/// <summary>
/// Reflog (`logs/HEAD`): ghi lại mọi lần HEAD đổi. Mỗi dòng:
/// `<time> <old> <new> <note>` (time UTC không dấu cách, hash 64 hex hoặc
/// 64 ký tự `0` khi chưa có, note là phần còn lại của dòng).
/// </summary>
public static class Reflog
{
    /// <summary>Hash rỗng: dùng cho old/new khi chưa có commit.</summary>
    public const string ZeroHash = "0000000000000000000000000000000000000000000000000000000000000000";

    /// <summary>Thời gian hiện tại theo UTC, đúng dạng format.md §8 (không phần thập phân).</summary>
    public static string NowUtc()
    {
        return DateTime.UtcNow.ToString("yyyy-MM-ddTHH:mm:ssZ",
            System.Globalization.CultureInfo.InvariantCulture);
    }

    public static void Append(string logPath, string oldHash, string newHash, string note)
    {
        var directory = Path.GetDirectoryName(logPath);
        if (!string.IsNullOrEmpty(directory))
            Directory.CreateDirectory(directory);
        var line = NowUtc() + " " + oldHash + " " + newHash + " " + (note ?? string.Empty) + "\n";
        lock (AppendGate)
        {
            File.AppendAllText(logPath, line);
        }
    }

    private static readonly object AppendGate = new object();

    public static List<ReflogEntry> Read(string logPath)
    {
        var result = new List<ReflogEntry>();
        if (!File.Exists(logPath)) return result;
        foreach (var raw in File.ReadAllLines(logPath))
        {
            var line = raw.TrimEnd('\r', '\n');
            if (line.Length == 0) continue;
            var first = line.IndexOf(' ');
            if (first < 0) throw BadLine(line);
            var second = line.IndexOf(' ', first + 1);
            if (second < 0) throw BadLine(line);
            var third = line.IndexOf(' ', second + 1);
            var time = line.Substring(0, first);
            var oldHash = line.Substring(first + 1, second - first - 1);
            string newHash;
            string note;
            if (third < 0)
            {
                newHash = line.Substring(second + 1);
                note = string.Empty;
            }
            else
            {
                newHash = line.Substring(second + 1, third - second - 1);
                note = line.Substring(third + 1);
            }
            result.Add(new ReflogEntry(time, oldHash, newHash, note));
        }
        return result;
    }

    private static CoreException BadLine(string line)
    {
        return TreeErrors.InvalidSnapshot("dòng reflog không hợp lệ",
            new Dictionary<string, object?> { ["line"] = line });
    }
}
