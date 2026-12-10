using System;
using System.Collections.Generic;
using System.Drawing;
using System.Windows.Forms;
using Autodesk.AutoCAD.Windows;
using CadGit.AutoCAD.Mapping;
using CadGit.AutoCAD.Mapping.Presentation;

namespace CadGit.AutoCAD.Ui
{
    /// <summary>
    /// Palette CG_DIFF (không modal): danh sách thay đổi nhóm theo layer
    /// (màu + nhãn chữ theo loại, DESIGN_SYSTEM §7.3 phía web) + bản đồ tạm
    /// do lệnh vẽ (bóng bản cũ màu xám, bản mới màu cam). Lớp này chỉ vẽ.
    /// </summary>
    public sealed class DiffPalette : IDisposable
    {
        private readonly PaletteSet _paletteSet;
        private readonly DiffView _view;
        private bool _disposed;

        public event EventHandler<string>? RowActivated;
        public event EventHandler? Closed;

        public DiffPalette(string title)
        {
            _view = new DiffView();
            _paletteSet = new PaletteSet(title);
            _paletteSet.Add("Thay đổi", _view);
            _view.RowActivated += (s, oid) => RowActivated?.Invoke(this, oid);
            _view.CloseClicked += (s, e) =>
            {
                _paletteSet.Visible = false;
                Closed?.Invoke(this, EventArgs.Empty);
            };
        }

        public void Show(IReadOnlyList<StatusGroup> groups)
        {
            if (_disposed) return;
            _view.ShowData(groups);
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

        private sealed class DiffView : UserControl
        {
            private readonly ListView _list;
            private readonly Dictionary<int, string> _oids = new Dictionary<int, string>();

            public event EventHandler<string>? RowActivated;
            public event EventHandler? CloseClicked;

            public DiffView()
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
                _list.Columns.Add("Thay đổi", 110);
                _list.Columns.Add("Oid", 80);
                _list.Columns.Add("Mô tả", 240);
                _list.DoubleClick += (s, e) =>
                {
                    if (_list.SelectedItems.Count == 0) return;
                    int index = _list.SelectedItems[0].Index;
                    if (_oids.TryGetValue(index, out string? oid) && oid != null)
                        RowActivated?.Invoke(this, oid);
                };
                var bottom = new Panel { Dock = DockStyle.Bottom, Height = 40 };
                var close = new Button { Text = "Đóng", Location = new Point(8, 6), Size = new Size(96, 28) };
                close.Click += (s, e) => CloseClicked?.Invoke(this, EventArgs.Empty);
                bottom.Controls.Add(close);

                Controls.Add(_list);
                Controls.Add(bottom);
            }

            public void ShowData(IReadOnlyList<StatusGroup> groups)
            {
                _list.BeginUpdate();
                _list.Groups.Clear();
                _list.Items.Clear();
                _oids.Clear();
                int row = 0;
                foreach (var group in groups)
                {
                    var listGroup = new ListViewGroup(group.LayerName + " (" + group.Rows.Count + ")");
                    _list.Groups.Add(listGroup);
                    foreach (var item in group.Rows)
                    {
                        var viewItem = new ListViewItem(
                            new[] { item.KindText, item.OidShort, item.Description }, listGroup);
                        viewItem.ForeColor = AciColor(item.Aci);
                        _list.Items.Add(viewItem);
                        _oids[row] = item.OidShort;
                        row++;
                    }
                }
                _list.EndUpdate();
            }

            private static Color AciColor(int aci)
            {
                switch (aci)
                {
                    case 1: return Color.FromArgb(207, 34, 46);
                    case 3: return Color.FromArgb(26, 127, 55);
                    case 30: return Color.FromArgb(188, 76, 0);
                    case 200: return Color.FromArgb(130, 80, 223);
                    default: return SystemColors.WindowText;
                }
            }
        }
    }
}
