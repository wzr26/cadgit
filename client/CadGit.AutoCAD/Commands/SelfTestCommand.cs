using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Autodesk.AutoCAD.ApplicationServices;
using Autodesk.AutoCAD.DatabaseServices;
using Autodesk.AutoCAD.Geometry;
using Autodesk.AutoCAD.Runtime;
using CadGit.AutoCAD.Wt;
using CadGit.Core.Net;
using CadGit.Core.Repo;
using CadGit.Core.Sync;
using CadGit.Core.Wt;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using AcApp = Autodesk.AutoCAD.ApplicationServices.Application;

namespace CadGit.AutoCAD.Commands
{
    /// <summary>
    /// `CG_SELFTEST` — bài tự kiểm cho smoke test GUI (P5-08).
    ///
    /// KHÔNG dành cho người dùng: chỉ chạy khi có biến môi trường
    /// `CADGIT_SELFTEST` trỏ tới file tham số JSON do `scripts/smoke-autocad.ps1`
    /// tạo. Chạy đúng đường mã của lệnh thật (AsyncRunner/UiThread/SyncService/
    /// AcadWorkingTree), chỉ bỏ phần hỏi người dùng bằng tham số có sẵn.
    ///
    /// 9 bước: config → login → clone → status sạch → dời 1 entity layer NHA
    /// (status đúng 1 modified) → commit → push → fetch → pull UpToDate.
    /// Mỗi bước có thời hạn; kết quả ghi `selftest-result.json` kể cả khi lỗi.
    /// </summary>
    public class SelfTestCommand
    {
        [CommandMethod("CG_SELFTEST")]
        public void SelfTest()
        {
            var doc = AcApp.DocumentManager.MdiActiveDocument;
            if (doc == null) return;
            string? path = Environment.GetEnvironmentVariable("CADGIT_SELFTEST");
            if (string.IsNullOrEmpty(path) || !File.Exists(path))
            {
                doc.Editor.WriteMessage("\nCG_SELFTEST chỉ dùng cho kiểm thử (thiếu biến CADGIT_SELFTEST).\n");
                return;
            }
            SelfTestConfig cfg;
            try
            {
                cfg = SelfTestConfig.Load(path);
            }
            catch (System.Exception ex)
            {
                doc.Editor.WriteMessage("\nCG_SELFTEST: tham số sai: " + ex.Message + "\n");
                CadGitLog.Error("SELFTEST: bad parameter: " + ex.Message);
                return;
            }
            CadGitLog.Info("SELFTEST: start, workDir=" + cfg.WorkDir);
            // Chạy nền để trả quyền cho vòng lặp thông điệp của AutoCAD; mọi
            // API AutoCAD trong các bước đi qua UiThread.
            _ = Task.Run(() => RunAllAsync(doc, cfg));
        }

