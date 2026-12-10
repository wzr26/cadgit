using System;
using System.Collections.Generic;
using System.IO;
using System.Windows.Forms;
using Autodesk.AutoCAD.ApplicationServices;
using Autodesk.AutoCAD.EditorInput;
using Autodesk.AutoCAD.Runtime;
using CadGit.AutoCAD.Wt;
using CadGit.Core;
using CadGit.Core.Repo;
using CadGit.Core.Sync;
using CadGit.Core.Wt;
using AcApp = Autodesk.AutoCAD.ApplicationServices.Application;

namespace CadGit.AutoCAD.Commands
{
    /// <summary>
    /// `CG_REVERT`: chọn entity (pick) hoặc layer (từ khóa) → bỏ thay đổi cục
    /// bộ về HEAD (`RevertService` + `ApplyOperations` MỘT transaction AutoCAD,
    /// hoàn tác được bằng `U`); xác nhận trước khi làm. Hoàn toàn cục bộ.
    /// </summary>
    public class RevertCommand
    {
        [CommandMethod("CG_REVERT")]
        public void Revert()
        {
            var doc = AcApp.DocumentManager.MdiActiveDocument;
            if (doc == null) return;
            var ed = doc.Editor;
            try
            {
                if (!CommandHelpers.IsSaved(doc))
                {
                    ed.WriteMessage("\nHãy Save As bản vẽ trước.\n");
                    return;
                }
                string repoDir = CommandHelpers.RepoDirOf(doc.Name);
                if (!Directory.Exists(repoDir))
                {
                    ed.WriteMessage("\nBản vẽ chưa có kho. Chạy CG_INIT hoặc CG_CLONE trước.\n");
                    return;
                }
                var repo = LocalRepo.Open(repoDir);
                var tree = new AcadWorkingTree(doc.Database);
                StatusResult status;
                try
                {
                    status = StatusService.Compute(repo, tree);
                }
                catch (CoreException ex) when (ex.Code == CoreErrorCode.SyncMismatch)
                {
                    ed.WriteMessage("\nĐiểm đồng bộ lệch HEAD. Chạy CG_PULL lại trước.\n");
                    return;
                }
                if (status.Items.Count == 0)
                {
                    ed.WriteMessage("\nKhông có gì để revert.\n");
                    return;
                }
                // Chọn: pick entity, hoặc nhập KEY layer, hoặc tất cả.
                var modeOptions = new PromptKeywordOptions("\nRevert theo [Entity/Layer/Tất cả]: ", "Entity Layer Tatca");
                modeOptions.Keywords.Default = "Entity";
                var modeResult = ed.GetKeywords(modeOptions);
                if (modeResult.Status != PromptStatus.OK) return;
                List<string> ids = new List<string>();
                if (modeResult.StringResult == "Tatca")
                {
                    foreach (var item in status.Items)
                    {
                        if (item.Kind != StatusKind.Unsupported && item.Kind != StatusKind.Conflicted)
                            ids.Add(item.Id);
                    }
                }
                else if (modeResult.StringResult == "Layer")
                {
                    var keyOptions = new PromptStringOptions("\nKEY layer cần revert: ");
                    keyOptions.AllowSpaces = false;
                    var keyResult = ed.GetString(keyOptions);
                    if (keyResult.Status != PromptStatus.OK || string.IsNullOrWhiteSpace(keyResult.StringResult))
                        return;
                    string key = keyResult.StringResult.Trim();
                    foreach (var item in status.Items)
                    {
                        if ((item.Layer == key || item.OldLayer == key) &&
                            item.Kind != StatusKind.Unsupported && item.Kind != StatusKind.Conflicted)
                            ids.Add(item.Id);
                    }
                    if (ids.Count == 0)
                    {
                        ed.WriteMessage("\nLayer " + key + " không có thay đổi nào revert được.\n");
                        return;
                    }
                }
                else
                {
                    var selOptions = new PromptSelectionOptions();
                    selOptions.MessageForAdding = "\nChọn entity cần revert: ";
                    var pick = ed.GetSelection(selOptions);
                    if (pick.Status != PromptStatus.OK) return;
                    var handles = HandlesOf(pick);
                    var byHandle = new Dictionary<string, StatusItem>();
                    foreach (var item in status.Items)
                    {
                        if (item.Handle != null && !byHandle.ContainsKey(item.Handle))
                            byHandle[item.Handle] = item;
                    }
                    foreach (var handle in handles)
                    {
                        if (byHandle.TryGetValue(handle, out StatusItem? item) &&
                            item.Kind != StatusKind.Unsupported && item.Kind != StatusKind.Conflicted)
                            ids.Add(item.Id);
                    }
                    if (ids.Count == 0)
                    {
                        ed.WriteMessage("\nEntity đã chọn không có thay đổi nào revert được.\n");
                        return;
                    }
                }
                var answer = MessageBox.Show(
                    "Bỏ " + ids.Count + " thay đổi đã chọn, đưa về HEAD? Không hoàn tác được ngoài lệnh U.",
                    "cadgit - CG_REVERT",
                    MessageBoxButtons.YesNo,
                    MessageBoxIcon.Warning);
                if (answer != DialogResult.Yes) return;
                RevertIds(doc, repo, ids);
            }
            catch (System.Exception ex)
            {
                ed.WriteMessage("\nLỗi: " + ex.Message + "\n");
                CadGitLog.Error("CG_REVERT: " + ex.GetType().Name + ": " + ex.Message);
            }
        }

        /// <summary>Revert các mục theo Id (dùng cho CG_REVERT + CG_LOG).</summary>
        public static void RevertIds(Document doc, LocalRepo repo, IReadOnlyList<string> ids)
        {
            var ed = doc.Editor;
            if (ids.Count == 0)
            {
                ed.WriteMessage("\nKhông có mục nào được chọn.\n");
                return;
            }
            var tree = new AcadWorkingTree(doc.Database);
            // `RevertAsync` cục bộ: tính + áp trong một transaction AutoCAD
            // (nằm trong LockDocument nên cùng nhóm UNDO; AwaitLocal như CG_COMMIT).
            var service = new SyncService(null!, NullSyncUi.Instance);
            IReadOnlyList<CadGit.Core.Wt.WtOperation> ops;
            using (doc.LockDocument())
            {
                ops = AsyncRunner.AwaitLocal(service.RevertAsync(repo, tree, ids, default(System.Threading.CancellationToken)));
            }
            ed.WriteMessage("\nĐã revert " + ops.Count + " thao tác về HEAD (U để hoàn tác).\n");
            CadGitLog.Info("CG_REVERT: " + ids.Count);
        }

        private static List<string> HandlesOf(PromptSelectionResult pick)
        {
            var handles = new List<string>();
            if (pick.Value == null) return handles;
            foreach (Autodesk.AutoCAD.DatabaseServices.ObjectId id in pick.Value.GetObjectIds())
                handles.Add(id.Handle.ToString());
            return handles;
        }
    }
}
