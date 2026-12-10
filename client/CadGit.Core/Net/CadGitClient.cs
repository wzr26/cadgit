using System;
using System.Collections.Generic;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Threading;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

namespace CadGit.Core.Net;

/// <summary>
/// Client HTTP bất đồng bộ cho giao thức Git (spec/openapi.yaml, protocol §2–5).
///
/// Một `HttpClient` dùng chung, `Authorization: Bearer`, mọi thao tác nhận
/// `CancellationToken` và `IProgress&lt;SyncProgress&gt;`. Không bao giờ chặn luồng
/// gọi: mọi chờ đợi đều là `await` bất đồng bộ (an toàn khi gọi từ luồng UI).
///
/// Thử lại tự động CHỈ cho thao tác lũy đẳng (`has`, `objects`, `fetch`, GET):
/// tối đa 3 lần, giãn dần, khi lỗi mạng tạm thời/timeout/429/5xx.
/// `refs/update` KHÔNG BAO GIỜ tự thử lại (thử lại CAS có thể ghi đè người khác).
/// </summary>
public class CadGitClient : IDisposable
{
    private const int MaxAttempts = 3;
    private const int RetryBaseDelayMs = 100;
    private const int MaxFetchRounds = 100;
    private const long MaxBatchBytes = 5L * 1024 * 1024;
    private const int MaxBatchObjects = 5000;

    private readonly HttpClient _http;
    private bool _disposed;

    /// <param name="baseUrl">Gốc server, ví dụ `http://127.0.0.1:3400` (client tự thêm `/api/v1`).</param>
    /// <param name="token">Access token (`Authorization: Bearer`). Không ghi vào log.</param>
    /// <param name="handler">Handler chèn cho test. Đừng dùng handler của AutoCAD.</param>
    /// <param name="timeoutSeconds">Timeout mỗi request.</param>
    public CadGitClient(string baseUrl, string token, HttpMessageHandler? handler = null, int timeoutSeconds = 100)
    {
        if (string.IsNullOrEmpty(baseUrl))
            throw new ArgumentException("baseUrl không được rỗng", nameof(baseUrl));
        if (string.IsNullOrEmpty(token))
            throw new ArgumentException("token không được rỗng", nameof(token));
        _http = handler == null ? new HttpClient() : new HttpClient(handler);
        _http.BaseAddress = new Uri(baseUrl.TrimEnd('/') + "/api/v1/");
        _http.DefaultRequestHeaders.Authorization =
            new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", token);
        _http.Timeout = TimeSpan.FromSeconds(timeoutSeconds);
    }

    public void Dispose()
    {
        if (_disposed) return;
        _disposed = true;
        _http.Dispose();
    }

    // ---------------------------------------------------------------- doc

    public virtual async System.Threading.Tasks.Task<MeInfo> GetMeAsync(CancellationToken ct = default, IProgress<SyncProgress>? progress = null)
    {
        var body = await GetAsync("me", ct, progress, "has").ConfigureAwait(false);
        return DtoReader.Read<MeInfo>(body, "GET /me");
    }

    public virtual async System.Threading.Tasks.Task<RepoInfo> GetRepoAsync(string owner, string repo, CancellationToken ct = default, IProgress<SyncProgress>? progress = null)
    {
        var body = await GetAsync("repos/" + Encode(owner) + "/" + Encode(repo), ct, progress, "has").ConfigureAwait(false);
        return DtoReader.Read<RepoInfo>(body, "GET /repos/{owner}/{repo}");
    }

    public virtual async System.Threading.Tasks.Task<PermissionInfo> GetPermissionAsync(string owner, string repo, CancellationToken ct = default, IProgress<SyncProgress>? progress = null)
    {
        var body = await GetAsync("repos/" + Encode(owner) + "/" + Encode(repo) + "/permission", ct, progress, "has").ConfigureAwait(false);
        return DtoReader.Read<PermissionInfo>(body, "GET /permission");
    }

    public virtual async System.Threading.Tasks.Task<RefsResponse> GetRefsAsync(string owner, string repo, CancellationToken ct = default, IProgress<SyncProgress>? progress = null)
    {
        var body = await GetAsync("repos/" + Encode(owner) + "/" + Encode(repo) + "/git/refs", ct, progress, "has").ConfigureAwait(false);
        return DtoReader.Read<RefsResponse>(body, "GET /git/refs");
    }

