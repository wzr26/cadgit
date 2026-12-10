using System;
using System.Collections.Generic;
using System.IO;
using System.Reflection;
using CadGit.Core;
using CadGit.Core.Net;
using CadGit.Core.Repo;
using CadGit.Core.Sync;
using CadGit.Core.Wt;
using CadGit.Dxf;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

namespace CadGit.Cli;

/// <summary>
/// `cadgit` CLI: mỏng trên `SyncService`, chạy mọi luồng trên working tree JSON,
/// không cần AutoCAD. Mã thoát: 0 thành công, 1 lỗi chung, 2 cần xử lý xung đột,
/// 3 cần pull trước (push bị 409). Không bao giờ in token.
/// </summary>
public static class CliApp
{
    public static int Run(string[] args, TextWriter Out, TextWriter err)
    {
        var remaining = new List<string>();
        string? wtSpec = null;
        string? repoDir = null;
        bool json = false;
        for (int i = 0; i < args.Length; i++)
        {
            if (args[i] == "--json") json = true;
            else if (args[i] == "--wt" && i + 1 < args.Length) { wtSpec = args[++i]; }
            else if (args[i].StartsWith("--wt=")) wtSpec = args[i].Substring(5);
            else if (args[i] == "--repo" && i + 1 < args.Length) { repoDir = args[++i]; }
            else if (args[i].StartsWith("--repo=")) repoDir = args[i].Substring(7);
            else remaining.Add(args[i]);
        }
        if (remaining.Count == 0)
        {
            PrintHelp(Out);
            return 0;
        }
        var command = remaining[0].ToLowerInvariant();
        var rest = remaining.GetRange(1, remaining.Count - 1);
        try
        {
            switch (command)
            {
                case "help":
                case "--help":
                case "-h":
                    PrintHelp(Out);
                    return 0;
                case "login": return CmdLogin(rest, Out, err);
                case "whoami": return CmdWhoami(Out, err);
                case "init": return CmdInit(rest, wtSpec, repoDir, Out, err);

                case "import": return CmdImport(rest, wtSpec, repoDir, Out, err);

                case "remote": return CmdRemote(rest, wtSpec, repoDir, Out, err);

                case "--version": return CmdVersion(Out);
                case "clone": return CmdClone(rest, wtSpec, repoDir, Out, err, json);
                case "add": return CmdAdd(rest, wtSpec, repoDir, Out, err);
                case "status": return CmdStatus(wtSpec, repoDir, Out, err, json, rest);
                case "commit": return CmdCommit(rest, wtSpec, repoDir, Out, err, json);
                case "log": return CmdLog(rest, wtSpec, repoDir, Out, err, json);
                case "diff": return CmdDiff(wtSpec, repoDir, Out, err, json);
                case "branch": return CmdBranch(rest, wtSpec, repoDir, Out, err, json);
                case "switch": return CmdSwitch(rest, wtSpec, repoDir, Out, err);
                case "fetch": return CmdFetch(wtSpec, repoDir, Out, err);
                case "pull": return CmdPull(rest, wtSpec, repoDir, Out, err, json);
                case "push": return CmdPush(wtSpec, repoDir, Out, err, json);
                case "merge": return CmdMerge(rest, wtSpec, repoDir, Out, err, json);
                case "resolve": return CmdResolve(rest, wtSpec, repoDir, Out, err);
                case "revert": return CmdRevert(rest, wtSpec, repoDir, Out, err);
                case "license": return CmdLicense(Out);
                default:
                    err.WriteLine("lệnh lạ: " + remaining[0]);
                    return 1;
            }
        }
        catch (NonFastForwardException ex)
        {
            err.WriteLine("hãy pull trước: " + ex.Message);
            return 3;
        }
        catch (OperationCanceledException ex)
        {
            // P7-05: người dùng trả lời "không" khi được hỏi về layer của đội khác.
            err.WriteLine(ex.Message);
            return 1;
        }
        catch (CoreException ex) when (ex.Code == CoreErrorCode.DirtyConflict)
        {
            err.WriteLine(ex.Message);
            return 2;
        }
        catch (CoreException ex)
        {
            err.WriteLine("lỗi: " + ex.Message);
            return 1;
        }
        catch (CadGitApiException ex)
        {
            err.WriteLine("lỗi server (" + ex.Status + " " + ex.Code + "): " + ex.Message);
            return 1;
        }
        catch (Exception ex) when (ex is IOException || ex is JsonException || ex is UriFormatException || ex is ArgumentException)
        {
            err.WriteLine("lỗi: " + ex.Message);
            return 1;
        }
    }

    // ---------------------------------------------------------------- co so

    private sealed class ConsoleUi : ISyncUi, IForeignLayerPrompt
    {
        private readonly TextWriter _err;
        public ConsoleUi(TextWriter err) { _err = err; }
        public IProgress<SyncProgress> Progress { get; } = new Progress<SyncProgress>(_ => { });
        public void Warn(string message) { _err.WriteLine("cảnh báo: " + message); }

