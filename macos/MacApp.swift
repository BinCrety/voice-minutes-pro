import Cocoa
import WebKit

class AppDelegate: NSObject, NSApplicationDelegate, WKUIDelegate, WKNavigationDelegate, WKScriptMessageHandler {
    var window: NSWindow!
    var webView: WKWebView!
    var serverProcess: Process?
    let serverPort = 8765
    var projectRoot: String {
        Bundle.main.bundleURL.deletingLastPathComponent().path
    }

    var appResourcesRoot: String {
        if let resourcePath = Bundle.main.resourcePath {
            let bundledAppDir = "\(resourcePath)/app"
            if FileManager.default.fileExists(atPath: "\(bundledAppDir)/server/index.js") {
                return bundledAppDir
            }
        }
        return projectRoot
    }

    var bundledRuntimeBinDir: String? {
        guard let resourcePath = Bundle.main.resourcePath else { return nil }
        let binDir = "\(resourcePath)/runtime/bin"
        return FileManager.default.fileExists(atPath: binDir) ? binDir : nil
    }

    var userDataDir: String {
        if appResourcesRoot != projectRoot {
            let appSupport = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first!
            return appSupport.appendingPathComponent("VoiceMinutesPro").path
        }
        return "\(projectRoot)/data"
    }

    func migrateLegacyDataIfNeeded(to targetDir: String) {
        let fm = FileManager.default
        let legacyDir = "\(projectRoot)/data"
        guard fm.fileExists(atPath: legacyDir) else { return }

        let targetModelsDir = "\(targetDir)/models"
        try? fm.createDirectory(atPath: targetModelsDir, withIntermediateDirectories: true)

        let targetConfig = "\(targetDir)/config.json"
        let legacyConfig = "\(legacyDir)/config.json"
        if !fm.fileExists(atPath: targetConfig), fm.fileExists(atPath: legacyConfig) {
            try? fm.copyItem(atPath: legacyConfig, toPath: targetConfig)
        }

        let targetCorrections = "\(targetDir)/custom-corrections.json"
        let legacyCorrections = "\(legacyDir)/custom-corrections.json"
        if !fm.fileExists(atPath: targetCorrections), fm.fileExists(atPath: legacyCorrections) {
            try? fm.copyItem(atPath: legacyCorrections, toPath: targetCorrections)
        }

        for subDir in ["sessions", "recordings"] {
            let legacySub = "\(legacyDir)/\(subDir)"
            let targetSub = "\(targetDir)/\(subDir)"
            if fm.fileExists(atPath: legacySub), !fm.fileExists(atPath: targetSub) {
                try? fm.copyItem(atPath: legacySub, toPath: targetSub)
            }
        }

        let legacyModelsDir = "\(legacyDir)/models"
        if let modelFiles = try? fm.contentsOfDirectory(atPath: legacyModelsDir) {
            for file in modelFiles where file.hasSuffix(".bin") {
                let src = "\(legacyModelsDir)/\(file)"
                let dst = "\(targetModelsDir)/\(file)"
                if !fm.fileExists(atPath: dst) {
                    try? fm.createSymbolicLink(atPath: dst, withDestinationPath: src)
                }
            }
        }
    }

    func resolveNodeExecutable() -> String? {
        var candidates: [String] = []
        if let binDir = bundledRuntimeBinDir {
            candidates.append("\(binDir)/node")
        }
        candidates.append(contentsOf: ["/opt/homebrew/bin/node", "/usr/local/bin/node"])
        return candidates.first { FileManager.default.isExecutableFile(atPath: $0) }
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        // 单实例门禁：如果已经有另一个 智声纪要 Pro 实例在运行，直接唤醒已有窗口并退出多余副本，保证 Dock 里永远只有 1 个 App
        let bundleId = Bundle.main.bundleIdentifier ?? "com.hongbin.voiceminutespro"
        let runningApps = NSRunningApplication.runningApplications(withBundleIdentifier: bundleId)
        for app in runningApps where app.processIdentifier != ProcessInfo.processInfo.processIdentifier {
            app.activate(options: [.activateIgnoringOtherApps])
            NSApp.terminate(nil)
            return
        }

        startBackendServerIfNeeded()
        setupMenu()
        setupWindow()
        loadWorkspaceWithRetry(retries: 15)
    }

    func startBackendServerIfNeeded() {
        // 先检查 8765 端口是否已经有正常响应的后端服务，若未启动则由客户端自动拉起，避免阻塞主线程
        guard let url = URL(string: "http://127.0.0.1:\(serverPort)/api/config") else { return }
        let task = URLSession.shared.dataTask(with: url) { _, response, _ in
            if let httpResp = response as? HTTPURLResponse, httpResp.statusCode == 200 {
                return
            }
            DispatchQueue.main.async {
                self.spawnNodeProcess()
            }
        }
        task.resume()
    }

