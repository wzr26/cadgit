using System;
using System.Windows.Forms;
using Autodesk.AutoCAD.ApplicationServices;
using Autodesk.AutoCAD.Runtime;
using CadGit.Core.Net;
using AcApp = Autodesk.AutoCAD.ApplicationServices.Application;

namespace CadGit.AutoCAD
{
    /// <summary>
    /// Lệnh cấu hình và đăng nhập (`CG_CONFIG`, `CG_LOGIN`, `CG_LOGOUT`).
    ///
    /// Mọi lệnh là `void` đồng bộ, bọc try/catch ở mức lệnh, báo vào dòng
    /// lệnh (không `async void`: ngoại lệ làm sập AutoCAD).
    /// Hộp thoại mở bằng `ShowModalDialog` (modal ngắn, không giữ
    /// transaction nào — bẫy gisgit); việc mạng đi đường `AsyncRunner`
    /// (luôn bất đồng bộ trên luồng UI).
    /// </summary>
    public class PluginCommands
    {
        [CommandMethod("CG_CONFIG")]
        public void Configure()
        {
            var doc = AcApp.DocumentManager.MdiActiveDocument;
            if (doc == null) return;
            var ed = doc.Editor;
            try
            {
                var current = PluginSettings.Load();
                string url;
                bool autoSave;
                using (var dialog = new ServerDialog(current.ServerUrl, current.AutoSaveQsave))
                {
                    if (AcApp.ShowModalDialog(dialog) != System.Windows.Forms.DialogResult.OK) return;
                    url = dialog.ServerUrl;
                    autoSave = dialog.AutoSaveQsave;
                }
                // Health check nền, xong mới lưu (không chặn UI chờ mạng).
                AsyncRunner.RunAnonymous<bool>(
                    doc,
                    "cadgit - Kiểm tra máy chủ",
                    ct => AsyncRunner.CheckHealthAsync(url, ct),
                    ok => ok
                        ? "Máy chủ trả lời. Đã lưu: " + url
                        : "Không nối được tới máy chủ. Địa chỉ chưa được lưu.",
                    (active, ok) =>
                    {
                        if (ok)
                        {
                            SaveServerConfig(url, autoSave);
                        }
                        else
                        {
                            CadGitLog.Warn("CG_CONFIG: health check failed: " + url);
                        }
                    });
            }
            catch (System.Exception ex)
            {
                ed.WriteMessage("\nLỗi: " + ex.Message + "\n");
                CadGitLog.Error("CG_CONFIG: " + ex.GetType().Name + ": " + ex.Message);
            }
        }

        [CommandMethod("CG_LOGIN")]
        public void Login()
        {
            var doc = AcApp.DocumentManager.MdiActiveDocument;
            if (doc == null) return;
            var ed = doc.Editor;
            try
            {
                var settings = PluginSettings.Load();
                if (string.IsNullOrEmpty(settings.ServerUrl))
                {
                    ed.WriteMessage("\nChưa cấu hình máy chủ. Chạy CG_CONFIG trước.\n");
                    return;
                }
                string token;
                using (var dialog = new LoginDialog(settings.ServerUrl))
                {
                    if (AcApp.ShowModalDialog(dialog) != System.Windows.Forms.DialogResult.OK) return;
                    token = dialog.Token;
                }
                // Lưu trước, xác thực qua GetMeAsync; 401 thì tự xóa.
                // Tác giả commit ghi ở lần CG_LOGIN gần nhất (commit được khi mất mạng).
                CredentialStore.SaveToken(token);
                AsyncRunner.RunWithToken<MeInfo>(
                    doc,
                    "cadgit - Đăng nhập",
                    settings.ServerUrl,
                    token,
                    (client, ct, progress) => client.GetMeAsync(ct),
                    me => "Đăng nhập: " + me.Login,
                    (active, me) => CompleteLogin(me),
                    clearTokenOn401: true);
            }
            catch (System.Exception ex)
            {
                ed.WriteMessage("\nLỗi: " + ex.Message + "\n");
                CadGitLog.Error("CG_LOGIN: " + ex.GetType().Name + ": " + ex.Message);
            }
        }

        [CommandMethod("CG_LOGOUT")]
        public void Logout()
        {
            var doc = AcApp.DocumentManager.MdiActiveDocument;
            if (doc == null) return;
            var ed = doc.Editor;
            try
            {
                CredentialStore.Clear();
                ed.WriteMessage("\nĐã đăng xuất (xóa token trên máy này).\n");
                CadGitLog.Info("CG_LOGOUT");
            }
            catch (System.Exception ex)
            {
                ed.WriteMessage("\nLỗi: " + ex.Message + "\n");
                CadGitLog.Error("CG_LOGOUT: " + ex.GetType().Name + ": " + ex.Message);
            }
        }

        /// <summary>
        /// Phần "làm" của `CG_CONFIG` (P5-08 tách khỏi hộp thoại): lưu URL và
        /// tùy chọn tự QSAVE sau khi health đã trả lời. Dùng chung với
        /// `CG_SELFTEST`.
        /// </summary>
        internal static void SaveServerConfig(string url, bool autoSave)
        {
            var settings = PluginSettings.Load();
            settings.ServerUrl = url;
            settings.AutoSaveQsave = autoSave;
            settings.Save();
            CadGitLog.Info("CG_CONFIG: " + url);
        }

        /// <summary>
        /// Phần "làm" của `CG_LOGIN` sau khi `GET /me` thành công: nhớ tác giả
        /// commit (commit được khi mất mạng). Dùng chung với `CG_SELFTEST`.
        /// </summary>
        internal static void CompleteLogin(MeInfo me)
        {
            var saved = PluginSettings.Load();
            saved.AuthorId = me.Id;
            saved.AuthorName = me.Login;
            saved.Save();
        }
    }
}