        private static async Task RunAllAsync(Document doc, SelfTestConfig cfg)
        {
            var steps = new List<StepResult>();
            DateTimeOffset started = DateTimeOffset.Now;
            LocalRepo repo = null!;
            string commitId = string.Empty;
            CommitAuthor author = new CommitAuthor(0, string.Empty);

            bool ok = await StepAsync(steps, "config", cfg, async ct =>
            {
                if (!await AsyncRunner.CheckHealthAsync(cfg.ServerUrl, ct).ConfigureAwait(false))
                    throw new InvalidOperationException("health: máy chủ không trả lời " + cfg.ServerUrl);
                await UiThread.InvokeAsync(() => PluginCommands.SaveServerConfig(cfg.ServerUrl, true))
                    .ConfigureAwait(false);
            }).ConfigureAwait(false);

            if (ok)
            {
                ok = await StepAsync(steps, "login", cfg, async ct =>
                {
                    using (var client = new CadGitClient(cfg.ServerUrl, cfg.Token))
                    {
                        var me = await client.GetMeAsync(ct).ConfigureAwait(false);
                        author = new CommitAuthor(me.Id, me.Login);
                        await UiThread.InvokeAsync(() => PluginCommands.CompleteLogin(me))
                            .ConfigureAwait(false);
                    }
                }).ConfigureAwait(false);
            }

            if (ok)
            {
                ok = await StepAsync(steps, "clone", cfg, async ct =>
                {
                    await EnsureExpectedDrawingOpenAsync(doc, cfg.DwgPath).ConfigureAwait(false);
                    string repoDir = cfg.DwgPath + ".cadgit";
                    if (Directory.Exists(repoDir)) Directory.Delete(repoDir, true);
                    using (var client = new CadGitClient(cfg.ServerUrl, cfg.Token))
                    {
                        RepoInfo info = await client.GetRepoAsync(cfg.Owner, cfg.Repo, ct).ConfigureAwait(false);
                        repo = LocalRepo.Init(repoDir, new RepoConfig
                        {
                            Remote = null,
                            TrackedLayers = new List<string>(),
                            Units = info.Units,
                            AutoSave = true,
                            Format = 1,
                        });
                        var ui = new CloneCommand.CollectingSyncUi();
                        string head = await CloneCommand.FetchCloneAsync(
                            client, repo, cfg.Owner, cfg.Repo, info, ct, ui).ConfigureAwait(false);
                        var target = repo;
                        await RunOnUiAndWaitCommandAsync(doc, "QSAVE", cfg.StepTimeoutSeconds, () =>
                            CloneCommand.ApplyCloneToDrawing(doc, target, head, cfg.Owner, cfg.Repo,
                                info.DefaultBranch, false))
                            .ConfigureAwait(false);
                        foreach (string warning in ui.Warnings)
                            CadGitLog.Warn("SELFTEST clone: " + warning);
                    }
                }).ConfigureAwait(false);
            }

            if (ok)
            {
                ok = await StepAsync(steps, "status-clean", cfg, async ct =>
                {
                    int count = await UiThread.InvokeAsync(() =>
                    {
                        var tree = new AcadWorkingTree(doc.Database);
                        return StatusService.Compute(repo, tree).Items.Count;
                    }).ConfigureAwait(false);
                    if (count != 0)
                        throw new InvalidOperationException("status sau clone phải 0 mục, được " + count);
                }).ConfigureAwait(false);
            }

            if (ok)
            {
                ok = await StepAsync(steps, "modify-status", cfg, async ct =>
                {
                    var moved = await UiThread.InvokeAsync(() => MoveOneOnLayer(doc, "NHA", repo))
                        .ConfigureAwait(false);
                    commitId = moved.CommitId;
                    if (moved.ModifiedCount != 1)
                        throw new InvalidOperationException(
                            "status sau khi dời phải đúng 1 modified, được " + moved.ModifiedCount
                            + " (tổng " + moved.Total + " mục, handle " + moved.Handle + ")");
                }).ConfigureAwait(false);
            }

            if (ok)
            {
                ok = await StepAsync(steps, "commit", cfg, async ct =>
                {
                    if (string.IsNullOrEmpty(commitId))
                        throw new InvalidOperationException("chưa có id mục để commit");
                    var who = author;
                    // CommitSelected ghi NOD của bản vẽ: phải nằm trong LockDocument
                    // (khi người dùng gõ CG_COMMIT thì AutoCAD tự khóa; ở đây là ngữ
                    // cảnh ứng dụng nên tự khóa). Khối using đóng TRƯỚC khi action
                    // trả về; QSAVE do SendStringToExecute xếp hàng nên chạy sau khi
                    // khóa đã nhả.
                    await RunOnUiAndWaitCommandAsync(doc, "QSAVE", cfg.StepTimeoutSeconds, () =>
                    {
                        using (doc.LockDocument())
                        {
                            CommitCommand.CommitSelected(doc, repo, new[] { commitId },
                                "smoke: dời 1 object layer NHA", who);
                        }
                    }).ConfigureAwait(false);
                }).ConfigureAwait(false);
            }

            if (ok)
            {
                ok = await StepAsync(steps, "push", cfg, async ct =>
                {
                    using (var client = new CadGitClient(cfg.ServerUrl, cfg.Token))
                    {
                        var service = new SyncService(client, NullSyncUi.Instance);
                        await FetchPushCommands.PushCore(service, repo, ct).ConfigureAwait(false);
                    }
                }).ConfigureAwait(false);
            }

            if (ok)
            {
                ok = await StepAsync(steps, "fetch", cfg, async ct =>
                {
                    using (var client = new CadGitClient(cfg.ServerUrl, cfg.Token))
                    {
                        var service = new SyncService(client, NullSyncUi.Instance);
                        await FetchPushCommands.FetchCore(
                            service, repo, cfg.Owner, cfg.Repo, ct).ConfigureAwait(false);
                    }
                }).ConfigureAwait(false);
            }

            if (ok)
            {
                ok = await StepAsync(steps, "pull", cfg, async ct =>
                {
                    using (var client = new CadGitClient(cfg.ServerUrl, cfg.Token))
                    {
                        var service = new SyncService(client, NullSyncUi.Instance);
                        await service.FetchAsync(repo, cfg.Owner, cfg.Repo, ct).ConfigureAwait(false);
                        var who = author;
                        PullResult pull = await UiThread.InvokeAsync(() =>
                            PullCommand.ApplyPullCore(doc, repo, who, true)).ConfigureAwait(false);
                        if (pull.Outcome != PullOutcome.UpToDate)
                            throw new InvalidOperationException("pull phải UpToDate, được " + pull.Outcome);
                    }
                }).ConfigureAwait(false);
            }

            // Bộ dò chạy suốt bài; nếu có tín hiệu sai luồng/ngoại lệ thì bài
            // vẫn FAIL dù 9 bước đều xanh (script cũng đọc log để chắc chắn).
            if (Diagnostics.HasThreadViolation)
            {
                steps.Add(new StepResult("diagnostics", false, 0,
                    "wrong thread: Idle (see log)"));
                ok = false;
            }
            else if (Diagnostics.HasUnhandledException)
            {
                steps.Add(new StepResult("diagnostics", false, 0,
                    "unhandled: có ngoại lệ không bắt (xem log)"));
                ok = false;
            }

            WriteResult(cfg, steps, ok, started);
        }

