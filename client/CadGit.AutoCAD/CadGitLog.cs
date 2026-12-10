using System;
using System.IO;

namespace CadGit.AutoCAD
{
    /// <summary>
    /// Log tệp (`%LOCALAPPDATA%\cadgit\logs\cadgit-YYYYMMDD.log`).
    ///
    /// KHÔNG BAO GIỜ ghi token/mật khẩu: mọi hàm chỉ nhận chuỗi đã làm sạch,
    /// không có tham số token. Gọi từ bất kỳ luồng nào (khóa trong).
    /// </summary>
    public static class CadGitLog
    {
        private static readonly object Gate = new object();

        public static string LogDirectory
        {
            get
            {
                var local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
                if (string.IsNullOrEmpty(local)) local = Path.GetTempPath();
                return Path.Combine(local, "cadgit", "logs");
            }
        }

        public static void Info(string message) => Write("INFO", message);

        public static void Warn(string message) => Write("WARN", message);

        public static void Error(string message) => Write("ERROR", message);

        private static void Write(string level, string message)
        {
            try
            {
                lock (Gate)
                {
                    Directory.CreateDirectory(LogDirectory);
                    var path = Path.Combine(LogDirectory, "cadgit-" + DateTime.Now.ToString("yyyyMMdd") + ".log");
                    File.AppendAllText(path, DateTime.Now.ToString("o") + " [" + level + "] " + message + Environment.NewLine);
                }
            }
            catch (Exception)
            {
                // Ghi log không bao giờ được làm sập lệnh.
            }
        }
    }
}
