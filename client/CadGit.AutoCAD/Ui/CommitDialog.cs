using System;
using System.Collections.Generic;
using System.Drawing;
using System.Windows.Forms;
using CadGit.AutoCAD.Mapping.Presentation;

namespace CadGit.AutoCAD.Ui
{
    /// <summary>
    /// Hộp Commit (modal ngắn, 3 pha đọc→hỏi→áp): cây thay đổi nhóm theo
    /// layer, mỗi dòng một ô tick (trừ `unsupported`/`conflicted`), nút
    /// Chọn/Bỏ hết, bấm đúp zoom + tô sáng, ô lời nhắn bắt buộc + 10 lời
    /// nhắn gần nhất. Không giữ transaction khi mở.
    /// </summary>
    public sealed class CommitDialog : Form
    {
        private readonly ListView _list;
        private readonly ComboBox _messageBox;
        private readonly Label _errorLabel;
        private readonly Dictionary<int, CommitRow> _rows = new Dictionary<int, CommitRow>();

        public event EventHandler<string>? RowZoom;

        public IReadOnlyList<string> TickedIds
        {
            get
            {
                var ids = new List<string>();
                foreach (var pair in _rows)
                {
                    if (_list.Items[pair.Key].Checked) ids.Add(pair.Value.Id);
                }
                return ids;
            }
        }

        public string Message => _messageBox.Text.Trim();

        public CommitDialog(IReadOnlyList<CommitRow> rows, IReadOnlyList<string> recentMessages)
        {
            Text = "cadgit - Commit";
            FormBorderStyle = FormBorderStyle.Sizable;
            StartPosition = FormStartPosition.CenterScreen;
            ClientSize = new Size(560, 440);
            MinimizeBox = false;
            MaximizeBox = false;
            ShowInTaskbar = false;
            Font = new Font("Segoe UI", 9f);
            AutoScaleDimensions = new SizeF(96f, 96f);
            AutoScaleMode = AutoScaleMode.Dpi;

            _list = new ListView
            {
                Location = new Point(12, 12),
                Size = new Size(536, 280),
                View = View.Details,
                CheckBoxes = true,
                FullRowSelect = true,
                MultiSelect = false,
                HideSelection = false,
                Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right | AnchorStyles.Bottom,
            };
            _list.Columns.Add("Trạng thái", 100);
            _list.Columns.Add("Layer", 120);
            _list.Columns.Add("Oid", 80);
            _list.Columns.Add("Mô tả", 220);
            _list.DoubleClick += (s, e) =>
            {
                if (_list.SelectedItems.Count == 0) return;
                int index = _list.SelectedItems[0].Index;
                if (_rows.TryGetValue(index, out CommitRow? row) && row != null && row.Handle != null)
                    RowZoom?.Invoke(this, row.Handle);
            };
            int row = 0;
            string? lastLayer = null;
            foreach (var item in rows)
            {
                if (item.LayerName != lastLayer)
                {
                    lastLayer = item.LayerName;
                    _list.Groups.Add(new ListViewGroup(item.LayerName));
                }
                var viewItem = new ListViewItem(
                    new[] { item.KindText, item.LayerName, item.OidShort, item.Description },
                    _list.Groups[_list.Groups.Count - 1]);
                _list.Items.Add(viewItem);
                _rows[row] = item;
                row++;
            }
            // Ô tick phản ánh mặc định; dòng không tick được thì khóa ô.
            for (int i = 0; i < _list.Items.Count; i++)
            {
                var item = _rows[i];
                _list.Items[i].Checked = item.Ticked;
            }
            _list.ItemCheck += (s, e) =>
            {
                if (!_rows[e.Index].CanTick) e.NewValue = CheckState.Unchecked;
            };

            var allButton = new Button { Text = "Chọn tất cả", Location = new Point(12, 300), Size = new Size(110, 28), Anchor = AnchorStyles.Bottom | AnchorStyles.Left };
            var noneButton = new Button { Text = "Bỏ chọn", Location = new Point(130, 300), Size = new Size(96, 28), Anchor = AnchorStyles.Bottom | AnchorStyles.Left };
            allButton.Click += (s, e) => { for (int i = 0; i < _list.Items.Count; i++) if (_rows[i].CanTick) _list.Items[i].Checked = true; };
            noneButton.Click += (s, e) => { for (int i = 0; i < _list.Items.Count; i++) _list.Items[i].Checked = false; };

            var messageLabel = new Label { Text = "Lời nhắn (bắt buộc):", Location = new Point(12, 336), Size = new Size(536, 18), Anchor = AnchorStyles.Bottom | AnchorStyles.Left | AnchorStyles.Right };
            _messageBox = new ComboBox { Location = new Point(12, 356), Size = new Size(536, 24), DropDownStyle = ComboBoxStyle.DropDown, Anchor = AnchorStyles.Bottom | AnchorStyles.Left | AnchorStyles.Right };
            foreach (var recent in recentMessages)
                _messageBox.Items.Add(recent);
            _errorLabel = new Label { Text = string.Empty, Location = new Point(12, 384), Size = new Size(320, 20), ForeColor = Color.FromArgb(180, 40, 40), Anchor = AnchorStyles.Bottom | AnchorStyles.Left };

            var okButton = new Button { Text = "Commit", DialogResult = DialogResult.OK, Location = new Point(372, 404), Size = new Size(96, 28), Anchor = AnchorStyles.Bottom | AnchorStyles.Right };
            var cancelButton = new Button { Text = "Hủy", DialogResult = DialogResult.Cancel, Location = new Point(476, 404), Size = new Size(72, 28), Anchor = AnchorStyles.Bottom | AnchorStyles.Right };
            okButton.Click += (s, e) =>
            {
                var ticked = new List<CommitRow>();
                foreach (var pair in _rows)
                {
                    bool on = _list.Items[pair.Key].Checked && pair.Value.CanTick;
                    pair.Value.Ticked = on;
                    if (on) ticked.Add(pair.Value);
                }
                string? error = CommitModel.Validate(ticked, _messageBox.Text);
                if (error != null)
                {
                    _errorLabel.Text = error;
                    DialogResult = DialogResult.None;
                }
            };

            Controls.Add(_list);
            Controls.Add(allButton);
            Controls.Add(noneButton);
            Controls.Add(messageLabel);
            Controls.Add(_messageBox);
            Controls.Add(_errorLabel);
            Controls.Add(okButton);
            Controls.Add(cancelButton);
            AcceptButton = okButton;
            CancelButton = cancelButton;
        }
    }
}
