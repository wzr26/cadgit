using System;
using System.Collections.Generic;
using System.IO;
using System.Windows.Forms;
using Autodesk.AutoCAD.ApplicationServices;
using Autodesk.AutoCAD.DatabaseServices;
using Autodesk.AutoCAD.Runtime;
using CadGit.AutoCAD.Mapping;
using CadGit.AutoCAD.Mapping.Presentation;
using CadGit.AutoCAD.Ui;
using CadGit.AutoCAD.Ui.Overlay;
using CadGit.AutoCAD.Wt;
using CadGit.Core;
using CadGit.Core.Repo;
using CadGit.Core.Sync;
using CadGit.Core.Wt;
using Newtonsoft.Json.Linq;
using AcApp = Autodesk.AutoCAD.ApplicationServices.Application;

namespace CadGit.AutoCAD.Commands
{
    /// <summary>
    /// `CG_RESOLVE`: palette xung đột (sửa–sửa, xóa–sửa, sửa–xóa, layer–layer,
    /// layer-props); chọn dòng tô sáng bản mình (tím) + bóng bản họ + zoom;
    /// giữ/take/keep-both theo loại; hết thì nhắn merge → commit hai cha.
    /// </summary>
    public class ResolveCommand
    {
        [CommandMethod("CG_RESOLVE")]
        public void Resolve()
        {
            var doc = AcApp.DocumentManager.MdiActiveDocument;
            if (doc == null) return;
            var ed = doc.Editor;
            try
            {
                string? repoDir = FetchPushCommands.RequireRepo(doc);
                if (repoDir == null) return;
                var repo = LocalRepo.Open(repoDir);
                OpenPalette(doc, repo);
            }
            catch (System.Exception ex)
            {
                ed.WriteMessage("\nLỗi: " + ex.Message + "\n");
                CadGitLog.Error("CG_RESOLVE: " + ex.GetType().Name + ": " + ex.Message);
            }
        }

        public static void OpenPalette(Document doc, LocalRepo repo)
        {
            var session = MergeSession.Load(repo);
            if (session == null)
            {
                doc.Editor.WriteMessage("\nKhông có merge nào đang dở.\n");
                return;
            }
            var ui = DocUiRegistry.Get(doc);
            if (ui.Log != null) { ui.Log.Dispose(); ui.Log = null; }
            var palette = new ResolvePalette();
            var rows = BuildRows(session);
            var choices = new Dictionary<string, ConflictChoice>();
            palette.RowSelected += (s, key) => Preview(doc, repo, session, key);
            palette.ApplyClicked += (s, e) =>
            {
                CollectChoices(palette, rows, choices);
                ApplyChoices(doc, repo, rows, choices);
                var remaining = MergeSession.Load(repo);
                if (remaining == null || remaining.Conflicts.Count == 0)
                    FinishMerge(doc, repo);
                else
                    OpenPalette(doc, repo);
            };
            palette.Closed += (s, e) => palette.Dispose();
            palette.Show(rows);
            doc.Editor.WriteMessage("\nCòn " + rows.Count + " xung đột. Chọn dòng để xem, chọn cách giải rồi Áp dụng.\n");
        }

        private static List<ConflictRow> BuildRows(MergeSession session)
        {
            var rows = new List<ConflictRow>();
            foreach (var conflict in session.Conflicts)
            {
                rows.Add(new ConflictRow(
                    ConflictModel.ChoiceKey(conflict.Oid, conflict.Layer),
                    ConflictModel.KindText(conflict.Kind),
                    ConflictModel.Describe(conflict.Oid, conflict.Layer, conflict.Kind),
                    ConflictModel.ValidChoices(conflict.Kind)));
            }
            return rows;
        }

        private static void CollectChoices(ResolvePalette palette, List<ConflictRow> rows, Dictionary<string, ConflictChoice> choices)
        {
            foreach (var row in rows)
            {
                if (row.Choice.HasValue) choices[row.Key] = row.Choice.Value;
            }
        }

