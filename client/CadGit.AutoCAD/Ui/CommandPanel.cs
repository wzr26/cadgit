using System;
using System.Drawing;
using System.Windows.Forms;
using Autodesk.AutoCAD.ApplicationServices;
using Autodesk.AutoCAD.Runtime;
using Autodesk.AutoCAD.Windows;
using AcApp = Autodesk.AutoCAD.ApplicationServices.Application;

namespace CadGit.AutoCAD.Ui
{
    /// <summary>
    /// Bảng lệnh cadgit (`CG_PANEL`, palette không modal): gom toàn bộ lệnh
    /// `CG_*` theo nhóm, không phụ thuộc thư viện ngoài. Nút bấm gửi lệnh
    /// vào dòng lệnh (`SendStringToExecute`).
    /// </summary>
    public sealed class CommandPanel : IDisposable
    {
        private readonly PaletteSet _paletteSet;
        private bool _disposed;

        public CommandPanel()
        {
            _paletteSet = new PaletteSet("cadgit");
            _paletteSet.Add("Lệnh", new CommandView());
        }

        public void Show()
        {
            if (_disposed) return;
            _paletteSet.Visible = true;
            _paletteSet.Activate(0);
        }

        public void Dispose()
        {
            if (_disposed) return;
            _disposed = true;
            _paletteSet.Dispose();
        }

        private sealed class CommandView : UserControl
        {
            public CommandView()
            {
                Dock = DockStyle.Fill;
                Font = new Font("Segoe UI", 9f);
                var layout = new FlowLayoutPanel
                {
                    Dock = DockStyle.Fill,
                    FlowDirection = FlowDirection.TopDown,
                    WrapContents = false,
                    AutoScroll = true,
                };
                AddGroup(layout, "Kết nối", new[] { "CG_CONFIG", "CG_LOGIN", "CG_LOGOUT" });
                AddGroup(layout, "Kho", new[] { "CG_INIT", "CG_CLONE", "CG_ADD", "CG_STATUS" });
                AddGroup(layout, "Commit", new[] { "CG_COMMIT", "CG_LOG", "CG_DIFF", "CG_BLAME", "CG_REVERT" });
                AddGroup(layout, "Đồng bộ", new[] { "CG_FETCH", "CG_PULL", "CG_PUSH", "CG_RESOLVE" });
                AddGroup(layout, "Nhánh", new[] { "CG_BRANCH", "CG_SWITCH", "CG_MERGE" });
                AddGroup(layout, "Dọn dẹp", new[] { "CG_UNTRACK", "CG_CLEANUP", "CG_PANEL" });
                Controls.Add(layout);
            }

            private static void AddGroup(FlowLayoutPanel layout, string title, string[] commands)
            {
                layout.Controls.Add(new Label { Text = title, Font = new Font("Segoe UI", 9f, FontStyle.Bold), Size = new Size(220, 22) });
                foreach (var command in commands)
                {
                    var button = new Button { Text = command, Size = new Size(220, 28) };
                    button.Click += (s, e) =>
                    {
                        var doc = AcApp.DocumentManager.MdiActiveDocument;
                        if (doc != null) doc.SendStringToExecute("_." + command + " ", true, false, true);
                    };
                    layout.Controls.Add(button);
                }
            }
        }
    }

    public class PanelCommand
    {
        private static CommandPanel? _panel;

        [CommandMethod("CG_PANEL")]
        public void Panel()
        {
            var doc = AcApp.DocumentManager.MdiActiveDocument;
            if (doc == null) return;
            try
            {
                if (_panel == null) _panel = new CommandPanel();
                _panel.Show();
            }
            catch (System.Exception ex)
            {
                doc.Editor.WriteMessage("\nLỗi: " + ex.Message + "\n");
                CadGitLog.Error("CG_PANEL: " + ex.GetType().Name + ": " + ex.Message);
            }
        }
    }
}
