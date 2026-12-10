using System;
using System.Drawing;
using System.Windows.Forms;

namespace CadGit.AutoCAD
{
    /// <summary>Hộp nhập access token CG_LOGIN (tiếng Việt, ô token che).</summary>
    public sealed class LoginDialog : Form
    {
        private readonly TextBox _tokenBox;
        private readonly Label _errorLabel;

        public string Token { get; private set; } = string.Empty;

        public LoginDialog(string serverUrl)
        {
            Text = "cadgit - Đăng nhập";
            FormBorderStyle = FormBorderStyle.FixedDialog;
            StartPosition = FormStartPosition.CenterScreen;
            ClientSize = new Size(400, 200);
            MaximizeBox = false;
            MinimizeBox = false;
            ShowInTaskbar = false;
            Font = new Font("Segoe UI", 9f);
            AutoScaleDimensions = new SizeF(96f, 96f);
            AutoScaleMode = AutoScaleMode.Dpi;

            var serverLabel = new Label
            {
                Text = "Máy chủ: " + serverUrl,
                Location = new Point(16, 12),
                Size = new Size(368, 20),
                ForeColor = Color.FromArgb(80, 80, 80),
            };
            var promptLabel = new Label
            {
                Text = "Access token (lấy ở web: menu người dùng > Tokens):",
                Location = new Point(16, 40),
                Size = new Size(368, 20),
            };
            _tokenBox = new TextBox
            {
                Location = new Point(16, 64),
                Size = new Size(368, 24),
                UseSystemPasswordChar = true,
            };
            _errorLabel = new Label
            {
                Text = string.Empty,
                Location = new Point(16, 94),
                Size = new Size(368, 20),
                ForeColor = Color.FromArgb(180, 40, 40),
            };
            var okButton = new Button
            {
                Text = "Đăng nhập",
                DialogResult = DialogResult.OK,
                Location = new Point(200, 124),
                Size = new Size(96, 28),
            };
            var cancelButton = new Button
            {
                Text = "Hủy",
                DialogResult = DialogResult.Cancel,
                Location = new Point(304, 124),
                Size = new Size(80, 28),
            };
            okButton.Click += (s, e) =>
            {
                if (string.IsNullOrWhiteSpace(_tokenBox.Text))
                {
                    _errorLabel.Text = "Hãy nhập access token.";
                    DialogResult = DialogResult.None;
                    return;
                }
                Token = _tokenBox.Text.Trim();
            };
            _tokenBox.TextChanged += (s, e) => { _errorLabel.Text = string.Empty; };

            Controls.Add(serverLabel);
            Controls.Add(promptLabel);
            Controls.Add(_tokenBox);
            Controls.Add(_errorLabel);
            Controls.Add(okButton);
            Controls.Add(cancelButton);
            AcceptButton = okButton;
            CancelButton = cancelButton;
        }
    }

    /// <summary>Hộp nhập URL server CG_CONFIG.</summary>
    public sealed class ServerDialog : Form
    {
        private readonly TextBox _urlBox;
        private readonly Label _errorLabel;
        private readonly CheckBox _autoSaveBox;

        public string ServerUrl { get; private set; } = string.Empty;
        public bool AutoSaveQsave { get; private set; } = true;

        public ServerDialog(string current, bool autoSaveQsave)
        {
            Text = "cadgit - Cấu hình máy chủ";
            FormBorderStyle = FormBorderStyle.FixedDialog;
            StartPosition = FormStartPosition.CenterScreen;
            ClientSize = new Size(400, 210);
            MaximizeBox = false;
            MinimizeBox = false;
            ShowInTaskbar = false;
            Font = new Font("Segoe UI", 9f);
            AutoScaleDimensions = new SizeF(96f, 96f);
            AutoScaleMode = AutoScaleMode.Dpi;

            var promptLabel = new Label
            {
                Text = "Địa chỉ máy chủ (ví dụ http://127.0.0.1:3400):",
                Location = new Point(16, 16),
                Size = new Size(368, 20),
            };
            _urlBox = new TextBox
            {
                Location = new Point(16, 40),
                Size = new Size(368, 24),
                Text = current,
            };
            _errorLabel = new Label
            {
                Text = string.Empty,
                Location = new Point(16, 70),
                Size = new Size(368, 20),
                ForeColor = Color.FromArgb(180, 40, 40),
            };
            _autoSaveBox = new CheckBox
            {
                Text = "Tự QSAVE sau pull/commit (khuyên dùng)",
                Location = new Point(16, 94),
                Size = new Size(368, 24),
                Checked = autoSaveQsave,
            };
            var okButton = new Button
            {
                Text = "Lưu",
                DialogResult = DialogResult.OK,
                Location = new Point(200, 134),
                Size = new Size(96, 28),
            };
            var cancelButton = new Button
            {
                Text = "Hủy",
                DialogResult = DialogResult.Cancel,
                Location = new Point(304, 134),
                Size = new Size(80, 28),
            };
            okButton.Click += (s, e) =>
            {
                if (!PluginSettings.TryNormalizeServerUrl(_urlBox.Text, out var normalized, out var error))
                {
                    _errorLabel.Text = error;
                    DialogResult = DialogResult.None;
                    return;
                }
                ServerUrl = normalized;
                AutoSaveQsave = _autoSaveBox.Checked;
            };
            _urlBox.TextChanged += (s, e) => { _errorLabel.Text = string.Empty; };

            Controls.Add(promptLabel);
            Controls.Add(_urlBox);
            Controls.Add(_errorLabel);
            Controls.Add(_autoSaveBox);
            Controls.Add(okButton);
            Controls.Add(cancelButton);
            AcceptButton = okButton;
            CancelButton = cancelButton;
        }
    }
}
