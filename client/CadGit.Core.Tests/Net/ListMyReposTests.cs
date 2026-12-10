using System.Net;
using CadGit.Core.Net;
using Newtonsoft.Json.Linq;
using Xunit;

namespace CadGit.Core.Tests.Net
{
    /// <summary>Danh sách repo (`GET /repos`) cho hộp chọn CG_INIT (P5-03).</summary>
    public sealed class ListMyReposTests
    {
        [Fact]
        public async System.Threading.Tasks.Task TraVeDanhSach()
        {
            var handler = new FakeHandler();
            handler.EnqueueJson(HttpStatusCode.OK, JArray.Parse(
                "[{\"owner\":{\"login\":\"mo-than-a\",\"kind\":\"org\"},\"name\":\"hien-trang\",\"units\":\"m\",\"myPermission\":\"write\",\"empty\":false}," +
                "{\"owner\":{\"login\":\"a\",\"kind\":\"user\"},\"name\":\"rieng\",\"units\":\"mm\",\"empty\":true}]"));
            using (var client = new CadGitClient("http://x", "tok", handler))
            {
                var repos = await client.ListMyReposAsync();
                Assert.Equal(2, repos.Count);
                Assert.Equal("mo-than-a/hien-trang", repos[0].FullName);
                Assert.Equal("write", repos[0].MyPermission);
                Assert.False(repos[0].Empty);
                Assert.Equal("mm", repos[1].Units);
                Assert.Null(repos[1].MyPermission);
            }
            Assert.Contains("repos?limit=200", handler.Requests[0].RequestUri!.ToString());
        }
    }
}