        /// <summary>
        /// P7-05 (D48): cảnh báo sửa layer của đội khác. Có người gõ được thì hỏi tiếp hay dừng;
        /// chạy trong script (stdin bị chuyển hướng) thì chỉ in cảnh báo và đi tiếp, không bao giờ chặn.
        /// </summary>
        public System.Threading.Tasks.Task<bool> ConfirmForeignLayersAsync(IReadOnlyList<ForeignLayerInfo> layers, System.Threading.CancellationToken ct)
        {
            _err.WriteLine("cảnh báo: " + ForeignLayers.Message(layers));
            if (Console.IsInputRedirected) return System.Threading.Tasks.Task.FromResult(true);
            _err.Write("Vẫn tiếp tục? [y/N] ");
            var answer = (Console.In.ReadLine() ?? string.Empty).Trim().ToLowerInvariant();
            return System.Threading.Tasks.Task.FromResult(answer == "y" || answer == "yes" || answer == "c" || answer == "có");
        }
    }

    private sealed class Context
    {
        public LocalRepo Repo;
        public IWorkingTree Wt;
        public CadGitClient? Client;
        public ISyncUi Ui;
        public Context(LocalRepo repo, IWorkingTree wt, CadGitClient? client, ISyncUi ui)
        {
            Repo = repo;
            Wt = wt;
            Client = client;
            Ui = ui;
        }
    }

    private const string DefaultSpec = "json:./drawing.json";

    /// <summary>Đường dẫn người dùng chỉ định: tham số `--wt` trước, rồi `CADGIT_WT`.</summary>
    private static string? ExplicitSpec(string? wtSpec)
    {
        if (!string.IsNullOrEmpty(wtSpec)) return wtSpec;
        var env = Environment.GetEnvironmentVariable("CADGIT_WT");
        return string.IsNullOrEmpty(env) ? null : env;
    }

    /// <summary>
    /// Spec của bản vẽ: `--wt`, rồi `CADGIT_WT`, rồi tự tìm kho trong thư mục
    /// hiện tại và các thư mục cha (như git tìm `.git`), cuối cùng là mặc định
    /// cũ `json:./drawing.json` để không vỡ test/lệnh cũ.
    /// </summary>
    private static string ResolveSpec(string? wtSpec)
    {
        var explicitSpec = ExplicitSpec(wtSpec);
        if (explicitSpec != null) return explicitSpec;
        return AutoDetectSpec() ?? DefaultSpec;
    }

    private static string StripSpecPrefix(string spec)
    {
        if (spec.StartsWith("dxf:", StringComparison.Ordinal)) return spec.Substring("dxf:".Length);
        if (spec.StartsWith("json:", StringComparison.Ordinal)) return spec.Substring("json:".Length);
        return spec;
    }

    private static bool SpecIsDxf(string spec) => spec.StartsWith("dxf:", StringComparison.Ordinal);

    /// <summary>
    /// Tìm cặp `<tên>.dxf` + `<tên>.dxf.cadgit` gần nhất khi đi từ thư mục
    /// hiện tại lên các thư mục cha. Thấy nhiều cặp trong cùng một thư mục thì
    /// không đoán: báo lỗi kèm danh sách để người dùng chỉ rõ `--wt`.
    /// </summary>
    private static string? AutoDetectSpec()
    {
        string dir = Path.GetFullPath(Directory.GetCurrentDirectory());
        while (true)
        {
            var pairs = new List<string>();
            try
            {
                foreach (var repoDir in Directory.GetDirectories(dir, "*.dxf.cadgit"))
                {
                    string name = Path.GetFileName(repoDir);
                    string drawing = name.Substring(0, name.Length - ".cadgit".Length);
                    string drawingPath = Path.Combine(dir, drawing);
                    if (File.Exists(drawingPath)) pairs.Add(drawingPath);
                }
            }
            catch (Exception ex) when (ex is IOException || ex is UnauthorizedAccessException)
            {
                pairs.Clear();
            }
            if (pairs.Count == 1) return "dxf:" + pairs[0];
            if (pairs.Count > 1)
            {
                pairs.Sort(StringComparer.OrdinalIgnoreCase);
                var names = new List<string>();
                foreach (var pair in pairs) names.Add(Path.GetFileName(pair));
                throw new ArgumentException(
                    "Thấy " + pairs.Count + " cặp bản vẽ + kho trong " + dir + ": "
                    + string.Join(", ", names)
                    + ". Hãy chỉ rõ bản vẽ bằng --wt, ví dụ: cadgit --wt dxf:\"" + pairs[0] + "\" status");
            }
            var parent = Path.GetDirectoryName(dir);
            if (string.IsNullOrEmpty(parent) || parent == dir) return null;
            dir = parent;
        }
    }

    private static IWorkingTree OpenWt(string path, bool isDxf)
    {
        if (isDxf) return DxfWorkingTree.Open(path);
        return JsonWorkingTree.Open(path);
    }

    private static IWorkingTree CreateWt(string path, string units, bool isDxf)
    {
        if (isDxf) return DxfWorkingTree.Create(path, units);
        return JsonWorkingTree.Create(path, units);
    }

    private static string ResolveRepoDir(string? repoDir, string wtPath)
    {
        if (!string.IsNullOrEmpty(repoDir)) return repoDir;
        return wtPath + ".cadgit";
    }

    private static Context OpenContext(string? wtSpec, string? repoDir, TextWriter err, bool needServer)
    {
        var spec = ResolveSpec(wtSpec);
        var wtPath = StripSpecPrefix(spec);
        var repoPath = ResolveRepoDir(repoDir, wtPath);
        if (!File.Exists(wtPath))
            throw new ArgumentException("Không thấy bản vẽ: " + wtPath
                + (ExplicitSpec(wtSpec) == null ? " (tự tìm kho: chưa thấy cặp <tên>.dxf + <tên>.dxf.cadgit)" : string.Empty));
        if (!Directory.Exists(repoPath))
            throw new ArgumentException("Không thấy kho: " + repoPath + " (chạy init/clone trước)");
        var repo = LocalRepo.Open(repoPath);
        var wt = OpenWt(wtPath, SpecIsDxf(spec));
        CadGitClient? client = null;
        if (needServer)
            client = CreateClient();
        return new Context(repo, wt, client, new ConsoleUi(err));
    }

