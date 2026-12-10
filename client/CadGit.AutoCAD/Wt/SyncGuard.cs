using System;
using System.Collections.Generic;
using System.IO;
using Autodesk.AutoCAD.ApplicationServices;
using Autodesk.AutoCAD.DatabaseServices;
using CadGit.AutoCAD.Ui;
using CadGit.AutoCAD.Wt;
using CadGit.Core.Repo;
using CadGit.Core.Wt;
using AcApp = Autodesk.AutoCAD.ApplicationServices.Application;

namespace CadGit.AutoCAD.Wt
{
    /// <summary>
    /// Phát hiện lệch điểm đồng bộ (kịch bản S14): so `syncCommit` trong NOD
    /// với `sync.json` khi mở bản vẽ, trước `CG_STATUS`/`CG_COMMIT`, và khi
    /// nghe `CommandEnded` của `U`/`UNDO`/`REDO`. Lệch thì cảnh báo + đề nghị
    /// "Áp lại HEAD" (`ApplyPlanner`), vì `U` chỉ hoàn tác trong bản vẽ còn
    /// `.cadgit` ở ngoài (không tin trạng thái nhớ trong bộ nhớ).
    ///
    /// Đăng ký/hủy đúng lúc theo từng `Document` (không rò khi đóng bản vẽ).
    /// </summary>
    public static class SyncGuard
    {
        private static readonly HashSet<Document> Subscribed = new HashSet<Document>();
        private static bool _globalSubscribed;

        public static void Ensure(Document doc)
        {
            lock (Subscribed)
            {
                if (!_globalSubscribed)
                {
                    _globalSubscribed = true;
                    AcApp.DocumentManager.DocumentCreated += OnDocumentCreated;
                }
                if (Subscribed.Contains(doc)) return;
                Subscribed.Add(doc);
                doc.CommandEnded += OnCommandEnded;
            }
            CheckOnOpen(doc);
        }

        private static void OnDocumentCreated(object sender, DocumentCollectionEventArgs e)
        {
            if (e.Document != null) CheckOnOpen(e.Document);
        }

        private static void OnCommandEnded(object sender, CommandEventArgs e)
        {
            string name = (e.GlobalCommandName ?? string.Empty).ToUpperInvariant();
            if (name != "U" && name != "UNDO" && name != "REDO") return;
            var doc = AcApp.DocumentManager.MdiActiveDocument;
            if (doc == null) return;
            Check(doc, "sau UNDO/REDO");
        }

        private static void CheckOnOpen(Document doc)
        {
            try
            {
                if (!Commands.CommandHelpers.IsSaved(doc)) return;
                Check(doc, "khi mở bản vẽ");
            }
            catch (System.Exception ex)
            {
                CadGitLog.Warn("SyncGuard open drawing: " + ex.Message);
            }
        }

        /// <summary>
        /// So NOD với `sync.json`; lệch thì hỏi "Áp lại HEAD". Trả false khi
        /// lệch mà người dùng từ chối (caller dừng lại).
        /// </summary>
        public static bool Check(Document doc, string when)
        {
            string repoDir;
            try
            {
                if (!Commands.CommandHelpers.IsSaved(doc)) return true;
                repoDir = Commands.CommandHelpers.RepoDirOf(doc.Name);
                if (!Directory.Exists(repoDir)) return true;
            }
            catch (System.Exception)
            {
                return true;
            }
            string? nodCommit;
            string? fileCommit;
            try
            {
                var tree = new AcadWorkingTree(doc.Database);
                nodCommit = tree.ReadSyncCommit();
                var repo = LocalRepo.Open(repoDir);
                fileCommit = repo.ReadSync().Commit;
            }
            catch (System.Exception ex)
            {
                CadGitLog.Warn("SyncGuard read: " + ex.Message);
                return true;
            }
            if (nodCommit == fileCommit) return true;
            doc.Editor.WriteMessage("\nCảnh báo (" + when + "): điểm đồng bộ trong bản vẽ (" +
                Short(nodCommit) + ") lệch với .cadgit (" + Short(fileCommit) + ").\n");
            CadGitLog.Warn("SyncGuard mismatch: nod=" + Short(nodCommit) + " file=" + Short(fileCommit));
            return AskReapply(doc, repoDir);
        }

        private static bool AskReapply(Document doc, string repoDir)
        {
            using (var dialog = new Ui.SyncMismatchDialog())
            {
                if (AcApp.ShowModalDialog(dialog) != System.Windows.Forms.DialogResult.Yes) return false;
            }
            try
            {
                var repo = LocalRepo.Open(repoDir);
                var head = repo.Refs.ReadHead().Hash;
                if (head == null)
                {
                    doc.Editor.WriteMessage("\nKho chưa có commit nào.\n");
                    return false;
                }
                var tree = new AcadWorkingTree(doc.Database);
                var snapshot = repo.LoadSnapshot(head);
                var plan = ApplyPlanner.Plan(
                    tree.ListEntities(repo.Config.TrackedLayers), tree.ListLayers(), snapshot,
                    hash => repo.Objects.Has(hash) ? repo.Objects.Get(hash).Body : null);
                using (doc.LockDocument())
                {
                    tree.ApplyOperations(plan);
                    tree.WriteSyncCommit(head);
                }
                repo.WriteSync(new SyncState { Commit = head });
                doc.Editor.WriteMessage("\nĐã áp lại HEAD.\n");
                CadGitLog.Info("SyncGuard reapply HEAD");
                return true;
            }
            catch (System.Exception ex)
            {
                doc.Editor.WriteMessage("\nLỗi áp lại HEAD: " + ex.Message + "\n");
                return false;
            }
        }

        private static string Short(string? hash) =>
            hash == null || hash.Length == 0 ? "(trống)" : (hash.Length <= 8 ? hash : hash.Substring(0, 8));
    }
}
