using CadGit.Core.Net;
using Xunit;

namespace CadGit.Core.Tests.Net
{
    /// <summary>Chuẩn hóa URL server (dùng chung CLI + plugin, P5-01).</summary>
    public sealed class ServerUrlTests
    {
        [Theory]
        [InlineData("http://127.0.0.1:3400", "http://127.0.0.1:3400")]
        [InlineData("http://127.0.0.1:3400/", "http://127.0.0.1:3400")]
        [InlineData("  https://cadgit.example/v1// ", "https://cadgit.example/v1")]
        [InlineData("HTTP://HOST:3400", "HTTP://HOST:3400")]
        public void Normalize_Ok(string input, string expected)
        {
            Assert.True(ServerUrl.TryNormalize(input, out var normalized, out var error));
            Assert.Equal(expected, normalized);
            Assert.Equal(string.Empty, error);
        }

        [Theory]
        [InlineData(null)]
        [InlineData("")]
        [InlineData("   ")]
        [InlineData("127.0.0.1:3400")]
        [InlineData("ftp://host/x")]
        [InlineData("http://")]
        [InlineData("https://exa mple.com")]
        public void Normalize_Reject(string? input)
        {
            Assert.False(ServerUrl.TryNormalize(input, out var normalized, out var error));
            Assert.Equal(string.Empty, normalized);
            Assert.NotEqual(string.Empty, error);
        }

        [Fact]
        public void HealthUrl_AppendsApiHealth()
        {
            Assert.Equal("http://127.0.0.1:3400/api/v1/health", ServerUrl.HealthUrl("http://127.0.0.1:3400/"));
        }
    }
}
