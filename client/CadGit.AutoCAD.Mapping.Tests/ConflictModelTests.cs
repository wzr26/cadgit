using System.Collections.Generic;
using CadGit.AutoCAD.Mapping.Presentation;
using CadGit.Core;
using Xunit;

namespace CadGit.AutoCAD.Mapping.Tests
{
    public sealed class ConflictModelTests
    {
        [Theory]
        [InlineData("add-add", "Thêm–thêm", true)]
        [InlineData("delete-edit", "Xóa–sửa", false)]
        [InlineData("edit-delete", "Sửa–xóa", false)]
        [InlineData("edit-edit", "Sửa–sửa", true)]
        [InlineData("layer-layer", "Layer–layer", false)]
        [InlineData("layer-props", "Thuộc tính layer", false)]
        public void Kind_NhanVaKeepBoth(string kind, string text, bool keepBoth)
        {
            Assert.Equal(text, ConflictModel.KindText(kind));
            var choices = ConflictModel.ValidChoices(kind);
            Assert.Contains(ConflictChoice.KeepOurs, choices);
            Assert.Contains(ConflictChoice.TakeTheirs, choices);
            Assert.Equal(keepBoth, new List<ConflictChoice>(choices).Contains(ConflictChoice.KeepBoth));
        }

        [Fact]
        public void Choice_NhanTiengViet()
        {
            Assert.Equal("Giữ của tôi", ConflictModel.ChoiceText(ConflictChoice.KeepOurs));
            Assert.Equal("Lấy của họ", ConflictModel.ChoiceText(ConflictChoice.TakeTheirs));
            Assert.Equal("Giữ cả hai", ConflictModel.ChoiceText(ConflictChoice.KeepBoth));
        }

        [Fact]
        public void Describe_DuThongTin()
        {
            Assert.Equal("object 12345678 sửa ở cả hai bên",
                ConflictModel.Describe("12345678-aaaa-4aaa-8aaa-aaaaaaaaaaaa", null, "edit-edit"));
            Assert.Equal("thuộc tính layer NHA đổi ở cả hai bên",
                ConflictModel.Describe(null, "NHA", "layer-props"));
        }

        [Fact]
        public void ChoiceKey_OidHoacLayer()
        {
            Assert.Equal("oid-x", ConflictModel.ChoiceKey("oid-x", "NHA"));
            Assert.Equal("layer:NHA", ConflictModel.ChoiceKey(null, "NHA"));
        }
    }
}
