#!/bin/zsh
set -e

PROJECT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
APP_NAME="智声纪要 Pro.app"
APP_DIR="$PROJECT_DIR/$APP_NAME"
TMP_BUILD_APP="/tmp/$APP_NAME"
CONTENTS_DIR="$TMP_BUILD_APP/Contents"
MACOS_DIR="$CONTENTS_DIR/MacOS"
RESOURCES_DIR="$CONTENTS_DIR/Resources"

# 在 /tmp (非 iCloud 目录) 下纯净构建并完成 Apple Silicon 原生代码签名，彻底避开 iCloud Desktop 自动注入的 FinderInfo/fileprovider 扩展属性导致无法签名和无法打开
rm -rf "$TMP_BUILD_APP" "$APP_DIR"
mkdir -p "$MACOS_DIR" "$RESOURCES_DIR"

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

/usr/bin/swiftc "$PROJECT_DIR/macos/MacApp.swift" \
  -module-cache-path "/tmp/swift-module-cache" \
  -o "$MACOS_DIR/VoiceMinutesPro" \
  -framework Cocoa \
  -framework WebKit

chmod +x "$MACOS_DIR/VoiceMinutesPro"

# 在纯净的 /tmp 目录下完成 Apple Silicon Ad-hoc 代码签名
/usr/bin/xattr -cr "$TMP_BUILD_APP" 2>/dev/null || true
/usr/bin/codesign --force --deep --sign - "$TMP_BUILD_APP"

# 复制回项目目录，并立即清理 /tmp 临时构建副本，确保全盘只有项目目录下这唯一 1 个 App
cp -R "$TMP_BUILD_APP" "$APP_DIR"
rm -rf "$TMP_BUILD_APP" "$HOME/Applications/$APP_NAME" 2>/dev/null || true

# 刷新 macOS LaunchServices 缓存，防止 Finder 缓存旧的 bundle 状态报错“缺少可执行文件”
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f -R "$APP_DIR" 2>/dev/null || true

echo "✅ 已成功编译并签名唯一 Mac 原生客户端: $APP_DIR"
