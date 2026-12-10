using System;
using System.Collections.Generic;
using System.IO;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using Xunit;

namespace CadGit.Core.Tests.Cli
{
    /// <summary>Test CLI trong tiến trình: gọi Run, kiểm đầu ra và mã thoát.</summary>
    public class CliTests : IDisposable
    {
        private readonly string _workDir;
        private readonly string? _oldHome;
        private readonly string? _oldWt;
        private readonly string? _oldToken;
        private readonly string? _oldServer;

        public CliTests()
        {
            _workDir = Path.Combine(Path.GetTempPath(), "cadgit cli", "kiem thu " + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(_workDir);
            _oldHome = Environment.GetEnvironmentVariable("CADGIT_HOME");
            _oldWt = Environment.GetEnvironmentVariable("CADGIT_WT");
            _oldToken = Environment.GetEnvironmentVariable("CADGIT_TOKEN");
            _oldServer = Environment.GetEnvironmentVariable("CADGIT_SERVER");
            Environment.SetEnvironmentVariable("CADGIT_HOME", Path.Combine(_workDir, "home"));
            Environment.SetEnvironmentVariable("CADGIT_WT", "json:" + Path.Combine(_workDir, "drawing.json"));
            Environment.SetEnvironmentVariable("CADGIT_TOKEN", null);
            Environment.SetEnvironmentVariable("CADGIT_SERVER", null);
        }

        public void Dispose()
        {
            Environment.SetEnvironmentVariable("CADGIT_HOME", _oldHome);
            Environment.SetEnvironmentVariable("CADGIT_WT", _oldWt);
            Environment.SetEnvironmentVariable("CADGIT_TOKEN", _oldToken);
            Environment.SetEnvironmentVariable("CADGIT_SERVER", _oldServer);
            try
            {
                if (Directory.Exists(_workDir)) Directory.Delete(_workDir, true);
            }
            catch (IOException)
            {
            }
        }

        private static (int Code, string Out, string Err) Run(params string[] args)
        {
            var stdout = new StringWriter();
            var stderr = new StringWriter();
            int code = CadGit.Cli.CliApp.Run(args, stdout, stderr);
            return (code, stdout.ToString(), stderr.ToString());
        }

        private string WtPath() => Path.Combine(_workDir, "drawing.json");

        private static void FakeLogin()
        {
            var config = new CadGit.Cli.CliConfig { Server = "http://x", AuthorId = 12, AuthorName = "a" };
            config.Save();
        }

        private void WriteLayers(params string[] names)
        {
            var path = WtPath();
            var doc = JObject.Parse(File.ReadAllText(path));
            var layers = new JObject();
            foreach (var name in names)
            {
                var key = name.ToUpperInvariant();
                layers[key] = new JObject
                {
                    ["name"] = name,
                    ["props"] = new JObject { ["color"] = "aci:7", ["linetype"] = "continuous", ["lineweight"] = "default" },
                };
            }
            doc["layers"] = layers;
            File.WriteAllText(path, doc.ToString(Formatting.None) + "\n");
        }

        private void WriteEntity(string handle, string layer, string? oid, double x2)
        {
            var path = WtPath();
            var doc = JObject.Parse(File.ReadAllText(path));
            var entry = new JObject
            {
                ["handle"] = handle,
                ["layer"] = layer,
                ["type"] = "Line",
                ["geom"] = new JObject { ["start"] = new JArray(1.0, 2.0, 0.0), ["end"] = new JArray(x2, 2.0, 0.0) },
                ["props"] = new JObject { ["color"] = "bylayer", ["linetype"] = "bylayer", ["lineweight"] = "bylayer" },
            };
            if (oid != null) entry["xdata"] = new JObject { ["oid"] = oid };
            ((JArray)doc["entities"]!).Add(entry);
            File.WriteAllText(path, doc.ToString(Formatting.None) + "\n");
        }

        [Fact]
        public void Help_Exit0()
        {
            var (code, stdout, _) = Run("--help");
            Assert.Equal(0, code);
            Assert.Contains("cadgit", stdout);
            Assert.Contains("commit", stdout);
            Assert.Contains("license", stdout);
        }

        [Fact]
        public void License_InEula_KhongCanMang()
        {
            var (code, stdout, _) = Run("license");
            Assert.Equal(0, code);
            Assert.Contains("Giấy phép sử dụng cadgit", stdout);
            Assert.Contains("Không được phép", stdout);
            Assert.Contains("Không bảo hành", stdout);
            Assert.Contains("ODbL", stdout);
        }

        [Fact]
        public void LenhLa_Exit1()
        {
            var (code, _, err) = Run("khong-co-lenh-nay");
            Assert.Equal(1, code);
            Assert.Contains("lệnh lạ", err);
        }

        [Fact]
        public void Init_Add_Status_Commit_Log_Diff_Branch()
        {
            Assert.Equal(0, Run("init", "--units", "m").Code);
            WriteLayers("A");
            FakeLogin();
            Assert.Equal(0, Run("add", "A").Code);
            WriteEntity("101", "A", null, 5.0);

            var (statusCode, statusOut, _) = Run("status");
            Assert.Equal(0, statusCode);
            Assert.Contains("new", statusOut);

            var (commitCode, commitOut, _) = Run("commit", "-m", "ban dau");
            Assert.Equal(0, commitCode);
            Assert.Contains("Đã commit", commitOut);

            var (logCode, logOut, _) = Run("log");
            Assert.Equal(0, logCode);
            Assert.Contains("ban dau", logOut);

            var (diffCode, diffOut, _) = Run("diff");
            Assert.Equal(0, diffCode);
            Assert.True(string.IsNullOrWhiteSpace(diffOut));

            var (branchCode, branchOut, _) = Run("branch");
            Assert.Equal(0, branchCode);
            Assert.Contains("main", branchOut);
            Assert.Equal(0, Run("branch", "phu").Code);
            var (branch2Code, branch2Out, _) = Run("branch");
            Assert.Equal(0, branch2Code);
            Assert.Contains("phu", branch2Out);
        }

        [Fact]
        public void Commit_ChuaDangNhap_Exit1()
        {
            Assert.Equal(0, Run("init").Code);
            WriteLayers("A");
            Assert.Equal(0, Run("add", "A").Code);
            WriteEntity("101", "A", null, 5.0);
            var (code, _, err) = Run("commit", "-m", "goc");
            Assert.Equal(1, code);
            Assert.Contains("đăng nhập", err);
        }

        [Fact]
        public void Status_Json_HopLe()
        {
            Assert.Equal(0, Run("init").Code);
            WriteLayers("A");
            FakeLogin();
            Assert.Equal(0, Run("add", "A").Code);
            WriteEntity("101", "A", null, 5.0);
            var (code, stdout, _) = Run("status", "--json");
            Assert.Equal(0, code);
            var arr = JArray.Parse(stdout);
            Assert.Equal(2, arr.Count);
            Assert.Contains(arr, item => (string)((JObject)item!)["kind"]! == "new");
        }

        [Fact]
        public void Commit_ThieuMessage_Exit1()
        {
            Assert.Equal(0, Run("init").Code);
            WriteLayers("A");
            var (code, _, err) = Run("commit");
            Assert.Equal(1, code);
            Assert.Contains("-m", err);
        }

        [Fact]
        public void Commit_KhongCoGi_Exit1()
        {
            Assert.Equal(0, Run("init").Code);
            WriteLayers("A");
            FakeLogin();
            Assert.Equal(0, Run("add", "A").Code);
            Assert.Equal(0, Run("commit", "-m", "them layer").Code);
            var (code, _, _) = Run("commit", "-m", "rong");
            Assert.Equal(1, code);
        }

        [Fact]
        public void Switch_Ban_Exit2_SachThiDuoc()
        {
            Assert.Equal(0, Run("init").Code);
            WriteLayers("A");
            FakeLogin();
            Assert.Equal(0, Run("add", "A").Code);
            WriteEntity("101", "A", null, 5.0);
            Assert.Equal(0, Run("commit", "-m", "goc").Code);
            Assert.Equal(0, Run("branch", "phu").Code);
            Assert.Equal(0, Run("switch", "phu").Code);
            WriteEntity("102", "A", null, 6.0);
            Assert.Equal(0, Run("commit", "-m", "sua phu").Code);
            Assert.Equal(0, Run("switch", "main").Code);

            WriteEntityDirty("101", 70.0);
            var (dirtyCode, _, _) = Run("switch", "phu");
            Assert.Equal(2, dirtyCode);

            Assert.Equal(0, Run("revert").Code);
            Assert.Equal(0, Run("switch", "phu").Code);
        }

        private void WriteEntityDirty(string handle, double x2)
        {
            var path = WtPath();
            var doc = JObject.Parse(File.ReadAllText(path));
            foreach (var item in (JArray)doc["entities"]!)
            {
                var entry = (JObject)item;
                if ((string)entry["handle"]! == handle)
                    entry["geom"] = new JObject { ["start"] = new JArray(1.0, 2.0, 0.0), ["end"] = new JArray(x2, 2.0, 0.0) };
            }
            File.WriteAllText(path, doc.ToString(Formatting.None) + "\n");
        }

        [Fact]
        public void Push_ChuaDangNhap_Exit1()
        {
            Assert.Equal(0, Run("init").Code);
            WriteLayers("A");
            var (code, _, err) = Run("push");
            Assert.Equal(1, code);
            Assert.Contains("đăng nhập", err);
        }

        [Fact]
        public void Token_KhongXuatHienTrongOutput()
        {
            const string secret = "fake-secret-token-cho-test-12345";
            Environment.SetEnvironmentVariable("CADGIT_TOKEN", secret);
            try
            {
                Assert.Equal(0, Run("init").Code);
            WriteLayers("A");
                var (_, stdout1, stderr1) = Run("status");
                var (_, stdout2, stderr2) = Run("status", "--json");
                var (_, stdout3, stderr3) = Run("lenh-sai-co-chu-y");
                var (_, stdout4, stderr4) = Run("push");
                foreach (var text in new[] { stdout1, stderr1, stdout2, stderr2, stdout3, stderr3, stdout4, stderr4 })
                    Assert.DoesNotContain(secret, text);
            }
            finally
            {
                Environment.SetEnvironmentVariable("CADGIT_TOKEN", null);
            }
        }

        [Fact]
        public void CauHinh_KhongLuuTokenTho_Windows()
        {
            if (!System.Runtime.InteropServices.RuntimeInformation.IsOSPlatform(System.Runtime.InteropServices.OSPlatform.Windows))
                return;
            const string secret = "windows-dpapi-token-test-67890";
            var config = new CadGit.Cli.CliConfig { Server = "http://x", AuthorId = 1, AuthorName = "a" };
            config.Token = secret;
            config.Save();
            var content = File.ReadAllText(CadGit.Cli.CliConfig.ConfigPath());
            Assert.DoesNotContain(secret, content);
            Assert.Equal(secret, CadGit.Cli.CliConfig.Load().Token);
        }
    }
}
