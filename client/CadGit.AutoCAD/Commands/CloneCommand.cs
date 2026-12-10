using System;
using System.Collections.Generic;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Autodesk.AutoCAD.ApplicationServices;
using Autodesk.AutoCAD.DatabaseServices;
using Autodesk.AutoCAD.Runtime;
using CadGit.AutoCAD.Ui;
using CadGit.AutoCAD.Wt;
using CadGit.Core.Net;
using CadGit.Core.Repo;
using CadGit.Core.Sync;
using AcApp = Autodesk.AutoCAD.ApplicationServices.Application;

namespace CadGit.AutoCAD.Commands
{
    /// <summary>
    /// `CG_CLONE`: tải repo về bản vẽ trống đã Save As (đặt INSUNITS theo
    /// repo, áp cây, QSAVE). Chế độ gắn lại (`attach`, khi kho `.cadgit` đã
    /// mất nhưng entity còn `oid`): chỉ tải lịch sử, khớp theo `oid`, không
    /// vẽ lại hình học.
    ///
    /// MỘT hộp tiến trình cho cả quá trình. Bước chọn repo được hỏi trên
    /// luồng chính qua `AsyncRunner.AskOnUiThread` (không lồng thêm
    /// `AsyncRunner`, không giữ document lock) — P5-07: cách cũ làm
    /// hộp "Đọc thông tin repo" treo và không có log kết thúc.
    /// Phần mạng/file kho chạy nền; phần áp vào bản vẽ chạy trong `apply`
    /// trên luồng chính + `LockDocument`.
    /// </summary>
    public class CloneCommand
    {
        [CommandMethod("CG_CLONE")]
        public void Clone()
        {
            var doc = AcApp.DocumentManager.MdiActiveDocument;
            if (doc == null) return;
            var ed = doc.Editor;
            try
            {
                if (!CommandHelpers.IsSaved(doc))
                {
                    ed.WriteMessage("\nHãy Save As bản vẽ (.dwg) trước — không clone vào bản nháp/autosave.\n");
                    return;
                }
                string repoDir = CommandHelpers.RepoDirOf(doc.Name);
                if (Directory.Exists(repoDir))
                {
                    ed.WriteMessage("\nBản vẽ đã có kho: " + repoDir + "\n");
                    return;
                }
                bool empty = CommandHelpers.ModelSpaceIsEmpty(doc.Database);
                var settings = PluginSettings.Load();
                var ui = new CollectingSyncUi();
                AsyncRunner.RunWithToken<CloneStep>(
                    doc,
                    "cadgit - Clone",
                    settings.ServerUrl,
                    CredentialStore.LoadToken() ?? string.Empty,
                    async (client, ct, progress) =>
                    {
                        var repos = await client.ListMyReposAsync(ct, progress).ConfigureAwait(false);
                        var choice = await AsyncRunner.AskOnUiThread(
                            doc, () => ChooseRepo(doc, repos, empty)).ConfigureAwait(false);
                        if (choice == null) throw new OperationCanceledException();

                        var info = await client.GetRepoAsync(choice.Owner, choice.Repo, ct, progress).ConfigureAwait(false);
                        CadGitLog.Info("CG_CLONE: repo fetched, units=" + info.Units);
                        var local = LocalRepo.Init(repoDir, new RepoConfig
                        {
                            Remote = null,
                            TrackedLayers = new List<string>(),
                            Units = info.Units,
                            AutoSave = true,
                            Format = 1,
                        });
                        string head = choice.Attach
                            ? await AttachFetchAsync(client, local, choice.Owner, choice.Repo, info, ct).ConfigureAwait(false)
                            : await new SyncService(client, ui).CloneFetchAsync(
                                local, choice.Owner, choice.Repo, info, ct).ConfigureAwait(false);
                        CadGitLog.Info("CG_CLONE: fetch done, HEAD " + head);
                        return new CloneStep(info, local, head, choice.Owner, choice.Repo, choice.Attach);
                    },
                    step => (step.Attach ? "Đã gắn lại, HEAD " : "Đã clone, HEAD ") + step.Head.Substring(0, 8) + ".",
                    (active, step) => FinishClone(active, step, ui),
                    clearTokenOn401: true,
                    lockApply: false);
            }
            catch (System.Exception ex)
            {
                ed.WriteMessage("\nLỗi: " + ex.Message + "\n");
                CadGitLog.Error("CG_CLONE: " + ex.GetType().Name + ": " + ex.Message);
            }
        }