    private static CadGitClient CreateClient()
    {
        var config = CliConfig.Load();
        var server = Environment.GetEnvironmentVariable("CADGIT_SERVER") ?? config.Server;
        var token = Environment.GetEnvironmentVariable("CADGIT_TOKEN") ?? config.Token;
        if (string.IsNullOrEmpty(server) || string.IsNullOrEmpty(token))
            throw new ArgumentException("Chưa đăng nhập (chạy: cadgit login --server <url> --token <token>)");
        return new CadGitClient(server, token);
    }

    private static CommitAuthor AuthorOf()
    {
        var config = CliConfig.Load();
        if (config.AuthorId <= 0 || string.IsNullOrEmpty(config.AuthorName))
            throw new ArgumentException("Chưa đăng nhập (chạy: cadgit login ... trước)");
        return new CommitAuthor(config.AuthorId, config.AuthorName);
    }

    private static string NowUtc()
    {
        return DateTime.UtcNow.ToString("yyyy-MM-ddTHH:mm:ssZ", System.Globalization.CultureInfo.InvariantCulture);
    }

    private static void PrintHelp(TextWriter Out)
    {
        Out.WriteLine("cadgit: quản lý phiên bản cho bản vẽ AutoCAD (kiểu GitHub, theo từng object)");
        Out.WriteLine("Dùng chung: cadgit [--wt json:<đường-dẫn> | --wt dxf:<đường-dẫn>] [--repo <thư-mục.cadgit>] [--json] <lệnh>");
        Out.WriteLine("Không gõ --wt: cadgit tự tìm cặp <tên>.dxf + <tên>.dxf.cadgit ở thư mục hiện tại và các thư mục cha.");
        Out.WriteLine("  login --server <url> --token <t>   đăng nhập (token đọc từ CADGIT_TOKEN nếu thiếu)");
        Out.WriteLine("  whoami                             ai đang đăng nhập");
        Out.WriteLine("  init [--units m] [--remote <owner>/<repo>]  tạo bản vẽ + kho mới");
        Out.WriteLine("  import <file.dxf> [--wt dxf:<bản-vẽ>] [--repo <thư-mục>] [--layers A,B] [--units m] [--explode-blocks] [--remote <owner>/<repo>]");
        Out.WriteLine("                                             nhập DXF ngoài (AutoCAD) vào bản vẽ mới + kho mới");
        Out.WriteLine("  remote set <owner>/<repo>        gán remote (thay cho sửa config.json tay)");
        Out.WriteLine("  clone <owner>/<repo>               tải kho bản vẽ về thư mục <repo>/ (giống git clone)");
        Out.WriteLine("  add <layer>                        theo dõi layer");
        Out.WriteLine("  status                             trạng thái working tree");
        Out.WriteLine("  commit -m <lời-nhắn> [--select <id>...]  commit thay đổi được chọn (mặc định: tất cả)");
        Out.WriteLine("  log [--limit n]                    lịch sử commit");
        Out.WriteLine("  diff                               thay đổi đang có (kèm blob)");
        Out.WriteLine("  branch [tên]                       liệt kê / tạo nhánh");
        Out.WriteLine("  switch <tên>                       đổi nhánh");
        Out.WriteLine("  fetch                              tải object + cập nhật remote");
        Out.WriteLine("  pull                               fetch + gộp vào nhánh hiện tại");
        Out.WriteLine("  push                               đẩy nhánh hiện tại");
        Out.WriteLine("  merge <nhánh>                      gộp nhánh vào hiện tại");
        Out.WriteLine("  resolve [--keep-ours O|--take-theirs O|--keep-both O] -m <lời-nhắn>");
        Out.WriteLine("  revert [--select <id>...]          đưa mục được chọn về trạng thái HEAD");
        Out.WriteLine("  license                            in giấy phép sử dụng (EULA)");
        Out.WriteLine("  --version                          in phiên bản CLI");
    }

    // ---------------------------------------------------------------- lenh

    private static int CmdLogin(List<string> rest, TextWriter Out, TextWriter err)
    {
        string? server = Environment.GetEnvironmentVariable("CADGIT_SERVER");
        string? token = Environment.GetEnvironmentVariable("CADGIT_TOKEN");
        for (int i = 0; i < rest.Count; i++)
        {
            if (rest[i] == "--server" && i + 1 < rest.Count) server = rest[++i];
            else if (rest[i] == "--token" && i + 1 < rest.Count) token = rest[++i];
        }
        if (string.IsNullOrEmpty(server) || string.IsNullOrEmpty(token))
        {
            err.WriteLine("thiếu --server hoặc --token (token có thể lấy từ CADGIT_TOKEN)");
            return 1;
        }
        using (var client = new CadGitClient(server, token))
        {
            var me = client.GetMeAsync().GetAwaiter().GetResult();
            var config = CliConfig.Load();
            config.Server = server.TrimEnd('/');
            config.Token = token;
            config.AuthorId = me.Id;
            config.AuthorName = me.Login;
            config.Save();
            Out.WriteLine("Đã đăng nhập: " + me.Login);
            return 0;
        }
    }

