#!/bin/zsh
set -e

PROJECT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
APP_NAME="智声纪要 Pro.app"
APP_DIR="$PROJECT_DIR/$APP_NAME"
TMP_BUILD_APP="/tmp/$APP_NAME"
CONTENTS_DIR="$TMP_BUILD_APP/Contents"
MACOS_DIR="$CONTENTS_DIR/MacOS"
RESOURCES_DIR="$CONTENTS_DIR/Resources"
BUNDLE_APP_DIR="$RESOURCES_DIR/app"
BUNDLE_RUNTIME_DIR="$RESOURCES_DIR/runtime"

# 在 /tmp (非 iCloud 目录) 下纯净构建并完成 Apple Silicon 原生代码签名，彻底避开 iCloud Desktop 自动注入的 FinderInfo/fileprovider 扩展属性导致无法签名和无法打开
rm -rf "$TMP_BUILD_APP" "$APP_DIR"
mkdir -p "$MACOS_DIR" "$RESOURCES_DIR" "$BUNDLE_APP_DIR"

# 1. 编译生成高清 macOS 应用图标 AppIcon.icns
/usr/bin/swiftc "$PROJECT_DIR/macos/generate_icon.swift" \
  -module-cache-path "/tmp/swift-module-cache" \
  -o "/tmp/generate_icon_bin" \
  -framework Cocoa \
  -framework ImageIO
/tmp/generate_icon_bin "$RESOURCES_DIR/AppIcon.icns" "$RESOURCES_DIR/AppIcon.png"

cat > "$CONTENTS_DIR/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key>
  <string>智声纪要 Pro</string>
  <key>CFBundleDisplayName</key>
  <string>智声纪要 Pro</string>
  <key>CFBundleIdentifier</key>
  <string>com.hongbin.voiceminutespro</string>
  <key>CFBundleVersion</key>
  <string>1.1.0</string>
  <key>CFBundleShortVersionString</key>
  <string>1.1.0</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleExecutable</key>
  <string>VoiceMinutesPro</string>
  <key>CFBundleIconFile</key>
  <string>AppIcon</string>
  <key>LSMinimumSystemVersion</key>
  <string>13.0</string>
  <key>NSHighResolutionCapable</key>
  <true/>
  <key>NSMicrophoneUsageDescription</key>
  <string>智声纪要 Pro 需要麦克风权限以进行会议与播客防丢长录音。</string>
  <key>NSAppTransportSecurity</key>
  <dict>
    <key>NSAllowsArbitraryLoads</key>
    <true/>
  </dict>
</dict>
</plist>
EOF

# 2. 内嵌完整前端页面与 Node 后端代码 (实现脱离项目目录独立运行)
cp "$PROJECT_DIR/index.html" "$BUNDLE_APP_DIR/"
cp "$PROJECT_DIR/package.json" "$BUNDLE_APP_DIR/"
cp -R "$PROJECT_DIR/src" "$BUNDLE_APP_DIR/src"
cp -R "$PROJECT_DIR/server" "$BUNDLE_APP_DIR/server"

# 3. 内嵌独立 arm64 运行环境 (Node.js + FFmpeg/FFprobe + Whisper Metal/CPU + 全部动态库)
if [ "${SKIP_BUNDLE_RUNTIME:-0}" != "1" ]; then
  /usr/bin/python3 "$PROJECT_DIR/macos/bundle_runtime.py" "$BUNDLE_RUNTIME_DIR"
fi

# 4. 编译原生 macOS WKWebView 壳
/usr/bin/swiftc "$PROJECT_DIR/macos/MacApp.swift" \
  -module-cache-path "/tmp/swift-module-cache" \
  -o "$MACOS_DIR/VoiceMinutesPro" \
  -framework Cocoa \
  -framework WebKit

chmod +x "$MACOS_DIR/VoiceMinutesPro"

# 5. 在纯净的 /tmp 目录下完成 Apple Silicon Ad-hoc 深度代码签名
/usr/bin/xattr -cr "$TMP_BUILD_APP" 2>/dev/null || true
/usr/bin/codesign --force --deep --sign - "$TMP_BUILD_APP"

# 如果外部请求保留 /tmp 副本供 DMG 打包使用，保留它；否则复制回项目目录后清理
cp -R "$TMP_BUILD_APP" "$APP_DIR"
if [ "${KEEP_TMP_APP_FOR_DMG:-0}" != "1" ]; then
  rm -rf "$TMP_BUILD_APP" "$HOME/Applications/$APP_NAME" 2>/dev/null || true
fi

# 刷新 macOS LaunchServices 缓存，防止 Finder 缓存旧的 bundle 状态报错“缺少可执行文件”
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f -R "$APP_DIR" 2>/dev/null || true

echo "✅ 已成功编译并签名独立 Mac 客户端: $APP_DIR"
