<div align="center">
  <img src="../../macos/AppIcon.iconset/icon_256x256.png" width="88" height="88" alt="智声紀要 Pro アイコン" />
  <h1>智声紀要 Pro (Voice Minutes Pro)</h1>
  <p>長時間の会議録音を最後まで文字起こしし、クリックで該当箇所を聞き返せる議事録を作成してローカルの Obsidian 保管庫へ直接保存します。</p>
  <p>
    <a href="../../README.md">简体中文</a> ·
    <a href="./README.zh-TW.md">繁體中文</a> ·
    <a href="./README.en.md">English</a> ·
    <strong>日本語</strong> ·
    <a href="./README.ko.md">한국어</a> ·
    <a href="./README.es.md">Español</a> ·
    <a href="./README.fr.md">Français</a>
  </p>
</div>

<p align="center">
  <img src="../screenshots/home.png" width="100%" alt="智声紀要 Pro ホーム画面" />
</p>
<p align="center">
  <img src="../screenshots/minutes-detail.png" width="100%" alt="タイムスタンプ再生対応の議事録と確認サイドバー" />
</p>

## ダウンロード（v1.1.0 環境構築不要版）

インストーラーには Node.js、FFmpeg、オフライン音声認識エンジン `whisper.cpp` がすべて同梱されています。ターミナル操作や追加ランタイムの導入は不要です。[GitHub Releases v1.1.0](https://github.com/BinCrety/voice-minutes-pro/releases/tag/v1.1.0) からお使いの OS 向けファイルをダウンロードしてください：

- Windows 10 / 11（64 ビット）：`VoiceMinutesPro-Setup-1.1.0-win64.exe` をダウンロードしてダブルクリックでインストールします（`.NET 8` + `WebView2` ネイティブウィンドウ）。
- macOS（Apple Silicon M シリーズ）：`VoiceMinutesPro-1.1.0-macOS-arm64.dmg` を開き、「アプリケーション」フォルダへドラッグします（Swift `WKWebView` ネイティブウィンドウ）。

## このアプリの特徴

1〜2 時間の長い会議録音を扱う際、一般的なツールでは冒頭部分だけで要約されたり、聞き取りづらい数値が勝手に補完されたり、元の発言箇所を確認しづらかったりすることがあります。本アプリは以下の 4 点でこれを防ぎます：

### 録音全体の長さを確認してから議事録を生成
音声や動画を読み込むと、まず `ffprobe` で正確な総再生時間を取得し、`ffmpeg` で 16kHz モノラル音声に分割して順番に文字起こしします。全チャンクの文字起こしが 100% 完了するまで要約処理をブロックするため、前半だけを見て結論を出すことがありません。

### オフライン・クラウド両対応、不確かな箇所は推測せず明示
ローカルの `whisper.cpp` による完全オフライン処理と、ご自身の API キー（Google Gemini、DeepSeek、SiliconFlow、Groq、OpenAI 互換 API）を使ったクラウド処理の両方に対応しています。Whisper 特有の末尾ループ反復や同音異義語の誤変換を自動補正しつつ、信頼度の低い人名・企業名・日付・金額・比率は推測せず「聞き取り不明」「要確認」として残します。

### タイムスタンプをクリックして元の発言を即座に再生
生成される議事録は 10 章構成に整理されます。本文中の重要な結論には `[MM:SS]` のタイムスタンプが付き、クリックするだけで内蔵プレーヤーがその発言箇所へジャンプします。また、各発言を「明確な事実」「見通し・判断」「未確認の推測」の 3 種類に分類して表示します。

### ローカルの Obsidian 保管庫（Vault）へ直接保存
ワンクリックでローカルの Obsidian Vault に Markdown ファイルを出力し、YAML フロントマター、Callouts、`mermaid` フォローアップ図、タスクチェックリストを自動生成します。アプリ内で話者名を変更したりタスクを完了にしたりするとローカルのノートも更新され、そのまま Obsidian アプリで開けます。

## 初回セットアップ

画面右上の「設定」を開きます：

1. 文字起こし方式を選択：完全オフラインで使う場合は、モデル管理画面から Whisper モデルをダウンロードします（Apple Silicon Mac では `Large-v3-Turbo`、Windows の CPU 環境では軽量な `Small-Q5` を推奨）。高速処理を優先する場合はクラウド API キーを入力します。
2. ローカルの Obsidian Vault フォルダを選択：同期された議事録は指定したサブフォルダ（初期設定は `01-Meetings`）に保存されます。

## データ保存場所とプライバシー

元の音声ファイル、分割チャンク、会議データ、API キー設定（`config.json`）、ダウンロード済みモデル、カスタム辞書はすべてお使いの PC 内に保存され、外部の中継サーバーへ送信されることはありません：

- macOS スタンドアロン版：`~/Library/Application Support/VoiceMinutesPro`
- Windows スタンドアロン版：`%LOCALAPPDATA%\VoiceMinutesPro`
- ソースコード実行時：リポジトリ直下の `data/`（`.gitignore` により除外済み）

社内用語や固有名詞の誤変換を自動修正したい場合は、上記データフォルダに `custom-corrections.json` を作成して登録できます：

```json
[
  {
    "from": "星云课记",
    "to": "星云科技",
    "category": "会社名",
    "note": "同音異義語のカスタム補正例"
  }
]
```

## ソースコードからの実行・ビルド

開発環境で動かす場合は、Node.js 20 以上、`ffmpeg`、`whisper-cpp` を用意してください（macOS では `brew install node ffmpeg whisper-cpp` で導入可能）。

ローカルサーバーの起動（既定の URL は `http://127.0.0.1:8765`）：

```bash
git clone https://github.com/BinCrety/voice-minutes-pro.git
cd voice-minutes-pro
npm start
```

自動テストの実行：

```bash
npm test
```

デスクトップ版のパッケージ作成：
- macOS：`npm run build:dmg` を実行すると、ランタイム同梱の `.app` と `.dmg` が生成されます。
- Windows：GitHub へプッシュすると [`.github/workflows/build-windows.yml`](../../.github/workflows/build-windows.yml) が `windows-latest` 上でスタンドアロン用ランタイムを取得し、テスト実行後に Inno Setup インストーラーをビルドします。

## ライセンス

[MIT License](../../LICENSE) のもとで公開しています。
