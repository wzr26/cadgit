using System;
using System.IO;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

namespace CadGit.AutoCAD
{
    /// <summary>
    /// Cài đặt plugin (`%APPDATA%\cadgit\settings.json`): URL server +
    /// tác giả commit (ghi ở lần `CG_LOGIN` gần nhất để commit khi mất mạng).
    /// Ghi nguyên tử (tệp tạm + thay thế). Không chứa token.
    /// </summary>
    public sealed class PluginSettings
    {
        public string ServerUrl { get; set; } = string.Empty;
        public long AuthorId { get; set; }
        public string AuthorName { get; set; } = string.Empty;

        /// <summary>Tự QSAVE sau pull/resolve (tắt được ở CG_CONFIG).</summary>
        public bool AutoSaveQsave { get; set; } = true;

        public static string AppDataDirectory()
        {
            var appData = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
            if (string.IsNullOrEmpty(appData)) appData = Path.GetTempPath();
            return Path.Combine(appData, "cadgit");
        }

        public static string FilePath() => Path.Combine(AppDataDirectory(), "settings.json");

        public static PluginSettings Load()
        {
            var path = FilePath();
            if (!File.Exists(path)) return new PluginSettings();
            try
            {
                var parsed = JObject.Parse(File.ReadAllText(path));
                return new PluginSettings
                {
                    ServerUrl = parsed["serverUrl"] is JValue v && v.Type == JTokenType.String && v.Value is string s
                        ? s.Trim()
                        : string.Empty,
                    AuthorId = parsed["authorId"] is JValue a && a.Type == JTokenType.Integer && a.Value is long id
                        ? id
                        : 0,
                    AuthorName = parsed["authorName"] is JValue n && n.Type == JTokenType.String && n.Value is string name
                        ? name
                        : string.Empty,
                    AutoSaveQsave = !(parsed["autoSaveQsave"] is JValue q && q.Type == JTokenType.Boolean && !(bool)q.Value!),
                };
            }
            catch (Exception ex) when (ex is IOException || ex is JsonException || ex is UnauthorizedAccessException)
            {
                return new PluginSettings();
            }
        }

        public void Save()
        {
            var dir = AppDataDirectory();
            Directory.CreateDirectory(dir);
            var path = FilePath();
            var temp = path + ".tmp-" + Guid.NewGuid().ToString("N");
            var payload = new JObject
            {
                ["serverUrl"] = ServerUrl,
                ["authorId"] = AuthorId,
                ["authorName"] = AuthorName,
                ["autoSaveQsave"] = AutoSaveQsave,
            };
            File.WriteAllText(temp, payload.ToString(Formatting.Indented));
            if (File.Exists(path))
                File.Replace(temp, path, null);
            else
                File.Move(temp, path);
        }

        /// <summary>Chuẩn hóa URL: bắt buộc http/https, bỏ `/` cuối (dùng chung Core).</summary>
        public static bool TryNormalizeServerUrl(string? input, out string normalized, out string error) =>
            CadGit.Core.Net.ServerUrl.TryNormalize(input, out normalized, out error);
    }
}
