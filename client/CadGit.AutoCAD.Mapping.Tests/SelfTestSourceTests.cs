using System;
using System.IO;
using Xunit;

namespace CadGit.AutoCAD.Mapping.Tests
{
    /// <summary>
    /// Chống tái phát cho P5-08: `CG_SELFTEST` phải được đăng ký như mọi lệnh
    /// khác, và bộ dò `Diagnostics` chỉ được ghi nhận — không được đánh dấu
    /// Handled cho ngoại lệ của AutoCAD.
    /// </summary>
    public class SelfTestSourceTests
    {
        [Fact]
        public void CgSelfTestDuocDangKy()
        {
            string pluginDir = Path.Combine(FindRepoRoot(), "client", "CadGit.AutoCAD");
            string app = File.ReadAllText(Path.Combine(pluginDir, "PluginApp.cs"));
            string command = File.ReadAllText(
                Path.Combine(pluginDir, "Commands", "SelfTestCommand.cs"));

            Assert.Contains(
                "[assembly: CommandClass(typeof(CadGit.AutoCAD.Commands.SelfTestCommand))]", app);
            Assert.Contains("[CommandMethod(\"CG_SELFTEST\")]", command);
            Assert.Contains("CADGIT_SELFTEST", command);
        }

        [Fact]
        public void CgSelfTestKhongDungSaveAs()
        {
            // P5-08a: SAVEAS từ dòng lệnh kẹt ở câu hỏi phiên bản file. Bài thử
            // mở sẵn DWG do smoke-autocad.ps1 tạo, không gọi SAVEAS.
            string pluginDir = Path.Combine(FindRepoRoot(), "client", "CadGit.AutoCAD");
            string command = File.ReadAllText(
                Path.Combine(pluginDir, "Commands", "SelfTestCommand.cs"));

            Assert.DoesNotContain("SAVEAS", command);
            Assert.Contains("EnsureExpectedDrawingOpenAsync", command);
        }

        [Fact]
        public void DiagnosticsBatDuBonLoaiVaKhongNuot()
        {
            string pluginDir = Path.Combine(FindRepoRoot(), "client", "CadGit.AutoCAD");
            string text = File.ReadAllText(Path.Combine(pluginDir, "Diagnostics.cs"));

            Assert.Contains("AcApp.Idle +=", text);
            Assert.Contains("AppDomain.CurrentDomain.UnhandledException +=", text);
            Assert.Contains("System.Windows.Forms.Application.ThreadException +=", text);
            Assert.Contains("Dispatcher.CurrentDispatcher.UnhandledException +=", text);
            Assert.Contains("UiThread.IsOnUiThread", text);
            Assert.Contains("wrong thread: Idle", text);
            Assert.Contains("unhandled:", text);
            // Chỉ ghi nhận: không được đánh dấu Handled cho ngoại lệ.
            Assert.DoesNotContain("Handled =", text);
        }

        [Fact]
        public void PluginAppBatDiagnosticsSauUiThread()
        {
            string pluginDir = Path.Combine(FindRepoRoot(), "client", "CadGit.AutoCAD");
            string app = File.ReadAllText(Path.Combine(pluginDir, "PluginApp.cs"));

            int ui = app.IndexOf("UiThread.Initialize();", StringComparison.Ordinal);
            int diag = app.IndexOf("Diagnostics.Initialize();", StringComparison.Ordinal);
            Assert.True(ui >= 0, "PluginApp.Initialize phai goi UiThread.Initialize().");
            Assert.True(diag > ui,
                "PluginApp.Initialize phai goi Diagnostics.Initialize() SAU UiThread.Initialize().");
        }

        [Fact]
        public void AsyncRunnerDongCuaSoTrongTryRieng()
        {
            string pluginDir = Path.Combine(FindRepoRoot(), "client", "CadGit.AutoCAD");
            string text = File.ReadAllText(Path.Combine(pluginDir, "AsyncRunner.cs"));

            Assert.Contains("window.Close()", text);
            Assert.Contains("closing progress window failed", text);
            Assert.Contains("finally", text);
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
