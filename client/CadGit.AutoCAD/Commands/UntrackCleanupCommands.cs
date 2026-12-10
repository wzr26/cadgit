using System;
using System.IO;
using Autodesk.AutoCAD.ApplicationServices;
using Autodesk.AutoCAD.Runtime;
using CadGit.AutoCAD.Wt;
using CadGit.Core.Repo;
using AcApp = Autodesk.AutoCAD.ApplicationServices.Application;

namespace CadGit.AutoCAD.Commands
{
    /// <summary>
    /// `CG_UNTRACK`: bỏ theo dõi layer (object ở lại bản vẽ; commit sau ghi
    /// chúng là `deleted` khỏi repo — plan §4). `CG_CLEANUP`: gỡ trạng thái
    /// kẹt (hủy merge dở, xóa tô màu tạm, kiểm lại sync.json với NOD).
    /// </summary>
    public class UntrackCleanupCommands
    {
        [CommandMethod("CG_UNTRACK")]
        public void Untrack()
        {
            var doc = AcApp.DocumentManager.MdiActiveDocument;
            if (doc == null) return;
            var ed = doc.Editor;
            try
            {
                string? repoDir = FetchPushCommands.RequireRepo(doc);
                if (repoDir == null) return;
                var repo = LocalRepo.Open(repoDir);
                if (repo.Config.TrackedLayers.Count == 0)
                {
                    ed.WriteMessage("\nKhông còn layer nào được theo dõi.\n");
                    return;
                }
                var entries = new System.Collections.Generic.List<(string Key, string Name)>();
                var tree = new AcadWorkingTree(doc.Database);
                var layers = tree.ListLayers();
                foreach (var key in repo.Config.TrackedLayers)
                {
                    string name = key;
                    if (layers.TryGetValue(key, out CadGit.Core.LayerInfo? info) && info != null)
                        name = info.Name;
                    entries.Add((key, name));
                }
                using (var dialog = new Ui.LayerPickerDialog(entries, "cadgit - Bỏ theo dõi layer"))
                {
                    if (AcApp.ShowModalDialog(dialog) != System.Windows.Forms.DialogResult.OK) return;
                    foreach (string key in dialog.SelectedKeys)
                        repo.Config.TrackedLayers.Remove(key);
                    repo.SaveConfig();
                    ed.WriteMessage("\nĐã bỏ theo dõi " + dialog.SelectedKeys.Count + " layer (commit sau ghi deleted).\n");
                    CadGitLog.Info("CG_UNTRACK: -" + dialog.SelectedKeys.Count);
                }
            }
            catch (System.Exception ex)
            {
                ed.WriteMessage("\nLỗi: " + ex.Message + "\n");
                CadGitLog.Error("CG_UNTRACK: " + ex.GetType().Name + ": " + ex.Message);
            }
        }

        [CommandMethod("CG_CLEANUP")]
        public void Cleanup()
        {
            var doc = AcApp.DocumentManager.MdiActiveDocument;
            if (doc == null) return;
            var ed = doc.Editor;
            try
            {
                string? repoDir = FetchPushCommands.RequireRepo(doc);
                if (repoDir == null) return;
                var repo = LocalRepo.Open(repoDir);
                repo.WriteMergeHead(null);
                repo.WriteConflicts(new System.Collections.Generic.List<CadGit.Core.Conflict>());
                var ui = Ui.DocUiRegistry.Get(doc);
                ui.StatusOverlay.Clear();
                ui.DiffOverlay.Clear();
                ui.LogOverlay.Clear();
                bool ok = SyncGuard.Check(doc, "sau CG_CLEANUP");
                ed.WriteMessage(ok
                    ? "\nĐã dọn: hết merge dở, hết tô màu tạm, sync khớp.\n"
                    : "\nĐã dọn merge dở và tô màu; sync vẫn lệch (đã hỏi áp lại).\n");
                CadGitLog.Info("CG_CLEANUP");
            }
            catch (System.Exception ex)
            {
                ed.WriteMessage("\nLỗi: " + ex.Message + "\n");
                CadGitLog.Error("CG_CLEANUP: " + ex.GetType().Name + ": " + ex.Message);
            }
        }
    }
}