    private static int CmdWhoami(TextWriter Out, TextWriter err)
    {
        using (var client = CreateClient())
        {
            var me = client.GetMeAsync().GetAwaiter().GetResult();
            Out.WriteLine(me.Login + " (id " + me.Id + ")");
            return 0;
        }
    }

    private static int CmdLicense(TextWriter Out)
    {
        Out.Write(LicenseText.Eula);
        return 0;
    }

    private static int CmdInit(List<string> rest, string? wtSpec, string? repoDir, TextWriter Out, TextWriter err)
    {
        string units = "m";
        string? remote = null;
        for (int i = 0; i < rest.Count; i++)
        {
            if (rest[i] == "--units" && i + 1 < rest.Count) units = rest[++i];
            else if (rest[i] == "--remote" && i + 1 < rest.Count) remote = rest[++i];
        }
        var spec = wtSpec != null && !wtSpec.StartsWith("json:") && !wtSpec.StartsWith("dxf:")
            ? wtSpec
            : (ExplicitSpec(wtSpec) ?? DefaultSpec);
        var wtPath = StripSpecPrefix(spec);
        if (File.Exists(wtPath))
        {
            err.WriteLine("Tệp đã tồn tại: " + wtPath);
            return 1;
        }
        var repoPath = ResolveRepoDir(repoDir, wtPath);
        CreateWt(wtPath, units, SpecIsDxf(spec));
        LocalRepo.Init(repoPath, new RepoConfig
        {
            Remote = remote == null ? null : ParseRemote(remote),
            TrackedLayers = new List<string>(),
            Units = units,
            AutoSave = true,
            Format = 1,
        });
        Out.WriteLine("Đã tạo " + wtPath + " + " + repoPath);
        return 0;
    }

    private static RemoteConfig ParseRemote(string value)
    {
        var parts = value.Split('/');
        if (parts.Length != 2 || string.IsNullOrEmpty(parts[0]) || string.IsNullOrEmpty(parts[1]))
            throw new ArgumentException("remote phải có dạng <owner>/<repo>");
        return new RemoteConfig { Url = string.Empty, Owner = parts[0], Repo = parts[1] };
    }

    private static int CmdVersion(TextWriter Out)
    {
        var version = System.Reflection.Assembly.GetExecutingAssembly()
            .GetCustomAttribute<System.Reflection.AssemblyInformationalVersionAttribute>()?.InformationalVersion
            ?? "0.0.0+dev";
        Out.WriteLine("cadgit " + version);
        return 0;
    }

    private static int CmdImport(List<string> rest, string? wtSpec, string? repoDir, TextWriter Out, TextWriter err)
    {
        string? source = null;
        string? units = null;
        string? layers = null;
        bool explode = false;
        string? remote = null;
        for (int i = 0; i < rest.Count; i++)
        {
            if (rest[i] == "--units" && i + 1 < rest.Count) units = rest[++i];
            else if (rest[i] == "--layers" && i + 1 < rest.Count) layers = rest[++i];
            else if (rest[i] == "--explode-blocks") explode = true;
            else if (rest[i] == "--remote" && i + 1 < rest.Count) remote = rest[++i];
            else if (!rest[i].StartsWith("--") && source == null) source = rest[i];
            else { err.WriteLine("dùng: import <file.dxf> [--wt dxf:<bản-vẽ>] [--repo <thư-mục>] [--layers A,B] [--units m] [--explode-blocks] [--remote <owner>/<repo>]"); return 1; }
        }
        if (string.IsNullOrEmpty(source))
        {
            err.WriteLine("dùng: import <file.dxf> [--wt dxf:<bản-vẽ>] [--repo <thư-mục>] [--layers A,B] [--units m] [--explode-blocks] [--remote <owner>/<repo>]");
            return 1;
        }
        if (!File.Exists(source))
        {
            err.WriteLine("Không thấy tệp nguồn: " + source);
            return 1;
        }
        string destPath;
        var spec = ExplicitSpec(wtSpec);
        if (spec != null && !spec.StartsWith("json:", StringComparison.Ordinal) && !spec.StartsWith("dxf:", StringComparison.Ordinal)) destPath = spec;
        else if (spec != null && spec.StartsWith("dxf:", StringComparison.Ordinal)) destPath = StripSpecPrefix(spec);
        else if (spec != null && spec.StartsWith("json:", StringComparison.Ordinal))
        {
            err.WriteLine("import chỉ hỗ trợ bản vẽ dxf (--wt dxf:<đường-dẫn>)");
            return 1;
        }
        else destPath = Path.Combine(Path.GetDirectoryName(Path.GetFullPath(source)) ?? ".",
            Path.GetFileNameWithoutExtension(source) + ".cadgit.dxf");
        if (File.Exists(destPath))
        {
            err.WriteLine("Tệp đích đã tồn tại: " + destPath);
            return 1;
        }
        string resolvedUnits = units ?? DxfWorkingTree.ReadUnits(source);
        var repoPath = ResolveRepoDir(repoDir, destPath);
        CreateWt(destPath, resolvedUnits, true);
        var tree = (DxfWorkingTree)OpenWt(destPath, true);
        List<string>? layerFilter = null;
        if (!string.IsNullOrEmpty(layers))
            layerFilter = new List<string>(layers.Split(','));
        var result = tree.ImportFrom(source, new DxfImportOptions
        {
            Layers = layerFilter,
            ExplodeBlocks = explode,
        });
        LocalRepo.Init(repoPath, new RepoConfig
        {
            Remote = remote == null ? null : ParseRemote(remote),
            TrackedLayers = new List<string>(result.CopiedLayers),
            Units = resolvedUnits,
            AutoSave = true,
            Format = 1,
        });
        Out.WriteLine("Đã nhập " + result.Copied + " object vào " + destPath + " + " + repoPath);
        foreach (var pair in result.SkippedByType)
            Out.WriteLine("bỏ qua " + pair.Value + " " + pair.Key);
        return 0;
    }

