using System;
using System.Collections.Generic;
using System.Drawing;
using System.Windows.Forms;
using Autodesk.AutoCAD.Windows;
using CadGit.AutoCAD.Mapping.Presentation;
using CadGit.Core;

namespace CadGit.AutoCAD.Ui
{
    /// <summary>Một dòng xung đột trong palette CG_RESOLVE.</summary>
    public sealed class ConflictRow
    {
        public string Key { get; }
        public string KindText { get; }
        public string Description { get; }
        public IReadOnlyList<ConflictChoice> ValidChoices { get; }
        public ConflictChoice? Choice { get; set; }

        public ConflictRow(string key, string kindText, string description, IReadOnlyList<ConflictChoice> validChoices)
        {
            Key = key;
            KindText = kindText;
            Description = description;
            ValidChoices = validChoices;
        }
    }

    /// <summary>
    /// Palette CG_RESOLVE (không modal): danh sách xung đột (loại: sửa–sửa,
    /// xóa–sửa, sửa–xóa, layer–layer, layer-props); chọn dòng thì lệnh tô
    /// sáng bản của mình (tím) + bóng bản của họ + zoom; ba nút lựa chọn
    /// (chỉ bật lựa chọn hợp lệ cho từng loại); Áp dụng → Đóng khi hết.
    /// </summary>
    public sealed class ResolvePalette : IDisposable
    {
        private readonly PaletteSet _paletteSet;
        private readonly ResolveView _view;
        private bool _disposed;

        public event EventHandler<string>? RowSelected;
        public event EventHandler? ApplyClicked;
        public event EventHandler? Closed;

        public ResolvePalette()
        {
            _view = new ResolveView();
            _paletteSet = new PaletteSet("cadgit - Giải xung đột");
            _paletteSet.Add("Xung đột", _view);
            _view.RowSelected += (s, key) => RowSelected?.Invoke(this, key);
            _view.ApplyClicked += (s, e) => ApplyClicked?.Invoke(this, EventArgs.Empty);
            _view.CloseClicked += (s, e) =>
            {
                _paletteSet.Visible = false;
                Closed?.Invoke(this, EventArgs.Empty);
            };
        }

        public void Show(IReadOnlyList<ConflictRow> rows)
        {
            if (_disposed) return;
            _view.ShowRows(rows);
            _paletteSet.Visible = true;
            _paletteSet.Activate(0);
        }

        public void Dispose()
        {
            if (_disposed) return;
            _disposed = true;
            _paletteSet.Dispose();
            _view.Dispose();
        }

        private sealed class ResolveView : UserControl
        {
            private readonly ListView _list;
            private readonly Dictionary<int, ConflictRow> _rows = new Dictionary<int, ConflictRow>();
            private readonly Button _oursButton;
            private readonly Button _theirsButton;
            private readonly Button _bothButton;

            public event EventHandler<string>? RowSelected;
            public event EventHandler? ApplyClicked;
            public event EventHandler? CloseClicked;

            public ResolveView()
            {
                Dock = DockStyle.Fill;
                Font = new Font("Segoe UI", 9f);

                _list = new ListView
                {
                    Dock = DockStyle.Fill,
                    View = View.Details,
                    FullRowSelect = true,
                    MultiSelect = false,
                    HideSelection = false,
                };
                _list.Columns.Add("Xung đột", 110);
                _list.Columns.Add("Chi tiết", 200);
                _list.Columns.Add("Lựa chọn", 100);
                _list.SelectedIndexChanged += (s, e) =>
                {
                    if (_list.SelectedItems.Count == 0) return;
                    int index = _list.SelectedItems[0].Index;
                    if (_rows.TryGetValue(index, out ConflictRow? row) && row != null)
                    {
                        UpdateButtons(row);
                        RowSelected?.Invoke(this, row.Key);
                    }
                };
                var middle = new Panel { Dock = DockStyle.Bottom, Height = 40 };
                _oursButton = new Button { Text = "Giữ của tôi", Location = new Point(8, 6), Size = new Size(110, 28) };
                _theirsButton = new Button { Text = "Lấy của họ", Location = new Point(126, 6), Size = new Size(110, 28) };
                _bothButton = new Button { Text = "Giữ cả hai", Location = new Point(244, 6), Size = new Size(110, 28) };
                _oursButton.Click += (s, e) => Choose(ConflictChoice.KeepOurs);
                _theirsButton.Click += (s, e) => Choose(ConflictChoice.TakeTheirs);
                _bothButton.Click += (s, e) => Choose(ConflictChoice.KeepBoth);
                middle.Controls.Add(_oursButton);
                middle.Controls.Add(_theirsButton);
                middle.Controls.Add(_bothButton);
                var bottom = new Panel { Dock = DockStyle.Bottom, Height = 40 };
                var applyButton = new Button { Text = "Áp dụng", Location = new Point(8, 6), Size = new Size(110, 28) };
                var closeButton = new Button { Text = "Đóng", Location = new Point(126, 6), Size = new Size(110, 28) };
                applyButton.Click += (s, e) => ApplyClicked?.Invoke(this, EventArgs.Empty);
                closeButton.Click += (s, e) => CloseClicked?.Invoke(this, EventArgs.Empty);
                bottom.Controls.Add(applyButton);
                bottom.Controls.Add(closeButton);

                Controls.Add(_list);
                Controls.Add(bottom);
                Controls.Add(middle);
                UpdateButtons(null);
            }

            public void ShowRows(IReadOnlyList<ConflictRow> rows)
            {
                _list.BeginUpdate();
                _list.Items.Clear();
                _rows.Clear();
                int row = 0;
                foreach (var item in rows)
                {
                    _list.Items.Add(new ListViewItem(new[]
                    {
                        item.KindText, item.Description,
                        item.Choice.HasValue ? ConflictModel.ChoiceText(item.Choice.Value) : "(chưa chọn)",
                    }));
                    _rows[row] = item;
                    row++;
                }
                _list.EndUpdate();
                UpdateButtons(null);
            }

            private void Choose(ConflictChoice choice)
            {
                if (_list.SelectedItems.Count == 0) return;
                int index = _list.SelectedItems[0].Index;
                if (!_rows.TryGetValue(index, out ConflictRow? row) || row == null) return;
                bool valid = false;
                foreach (var allowed in row.ValidChoices)
                {
                    if (allowed == choice) { valid = true; break; }
                }
                if (!valid) return;
                row.Choice = choice;
                _list.Items[index].SubItems[2].Text = ConflictModel.ChoiceText(choice);
                UpdateButtons(row);
            }

            private void UpdateButtons(ConflictRow? row)
            {
                _oursButton.Enabled = HasChoice(row, ConflictChoice.KeepOurs);
                _theirsButton.Enabled = HasChoice(row, ConflictChoice.TakeTheirs);
                _bothButton.Enabled = HasChoice(row, ConflictChoice.KeepBoth);
            }

            private static bool HasChoice(ConflictRow? row, ConflictChoice choice)
            {
                if (row == null) return false;
                foreach (var allowed in row.ValidChoices)
                {
                    if (allowed == choice) return true;
                }
                return false;
            }
        }
    }
}
