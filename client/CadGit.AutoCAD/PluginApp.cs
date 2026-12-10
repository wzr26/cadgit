using System;
using System.Reflection;
using Autodesk.AutoCAD.ApplicationServices;
using Autodesk.AutoCAD.Runtime;

// Lệnh plugin tiền tố `CG_` (plan §4). Assembly nạp bằng NETLOAD hoặc .bundle.
//
// BẪY (P5-07): khi có ít nhất một `[assembly: CommandClass]`, AutoCAD CHỈ tìm
// `[CommandMethod]` trong các lớp được liệt kê. Thiếu một dòng ở đây thì các
// lệnh trong lớp đó báo `Unknown command` trên AutoCAD thật (test thường
// không bắt được). `CommandRegistrationTests` của
// `CadGit.AutoCAD.Mapping.Tests` đọc mã nguồn và fail nếu thiếu lớp.
[assembly: CommandClass(typeof(CadGit.AutoCAD.PluginCommands))]
[assembly: CommandClass(typeof(CadGit.AutoCAD.Commands.AddCommand))]
[assembly: CommandClass(typeof(CadGit.AutoCAD.Commands.BlameCommand))]
[assembly: CommandClass(typeof(CadGit.AutoCAD.Commands.BranchCommand))]
[assembly: CommandClass(typeof(CadGit.AutoCAD.Commands.CadGitCommand))]
[assembly: CommandClass(typeof(CadGit.AutoCAD.Commands.CloneCommand))]
[assembly: CommandClass(typeof(CadGit.AutoCAD.Commands.CommitCommand))]
[assembly: CommandClass(typeof(CadGit.AutoCAD.Commands.DiffCommand))]
[assembly: CommandClass(typeof(CadGit.AutoCAD.Commands.FetchPushCommands))]
[assembly: CommandClass(typeof(CadGit.AutoCAD.Commands.InitCommand))]
[assembly: CommandClass(typeof(CadGit.AutoCAD.Commands.LogCommand))]
[assembly: CommandClass(typeof(CadGit.AutoCAD.Commands.PullCommand))]
[assembly: CommandClass(typeof(CadGit.AutoCAD.Commands.ResolveCommand))]
[assembly: CommandClass(typeof(CadGit.AutoCAD.Commands.RevertCommand))]
[assembly: CommandClass(typeof(CadGit.AutoCAD.Commands.SelfTestCommand))]
[assembly: CommandClass(typeof(CadGit.AutoCAD.Commands.StatusCommand))]
[assembly: CommandClass(typeof(CadGit.AutoCAD.Commands.SwitchMergeCommands))]
[assembly: CommandClass(typeof(CadGit.AutoCAD.Commands.UntrackCleanupCommands))]
[assembly: CommandClass(typeof(CadGit.AutoCAD.Ui.PanelCommand))]
[assembly: ExtensionApplication(typeof(CadGit.AutoCAD.PluginApp))]

namespace CadGit.AutoCAD
{
    /// <summary>
    /// Điểm vào plugin: chỉ ghi dòng chào + đường dẫn log, không chạm mạng
    /// hay bản vẽ lúc nạp (AutoCAD treo lúc khởi động là lỗi nặng nhất).
    /// </summary>
    public class PluginApp : IExtensionApplication
    {
        public void Initialize()
        {
            var version = Assembly.GetExecutingAssembly().GetName().Version?.ToString() ?? "?";
            // PHẢI chạy trên luồng chính: UiThread giữ handle WinForms để mọi
            // callback từ thread pool quay về đúng luồng AutoCAD (P5-07a).
            UiThread.Initialize();
            // Bộ dò lỗi luồng/ngoại lệ cho smoke test GUI (P5-08).
            Diagnostics.Initialize();
            var doc = Application.DocumentManager.MdiActiveDocument;
            doc?.Editor.WriteMessage($"\ncadgit {version} đã nạp. Log: {CadGitLog.LogDirectory}\n");
            CadGitLog.Info("plugin loaded, version " + version);
            if (doc != null)
            {
                try
                {
                    Wt.SyncGuard.Ensure(doc);
                }
                catch (System.Exception ex)
                {
                    CadGitLog.Warn("SyncGuard init: " + ex.Message);
                }
            }
        }

        public void Terminate()
        {
            CadGitLog.Info("plugin unloaded.");
            UiThread.Shutdown();
        }
    }
}
