using System;
using System.IO;
using Autodesk.AutoCAD.ApplicationServices;
using Autodesk.AutoCAD.Runtime;
using CadGit.AutoCAD.Wt;
using CadGit.Core;
using CadGit.Core.Net;
using CadGit.Core.Repo;
using CadGit.Core.Sync;
using AcApp = Autodesk.AutoCAD.ApplicationServices.Application;

namespace CadGit.AutoCAD.Commands
{
    /// <summary>
    /// `CG_FETCH` / `CG_PUSH`: đồng bộ qua `SyncService`, hộp tiến trình có
    /// Hủy. Push 409 → "Có commit mới trên server, hãy CG_PULL trước"
    /// (không tự pull); 403 → nói rõ chỉ có quyền đọc.
    /// </summary>
    public class FetchPushCommands
    {
        [CommandMethod("CG_FETCH")]
        public void Fetch()
        {
            var doc = AcApp.DocumentManager.MdiActiveDocument;
            if (doc == null) return;
            var ed = doc.Editor;
            try
            {
                string? repoDir = RequireRepo(doc);
                if (repoDir == null) return;
                var repo = LocalRepo.Open(repoDir);
                RunAsync<string>(doc, repo, "cadgit - Fetch",
                    async (service, ct) =>
                    {
                        await FetchCore(service, repo, RemoteOwner(repo), RemoteName(repo), ct).ConfigureAwait(false);
                        return SummaryText(repo);
                    },
                    summary => summary.Length == 0 ? "Đã fetch xong." : "Đã fetch xong.\n" + summary);
            }
            catch (System.Exception ex)
            {
                ed.WriteMessage("\nLỗi: " + ex.Message + "\n");
                CadGitLog.Error("CG_FETCH: " + ex.GetType().Name + ": " + ex.Message);
            }
        }

        [CommandMethod("CG_PUSH")]
        public void Push()
        {
            var doc = AcApp.DocumentManager.MdiActiveDocument;
            if (doc == null) return;
            var ed = doc.Editor;
            try
            {
                string? repoDir = RequireRepo(doc);
                if (repoDir == null) return;
                var repo = LocalRepo.Open(repoDir);
                RunAsync(doc, repo, "cadgit - Push",
                    (service, ct) => PushCore(service, repo, ct),
                    result => result.Pushed
                        ? "Đã push " + result.Head.Substring(0, 8) + " (" + result.SentObjects + " object mới)."
                        : "Server đã có đủ, không cần push.");
            }
            catch (System.Exception ex)
            {
                ed.WriteMessage("\nLỗi: " + ex.Message + "\n");
                CadGitLog.Error("CG_PUSH: " + ex.GetType().Name + ": " + ex.Message);
            }
        }

        internal static string? RequireRepo(Document doc)
        {
            if (!CommandHelpers.IsSaved(doc))
            {
                doc.Editor.WriteMessage("\nHãy Save As bản vẽ trước.\n");
                return null;
            }
            string repoDir = CommandHelpers.RepoDirOf(doc.Name);
            if (!Directory.Exists(repoDir))
            {
                doc.Editor.WriteMessage("\nBản vẽ chưa có kho. Chạy CG_INIT hoặc CG_CLONE trước.\n");
                return null;
            }
            SyncGuard.Ensure(doc);
            return repoDir;
        }

        /// <summary>
        /// P5-12: tóm tắt theo layer của những gì remote mang tới, dạng nhiều dòng; rỗng khi không có commit mới.
        /// Chỉ đọc file `.cadgit` (an toàn trên luồng nền). Lỗi ở đây không được làm hỏng fetch/pull.
        /// </summary>
        internal static string SummaryText(LocalRepo repo)
        {
            try
            {
                var summary = LayerSummary.ForCurrentBranch(repo);
                return summary == null ? string.Empty : summary.Format();
            }
            catch (System.Exception ex)
            {
                CadGitLog.Info("tóm tắt layer: bỏ qua: " + ex.GetType().Name + ": " + ex.Message);
                return string.Empty;
            }
        }

