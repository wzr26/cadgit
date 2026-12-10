using System;
using System.Collections.Generic;
using System.Drawing;
using System.Windows.Forms;
using Autodesk.AutoCAD.Windows;
using CadGit.AutoCAD.Mapping;

namespace CadGit.AutoCAD.Ui
{
    /// <summary>
    /// Palette CG_STATUS (không modal, kiểu TortoiseGit "Check for
    /// modifications"): danh sách thay đổi nhóm theo layer (trạng thái,
    /// kiểu, oid rút gọn, mô tả), cảnh báo `unsupported`/`sync_mismatch`,
    /// nút Làm mới. Mở bằng `ShowModelessDialog` qua `PaletteSet`.
    /// KHÔNG gọi mạng (dữ liệu do lệnh tính sẵn, chỉ vẽ lại).
    /// </summary>
    public sealed class StatusPalette : IDisposable
    {
        private readonly PaletteSet _paletteSet;
        private readonly StatusView _view;
        private bool _disposed;

        public event EventHandler? RefreshClicked;
        public event EventHandler<string>? RowActivated;
        public event EventHandler? Closed;

        public StatusPalette()
        {
            _view = new StatusView();
            _paletteSet = new PaletteSet("cadgit - Trạng thái");
            _paletteSet.Add("Thay đổi", _view);
            _view.RefreshClicked += (s, e) => RefreshClicked?.Invoke(this, EventArgs.Empty);
            _view.RowActivated += (s, handle) => RowActivated?.Invoke(this, handle);
            _view.CloseClicked += (s, e) =>
            {
                _paletteSet.Visible = false;
                Closed?.Invoke(this, EventArgs.Empty);
            };
        }

        public void Show(IReadOnlyList<StatusGroup> groups, IReadOnlyList<string> warnings, string unsupportedSummary)
        {
            if (_disposed) return;
            _view.ShowData(groups, warnings, unsupportedSummary);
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

        private sealed class StatusView : UserControl
        {
            private readonly ListView _list;
            private readonly Label _warningsLabel;
            private readonly Button _refreshButton;
            private readonly Dictionary<int, string> _handles = new Dictionary<int, string>();

            public event EventHandler? RefreshClicked;
            public event EventHandler<string>? RowActivated;
            public event EventHandler? CloseClicked;

            public StatusView()
            {
                Dock = DockStyle.Fill;
                Font = new Font("Segoe UI", 9f);

                _warningsLabel = new Label
                {
                    Dock = DockStyle.Top,
                    Height = 44,
                    ForeColor = Color.FromArgb(150, 80, 0),
                };
                _list = new ListView
                {
                    Dock = DockStyle.Fill,
                    View = View.Details,
                    FullRowSelect = true,
                    MultiSelect = false,
                    HideSelection = false,
                };
                _list.Columns.Add("Trạng thái", 90);
                _list.Columns.Add("Kiểu", 90);
                _list.Columns.Add("Oid", 80);
                _list.Columns.Add("Mô tả", 220);
                _list.DoubleClick += (s, e) =>
                {
                    if (_list.SelectedItems.Count == 0) return;
                    int index = _list.SelectedItems[0].Index;
                    if (_handles.TryGetValue(index, out string? handle) && handle != null)
                        RowActivated?.Invoke(this, handle);
                };
                var bottom = new Panel { Dock = DockStyle.Bottom, Height = 40 };
                _refreshButton = new Button { Text = "Làm mới", Location = new Point(8, 6), Size = new Size(96, 28) };
                _refreshButton.Click += (s, e) => RefreshClicked?.Invoke(this, EventArgs.Empty);
                var closeButton = new Button { Text = "Đóng", Location = new Point(112, 6), Size = new Size(96, 28) };
                closeButton.Click += (s, e) => CloseClicked?.Invoke(this, EventArgs.Empty);
                bottom.Controls.Add(_refreshButton);
                bottom.Controls.Add(closeButton);

                Controls.Add(_list);
                Controls.Add(bottom);
                Controls.Add(_warningsLabel);
            }

            public void ShowData(IReadOnlyList<StatusGroup> groups, IReadOnlyList<string> warnings, string unsupportedSummary)
            {
                _list.BeginUpdate();
                _list.Groups.Clear();
                _list.Items.Clear();
                _handles.Clear();
                int row = 0;
                foreach (var group in groups)
                {
                    var listGroup = new ListViewGroup(group.LayerName + " (" + group.Rows.Count + ")");
                    _list.Groups.Add(listGroup);
                    foreach (var item in group.Rows)
                    {
                        var viewItem = new ListViewItem(new[] { item.KindText, item.Type ?? "?", item.OidShort, item.Description }, listGroup);
                        _list.Items.Add(viewItem);
                        _handles[row] = item.Handle ?? string.Empty;
                        row++;
                    }
                }
                _list.EndUpdate();
                var lines = new List<string>(warnings);
                if (unsupportedSummary.Length > 0) lines.Add(unsupportedSummary);
                _warningsLabel.Text = string.Join(Environment.NewLine, lines);
                _warningsLabel.Visible = lines.Count > 0;
            }
        }
    }
}