    func spawnNodeProcess() {
        guard let nodePath = resolveNodeExecutable() else {
            let alert = NSAlert()
            alert.alertStyle = .warning
            alert.messageText = "未找到 Node.js"
            alert.informativeText = "未找到 Node.js，请先安装：brew install node"
            alert.addButton(withTitle: "确定")
            alert.runModal()
            return
        }

        let dataDir = userDataDir
        migrateLegacyDataIfNeeded(to: dataDir)

        let proc = Process()
        proc.executableURL = URL(fileURLWithPath: nodePath)
        proc.arguments = ["\(appResourcesRoot)/server/index.js"]
        proc.currentDirectoryURL = URL(fileURLWithPath: appResourcesRoot)
        var env = ProcessInfo.processInfo.environment
        env["PORT"] = "\(serverPort)"
        env["APP_ROOT_DIR"] = appResourcesRoot
        env["VOICE_MINUTES_DATA_DIR"] = dataDir
        if let binDir = bundledRuntimeBinDir {
            env["BUNDLED_BIN_DIR"] = binDir
            env["PATH"] = "\(binDir):/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"
        } else {
            env["PATH"] = "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"
        }
        proc.environment = env

        do {
            try proc.run()
            self.serverProcess = proc
        } catch {
            print("Failed to launch node server: \(error)")
        }
    }

