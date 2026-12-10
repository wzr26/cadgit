using System;
using System.Collections.Generic;
using CadGit.Core.Wt;

namespace CadGit.AutoCAD.Mapping.Presentation
{
    /// <summary>Một dòng trong hộp Commit (thuần, test được).</summary>
    public sealed class CommitRow
    {
        public string Id { get; }
        public string Kind { get; }
        public string KindText { get; }
        public string LayerName { get; }
        public string OidShort { get; }
        public string Description { get; }
        public string? Handle { get; }

        /// <summary>Có ô tick không (`unsupported`/`conflicted` thì không).</summary>
        public bool CanTick { get; }

        /// <summary>Tick mặc định: mọi `new/modified/moved/deleted/layer-modified`.</summary>
        public bool Ticked { get; set; }

        public CommitRow(string id, string kind, string kindText, string layerName, string oidShort, string description, string? handle, bool canTick, bool ticked)
        {
            Id = id;
            Kind = kind;
            KindText = kindText;
            LayerName = layerName;
            OidShort = oidShort;
            Description = description;
            Handle = handle;
            CanTick = canTick;
            Ticked = ticked;
        }
    }

    /// <summary>Mô hình hộp Commit từ `StatusItem` (không chạm AutoCAD).</summary>
    public static class CommitModel
    {
        public static bool IsCommittable(string kind) =>
            kind == StatusKind.New || kind == StatusKind.Modified || kind == StatusKind.Moved ||
            kind == StatusKind.Deleted || kind == StatusKind.LayerModified;

        public static IReadOnlyList<CommitRow> BuildRows(
            IEnumerable<StatusItem> items, IDictionary<string, string> layerNames)
        {
            var rows = new List<CommitRow>();
            foreach (var item in items)
            {
                string key = item.Layer != null ? item.Layer : (item.OldLayer != null ? item.OldLayer : "?");
                string name = key;
                if (layerNames.TryGetValue(key, out string? found) && found != null) name = found;
                bool canTick = IsCommittable(item.Kind);
                rows.Add(new CommitRow(
                    item.Id,
                    item.Kind,
                    StatusPresentation.KindText(item.Kind),
                    name,
                    StatusPresentation.OidShort(item.Oid),
                    StatusPresentation.Describe(item.Kind, TypeNameOf(item), item.Layer, item.OldLayer),
                    item.Handle,
                    canTick,
                    canTick));
            }
            return rows;
        }

        private static string? TypeNameOf(StatusItem item)
        {
            // Loại suy từ Id (`handle:`/`oid:`/`layer:`) khi không có blob:
            // không bịa — để null cho Describe dùng "object"/"layer".
            return null;
        }

        /// <summary>Kiểm tra trước commit: ít nhất 1 tick + lời nhắn bắt buộc.</summary>
        public static string? Validate(IEnumerable<CommitRow> rows, string message)
        {
            bool any = false;
            foreach (var row in rows)
            {
                if (row.Ticked && row.CanTick) { any = true; break; }
            }
            if (!any) return "Hãy tick ít nhất một thay đổi.";
            if (string.IsNullOrWhiteSpace(message)) return "Lời nhắn commit bắt buộc.";
            return null;
        }
    }
}