        /// <summary>Hỏi repo trên luồng chính; trả null nếu người dùng hủy.</summary>
        private static CloneChoice? ChooseRepo(Document doc, IReadOnlyList<RepoListItem> repos, bool empty)
        {
            var writable = RepoPickerDialog.WritableOnly(repos);
            string owner;
            string repo;
            using (var dialog = new RepoPickerDialog(writable, "cadgit - Chọn kho bản vẽ cho CG_CLONE"))
            {
                if (AcApp.ShowModalDialog(dialog) != DialogResult.OK) return null;
                if (dialog.Choice == null) return null;
                owner = dialog.Choice.Owner;
                repo = dialog.Choice.Repo;
            }

            bool attach = false;
            if (!empty)
            {
                var answer = MessageBox.Show(
                    "Bản vẽ không trống. Gắn lại kho (attach, giữ hình hiện có, khớp theo oid)?\nChọn No để dừng lại.",
                    "cadgit - CG_CLONE",
                    MessageBoxButtons.YesNo,
                    MessageBoxIcon.Question);
                if (answer != DialogResult.Yes)
                {
                    doc.Editor.WriteMessage("\nĐã dừng (bản vẽ phải trống, hoặc chọn Yes để attach).\n");
                    return null;
                }
                attach = true;
            }
            return new CloneChoice(owner, repo, attach);
        }

        /// <summary>
        /// Nửa mạng của `CG_CLONE` (P5-08 tách khỏi phần hỏi repo): tải kho
        /// `.cadgit`, không chạm bản vẽ. Chạy được trên luồng nền.
        /// </summary>
        internal static async Task<string> FetchCloneAsync(
            CadGitClient client, LocalRepo local, string owner, string repoName,
            RepoInfo info, CancellationToken ct, ISyncUi ui)
        {
            return await new SyncService(client, ui)
                .CloneFetchAsync(local, owner, repoName, info, ct)
                .ConfigureAwait(false);
        }

        /// <summary>
        /// Nửa áp của `CG_CLONE` (P5-08 tách khỏi hộp thoại): `AcadWorkingTree`
        /// chỉ được dùng ở đây, trên luồng chính, trong `LockDocument`.
        /// </summary>
        internal static void ApplyCloneToDrawing(
            Document doc, LocalRepo repo, string head, string owner, string repoName,
            string defaultBranch, bool attach)
        {
            using (doc.LockDocument())
            {
                var tree = new AcadWorkingTree(doc.Database);
                if (!attach)
                {
                    // Đặt INSUNITS theo repo trước khi áp (chú thích đầu lớp).
                    // Bản vẽ mới hay có INSUNITS mặc định (0/1), status sẽ báo
                    // units_mismatch nếu không đặt.
                    doc.Database.Insunits = UnitsMap.ToUnitsValue(repo.Config.Units);
                    var service = new SyncService(null!, NullSyncUi.Instance);
                    service.ApplyClone(repo, tree, head);
                }
                using (var tr = doc.Database.TransactionManager.StartTransaction())
                {
                    var current = SyncPointStore.Read(doc.Database, tr);
                    SyncPointStore.Write(doc.Database, tr,
                        owner + "/" + repoName,
                        head,
                        current?.Branch ?? defaultBranch);
                    tr.Commit();
                }
            }
            // QSAVE ngoài document lock; SendStringToExecute chạy sau lệnh hiện tại.
            CadGitLog.Info("CG_CLONE: sent QSAVE");
            CommandHelpers.Qsave(doc);
        }