    func setupMenu() {
        let mainMenu = NSMenu()
        let appMenuItem = NSMenuItem()
        mainMenu.addItem(appMenuItem)

        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "关于 智声纪要 Pro", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        appMenu.addItem(NSMenuItem.separator())
        appMenu.addItem(withTitle: "重新加载工作台", action: #selector(reloadWebView), keyEquivalent: "r")
        appMenu.addItem(NSMenuItem.separator())
        appMenu.addItem(withTitle: "退出 智声纪要 Pro", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appMenuItem.submenu = appMenu

        let editMenuItem = NSMenuItem()
        mainMenu.addItem(editMenuItem)
        let editMenu = NSMenu(title: "编辑")
        editMenu.addItem(withTitle: "全选", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editMenu.addItem(withTitle: "复制", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        editMenu.addItem(withTitle: "粘贴", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        editMenuItem.submenu = editMenu

        let windowMenuItem = NSMenuItem()
        mainMenu.addItem(windowMenuItem)
        let windowMenu = NSMenu(title: "窗口")
        windowMenu.addItem(withTitle: "关闭当前窗口", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        windowMenu.addItem(withTitle: "最小化", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        windowMenu.addItem(NSMenuItem.separator())
        windowMenu.addItem(withTitle: "关闭所有多余窗口并整理", action: #selector(closeExtraWindows), keyEquivalent: "W")
        windowMenuItem.submenu = windowMenu
        NSApp.windowsMenu = windowMenu

        NSApp.mainMenu = mainMenu
    }

    @objc func closeExtraWindows() {
        for win in NSApp.windows where win != self.window {
            win.close()
        }
        self.window.makeKeyAndOrderFront(nil)
    }

    func setupWindow() {
        let screenRect = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        let width: CGFloat = min(1440, screenRect.width * 0.92)
        let height: CGFloat = min(900, screenRect.height * 0.90)
        let rect = NSRect(
            x: screenRect.origin.x + (screenRect.width - width) / 2,
            y: screenRect.origin.y + (screenRect.height - height) / 2,
            width: width,
            height: height
        )

        window = NSWindow(
            contentRect: rect,
            styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
            backing: .buffered,
            defer: false
        )
        window.title = "智声纪要 Pro"
        window.titlebarAppearsTransparent = true
        window.titleVisibility = .hidden
        window.isMovableByWindowBackground = false
        window.backgroundColor = NSColor.windowBackgroundColor
        window.minSize = NSSize(width: 1024, height: 680)

        let config = WKWebViewConfiguration()
        config.preferences.setValue(true, forKey: "allowFileAccessFromFileURLs")
        let macStyleScript = WKUserScript(
            source: "document.documentElement.classList.add('is-mac-app');",
            injectionTime: .atDocumentStart,
            forMainFrameOnly: true
        )
        config.userContentController.addUserScript(macStyleScript)
        config.userContentController.add(self, name: "nativePickAudioFile")
        config.userContentController.add(self, name: "nativePickFolder")
        config.userContentController.add(self, name: "nativeDragWindow")
        webView = WKWebView(frame: window.contentView!.bounds, configuration: config)
        webView.autoresizingMask = [.width, .height]
        webView.uiDelegate = self
        webView.navigationDelegate = self

        window.contentView?.addSubview(webView)
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    @objc func reloadWebView() {
        if let url = URL(string: "http://127.0.0.1:\(serverPort)") {
            webView.load(URLRequest(url: url))
        }
    }

    func loadWorkspaceWithRetry(retries: Int) {
        guard let url = URL(string: "http://127.0.0.1:\(serverPort)") else { return }
        let task = URLSession.shared.dataTask(with: url) { _, response, error in
            if let httpResp = response as? HTTPURLResponse, httpResp.statusCode == 200 {
                DispatchQueue.main.async {
                    self.webView.load(URLRequest(url: url))
                }
            } else if retries > 0 {
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) {
                    self.loadWorkspaceWithRetry(retries: retries - 1)
                }
            } else {
                // 兜底直接加载本地 index.html
                DispatchQueue.main.async {
                    let localUrl = URL(fileURLWithPath: "\(self.appResourcesRoot)/index.html")
                    self.webView.loadFileURL(localUrl, allowingReadAccessTo: URL(fileURLWithPath: self.appResourcesRoot))
                }
            }
        }
        task.resume()
    }

    // macOS 原生大文件零内存拷贝选择器：直接把本地音频绝对路径传给后端 FFprobe/FFmpeg，哪怕 2 小时音频也 0.01 秒响应不卡界面
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        if message.name == "nativePickAudioFile" {
            let panel = NSOpenPanel()
            panel.canChooseFiles = true
            panel.canChooseDirectories = false
            panel.allowsMultipleSelection = false
            panel.title = "选择要转写与生成纪要的长音频/视频文件 (.mp3 / .m4a / .wav / .mp4)"
            if panel.runModal() == .OK, let url = panel.url {
                let filePath = url.path
                let fileName = url.lastPathComponent
                let escapedPath = filePath.replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "\"", with: "\\\"")
                let escapedName = fileName.replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "\"", with: "\\\"")
                let js = "window.__onNativeAudioFilePicked && window.__onNativeAudioFilePicked(\"\(escapedPath)\", \"\(escapedName)\");"
                webView.evaluateJavaScript(js, completionHandler: nil)
            }
        } else if message.name == "nativePickFolder" {
            let panel = NSOpenPanel()
            panel.canChooseFiles = false
            panel.canChooseDirectories = true
            panel.allowsMultipleSelection = false
            panel.title = "选择 Obsidian 仓库文件夹"
            if panel.runModal() == .OK, let url = panel.url {
                let folderPath = url.path
                let escapedPath = folderPath.replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "\"", with: "\\\"")
                let js = "window.__onNativeFolderPicked && window.__onNativeFolderPicked(\"\(escapedPath)\");"
                webView.evaluateJavaScript(js, completionHandler: nil)
            }
        } else if message.name == "nativeDragWindow" {
            if let event = NSApp.currentEvent {
                window.performDrag(with: event)
            }
        }
    }

    // 支持网页内 <input type="file"> 弹出 macOS 原生文件选择窗口：
    // 关键修复：当用户在长音频工作台里通过 <input type="file"> 选了 1~2 小时的大音频文件时，
    // 直接劫持并使用其本地磁盘绝对路径走 window.__onNativeAudioFilePicked，彻底避免 WebView 把几百 MB 文件读进浏览器内存导致没反应！
    func webView(
        _ webView: WKWebView,
        runOpenPanelWith parameters: WKOpenPanelParameters,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping ([URL]?) -> Void
    ) {
        let panel = NSOpenPanel()
        panel.canChooseFiles = true
        panel.canChooseDirectories = false
        panel.allowsMultipleSelection = false
        panel.title = "选择要转写与生成纪要的会议/播客音视频文件 (.mp3 / .m4a / .wav / .mp4)"
        if panel.runModal() == .OK, let url = panel.url {
            completionHandler(nil) // 不把几百兆文件塞进浏览器 DOM input，改走原生路径直传
            let filePath = url.path
            let fileName = url.lastPathComponent
            let escapedPath = filePath.replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "\"", with: "\\\"")
            let escapedName = fileName.replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "\"", with: "\\\"")
            let js = "window.__onNativeAudioFilePicked && window.__onNativeAudioFilePicked(\"\(escapedPath)\", \"\(escapedName)\");"
            webView.evaluateJavaScript(js, completionHandler: nil)
        } else {
            completionHandler(nil)
        }
    }

    // 支持网页内 window.prompt (用于发言人一键改名)
    func webView(
        _ webView: WKWebView,
        runJavaScriptTextInputPanelWithPrompt prompt: String,
        defaultText: String?,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping (String?) -> Void
    ) {
        let alert = NSAlert()
        alert.messageText = "发言人全局重命名"
        alert.informativeText = prompt
        alert.addButton(withTitle: "确认更新")
        alert.addButton(withTitle: "取消")

        let input = NSTextField(frame: NSRect(x: 0, y: 0, width: 280, height: 24))
        input.stringValue = defaultText ?? ""
        alert.accessoryView = input

        let response = alert.runModal()
        if response == .alertFirstButtonReturn {
            completionHandler(input.stringValue)
        } else {
            completionHandler(nil)
        }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        return true
    }

    func applicationWillTerminate(_ notification: Notification) {
        if let proc = serverProcess, proc.isRunning {
            proc.terminate()
        }
    }
}

let app = NSApplication.shared
app.setActivationPolicy(.regular)
let delegate = AppDelegate()
app.delegate = delegate
app.run()
