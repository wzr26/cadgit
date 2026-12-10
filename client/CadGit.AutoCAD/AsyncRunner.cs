using System;
using System.Threading;
using System.Threading.Tasks;
using Autodesk.AutoCAD.ApplicationServices;
using Autodesk.AutoCAD.EditorInput;
using CadGit.Core.Net;

namespace CadGit.AutoCAD
{
    /// <summary>
    /// Quy ước chạy lệnh mạng DUY NHẤT của plugin (ghi ở đây, P5-01 bước 3):
    ///
    /// 1. Lệnh (`[CommandMethod]`, đồng bộ, `void`) đọc cấu hình/token rồi mở
    ///    `ProgressWindow` bằng `Application.ShowModelessDialog`.
    /// 2. Việc mạng chạy trên luồng nền (`Task.Run`), dùng chung một
    ///    `HttpClient` của `CadGitClient` (Core), nhận `CancellationToken`.
    ///    TUYỆT ĐỐI không chờ đồng bộ trên luồng UI (treo AutoCAD, lỗi G16).
    ///    Kiểm chứng bằng Select-String.
    /// 3. Xong (hoặc lỗi/hủy), kết quả quay về **luồng chính** qua `UiThread`
    ///    (BeginInvoke) rồi mới đóng hộp tiến trình và gọi API AutoCAD.
    ///    `ExecuteInApplicationContext` chỉ được gọi bên trong callback đã ở
    ///    luồng chính (`UiThread.RunInApplicationContext`), không bao giờ từ
    ///    thread pool (P5-07a). Mọi sửa DB nằm trong `doc.LockDocument()`.
    ///    Không `async void` trên lệnh: bọc try/catch ở mức lệnh.
    /// </summary>
    public static class AsyncRunner
    {
        public static void Run<T>(
            Document doc,
            string title,
            Func<CadGitClient, CancellationToken, IProgress<SyncProgress>, Task<T>> work,
            Func<T, string> describe,
            Action<Document, T>? apply = null,
            bool clearTokenOn401 = false,
            bool lockApply = true)
        {
            var ed = doc.Editor;
            var settings = PluginSettings.Load();
            if (string.IsNullOrEmpty(settings.ServerUrl))
            {
                ed.WriteMessage("\nChưa cấu hình máy chủ. Chạy CG_CONFIG trước.\n");
                return;
            }
            var token = CredentialStore.LoadToken();
            if (token == null || token.Length == 0)
            {
                ed.WriteMessage("\nChưa đăng nhập. Chạy CG_LOGIN trước.\n");
                return;
            }

            RunWithToken(doc, title, settings.ServerUrl, token, work, describe, apply, clearTokenOn401, lockApply: lockApply);
        }

        /// <summary>
        /// Chạy việc nền KHÔNG cần token (dùng cho CG_CONFIG kiểm tra health).
        /// Mở hộp tiến trình modeless, health xong mới lưu URL.
        /// </summary>
        public static void RunAnonymous<T>(
            Document doc,
            string title,
            Func<CancellationToken, Task<T>> work,
            Func<T, string> describe,
            Action<Document, T>? apply = null,
            bool lockApply = true)
        {
            var window = new ProgressWindow(title);
            try
            {
                Application.ShowModelessDialog(window);
            }
            catch (Autodesk.AutoCAD.Runtime.Exception ex)
            {
                doc.Editor.WriteMessage("\nKhông mở được hộp tiến trình: " + ex.Message + "\n");
                window.Dispose();
                return;
            }

            var cts = CancellationTokenSource.CreateLinkedTokenSource(window.Token);
            var task = Task.Run(() => work(cts.Token));
            _ = HandleAsync(window, doc, title, task, describe, apply, cts,
                clearTokenOn401: false, lockApply: lockApply);
        }

        /// <summary>
        /// Hỏi người dùng trên luồng chính từ một tác vụ nền (ví dụ chọn repo
        /// trong lúc đang tải). Đi qua `UiThread.InvokeAsync` — KHÔNG gọi
        /// `ExecuteInApplicationContext` từ thread pool (P5-07a).
        /// </summary>
        public static Task<T> AskOnUiThread<T>(Document doc, Func<T> ask)
        {
            return UiThread.InvokeAsync(ask);
        }

        internal static void RunWithToken<T>(
            Document doc,
            string title,
            string serverUrl,
            string token,
            Func<CadGitClient, CancellationToken, IProgress<SyncProgress>, Task<T>> work,
            Func<T, string> describe,
            Action<Document, T>? apply,
            bool clearTokenOn401,
            Func<System.Exception, string>? describeError = null,
            bool lockApply = true)
        {
            var window = new ProgressWindow(title);
            try
            {
                Application.ShowModelessDialog(window);
            }
            catch (Autodesk.AutoCAD.Runtime.Exception ex)
            {
                doc.Editor.WriteMessage("\nKhông mở được hộp tiến trình: " + ex.Message + "\n");
                window.Dispose();
                return;
            }

            var progress = new Progress<SyncProgress>(p => window.Report(p.Phase + ": " + p.Done + "/" + p.Total));
            var cts = CancellationTokenSource.CreateLinkedTokenSource(window.Token);

            var task = Task.Run(async () =>
            {
                using (var client = new CadGitClient(serverUrl, token))
                {
                    return await work(client, cts.Token, progress).ConfigureAwait(false);
                }
            });
            _ = HandleAsync(window, doc, title, task, describe, apply, cts, clearTokenOn401, describeError, lockApply);
        }

