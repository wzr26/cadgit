using System.Collections.Generic;
using Newtonsoft.Json;

namespace CadGit.Core.Repo;

/// <summary>Cấu hình remote trong <see cref="RepoConfig"/> (plan §6.4).</summary>
public sealed class RemoteConfig
{
    [JsonProperty("url")]
    public string Url { get; set; } = string.Empty;

    [JsonProperty("owner")]
    public string Owner { get; set; } = string.Empty;

    [JsonProperty("repo")]
    public string Repo { get; set; } = string.Empty;
}

/// <summary>
/// `config.json` của kho (docs/plan/plan.md §6.4):
/// remote, `trackedLayers`, `units`, `autoSave`, `format: 1`.
/// </summary>
public sealed class RepoConfig
{
    [JsonProperty("remote")]
    public RemoteConfig? Remote { get; set; }

    [JsonProperty("trackedLayers")]
    public List<string> TrackedLayers { get; set; } = new List<string>();

    [JsonProperty("units")]
    public string Units { get; set; } = "m";

    [JsonProperty("autoSave")]
    public bool AutoSave { get; set; } = true;

    [JsonProperty("format")]
    public int Format { get; set; } = 1;

    /// <summary>Đọc và kiểm tra config (format khác 1 thì từ chối).</summary>
    public static RepoConfig Read(string path)
    {
        var json = AtomicFile.ReadAllText(path);
        var config = JsonConvert.DeserializeObject<RepoConfig>(json);
        if (config == null)
            throw TreeErrors.InvalidSnapshot("config.json không hợp lệ");
        if (config.Format != 1)
        {
            throw TreeErrors.InvalidSnapshot("định dạng kho không hỗ trợ",
                new Dictionary<string, object?> { ["format"] = config.Format });
        }
        if (config.TrackedLayers == null)
            throw TreeErrors.InvalidSnapshot("config.json không hợp lệ");
        return config;
    }

    public void Write(string path)
    {
        AtomicFile.WriteAllText(path, JsonConvert.SerializeObject(this, Formatting.Indented));
    }
}
