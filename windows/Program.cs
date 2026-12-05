using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Net.Sockets;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace VoiceMinutesPro
{
    internal static class Program
    {
        [STAThread]
        static void Main()
        {
            using var mutex = new Mutex(true, "Local\\ComHongbinVoiceMinutesProSingleInstance", out bool createdNew);
            if (!createdNew)
            {
                MessageBox.Show(
                    "智声纪要 Pro 已在运行中，请查看任务栏或桌面窗口。",
                    "智声纪要 Pro",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Information
                );
                return;
            }

            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new MainForm());
        }
    }

    internal sealed class MainForm : Form
    {
        private const int DefaultServerPort = 8765;
        private int _serverPort = DefaultServerPort;
        private readonly WebView2 _webView;
        private Process? _serverProcess;

        private string BaseDir => AppContext.BaseDirectory;

        private string AppResourcesRoot
        {
            get
            {
                string bundled = Path.Combine(BaseDir, "app");
                if (File.Exists(Path.Combine(bundled, "server", "index.js")))
                    return bundled;

                string parent = Directory.GetParent(BaseDir.TrimEnd(Path.DirectorySeparatorChar))?.FullName ?? BaseDir;
                if (File.Exists(Path.Combine(parent, "server", "index.js")))
                    return parent;

                return BaseDir;
            }
        }

        private string? BundledRuntimeBinDir
        {
            get
            {
                string binDir = Path.Combine(BaseDir, "runtime", "bin");
                return Directory.Exists(binDir) ? binDir : null;
            }
        }

        private string UserDataDir
        {
            get
            {
                string localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
                return Path.Combine(localAppData, "VoiceMinutesPro");
            }
        }

        public MainForm()
        {
            Text = "智声纪要 Pro";
            Width = 1360;
            Height = 860;
            MinimumSize = new Size(1024, 680);
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = Color.White;

            try
            {
                string icoPath = Path.Combine(BaseDir, "AppIcon.ico");
                if (File.Exists(icoPath))
                {
                    Icon = new Icon(icoPath);
                }
            }
            catch
            {
                // Ignore non-critical icon load error
            }

            _webView = new WebView2
            {
                Dock = DockStyle.Fill
            };
            Controls.Add(_webView);

            Load += OnFormLoad;
            FormClosing += OnFormClosing;
        }

        private async void OnFormLoad(object? sender, EventArgs e)
        {
            try
            {
                Directory.CreateDirectory(UserDataDir);
                await StartBackendServerIfNeededAsync();

                string profileDir = Path.Combine(UserDataDir, "webview2-profile");
                var env = await CoreWebView2Environment.CreateAsync(null, profileDir);
                await _webView.EnsureCoreWebView2Async(env);

                _webView.CoreWebView2.Settings.IsStatusBarEnabled = false;
                _webView.CoreWebView2.Settings.AreDefaultContextMenusEnabled = true;

                _webView.CoreWebView2.PermissionRequested += (_, args) =>
                {
                    if (args.PermissionKind == CoreWebView2PermissionKind.Microphone)
                    {
                        args.State = CoreWebView2PermissionState.Allow;
                    }
                };

                _webView.CoreWebView2.WebMessageReceived += OnWebMessageReceived;
                _webView.CoreWebView2.NewWindowRequested += OnNewWindowRequested;

                bool ready = await WaitForServerAsync(35);
                if (ready)
                {
                    _webView.CoreWebView2.Navigate($"http://127.0.0.1:{_serverPort}/");
                }
                else
                {
                    string fallbackHtml = Path.Combine(AppResourcesRoot, "index.html");
                    if (File.Exists(fallbackHtml))
                    {
                        _webView.CoreWebView2.Navigate(new Uri(fallbackHtml).AbsoluteUri);
                    }
                    else
                    {
                        MessageBox.Show(
                            $"本地转写服务启动超时，请确认端口 {_serverPort} 未被占用后重新打开。",
                            "智声纪要 Pro",
                            MessageBoxButtons.OK,
                            MessageBoxIcon.Warning
                        );
                    }
                }
            }
            catch (Exception ex)
            {
                MessageBox.Show(
                    $"初始化桌面窗口失败：{ex.Message}\n\n请确认系统已启用 Microsoft Edge WebView2 运行时。",
                    "智声纪要 Pro",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
            }
        }

        private async Task StartBackendServerIfNeededAsync()
        {
            if (await ProbeServerAsync(_serverPort)) return;

            if (!IsPortAvailable(_serverPort))
            {
                _serverPort = FindFreeLoopbackPort();
            }

            string? nodePath = ResolveNodeExecutable();
            if (nodePath == null)
            {
                MessageBox.Show(
                    "未找到内置 Node.js 运行环境，请重新下载完整安装包。",
                    "智声纪要 Pro",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                return;
            }

            string serverScript = Path.Combine(AppResourcesRoot, "server", "index.js");
            var psi = new ProcessStartInfo
            {
                FileName = nodePath,
                Arguments = $"\"{serverScript}\"",
                WorkingDirectory = AppResourcesRoot,
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = false,
                RedirectStandardError = false
            };

            psi.Environment["PORT"] = _serverPort.ToString();
            psi.Environment["APP_ROOT_DIR"] = AppResourcesRoot;
            psi.Environment["VOICE_MINUTES_DATA_DIR"] = UserDataDir;

            if (BundledRuntimeBinDir != null)
            {
                psi.Environment["BUNDLED_BIN_DIR"] = BundledRuntimeBinDir;
                string existingPath = Environment.GetEnvironmentVariable("PATH") ?? string.Empty;
                psi.Environment["PATH"] = $"{BundledRuntimeBinDir};{existingPath}";
            }

            _serverProcess = Process.Start(psi);
        }

        private string? ResolveNodeExecutable()
        {
            if (BundledRuntimeBinDir != null)
            {
                string bundledNode = Path.Combine(BundledRuntimeBinDir, "node.exe");
                if (File.Exists(bundledNode)) return bundledNode;
            }

            string progFilesNode = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
                "nodejs",
                "node.exe"
            );
            if (File.Exists(progFilesNode)) return progFilesNode;

            string? pathEnv = Environment.GetEnvironmentVariable("PATH");
            if (!string.IsNullOrEmpty(pathEnv))
            {
                foreach (string dir in pathEnv.Split(';'))
                {
                    if (string.IsNullOrWhiteSpace(dir)) continue;
                    string candidate = Path.Combine(dir.Trim(), "node.exe");
                    if (File.Exists(candidate)) return candidate;
                }
            }

            return null;
        }

        private static async Task<bool> ProbeServerAsync(int port)
        {
            try
            {
                using var client = new HttpClient { Timeout = TimeSpan.FromMilliseconds(500) };
                using var resp = await client.GetAsync($"http://127.0.0.1:{port}/api/config");
                if (!resp.IsSuccessStatusCode) return false;
                string body = await resp.Content.ReadAsStringAsync();
                return body.Contains("\"asrEngineMode\"", StringComparison.Ordinal);
            }
            catch
            {
                return false;
            }
        }

        private async Task<bool> WaitForServerAsync(int retries)
        {
            for (int i = 0; i < retries; i++)
            {
                if (await ProbeServerAsync(_serverPort)) return true;
                await Task.Delay(200);
            }
            return false;
        }

        private static bool IsPortAvailable(int port)
        {
            try
            {
                using var listener = new TcpListener(IPAddress.Loopback, port);
                listener.Start();
                listener.Stop();
                return true;
            }
            catch (SocketException)
            {
                return false;
            }
        }

        private static int FindFreeLoopbackPort()
        {
            using var listener = new TcpListener(IPAddress.Loopback, 0);
            listener.Start();
            int port = ((IPEndPoint)listener.LocalEndpoint).Port;
            listener.Stop();
            return port;
        }

        private static void OnNewWindowRequested(object? sender, CoreWebView2NewWindowRequestedEventArgs args)
        {
            args.Handled = true;
            try
            {
                if (Uri.TryCreate(args.Uri, UriKind.Absolute, out var uri))
                {
                    if (uri.Scheme.Equals("http", StringComparison.OrdinalIgnoreCase) ||
                        uri.Scheme.Equals("https", StringComparison.OrdinalIgnoreCase) ||
                        uri.Scheme.Equals("obsidian", StringComparison.OrdinalIgnoreCase))
                    {
                        Process.Start(new ProcessStartInfo
                        {
                            FileName = uri.AbsoluteUri,
                            UseShellExecute = true
                        });
                    }
                }
            }
            catch
            {
                // Ignore invalid or blocked external URIs
            }
        }

        private void OnWebMessageReceived(object? sender, CoreWebView2WebMessageReceivedEventArgs args)
        {
            try
            {
                using var doc = JsonDocument.Parse(args.WebMessageAsJson);
                if (!doc.RootElement.TryGetProperty("action", out var actionProp)) return;
                string? action = actionProp.GetString();

                if (action == "nativePickAudioFile")
                {
                    BeginInvoke(new Action(PickAudioFileDialog));
                }
                else if (action == "nativePickFolder")
                {
                    BeginInvoke(new Action(PickVaultFolderDialog));
                }
            }
            catch
            {
                // Ignore malformed messages
            }
        }

        private void PickAudioFileDialog()
        {
            using var dlg = new OpenFileDialog
            {
                Title = "选择要转写与生成纪要的音视频文件",
                Filter = "音视频文件|*.mp3;*.m4a;*.wav;*.aac;*.mp4;*.webm;*.mov|所有文件|*.*",
                Multiselect = false
            };

            if (dlg.ShowDialog(this) == DialogResult.OK)
            {
                string filePathJson = JsonSerializer.Serialize(dlg.FileName);
                string fileNameJson = JsonSerializer.Serialize(Path.GetFileName(dlg.FileName));
                _webView.CoreWebView2?.ExecuteScriptAsync(
                    $"window.__onNativeAudioFilePicked && window.__onNativeAudioFilePicked({filePathJson}, {fileNameJson});"
                );
            }
        }

        private void PickVaultFolderDialog()
        {
            using var dlg = new FolderBrowserDialog
            {
                Description = "选择 Obsidian 仓库文件夹",
                UseDescriptionForTitle = true,
                ShowNewFolderButton = true
            };

            if (dlg.ShowDialog(this) == DialogResult.OK && !string.IsNullOrWhiteSpace(dlg.SelectedPath))
            {
                string folderJson = JsonSerializer.Serialize(dlg.SelectedPath);
                _webView.CoreWebView2?.ExecuteScriptAsync(
                    $"window.__onNativeFolderPicked && window.__onNativeFolderPicked({folderJson});"
                );
            }
        }

        private void OnFormClosing(object? sender, FormClosingEventArgs e)
        {
            try
            {
                if (_serverProcess != null && !_serverProcess.HasExited)
                {
                    _serverProcess.Kill(true);
                }
            }
            catch
            {
                // Best-effort cleanup
            }
        }
    }
}
