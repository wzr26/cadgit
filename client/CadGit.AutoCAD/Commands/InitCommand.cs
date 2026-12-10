using System;
using System.Collections.Generic;
using System.IO;
using System.Windows.Forms;
using Autodesk.AutoCAD.ApplicationServices;
using Autodesk.AutoCAD.DatabaseServices;
using Autodesk.AutoCAD.Runtime;
using CadGit.AutoCAD.Ui;
using CadGit.AutoCAD.Wt;
using CadGit.Core.Net;
using CadGit.Core.Repo;
using AcApp = Autodesk.AutoCAD.ApplicationServices.Application;

namespace CadGit.AutoCAD.Commands
{
    /// <summary>
    /// `CG_INIT`: gắn bản vẽ đã Save As vào repo trên server.
    /// MỘT hộp tiến trình: tải danh sách repo → hỏi repo trên luồng chính
    /// (`AskOnUiThread`, không lồng `AsyncRunner`) → tải thông tin repo →
    /// `apply` hỏi layer rồi tạo kho + NOD + QSAVE trên luồng chính.
    /// </summary>
    public class InitCommand
    {
        [CommandMethod("CG_INIT")]
        public void Init()
        {
            var doc = AcApp.DocumentManager.MdiActiveDocument;
            if (doc == null) return;
            var ed = doc.Editor;
            try
            {
                if (!CommandHelpers.IsSaved(doc))
                {
                    ed.WriteMessage("\nHãy Save As bản vẽ (.dwg) trước — cần đường dẫn để đặt kho .cadgit cạnh bên.\n");
                    return;
                }
                string repoDir = CommandHelpers.RepoDirOf(doc.Name);
                if (Directory.Exists(repoDir))
                {
                    ed.WriteMessage("\nBản vẽ đã có kho: " + repoDir + "\n");
                    return;
                }
                var settings = PluginSettings.Load();
                AsyncRunner.RunWithToken<InitStep>(
                    doc,
                    "cadgit - Init",
                    settings.ServerUrl,
                    CredentialStore.LoadToken() ?? string.Empty,
                    async (client, ct, progress) =>
                    {
                        var repos = await client.ListMyReposAsync(ct, progress).ConfigureAwait(false);
                        var choice = await AsyncRunner.AskOnUiThread(
                            doc, () => ChooseRepo(doc, repos)).ConfigureAwait(false);
                        if (choice == null) throw new OperationCanceledException();
                        var info = await client.GetRepoAsync(choice.Owner, choice.Repo, ct, progress).ConfigureAwait(false);
                        return new InitStep(info, choice.Owner, choice.Repo);
                    },
                    step => "Repo: " + step.Owner + "/" + step.RepoName + " (" + step.Info.Units + ").",
                    (active, step) => PickLayers(active, step),
                    clearTokenOn401: true,
                    lockApply: false);
            }
            catch (System.Exception ex)
            {
                ed.WriteMessage("\nLỗi: " + ex.Message + "\n");
                CadGitLog.Error("CG_INIT: " + ex.GetType().Name + ": " + ex.Message);
            }
        }

        /// <summary>Hỏi repo trên luồng chính; null nếu người dùng hủy.</summary>
        private static InitChoice? ChooseRepo(Document doc, IReadOnlyList<RepoListItem> repos)
        {
            var writable = RepoPickerDialog.WritableOnly(repos);
            using (var dialog = new RepoPickerDialog(writable, "cadgit - Chọn kho bản vẽ cho CG_INIT"))
            {
                if (AcApp.ShowModalDialog(dialog) != DialogResult.OK) return null;
                if (dialog.Choice == null) return null;
                return new InitChoice(dialog.Choice.Owner, dialog.Choice.Repo);
            }
        }

        private static void PickLayers(Document doc, InitStep step)
        {
            var ed = doc.Editor;
            var tree = new AcadWorkingTree(doc.Database);
            string drawingUnits;
            IReadOnlyDictionary<string, CadGit.Core.LayerInfo> layers;
            try
            {
                // Chỉ đọc, giữ khóa ngắn; hộp chọn mở khi KHÔNG giữ khóa.
                using (doc.LockDocument())
                {
                    drawingUnits = tree.Units;
                    layers = tree.ListLayers();
                }
            }
            catch (Mapping.MappingException ex)
            {
                ed.WriteMessage("\nĐơn vị bản vẽ không hỗ trợ: " + ex.Message + "\n");
                return;
            }
            if (drawingUnits != step.Info.Units)
            {
                ed.WriteMessage("\nĐơn vị bản vẽ (" + drawingUnits + ") khác kho bản vẽ (" + step.Info.Units +
                    "). Đổi INSUNITS cho khớp trước (sai 1000 lần nếu cố).\n");
                CadGitLog.Warn("CG_INIT: units_mismatch " + drawingUnits + " vs " + step.Info.Units);
                return;
            }
            var entries = new List<(string Key, string Name)>();
            foreach (var pair in layers)
                entries.Add((pair.Key, pair.Value.Name));
            entries.Sort((a, b) => string.CompareOrdinal(a.Key, b.Key));
            using (var dialog = new LayerPickerDialog(entries, "cadgit - Chọn layer theo dõi"))
            {
                if (AcApp.ShowModalDialog(dialog) != DialogResult.OK) return;
                var config = new RepoConfig
                {
                    Remote = new RemoteConfig { Url = string.Empty, Owner = step.Owner, Repo = step.RepoName },
                    TrackedLayers = new List<string>(dialog.SelectedKeys),
                    Units = step.Info.Units,
                    AutoSave = true,
                    Format = 1,
                };
                string repoDir = CommandHelpers.RepoDirOf(doc.Name);
                using (doc.LockDocument())
                {
                    LocalRepo.Init(repoDir, config);
                    using (var tr = doc.Database.TransactionManager.StartTransaction())
                    {
                        SyncPointStore.Write(doc.Database, tr, step.Owner + "/" + step.RepoName, null, step.Info.DefaultBranch);
                        tr.Commit();
                    }
                    ed.WriteMessage("\nĐã tạo kho " + repoDir + " (" + dialog.SelectedKeys.Count + " layer).\n");
                    CadGitLog.Info("CG_INIT: " + step.Owner + "/" + step.RepoName);
                }
            }
            // QSAVE ngoài document lock.
            CommandHelpers.Qsave(doc);
        }

        private sealed class InitChoice
        {
            public InitChoice(string owner, string repo)
            {
                Owner = owner;
                Repo = repo;
            }

            public string Owner { get; }
            public string Repo { get; }
        }

        private sealed class InitStep
        {
            public InitStep(RepoInfo info, string owner, string repoName)
            {
                Info = info;
                Owner = owner;
                RepoName = repoName;
            }

            public RepoInfo Info { get; }
            public string Owner { get; }
            public string RepoName { get; }
        }
    }
}