        /// <summary>
        /// Áp lên bản vẽ trên luồng chính. `AcadWorkingTree` chỉ được dùng ở
        /// đây (không bao giờ trên luồng nền).
        /// </summary>
        private static void FinishClone(Document doc, CloneStep step, CollectingSyncUi ui)
        {
            var ed = doc.Editor;
            CadGitLog.Info("CG_CLONE: applying to drawing, HEAD " + step.Head.Substring(0, 8));
            ApplyCloneToDrawing(doc, step.Repo, step.Head, step.Owner, step.RepoName,
                step.Info.DefaultBranch, step.Attach);
            foreach (var warning in ui.Warnings)
                ed.WriteMessage("\nCảnh báo: " + warning + "\n");
            CadGitLog.Info("CG_CLONE: applied " + step.Owner + "/" + step.RepoName
                + (step.Attach ? " (attach)" : string.Empty) + " HEAD " + step.Head.Substring(0, 8));
        }

        /// <summary>
        /// Gắn lại: tải object + refs, theo dõi mọi layer HEAD, khớp theo
        /// `oid` sẵn có (không áp hình học, không động vào bản vẽ).
        /// </summary>
        private static async Task<string> AttachFetchAsync(
            CadGitClient client, LocalRepo repo, string owner, string repoName, RepoInfo info, CancellationToken ct)
        {
            var refs = await client.GetRefsAsync(owner, repoName, ct).ConfigureAwait(false);
            string? head = null;
            foreach (var r in refs.Refs)
            {
                if (r.Name == "refs/heads/" + info.DefaultBranch) head = r.Commit;
            }
            if (head == null)
                throw new CadGit.Core.CoreException(CadGit.Core.CoreErrorCode.InvalidSnapshot, "nhánh mặc định chưa có commit");
            var fetched = await client.FetchAsync(owner, repoName, new List<string> { head }, new List<string>(), ct).ConfigureAwait(false);
            foreach (var wire in fetched.Objects)
                repo.Objects.Put(wire.ToObjectKind(), wire.Body);
            foreach (var r in refs.Refs)
            {
                string name = r.Name.StartsWith("refs/heads/") ? r.Name.Substring(11) : r.Name;
                repo.Refs.WriteRemote(name, r.Commit);
            }
            repo.Refs.WriteBranch(info.DefaultBranch, head, "attach");
            repo.Refs.SetHeadToBranch(info.DefaultBranch, "attach");
            repo.Config.Remote = new RemoteConfig { Url = string.Empty, Owner = owner, Repo = repoName };
            repo.Config.TrackedLayers.Clear();
            var snapshot = repo.LoadSnapshot(head);
            foreach (var key in snapshot.Layers.Keys)
                repo.Config.TrackedLayers.Add(key);
            repo.SaveConfig();
            return head;
        }

        private sealed class CloneChoice
        {
            public CloneChoice(string owner, string repo, bool attach)
            {
                Owner = owner;
                Repo = repo;
                Attach = attach;
            }

            public string Owner { get; }
            public string Repo { get; }
            public bool Attach { get; }
        }

        private sealed class CloneStep
        {
            public CloneStep(RepoInfo info, LocalRepo repo, string head, string owner, string repoName, bool attach)
            {
                Info = info;
                Repo = repo;
                Head = head;
                Owner = owner;
                RepoName = repoName;
                Attach = attach;
            }

            public RepoInfo Info { get; }
            public LocalRepo Repo { get; }
            public string Head { get; }
            public string Owner { get; }
            public string RepoName { get; }
            public bool Attach { get; }
        }

        internal sealed class CollectingSyncUi : ISyncUi
        {
            public List<string> Warnings { get; } = new List<string>();
            public IProgress<SyncProgress> Progress { get; } = new Progress<SyncProgress>(_ => { });
            public void Warn(string message) => Warnings.Add(message);
        }
    }
}
