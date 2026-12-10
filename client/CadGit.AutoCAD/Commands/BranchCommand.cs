using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Windows.Forms;
using Autodesk.AutoCAD.ApplicationServices;
using Autodesk.AutoCAD.Runtime;
using CadGit.AutoCAD.Wt;
using CadGit.Core.Repo;
using CadGit.Core.Sync;
using AcApp = Autodesk.AutoCAD.ApplicationServices.Application;

namespace CadGit.AutoCAD.Commands
{
    /// <summary>
    /// `CG_BRANCH`: tạo, liệt kê (kèm nhánh hiện tại), xóa nhánh cục bộ và
    /// remote (remote xóa qua CAS `UpdateRef` với new=null). Tạo nhánh cục bộ
    /// thuần túy; xóa remote đi mạng qua runner.
    /// </summary>
    public class BranchCommand
    {
        [CommandMethod("CG_BRANCH")]
        public void Branch()
        {
            var doc = AcApp.DocumentManager.MdiActiveDocument;
            if (doc == null) return;
            var ed = doc.Editor;
            try
            {
                string? repoDir = FetchPushCommands.RequireRepo(doc);
                if (repoDir == null) return;
                var repo = LocalRepo.Open(repoDir);
                using (var dialog = new BranchDialog(repo))
                {
                    if (AcApp.ShowModalDialog(dialog) != DialogResult.OK) return;
                    if (dialog.DeleteLocal != null)
                    {
                        if (dialog.DeleteLocal == repo.Refs.ReadHead().Branch)
                        {
                            ed.WriteMessage("\nKhông xóa nhánh đang đứng. Hãy CG_SWITCH sang nhánh khác trước.\n");
                            return;
                        }
                        repo.Refs.DeleteBranch(dialog.DeleteLocal);
                        ed.WriteMessage("\nĐã xóa nhánh cục bộ " + dialog.DeleteLocal + ".\n");
                        CadGitLog.Info("CG_BRANCH delete: " + dialog.DeleteLocal);
                    }
                    else if (dialog.DeleteRemote != null)
                    {
                        DeleteRemote(doc, repo, dialog.DeleteRemote);
                    }
                    else if (dialog.CreateName != null)
                    {
                        if (!RefStore.IsValidBranchName(dialog.CreateName))
                        {
                            ed.WriteMessage("\nTên nhánh không hợp lệ.\n");
                            return;
                        }
                        var service = new SyncService(null!, NullSyncUi.Instance);
                        string head = AsyncRunner.AwaitLocal(service.BranchAsync(repo, dialog.CreateName, default(System.Threading.CancellationToken)));
                        ed.WriteMessage("\nĐã tạo nhánh " + dialog.CreateName + " ở " + head.Substring(0, 8) + ".\n");
                        CadGitLog.Info("CG_BRANCH create: " + dialog.CreateName);
                    }
                }
            }
            catch (System.Exception ex)
            {
                ed.WriteMessage("\nLỗi: " + ex.Message + "\n");
                CadGitLog.Error("CG_BRANCH: " + ex.GetType().Name + ": " + ex.Message);
            }
        }

        private static void DeleteRemote(Document doc, LocalRepo repo, string branch)
        {
            var settings = PluginSettings.Load();
            string token = CredentialStore.LoadToken() ?? string.Empty;
            AsyncRunner.RunWithToken<string?>(
                doc,
                "cadgit - Xóa nhánh remote",
                settings.ServerUrl,
                token,
                async (client, ct, progress) =>
                {
                    var remote = repo.Config.Remote;
                    if (remote == null) throw new CadGit.Core.CoreException(CadGit.Core.CoreErrorCode.InvalidSnapshot, "kho chưa gắn remote");
                    var refs = await client.GetRefsAsync(remote.Owner, remote.Repo, ct).ConfigureAwait(false);
                    string? current = null;
                    foreach (var r in refs.Refs)
                    {
                        if (r.Name == "refs/heads/" + branch) current = r.Commit;
                    }
                    if (current == null)
                        throw new CadGit.Core.CoreException(CadGit.Core.CoreErrorCode.InvalidSnapshot, "remote không có nhánh " + branch);
                    await client.UpdateRefAsync(remote.Owner, remote.Repo, "refs/heads/" + branch, current, null, ct).ConfigureAwait(false);
                    return current;
                },
                _ => "Đã xóa nhánh remote " + branch + ".",
                apply: null,
                clearTokenOn401: false,
                describeError: FetchPushCommands.FriendlyError);
        }