        private static async Task<bool> StepAsync(
            List<StepResult> steps, string name, SelfTestConfig cfg,
            Func<CancellationToken, Task> body)
        {
            var clock = Stopwatch.StartNew();
            using (var cts = new CancellationTokenSource())
            {
                Task work = body(cts.Token);
                Task timeout = Task.Delay(TimeSpan.FromSeconds(cfg.StepTimeoutSeconds));
                if (await Task.WhenAny(work, timeout).ConfigureAwait(false) != work)
                {
                    cts.Cancel();
                    steps.Add(new StepResult(name, false, clock.ElapsedMilliseconds,
                        "timeout " + cfg.StepTimeoutSeconds + " giây"));
                    CadGitLog.Error("SELFTEST: " + name + " TIMEOUT");
                    return false;
                }
                try
                {
                    await work.ConfigureAwait(false);
                    steps.Add(new StepResult(name, true, clock.ElapsedMilliseconds, null));
                    CadGitLog.Info("SELFTEST: " + name + " OK (" + clock.ElapsedMilliseconds + " ms)");
                    return true;
                }
                catch (OperationCanceledException)
                {
                    steps.Add(new StepResult(name, false, clock.ElapsedMilliseconds, "đã hủy"));
                    CadGitLog.Error("SELFTEST: " + name + " CANCELLED");
                    return false;
                }
                catch (System.Exception ex)
                {
                    steps.Add(new StepResult(name, false, clock.ElapsedMilliseconds,
                        ex.GetType().Name + ": " + ex.Message));
                    CadGitLog.Error("SELFTEST: " + name + " ERROR: "
                        + ex.GetType().Name + ": " + ex.Message);
                    return false;
                }
            }
        }

