using System;
using System.Threading;
using System.Windows.Threading;
using AcApp = Autodesk.AutoCAD.ApplicationServices.Application;

namespace CadGit.AutoCAD
{
    /// <summary>
    /// Bộ dò lỗi luồng/ngoại lệ cho smoke test GUI (P5-08). CHỈ GHI NHẬN:
    /// không đánh dấu Handled cho ngoại lệ của AutoCAD, không nuốt lỗi.
    ///
    /// - `Application.Idle` phải chạy trên đúng luồng mà `UiThread` chụp lúc
    ///   `PluginApp.Initialize`; sai luồng thì ghi `wrong thread: Idle` (đúng lỗi
    ///   P5-07a) và bật cờ để `CG_SELFTEST` báo FAIL.
    /// - Ngoại lệ không bắt ở AppDomain/WinForms/WPF chỉ ghi `unhandled:` kèm
    ///   stack; script smoke đọc log và FAIL.
    ///
    /// Bật suốt thời gian plugin nạp (gọi trong `PluginApp.Initialize`, sau
    /// `UiThread.Initialize`).
    /// </summary>
    public static class Diagnostics
    {
        private static int _initialized;
        private static int _idleWrongThread;
        private static int _unhandled;

        /// <summary>Đã thấy `Application.Idle` chạy sai luồng (P5-07a).</summary>
        public static bool HasThreadViolation => Volatile.Read(ref _idleWrongThread) > 0;

        /// <summary>Đã thấy ngoại lệ không bắt (chỉ để báo kết quả).</summary>
        public static bool HasUnhandledException => Volatile.Read(ref _unhandled) > 0;

        public static void Initialize()
        {
            if (Interlocked.Exchange(ref _initialized, 1) != 0) return;

            try
            {
                AcApp.Idle += OnIdle;
            }
            catch (Exception ex)
            {
                CadGitLog.Warn("Diagnostics: cannot register Application.Idle: " + ex.Message);
            }
            try
            {
                AppDomain.CurrentDomain.UnhandledException += OnAppDomainUnhandled;
            }
            catch (Exception ex)
            {
                CadGitLog.Warn("Diagnostics: cannot register AppDomain.UnhandledException: " + ex.Message);
            }
            try
            {
                System.Windows.Forms.Application.ThreadException += OnWinFormsThreadException;
            }
            catch (Exception ex)
            {
                CadGitLog.Warn("Diagnostics: cannot register Application.ThreadException: " + ex.Message);
            }
            try
            {
                Dispatcher.CurrentDispatcher.UnhandledException += OnDispatcherUnhandled;
            }
            catch (Exception ex)
            {
                CadGitLog.Warn("Diagnostics: cannot register Dispatcher.UnhandledException: " + ex.Message);
            }
            CadGitLog.Info("Diagnostics: thread/unhandled exception monitor enabled");
        }

        private static void OnIdle(object? sender, EventArgs e)
        {
            if (!UiThread.IsInitialized || UiThread.IsOnUiThread) return;
            Interlocked.Increment(ref _idleWrongThread);
            CadGitLog.Error("wrong thread: Idle running on thread "
                + Thread.CurrentThread.ManagedThreadId + ", expected thread " + UiThread.UiThreadId);
        }

        private static void OnAppDomainUnhandled(object? sender, UnhandledExceptionEventArgs e)
        {
            Interlocked.Increment(ref _unhandled);
            CadGitLog.Error("unhandled: AppDomain " + Describe(e.ExceptionObject as Exception));
        }

        private static void OnWinFormsThreadException(object? sender, System.Threading.ThreadExceptionEventArgs e)
        {
            Interlocked.Increment(ref _unhandled);
            CadGitLog.Error("unhandled: WinForms " + Describe(e.Exception));
        }

        private static void OnDispatcherUnhandled(object? sender, DispatcherUnhandledExceptionEventArgs e)
        {
            Interlocked.Increment(ref _unhandled);
            CadGitLog.Error("unhandled: Dispatcher " + Describe(e.Exception));
            // KHÔNG đặt e.Handled: AutoCAD quyết định, bộ dò chỉ ghi nhận.
        }

        private static string Describe(Exception? ex)
        {
            if (ex == null) return "(not an Exception)";
            string stack = ex.StackTrace ?? string.Empty;
            return ex.GetType().FullName + ": " + ex.Message
                + (stack.Length == 0 ? string.Empty : Environment.NewLine + stack);
        }
    }
}