    /// <summary>
    /// Kiểm trước (P7-05): trong các layer (khóa layer) đưa vào, những layer có chủ mà
    /// người gọi không thuộc chủ đó. Chỉ để cảnh báo, server không bao giờ chặn vì việc này.
    /// </summary>
    public virtual async System.Threading.Tasks.Task<IReadOnlyList<ForeignLayerInfo>> CheckLayerOwnersAsync(string owner, string repo, IReadOnlyList<string> layers, CancellationToken ct = default)
    {
        var payload = new JObject { ["layers"] = new JArray(layers) };
        var body = await PostAsync("repos/" + Encode(owner) + "/" + Encode(repo) + "/layer-owners/check", payload, ct, null, "has", false).ConfigureAwait(false);
        return DtoReader.Read<LayerOwnerCheckResponse>(body, "POST /layer-owners/check").Layers;
    }

    /// <summary>Danh sách repo tôi thấy được (kèm quyền, `GET /repos`).</summary>
    public virtual async System.Threading.Tasks.Task<IReadOnlyList<RepoListItem>> ListMyReposAsync(CancellationToken ct = default, IProgress<SyncProgress>? progress = null)
    {
        var body = await GetAsync("repos?limit=200", ct, progress, "has").ConfigureAwait(false);
        return DtoReader.ReadList<RepoListItem>(body, "GET /repos");
    }

    /// <summary>Lịch sử một object (`GET .../objects/{oid}/history`, cho CG_BLAME).</summary>
    public virtual async System.Threading.Tasks.Task<IReadOnlyList<ObjectHistoryEntry>> GetObjectHistoryAsync(string owner, string repo, string oid, CancellationToken ct = default, IProgress<SyncProgress>? progress = null)
    {
        var body = await GetAsync("repos/" + Encode(owner) + "/" + Encode(repo) + "/objects/" + Encode(oid) + "/history", ct, progress, "has").ConfigureAwait(false);
        return DtoReader.ReadList<ObjectHistoryEntry>(body, "GET /objects/{oid}/history");
    }

    /// <summary>Cờ "cần xem lại" đang mở của kho bản vẽ (`GET .../impact-flags`, P7-07, cho CG_PULL).</summary>
    public virtual async System.Threading.Tasks.Task<ImpactFlagList> GetImpactFlagsAsync(string owner, string repo, CancellationToken ct = default, IProgress<SyncProgress>? progress = null)
    {
        var body = await GetAsync("repos/" + Encode(owner) + "/" + Encode(repo) + "/impact-flags?state=open&limit=5000", ct, progress, "has").ConfigureAwait(false);
        return DtoReader.Read<ImpactFlagList>(body, "GET /impact-flags");
    }

    // ---------------------------------------------------------------- git

    /// <summary>
    /// Hỏi object nào server còn thiếu. Tự chia nhỏ mỗi yêu cầu ≤ 10000 hash
    /// (giới hạn `maxItems` của server, spec/openapi.yaml).
    /// </summary>
    public virtual async System.Threading.Tasks.Task<IReadOnlyList<string>> HasObjectsAsync(string owner, string repo, IReadOnlyList<string> hashes, CancellationToken ct = default, IProgress<SyncProgress>? progress = null)
    {
        const int chunk = 10000;
        var missing = new List<string>();
        for (int i = 0; i < hashes.Count; i += chunk)
        {
            int size = System.Math.Min(chunk, hashes.Count - i);
            var slice = new List<string>(size);
            for (int j = 0; j < size; j++) slice.Add(hashes[i + j]);
            var payload = new JObject { ["hashes"] = new JArray(slice) };
            var body = await PostAsync("repos/" + Encode(owner) + "/" + Encode(repo) + "/git/objects/has", payload, ct, progress, "has", true).ConfigureAwait(false);
            missing.AddRange(DtoReader.Read<HasResponse>(body, "POST /git/objects/has").Missing);
        }
        return missing;
    }

