using System;
using System.Collections.Generic;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Autodesk.AutoCAD.ApplicationServices;
using Autodesk.AutoCAD.Runtime;
using CadGit.AutoCAD.Ui;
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
    /// `CG_PULL` đúng 3 pha (task P5-05):
    /// 1. Tải + tính merge TRÊN LUỒNG NỀN, không đụng bản vẽ (chỉ file
    ///    `.cadgit` + mạng): `FetchAsync` + `MergeSnapshots` thuần.
    /// 2. Có xung đột/dirty thì HỎI người dùng (modal, chưa áp gì).
    /// 3. Áp bằng `PullAsync` thật (fetch lại rẻ, đã cache) rồi QSAVE.
    /// </summary>
    public class PullCommand
    {
        [CommandMethod("CG_PULL")]
        public void Pull()
        {
            var doc = AcApp.DocumentManager.MdiActiveDocument;
            if (doc == null) return;
            var ed = doc.Editor;
            try
            {
                string? repoDir = FetchPushCommands.RequireRepo(doc);
                if (repoDir == null) return;
                var repo = LocalRepo.Open(repoDir);
                var settings = PluginSettings.Load();
                string token = CredentialStore.LoadToken() ?? string.Empty;
                AsyncRunner.RunWithToken<PullPreview>(
                    doc,
                    "cadgit - Tải và tính gộp",
                    settings.ServerUrl,
                    token,
                    (client, ct, progress) => PreviewAsync(client, repo, ct),
                    preview => preview.Summary,
                    (active, preview) => PhaseTwo(active, repo, preview),
                    clearTokenOn401: false,
                    describeError: FetchPushCommands.FriendlyError,
                    lockApply: false);
            }
            catch (System.Exception ex)
            {
                ed.WriteMessage("\nLỗi: " + ex.Message + "\n");
                CadGitLog.Error("CG_PULL: " + ex.GetType().Name + ": " + ex.Message);
            }
        }

        internal sealed class PullPreview
        {
            public string Summary { get; set; } = string.Empty;
            public bool HasConflicts { get; set; }
            public int ConflictCount { get; set; }
            /// <summary>P5-12: tóm tắt thay đổi theo layer (nhiều dòng), in trước khi áp; rỗng khi không có commit mới.</summary>
            public string LayerSummaryText { get; set; } = string.Empty;
            /// <summary>Số object "cần xem lại" thuộc layer đang theo dõi (P7-07); 0 khi không có hoặc không lấy được.</summary>
            public int ImpactTrackedCount { get; set; }
            public string ImpactNote { get; set; } = string.Empty;
        }

        internal static async Task<PullPreview> PreviewAsync(CadGitClient client, LocalRepo repo, CancellationToken ct)
        {
            var preview = await PreviewCoreAsync(client, repo, ct).ConfigureAwait(false);
            preview.LayerSummaryText = FetchPushCommands.SummaryText(repo);
            await AttachImpactAsync(client, repo, preview, ct).ConfigureAwait(false);
            return preview;
        }

        /// <summary>
        /// P7-07: đếm cờ "cần xem lại" thuộc layer cục bộ đang theo dõi. Lỗi mạng hay
        /// server cũ (chưa có API) không làm hỏng pull: chỉ bỏ qua dòng báo.
        /// </summary>
        private static async Task AttachImpactAsync(CadGitClient client, LocalRepo repo, PullPreview preview, CancellationToken ct)
        {
            try
            {
                string owner = repo.Config.Remote != null ? repo.Config.Remote.Owner : string.Empty;
                string repoName = repo.Config.Remote != null ? repo.Config.Remote.Repo : string.Empty;
                var head = repo.Refs.ReadHead();
                if (owner.Length == 0 || head.Hash == null) return;
                var tracked = new List<string>(repo.LoadSnapshot(head.Hash).Layers.Keys);
                string? remoteHash = head.Branch == null ? null : repo.Refs.ReadRemote(head.Branch);
                if (remoteHash != null && remoteHash != head.Hash)
                    tracked.AddRange(repo.LoadSnapshot(remoteHash).Layers.Keys);
                var flags = await client.GetImpactFlagsAsync(owner, repoName, ct).ConfigureAwait(false);
                preview.ImpactTrackedCount = ImpactSummary.CountTracked(flags.Flags, tracked);
                preview.ImpactNote = ImpactSummary.Describe(preview.ImpactTrackedCount, PluginSettings.Load().ServerUrl, owner, repoName);
            }
            catch (OperationCanceledException)
            {
                throw;
            }
            catch (System.Exception ex)
            {
                CadGitLog.Info("CG_PULL: bỏ qua cờ ảnh hưởng: " + ex.GetType().Name);
            }
        }

        private static async Task<PullPreview> PreviewCoreAsync(CadGitClient client, LocalRepo repo, CancellationToken ct)
        {
            var ui = NullSyncUi.Instance;
            var service = new SyncService(client, ui);
            string owner = repo.Config.Remote != null ? repo.Config.Remote.Owner : string.Empty;
            string repoName = repo.Config.Remote != null ? repo.Config.Remote.Repo : string.Empty;
            await service.FetchAsync(repo, owner, repoName, ct).ConfigureAwait(false);
            var head = repo.Refs.ReadHead();
            if (head.Hash == null || head.Branch == null)
                throw new CoreException(CoreErrorCode.InvalidSnapshot, "HEAD chưa có commit");
            string? remoteHash = repo.Refs.ReadRemote(head.Branch);
            if (remoteHash == null)
                throw new CoreException(CoreErrorCode.InvalidSnapshot, "nhánh remote chưa có: origin/" + head.Branch);
            if (remoteHash == head.Hash)
                return new PullPreview { Summary = "Đã mới nhất.", HasConflicts = false, ConflictCount = 0 };
            if (CommitGraph.IsAncestor(head.Hash, remoteHash, hash => ParentsOf(repo, hash)))
                return new PullPreview { Summary = "Sẽ cập nhật nhanh tới " + remoteHash.Substring(0, 8) + ".", HasConflicts = false, ConflictCount = 0 };
            string? mergeBase = repo.MergeBase(head.Hash, remoteHash);
            var merged = Merge.MergeSnapshots(
                mergeBase == null ? EmptySnapshot() : repo.LoadSnapshot(mergeBase),
                repo.LoadSnapshot(head.Hash),
                repo.LoadSnapshot(remoteHash));
            return new PullPreview
            {
                Summary = merged.Conflicts.Count == 0
                    ? "Sẽ gộp sạch " + merged.Merged.Objects.Count + " object."
                    : "Sẽ gộp với " + merged.Conflicts.Count + " xung đột.",
                HasConflicts = merged.Conflicts.Count > 0,
                ConflictCount = merged.Conflicts.Count,
            };
        }

        private static void PhaseTwo(Document doc, LocalRepo repo, PullPreview preview)
        {
            var ed = doc.Editor;
            if (preview.LayerSummaryText.Length > 0)
                ed.WriteMessage("\n" + preview.LayerSummaryText + "\n");
            if (preview.HasConflicts)
            {
                var answer = MessageBox.Show(
                    "Pull sẽ tạo " + preview.ConflictCount + " xung đột. Áp bản gộp rồi mở CG_RESOLVE?\n" +
                    (preview.LayerSummaryText.Length > 0 ? "\n" + preview.LayerSummaryText + "\n\n" : string.Empty) +
                    "Chọn No để dừng (bản vẽ chưa bị động vào).",
                    "cadgit - CG_PULL",
                    MessageBoxButtons.YesNo,
                    MessageBoxIcon.Question);
                if (answer != DialogResult.Yes)
                {
                    ed.WriteMessage("\nĐã dừng trước khi áp (bản vẽ nguyên vẹn).\n");
                    return;
                }
            }
            PhaseThree(doc, repo);
            if (preview.ImpactNote.Length > 0) ed.WriteMessage("\n" + preview.ImpactNote + "\n");
        }

        /// <summary>
        /// Áp pull trên luồng chính (`AcadWorkingTree` không được dùng trên
        /// luồng nền), không mạng: object đã tải ở pha 1.
        /// </summary>
        private static void PhaseThree(Document doc, LocalRepo repo)
        {
            var ed = doc.Editor;
            var settings = PluginSettings.Load();
            var author = new CommitAuthor(settings.AuthorId, settings.AuthorName);
            PullResult result = ApplyPullCore(doc, repo, author, settings.AutoSaveQsave);

            if (result.Outcome == PullOutcome.UpToDate)
                ed.WriteMessage("\nĐã mới nhất.\n");
            else if (result.Outcome == PullOutcome.FastForward)
                ed.WriteMessage("\nĐã cập nhật nhanh tới " + result.Head.Substring(0, 8) + ".\n");
            else if (result.Outcome == PullOutcome.Merged)
                ed.WriteMessage("\nĐã gộp sạch, HEAD " + result.Head.Substring(0, 8) + ".\n");
            else
            {
                ed.WriteMessage("\nCó xung đột — mở CG_RESOLVE để giải.\n");
                ResolveCommand.OpenPalette(doc, repo);
            }
            CadGitLog.Info("CG_PULL: " + result.Outcome);
        }

        /// <summary>
        /// Phần "làm" của pha 3 `CG_PULL` (P5-08 tách khỏi hộp thoại): áp bản
        /// đã fetch trên luồng chính, trong `LockDocument`, không mạng.
        /// </summary>
        internal static PullResult ApplyPullCore(
            Document doc, LocalRepo repo, CommitAuthor author, bool autoSave)
        {
            PullResult result;
            using (doc.LockDocument())
            {
                var tree = new AcadWorkingTree(doc.Database);
                var service = new SyncService(null!, NullSyncUi.Instance);
                result = service.PullApply(repo, tree, author, null);
                if (autoSave) CommandHelpers.Qsave(doc);
            }
            return result;
        }

        private static List<string> ParentsOf(LocalRepo repo, string hash) =>
            new List<string>(repo.ReadCommit(hash).Parents);

        private static Snapshot EmptySnapshot() =>
            new Snapshot(
                new SortedDictionary<string, LayerInfo>(Utf8StringComparer.Instance),
                new SortedDictionary<string, SnapshotObject>(Utf8StringComparer.Instance));
    }
}
