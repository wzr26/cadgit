using System;
using System.Collections.Generic;
using System.IO;
using System.Windows.Forms;
using Autodesk.AutoCAD.ApplicationServices;
using Autodesk.AutoCAD.DatabaseServices;
using Autodesk.AutoCAD.Runtime;
using CadGit.AutoCAD.Mapping.Presentation;
using CadGit.AutoCAD.Ui;
using CadGit.AutoCAD.Ui.Overlay;
using CadGit.AutoCAD.Wt;
using CadGit.Core;
using CadGit.Core.Net;
using CadGit.Core.Repo;
using CadGit.Core.Sync;
using CadGit.Core.Wt;
using AcApp = Autodesk.AutoCAD.ApplicationServices.Application;

namespace CadGit.AutoCAD.Commands
{
    /// <summary>
    /// `CG_COMMIT`: hộp thoại tick từng thay đổi + lời nhắn bắt buộc (nhớ 10
    /// gần nhất). 3 pha đọc→hỏi→áp (không mở hộp modal khi giữ transaction).
    /// Hoàn toàn cục bộ (chạy được khi mất mạng). Từ chối khi `sync_mismatch`.
    /// </summary>
    public class CommitCommand
    {
        [CommandMethod("CG_COMMIT")]
        public void Commit()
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
                // Pha 1 — đọc (không transaction mở khi hỏi).
                var repo = LocalRepo.Open(repoDir);
                var tree = new AcadWorkingTree(doc.Database);
                StatusResult status;
                try
                {
                    status = StatusService.Compute(repo, tree);
                }
                catch (CoreException ex) when (ex.Code == CoreErrorCode.UnitsMismatch)
                {
                    ed.WriteMessage("\nĐơn vị bản vẽ khác kho bản vẽ. Đổi INSUNITS cho khớp.\n");
                    return;
                }
                catch (CoreException ex) when (ex.Code == CoreErrorCode.SyncMismatch)
                {
                    ed.WriteMessage("\nĐiểm đồng bộ lệch HEAD. Chạy CG_PULL lại trước khi commit.\n");
                    return;
                }
                var layerNames = new Dictionary<string, string>();
                foreach (var pair in tree.ListLayers())
                    layerNames[pair.Key] = pair.Value.Name;
                var rows = new List<CommitRow>();
                foreach (var item in status.Items)
                {
                    string key = item.Layer != null ? item.Layer : (item.OldLayer != null ? item.OldLayer : "?");
                    string name = key;
                    if (layerNames.TryGetValue(key, out string? found) && found != null) name = found;
                    bool canTick = CommitModel.IsCommittable(item.Kind);
                    rows.Add(new CommitRow(item.Id, item.Kind,
                        Mapping.StatusPresentation.KindText(item.Kind), name,
                        Mapping.StatusPresentation.OidShort(item.Oid),
                        Mapping.StatusPresentation.Describe(item.Kind, null, item.Layer, item.OldLayer),
                        item.Handle, canTick, canTick));
                }
                if (rows.Count == 0)
                {
                    ed.WriteMessage("\nKhông có gì để commit.\n");
                    return;
                }
                // Pha 2 — hỏi.
                List<string> ticked;
                string message;
                string? zoomHandle = null;
                using (var dialog = new CommitDialog(rows, RecentMessages.Load()))
                {
                    dialog.RowZoom += (s, handle) => { zoomHandle = handle; };
                    if (AcApp.ShowModalDialog(dialog) != DialogResult.OK) return;
                    ticked = new List<string>(dialog.TickedIds);
                    message = dialog.Message;
                }
                if (zoomHandle != null) ZoomHelper.ZoomToHandle(doc, zoomHandle);
                // Cảnh báo sửa layer của đội khác (P7-05, D48): chỉ cảnh báo, không chặn.
                // Việc kiểm tra cần mạng nên đi qua AsyncRunner; mất mạng hoặc chưa cấu hình
                // thì bỏ qua và commit như cũ (CG_COMMIT vẫn chạy được khi offline).
                var touched = TouchedLayerKeys(status, ticked);
                var tickedCopy = ticked;
                var messageCopy = message;
                if (StartForeignLayerCheck(doc, repo, touched,
                    () => FinishCommit(doc, repo, tickedCopy, messageCopy)))
                    return;
                FinishCommit(doc, repo, ticked, message);
            }
            catch (System.Exception ex)
            {
                ed.WriteMessage("\nLỗi: " + ex.Message + "\n");
                CadGitLog.Error("CG_COMMIT: " + ex.GetType().Name + ": " + ex.Message);
            }
        }

        /// <summary>Khóa layer mà các mục đã tick chạm vào (layer mới và layer cũ).</summary>
        internal static List<string> TouchedLayerKeys(StatusResult status, IReadOnlyCollection<string> ticked)
        {
            var wanted = new HashSet<string>(ticked);
            var keys = new SortedSet<string>(StringComparer.Ordinal);
            foreach (var item in status.Items)
            {
                if (!wanted.Contains(item.Id)) continue;
                if (item.Layer != null) keys.Add(item.Layer);
                if (item.OldLayer != null) keys.Add(item.OldLayer);
            }
            return new List<string>(keys);
        }

        /// <summary>
        /// Hỏi server layer nào trong số đó có chủ khác; có thì hiện cảnh báo và hỏi tiếp hay dừng
        /// (hộp thoại ở pha hỏi, không giữ transaction). Trả `true` nếu đã bắt đầu kiểm tra
        /// bất đồng bộ (khi đó `proceed` được gọi sau, trên luồng chính, nếu người dùng chọn tiếp);
        /// `false` nếu không cần kiểm tra (không có layer, chưa có remote/máy chủ/token).
        /// </summary>
        private static bool StartForeignLayerCheck(Document doc, LocalRepo repo, List<string> touched, Action proceed)
        {
            var settings = PluginSettings.Load();
            string token = CredentialStore.LoadToken() ?? string.Empty;
            if (touched.Count == 0 || repo.Config.Remote == null
                || string.IsNullOrEmpty(settings.ServerUrl) || token.Length == 0)
                return false;
            AsyncRunner.RunWithToken<IReadOnlyList<ForeignLayerInfo>>(
                doc, "cadgit - Kiểm tra chủ sở hữu layer", settings.ServerUrl, token,
                (client, ct, progress) =>
                    new SyncService(client, NullSyncUi.Instance).CheckForeignLayersAsync(repo, touched, ct),
                found => found.Count == 0
                    ? "Không sửa layer của đội khác."
                    : ForeignLayers.Message(found),
                (d, found) =>
                {
                    if (found.Count > 0 && !ForeignLayerDialog.Confirm(ForeignLayers.Message(found), "Vẫn commit?"))
                    {
                        d.Editor.WriteMessage("\nĐã dừng commit theo yêu cầu.\n");
                        return;
                    }
                    proceed();
                },
                clearTokenOn401: false);
            return true;
        }

        /// <summary>Pha 3 của `CG_COMMIT`: áp cục bộ (một transaction AutoCAD trong ApplyOperations).</summary>
        private static void FinishCommit(Document doc, LocalRepo repo, IReadOnlyCollection<string> ticked, string message)
        {
            var ed = doc.Editor;
            try
            {
                SyncGuard.Ensure(doc);
                if (!SyncGuard.Check(doc, "trước CG_COMMIT")) return;
                var settings = PluginSettings.Load();
                if (settings.AuthorId <= 0 || string.IsNullOrEmpty(settings.AuthorName))
                {
                    ed.WriteMessage("\nChưa đăng nhập lần nào (chạy CG_LOGIN trước, cần mạng một lần).\n");
                    return;
                }
                string hash = CommitSelected(doc, repo, ticked, message,
                    new CommitAuthor(settings.AuthorId, settings.AuthorName));
                RecentMessages.Push(message);
                ed.WriteMessage("\nĐã commit " + hash.Substring(0, 8) + ".\n");
                CadGitLog.Info("CG_COMMIT: " + hash.Substring(0, 8));
            }
            catch (System.Exception ex)
            {
                ed.WriteMessage("\nLỗi: " + ex.Message + "\n");
                CadGitLog.Error("CG_COMMIT: " + ex.GetType().Name + ": " + ex.Message);
            }
        }

        /// <summary>
        /// Phần "làm" của `CG_COMMIT` sau khi đã chọn mục + lời nhắn (P5-08
        /// tách khỏi hộp thoại): commit cục bộ rồi QSAVE. Dùng chung với
        /// `CG_SELFTEST`.
        /// </summary>
        internal static string CommitSelected(
            Document doc, LocalRepo repo, IReadOnlyCollection<string> selectedIds,
            string message, CommitAuthor author)
        {
            var tree = new AcadWorkingTree(doc.Database);
            // `CommitAsync` cục bộ, không chạm `_client`; truyền null vì lệnh
            // này cấm mạng.
            var service = new SyncService(null!, NullSyncUi.Instance);
            string hash = AsyncRunner.AwaitLocal(service.CommitAsync(repo, tree, selectedIds, message,
                author, default(System.Threading.CancellationToken)));
            if (repo.Config.AutoSave) CommandHelpers.Qsave(doc);
            return hash;
        }
    }

    internal static class ZoomHelper
    {
        internal static void ZoomToHandle(Document doc, string handle)
        {
            try
            {
                using (doc.LockDocument())
                using (var tr = doc.Database.TransactionManager.StartTransaction())
                {
                    var id = doc.Database.GetObjectId(false, new Handle(Convert.ToInt64(handle, 16)), 0);
                    var entity = (Entity)tr.GetObject(id, OpenMode.ForRead);
                    CommandHelpers.ZoomToExtents(doc, entity.GeometricExtents);
                    tr.Commit();
                }
            }
            catch (System.Exception ex)
            {
                doc.Editor.WriteMessage("\nKhông zoom được: " + ex.Message + "\n");
            }
        }
    }
}