        /// <summary>
        /// Kiểm bản vẽ đang mở đúng là file do script tạo sẵn (P5-08a: không
        /// ghi file bằng lệnh lưu-thành-tên, vì lệnh đó từ dòng lệnh hỏi phiên
        /// bản file rồi kẹt).
        /// Sai file thì ném lỗi, bước clone FAIL với lý do rõ.
        /// </summary>
        private static async Task EnsureExpectedDrawingOpenAsync(Document doc, string dwgPath)
        {
            string expected = Path.GetFullPath(dwgPath);
            string actual = await UiThread.InvokeAsync(() => doc.Name).ConfigureAwait(false);
            string actualFull = string.IsNullOrEmpty(actual) ? string.Empty : Path.GetFullPath(actual);
            CadGitLog.Info("SELFTEST: open drawing = " + actualFull);
            if (!string.Equals(actualFull, expected, StringComparison.OrdinalIgnoreCase))
                throw new InvalidOperationException(
                    "bản vẽ đang mở là '" + actualFull + "', phải là '" + expected + "'");
            if (!File.Exists(expected))
                throw new InvalidOperationException("thiếu file bản vẽ " + expected);
        }

        /// <summary>
        /// Chạy một việc trên luồng chính rồi chờ lệnh AutoCAD tương ứng kết
        /// thúc (`CommandEnded`) — không giả định QSAVE đã xong.
        /// </summary>
        private static async Task RunOnUiAndWaitCommandAsync(
            Document doc, string commandName, int timeoutSeconds, Action action)
        {
            var completed = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
            CommandEventHandler handler = (sender, args) =>
            {
                string name = (args.GlobalCommandName ?? string.Empty).Trim();
                CadGitLog.Info("SELFTEST cmd ended: '" + name + "' (waiting for " + commandName + ")");
                if (string.Equals(name, commandName, StringComparison.OrdinalIgnoreCase))
                    completed.TrySetResult(true);
            };
            doc.CommandEnded += handler;
            try
            {
                CadGitLog.Info("SELFTEST: sending command " + commandName);
                await UiThread.InvokeAsync(action).ConfigureAwait(false);
                CadGitLog.Info("SELFTEST: sent command " + commandName);
                Task timeout = Task.Delay(TimeSpan.FromSeconds(timeoutSeconds));
                if (await Task.WhenAny(completed.Task, timeout).ConfigureAwait(false) != completed.Task)
                    throw new TimeoutException("chờ lệnh " + commandName + " quá " + timeoutSeconds + " giây");
            }
            finally
            {
                doc.CommandEnded -= handler;
            }
        }

        /// <summary>
        /// Dời một entity hỗ trợ của layer NHA bằng API AutoCAD trong
        /// `LockDocument`, rồi trả trạng thái ngay sau đó.
        /// </summary>
        private static (string Handle, string CommitId, int ModifiedCount, int Total) MoveOneOnLayer(
            Document doc, string layerName, LocalRepo repo)
        {
            UiThread.AssertOnUiThread("SelfTest.MoveOneOnLayer");
            string handle = string.Empty;
            using (doc.LockDocument())
            using (var tr = doc.Database.TransactionManager.StartTransaction())
            {
                var modelId = SymbolUtilityServices.GetBlockModelSpaceId(doc.Database);
                var model = (BlockTableRecord)tr.GetObject(modelId, OpenMode.ForRead);
                foreach (ObjectId id in model)
                {
                    if (!(tr.GetObject(id, OpenMode.ForRead) is Entity entity)) continue;
                    var layer = (LayerTableRecord)tr.GetObject(entity.LayerId, OpenMode.ForRead);
                    if (!string.Equals(layer.Name, layerName, StringComparison.OrdinalIgnoreCase)) continue;
                    if (AcadReader.Read(entity, tr).Unsupported) continue;
                    entity.UpgradeOpen();
                    entity.TransformBy(Matrix3d.Displacement(new Vector3d(1.0, 1.0, 0.0)));
                    handle = entity.Handle.ToString();
                    break;
                }
                tr.Commit();
            }
            if (handle.Length == 0)
                throw new InvalidOperationException("không có entity hỗ trợ trên layer " + layerName);

            var tree = new AcadWorkingTree(doc.Database);
            StatusResult status = StatusService.Compute(repo, tree);
            var modified = status.Items.Where(item => item.Kind == StatusKind.Modified).ToList();
            string commitId = modified.Count == 1 ? modified[0].Id : string.Empty;
            return (handle, commitId, modified.Count, status.Items.Count);
        }

