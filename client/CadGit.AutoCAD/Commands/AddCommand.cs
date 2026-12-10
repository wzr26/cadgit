using System;
using System.Collections.Generic;
using System.IO;
using System.Windows.Forms;
using Autodesk.AutoCAD.ApplicationServices;
using Autodesk.AutoCAD.Runtime;
using CadGit.AutoCAD.Ui;
using CadGit.AutoCAD.Wt;
using CadGit.Core.Repo;
using CadGit.Core.Wt;
using AcApp = Autodesk.AutoCAD.ApplicationServices.Application;

namespace CadGit.AutoCAD.Commands
{
    /// <summary>`CG_ADD`: thêm layer vào `trackedLayers` (hộp chọn nhiều).
    /// Không gọi mạng.</summary>
    public class AddCommand
    {
        [CommandMethod("CG_ADD")]
        public void Add()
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
                var layers = tree.ListLayers();
                var entries = new List<(string Key, string Name)>();
                foreach (var pair in layers)
                {
                    if (!repo.Config.TrackedLayers.Contains(pair.Key))
                        entries.Add((pair.Key, pair.Value.Name));
                }
                if (entries.Count == 0)
                {
                    ed.WriteMessage("\nMọi layer đã được theo dõi.\n");
                    return;
                }
                entries.Sort((a, b) => string.CompareOrdinal(a.Key, b.Key));
                using (var dialog = new LayerPickerDialog(entries, "cadgit - Thêm layer theo dõi"))
                {
                    if (AcApp.ShowModalDialog(dialog) != DialogResult.OK) return;
                    foreach (string key in dialog.SelectedKeys)
                        AddService.AddLayer(repo, tree, key);
                    ed.WriteMessage("\nĐã theo dõi " + dialog.SelectedKeys.Count + " layer.\n");
                    CadGitLog.Info("CG_ADD: +" + dialog.SelectedKeys.Count);
                }
            }
            catch (System.Exception ex)
            {
                ed.WriteMessage("\nLỗi: " + ex.Message + "\n");
                CadGitLog.Error("CG_ADD: " + ex.GetType().Name + ": " + ex.Message);
            }
        }
    }
}