        private static void Preview(Document doc, LocalRepo repo, MergeSession session, string key)
        {
            try
            {
                var ui = DocUiRegistry.Get(doc);
                ui.DiffOverlay.Clear();
                // Bản của mình trong bản vẽ (tím) + bóng bản của họ.
                var tree = new AcadWorkingTree(doc.Database);
                string? handle = FindHandle(tree, repo, key);
                using (doc.LockDocument())
                using (var tr = doc.Database.TransactionManager.StartTransaction())
                {
                    if (handle != null)
                    {
                        var id = doc.Database.GetObjectId(false, new Handle(Convert.ToInt64(handle, 16)), 0);
                        var entity = (Entity)tr.GetObject(id, OpenMode.ForRead);
                        CommandHelpers.ZoomToExtents(doc, entity.GeometricExtents);
                        ui.DiffOverlay.Highlight(entity);
                    }
                    var theirs = LoadTheirsBlob(repo, session, key);
                    if (theirs != null)
                    {
                        var layerTable = (LayerTable)tr.GetObject(doc.Database.LayerTableId, OpenMode.ForRead);
                        var ghost = AcadWriter.Create(
                            (string)theirs["type"]!, (JObject)theirs["geom"]!, (JObject)theirs["props"]!,
                            doc.Database, tr, layerTable["0"]);
                        ui.DiffOverlay.Ghost(ghost, StatusPresentation.TransientAci.Conflict);
                    }
                    tr.Commit();
                }
            }
            catch (System.Exception ex)
            {
                doc.Editor.WriteMessage("\nKhông xem được xung đột: " + ex.Message + "\n");
            }
        }

        private static string? FindHandle(AcadWorkingTree tree, LocalRepo repo, string key)
        {
            // key là oid (xung đột object) hoặc "layer:KEY" (bỏ qua).
            if (key.StartsWith("layer:", StringComparison.Ordinal)) return null;
            foreach (var entity in tree.ListEntities(repo.Config.TrackedLayers))
            {
                if (entity.Oid == key) return entity.Handle;
            }
            return null;
        }

        private static JObject? LoadTheirsBlob(LocalRepo repo, MergeSession session, string key)
        {
            if (key.StartsWith("layer:", StringComparison.Ordinal)) return null;
            Snapshot theirs;
            try
            {
                theirs = repo.LoadSnapshot(session.Theirs);
            }
            catch (System.Exception)
            {
                return null;
            }
            if (!theirs.Objects.TryGetValue(key, out SnapshotObject? obj) || obj == null) return null;
            try
            {
                var stored = repo.Objects.Get(obj.Blob);
                return EntityConverter.FromBlob(stored.Body);
            }
            catch (System.Exception)
            {
                return null;
            }
        }

        private static void ApplyChoices(Document doc, LocalRepo repo, List<ConflictRow> rows, Dictionary<string, ConflictChoice> choices)
        {
            var tree = new AcadWorkingTree(doc.Database);
            var service = new SyncService(null!, NullSyncUi.Instance);
            AsyncRunner.AwaitLocal(service.ResolveAsync(repo, tree, choices, null, default(System.Threading.CancellationToken)));
            doc.Editor.WriteMessage("\nĐã áp lựa chọn.\n");
        }

        private static void FinishMerge(Document doc, LocalRepo repo)
        {
            var settings = PluginSettings.Load();
            if (settings.AuthorId <= 0 || string.IsNullOrEmpty(settings.AuthorName))
            {
                doc.Editor.WriteMessage("\nChưa đăng nhập lần nào (chạy CG_LOGIN trước).\n");
                return;
            }
            using (var dialog = new MergeMessageDialog("Merge branch", RecentMessages.Load()))
            {
                if (AcApp.ShowModalDialog(dialog) != DialogResult.OK) return;
                var tree = new AcadWorkingTree(doc.Database);
                var service = new SyncService(null!, NullSyncUi.Instance);
                string hash = AsyncRunner.AwaitLocal(service.FinishMergeAsync(
                    repo, tree, dialog.Message,
                    new CommitAuthor(settings.AuthorId, settings.AuthorName),
                    default(System.Threading.CancellationToken)));
                RecentMessages.Push(dialog.Message);
                doc.Editor.WriteMessage("\nĐã tạo commit merge " + hash.Substring(0, 8) + ".\n");
                CadGitLog.Info("CG_RESOLVE: merge " + hash.Substring(0, 8));
                if (PluginSettings.Load().AutoSaveQsave) CommandHelpers.Qsave(doc);
            }
        }
    }
}
