using System;
using System.Collections.Generic;
using System.IO;
using Newtonsoft.Json;

namespace CadGit.AutoCAD.Mapping.Presentation
{
    /// <summary>
    /// 10 lời nhắn commit gần nhất (`%LOCALAPPDATA%\cadgit\recent-messages.json`,
    /// bẫy P5-04: không nhét vào bản vẽ). Đường dẫn chèn được cho test.
    /// </summary>
    public static class RecentMessages
    {
        public const int MaxCount = 10;

        public static string DefaultPath()
        {
            var local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            if (string.IsNullOrEmpty(local)) local = Path.GetTempPath();
            return Path.Combine(local, "cadgit", "recent-messages.json");
        }

        public static List<string> Load(string? path = null)
        {
            string file = path ?? DefaultPath();
            if (!File.Exists(file)) return new List<string>();
            try
            {
                var parsed = JsonConvert.DeserializeObject<List<string>>(File.ReadAllText(file));
                if (parsed == null) return new List<string>();
                var result = new List<string>();
                foreach (var item in parsed)
                {
                    if (!string.IsNullOrWhiteSpace(item) && !result.Contains(item))
                        result.Add(item);
                    if (result.Count >= MaxCount) break;
                }
                return result;
            }
            catch (Exception ex) when (ex is IOException || ex is JsonException || ex is UnauthorizedAccessException)
            {
                return new List<string>();
            }
        }

        public static void Push(string message, string? path = null)
        {
            string text = (message ?? string.Empty).Trim();
            if (text.Length == 0) return;
            var list = Load(path);
            list.Remove(text);
            list.Insert(0, text);
            while (list.Count > MaxCount) list.RemoveAt(list.Count - 1);
            string file = path ?? DefaultPath();
            try
            {
                var dir = Path.GetDirectoryName(file);
                if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
                File.WriteAllText(file, JsonConvert.SerializeObject(list, Formatting.Indented));
            }
            catch (Exception ex) when (ex is IOException || ex is UnauthorizedAccessException)
            {
            }
        }
    }
}