    /// <summary>
    /// Gửi object theo lô (mỗi lô ≤ 5 MiB và ≤ 5000 object), giữ thứ tự phụ thuộc
    /// blob → bucket → layer → root → commit xuyên lô, commit cha trước commit
    /// con (spec/protocol.md §3 bước 5: tham chiếu phải có trong DB hoặc đứng
    /// trước trong lô; sắp theo băm có thể đảo cha-con nên phải topo-sort).
    /// 413 thì chẻ đôi lô và thử lại một lần.
    /// </summary>
    public virtual async System.Threading.Tasks.Task<PutResponse> PutObjectsAsync(string owner, string repo, IReadOnlyList<WireObject> objects, CancellationToken ct = default, IProgress<SyncProgress>? progress = null)
    {
        var ordered = OrderForUpload(objects);
        var total = new PutResponse();
        var batches = SplitBatches(ordered);
        int done = 0;
        foreach (var batch in batches)
        {
            var payload = new JObject { ["objects"] = JArray.FromObject(batch) };
            JToken body;
            try
            {
                body = await PostAsync("repos/" + Encode(owner) + "/" + Encode(repo) + "/git/objects", payload, ct, null, "upload", true).ConfigureAwait(false);
            }
            catch (CadGitApiException ex) when (ex.Status == 413 && batch.Count > 1)
            {
                // 413: chẻ đôi lô và thử lại MỘT lần (không đệ quy sâu thêm).
                var half = batch.Count / 2;
                var first = batch.GetRange(0, half);
                var second = batch.GetRange(half, batch.Count - half);
                var firstBody = await PostAsync("repos/" + Encode(owner) + "/" + Encode(repo) + "/git/objects", new JObject { ["objects"] = JArray.FromObject(first) }, ct, null, "upload", true).ConfigureAwait(false);
                var secondBody = await PostAsync("repos/" + Encode(owner) + "/" + Encode(repo) + "/git/objects", new JObject { ["objects"] = JArray.FromObject(second) }, ct, null, "upload", true).ConfigureAwait(false);
                Accumulate(total, DtoReader.Read<PutResponse>(firstBody, "POST /git/objects"));
                Accumulate(total, DtoReader.Read<PutResponse>(secondBody, "POST /git/objects"));
                done += batch.Count;
                progress?.Report(new SyncProgress("upload", done, ordered.Count));
                continue;
            }
            Accumulate(total, DtoReader.Read<PutResponse>(body, "POST /git/objects"));
            done += batch.Count;
            progress?.Report(new SyncProgress("upload", done, ordered.Count));
        }
        return total;
    }

    /// <summary>
    /// Cập nhật ref (compare-and-swap). KHÔNG BAO GIỜ tự thử lại: thử lại CAS
    /// có thể ghi đè thay đổi của người khác. 409 `non_fast_forward` ném
    /// `NonFastForwardException` kèm `Current`.
    /// </summary>
    public virtual async System.Threading.Tasks.Task<UpdateRefResponse> UpdateRefAsync(string owner, string repo, string @ref, string? oldHash, string? newHash, CancellationToken ct = default, IProgress<SyncProgress>? progress = null)
    {
        var payload = new JObject
        {
            ["ref"] = @ref,
            ["old"] = oldHash == null ? JValue.CreateNull() : new JValue(oldHash),
            ["new"] = newHash == null ? JValue.CreateNull() : new JValue(newHash),
        };
        var body = await PostAsync("repos/" + Encode(owner) + "/" + Encode(repo) + "/git/refs/update", payload, ct, progress, "upload", false).ConfigureAwait(false);
        return DtoReader.Read<UpdateRefResponse>(body, "POST /git/refs/update");
    }

    /// <summary>
    /// Tải object: gọi lặp tới khi `complete`, mỗi vòng mở rộng `have` bằng
    /// commit vừa nhận (protocol §5).
    /// </summary>
    public virtual async System.Threading.Tasks.Task<FetchResult> FetchAsync(string owner, string repo, IReadOnlyList<string> want, IReadOnlyList<string> have, CancellationToken ct = default, IProgress<SyncProgress>? progress = null)
    {
        var known = new List<string>(have);
        var seen = new HashSet<string>(have);
        var all = new List<WireObject>();
        for (int round = 0; round < MaxFetchRounds; round++)
        {
            var payload = new JObject { ["want"] = new JArray(want), ["have"] = new JArray(known) };
            var body = await PostAsync("repos/" + Encode(owner) + "/" + Encode(repo) + "/git/fetch", payload, ct, null, "fetch", true).ConfigureAwait(false);
            var response = DtoReader.Read<FetchResponse>(body, "POST /git/fetch");
            all.AddRange(response.Objects);
            foreach (var commit in response.Commits)
            {
                if (seen.Add(commit)) known.Add(commit);
            }
            progress?.Report(new SyncProgress("fetch", all.Count, all.Count));
            if (response.Complete) return new FetchResult(all, response.Commits);
        }
        throw new CadGitApiException(0, "fetch_incomplete", "fetch không complete sau " + MaxFetchRounds + " vòng");
    }