    private static int CmdRemote(List<string> rest, string? wtSpec, string? repoDir, TextWriter Out, TextWriter err)
    {
        if (rest.Count != 2 || rest[0] != "set")
        {
            err.WriteLine("dùng: remote set <owner>/<repo>");
            return 1;
        }
        RemoteConfig remote;
        try
        {
            remote = ParseRemote(rest[1]);
        }
        catch (ArgumentException ex)
        {
            err.WriteLine(ex.Message);
            return 1;
        }
        var ctx = OpenContext(wtSpec, repoDir, err, false);
        ctx.Repo.Config.Remote = remote;
        ctx.Repo.SaveConfig();
        Out.WriteLine("Đã gán remote " + remote.Owner + "/" + remote.Repo);
        return 0;
    }

    private static int CmdClone(List<string> rest, string? wtSpec, string? repoDir, TextWriter Out, TextWriter err, bool json)
    {
        if (rest.Count < 1 || !rest[0].Contains("/"))
        {
            err.WriteLine("dùng: clone <owner>/<repo>");
            return 1;
        }
        var parts = rest[0].Split('/');
        if (parts.Length != 2 || parts[0].Length == 0 || parts[1].Length == 0)
        {
            err.WriteLine("dùng: clone <owner>/<repo>");
            return 1;
        }

        // Không có --wt/--repo/CADGIT_WT: giống `git clone`, tạo thư mục
        // <repo>/ chứa <repo>.dxf + <repo>.dxf.cadgit.
        bool directoryMode = string.IsNullOrEmpty(wtSpec) && string.IsNullOrEmpty(repoDir)
            && string.IsNullOrEmpty(Environment.GetEnvironmentVariable("CADGIT_WT"));
        string spec;
        string wtPath;
        string repoPath;
        string? targetDir = null;
        if (directoryMode)
        {
            string repoName = parts[1];
            if (!IsSafeDirectoryName(repoName))
            {
                err.WriteLine("Tên kho bản vẽ không dùng được làm tên thư mục: " + repoName);
                return 1;
            }
            targetDir = Path.Combine(Directory.GetCurrentDirectory(), repoName);
            if (Directory.Exists(targetDir) && Directory.GetFileSystemEntries(targetDir).Length > 0)
            {
                err.WriteLine("Thư mục đã tồn tại và không rỗng: " + targetDir);
                return 1;
            }
            Directory.CreateDirectory(targetDir);
            wtPath = Path.Combine(targetDir, repoName + ".dxf");
            spec = "dxf:" + wtPath;
            repoPath = wtPath + ".cadgit";
        }
        else
        {
            spec = ExplicitSpec(wtSpec) ?? DefaultSpec;
            wtPath = StripSpecPrefix(spec);
            if (File.Exists(wtPath))
            {
                err.WriteLine("Tệp đã tồn tại: " + wtPath);
                return 1;
            }
            repoPath = ResolveRepoDir(repoDir, wtPath);
        }

        using (var client = CreateClient())
        {
            var info = client.GetRepoAsync(parts[0], parts[1]).GetAwaiter().GetResult();
            var repo = LocalRepo.Init(repoPath, new RepoConfig
            {
                Remote = null,
                TrackedLayers = new List<string>(),
                Units = info.Units,
                AutoSave = true,
                Format = 1,
            });
            var wt = CreateWt(wtPath, info.Units, SpecIsDxf(spec));
            var service = new SyncService(client, new ConsoleUi(err));
            var head = service.CloneAsync(repo, wt, parts[0], parts[1]).GetAwaiter().GetResult();
            if (json) Out.WriteLine(new JObject { ["head"] = head }.ToString(Formatting.None));
            else if (targetDir != null)
                Out.WriteLine("Đã clone " + parts[0] + "/" + parts[1] + " vào " + targetDir
                    + ", HEAD " + head.Substring(0, 8) + ". Gõ: cd \"" + parts[1] + "\"");
            else Out.WriteLine("Đã clone xong, HEAD " + head.Substring(0, 8));
            return 0;
        }
    }

    private static bool IsSafeDirectoryName(string name)
    {
        if (string.IsNullOrEmpty(name) || name == "." || name == "..") return false;
        if (name.IndexOf('/') >= 0 || name.IndexOf('\\') >= 0) return false;
        foreach (char invalid in Path.GetInvalidFileNameChars())
        {
            if (name.IndexOf(invalid) >= 0) return false;
        }
        return true;
    }

    private static int CmdAdd(List<string> rest, string? wtSpec, string? repoDir, TextWriter Out, TextWriter err)
    {
        if (rest.Count < 1)
        {
            err.WriteLine("dùng: add <layer>");
            return 1;
        }
        var ctx = OpenContext(wtSpec, repoDir, err, false);
        AddService.AddLayer(ctx.Repo, ctx.Wt, rest[0]);
        Out.WriteLine("Đã theo dõi layer " + rest[0]);
        return 0;
    }

