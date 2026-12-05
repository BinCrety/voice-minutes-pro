<div align="center">
  <img src="../../macos/AppIcon.iconset/icon_256x256.png" width="88" height="88" alt="智聲紀要 Pro 圖示" />
  <h1>智聲紀要 Pro (Voice Minutes Pro)</h1>
  <p>將長篇會議錄音完整轉成可點擊回聽的結構化紀要，並直接寫入本機 Obsidian 筆記庫。</p>
  <p>
    <a href="../../README.md">简体中文</a> ·
    <strong>繁體中文</strong> ·
    <a href="./README.en.md">English</a> ·
    <a href="./README.ja.md">日本語</a> ·
    <a href="./README.ko.md">한국어</a> ·
    <a href="./README.es.md">Español</a> ·
    <a href="./README.fr.md">Français</a>
  </p>
</div>

<p align="center">
  <img src="../screenshots/home.png" width="100%" alt="智聲紀要 Pro 首頁工作台" />
</p>
<p align="center">
  <img src="../screenshots/minutes-detail.png" width="100%" alt="可點擊時間標籤回聽的結構化紀要與右側核對欄" />
</p>

## 下載安裝（v1.1.0 免環境設定版）

安裝檔已內建 Node.js、FFmpeg 與 `whisper.cpp` 離線語音引擎，無須開啟終端機或另行安裝執行環境。請前往 [GitHub Releases v1.1.0](https://github.com/BinCrety/voice-minutes-pro/releases/tag/v1.1.0) 下載對應系統版本：

- Windows 10 / 11（64 位元）：下載 `VoiceMinutesPro-Setup-1.1.0-win64.exe`，雙擊安裝即可執行（基於 `.NET 8` 與 `WebView2` 原生視窗）。
- macOS（Apple Silicon M 系列晶片）：下載 `VoiceMinutesPro-1.1.0-macOS-arm64.dmg`，開啟映像檔後拖入「應用程式」即可使用（基於 Swift `WKWebView` 原生視窗）。

## 解決哪些問題

處理一兩小時的長篇錄音時，一般轉寫工具常出現只摘錄前十幾分鐘、把聽不清楚的數字自行亂湊，或是產出紀要後無法對照原音的問題。智聲紀要 Pro 針對這幾個環節做了四項設計：

### 先鎖定完整音訊時長，再產生紀要
匯入音訊或影片後，系統會先透過 `ffprobe` 讀取精確總時長，再由 `ffmpeg` 切分為 16kHz 單聲道音訊逐段轉寫。必須等整段錄音全數轉寫完成，才允許進入紀要整理階段，避免只憑開頭片段就下結論。

### 離線與雲端雙模式，不確定的資訊絕不猜測
支援本機 `whisper.cpp` 完全離線轉寫，也可串接你自己的 Gemini、DeepSeek、SiliconFlow、Groq 或 OpenAI 相容 API。內建繁簡轉換、Whisper 結尾重複句清理與同音錯字修正；遇到信心度較低的人名、公司名、日期、金額、比例與點位時，會明確標註「聽不清」或「待確認」，方便人工二次核對。

### 點擊時間標籤直接回聽原音
產出的結構化紀要包含 10 個固定章節。內文中的每項關鍵結論皆附帶 `[MM:SS]` 時間標籤，點一下就能將內建播放器跳回當時的那句話，並依「明確陳述」「判斷預測」「未確認推測」區分發言性質。

### 直接寫入本機 Obsidian 保管庫
一鍵將紀要儲存為本機 Obsidian Vault 內的 Markdown 檔案，自動產生 YAML Frontmatter、Callouts 摺疊區塊、`mermaid` 追蹤流程圖與待辦清單。在軟體內替「發言人 1、發言人 2」改名或勾選待辦事項後，本機筆記也會同步更新，並可直接喚起 Obsidian 應用程式開啟該篇筆記。

## 首次使用設定

打開右上角的「設定」頁面：

1. 選擇語音轉寫方式：若要完全離線使用，可在模型面板一鍵下載 Whisper 模型（Mac 建議選 `Large-v3-Turbo`，Windows CPU 環境建議選輕量的 `Small-Q5`）；若追求速度，也可填入雲端語音與大型語言模型 API Key。
2. 選取你的本機 Obsidian Vault 資料夾路徑，同步後的會議筆記會自動存入指定子資料夾（預設為 `01-Meetings`）。

## 資料儲存與隱私

原始錄音檔、音訊切片、會議記錄、API 金鑰（`config.json`）、已下載的本機模型與自訂詞庫全部儲存在你的電腦本機，不會上傳至任何第三方伺服器：

- macOS 獨立版：`~/Library/Application Support/VoiceMinutesPro`
- Windows 獨立版：`%LOCALAPPDATA%\VoiceMinutesPro`
- 原始碼執行模式：專案根目錄下的 `data/`（已於 `.gitignore` 整目錄忽略）

若團隊內部有容易被聽錯的專有名詞，可在上述資料目錄新增 `custom-corrections.json` 自動修正同音詞：

```json
[
  {
    "from": "星云课记",
    "to": "星云科技",
    "category": "公司名",
    "note": "同音專有名詞修正範例"
  }
]
```

## 從原始碼執行與打包

若想在本機修改程式碼或自行打包，請先安裝 Node.js 20+、`ffmpeg` 與 `whisper-cpp`（macOS 可執行 `brew install node ffmpeg whisper-cpp`）。

啟動本機網頁工作台（預設網址 `http://127.0.0.1:8765`）：

```bash
git clone https://github.com/BinCrety/voice-minutes-pro.git
cd voice-minutes-pro
npm start
```

執行完整自動化測試：

```bash
npm test
```

桌面端打包：
- macOS：執行 `npm run build:dmg` 產生免環境 `.app` 與 `.dmg` 安裝映像檔。
- Windows：推送程式碼後，由 [`.github/workflows/build-windows.yml`](../../.github/workflows/build-windows.yml) 於 GitHub Actions `windows-latest` 環境自動下載獨立執行環境、跑完測試並編譯 Inno Setup 安裝檔。

## 開源授權

採用 [MIT License](../../LICENSE) 授權釋出。