    // ---------------------------------------------------------------- nen

    private static void Accumulate(PutResponse total, PutResponse part)
    {
        total.Accepted += part.Accepted;
        total.Existing += part.Existing;
    }

    private static int WireRank(WireObject o)
    {
        if (o.Kind == "blob") return 0;
        if (o.Kind == "commit") return 4;
        if (o.Kind == "tree")
        {
            var type = ParseBodyType(o.Body);
            if (type == "bucket") return 1;
            if (type == "layer") return 2;
            if (type == "root") return 3;
        }
        return 5;
    }

    private static int CompareWireOrder(WireObject a, WireObject b)
    {
        int rank = WireRank(a).CompareTo(WireRank(b));
        if (rank != 0) return rank;
        return Names.CompareCodePoints(a.Hash, b.Hash);
    }

    /// <summary>
    /// Sắp thứ tự upload: theo loại rồi topo commit (cha trước con).
    /// Giữ nguyên thứ tự tương đối của non-commit; commit topo theo cha trong
    /// danh sách (cha không có trong danh sách thì bỏ qua — server kiểm tra).
    /// </summary>
    internal static List<WireObject> OrderForUpload(IReadOnlyList<WireObject> objects)
    {
        var ordered = new List<WireObject>(objects);
        ordered.Sort(CompareWireOrder);
        var others = new List<WireObject>();
        var commits = new List<WireObject>();
        foreach (var o in ordered)
        {
            if (o.Kind == "commit") commits.Add(o);
            else others.Add(o);
        }
        var byHash = new Dictionary<string, WireObject>();
        foreach (var c in commits)
        {
            if (!byHash.ContainsKey(c.Hash)) byHash[c.Hash] = c;
        }
        var visited = new HashSet<string>();
        var result = new List<WireObject>(others);
        foreach (var c in commits) VisitCommit(c.Hash, byHash, visited, result);
        return result;
    }

    private static void VisitCommit(string hash, Dictionary<string, WireObject> byHash, HashSet<string> visited, List<WireObject> result)
    {
        if (!visited.Add(hash)) return;
        if (!byHash.TryGetValue(hash, out var current)) return;
        foreach (var parent in ParseCommitParents(current.Body))
            VisitCommit(parent, byHash, visited, result);
        result.Add(current);
    }

    private static List<string> ParseCommitParents(string body)
    {
        var parents = new List<string>();
        try
        {
            var parsed = JToken.Parse(body);
            if (parsed is JObject obj && obj["parents"] is JArray array)
            {
                foreach (var item in array)
                {
                    if (item is JValue v && v.Type == JTokenType.String)
                        parents.Add((string)v.Value!);
                }
            }
        }
        catch (JsonException)
        {
        }
        return parents;
    }

    private static string ParseBodyType(string body)
    {
        try
        {
            var parsed = JToken.Parse(body);
            if (parsed is JObject obj && obj["t"] is JValue v && v.Type == JTokenType.String)
                return (string)v.Value!;
        }
        catch (JsonException)
        {
        }
        return string.Empty;
    }

    private static List<List<WireObject>> SplitBatches(List<WireObject> ordered)
    {
        var batches = new List<List<WireObject>> { new List<WireObject>() };
        long bytes = 0;
        foreach (var o in ordered)
        {
            long size = Encoding.UTF8.GetByteCount(o.Body) + o.Hash.Length + o.Kind.Length + 64;
            var current = batches[batches.Count - 1];
            if ((current.Count >= MaxBatchObjects || bytes + size > MaxBatchBytes) && current.Count > 0)
            {
                current = new List<WireObject>();
                batches.Add(current);
                bytes = 0;
            }
            current.Add(o);
            bytes += size;
        }
        return batches;
    }

    private static string Encode(string value) => Uri.EscapeDataString(value);

    private async System.Threading.Tasks.Task<JToken> GetAsync(string path, CancellationToken ct, IProgress<SyncProgress>? progress, string phase)
    {
        return await SendWithRetryAsync(() => _http.GetAsync(path, ct), ct).ConfigureAwait(false);
    }