    private static int CmdStatus(string? wtSpec, string? repoDir, TextWriter Out, TextWriter err, bool json, List<string> rest)
    {
        if (rest.Count > 0)
        {
            err.WriteLine("status không nhận tham số");
            return 1;
        }
        var ctx = OpenContext(wtSpec, repoDir, err, false);
        var result = StatusService.Compute(ctx.Repo, ctx.Wt);
        if (json)
        {
            var arr = new JArray();
            foreach (var item in result.Items)
            {
                arr.Add(new JObject
                {
                    ["id"] = item.Id,
                    ["kind"] = item.Kind,
                    ["oid"] = item.Oid,
                    ["handle"] = item.Handle,
                    ["layer"] = item.Layer,
                    ["oldLayer"] = item.OldLayer,
                    ["blob"] = item.Blob,
                    ["oldBlob"] = item.OldBlob,
                });
            }
            Out.WriteLine(arr.ToString(Formatting.None));
        }
        else
        {
            foreach (var item in result.Items)
                Out.WriteLine(item.Kind + " " + item.Id);
            foreach (var warning in result.Warnings)
                err.WriteLine("cảnh báo: " + warning);
        }
        return 0;
    }

    private static int CmdCommit(List<string> rest, string? wtSpec, string? repoDir, TextWriter Out, TextWriter err, bool json)
    {
        string? message = null;
        List<string>? selected = null;
        for (int i = 0; i < rest.Count; i++)
        {
            if (rest[i] == "-m" && i + 1 < rest.Count) message = rest[++i];
            else if (rest[i] == "--select")
            {
                selected = new List<string>();
                while (i + 1 < rest.Count && !rest[i + 1].StartsWith("--")) selected.Add(rest[++i]);
            }
        }
        if (string.IsNullOrEmpty(message))
        {
            err.WriteLine("thiếu -m <lời nhắn>");
            return 1;
        }
        var ctx = OpenContext(wtSpec, repoDir, err, false);
        WarnForeignLayersBeforeCommit(ctx, selected);
        using (var client = new CadGitClient("http://localhost", "khong-dung"))
        {
            var service = new SyncService(client, new ConsoleUi(err));
            var hash = service.CommitAsync(ctx.Repo, ctx.Wt, selected, message, AuthorOf()).GetAwaiter().GetResult();
            if (json) Out.WriteLine(new JObject { ["commit"] = hash }.ToString(Formatting.None));
            else Out.WriteLine("Đã commit " + hash.Substring(0, 8));
            return 0;
        }
    }

    /// <summary>
    /// P7-05 (D48): trước commit, nếu kho có remote và đã đăng nhập thì hỏi server layer nào bị sửa
    /// thuộc đội khác; có thì cảnh báo và hỏi tiếp hay dừng. Commit vẫn cục bộ: không đăng nhập,
    /// không có remote hay mất mạng thì bỏ qua âm thầm. `selected` null = mọi mục commit được.
    /// </summary>
    private static void WarnForeignLayersBeforeCommit(Context ctx, List<string>? selected)
    {
        if (ctx.Repo.Config.Remote == null) return;
        var config = CliConfig.Load();
        var server = Environment.GetEnvironmentVariable("CADGIT_SERVER") ?? config.Server;
        var token = Environment.GetEnvironmentVariable("CADGIT_TOKEN") ?? config.Token;
        if (string.IsNullOrEmpty(server) || string.IsNullOrEmpty(token)) return;

        var wanted = selected == null ? null : new HashSet<string>(selected);
        var touched = new SortedSet<string>(StringComparer.Ordinal);
        foreach (var item in StatusService.Compute(ctx.Repo, ctx.Wt).Items)
        {
            if (wanted != null ? !wanted.Contains(item.Id)
                : (item.Kind == StatusKind.Unsupported || item.Kind == StatusKind.Conflicted)) continue;
            if (item.Layer != null) touched.Add(item.Layer);
            if (item.OldLayer != null) touched.Add(item.OldLayer);
        }
        if (touched.Count == 0) return;

        using (var client = new CadGitClient(server, token))
        {
            var service = new SyncService(client, ctx.Ui);
            var foreign = service.CheckForeignLayersAsync(ctx.Repo, touched).GetAwaiter().GetResult();
            if (foreign.Count == 0) return;
            var prompt = (IForeignLayerPrompt)ctx.Ui;
            if (!prompt.ConfirmForeignLayersAsync(foreign, default(System.Threading.CancellationToken)).GetAwaiter().GetResult())
                throw new OperationCanceledException("Đã dừng commit theo yêu cầu (sửa layer của đội khác).");
        }
    }

    private static int CmdLog(List<string> rest, string? wtSpec, string? repoDir, TextWriter Out, TextWriter err, bool json)
    {
        int limit = 50;
        for (int i = 0; i < rest.Count; i++)
        {
            if (rest[i] == "--limit" && i + 1 < rest.Count && int.TryParse(rest[i + 1], out var parsed)) { limit = parsed; i++; }
        }
        var ctx = OpenContext(wtSpec, repoDir, err, false);
        var head = ctx.Repo.Refs.ReadHead().Hash;
        if (head == null)
        {
            err.WriteLine("chưa có commit");
            return 1;
        }
        var hashes = ctx.Repo.Log(head, limit);
        if (json)
        {
            var arr = new JArray();
            foreach (var hash in hashes)
            {
                var commit = ctx.Repo.ReadCommit(hash);
                arr.Add(new JObject
                {
                    ["hash"] = hash,
                    ["message"] = commit.Message,
                    ["author"] = commit.AuthorName,
                    ["time"] = commit.Time,
                    ["parents"] = new JArray(commit.Parents),
                });
            }
            Out.WriteLine(arr.ToString(Formatting.None));
        }
        else
        {
            foreach (var hash in hashes)
            {
                var commit = ctx.Repo.ReadCommit(hash);
                Out.WriteLine(hash.Substring(0, 8) + " " + commit.Message + " (" + commit.AuthorName + ")");
            }
        }
        return 0;
    }

