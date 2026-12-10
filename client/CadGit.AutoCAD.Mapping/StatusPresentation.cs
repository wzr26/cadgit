using System;
using System.Collections.Generic;

namespace CadGit.AutoCAD.Mapping
{
    /// <summary>
    /// Trình bày dòng trạng thái cho palette CG_STATUS (thuần, test được):
    /// nhãn tiếng Việt theo loại, màu ACI cho tô màu tạm
    /// (`TransientManager`: thêm=xanh lá, sửa=cam, bóng xóa=đỏ, xung đột=tím),
    /// gom nhóm theo layer. Lớp AutoCAD chỉ vẽ.
    /// </summary>
    public static class StatusPresentation
    {
        /// <summary>Màu ACI cho tô màu tạm (đúng palette AutoCAD).</summary>
        public static class TransientAci
        {
            public const int Added = 3;
            public const int Modified = 30;
            public const int DeletedGhost = 1;
            public const int Conflict = 200;
        }

        public static string KindText(string kind)
        {
            switch (kind)
            {
                case "new": return "Thêm";
                case "modified": return "Sửa";
                case "moved": return "Đổi layer";
                case "deleted": return "Xóa";
                case "unsupported": return "Không hỗ trợ";
                case "layer-modified": return "Đổi thuộc tính layer";
                case "conflicted": return "Xung đột";
                default: return kind;
            }
        }

        public static int KindAci(string kind)
        {
            switch (kind)
            {
                case "new": return TransientAci.Added;
                case "modified": return TransientAci.Modified;
                case "moved": return TransientAci.Modified;
                case "deleted": return TransientAci.DeletedGhost;
                case "conflicted": return TransientAci.Conflict;
                default: return 7;
            }
        }

        public static string OidShort(string? oid) =>
            oid == null || oid.Length == 0 ? "?" : (oid.Length <= 8 ? oid : oid.Substring(0, 8));

        public static string Describe(string kind, string? type, string? layer, string? oldLayer)
        {
            string t = type == null || type.Length == 0 ? "object" : type;
            switch (kind)
            {
                case "new": return t + " mới";
                case "modified": return t + " đổi";
                case "moved": return "từ " + (oldLayer ?? "?") + " → " + (layer ?? "?");
                case "deleted": return t + " đã xóa (bản HEAD)";
                case "unsupported": return t + " không version";
                case "layer-modified": return "đổi thuộc tính layer " + (layer ?? "?");
                case "conflicted": return t + " xung đột";
                default: return t + " " + kind;
            }
        }

        /// <summary>Gom mục theo KEY layer, sắp xếp theo byte UTF-8 (khớp cây).</summary>
        public static IReadOnlyList<StatusGroup> GroupByLayer(
            IEnumerable<(string Kind, string? Type, string? Layer, string? OldLayer, string? Oid, string? Handle)> items,
            IDictionary<string, string> layerNames)
        {
            var groups = new SortedDictionary<string, List<StatusRow>>(new Utf8Comparer());
            foreach (var item in items)
            {
                string key = item.Layer != null ? item.Layer : (item.OldLayer != null ? item.OldLayer : "?");
                if (!groups.TryGetValue(key, out List<StatusRow>? list) || list == null)
                {
                    list = new List<StatusRow>();
                    groups[key] = list;
                }
                string name = key;
                if (layerNames.TryGetValue(key, out string? found) && found != null) name = found;
                list.Add(new StatusRow(key, name, item.Kind, KindText(item.Kind), item.Type,
                    OidShort(item.Oid), item.Handle, Describe(item.Kind, item.Type, item.Layer, item.OldLayer),
                    KindAci(item.Kind)));
            }
            var result = new List<StatusGroup>();
            foreach (var pair in groups)
                result.Add(new StatusGroup(pair.Key, pair.Value.Count > 0 ? pair.Value[0].LayerName : pair.Key, pair.Value));
            return result;
        }

        private sealed class Utf8Comparer : IComparer<string>
        {
            public int Compare(string? x, string? y) =>
                string.CompareOrdinal(x ?? string.Empty, y ?? string.Empty);
        }
    }

    public sealed class StatusRow
    {
        public string LayerKey { get; }
        public string LayerName { get; }
        public string Kind { get; }
        public string KindText { get; }
        public string? Type { get; }
        public string OidShort { get; }
        public string? Handle { get; }
        public string Description { get; }
        public int Aci { get; }

        public StatusRow(string layerKey, string layerName, string kind, string kindText, string? type, string oidShort, string? handle, string description, int aci)
        {
            LayerKey = layerKey;
            LayerName = layerName;
            Kind = kind;
            KindText = kindText;
            Type = type;
            OidShort = oidShort;
            Handle = handle;
            Description = description;
            Aci = aci;
        }
    }

    public sealed class StatusGroup
    {
        public string LayerKey { get; }
        public string LayerName { get; }
        public IReadOnlyList<StatusRow> Rows { get; }

        public StatusGroup(string layerKey, string layerName, IReadOnlyList<StatusRow> rows)
        {
            LayerKey = layerKey;
            LayerName = layerName;
            Rows = rows;
        }
    }
}
