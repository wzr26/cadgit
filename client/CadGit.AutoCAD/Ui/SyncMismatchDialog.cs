using System.Drawing;
using System.Windows.Forms;

namespace CadGit.AutoCAD.Ui
{
    /// <summary>
    /// Hỏi "Áp lại HEAD" khi điểm đồng bộ lệch (S14): Yes = áp lại,
    /// No = dừng (lệnh gọi sẽ từ chối tiếp tục).
    /// </summary>
    public sealed class SyncMismatchDialog : Form
    {
        public SyncMismatchDialog()
        {
            Text = "cadgit - Lệch điểm đồng bộ";
            FormBorderStyle = FormBorderStyle.FixedDialog;
            StartPosition = FormStartPosition.CenterScreen;
            ClientSize = new Size(440, 170);
            MaximizeBox = false;
            MinimizeBox = false;
            ShowInTaskbar = false;
            Font = new Font("Segoe UI", 9f);
            AutoScaleDimensions = new SizeF(96f, 96f);
            AutoScaleMode = AutoScaleMode.Dpi;

            var message = new Label
            {
                Text = "Bản vẽ và kho .cadgit không cùng điểm đồng bộ (thường do UNDO sau pull). " +
                    "Áp lại HEAD để hai bên khớp nhau?",
                Location = new Point(16, 16),
                Size = new Size(408, 60),
            };
            var yesButton = new Button
            {
                Text = "Áp lại HEAD",
                DialogResult = DialogResult.Yes,
                Location = new Point(200, 110),
                Size = new Size(120, 28),
            };
            var noButton = new Button
            {
                Text = "Để sau",
                DialogResult = DialogResult.No,
                Location = new Point(328, 110),
                Size = new Size(96, 28),
            };

            Controls.Add(message);
            Controls.Add(yesButton);
            Controls.Add(noButton);
            AcceptButton = yesButton;
            CancelButton = noButton;
        }
    }
}