    private static int CmdDiff(string? wtSpec, string? repoDir, TextWriter Out, TextWriter err, bool json)
    {
        var ctx = OpenContext(wtSpec, repoDir, err, false);
        var result = StatusService.Compute(ctx.Repo, ctx.Wt);
        if (json)
        {
            var arr = new JArray();
            foreach (var item in result.Items)
            {
                arr.Add(new JObject
                {
                    ["id"] = item.Id,
                    ["kind"] = item.Kind,
                    ["oldLayer"] = item.OldLayer,
                    ["newLayer"] = item.Layer,
                    ["oldBlob"] = item.OldBlob,
                    ["newBlob"] = item.Blob,
                });
            }
            Out.WriteLine(arr.ToString(Formatting.None));
        }
        else
        {
            foreach (var item in result.Items)
                Out.WriteLine(item.Kind + " " + item.Id
                    + (item.OldBlob == null && item.Blob == null ? "" : " " + Short(item.OldBlob) + " -> " + Short(item.Blob)));
        }
        return 0;
    }

    private static string Short(string? hash) => hash == null ? "-" : hash.Substring(0, 8);

    private static int CmdBranch(List<string> rest, string? wtSpec, string? repoDir, TextWriter Out, TextWriter err, bool json)
    {
        var ctx = OpenContext(wtSpec, repoDir, err, false);
        if (rest.Count == 0)
        {
            var current = ctx.Repo.Refs.ReadHead().Branch;
            var names = ctx.Repo.Refs.ListBranches();
            if (json)
            {
                var arr = new JArray();
                foreach (var name in names) arr.Add(name);
                Out.WriteLine(arr.ToString(Formatting.None));
            }
            else
            {
                foreach (var name in names)
                    Out.WriteLine((name == current ? "* " : "  ") + name);
            }
            return 0;
        }
        using (var client = new CadGitClient("http://localhost", "khong-dung"))
        {
            var service = new SyncService(client, new ConsoleUi(err));
            service.BranchAsync(ctx.Repo, rest[0]).GetAwaiter().GetResult();
            Out.WriteLine("Đã tạo nhánh " + rest[0]);
            return 0;
        }
    }

    private static int CmdSwitch(List<string> rest, string? wtSpec, string? repoDir, TextWriter Out, TextWriter err)
    {
        if (rest.Count < 1)
        {
            err.WriteLine("dùng: switch <tên>");
            return 1;
        }
        var ctx = OpenContext(wtSpec, repoDir, err, false);
        using (var client = new CadGitClient("http://localhost", "khong-dung"))
        {
            var service = new SyncService(client, new ConsoleUi(err));
            var head = service.SwitchAsync(ctx.Repo, ctx.Wt, rest[0]).GetAwaiter().GetResult();
            Out.WriteLine("Đã đổi sang " + rest[0] + " (" + head.Substring(0, 8) + ")");
            return 0;
        }
    }

    private static int CmdFetch(string? wtSpec, string? repoDir, TextWriter Out, TextWriter err)
    {
        var ctx = OpenContext(wtSpec, repoDir, err, true);
        var client = ctx.Client!;
        using (client)
        {
            var service = new SyncService(client, new ConsoleUi(err));
            service.FetchAsync(ctx.Repo, OwnerOf(ctx.Repo), ctx.Repo.Config.Remote!.Repo).GetAwaiter().GetResult();
            Out.WriteLine("Đã fetch");
            PrintLayerSummary(ctx.Repo, Out);
            return 0;
        }
    }

    private static void PrintLayerSummary(LocalRepo repo, TextWriter Out)
    {
        var summary = LayerSummary.ForCurrentBranch(repo);
        if (summary == null) return;
        foreach (var line in summary.FormatLines()) Out.WriteLine(line);
    }

    private static string OwnerOf(LocalRepo repo)
    {
        var remote = repo.Config.Remote;
        if (remote == null) throw new ArgumentException("kho bản vẽ chưa có remote");
        return remote.Owner;
    }

    private static int CmdPull(List<string> rest, string? wtSpec, string? repoDir, TextWriter Out, TextWriter err, bool json)
    {
        if (rest.Count > 0)
        {
            err.WriteLine("pull không nhận tham số");
            return 1;
        }
        var ctx = OpenContext(wtSpec, repoDir, err, true);
        var client = ctx.Client!;
        using (client)
        {
            var service = new SyncService(client, new ConsoleUi(err));
            if (!json)
            {
                // Tóm tắt theo layer in TRƯỚC khi áp (fetch rồi mới tính; PullAsync fetch lại gần như không tốn).
                service.FetchAsync(ctx.Repo, OwnerOf(ctx.Repo), ctx.Repo.Config.Remote!.Repo).GetAwaiter().GetResult();
                PrintLayerSummary(ctx.Repo, Out);
            }
            var result = service.PullAsync(ctx.Repo, ctx.Wt, AuthorOf()).GetAwaiter().GetResult();
            if (json) Out.WriteLine(new JObject { ["outcome"] = result.Outcome.ToString(), ["head"] = result.Head }.ToString(Formatting.None));
            else Out.WriteLine("pull: " + result.Outcome + " (" + result.Head.Substring(0, 8) + ")");
            if (result.Outcome == PullOutcome.Conflicts)
            {
                err.WriteLine("có xung đột, dùng: resolve ...");
                return 2;
            }
            return 0;
        }
    }

