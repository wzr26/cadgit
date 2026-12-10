using System.Collections.Generic;
using CadGit.AutoCAD.Mapping;
using Xunit;

namespace CadGit.AutoCAD.Mapping.Tests
{
    public sealed class StatusPresentationTests
    {
        [Theory]
        [InlineData("new", "Thêm", 3)]
        [InlineData("modified", "Sửa", 30)]
        [InlineData("moved", "Đổi layer", 30)]
        [InlineData("deleted", "Xóa", 1)]
        [InlineData("unsupported", "Không hỗ trợ", 7)]
        [InlineData("layer-modified", "Đổi thuộc tính layer", 7)]
        [InlineData("conflicted", "Xung đột", 200)]
        public void Kind_NhanVaMau(string kind, string text, int aci)
        {
            Assert.Equal(text, StatusPresentation.KindText(kind));
            Assert.Equal(aci, StatusPresentation.KindAci(kind));
        }

        [Fact]
        public void OidShort_RutGon()
        {
            Assert.Equal("?", StatusPresentation.OidShort(null));
            Assert.Equal("?", StatusPresentation.OidShort(""));
            Assert.Equal("abc", StatusPresentation.OidShort("abc"));
            Assert.Equal("12345678", StatusPresentation.OidShort("12345678-aaaa-4aaa-8aaa-aaaaaaaaaaaa"));
        }

        [Fact]
        public void GroupByLayer_NhomVaSapXep()
        {
            var items = new List<(string, string?, string?, string?, string?, string?)>
            {
                ("modified", "Line", "NHA", null, "oid-1-aaaaaaaa", "1A"),
                ("new", "Circle", "DUONG", null, null, "2B"),
                ("deleted", "Arc", null, "NHA", "oid-2-bbbbbbbb", null),
            };
            var groups = StatusPresentation.GroupByLayer(items, new Dictionary<string, string> { ["NHA"] = "Nha", ["DUONG"] = "Duong" });
            Assert.Equal(2, groups.Count);
            Assert.Equal("DUONG", groups[0].LayerKey);
            Assert.Equal("Duong", groups[0].LayerName);
            Assert.Equal("NHA", groups[1].LayerKey);
            Assert.Equal("Nha", groups[1].LayerName);
            Assert.Equal(2, groups[1].Rows.Count);
            Assert.Equal("Sửa", groups[1].Rows[0].KindText);
            Assert.Equal("oid-1-aa", groups[1].Rows[0].OidShort);
            Assert.Equal("Xóa", groups[1].Rows[1].KindText);
            Assert.Equal("Arc đã xóa (bản HEAD)", groups[1].Rows[1].Description);
        }
    }
}
