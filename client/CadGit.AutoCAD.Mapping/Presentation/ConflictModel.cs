using System.Collections.Generic;
using CadGit.Core;

namespace CadGit.AutoCAD.Mapping.Presentation
{
    /// <summary>
    /// Mô hình hiển thị xung đột cho palette CG_RESOLVE (thuần, test được):
    /// văn bản từng loại, ba lựa chọn hợp lệ cho từng loại.
    ///
    /// - `edit-edit`/`add-add`: cả ba (giữ tôi / lấy họ / giữ cả hai).
    /// - `delete-edit`/`edit-delete`: chỉ giữ/take (giữ-cả-hai vô nghĩa khi
    ///   một bên đã xóa — cấm để khỏi nhập nhằng).
    /// - `layer-layer`/`layer-props`: chỉ giữ/take.
    /// </summary>
    public static class ConflictModel
    {
        public static string KindText(string kind)
        {
            switch (kind)
            {
                case ConflictKind.AddAdd: return "Thêm–thêm";
                case ConflictKind.DeleteEdit: return "Xóa–sửa";
                case ConflictKind.EditDelete: return "Sửa–xóa";
                case ConflictKind.EditEdit: return "Sửa–sửa";
                case ConflictKind.LayerLayer: return "Layer–layer";
                case ConflictKind.LayerProps: return "Thuộc tính layer";
                default: return kind;
            }
        }

        public static string ChoiceText(ConflictChoice choice)
        {
            switch (choice)
            {
                case ConflictChoice.KeepOurs: return "Giữ của tôi";
                case ConflictChoice.TakeTheirs: return "Lấy của họ";
                case ConflictChoice.KeepBoth: return "Giữ cả hai";
                default: return choice.ToString();
            }
        }

        public static IReadOnlyList<ConflictChoice> ValidChoices(string kind)
        {
            if (kind == ConflictKind.EditEdit || kind == ConflictKind.AddAdd)
                return new[] { ConflictChoice.KeepOurs, ConflictChoice.TakeTheirs, ConflictChoice.KeepBoth };
            return new[] { ConflictChoice.KeepOurs, ConflictChoice.TakeTheirs };
        }

        public static string Describe(string? oid, string? layer, string kind)
        {
            string what = oid != null ? "object " + StatusPresentation.OidShort(oid) : "layer " + (layer ?? "?");
            switch (kind)
            {
                case ConflictKind.AddAdd: return what + " cùng thêm ở hai bên";
                case ConflictKind.DeleteEdit: return what + " bên xóa, bên sửa";
                case ConflictKind.EditDelete: return what + " bên sửa, bên xóa";
                case ConflictKind.EditEdit: return what + " sửa ở cả hai bên";
                case ConflictKind.LayerLayer: return "layer " + (layer ?? "?") + " thêm ở cả hai bên khác nhau";
                case ConflictKind.LayerProps: return "thuộc tính layer " + (layer ?? "?") + " đổi ở cả hai bên";
                default: return what + " " + kind;
            }
        }

        /// <summary>Khóa lựa chọn cho `ResolveAsync` (`oid` hoặc `layer:KEY`).</summary>
        public static string ChoiceKey(string? oid, string? layer) =>
            oid != null ? oid : ("layer:" + (layer ?? "?"));
    }
}
