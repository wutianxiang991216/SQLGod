using System;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using System.Windows.Forms;

namespace SQLGodLite
{
    static class Program
    {
        private static Process serverProc = null;
        private static int activePort = 17380;
        private static string activeUrl = "";
        private static string serverEntryPath = "";
        private static string runtimeExePath = "";
        private static bool useElectronAsNode = false;
        private static NotifyIcon trayIcon = null;
        private static Mutex singleInstanceMutex = null;

        private static string GetStateDir()
        {
            string localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string dir = Path.Combine(localAppData, "SQLGodLite");
            if (!Directory.Exists(dir)) Directory.CreateDirectory(dir);
            return dir;
        }

        private static string GetActiveUrlFile()
        {
            return Path.Combine(GetStateDir(), "active-url.txt");
        }

        private static string ResolveServerEntry()
        {
            string baseDir = AppDomain.CurrentDomain.BaseDirectory;
            string[] candidates = new string[]
            {
                Path.GetFullPath(Path.Combine(baseDir, "dist-electron", "server", "index.js")),
                Path.GetFullPath(Path.Combine(baseDir, "..", "dist-electron", "server", "index.js")),
                Path.GetFullPath(Path.Combine(baseDir, "app", "dist-electron", "server", "index.js")),
                Path.GetFullPath(Path.Combine(baseDir, "resources", "app.asar", "dist-electron", "server", "index.js")),
                Path.GetFullPath(Path.Combine(baseDir, "win-unpacked", "resources", "app.asar", "dist-electron", "server", "index.js"))
            };

            for (int i = 0; i < candidates.Length; i++)
            {
                string c = candidates[i];
                if (c.IndexOf("app.asar", StringComparison.OrdinalIgnoreCase) >= 0)
                {
                    int asarPos = c.IndexOf("app.asar", StringComparison.OrdinalIgnoreCase);
                    string asarFile = c.Substring(0, asarPos + "app.asar".Length);
                    if (File.Exists(asarFile)) return c;
                }
                else if (File.Exists(c))
                {
                    return c;
                }
            }
            return null;
        }

        private static string FindSystemNode()
        {
            string[] fixedCandidates = new string[]
            {
                @"D:\Program Files\nodejs\node.exe",
                @"C:\Program Files\nodejs\node.exe",
                @"C:\Program Files (x86)\nodejs\node.exe"
            };

            string pathEnv = Environment.GetEnvironmentVariable("PATH") ?? "";
            string[] dirs = pathEnv.Split(new char[] { ';' }, StringSplitOptions.RemoveEmptyEntries);
            for (int i = 0; i < dirs.Length; i++)
            {
                try
                {
                    string candidate = Path.Combine(dirs[i].Trim(), "node.exe");
                    if (File.Exists(candidate)) return candidate;
                }
                catch { }
            }

            for (int i = 0; i < fixedCandidates.Length; i++)
            {
                if (File.Exists(fixedCandidates[i])) return fixedCandidates[i];
            }
            return null;
        }

        private static string FindElectronExe()
        {
            string baseDir = AppDomain.CurrentDomain.BaseDirectory;
            string[] candidates = new string[]
            {
                Path.GetFullPath(Path.Combine(baseDir, "win-unpacked", "SQLGod.exe")),
                Path.GetFullPath(Path.Combine(baseDir, "SQLGod.exe")),
                Path.GetFullPath(Path.Combine(baseDir, "win-unpacked", "Navicat Studio.exe")),
                Path.GetFullPath(Path.Combine(baseDir, "Navicat Studio.exe")),
                Path.GetFullPath(Path.Combine(baseDir, "..", "node_modules", "electron", "dist", "electron.exe"))
            };
            for (int i = 0; i < candidates.Length; i++)
            {
                if (File.Exists(candidates[i])) return candidates[i];
            }
            return null;
        }

        private static bool ResolveRuntime(string entryPath)
        {
            bool insideAsar = entryPath.IndexOf(".asar", StringComparison.OrdinalIgnoreCase) >= 0;
            if (!insideAsar)
            {
                string sysNode = FindSystemNode();
                if (!string.IsNullOrEmpty(sysNode))
                {
                    runtimeExePath = sysNode;
                    useElectronAsNode = false;
                    return true;
                }
            }

            string electronExe = FindElectronExe();
            if (!string.IsNullOrEmpty(electronExe))
            {
                runtimeExePath = electronExe;
                useElectronAsNode = true;
                return true;
            }
            return false;
        }

