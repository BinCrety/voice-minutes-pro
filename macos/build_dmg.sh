#!/bin/zsh
set -e

PROJECT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
APP_NAME="智声纪要 Pro.app"
TMP_BUILD_APP="/tmp/$APP_NAME"
STAGE_DIR="/tmp/voice-minutes-dmg-stage"
DIST_DIR="$PROJECT_DIR/dist"
VERSION="1.1.0"
DMG_NAME="智声纪要 Pro-${VERSION}-arm64.dmg"
DMG_PATH="$DIST_DIR/$DMG_NAME"
TMP_DMG="/tmp/$DMG_NAME"

# 1. 构建纯净独立版 .app 并保留 /tmp 副本（避开 iCloud Desktop 扩展属性污染签名）
KEEP_TMP_APP_FOR_DMG=1 "$PROJECT_DIR/macos/build_app.sh"

# 2. 组装标准 macOS 拖拽安装镜像目录
rm -rf "$STAGE_DIR" "$TMP_DMG"
mkdir -p "$STAGE_DIR" "$DIST_DIR"

cp -R "$TMP_BUILD_APP" "$STAGE_DIR/$APP_NAME"
ln -s /Applications "$STAGE_DIR/Applications"

cat > "$STAGE_DIR/安装与首次打开说明.txt" <<'EOF'
智声纪要 Pro (Apple Silicon M 系列独立免环境版)
================================================

【安装步骤】
1. 将左侧「智声纪要 Pro」图标拖入右侧「Applications（应用程序）」文件夹。
2. 首次打开时，如 macOS 提示“无法验证开发者”：
   - 打开「系统设置」→「隐私与安全性」→ 往下滑点击「仍要打开」即可正常使用。

【离线语音模型说明】
- 安装包已内置 Node.js、FFmpeg 与 Whisper 本地推理引擎（含 M 系列 GPU 加速），无需安装任何命令行工具。
- 首次使用离线转写时，在软件右上角进入「设置」→ 点击下载一个本地语音模型权重（如 Small-Q5 190MB 或 Large-v3-Turbo 1.5GB），或直接填入云端 API Key 即可开始。
- 个人数据与配置保存在：~/Library/Application Support/VoiceMinutesPro/
EOF

# 3. 再次在 /tmp 清理 xattr 并验证签名
/usr/bin/xattr -cr "$STAGE_DIR/$APP_NAME" 2>/dev/null || true
/usr/bin/codesign --verify --deep --strict "$STAGE_DIR/$APP_NAME"

# 4. 生成高压缩率只读 UDZO DMG 安装镜像
/usr/bin/hdiutil create \
  -volname "智声纪要 Pro" \
  -srcfolder "$STAGE_DIR" \
  -ov \
  -format UDZO \
  -imagekey zlib-level=9 \
  "$TMP_DMG"

/usr/bin/codesign --force --sign - "$TMP_DMG" 2>/dev/null || true
/usr/bin/hdiutil verify "$TMP_DMG"

mv -f "$TMP_DMG" "$DMG_PATH"
rm -rf "$STAGE_DIR" "$TMP_BUILD_APP"

DMG_SIZE=$(du -sh "$DMG_PATH" | awk '{print $1}')
echo "✅ 已生成独立免环境 DMG 安装包 ($DMG_SIZE): $DMG_PATH"
