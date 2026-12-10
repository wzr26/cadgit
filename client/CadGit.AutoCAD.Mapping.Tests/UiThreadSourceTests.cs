using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Xunit;

namespace CadGit.AutoCAD.Mapping.Tests
{
    /// <summary>
    /// Chống tái phát lỗi luồng (P5-07a): API AutoCAD chỉ được gọi trên luồng
    /// chính. Test đọc mã nguồn plugin, không cần AutoCAD.
    ///
    /// Quy ước:
    /// - `ExecuteInApplicationContext` chỉ nằm trong `UiThread.cs` (nơi duy
    ///   nhất biết cách quay về luồng chính). Gọi nó từ thread pool làm
    ///   AutoCAD phát `Idle` trên luồng nền và sập ribbon.
    /// - Không dùng `TaskScheduler.Default`/`ContinueWith` để gọi thẳng hàm
    ///   dùng API AutoCAD; mọi continuation phải qua `UiThread`.
    /// - Không chờ đồng bộ (`.Result`, `.Wait()`, `GetAwaiter().GetResult()`)
    ///   trong các lớp lệnh; chỉ `AsyncRunner.AwaitLocal` được phép (hàm cục
    ///   bộ, không mạng).
    /// </summary>
    public class UiThreadSourceTests
    {
        [Fact]
        public void ExecuteInApplicationContextChiNamTrongUiThread()
        {
            string pluginDir = Path.Combine(FindRepoRoot(), "client", "CadGit.AutoCAD");
            var offenders = new List<string>();
            foreach (string file in EnumerateSourceFiles(pluginDir))
            {
                string text = File.ReadAllText(file);
                if (!text.Contains(".DocumentManager.ExecuteInApplicationContext", StringComparison.Ordinal)) continue;
                if (!string.Equals(Path.GetFileName(file), "UiThread.cs", StringComparison.Ordinal))
                    offenders.Add(Path.GetFileName(file));
            }

            Assert.True(
                offenders.Count == 0,
                "ExecuteInApplicationContext phai nam trong UiThread.cs, nhung con o: "
                    + string.Join(", ", offenders)
                    + ". Goi tu thread pool lam AutoCAD phat Idle tren luong nen (P5-07a).");
        }

        [Fact]
        public void KhongCoTaskSchedulerDefaultTrongPlugin()
        {
            string pluginDir = Path.Combine(FindRepoRoot(), "client", "CadGit.AutoCAD");
            var offenders = new List<string>();
            foreach (string file in EnumerateSourceFiles(pluginDir))
            {
                if (File.ReadAllText(file).Contains("TaskScheduler.Default", StringComparison.Ordinal))
                    offenders.Add(Path.GetFileName(file));
            }

            Assert.True(
                offenders.Count == 0,
                "Khong duoc dung TaskScheduler.Default trong plugin (P5-07a): " + string.Join(", ", offenders));
        }

        [Fact]
        public void KhongChoDongBoTrongCacLenh()
        {
            string commandsDir = Path.Combine(FindRepoRoot(), "client", "CadGit.AutoCAD", "Commands");
            var offenders = new List<string>();
            foreach (string file in Directory.EnumerateFiles(commandsDir, "*.cs"))
            {
                string text = File.ReadAllText(file);
                if (text.Contains(".Result", StringComparison.Ordinal)
                    || text.Contains(".Wait(", StringComparison.Ordinal)
                    || text.Contains("GetAwaiter().GetResult()", StringComparison.Ordinal))
                {
                    offenders.Add(Path.GetFileName(file));
                }
            }

            Assert.True(
                offenders.Count == 0,
                "Khong duoc cho dong bo trong Commands (P5-07a): " + string.Join(", ", offenders));
        }

        [Fact]
        public void AsyncRunnerQuayVeLuongChinhBangUiThread()
        {
            string pluginDir = Path.Combine(FindRepoRoot(), "client", "CadGit.AutoCAD");
            string asyncRunner = File.ReadAllText(Path.Combine(pluginDir, "AsyncRunner.cs"));
            string uiThreadPath = Path.Combine(pluginDir, "UiThread.cs");

            Assert.True(File.Exists(uiThreadPath), "Thieu UiThread.cs (co che quay ve luong chinh).");
            string uiThread = File.ReadAllText(uiThreadPath);
            Assert.Contains("BeginInvoke", uiThread);
            Assert.Contains("AssertOnUiThread", uiThread);
            Assert.Contains("UiThread.", asyncRunner);
            Assert.DoesNotContain("window.Invoke", asyncRunner);
        }

        private static IEnumerable<string> EnumerateSourceFiles(string pluginDir)
        {
            foreach (string file in Directory.EnumerateFiles(pluginDir, "*.cs", SearchOption.AllDirectories))
            {
                string relative = file.Substring(pluginDir.Length).Replace('\\', '/');
                if (relative.Contains("/bin/") || relative.Contains("/obj/")) continue;
                yield return file;
            }
        }

        private static string FindRepoRoot()
        {
            var dir = new DirectoryInfo(AppContext.BaseDirectory);
            while (dir != null)
            {
                if (File.Exists(Path.Combine(dir.FullName, "client", "CadGit.AutoCAD", "PluginApp.cs")))
                    return dir.FullName;
                dir = dir.Parent;
            }
            throw new DirectoryNotFoundException(
                "Khong tim thay thu muc goc repo tu " + AppContext.BaseDirectory);
        }
    }
}