        private static int FindFreePort(bool preferDefault)
        {
            if (preferDefault)
            {
                TcpListener probe = null;
                try
                {
                    probe = new TcpListener(IPAddress.Loopback, 17380);
                    probe.Start();
                    probe.Stop();
                    return 17380;
                }
                catch
                {
                    if (probe != null)
                    {
                        try { probe.Stop(); } catch { }
                    }
                }
            }

            TcpListener listener = new TcpListener(IPAddress.Loopback, 0);
            listener.Start();
            int port = ((IPEndPoint)listener.LocalEndpoint).Port;
            listener.Stop();
            return port;
        }

        private static bool StartBackend(int port, out string errorMsg)
        {
            errorMsg = null;
            try
            {
                ProcessStartInfo psi = new ProcessStartInfo();
                psi.FileName = runtimeExePath;
                psi.Arguments = "\"" + serverEntryPath + "\"";
                psi.UseShellExecute = false;
                psi.CreateNoWindow = true;
                psi.RedirectStandardOutput = true;
                psi.RedirectStandardError = true;
                psi.WorkingDirectory = Path.GetDirectoryName(serverEntryPath);
                if (psi.WorkingDirectory != null && psi.WorkingDirectory.IndexOf(".asar", StringComparison.OrdinalIgnoreCase) >= 0)
                {
                    psi.WorkingDirectory = AppDomain.CurrentDomain.BaseDirectory;
                }

                psi.EnvironmentVariables["PORT"] = port.ToString(CultureInfo.InvariantCulture);
                psi.EnvironmentVariables["NODE_OPTIONS"] = "--max-old-space-size=256";
                if (useElectronAsNode)
                {
                    psi.EnvironmentVariables["ELECTRON_RUN_AS_NODE"] = "1";
                }

                Process proc = new Process();
                proc.StartInfo = psi;
                proc.EnableRaisingEvents = true;
                proc.OutputDataReceived += delegate(object s, DataReceivedEventArgs e) { };
                proc.ErrorDataReceived += delegate(object s, DataReceivedEventArgs e) { };
                proc.Start();
                proc.BeginOutputReadLine();
                proc.BeginErrorReadLine();
                serverProc = proc;

                using (HttpClient client = new HttpClient())
                {
                    client.Timeout = TimeSpan.FromMilliseconds(800);
                    string healthUrl = "http://127.0.0.1:" + port.ToString(CultureInfo.InvariantCulture) + "/api/health";
                    DateTime deadline = DateTime.UtcNow.AddSeconds(15);
                    while (DateTime.UtcNow < deadline)
                    {
                        if (proc.HasExited)
                        {
                            errorMsg = "后台服务意外退出，退出码: " + proc.ExitCode;
                            return false;
                        }
                        try
                        {
                            HttpResponseMessage resp = client.GetAsync(healthUrl).Result;
                            if (resp.IsSuccessStatusCode)
                            {
                                return true;
                            }
                        }
                        catch { }
                        Thread.Sleep(200);
                    }
                }

                errorMsg = "等待后台健康检查超时 (/api/health)。";
                return false;
            }
            catch (Exception ex)
            {
                errorMsg = ex.Message;
                return false;
            }
        }

        private static void StopBackend()
        {
            if (serverProc != null)
            {
                try
                {
                    if (!serverProc.HasExited)
                    {
                        serverProc.Kill();
                        serverProc.WaitForExit(3000);
                    }
                }
                catch { }
                try { serverProc.Dispose(); } catch { }
                serverProc = null;
            }
            try
            {
                string f = GetActiveUrlFile();
                if (File.Exists(f)) File.Delete(f);
            }
            catch { }
        }

        private static string FindBrowserExe(out string kind)
        {
            string[] edgePaths = new string[]
            {
                @"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
                @"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"Microsoft\Edge\Application\msedge.exe")
            };
            for (int i = 0; i < edgePaths.Length; i++)
            {
                if (File.Exists(edgePaths[i]))
                {
                    kind = "edge";
                    return edgePaths[i];
                }
            }

            string[] chromePaths = new string[]
            {
                @"C:\Program Files\Google\Chrome\Application\chrome.exe",
                @"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"Google\Chrome\Application\chrome.exe")
            };
            for (int i = 0; i < chromePaths.Length; i++)
            {
                if (File.Exists(chromePaths[i]))
                {
                    kind = "chrome";
                    return chromePaths[i];
                }
            }

            kind = "default";
            return null;
        }

