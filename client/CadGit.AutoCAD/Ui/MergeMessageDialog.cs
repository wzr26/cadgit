using System;
using System.Collections.Generic;
using System.Drawing;
using System.Windows.Forms;
using CadGit.AutoCAD.Mapping.Presentation;

namespace CadGit.AutoCAD.Ui
{
    /// <summary>Hộp lời nhắn merge khi đã giải hết xung đột (kèm 10 nhắn gần nhất).</summary>
    public sealed class MergeMessageDialog : Form
    {
        private readonly ComboBox _messageBox;
        private readonly Label _errorLabel;

        public string Message => _messageBox.Text.Trim();

        public MergeMessageDialog(string suggested, IReadOnlyList<string> recentMessages)
        {
            Text = "cadgit - Lời nhắn merge";
            FormBorderStyle = FormBorderStyle.FixedDialog;
            StartPosition = FormStartPosition.CenterScreen;
            ClientSize = new Size(460, 190);
            MaximizeBox = false;
            MinimizeBox = false;
            ShowInTaskbar = false;
            Font = new Font("Segoe UI", 9f);
            AutoScaleDimensions = new SizeF(96f, 96f);
            AutoScaleMode = AutoScaleMode.Dpi;

            var label = new Label { Text = "Lời nhắn commit merge (bắt buộc):", Location = new Point(16, 12), Size = new Size(428, 20) };
            _messageBox = new ComboBox { Location = new Point(16, 36), Size = new Size(428, 24), DropDownStyle = ComboBoxStyle.DropDown, Text = suggested };
            foreach (var recent in recentMessages)
                _messageBox.Items.Add(recent);
            _errorLabel = new Label { Text = string.Empty, Location = new Point(16, 64), Size = new Size(428, 20), ForeColor = Color.FromArgb(180, 40, 40) };
            var okButton = new Button { Text = "Tạo commit merge", DialogResult = DialogResult.OK, Location = new Point(230, 120), Size = new Size(130, 28) };
            var cancelButton = new Button { Text = "Hủy", DialogResult = DialogResult.Cancel, Location = new Point(368, 120), Size = new Size(76, 28) };
            okButton.Click += (s, e) =>
            {
                if (Message.Length == 0)
                {
                    _errorLabel.Text = "Lời nhắn merge bắt buộc.";
                    DialogResult = DialogResult.None;
                }
            };

            Controls.Add(label);
            Controls.Add(_messageBox);
            Controls.Add(_errorLabel);
            Controls.Add(okButton);
            Controls.Add(cancelButton);
            AcceptButton = okButton;
            CancelButton = cancelButton;
        }
    }
}