    private static int CmdPush(string? wtSpec, string? repoDir, TextWriter Out, TextWriter err, bool json)
    {
        var ctx = OpenContext(wtSpec, repoDir, err, true);
        var client = ctx.Client!;
        using (client)
        {
            var service = new SyncService(client, new ConsoleUi(err));
            var result = service.PushAsync(ctx.Repo).GetAwaiter().GetResult();
            if (Environment.GetEnvironmentVariable("CADGIT_TIMING") == "1" && result.Timings.Count > 0)
            {
                var keys = new[] { "refs", "collect", "has", "read", "post", "upload", "total" };
                var parts = new List<string>();
                foreach (var key in keys)
                {
                    if (result.Timings.TryGetValue(key, out var ms)) parts.Add(key + "=" + ms + "ms");
                }
                err.WriteLine("[timing] push " + string.Join(" ", parts));
            }
            if (json) Out.WriteLine(new JObject { ["pushed"] = result.Pushed, ["sent"] = result.SentObjects, ["head"] = result.Head }.ToString(Formatting.None));
            else Out.WriteLine(result.Pushed ? "Đã push " + result.Head.Substring(0, 8) + " (" + result.SentObjects + " object)" : "không có gì để push");
            return 0;
        }
    }

    private static int CmdMerge(List<string> rest, string? wtSpec, string? repoDir, TextWriter Out, TextWriter err, bool json)
    {
        if (rest.Count < 1)
        {
            err.WriteLine("dùng: merge <nhánh>");
            return 1;
        }
        var ctx = OpenContext(wtSpec, repoDir, err, false);
        using (var client = new CadGitClient("http://localhost", "khong-dung"))
        {
            var service = new SyncService(client, new ConsoleUi(err));
            var result = service.MergeAsync(ctx.Repo, ctx.Wt, rest[0], AuthorOf()).GetAwaiter().GetResult();
            if (json) Out.WriteLine(new JObject { ["outcome"] = result.Outcome.ToString(), ["head"] = result.Head }.ToString(Formatting.None));
            else Out.WriteLine("merge: " + result.Outcome + " (" + result.Head.Substring(0, 8) + ")");
            if (result.Outcome == PullOutcome.Conflicts)
            {
                err.WriteLine("có xung đột, dùng: resolve ...");
                return 2;
            }
            return 0;
        }
    }

    private static int CmdResolve(List<string> rest, string? wtSpec, string? repoDir, TextWriter Out, TextWriter err)
    {
        var choices = new Dictionary<string, ConflictChoice>();
        string? message = null;
        for (int i = 0; i < rest.Count; i++)
        {
            if ((rest[i] == "--keep-ours" || rest[i] == "--take-theirs" || rest[i] == "--keep-both") && i + 1 < rest.Count)
            {
                var kind = rest[i] == "--keep-ours" ? ConflictChoice.KeepOurs
                    : rest[i] == "--take-theirs" ? ConflictChoice.TakeTheirs : ConflictChoice.KeepBoth;
                choices[rest[++i]] = kind;
            }
            else if (rest[i] == "-m" && i + 1 < rest.Count) message = rest[++i];
        }
        if (string.IsNullOrEmpty(message))
        {
            err.WriteLine("thiếu -m <lời nhắn> cho commit merge");
            return 1;
        }
        var ctx = OpenContext(wtSpec, repoDir, err, false);
        using (var client = new CadGitClient("http://localhost", "khong-dung"))
        {
            var service = new SyncService(client, new ConsoleUi(err));
            service.ResolveAsync(ctx.Repo, ctx.Wt, choices).GetAwaiter().GetResult();
            var hash = service.FinishMergeAsync(ctx.Repo, ctx.Wt, message, AuthorOf()).GetAwaiter().GetResult();
            Out.WriteLine("Đã gộp xong " + hash.Substring(0, 8));
            return 0;
        }
    }

    private static int CmdRevert(List<string> rest, string? wtSpec, string? repoDir, TextWriter Out, TextWriter err)
    {
        List<string>? selected = null;
        for (int i = 0; i < rest.Count; i++)
        {
            if (rest[i] == "--select")
            {
                selected = new List<string>();
                while (i + 1 < rest.Count && !rest[i + 1].StartsWith("--")) selected.Add(rest[++i]);
            }
        }
        var ctx = OpenContext(wtSpec, repoDir, err, false);
        using (var client = new CadGitClient("http://localhost", "khong-dung"))
        {
            var service = new SyncService(client, new ConsoleUi(err));
            var status = StatusService.Compute(ctx.Repo, ctx.Wt);
            var ids = selected ?? new List<string>();
            if (selected == null)
            {
                foreach (var item in status.Items) ids.Add(item.Id);
            }
            var ops = service.RevertAsync(ctx.Repo, ctx.Wt, ids).GetAwaiter().GetResult();
            Out.WriteLine("Đã revert " + ops.Count + " thao tác");
            return 0;
        }
    }
}