        internal static string RemoteOwner(LocalRepo repo) =>
            repo.Config.Remote != null ? repo.Config.Remote.Owner : string.Empty;

        internal static string RemoteName(LocalRepo repo) =>
            repo.Config.Remote != null ? repo.Config.Remote.Repo : string.Empty;

        /// <summary>Phần "làm" của `CG_FETCH` (P5-08): chỉ mạng + file `.cadgit`.</summary>
        internal static System.Threading.Tasks.Task FetchCore(
            SyncService service, LocalRepo repo, string owner, string repoName,
            System.Threading.CancellationToken ct)
        {
            return service.FetchAsync(repo, owner, repoName, ct);
        }

        /// <summary>Phần "làm" của `CG_PUSH` (P5-08): chỉ mạng + file `.cadgit`.</summary>
        internal static System.Threading.Tasks.Task<PushResult> PushCore(
            SyncService service, LocalRepo repo, System.Threading.CancellationToken ct)
        {
            return service.PushAsync(repo, ct);
        }

        private static void RunAsync<T>(Document doc, LocalRepo repo, string title,
            Func<SyncService, System.Threading.CancellationToken, System.Threading.Tasks.Task<T>> work,
            Func<T, string> describe)
        {
            var settings = PluginSettings.Load();
            string token = CredentialStore.LoadToken() ?? string.Empty;
            var ui = new CollectingSyncUi(doc);
            AsyncRunner.RunWithToken<T>(
                doc, title, settings.ServerUrl, token,
                (client, ct, progress) =>
                {
                    var service = new SyncService(client, ui);
                    return work(service, ct);
                },
                result =>
                {
                    foreach (var warning in ui.Warnings)
                        doc.Editor.WriteMessage("\nCảnh báo: " + warning + "\n");
                    return describe(result);
                },
                apply: null,
                clearTokenOn401: false,
                describeError: FriendlyError);
        }

        private static void RunTask(Document doc, LocalRepo repo, string title,
            Func<SyncService, System.Threading.CancellationToken, System.Threading.Tasks.Task> work,
            string doneMessage)
        {
            RunAsync<bool>(
                doc, repo, title,
                async (service, ct) =>
                {
                    await work(service, ct).ConfigureAwait(false);
                    return true;
                },
                _ => doneMessage);
        }

        internal static string FriendlyError(System.Exception ex)
        {
            if (ex is NonFastForwardException)
                return "Có commit mới trên server, hãy CG_PULL trước (không tự pull).";
            if (ex is CadGitApiException api && api.Status == 403)
                return "Máy chủ từ chối (403): tài khoản chỉ có quyền đọc kho bản vẽ này.";
            if (ex is CoreException core && core.Code == CoreErrorCode.DirtyConflict)
                return "Bản vẽ có thay đổi chưa commit chồng lên nội dung pull: " + core.Message;
            return ex.Message;
        }

        private sealed class CollectingSyncUi : ISyncUi, IForeignLayerPrompt
        {
            private readonly Document _doc;

            public CollectingSyncUi(Document doc)
            {
                _doc = doc;
            }

            /// <summary>
            /// P7-05 (D48): hỏi tiếp hay dừng trên luồng chính, trước khi gửi gì lên server
            /// (không giữ transaction). Chỉ cảnh báo: chọn tiếp thì push bình thường.
            /// </summary>
            public System.Threading.Tasks.Task<bool> ConfirmForeignLayersAsync(
                System.Collections.Generic.IReadOnlyList<ForeignLayerInfo> layers, System.Threading.CancellationToken ct)
            {
                string warning = ForeignLayers.Message(layers);
                return AsyncRunner.AskOnUiThread(_doc, () => ForeignLayerDialog.Confirm(warning, "Vẫn push?"));
            }

            public System.Collections.Generic.List<string> Warnings { get; } = new System.Collections.Generic.List<string>();
            public System.IProgress<CadGit.Core.Net.SyncProgress> Progress { get; } = new System.Progress<CadGit.Core.Net.SyncProgress>(_ => { });
            public void Warn(string message) => Warnings.Add(message);
        }
    }
}
