using System.Collections.Generic;
using System.Linq;
using CadGit.Core;
using CadGit.Core.Repo;
using CadGit.Core.Wt;
using Newtonsoft.Json.Linq;
using Xunit;

namespace CadGit.Dxf.Tests;

/// <summary>COPY một entity đã theo dõi: bản copy thành object mới, bản gốc giữ oid (S09).</summary>
public class DxfCopyTests : DxfTestBase
{
    [Fact]
    public void Copy_GiuOidGoc_BanCopyThanhMoi()
    {
        var repo = LocalRepo.Init(RepoPath(), ConfigWith("A"));
        var wtPath = WtPath();
        string firstHandle;
        using (var wt = DxfWorkingTree.Create(wtPath, "m"))
        {
            wt.ApplyOperations(new List<WtOperation>
            {
                WtOperation.CreateLayer("A", LayerA()),
                WtOperation.Create(Oid1, "A", "Line", WtLine(5.0)["geom"]!, (JObject)WtLine(5.0)["props"]!),
            });
            firstHandle = wt.ListEntities(new List<string> { "A" }).Single().Handle;
            var blob = BlobOf(WtLine(5.0));
            var head = repo.CreateCommit(
                new Snapshot(
                    new SortedDictionary<string, LayerInfo>(Utf8StringComparer.Instance)
                    {
                        ["A"] = LayerA(),
                    },
                    new SortedDictionary<string, SnapshotObject>(Utf8StringComparer.Instance)
                    {
                        [Oid1] = new SnapshotObject("A", blob),
                    }),
                new List<string>(), new CommitAuthor(12, "Kiểm thử"), "goc", Time1, "commit");
            wt.WriteSyncCommit(head);
        }

        // Mô phỏng COPY: thêm entity cùng oid, handle khác (do netDxf tự gán).
        // Bản gốc (handle nhỏ nhất) giữ oid lặng lẽ, bản copy thành New + cảnh báo.
        using (var wt = DxfWorkingTree.Open(wtPath))
        {
            wt.ApplyOperations(new List<WtOperation>
            {
                WtOperation.Create(Oid1, "A", "Line", WtLine(9.0)["geom"]!, (JObject)WtLine(9.0)["props"]!),
            });
            var status = StatusService.Compute(repo, wt);
            var single = Assert.Single(status.Items);
            Assert.Equal(StatusKind.New, single.Kind);
            Assert.NotEqual(firstHandle, single.Handle);
            Assert.NotEmpty(status.Warnings);

            var ids = new List<string> { single.Id };
            var headSnapshot = repo.LoadSnapshot(repo.Refs.ReadHead().Hash!);
            var merged = CommitSelector.BuildSnapshot(headSnapshot, status.Items, ids);
            Assert.Equal(2, merged.Objects.Count);
            Assert.True(merged.Objects.ContainsKey(Oid1));
            var copyOid = merged.Objects.Keys.First(k => k != Oid1);
            Assert.NotEqual(Oid1, copyOid);
        }
    }
}
