using System.Windows.Forms;

namespace CadGit.AutoCAD
{
    /// <summary>
    /// Hộp thoại cảnh báo "sửa layer của đội khác" (P7-05, D48): chỉ cảnh báo, người dùng chọn
    /// tiếp thì làm bình thường. Chỉ gọi ở pha hỏi, KHÔNG khi đang giữ transaction
    /// (AGENTS.md mục 10). Nút mặc định là "Không" để bấm Enter nhầm thì dừng, không mất gì.
    /// </summary>
    internal static class ForeignLayerDialog
    {
        /// <returns>`true` = tiếp tục, `false` = dừng.</returns>
        internal static bool Confirm(string warning, string question)
        {
            var answer = MessageBox.Show(
                warning + "\n\n" + question,
                "cadgit - Layer của đội khác",
                MessageBoxButtons.YesNo,
                MessageBoxIcon.Warning,
                MessageBoxDefaultButton.Button2);
            return answer == DialogResult.Yes;
        }
    }
}