        private static void OpenAppWindow(string url, bool forceDefaultBrowser)
        {
            if (!forceDefaultBrowser)
            {
                string kind;
                string browserExe = FindBrowserExe(out kind);
                if (!string.IsNullOrEmpty(browserExe))
                {
                    try
                    {
                        ProcessStartInfo psi = new ProcessStartInfo();
                        psi.FileName = browserExe;
                        psi.Arguments = string.Format("--app=\"{0}\" --window-size=1440,900", url);
                        psi.UseShellExecute = true;
                        Process.Start(psi);
                        return;
                    }
                    catch { }
                }
            }

            try
            {
                Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
            }
            catch (Exception ex)
            {
                MessageBox.Show("无法打开浏览器窗口: " + ex.Message, "SQLGod 轻量版", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            }
        }

        private static double MeasureBackendWorkingSetMB()
        {
            if (serverProc == null || serverProc.HasExited) return 0;
            serverProc.Refresh();
            return Math.Round(serverProc.WorkingSet64 / (1024.0 * 1024.0), 2);
        }

        private static int RunSmokeTest(string logPath)
        {
            serverEntryPath = ResolveServerEntry();
            if (string.IsNullOrEmpty(serverEntryPath) || !ResolveRuntime(serverEntryPath))
            {
                string errJson = "{\"ok\":false,\"error\":\"Cannot locate server entry or Node runtime\"}";
                Console.Error.WriteLine(errJson);
                if (!string.IsNullOrEmpty(logPath)) File.WriteAllText(logPath, errJson, Encoding.UTF8);
                return 1;
            }

            int smokePort = FindFreePort(false);
            string err;
            if (!StartBackend(smokePort, out err))
            {
                string failJson = string.Format(
                    CultureInfo.InvariantCulture,
                    "{{\"ok\":false,\"error\":\"{0}\"}}",
                    (err ?? "start failed").Replace("\\", "\\\\").Replace("\"", "\\\"")
                );
                Console.Error.WriteLine(failJson);
                if (!string.IsNullOrEmpty(logPath)) File.WriteAllText(logPath, failJson, Encoding.UTF8);
                StopBackend();
                return 1;
            }

            Thread.Sleep(300);
            double wsMb = MeasureBackendWorkingSetMB();
            int pid = serverProc != null ? serverProc.Id : 0;
            bool rootHtmlOk = false;
            try
            {
                using (HttpClient client = new HttpClient())
                {
                    string html = client.GetStringAsync("http://127.0.0.1:" + smokePort + "/").Result;
                    rootHtmlOk = html != null && html.Contains("root");
                }
            }
            catch { }

            string json = string.Format(
                CultureInfo.InvariantCulture,
                "{{\"ok\":true,\"pid\":{0},\"port\":{1},\"runtime\":\"{2}\",\"workingSetMB\":{3},\"htmlOk\":{4}}}",
                pid,
                smokePort,
                Path.GetFileName(runtimeExePath).Replace("\\", "\\\\").Replace("\"", "\\\""),
                wsMb.ToString("0.00", CultureInfo.InvariantCulture),
                rootHtmlOk ? "true" : "false"
            );

            StopBackend();
            Console.WriteLine(json);
            if (!string.IsNullOrEmpty(logPath))
            {
                string parent = Path.GetDirectoryName(logPath);
                if (!string.IsNullOrEmpty(parent) && !Directory.Exists(parent)) Directory.CreateDirectory(parent);
                File.WriteAllText(logPath, json, Encoding.UTF8);
            }
            return 0;
        }

        [STAThread]
        static int Main(string[] args)
        {
            if (args != null && args.Length > 0 && string.Equals(args[0], "--smoke-test", StringComparison.OrdinalIgnoreCase))
            {
                string logPath = args.Length > 1 ? args[1] : null;
                return RunSmokeTest(logPath);
            }

            bool createdNew;
            singleInstanceMutex = new Mutex(true, "Local\\SQLGodLite_Singleton", out createdNew);
            if (!createdNew)
            {
                try
                {
                    string urlFile = GetActiveUrlFile();
                    if (File.Exists(urlFile))
                    {
                        string existingUrl = File.ReadAllText(urlFile, Encoding.UTF8).Trim();
                        if (!string.IsNullOrEmpty(existingUrl))
                        {
                            OpenAppWindow(existingUrl, false);
                            return 0;
                        }
                    }
                }
                catch { }
                MessageBox.Show("SQLGod 轻量版已在后台运行，请查看系统托盘图标。", "SQLGod 轻量版", MessageBoxButtons.OK, MessageBoxIcon.Information);
                return 0;
            }

            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            serverEntryPath = ResolveServerEntry();
            if (string.IsNullOrEmpty(serverEntryPath))
            {
                MessageBox.Show(
                    "未找到服务端入口 dist-electron\\server\\index.js。\n请将本启动器放置在 SQLGod 根目录或 release 目录中运行。",
                    "SQLGod 轻量版",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                return 1;
            }

            if (!ResolveRuntime(serverEntryPath))
            {
                MessageBox.Show(
                    "未检测到系统 Node.js，也未找到内置运行环境。\n请先安装 Node.js 或使用完整版 Windows 安装包（windows-x64-setup.exe / portable.exe）。",
                    "SQLGod 轻量版",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                return 1;
            }

            activePort = FindFreePort(true);
            string startErr;
            if (!StartBackend(activePort, out startErr))
            {
                MessageBox.Show(
                    "启动 SQLGod 后台服务失败:\n" + startErr,
                    "SQLGod 轻量版",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                StopBackend();
                return 1;
            }

            activeUrl = string.Format(CultureInfo.InvariantCulture, "http://127.0.0.1:{0}", activePort);
            try
            {
                File.WriteAllText(GetActiveUrlFile(), activeUrl, Encoding.UTF8);
            }
            catch { }

            trayIcon = new NotifyIcon();
            try
            {
                trayIcon.Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            }
            catch
            {
                trayIcon.Icon = SystemIcons.Application;
            }
            trayIcon.Text = string.Format("SQLGod 轻量版 (127.0.0.1:{0})", activePort);
            trayIcon.Visible = true;

            ContextMenuStrip menu = new ContextMenuStrip();
            ToolStripMenuItem openWinItem = new ToolStripMenuItem("打开 SQLGod 窗口");
            openWinItem.Click += delegate(object s, EventArgs e) { OpenAppWindow(activeUrl, false); };

            ToolStripMenuItem openBrowserItem = new ToolStripMenuItem("在默认浏览器中打开");
            openBrowserItem.Click += delegate(object s, EventArgs e) { OpenAppWindow(activeUrl, true); };

            ToolStripMenuItem memItem = new ToolStripMenuItem("查看后台内存占用");
            memItem.Click += delegate(object s, EventArgs e)
            {
                double mb = MeasureBackendWorkingSetMB();
                int pid = (serverProc != null && !serverProc.HasExited) ? serverProc.Id : 0;
                MessageBox.Show(
                    string.Format(
                        CultureInfo.InvariantCulture,
                        "运行地址: {0}\n运行内核: {1}\n后台进程 PID: {2}\n当前工作集内存: {3:0.00} MB\n\n(前端共享系统 Edge/Chrome 内核，关闭窗口后仍可在此处随时唤醒或彻底退出释放内存)",
                        activeUrl,
                        Path.GetFileName(runtimeExePath),
                        pid,
                        mb
                    ),
                    "SQLGod 轻量版 - 资源状态",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Information
                );
            };

            ToolStripMenuItem restartItem = new ToolStripMenuItem("重启后台服务");
            restartItem.Click += delegate(object s, EventArgs e)
            {
                StopBackend();
                activePort = FindFreePort(true);
                string restartErr;
                if (StartBackend(activePort, out restartErr))
                {
                    activeUrl = string.Format(CultureInfo.InvariantCulture, "http://127.0.0.1:{0}", activePort);
                    try { File.WriteAllText(GetActiveUrlFile(), activeUrl, Encoding.UTF8); } catch { }
                    trayIcon.Text = string.Format("SQLGod 轻量版 (127.0.0.1:{0})", activePort);
                    OpenAppWindow(activeUrl, false);
                }
                else
                {
                    MessageBox.Show("重启失败: " + restartErr, "SQLGod 轻量版", MessageBoxButtons.OK, MessageBoxIcon.Error);
                }
            };

            ToolStripMenuItem exitItem = new ToolStripMenuItem("退出并释放内存");
            exitItem.Click += delegate(object s, EventArgs e)
            {
                StopBackend();
                trayIcon.Visible = false;
                trayIcon.Dispose();
                Application.Exit();
            };

            menu.Items.Add(openWinItem);
            menu.Items.Add(openBrowserItem);
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add(memItem);
            menu.Items.Add(restartItem);
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add(exitItem);

            trayIcon.ContextMenuStrip = menu;
            trayIcon.DoubleClick += delegate(object s, EventArgs e) { OpenAppWindow(activeUrl, false); };

            OpenAppWindow(activeUrl, false);
            Application.Run();

            StopBackend();
            if (singleInstanceMutex != null)
            {
                try { singleInstanceMutex.ReleaseMutex(); singleInstanceMutex.Dispose(); } catch { }
            }
            return 0;
        }
    }
}
