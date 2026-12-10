using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Threading.Tasks;
using CadGit.Core.Net;
using Newtonsoft.Json.Linq;
using Xunit;

namespace CadGit.E2E.Perf;

/// <summary>Bài đo T3 (push 1 thay đổi trong repo 10.000 object, mục tiêu &lt; 50 KB)
/// và clone repo 10.000 object (mục tiêu &lt; 30 giây).</summary>
[Collection("e2e")]
[Trait("Category", "Perf")]
public class PerfTests
{
    private readonly E2EFixture _fx;

    public PerfTests(E2EFixture fx)
    {
        _fx = fx;
    }

    private static JObject BigLayers()
    {
        var layers = new JObject();
        for (int i = 0; i < 10; i++)
        {
            string name = "L" + i;
            layers[name] = new JObject
            {
                ["name"] = name,
                ["props"] = new JObject { ["color"] = "aci:7", ["linetype"] = "continuous", ["lineweight"] = "default" },
            };
        }
        return layers;
    }

    private static string NewOid(int i)
    {
        return Guid.NewGuid().ToString("D");
    }

    private static async Task<VirtualUser> SeedBigRepo(E2EFixture fx, string repo, int count)
    {
        var user = await fx.CreateVirtualUserAsync("perf", repo.Replace("-", ""));
        await user.CreateRepoAsync(repo);
        var layers = BigLayers();
        foreach (var key in ((JObject)layers).Properties().Select(p => p.Name))
            user.EnsureLayerTracked(key);
        var entities = new List<JObject>();
        for (int i = 0; i < count; i++)
        {
            string layer = "L" + (i % 10);
            var entry = new JObject
            {
                ["handle"] = (101 + i).ToString(),
                ["layer"] = layer,
                ["type"] = "Line",
                ["geom"] = new JObject { ["start"] = new JArray(i * 1.0, 2.0, 0.0), ["end"] = new JArray(i * 1.0 + 5.0, 2.0, 0.0) },
                ["props"] = new JObject { ["color"] = "bylayer", ["linetype"] = "bylayer", ["lineweight"] = "bylayer" },
                ["xdata"] = new JObject { ["oid"] = NewOid(i) },
            };
            entities.Add(entry);
        }
        user.WriteEntities(layers, entities.ToArray());
        await user.CommitAllAsync("nap 10000");
        await user.PushAsync();
        return user;
    }

    [Fact]
    public async Task T3_PushMotThayDoi_Duoi50KB()
    {
        using var a = await SeedBigRepo(_fx, "perf-t3", 10000);
        var headsBefore = a.Repo.Refs.ReadHead().Hash!;

        // Sua 1 object.
        var doc = JObject.Parse(System.IO.File.ReadAllText(a.WtPath));
        var entities = (JArray)doc["entities"]!;
        var first = (JObject)entities[0]!;
        first["geom"] = new JObject { ["start"] = new JArray(1.0, 2.0, 0.0), ["end"] = new JArray(999.0, 2.0, 0.0) };
        System.IO.File.WriteAllText(a.WtPath, doc.ToString(Newtonsoft.Json.Formatting.None) + "\n");
        a.ReloadWt();
        var commit = await a.CommitAllAsync("sua 1");
        Assert.NotEqual(headsBefore, commit);

        // Byte gui that: toan bo object ma server con thieu (giong PushAsync).
        using var client = new CadGitClient(_fx.Server, a.Token);
        var snapshot = a.Repo.LoadSnapshot(commit);
        var built = CadGit.Core.TreeBuilder.BuildTree(snapshot);
        var candidates = new List<string> { commit };
        foreach (var treeObject in built.Objects) candidates.Add(treeObject.Hash);
        foreach (var pair in snapshot.Objects) candidates.Add(pair.Value.Blob);
        var missing = await client.HasObjectsAsync(a.Login, "perf-t3", candidates);
        var bodies = new Dictionary<string, string> { [commit] = a.Repo.Objects.Get(commit).Body };
        foreach (var treeObject in built.Objects) bodies[treeObject.Hash] = treeObject.Body;
        foreach (var pair in snapshot.Objects) bodies[pair.Value.Blob] = a.Repo.Objects.Get(pair.Value.Blob).Body;
        long bytes = 0;
        foreach (var hash in missing) bytes += System.Text.Encoding.UTF8.GetByteCount(bodies[hash]);
        Console.WriteLine($"T3: sua 1 object trong 10000 -> gui {bytes} byte, {missing.Count} object (nguong 50000 byte)");
        Assert.True(bytes < 50 * 1024, $"T3 vuot nguong: {bytes} byte");
    }

    [Fact]
    public async Task Clone10000_Duoi30Giay()
    {
        using var a = await SeedBigRepo(_fx, "perf-clone", 10000);
        var other = await _fx.CreateVirtualUserAsync("perfb", "perfclone");
        await _fx.AdminCallAsync(System.Net.Http.HttpMethod.Put,
            $"repos/{a.Login}/perf-clone/collaborators/{other.Login}", new { permission = "read" });
        var sw = Stopwatch.StartNew();
        await other.CloneAsync(a.Login, "perf-clone");
        sw.Stop();
        var count = other.Repo.LoadSnapshot(other.Repo.Refs.ReadHead().Hash!).Objects.Count;
        Console.WriteLine($"Clone 10000 object: {sw.Elapsed.TotalSeconds:F1}s, {count} object (nguong 30s)");
        Assert.Equal(10000, count);
        Assert.True(sw.Elapsed.TotalSeconds < 30, $"clone cham: {sw.Elapsed.TotalSeconds:F1}s");
    }
}
