using System.Collections.Generic;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

namespace CadGit.Core.Net;

/// <summary>Một object trên dây (spec/protocol.md §2): hash, kind, body chuỗi canonical.</summary>
public sealed class WireObject
{
    [JsonProperty("hash")]
    public string Hash { get; set; } = string.Empty;

    [JsonProperty("kind")]
    public string Kind { get; set; } = string.Empty;

    [JsonProperty("body")]
    public string Body { get; set; } = string.Empty;

    public ObjectKind ToObjectKind()
    {
        switch (Kind)
        {
            case "blob": return ObjectKind.Blob;
            case "tree": return ObjectKind.Tree;
            case "commit": return ObjectKind.Commit;
            default: throw TreeErrors.BadSchema("kind không hợp lệ: " + Kind);
        }
    }
}

/// <summary>Một ref: tên đầy đủ và commit nó trỏ tới.</summary>
public sealed class RefInfo
{
    [JsonProperty("name")]
    public string Name { get; set; } = string.Empty;

    [JsonProperty("commit")]
    public string Commit { get; set; } = string.Empty;
}

/// <summary>Kết quả `GET .../git/refs`.</summary>
public sealed class RefsResponse
{
    [JsonProperty("refs")]
    public List<RefInfo> Refs { get; set; } = new List<RefInfo>();

    [JsonProperty("defaultBranch")]
    public string DefaultBranch { get; set; } = string.Empty;
}

/// <summary>Kết quả `POST .../git/objects/has`: các hash server còn thiếu.</summary>
public sealed class HasResponse
{
    [JsonProperty("missing")]
    public List<string> Missing { get; set; } = new List<string>();
}

/// <summary>Kết quả `POST .../git/objects`: đã nhận và đã có.</summary>
public sealed class PutResponse
{
    [JsonProperty("accepted")]
    public int Accepted { get; set; }

    [JsonProperty("existing")]
    public int Existing { get; set; }
}

/// <summary>Kết quả `POST .../git/refs/update`: ref và commit mới (null khi xóa nhánh).</summary>
public sealed class UpdateRefResponse
{
    [JsonProperty("ref")]
    public string Ref { get; set; } = string.Empty;

    [JsonProperty("commit")]
    public string? Commit { get; set; }
}

/// <summary>Kết quả một vòng `POST .../git/fetch`.</summary>
public sealed class FetchResponse
{
    [JsonProperty("objects")]
    public List<WireObject> Objects { get; set; } = new List<WireObject>();

    [JsonProperty("commits")]
    public List<string> Commits { get; set; } = new List<string>();

    [JsonProperty("complete")]
    public bool Complete { get; set; }
}

/// <summary>Một repo trong danh sách (`GET /repos`, kèm quyền của tôi).</summary>
public sealed class RepoListItem
{
    [JsonProperty("owner")]
    public AccountRef Owner { get; set; } = new AccountRef();

    [JsonProperty("name")]
    public string Name { get; set; } = string.Empty;

    [JsonProperty("units")]
    public string Units { get; set; } = string.Empty;

    [JsonProperty("myPermission")]
    public string? MyPermission { get; set; }

    [JsonProperty("empty")]
    public bool Empty { get; set; }

    public string FullName => Owner.Login + "/" + Name;
}

/// <summary>Tham chiếu tài khoản gọn (`owner` trong repo).</summary>
public sealed class AccountRef
{
    [JsonProperty("login")]
    public string Login { get; set; } = string.Empty;

    [JsonProperty("kind")]
    public string Kind { get; set; } = string.Empty;
}

/// <summary>Lịch sử một object (`GET .../objects/{oid}/history`, cho CG_BLAME).</summary>
public sealed class ObjectHistoryEntry
{
    [JsonProperty("commit")]
    public CommitSummaryEntry Commit { get; set; } = new CommitSummaryEntry();

    [JsonProperty("change")]
    public string Change { get; set; } = string.Empty;

    [JsonProperty("layer")]
    public string? Layer { get; set; }

    [JsonProperty("type")]
    public string? Type { get; set; }
}

/// <summary>Tóm tắt commit trong lịch sử object.</summary>
public sealed class CommitSummaryEntry
{
    [JsonProperty("hash")]
    public string Hash { get; set; } = string.Empty;

    [JsonProperty("message")]
    public string Message { get; set; } = string.Empty;

    [JsonProperty("author")]
    public UserRef Author { get; set; } = new UserRef();

    [JsonProperty("time")]
    public string Time { get; set; } = string.Empty;
}

/// <summary>Tham chiếu người dùng gọn (`UserRef`: id + name).</summary>
public sealed class UserRef
{
    [JsonProperty("id")]
    public long Id { get; set; }

    [JsonProperty("name")]
    public string Name { get; set; } = string.Empty;
}

/// <summary>Một layer có chủ mà người gọi không thuộc chủ đó (P7-05, `POST .../layer-owners/check`).</summary>
public sealed class ForeignLayerInfo
{
    [JsonProperty("layer")]
    public string Layer { get; set; } = string.Empty;

    [JsonProperty("owners")]
    public string Owners { get; set; } = string.Empty;
}

/// <summary>Kết quả `POST .../layer-owners/check`.</summary>
public sealed class LayerOwnerCheckResponse
{
    [JsonProperty("layers")]
    public List<ForeignLayerInfo> Layers { get; set; } = new List<ForeignLayerInfo>();
}

/// <summary>Tài khoản đang đăng nhập (`GET /me`).</summary>
public sealed class MeInfo
{
    [JsonProperty("id")]
    public long Id { get; set; }

    [JsonProperty("login")]
    public string Login { get; set; } = string.Empty;

    [JsonProperty("isSiteAdmin")]
    public bool IsSiteAdmin { get; set; }
}

/// <summary>Chi tiết repo (`GET /repos/{owner}/{repo}`). Chỉ đọc các trường client cần.</summary>
public sealed class RepoInfo
{
    [JsonProperty("id")]
    public long Id { get; set; }

    [JsonProperty("name")]
    public string Name { get; set; } = string.Empty;

    [JsonProperty("visibility")]
    public string Visibility { get; set; } = string.Empty;

    [JsonProperty("defaultBranch")]
    public string DefaultBranch { get; set; } = string.Empty;

    [JsonProperty("units")]
    public string Units { get; set; } = string.Empty;
}

/// <summary>Quyền thực tế (`GET .../permission`).</summary>
public sealed class PermissionInfo
{
    [JsonProperty("permission")]
    public string Permission { get; set; } = string.Empty;

    [JsonProperty("sources")]
    public List<string> Sources { get; set; } = new List<string>();
}

/// <summary>Đọc DTO từ JToken, thiếu/sai thì ném lỗi rõ ràng (không null lọt qua).</summary>
internal static class DtoReader
{
    public static T Read<T>(JToken token, string what)
    {
        try
        {
            var value = token.ToObject<T>();
            if (value == null)
                throw TreeErrors.BadSchema(what + " rong");
            return value;
        }
        catch (Newtonsoft.Json.JsonException ex)
        {
            throw TreeErrors.BadSchema(what + " sai dang: " + ex.Message);
        }
    }

    public static IReadOnlyList<T> ReadList<T>(JToken token, string what)
    {
        try
        {
            var value = token.ToObject<List<T>>();
            if (value == null)
                throw TreeErrors.BadSchema(what + " rong");
            return value;
        }
        catch (Newtonsoft.Json.JsonException ex)
        {
            throw TreeErrors.BadSchema(what + " sai dang: " + ex.Message);
        }
    }
}
