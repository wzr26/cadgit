using System;
using System.Collections.Generic;
using System.IO;
using Autodesk.AutoCAD.ApplicationServices;
using Autodesk.AutoCAD.DatabaseServices;
using Autodesk.AutoCAD.Runtime;
using CadGit.AutoCAD.Mapping;
using CadGit.AutoCAD.Ui;
using CadGit.AutoCAD.Ui.Overlay;
using CadGit.AutoCAD.Wt;
using CadGit.Core;
using CadGit.Core.Repo;
using CadGit.Core.Wt;
using Newtonsoft.Json.Linq;
using AcApp = Autodesk.AutoCAD.ApplicationServices.Application;

namespace CadGit.AutoCAD.Commands
{
    /// <summary>
    /// `CG_STATUS`: palette không modal liệt kê thay đổi nhóm theo layer
    /// (trạng thái, kiểu, oid rút gọn, mô tả); bấm dòng zoom + tô sáng;
    /// cảnh báo `unsupported` (đếm theo loại) + `sync_mismatch`; nút Làm mới.
    /// KHÔNG GỌI MẠNG (rà code: file này không dùng `CadGitClient`).
    /// Trạng thái palette/tô màu khóa theo từng bản vẽ (`DocUiRegistry`).
    /// </summary>
    public class StatusCommand
    {
        [CommandMethod("CG_STATUS")]
        public void Status()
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
                SyncGuard.Ensure(doc);
                if (!SyncGuard.Check(doc, "trước CG_STATUS")) return;
                Refresh(doc);
            }
            catch (CoreException ex) when (ex.Code == CoreErrorCode.UnitsMismatch)
            {
                ed.WriteMessage("\nĐơn vị bản vẽ khác kho bản vẽ (sai 1000 lần nếu cố). Đổi INSUNITS cho khớp.\n");
                CadGitLog.Warn("CG_STATUS: units_mismatch");
            }
            catch (CoreException ex) when (ex.Code == CoreErrorCode.SyncMismatch)
            {
                ed.WriteMessage("\nĐiểm đồng bộ lệch HEAD (mở DWG chưa Save sau pull?). Chạy CG_PULL lại.\n");
                CadGitLog.Warn("CG_STATUS: sync_mismatch");
            }
            catch (System.Exception ex)
            {
                ed.WriteMessage("\nLỗi: " + ex.Message + "\n");
                CadGitLog.Error("CG_STATUS: " + ex.GetType().Name + ": " + ex.Message);
            }
        }

        private static void Refresh(Document doc)
        {
            string repoDir = CommandHelpers.RepoDirOf(doc.Name);
            if (!Directory.Exists(repoDir))
            {
                doc.Editor.WriteMessage("\nBản vẽ chưa có kho. Chạy CG_INIT hoặc CG_CLONE trước.\n");
                return;
            }
            var repo = LocalRepo.Open(repoDir);
            var tree = new AcadWorkingTree(doc.Database);
            StatusResult result = StatusService.Compute(repo, tree);

            var layerNames = new Dictionary<string, string>();
            foreach (var pair in tree.ListLayers())
                layerNames[pair.Key] = pair.Value.Name;
            var rows = new List<(string Kind, string? Type, string? Layer, string? OldLayer, string? Oid, string? Handle)>();
            foreach (var item in result.Items)
                rows.Add((item.Kind, TypeOf(repo, item), item.Layer, item.OldLayer, item.Oid, item.Handle));
            var groups = StatusPresentation.GroupByLayer(rows, layerNames);

            var unsupported = new Dictionary<string, int>();
            foreach (var item in result.Items)
            {
                if (item.Kind == StatusKind.Unsupported)
                {
                    string type = TypeOf(repo, item) ?? "?";
                    unsupported[type] = unsupported.TryGetValue(type, out int n) ? n + 1 : 1;
                }
            }
            var summaryParts = new List<string>();
            foreach (var pair in unsupported)
                summaryParts.Add(pair.Value + " " + pair.Key);
            string unsupportedSummary = summaryParts.Count == 0
                ? string.Empty
                : "Kiểu chưa hỗ trợ (" + string.Join(", ", summaryParts) + "): không version, vẫn mở được.";

            var ui = DocUiRegistry.Get(doc);
            ui.StatusOverlay.Clear();
            if (ui.Status == null)
            {
                ui.Status = new StatusPalette();
                ui.Status.RefreshClicked += (s, e) =>
                {
                    var active = AcApp.DocumentManager.MdiActiveDocument;
                    if (active != null) Refresh(active);
                };
                ui.Status.RowActivated += (s, handle) =>
                {
                    var active = AcApp.DocumentManager.MdiActiveDocument;
                    if (active != null) ZoomTo(active, DocUiRegistry.Get(active).StatusOverlay, handle);
                };
                ui.Status.Closed += (s, e) =>
                {
                    var active = AcApp.DocumentManager.MdiActiveDocument;
                    if (active != null)
                    {
                        var state = DocUiRegistry.Get(active);
                        state.StatusOverlay.Clear();
                        if (state.Status != null) state.Status.Dispose();
                        state.Status = null;
                    }
                };
            }
            ui.Status.Show(groups, result.Warnings, unsupportedSummary);
            doc.Editor.WriteMessage("\nTrạng thái: " + result.Items.Count + " mục" +
                (result.Warnings.Count == 0 ? "" : ", " + result.Warnings.Count + " cảnh báo") + ".\n");
        }

        private static string? TypeOf(LocalRepo repo, StatusItem item)
        {
            // Loại entity từ blob trong kho (đã xóa/không hỗ trợ/layer không có blob).
            string? hash = item.Blob ?? item.OldBlob;
            if (hash == null) return null;
            try
            {
                var stored = repo.Objects.Get(hash);
                var blob = JObject.Parse(stored.Body);
                if (blob["type"] is JValue v && v.Type == JTokenType.String)
                    return (string)v.Value!;
            }
            catch (System.Exception)
            {
            }
            return null;
        }

        private static void ZoomTo(Document doc, TransientOverlay overlay, string handle)
        {
            var ed = doc.Editor;
            try
            {
                if (string.IsNullOrEmpty(handle)) return;
                using (doc.LockDocument())
                using (var tr = doc.Database.TransactionManager.StartTransaction())
                {
                    var id = doc.Database.GetObjectId(false, new Handle(Convert.ToInt64(handle, 16)), 0);
                    var entity = (Entity)tr.GetObject(id, OpenMode.ForRead);
                    Extents3d extents;
                    try
                    {
                        extents = entity.GeometricExtents;
                    }
                    catch (Autodesk.AutoCAD.Runtime.Exception ex)
                    {
                        ed.WriteMessage("\nKhông lấy được khung entity: " + ex.Message + "\n");
                        tr.Commit();
                        return;
                    }
                    CommandHelpers.ZoomToExtents(doc, extents);
                    overlay.Clear();
                    overlay.Highlight(entity);
                    tr.Commit();
                }
            }
            catch (System.Exception ex)
            {
                ed.WriteMessage("\nKhông zoom được: " + ex.Message + "\n");
            }
        }
    }
}
