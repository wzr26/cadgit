using System;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Autodesk.AutoCAD.ApplicationServices;
using AcApp = Autodesk.AutoCAD.ApplicationServices.Application;

namespace CadGit.AutoCAD
{
    /// <summary>
    /// Cơ chế DUY NHẤT để quay về luồng chính của AutoCAD (P5-07a).
    ///
    /// Vì sao không dùng `Application.DocumentManager.ExecuteInApplicationContext`:
    /// hàm đó **không** chuyển luồng — gọi từ thread pool thì AutoCAD phát
    /// `Application.Idle` trên thread pool, handler ribbon (WPF) kiểm tra
    /// `Dispatcher.VerifyAccess()` và ném "The calling thread cannot access
    /// this object" (hộp Unhandled exception, log 02/11).
    ///
    /// Cách làm: giữ một `System.Windows.Forms.Control` được tạo trong
    /// `PluginApp.Initialize` (luồng chính, lúc AutoCAD đang nạp plugin).
    /// `Post`/`InvokeAsync` dùng `Control.BeginInvoke` để xếp việc vào đúng
    /// hàng đợi thông điệp của luồng đó. Mọi API AutoCAD (Document, Editor,
    /// Database, LockDocument, ShowModalDialog, palette) chỉ được gọi trong
    /// callback của hai hàm này.
    /// </summary>
    public static class UiThread
    {
        private static Control? _marshal;
        private static int _uiThreadId;
        private static bool _initialized;

        /// <summary>Gọi một lần trong `PluginApp.Initialize` (luồng chính).</summary>
        public static void Initialize()
        {
            if (_initialized) return;
            _uiThreadId = Thread.CurrentThread.ManagedThreadId;
            _marshal = new Control();
            // Ép tạo handle ngay trên luồng chính; BeginInvoke cần handle.
            var handle = _marshal.Handle;
            _initialized = true;
            CadGitLog.Info("UiThread: initialized on thread " + _uiThreadId + " (handle " + handle + ")");
        }

        public static bool IsInitialized => _initialized && _marshal != null && _marshal.IsHandleCreated;

        public static bool IsOnUiThread => _initialized && Thread.CurrentThread.ManagedThreadId == _uiThreadId;

        /// <summary>Mã luồng chính đã chụp trong `Initialize` (dùng cho chẩn đoán).</summary>
        public static int UiThreadId => _uiThreadId;

        /// <summary>
        /// Xếp việc vào luồng chính, không chờ. Dùng cho đóng cửa sổ + Finish.
        /// </summary>
        public static void Post(Action action)
        {
            var marshal = Require();
            try
            {
                marshal.BeginInvoke(new Action(() =>
                {
                    try
                    {
                        action();
                    }
                    catch (Exception ex)
                    {
                        CadGitLog.Error("UiThread.Post: " + ex.GetType().Name + ": " + ex.Message);
                    }
                }));
            }
            catch (Exception ex)
            {
                CadGitLog.Error("UiThread.Post BeginInvoke: " + ex.GetType().Name + ": " + ex.Message);
                throw;
            }
        }

        /// <summary>
        /// Chạy `func` trên luồng chính và trả kết quả. TCS dùng
        /// `RunContinuationsAsynchronously` để phần sau `await` không chạy
        /// ngược trên luồng UI (sẽ chặn AutoCAD nếu là việc mạng).
        /// </summary>
        public static Task<T> InvokeAsync<T>(Func<T> func)
        {
            var marshal = Require();
            var completion = new TaskCompletionSource<T>(TaskCreationOptions.RunContinuationsAsynchronously);
            try
            {
                marshal.BeginInvoke(new Action(() =>
                {
                    try
                    {
                        completion.TrySetResult(func());
                    }
                    catch (Exception ex)
                    {
                        completion.TrySetException(ex);
                    }
                }));
            }
            catch (Exception ex)
            {
                completion.TrySetException(ex);
            }
            return completion.Task;
        }

        public static Task InvokeAsync(Action action) =>
            InvokeAsync<bool>(() => { action(); return true; });

        /// <summary>
        /// Gọi `ExecuteInApplicationContext` — CHỈ từ luồng chính. Dùng để
        /// thoát ngữ cảnh lệnh trước khi mở hộp thoại/sửa bản vẽ.
        /// </summary>
        public static void RunInApplicationContext(Action action)
        {
            AssertOnUiThread("UiThread.RunInApplicationContext");
            AcApp.DocumentManager.ExecuteInApplicationContext(_ => action(), null);
        }

        /// <summary>
        /// Chốt an toàn: sai luồng thì ghi log `wrong thread` và ném lỗi rõ ràng
        /// thay vì để AutoCAD ném "Unhandled exception" khó đọc.
        /// </summary>
        public static void AssertOnUiThread(string where)
        {
            if (IsOnUiThread) return;
            string message = "wrong thread: " + where + " running on thread "
                + Thread.CurrentThread.ManagedThreadId + ", expected thread " + _uiThreadId;
            CadGitLog.Error(message);
            throw new InvalidOperationException(message);
        }

        public static void Shutdown()
        {
            if (!_initialized) return;
            try
            {
                _marshal?.Dispose();
            }
            catch (Exception)
            {
            }
            _marshal = null;
            _initialized = false;
        }

        private static Control Require()
        {
            if (!IsInitialized)
                throw new InvalidOperationException("UiThread not initialized (PluginApp.Initialize has not run).");
            return _marshal!;
        }
    }
}
