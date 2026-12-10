using System;
using System.Drawing;
using System.Threading;
using System.Windows.Forms;

namespace CadGit.AutoCAD
{
    /// <summary>
    /// Hộp tiến trình KHÔNG MODAL cho lệnh mạng (bẫy gisgit/G16):
    /// hiển thị bằng `Application.ShowModelessDialog` (vào vòng lặp thông
    /// điệp của AutoCAD), có nút Hủy gắn `CancellationToken`.
    ///
    /// Form này không chạm vào cơ sở dữ liệu bản vẽ; mọi áp thay đổi sau đó
    /// chạy trong `ExecuteInApplicationContext` + `doc.LockDocument()`.
    /// </summary>
    public sealed class ProgressWindow : Form
    {
        private readonly Label _statusLabel;
        private readonly ProgressBar _bar;
        private readonly Button _cancelButton;
        private readonly CancellationTokenSource _cts = new CancellationTokenSource();

        public CancellationToken Token => _cts.Token;

        public event EventHandler? Cancelled;

        public ProgressWindow(string title)
        {
            Text = title;
            FormBorderStyle = FormBorderStyle.FixedDialog;
            StartPosition = FormStartPosition.CenterScreen;
            ClientSize = new Size(380, 130);
            MaximizeBox = false;
            MinimizeBox = false;
            ShowInTaskbar = false;
            Font = new Font("Segoe UI", 9f);
            AutoScaleDimensions = new SizeF(96f, 96f);
            AutoScaleMode = AutoScaleMode.Dpi;

            _statusLabel = new Label
            {
                Text = "Đang bắt đầu...",
                Location = new Point(16, 16),
                Size = new Size(348, 40),
            };
            _bar = new ProgressBar
            {
                Style = ProgressBarStyle.Marquee,
                Location = new Point(16, 60),
                Size = new Size(348, 20),
            };
            _cancelButton = new Button
            {
                Text = "Hủy",
                Size = new Size(96, 28),
                Location = new Point(268, 88),
            };
            _cancelButton.Click += (s, e) =>
            {
                _cancelButton.Enabled = false;
                _statusLabel.Text = "Đang hủy...";
                _cts.Cancel();
                Cancelled?.Invoke(this, EventArgs.Empty);
            };
            Controls.Add(_statusLabel);
            Controls.Add(_bar);
            Controls.Add(_cancelButton);
        }

        /// <summary>Đặt trạng thái từ luồng nền (tự Invoke về luồng UI).</summary>
        public void Report(string message)
        {
            if (IsDisposed) return;
            if (InvokeRequired)
            {
                try
                {
                    Invoke(new Action<string>(Report), message);
                }
                catch (ObjectDisposedException)
                {
                }
                return;
            }
            if (!IsDisposed) _statusLabel.Text = message;
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing) _cts.Dispose();
            base.Dispose(disposing);
        }
    }
}
