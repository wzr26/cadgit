using System;
using System.IO;
using System.Text.Json;

namespace CadGit.Core.Tests;

/// <summary>Tìm thư mục spec/vectors bằng cách đi ngược thư mục cha.</summary>
public static class VectorLoader
{
    public static string FindVectorsRoot()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir != null)
        {
            var candidate = Path.Combine(dir.FullName, "spec", "vectors");
            if (Directory.Exists(candidate)) return candidate;
            dir = dir.Parent;
        }
        // Fallback: đi từ thư mục làm việc.
        dir = new DirectoryInfo(Directory.GetCurrentDirectory());
        while (dir != null)
        {
            var candidate = Path.Combine(dir.FullName, "spec", "vectors");
            if (Directory.Exists(candidate)) return candidate;
            dir = dir.Parent;
        }
        throw new DirectoryNotFoundException("Khong tim thay spec/vectors");
    }
}
