using System;
using System.Collections.Generic;
using System.Drawing;
using System.Windows.Forms;
using Autodesk.AutoCAD.Windows;
using CadGit.AutoCAD.Mapping.Presentation;

namespace CadGit.AutoCAD.Ui
{
    /// <summary>Mục lịch sử cho palette CG_LOG.</summary>
    public sealed class LogEntry
    {
        public string Hash { get; }
        public string Message { get; }
        public string Author { get; }
        public string Time { get; }
        public string[] Parents { get; }
        public int Lane { get; }
        public bool IsMerge { get; }

        public LogEntry(string hash, string message, string author, string time, string[] parents, int lane)
        {
            Hash = hash;
            Message = message;
            Author = author;
            Time = time;
            Parents = parents;
            Lane = lane;
            IsMerge = parents.Length == 2;
        }
    }

    /// <summary>
    /// Palette CG_LOG (không modal): lịch sử commit (đồ thị nhánh đơn giản,
    /// hash 8 ký tự, tác giả, thời gian, lời nhắn), chọn commit hiện thay
    /// đổi; menu: Diff với bản làm việc, Diff với commit khác, Revert các
    /// mục đã chọn về HEAD, Đóng.
    /// </summary>
    public sealed class LogPalette : IDisposable
    {
        private readonly PaletteSet _paletteSet;
        private readonly LogView _view;
        private bool _disposed;

        public event EventHandler<LogEntry>? EntrySelected;
        public event EventHandler? DiffWorkingClicked;
        public event EventHandler? DiffOtherClicked;
        public event EventHandler<IReadOnlyList<string>>? RevertClicked;
        public event EventHandler? Closed;

        public LogPalette()
        {
            _view = new LogView();
            _paletteSet = new PaletteSet("cadgit - Lịch sử commit");
            _paletteSet.Add("Commits", _view);
            _view.EntrySelected += (s, e) => EntrySelected?.Invoke(this, e);
            _view.DiffWorkingClicked += (s, e) => DiffWorkingClicked?.Invoke(this, EventArgs.Empty);
            _view.DiffOtherClicked += (s, e) => DiffOtherClicked?.Invoke(this, EventArgs.Empty);
            _view.RevertClicked += (s, ids) => RevertClicked?.Invoke(this, ids);
            _view.CloseClicked += (s, e) =>
            {
                _paletteSet.Visible = false;
                Closed?.Invoke(this, EventArgs.Empty);
            };
        }

        public void Show(IReadOnlyList<LogEntry> entries)
        {
            if (_disposed) return;
            _view.ShowEntries(entries);
            _paletteSet.Visible = true;
            _paletteSet.Activate(0);
        }

        public void ShowChanges(IReadOnlyList<CommitRow> rows)
        {
            if (_disposed) return;
            _view.ShowChanges(rows);
        }

        public void Dispose()
        {
            if (_disposed) return;
            _disposed = true;
            _paletteSet.Dispose();
            _view.Dispose();
        }

        private sealed class LogView : UserControl
        {
            private readonly ListView _commits;
            private readonly ListView _changes;
            private readonly Dictionary<int, LogEntry> _entries = new Dictionary<int, LogEntry>();
            private readonly Dictionary<int, string> _changeIds = new Dictionary<int, string>();

            public event EventHandler<LogEntry>? EntrySelected;
            public event EventHandler? DiffWorkingClicked;
            public event EventHandler? DiffOtherClicked;
            public event EventHandler<IReadOnlyList<string>>? RevertClicked;
            public event EventHandler? CloseClicked;

            public LogView()
            {
                Dock = DockStyle.Fill;
                Font = new Font("Segoe UI", 9f);

                _commits = new ListView
                {
                    Dock = DockStyle.Top,
                    Height = 220,
                    View = View.Details,
                    FullRowSelect = true,
                    MultiSelect = false,
                    HideSelection = false,
                };
                _commits.Columns.Add("Nhánh", 60);
                _commits.Columns.Add("Hash", 70);
                _commits.Columns.Add("Tác giả", 100);
                _commits.Columns.Add("Lời nhắn", 260);
                _commits.SelectedIndexChanged += (s, e) =>
                {
                    if (_commits.SelectedItems.Count == 0) return;
                    int index = _commits.SelectedItems[0].Index;
                    if (_entries.TryGetValue(index, out LogEntry? entry) && entry != null)
                        EntrySelected?.Invoke(this, entry);
                };
                _changes = new ListView
                {
                    Dock = DockStyle.Fill,
                    View = View.Details,
                    CheckBoxes = true,
                    FullRowSelect = true,
                    HideSelection = false,
                };
                _changes.Columns.Add("Thay đổi", 220);
                _changes.Columns.Add("Oid", 80);
                var bottom = new Panel { Dock = DockStyle.Bottom, Height = 72 };
                var diffWorking = new Button { Text = "Diff với bản làm việc", Location = new Point(8, 6), Size = new Size(150, 28) };
                var diffOther = new Button { Text = "So với commit khác…", Location = new Point(166, 6), Size = new Size(150, 28) };
                var revert = new Button { Text = "Revert mục đã chọn", Location = new Point(8, 38), Size = new Size(150, 28) };
                var close = new Button { Text = "Đóng", Location = new Point(166, 38), Size = new Size(150, 28) };
                diffWorking.Click += (s, e) => DiffWorkingClicked?.Invoke(this, EventArgs.Empty);
                diffOther.Click += (s, e) => DiffOtherClicked?.Invoke(this, EventArgs.Empty);
                revert.Click += (s, e) =>
                {
                    var ids = new List<string>();
                    foreach (int index in _changes.CheckedIndices)
                    {
                        if (_changeIds.TryGetValue(index, out string? id) && id != null) ids.Add(id);
                    }
                    RevertClicked?.Invoke(this, ids);
                };
                close.Click += (s, e) => CloseClicked?.Invoke(this, EventArgs.Empty);
                bottom.Controls.Add(diffWorking);
                bottom.Controls.Add(diffOther);
                bottom.Controls.Add(revert);
                bottom.Controls.Add(close);

                Controls.Add(_changes);
                Controls.Add(bottom);
                Controls.Add(_commits);
            }

            public void ShowEntries(IReadOnlyList<LogEntry> entries)
            {
                _commits.BeginUpdate();
                _commits.Items.Clear();
                _entries.Clear();
                int row = 0;
                foreach (var entry in entries)
                {
                    string graph = new string('·', entry.Lane) + (entry.IsMerge ? "◆" : "●");
                    _commits.Items.Add(new ListViewItem(new[]
                    {
                        graph, entry.Hash.Substring(0, 8), entry.Author,
                        entry.Message + " (" + entry.Time + ")",
                    }));
                    _entries[row] = entry;
                    row++;
                }
                _commits.EndUpdate();
                _changes.Items.Clear();
                _changeIds.Clear();
            }

            public void ShowChanges(IReadOnlyList<CommitRow> rows)
            {
                _changes.BeginUpdate();
                _changes.Items.Clear();
                _changeIds.Clear();
                int row = 0;
                foreach (var item in rows)
                {
                    var viewItem = new ListViewItem(new[] { item.KindText + ": " + item.Description, item.OidShort });
                    viewItem.Checked = item.CanTick;
                    _changes.Items.Add(viewItem);
                    _changeIds[row] = item.Id;
                    row++;
                }
                _changes.EndUpdate();
            }
        }
    }
}
