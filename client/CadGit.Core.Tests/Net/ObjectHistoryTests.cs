using System.Net;
using CadGit.Core.Net;
using Newtonsoft.Json.Linq;
using Xunit;

namespace CadGit.Core.Tests.Net
{
    public sealed class ObjectHistoryTests
    {
        [Fact]
        public async System.Threading.Tasks.Task TraVeLichSu()
        {
            var handler = new FakeHandler();
            handler.EnqueueJson(HttpStatusCode.OK, JArray.Parse(
                "[{\"commit\":{\"hash\":\"" + new string('a', 64) + "\",\"message\":\"Sua nha\",\"author\":{\"id\":2,\"name\":\"tham-do\"},\"time\":\"2026-10-29T00:00:00Z\"},\"change\":\"modify\",\"layer\":\"NHA\",\"type\":\"LWPolyline\"}," +
                "{\"commit\":{\"hash\":\"" + new string('b', 64) + "\",\"message\":\"Hien trang\",\"author\":{\"id\":2,\"name\":\"tham-do\"},\"time\":\"2026-10-28T00:00:00Z\"},\"change\":\"add\",\"layer\":\"NHA\",\"type\":\"LWPolyline\"}]"));
            using (var client = new CadGitClient("http://x", "tok", handler))
            {
                var history = await client.GetObjectHistoryAsync("o", "r", "oid-1");
                Assert.Equal(2, history.Count);
                Assert.Equal("modify", history[0].Change);
                Assert.Equal("tham-do", history[0].Commit.Author.Name);
                Assert.Equal("Sua nha", history[0].Commit.Message);
                Assert.Equal("add", history[1].Change);
            }
            Assert.Contains("objects/oid-1/history", handler.Requests[0].RequestUri!.ToString());
        }
    }
}
