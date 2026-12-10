using System;
using System.Collections.Generic;
using System.Drawing;
using System.Windows.Forms;

namespace CadGit.AutoCAD.Ui
{
    /// <summary>Hộp chọn nhiều layer theo dõi (CheckedListBox + chọn tất cả).</summary>
    public sealed class LayerPickerDialog : Form
    {
        private readonly CheckedListBox _listBox;

        public List<string> SelectedKeys { get; } = new List<string>();

        private readonly Dictionary<int, string> _keys = new Dictionary<int, string>();

        public LayerPickerDialog(IReadOnlyList<(string Key, string Name)> layers, string title)
        {
            Text = title;
            FormBorderStyle = FormBorderStyle.FixedDialog;
            StartPosition = FormStartPosition.CenterScreen;
            ClientSize = new Size(360, 360);
            MaximizeBox = false;
            MinimizeBox = false;
            ShowInTaskbar = false;
            Font = new Font("Segoe UI", 9f);
            AutoScaleDimensions = new SizeF(96f, 96f);
            AutoScaleMode = AutoScaleMode.Dpi;

            var label = new Label { Text = "Chọn layer theo dõi:", Location = new Point(16, 12), Size = new Size(328, 20) };
            _listBox = new CheckedListBox { Location = new Point(16, 36), Size = new Size(328, 240), CheckOnClick = true };
            for (int i = 0; i < layers.Count; i++)
            {
                _keys[i] = layers[i].Key;
                _listBox.Items.Add(layers[i].Name, true);
            }
            var allButton = new Button { Text = "Tất cả", Location = new Point(16, 284), Size = new Size(96, 28) };
            var noneButton = new Button { Text = "Bỏ hết", Location = new Point(120, 284), Size = new Size(96, 28) };
            allButton.Click += (s, e) => { for (int i = 0; i < _listBox.Items.Count; i++) _listBox.SetItemChecked(i, true); };
            noneButton.Click += (s, e) => { for (int i = 0; i < _listBox.Items.Count; i++) _listBox.SetItemChecked(i, false); };
            var okButton = new Button { Text = "Xong", DialogResult = DialogResult.OK, Location = new Point(168, 316), Size = new Size(96, 28) };
            var cancelButton = new Button { Text = "Hủy", DialogResult = DialogResult.Cancel, Location = new Point(272, 316), Size = new Size(72, 28) };
            okButton.Click += (s, e) =>
            {
                foreach (int index in _listBox.CheckedIndices)
                    SelectedKeys.Add(_keys[index]);
            };

            Controls.Add(label);
            Controls.Add(_listBox);
            Controls.Add(allButton);
            Controls.Add(noneButton);
            Controls.Add(okButton);
            Controls.Add(cancelButton);
            AcceptButton = okButton;
            CancelButton = cancelButton;
        }
    }
}
