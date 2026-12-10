using System;
using System.IO;
using System.Security.Cryptography;
using System.Text;

namespace CadGit.AutoCAD
{
    /// <summary>
    /// Kho token (`%APPDATA%\cadgit\credentials.dat`): mã hóa DPAPI phạm vi
    /// `CurrentUser` (chỉ tài khoản Windows này đọc được).
    ///
    /// Tệp KHÔNG BAO GIỜ chứa token dạng thô (test quét byte). Trên .NET
    /// Framework, `ProtectedData` nằm sẵn trong System.Security.dll.
    /// </summary>
    public sealed class CredentialStore
    {
        public static string FilePath() => Path.Combine(PluginSettings.AppDataDirectory(), "credentials.dat");

        public static void SaveToken(string token)
        {
            if (string.IsNullOrEmpty(token)) throw new ArgumentException("empty token", nameof(token));
            var dir = PluginSettings.AppDataDirectory();
            Directory.CreateDirectory(dir);
            var raw = Encoding.UTF8.GetBytes(token);
            var blob = ProtectedData.Protect(raw, null, DataProtectionScope.CurrentUser);
            Array.Clear(raw, 0, raw.Length);
            var path = FilePath();
            var temp = path + ".tmp-" + Guid.NewGuid().ToString("N");
            File.WriteAllBytes(temp, Encoding.ASCII.GetBytes(Convert.ToBase64String(blob)));
            if (File.Exists(path))
                File.Replace(temp, path, null);
            else
                File.Move(temp, path);
        }

        public static string? LoadToken()
        {
            var path = FilePath();
            if (!File.Exists(path)) return null;
            try
            {
                var text = File.ReadAllText(path).Trim();
                var blob = Convert.FromBase64String(text);
                var raw = ProtectedData.Unprotect(blob, null, DataProtectionScope.CurrentUser);
                var token = Encoding.UTF8.GetString(raw);
                Array.Clear(raw, 0, raw.Length);
                return string.IsNullOrEmpty(token) ? null : token;
            }
            catch (Exception ex) when (ex is IOException || ex is FormatException || ex is CryptographicException || ex is UnauthorizedAccessException)
            {
                return null;
            }
        }

        public static void Clear()
        {
            var path = FilePath();
            try
            {
                if (File.Exists(path)) File.Delete(path);
            }
            catch (Exception ex) when (ex is IOException || ex is UnauthorizedAccessException)
            {
            }
        }
    }
}