        private sealed class BranchDialog : Form
        {
            private readonly TextBox _nameBox;
            public string? CreateName { get; private set; }
            public string? DeleteLocal { get; private set; }
            public string? DeleteRemote { get; private set; }

            public BranchDialog(LocalRepo repo)
            {
                Text = "cadgit - Nhánh";
                FormBorderStyle = FormBorderStyle.FixedDialog;
                StartPosition = FormStartPosition.CenterScreen;
                ClientSize = new Size(460, 380);
                MaximizeBox = false;
                MinimizeBox = false;
                ShowInTaskbar = false;
                Font = new Font("Segoe UI", 9f);
                AutoScaleDimensions = new SizeF(96f, 96f);
                AutoScaleMode = AutoScaleMode.Dpi;

                string current = repo.Refs.ReadHead().Branch ?? "(không ở nhánh nào)";
                var currentLabel = new Label { Text = "Đang ở: " + current, Location = new Point(16, 12), Size = new Size(428, 20) };
                var listLabel = new Label { Text = "Nhánh cục bộ:", Location = new Point(16, 36), Size = new Size(428, 20) };
                var listBox = new ListBox { Location = new Point(16, 60), Size = new Size(428, 120) };
                foreach (var name in repo.Refs.ListBranches())
                    listBox.Items.Add(name + (name == current ? " (hiện tại)" : string.Empty));
                if (listBox.Items.Count > 0) listBox.SelectedIndex = 0;

                var nameLabel = new Label { Text = "Tên nhánh mới:", Location = new Point(16, 188), Size = new Size(428, 20) };
                _nameBox = new TextBox { Location = new Point(16, 212), Size = new Size(428, 24) };
                var createButton = new Button { Text = "Tạo nhánh", DialogResult = DialogResult.OK, Location = new Point(16, 244), Size = new Size(130, 28) };
                var deleteButton = new Button { Text = "Xóa cục bộ", Location = new Point(154, 244), Size = new Size(130, 28) };
                var deleteRemoteButton = new Button { Text = "Xóa remote", Location = new Point(292, 244), Size = new Size(130, 28) };
                var closeButton = new Button { Text = "Đóng", DialogResult = DialogResult.Cancel, Location = new Point(348, 300), Size = new Size(96, 28) };
                createButton.Click += (s, e) =>
                {
                    if (string.IsNullOrWhiteSpace(_nameBox.Text))
                    {
                        _nameBox.Text = string.Empty;
                        DialogResult = DialogResult.None;
                        return;
                    }
                    CreateName = _nameBox.Text.Trim();
                };
                deleteButton.Click += (s, e) =>
                {
                    if (listBox.SelectedItem == null) { DialogResult = DialogResult.None; return; }
                    DeleteLocal = CleanName(listBox.SelectedItem.ToString() ?? string.Empty);
                    DialogResult = DialogResult.OK;
                };
                deleteRemoteButton.Click += (s, e) =>
                {
                    if (listBox.SelectedItem == null) { DialogResult = DialogResult.None; return; }
                    DeleteRemote = CleanName(listBox.SelectedItem.ToString() ?? string.Empty);
                    DialogResult = DialogResult.OK;
                };

                Controls.Add(currentLabel);
                Controls.Add(listLabel);
                Controls.Add(listBox);
                Controls.Add(nameLabel);
                Controls.Add(_nameBox);
                Controls.Add(createButton);
                Controls.Add(deleteButton);
                Controls.Add(deleteRemoteButton);
                Controls.Add(closeButton);
                AcceptButton = createButton;
                CancelButton = closeButton;
            }

            private static string CleanName(string text) =>
                text.EndsWith(" (hiện tại)", StringComparison.Ordinal) ? text.Substring(0, text.Length - 11) : text;
        }
    }
}
