using System;
using System.Collections.Generic;
using Autodesk.AutoCAD.ApplicationServices;
using Autodesk.AutoCAD.EditorInput;
using Autodesk.AutoCAD.Runtime;

namespace CadGit.AutoCAD.Commands
{
    /// <summary>
    /// `CADGIT`: gõ giống git. `CADGIT` → phím cách → `push` → Enter là chạy
    /// `CG_PUSH`. Danh sách từ khóa bấm được trên dòng lệnh; gõ chữ đầu cũng
    /// được khi không trùng (AutoCAD tự khớp tiền tố duy nhất).
    ///
    /// Cách chạy: dùng `SendStringToExecute` chứ không gọi thẳng hàm, để lệnh
    /// đích vào vòng lặp lệnh của AutoCAD với đúng document context và nhóm
    /// UNDO riêng của nó (hàm đích tự lo khóa/tài liệu như khi gõ `CG_*`).
    /// Mọi lệnh `CG_*` giữ nguyên, `CADGIT` chỉ là lớp gõ tắt.
    /// </summary>
    public class CadGitCommand
    {
        private static readonly (string Keyword, string Command)[] Commands =
        {
            ("Config", "CG_CONFIG"),
            ("Login", "CG_LOGIN"),
            ("Logout", "CG_LOGOUT"),
            ("Init", "CG_INIT"),
            ("Clone", "CG_CLONE"),
            ("Add", "CG_ADD"),
            ("Untrack", "CG_UNTRACK"),
            ("Status", "CG_STATUS"),
            ("Commit", "CG_COMMIT"),
            ("Log", "CG_LOG"),
            ("Diff", "CG_DIFF"),
            ("Revert", "CG_REVERT"),
            ("Blame", "CG_BLAME"),
            ("Fetch", "CG_FETCH"),
            ("Pull", "CG_PULL"),
            ("Push", "CG_PUSH"),
            ("Resolve", "CG_RESOLVE"),
            ("Branch", "CG_BRANCH"),
            ("Switch", "CG_SWITCH"),
            ("Merge", "CG_MERGE"),
            ("Cleanup", "CG_CLEANUP"),
            ("Panel", "CG_PANEL"),
        };

        [CommandMethod("CADGIT")]
        public void Run()
        {
            var doc = Application.DocumentManager.MdiActiveDocument;
            if (doc == null) return;
            var ed = doc.Editor;
            try
            {
                var options = new PromptKeywordOptions("\nLệnh cadgit");
                foreach (var entry in Commands)
                    options.Keywords.Add(entry.Keyword, entry.Keyword, entry.Keyword + " (" + entry.Command + ")");
                var result = ed.GetKeywords(options);
                if (result.Status != PromptStatus.OK) return;

                string? command = Lookup(result.StringResult);
                if (command == null) return;
                CadGitLog.Info("CADGIT " + result.StringResult + " -> " + command);
                doc.SendStringToExecute("_." + command + " ", true, false, true);
            }
            catch (System.Exception ex)
            {
                ed.WriteMessage("\nLỗi: " + ex.Message + "\n");
                CadGitLog.Error("CADGIT: " + ex.GetType().Name + ": " + ex.Message);
            }
        }

        private static string? Lookup(string keyword)
        {
            foreach (var entry in Commands)
            {
                if (string.Equals(entry.Keyword, keyword, StringComparison.OrdinalIgnoreCase))
                    return entry.Command;
            }
            return null;
        }
    }
}
