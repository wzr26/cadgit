using System;
using System.IO;
using Xunit;

namespace CadGit.Core.Tests.Wt;

/// <summary>CadGit.Core không phụ thuộc AutoCAD/WinForms (AGENTS.md §8, task P2-04).</summary>
public class NoDependencyTests
{
    [Fact]
    public void Core_KhongThamChieu_AutoCAD_WinForms()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir != null)
        {
            var candidate = Path.Combine(dir.FullName, "client", "CadGit.Core");
            if (Directory.Exists(candidate))
            {
                foreach (var file in Directory.GetFiles(candidate, "*.cs", SearchOption.AllDirectories))
                {
                    var text = File.ReadAllText(file);
                    Assert.DoesNotContain("Autodesk", text);
                    Assert.DoesNotContain("System.Windows", text);
                    Assert.DoesNotContain("WinForms", text);
                    Assert.DoesNotContain("netDxf", text);
                }
                var csproj = File.ReadAllText(Path.Combine(candidate, "CadGit.Core.csproj"));
                Assert.DoesNotContain("Autodesk", csproj);
                Assert.DoesNotContain("WinForms", csproj);
                Assert.DoesNotContain("netDxf", csproj);
                return;
            }
            dir = dir.Parent;
        }
        throw new DirectoryNotFoundException("Khong tim thay client/CadGit.Core");
    }
}
