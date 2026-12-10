using System.Collections.Generic;
using CadGit.AutoCAD.Mapping.Presentation;
using CadGit.Core.Wt;
using Xunit;

namespace CadGit.AutoCAD.Mapping.Tests
{
    public sealed class CommitModelTests
    {
        private static StatusItem Item(string id, string kind, string? oid = "12345678-aaaa-4aaa-8aaa-aaaaaaaaaaaa", string? handle = "1A", string? layer = "NHA") =>
            new StatusItem(id, kind, oid, handle, layer, null, "blobhash", null, null, null);

        [Fact]
        public void TickMacDinh_TruUnsupportedVaConflicted()
        {
            var items = new List<StatusItem>
            {
                Item("handle:1", StatusKind.New),
                Item("handle:2", StatusKind.Modified),
                Item("handle:3", StatusKind.Moved),
                Item("oid:x", StatusKind.Deleted, "12345678-aaaa-4aaa-8aaa-aaaaaaaaaaaa", null, null),
                Item("layer:NHA", StatusKind.LayerModified),
                Item("handle:4", StatusKind.Unsupported),
                Item("handle:5", StatusKind.Conflicted),
            };
            var rows = CommitModel.BuildRows(items, new Dictionary<string, string> { ["NHA"] = "Nha" });
            Assert.Equal(7, rows.Count);
            Assert.True(rows[0].Ticked && rows[0].CanTick);
            Assert.True(rows[1].Ticked);
            Assert.True(rows[2].Ticked);
            Assert.True(rows[3].Ticked);
            Assert.True(rows[4].Ticked);
            Assert.False(rows[5].CanTick);
            Assert.False(rows[5].Ticked);
            Assert.False(rows[6].CanTick);
            Assert.Equal("Nha", rows[0].LayerName);
        }

        [Fact]
        public void Validate_BatLoiNhanVaTick()
        {
            var items = new List<StatusItem> { Item("handle:1", StatusKind.New) };
            var rows = CommitModel.BuildRows(items, new Dictionary<string, string>());
            Assert.NotNull(CommitModel.Validate(rows, "   "));
            rows[0].Ticked = false;
            Assert.NotNull(CommitModel.Validate(rows, "Xong"));
            rows[0].Ticked = true;
            Assert.Null(CommitModel.Validate(rows, "Xong tang 1"));
        }

        [Fact]
        public void NhanDu7Loai()
        {
            Assert.Equal("Thêm", StatusPresentation.KindText(StatusKind.New));
            Assert.Equal("Xung đột", StatusPresentation.KindText(StatusKind.Conflicted));
            Assert.Equal("Đổi thuộc tính layer", StatusPresentation.KindText(StatusKind.LayerModified));
        }
    }

    public sealed class RecentMessagesTests
    {
        [Fact]
        public void Push_Giu10MoiNhat_DauTrungLenDau()
        {
            string path = System.IO.Path.Combine(System.IO.Path.GetTempPath(), "cadgit-test-" + System.Guid.NewGuid().ToString("N") + ".json");
            try
            {
                for (int i = 0; i < 12; i++) RecentMessages.Push("msg-" + i, path);
                var list = RecentMessages.Load(path);
                Assert.Equal(10, list.Count);
                Assert.Equal("msg-11", list[0]);
                Assert.Equal("msg-2", list[9]);
                RecentMessages.Push("msg-5", path);
                list = RecentMessages.Load(path);
                Assert.Equal("msg-5", list[0]);
                Assert.Equal(10, list.Count);
                RecentMessages.Push("   ", path);
                Assert.Equal(10, RecentMessages.Load(path).Count);
            }
            finally
            {
                System.IO.File.Delete(path);
            }
        }

        [Fact]
        public void Load_FileHong_TraRong()
        {
            string path = System.IO.Path.Combine(System.IO.Path.GetTempPath(), "cadgit-test-" + System.Guid.NewGuid().ToString("N") + ".json");
            System.IO.File.WriteAllText(path, "{khong-phai-json");
            try
            {
                Assert.Empty(RecentMessages.Load(path));
            }
            finally
            {
                System.IO.File.Delete(path);
            }
        }
    }

    public sealed class CommitGraphTests
    {
        [Fact]
        public void DuongThang_MotLan()
        {
            var lanes = CommitGraph.AssignLanes(new List<(string, string[])>
            {
                ("c", new[] { "b" }), ("b", new[] { "a" }), ("a", new string[0]),
            });
            Assert.Equal(new Dictionary<string, int> { ["c"] = 0, ["b"] = 0, ["a"] = 0 }, lanes);
            Assert.Equal(0, CommitGraph.MaxLane(lanes));
        }

        [Fact]
        public void ReNhanh_Merge_HaiLan()
        {
            var lanes = CommitGraph.AssignLanes(new List<(string, string[])>
            {
                ("m", new[] { "main1", "b1" }),
                ("main1", new[] { "root" }),
                ("b1", new[] { "root" }),
                ("root", new string[0]),
            });
            Assert.Equal(0, lanes["m"]);
            Assert.Equal(0, lanes["main1"]);
            Assert.Equal(1, lanes["b1"]);
            Assert.Equal(1, CommitGraph.MaxLane(lanes));
        }

        [Fact]
        public void Rong()
        {
            Assert.Empty(CommitGraph.AssignLanes(new List<(string, string[])>()));
            Assert.Equal(-1, CommitGraph.MaxLane(new Dictionary<string, int>()));
        }
    }

    public sealed class CommitPerfTests
    {
        [Fact]
        public void BuildSnapshot_100Muc_Duoi1Giay()
        {
            var layers = new SortedDictionary<string, CadGit.Core.LayerInfo>(CadGit.Core.Utf8StringComparer.Instance);
            layers["NHA"] = new CadGit.Core.LayerInfo("Nha",
                new CadGit.Core.LayerProps("aci:7", "continuous", "default", null));
            var objects = new SortedDictionary<string, CadGit.Core.SnapshotObject>(CadGit.Core.Utf8StringComparer.Instance);
            var head = new CadGit.Core.Snapshot(layers, objects);
            var items = new List<StatusItem>();
            for (int i = 0; i < 100; i++)
                items.Add(new StatusItem("handle:" + i, StatusKind.New, null, i.ToString("X"), "NHA", null, new string('a', 64), null, null, null));
            var ids = new List<string>();
            foreach (var item in items) ids.Add(item.Id);
            var watch = System.Diagnostics.Stopwatch.StartNew();
            var snapshot = CadGit.Core.Wt.CommitSelector.BuildSnapshot(head, items, ids);
            watch.Stop();
            Assert.Equal(100, snapshot.Objects.Count);
            Assert.True(watch.ElapsedMilliseconds < 1000, "commit 100 muc het " + watch.ElapsedMilliseconds + " ms");
        }
    }
}
