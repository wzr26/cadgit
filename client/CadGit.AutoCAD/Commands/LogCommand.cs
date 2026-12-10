using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Autodesk.AutoCAD.ApplicationServices;
using Autodesk.AutoCAD.Runtime;
using CadGit.AutoCAD.Mapping.Presentation;
using CadGit.AutoCAD.Ui;
using CadGit.AutoCAD.Wt;
using CadGit.Core;
using CadGit.Core.Repo;
using CadGit.Core.Wt;
using AcApp = Autodesk.AutoCAD.ApplicationServices.Application;
using CommitGraphPresentation = CadGit.AutoCAD.Mapping.Presentation.CommitGraph;

namespace CadGit.AutoCAD.Commands
{
    /// <summary>
    /// `CG_LOG`: palette lịch sử commit (đồ thị làn đơn giản, hash 8 ký tự,
    /// tác giả, thời gian, lời nhắn); chọn commit hiện thay đổi; menu Diff
    /// với bản làm việc / với commit khác / Revert mục đã chọn về HEAD.
    /// Hoàn toàn cục bộ (không mạng).
    /// </summary>
    public class LogCommand
    {
        [CommandMethod("CG_LOG")]
        public void Log()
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
                var head = repo.Refs.ReadHead().Hash;
                if (head == null)
                {
                    ed.WriteMessage("\nChưa có commit nào.\n");
                    return;
                }
                var hashes = repo.Log(head, 200);
                var commits = new List<(string Hash, CommitBody Body)>();
                foreach (var hash in hashes)
                    commits.Add((hash, repo.ReadCommit(hash)));
                var inputs = new List<(string Hash, string[] Parents)>();
                foreach (var commit in commits)
                    inputs.Add((commit.Hash, commit.Body.Parents.ToArray()));
                var lanes = CommitGraphPresentation.AssignLanes(inputs);
                var entries = new List<LogEntry>();
                foreach (var commit in commits)
                {
                    entries.Add(new LogEntry(
                        commit.Hash, commit.Body.Message, commit.Body.AuthorName, commit.Body.Time,
                        commit.Body.Parents.ToArray(),
                        lanes.TryGetValue(commit.Hash, out int lane) ? lane : 0));
                }
                var ui = DocUiRegistry.Get(doc);
                if (ui.Log != null)
                {
                    ui.Log.Dispose();
                    ui.Log = null;
                }
                ui.Log = new LogPalette();
                ui.Log.EntrySelected += (s, entry) => ShowChanges(repo, entry);
                ui.Log.DiffWorkingClicked += (s, e) => DiffCommand.DiffWorkingWith(repo, CurrentHash(repo));
                ui.Log.DiffOtherClicked += (s, e) => DiffCommand.DiffTwoCommits(repo);
                ui.Log.RevertClicked += (s, ids) => RevertCommand.RevertIds(doc, repo, ids);
                ui.Log.Closed += (s, e) =>
                {
                    var state = DocUiRegistry.Get(doc);
                    if (state.Log != null) state.Log.Dispose();
                    state.Log = null;
                };
                ui.Log.Show(entries);
            }
            catch (System.Exception ex)
            {
                ed.WriteMessage("\nLỗi: " + ex.Message + "\n");
                CadGitLog.Error("CG_LOG: " + ex.GetType().Name + ": " + ex.Message);
            }
        }

        private static string? CurrentHash(LocalRepo repo) => repo.Refs.ReadHead().Hash;

        private static void ShowChanges(LocalRepo repo, LogEntry entry)
        {
            var body = repo.ReadCommit(entry.Hash);
            Snapshot from = body.Parents.Count == 0
                ? EmptySnapshot()
                : repo.LoadSnapshot(body.Parents[0]);
            Snapshot to = repo.LoadSnapshot(entry.Hash);
            var diff = Diff.DiffSnapshots(from, to);
            var rows = new List<CommitRow>();
            var layerNames = new Dictionary<string, string>();
            foreach (var pair in to.Layers)
                layerNames[pair.Key] = pair.Value.Name;
            foreach (var change in diff.Changes)
            {
                string key = change.NewLayer != null ? change.NewLayer : (change.OldLayer != null ? change.OldLayer : "?");
                string name = key;
                if (layerNames.TryGetValue(key, out string? found) && found != null) name = found;
                string kind = change.Kind == ChangeKind.Add ? StatusKind.New
                    : change.Kind == ChangeKind.Delete ? StatusKind.Deleted
                    : change.Kind == ChangeKind.Move ? StatusKind.Moved : StatusKind.Modified;
                rows.Add(new CommitRow(
                    "oid:" + change.Oid, kind,
                    Mapping.StatusPresentation.KindText(kind), name,
                    Mapping.StatusPresentation.OidShort(change.Oid),
                    Mapping.StatusPresentation.Describe(kind, null, change.NewLayer, change.OldLayer),
                    null, false, false));
            }
            var active = AcApp.DocumentManager.MdiActiveDocument;
            if (active != null) DocUiRegistry.Get(active).Log?.ShowChanges(rows);
        }

        private static Snapshot EmptySnapshot() =>
            new Snapshot(
                new SortedDictionary<string, LayerInfo>(Utf8StringComparer.Instance),
                new SortedDictionary<string, SnapshotObject>(Utf8StringComparer.Instance));
    }
}
