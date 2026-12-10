using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using Xunit;

namespace CadGit.AutoCAD.Mapping.Tests
{
    /// <summary>
    /// Kiểm tra đăng ký lệnh của plugin mà KHÔNG cần AutoCAD: đọc mã nguồn
    /// `client/CadGit.AutoCAD/**/*.cs`, tìm mọi lớp có `[CommandMethod(`, rồi
    /// so với các `[assembly: CommandClass(typeof(...))]`.
    ///
    /// Lý do có test này (P5-07): khi có thuộc tính `CommandClass`, AutoCAD
    /// CHỈ tìm `[CommandMethod]` trong các lớp được liệt kê. Thiếu một dòng
    /// là lệnh đó báo `Unknown command` trên AutoCAD thật, mà test thường
    /// (không có AutoCAD) không bắt được.
    /// </summary>
    public class CommandRegistrationTests
    {
        private static readonly Regex ClassRegex = new Regex(
            @"\bclass\s+([A-Za-z_][A-Za-z0-9_]*)",
            RegexOptions.Compiled);

        private static readonly Regex CommandMethodRegex = new Regex(
            @"\[CommandMethod\(\s*""([^""]+)""",
            RegexOptions.Compiled);

        private static readonly Regex CommandClassRegex = new Regex(
            @"\[assembly:\s*CommandClass\(\s*typeof\(\s*([A-Za-z_][A-Za-z0-9_\.]*)\s*\)\s*\)\]",
            RegexOptions.Compiled);

        [Fact]
        public void MoiLopCoCommandMethod_DeuDuocDangKy()
        {
            string root = FindRepoRoot();
            string pluginDir = Path.Combine(root, "client", "CadGit.AutoCAD");

            var classesWithCommands = new SortedDictionary<string, List<string>>(StringComparer.Ordinal);
            foreach (string file in EnumerateSourceFiles(pluginDir))
            {
                string text = File.ReadAllText(file);
                var classMatches = ClassRegex.Matches(text);
                foreach (Match commandMatch in CommandMethodRegex.Matches(text))
                {
                    string className = string.Empty;
                    foreach (Match classMatch in classMatches)
                    {
                        if (classMatch.Index >= commandMatch.Index) break;
                        className = classMatch.Groups[1].Value;
                    }
                    if (className.Length == 0)
                    {
                        throw new InvalidOperationException(
                            "Co [CommandMethod] nhung khong tim thay lop chua no: " + file);
                    }
                    if (!classesWithCommands.TryGetValue(className, out var commands))
                    {
                        commands = new List<string>();
                        classesWithCommands[className] = commands;
                    }
                    commands.Add(commandMatch.Groups[1].Value);
                }
            }

            Assert.NotEmpty(classesWithCommands);

            string appText = File.ReadAllText(Path.Combine(pluginDir, "PluginApp.cs"));
            var registered = new HashSet<string>(StringComparer.Ordinal);
            foreach (Match match in CommandClassRegex.Matches(appText))
            {
                string fullName = match.Groups[1].Value;
                int dot = fullName.LastIndexOf('.');
                registered.Add(dot < 0 ? fullName : fullName.Substring(dot + 1));
            }

            var missing = classesWithCommands.Keys.Where(name => !registered.Contains(name)).ToList();
            Assert.True(
                missing.Count == 0,
                "Thieu [assembly: CommandClass(typeof(<lop>))] cho: " + string.Join(", ", missing)
                    + ". AutoCAD se bo qua moi [CommandMethod] trong cac lop nay.");
        }

        [Fact]
        public void KhongCoHaiCommandMethodTrungTen()
        {
            string root = FindRepoRoot();
            string pluginDir = Path.Combine(root, "client", "CadGit.AutoCAD");

            var names = new List<(string Name, string File)>();
            foreach (string file in EnumerateSourceFiles(pluginDir))
            {
                foreach (Match match in CommandMethodRegex.Matches(File.ReadAllText(file)))
                    names.Add((match.Groups[1].Value, Path.GetFileName(file)));
            }

            var duplicates = names
                .GroupBy(item => item.Name, StringComparer.Ordinal)
                .Where(group => group.Count() > 1)
                .Select(group => group.Key + " (" + string.Join(", ", group.Select(item => item.File)) + ")")
                .ToList();
            Assert.True(duplicates.Count == 0, "Trung ten [CommandMethod]: " + string.Join("; ", duplicates));
        }

        [Fact]
        public void Du22LenhCgDuocDangKy()
        {
            string root = FindRepoRoot();
            string pluginDir = Path.Combine(root, "client", "CadGit.AutoCAD");

            var names = new List<string>();
            foreach (string file in EnumerateSourceFiles(pluginDir))
            {
                foreach (Match match in CommandMethodRegex.Matches(File.ReadAllText(file)))
                    names.Add(match.Groups[1].Value);
            }

            // 22 lệnh CG_* của plan §4 (không tính CADGIT).
            string[] expected =
            {
                "CG_CONFIG", "CG_LOGIN", "CG_LOGOUT", "CG_INIT", "CG_CLONE", "CG_ADD",
                "CG_UNTRACK", "CG_STATUS", "CG_COMMIT", "CG_LOG", "CG_DIFF", "CG_REVERT",
                "CG_BLAME", "CG_FETCH", "CG_PULL", "CG_PUSH", "CG_RESOLVE", "CG_BRANCH",
                "CG_SWITCH", "CG_MERGE", "CG_CLEANUP", "CG_PANEL",
            };
            foreach (string command in expected)
                Assert.Contains(command, names);
            Assert.Contains("CADGIT", names);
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

        /// <summary>
        /// Tìm thư mục gốc repo bằng cách đi lên từ thư mục chạy test. Trong
        /// container Linux, nguồn được chép sang /work nên vẫn tìm được.
        /// </summary>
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
                "Khong tim thay thu muc goc repo (client/CadGit.AutoCAD/PluginApp.cs) tu " + AppContext.BaseDirectory);
        }
    }
}