        private static void WriteResult(
            SelfTestConfig cfg, List<StepResult> steps, bool ok, DateTimeOffset started)
        {
            var array = new JArray();
            foreach (StepResult step in steps)
            {
                array.Add(new JObject
                {
                    ["name"] = step.Name,
                    ["ok"] = step.Ok,
                    ["ms"] = step.Ms,
                    ["error"] = step.Error == null ? JValue.CreateNull() : new JValue(step.Error),
                });
            }
            var payload = new JObject
            {
                ["ok"] = ok,
                ["startedAt"] = started.ToString("o"),
                ["finishedAt"] = DateTimeOffset.Now.ToString("o"),
                ["steps"] = array,
            };
            string dir = Path.GetDirectoryName(cfg.OutputPath) ?? string.Empty;
            if (dir.Length > 0) Directory.CreateDirectory(dir);
            File.WriteAllText(cfg.OutputPath, payload.ToString(Formatting.Indented),
                new UTF8Encoding(false));
            CadGitLog.Info("SELFTEST: result " + (ok ? "PASS" : "FAIL") + " -> " + cfg.OutputPath);
        }

        private sealed class StepResult
        {
            public StepResult(string name, bool ok, long ms, string? error)
            {
                Name = name;
                Ok = ok;
                Ms = ms;
                Error = error;
            }

            public string Name { get; }
            public bool Ok { get; }
            public long Ms { get; }
            public string? Error { get; }
        }

        private sealed class SelfTestConfig
        {
            public string ServerUrl { get; private set; } = string.Empty;
            public string Token { get; private set; } = string.Empty;
            public string Owner { get; private set; } = string.Empty;
            public string Repo { get; private set; } = string.Empty;
            public string WorkDir { get; private set; } = string.Empty;
            public string DwgPath { get; private set; } = string.Empty;
            public string OutputPath { get; private set; } = string.Empty;
            public int StepTimeoutSeconds { get; private set; } = 120;

            public static SelfTestConfig Load(string path)
            {
                var json = JObject.Parse(File.ReadAllText(path));
                var cfg = new SelfTestConfig
                {
                    ServerUrl = RequireString(json, "serverUrl"),
                    Token = RequireString(json, "token"),
                    Owner = RequireString(json, "owner"),
                    Repo = RequireString(json, "repo"),
                    WorkDir = RequireString(json, "workDir"),
                    DwgPath = RequireString(json, "dwgPath"),
                    OutputPath = RequireString(json, "resultPath"),
                };
                var timeout = json["stepTimeoutSeconds"];
                if (timeout != null && timeout.Type == JTokenType.Integer)
                    cfg.StepTimeoutSeconds = Math.Max(10, (int)timeout);
                return cfg;
            }

            private static string RequireString(JObject json, string name)
            {
                var token = json[name];
                if (token == null || token.Type != JTokenType.String)
                    throw new InvalidOperationException("thiếu trường chuỗi '" + name + "'");
                string value = ((string?)token)?.Trim() ?? string.Empty;
                if (value.Length == 0)
                    throw new InvalidOperationException("trường '" + name + "' rỗng");
                return value;
            }
        }
    }
}
