using CadGit.AutoCAD.Mapping;
using Xunit;

namespace CadGit.AutoCAD.Mapping.Tests
{
    /// <summary>P5-11: tên lớp AutoCAD (CLR) → tên kiểu trong spec/format.md §6.</summary>
    public sealed class EntityTypeNamesTests
    {
        [Theory]
        [InlineData("Line", "Line")]
        [InlineData("DBPoint", "Point")]
        [InlineData("Circle", "Circle")]
        [InlineData("Arc", "Arc")]
        [InlineData("Ellipse", "Ellipse")]
        [InlineData("Polyline", "LWPolyline")]
        [InlineData("Polyline2d", "Polyline2d")]
        [InlineData("Polyline3d", "Polyline3d")]
        [InlineData("DBText", "Text")]
        [InlineData("MText", "MText")]
        public void TenLopAutoCadDungTenKieuSpec(string clrName, string expected)
        {
            Assert.Equal(expected, EntityTypeNames.ToWtType(clrName));
        }

        [Fact]
        public void LopLaGiuNguyenTen()
        {
            Assert.Equal("Hatch", EntityTypeNames.ToWtType("Hatch"));
            Assert.Equal("Dimension", EntityTypeNames.ToWtType("Dimension"));
        }

        [Fact]
        public void TenKieuSpecKhongBiDoi()
        {
            // Đầu vào đã là tên spec (không có lớp CLR tương ứng) vẫn trả nguyên.
            Assert.Equal("LWPolyline", EntityTypeNames.ToWtType("LWPolyline"));
            Assert.Equal("Point", EntityTypeNames.ToWtType("Point"));
            Assert.Equal("Text", EntityTypeNames.ToWtType("Text"));
        }
    }
}
