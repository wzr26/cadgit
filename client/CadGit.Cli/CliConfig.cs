using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

namespace CadGit.Cli;

/// <summary>Cấu hình người dùng (`~/.cadgit/config.json`, ghi đè bằng `CADGIT_HOME`).
/// Token mã hóa DPAPI trên Windows, nơi khác lưu file quyền 600.</summary>
public sealed class CliConfig
{
    public string? Server { get; set; }
    public string? TokenProtected { get; set; }
    public long AuthorId { get; set; }
    public string AuthorName { get; set; } = string.Empty;

    public static string HomeDir()
    {
        var fromEnv = Environment.GetEnvironmentVariable("CADGIT_HOME");
        if (!string.IsNullOrEmpty(fromEnv)) return fromEnv;
        var home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        if (string.IsNullOrEmpty(home)) home = Directory.GetCurrentDirectory();
        return Path.Combine(home, ".cadgit");
    }

    public static string ConfigPath() => Path.Combine(HomeDir(), "config.json");

    public static CliConfig Load()
    {
        var path = ConfigPath();
        if (!File.Exists(path)) return new CliConfig();
        try
        {
            return JsonConvert.DeserializeObject<CliConfig>(File.ReadAllText(path)) ?? new CliConfig();
        }
        catch (Exception ex) when (ex is IOException || ex is JsonException)
        {
            return new CliConfig();
        }
    }

    public void Save()
    {
        var dir = HomeDir();
        Directory.CreateDirectory(dir);
        var path = ConfigPath();
        var temp = path + ".tmp-" + Guid.NewGuid().ToString("N");
        File.WriteAllText(temp, JsonConvert.SerializeObject(this, Formatting.Indented));
        if (File.Exists(path))
            File.Replace(temp, path, null);
        else
            File.Move(temp, path);
        if (!RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
        {
            try
            {
                File.SetUnixFileMode(path, UnixFileMode.UserRead | UnixFileMode.UserWrite);
            }
            catch (Exception ex) when (ex is IOException || ex is UnauthorizedAccessException || ex is PlatformNotSupportedException)
            {
            }
        }
    }

    public string? Token
    {
        get
        {
            if (string.IsNullOrEmpty(TokenProtected)) return null;
            if (RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
            {
                try
                {
                    var protectedBytes = Convert.FromBase64String(TokenProtected);
                    var raw = System.Security.Cryptography.ProtectedData.Unprotect(
                        protectedBytes, null, System.Security.Cryptography.DataProtectionScope.CurrentUser);
                    return Encoding.UTF8.GetString(raw);
                }
                catch (Exception ex) when (ex is FormatException || ex is System.Security.Cryptography.CryptographicException)
                {
                    return null;
                }
            }
            return TokenProtected;
        }
        set
        {
            if (value == null)
            {
                TokenProtected = null;
                return;
            }
            if (RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
            {
                var raw = Encoding.UTF8.GetBytes(value);
                var protectedBytes = System.Security.Cryptography.ProtectedData.Protect(
                    raw, null, System.Security.Cryptography.DataProtectionScope.CurrentUser);
                TokenProtected = Convert.ToBase64String(protectedBytes);
            }
            else
            {
                TokenProtected = value;
            }
        }
    }
}