    private async System.Threading.Tasks.Task<JToken> PostAsync(string path, JObject payload, CancellationToken ct, IProgress<SyncProgress>? progress, string phase, bool retryable)
    {
        // Chuỗi JSON dựng một lần: thử lại gửi đúng nội dung (idempotent).
        string json = payload.ToString(Formatting.None);
        return await SendWithRetryAsync(() =>
        {
            var content = new StringContent(json, Encoding.UTF8, "application/json");
            return _http.PostAsync(path, content, ct);
        }, ct, retryable).ConfigureAwait(false);
    }

    private async System.Threading.Tasks.Task<JToken> SendWithRetryAsync(Func<System.Threading.Tasks.Task<HttpResponseMessage>> send, CancellationToken ct, bool retryable = true)
    {
        int attempts = retryable ? MaxAttempts : 1;
        for (int attempt = 1; ; attempt++)
        {
            HttpResponseMessage response;
            try
            {
                response = await send().ConfigureAwait(false);
            }
            catch (OperationCanceledException) when (!ct.IsCancellationRequested)
            {
                // Timeout của HttpClient (không phải hủy từ token).
                if (attempt >= attempts) throw new CadGitApiException(0, "timeout", "het thoi gian cho phan hoi");
                await DelayBackoff(attempt, ct).ConfigureAwait(false);
                continue;
            }
            catch (OperationCanceledException)
            {
                throw new CadGitApiException(0, "cancelled", "da huy bo");
            }
            catch (HttpRequestException ex)
            {
                if (attempt >= attempts) throw new CadGitApiException(0, "network_error", "loi mang: " + ex.Message);
                await DelayBackoff(attempt, ct).ConfigureAwait(false);
                continue;
            }

            using (response)
            {
                if ((int)response.StatusCode == 429 || (int)response.StatusCode >= 500)
                {
                    if (attempt >= attempts)
                        throw await ToApiErrorAsync(response).ConfigureAwait(false);
                    await DelayBackoff(attempt, ct).ConfigureAwait(false);
                    continue;
                }
                if (!response.IsSuccessStatusCode)
                    throw await ToApiErrorAsync(response).ConfigureAwait(false);
                string text = await response.Content.ReadAsStringAsync().ConfigureAwait(false);
                try
                {
                    return JToken.Parse(text);
                }
                catch (JsonException ex)
                {
                    throw new CadGitApiException((int)response.StatusCode, "bad_response", "phản hồi không phải JSON: " + ex.Message);
                }
            }
        }
    }

    private static System.Threading.Tasks.Task DelayBackoff(int attempt, CancellationToken ct)
    {
        return System.Threading.Tasks.Task.Delay(RetryBaseDelayMs * (1 << (attempt - 1)), ct);
    }

    private static async System.Threading.Tasks.Task<CadGitApiException> ToApiErrorAsync(HttpResponseMessage response)
    {
        int status = (int)response.StatusCode;
        string text;
        try
        {
            text = await response.Content.ReadAsStringAsync().ConfigureAwait(false);
        }
        catch (Exception ex) when (ex is HttpRequestException || ex is OperationCanceledException)
        {
            return new CadGitApiException(status, "http_" + status, "loi HTTP " + status);
        }
        try
        {
            var parsed = JToken.Parse(text);
            var error = parsed is JObject obj ? obj["error"] : null;
            if (error is JObject errorObj)
            {
                string code = errorObj["code"] is JValue codeValue && codeValue.Type == JTokenType.String
                    ? (string)codeValue.Value! : "http_" + status;
                string message = errorObj["message"] is JValue messageValue && messageValue.Type == JTokenType.String
                    ? (string)messageValue.Value! : "loi HTTP " + status;
                var details = errorObj["details"];
                if (code == "non_fast_forward" && status == 409)
                {
                    string? current = null;
                    if (details is JObject detailsObj && detailsObj["current"] is JValue currentValue && currentValue.Type == JTokenType.String)
                        current = (string)currentValue.Value!;
                    return new NonFastForwardException(message, current, details);
                }
                return new CadGitApiException(status, code, message, details);
            }
        }
        catch (JsonException)
        {
        }
        return new CadGitApiException(status, "http_" + status, "loi HTTP " + status + (text.Length > 0 ? ": " + text : string.Empty));
    }
}

/// <summary>Kết quả `FetchAsync`: mọi object nhận được và commit đã thấy.</summary>
public sealed class FetchResult
{
    public IReadOnlyList<WireObject> Objects { get; }
    public IReadOnlyList<string> Commits { get; }

    public FetchResult(IReadOnlyList<WireObject> objects, IReadOnlyList<string> commits)
    {
        Objects = objects;
        Commits = commits;
    }
}