        private static async Task HandleAsync<T>(
            ProgressWindow window,
            Document doc,
            string title,
            Task<T> task,
            Func<T, string> describe,
            Action<Document, T>? apply,
            CancellationTokenSource cts,
            bool clearTokenOn401,
            Func<System.Exception, string>? describeError = null,
            bool lockApply = true)
        {
            T value = default!;
            bool ok = false;
            string? failure = null;
            bool unauthorized = false;
            bool cancelled = false;
            System.Exception? taskFailure = null;
            try
            {
                // Lấy giá trị bằng await (task đã xong nên không chặn luồng).
                value = await task.ConfigureAwait(false);
                ok = true;
            }
            catch (OperationCanceledException ex)
            {
                cancelled = true;
                taskFailure = ex;
            }
            catch (CadGitApiException ex)
            {
                failure = ex.Status == 0 ? "Không nối được tới máy chủ (" + ex.Code + ")."
                    : ex.Status == 401 ? "Phiên hết hạn." : "Máy chủ trả lời " + ex.Status + " (" + ex.Code + ").";
                unauthorized = ex.Status == 401;
                taskFailure = ex;
            }
            catch (Exception ex)
            {
                failure = ex.Message;
                taskFailure = ex;
            }
            // Đang ở thread pool: quay về luồng chính rồi mới đóng cửa sổ và
            // gọi API AutoCAD. TUYỆT ĐỐI không gọi ExecuteInApplicationContext
            // từ đây (P5-07a: làm AutoCAD phát Idle trên luồng nền).
            try
            {
                UiThread.Post(() =>
                {
                    // Lỗi đóng cửa sổ KHÔNG được chặn Finish (review P5-07a #5):
                    // Close nằm trong try riêng, vẫn chạy Finish dù Close ném.
                    try
                    {
                        if (!window.IsDisposed) window.Close();
                    }
                    catch (Exception ex)
                    {
                        CadGitLog.Error("AsyncRunner: closing progress window failed: "
                            + ex.GetType().Name + ": " + ex.Message);
                    }
                    try
                    {
                        UiThread.RunInApplicationContext(() =>
                            Finish(doc, title, ok, cancelled, unauthorized, failure, value,
                                describe, apply, clearTokenOn401, describeError, taskFailure, lockApply));
                    }
                    finally
                    {
                        cts.Dispose();
                    }
                });
            }
            catch (Exception ex)
            {
                CadGitLog.Error("AsyncRunner.HandleAsync: cannot return to main thread: "
                    + ex.GetType().Name + ": " + ex.Message);
                cts.Dispose();
            }
        }

        private static void Finish<T>(
            Document doc,
            string title,
            bool ok,
            bool cancelled,
            bool unauthorized,
            string? failure,
            T value,
            Func<T, string> describe,
            Action<Document, T>? apply,
            bool clearTokenOn401,
            Func<System.Exception, string>? describeError,
            System.Exception? taskFailure,
            bool lockApply = true)
        {
            UiThread.AssertOnUiThread("AsyncRunner.Finish");
            var active = Application.DocumentManager.MdiActiveDocument;
            if (active == null) return;
            var editor = active.Editor;
            try
            {
                if (cancelled)
                {
                    editor.WriteMessage("\nĐã hủy bỏ.\n");
                    CadGitLog.Info(title + ": user cancelled");
                }
                else if (!ok)
                {
                    if (unauthorized && clearTokenOn401)
                    {
                        CredentialStore.Clear();
                        editor.WriteMessage("\nToken sai hoặc hết hạn. Đã xóa token, hãy chạy CG_LOGIN lại.\n");
                        CadGitLog.Warn(title + ": 401, token removed");
                    }
                    else
                    {
                        string message = failure ?? "Lỗi không rõ.";
                        if (describeError != null && taskFailure != null)
                        {
                            try
                            {
                                message = describeError(taskFailure);
                            }
                            catch (System.Exception)
                            {
                            }
                        }
                        editor.WriteMessage("\nLỗi: " + message + "\n");
                        CadGitLog.Warn(title + ": error: " + message);
                    }
                }
                else
                {
                    editor.WriteMessage("\n" + describe(value) + "\n");
                    CadGitLog.Info(title + ": done");
                    if (apply != null)
                    {
                        if (lockApply)
                        {
                            using (active.LockDocument())
                            {
                                apply(active, value);
                            }
                        }
                        else
                        {
                            apply(active, value);
                        }
                    }
                }
            }
            catch (Exception ex)
            {
                editor.WriteMessage("\nLỗi không lường trước: " + ex.Message + "\n");
                CadGitLog.Error(title + ": " + ex.GetType().Name + ": " + ex.Message);
            }
        }

        /// <summary>
        /// Chờ task CỤC BỘ trên luồng gọi. CHỈ dùng cho `SyncService.CommitAsync`
        /// và `RevertAsync`: toàn bộ là gọi đồng bộ (file + AutoCAD API đòi đúng
        /// luồng lệnh), `await` duy nhất là `CompletedTask` nên không bao giờ treo
        /// UI. TUYỆT ĐỐI không dùng cho mạng (mạng đi `Run`/`RunWithToken`).
        /// </summary>
        public static T AwaitLocal<T>(System.Threading.Tasks.Task<T> task) =>
            task.GetAwaiter().GetResult();

        /// <summary>Kiểm tra `GET /api/v1/health` đồng bộ trên luồng nền (dùng cho CG_CONFIG).</summary>
        public static async Task<bool> CheckHealthAsync(string serverUrl, CancellationToken ct)
        {
            try
            {
                using (var http = new System.Net.Http.HttpClient())
                {
                    http.Timeout = TimeSpan.FromSeconds(10);
                    using (var response = await http.GetAsync(serverUrl.TrimEnd('/') + "/api/v1/health", ct).ConfigureAwait(false))
                    {
                        return response.IsSuccessStatusCode;
                    }
                }
            }
            catch (Exception)
            {
                return false;
            }
        }
    }
}
