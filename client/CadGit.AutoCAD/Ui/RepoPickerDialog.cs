using System;
using System.Collections.Generic;
using System.Drawing;
using System.Windows.Forms;
using CadGit.Core.Net;

namespace CadGit.AutoCAD.Ui
{
    /// <summary>Kết quả chọn repo: nhập tay hoặc chọn trong danh sách.</summary>
    public sealed class RepoChoice
    {
        public string Owner { get; set; } = string.Empty;
        public string Repo { get; set; } = string.Empty;
    }

    /// <summary>
    /// Hộp chọn repo: danh sách repo có quyền Write trở lên + ô nhập tay
    /// `owner/repo`. Mọi quyết định lọc ở đây (không gọi mạng: nhận list sẵn).
    /// </summary>
    public sealed class RepoPickerDialog : Form
    {
        private readonly ListBox _listBox;
        private readonly TextBox _manualBox;
        private readonly Label _errorLabel;

        public RepoChoice? Choice { get; private set; }

        public RepoPickerDialog(IReadOnlyList<RepoListItem> repos, string title)
        {
            Text = title;
            FormBorderStyle = FormBorderStyle.FixedDialog;
            StartPosition = FormStartPosition.CenterScreen;
            ClientSize = new Size(440, 340);
            MaximizeBox = false;
            MinimizeBox = false;
            ShowInTaskbar = false;
            Font = new Font("Segoe UI", 9f);
            AutoScaleDimensions = new SizeF(96f, 96f);
            AutoScaleMode = AutoScaleMode.Dpi;

            var listLabel = new Label { Text = "Kho bản vẽ có quyền ghi:", Location = new Point(16, 12), Size = new Size(408, 20) };
            _listBox = new ListBox { Location = new Point(16, 36), Size = new Size(408, 160) };
            foreach (var repo in repos)
                _listBox.Items.Add(repo.FullName + (repo.Empty ? " (trống)" : string.Empty));
            if (_listBox.Items.Count > 0) _listBox.SelectedIndex = 0;

            var manualLabel = new Label { Text = "Hoặc nhập chủ sở hữu/tên kho (ví dụ mo-than-a/hien-trang):", Location = new Point(16, 204), Size = new Size(408, 20) };
            _manualBox = new TextBox { Location = new Point(16, 228), Size = new Size(408, 24) };
            _errorLabel = new Label { Text = string.Empty, Location = new Point(16, 256), Size = new Size(408, 20), ForeColor = Color.FromArgb(180, 40, 40) };

            var okButton = new Button { Text = "Chọn", DialogResult = DialogResult.OK, Location = new Point(240, 284), Size = new Size(96, 28) };
            var cancelButton = new Button { Text = "Hủy", DialogResult = DialogResult.Cancel, Location = new Point(344, 284), Size = new Size(80, 28) };
            okButton.Click += (s, e) =>
            {
                string manual = _manualBox.Text.Trim();
                if (manual.Length > 0)
                {
                    var parts = manual.Split('/');
                    if (parts.Length != 2 || parts[0].Trim().Length == 0 || parts[1].Trim().Length == 0)
                    {
                        _errorLabel.Text = "Nhập đúng dạng chủ sở hữu/tên kho.";
                        DialogResult = DialogResult.None;
                        return;
                    }
                    Choice = new RepoChoice { Owner = parts[0].Trim(), Repo = parts[1].Trim() };
                    return;
                }
                if (_listBox.SelectedItem == null)
                {
                    _errorLabel.Text = "Hãy chọn một kho bản vẽ hoặc nhập tay.";
                    DialogResult = DialogResult.None;
                    return;
                }
                string text = _listBox.SelectedItem.ToString() ?? string.Empty;
                string full = text.EndsWith(" (trống)", StringComparison.Ordinal) ? text.Substring(0, text.Length - 8) : text;
                var pair = full.Split('/');
                if (pair.Length != 2)
                {
                    _errorLabel.Text = "Kho bản vẽ lạ, hãy nhập tay.";
                    DialogResult = DialogResult.None;
                    return;
                }
                Choice = new RepoChoice { Owner = pair[0], Repo = pair[1] };
            };
            _manualBox.TextChanged += (s, e) => { _errorLabel.Text = string.Empty; };

            Controls.Add(listLabel);
            Controls.Add(_listBox);
            Controls.Add(manualLabel);
            Controls.Add(_manualBox);
            Controls.Add(_errorLabel);
            Controls.Add(okButton);
            Controls.Add(cancelButton);
            AcceptButton = okButton;
            CancelButton = cancelButton;
        }

        /// <summary>Lọc repo có quyền ghi trở lên (Write/Maintain/Admin).</summary>
        public static List<RepoListItem> WritableOnly(IReadOnlyList<RepoListItem> repos)
        {
            var result = new List<RepoListItem>();
            foreach (var repo in repos)
            {
                string permission = repo.MyPermission ?? string.Empty;
                if (permission == "write" || permission == "maintain" || permission == "admin")
                    result.Add(repo);
            }
            return result;
        }
    }
}
