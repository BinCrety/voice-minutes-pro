<div align="center">
  <img src="../../macos/AppIcon.iconset/icon_256x256.png" width="88" height="88" alt="Voice Minutes Pro icon" />
  <h1>Voice Minutes Pro (智声纪要 Pro)</h1>
  <p>Turn long meeting recordings into structured, clickable minutes with audio playback, synced directly to your local Obsidian vault.</p>
  <p>
    <a href="../../README.md">简体中文</a> ·
    <a href="./README.zh-TW.md">繁體中文</a> ·
    <strong>English</strong> ·
    <a href="./README.ja.md">日本語</a> ·
    <a href="./README.ko.md">한국어</a> ·
    <a href="./README.es.md">Español</a> ·
    <a href="./README.fr.md">Français</a>
  </p>
</div>

<p align="center">
  <img src="../screenshots/home.png" width="100%" alt="Voice Minutes Pro home workspace" />
</p>
<p align="center">
  <img src="../screenshots/minutes-detail.png" width="100%" alt="Structured minutes with clickable timestamps and verification sidebar" />
</p>

## Download (v1.1.0 standalone installers)

Both installers bundle Node.js, FFmpeg, and the offline `whisper.cpp` engine, so you can install and run the app without opening a terminal or setting up external tools. Grab the installer for your system from [GitHub Releases v1.1.0](https://github.com/BinCrety/voice-minutes-pro/releases/tag/v1.1.0):

- Windows 10 / 11 (64-bit): Download `VoiceMinutesPro-Setup-1.1.0-win64.exe` and double-click to install (native `.NET 8` + `WebView2` desktop shell).
- macOS (Apple Silicon M-series): Download `VoiceMinutesPro-1.1.0-macOS-arm64.dmg` and drag the app into Applications (native Swift `WKWebView` window).

## Why we built it

When handling hour-long recordings, many transcription tools summarize only the opening minutes, invent numbers when the audio gets noisy, or leave you with no fast way to check what was actually said. Voice Minutes Pro addresses those failure modes directly:

### Full-duration verification before summarizing
When you import a recording, the app reads the exact duration with `ffprobe` and splits the audio into 16kHz mono WAV chunks via `ffmpeg`. The summarization pipeline stays locked until 100% of the chunks finish transcribing, preventing partial summaries based on early segments alone.

### Local offline engine or your own cloud API, with zero guessing on unclear audio
Run transcription completely offline on your machine with `whisper.cpp`, or connect your own API key from Google Gemini, DeepSeek, SiliconFlow, Groq, or any OpenAI-compatible endpoint. Built-in post-processing cleans up Whisper tail-loop repetitions and homophone typos, while low-confidence names, companies, dates, amounts, percentages, and figures are explicitly marked as unclear or pending confirmation for manual review.

### Clickable timestamps tied to the built-in audio player
Every generated report follows a 10-section structure. Claims in the text carry `[MM:SS]` timestamp pills that jump the audio player straight to that sentence, alongside epistemic tags that separate confirmed statements from forecasts and unverified guesses.

### Direct local Obsidian vault sync
Export minutes straight into your local Obsidian vault as clean Markdown files complete with YAML frontmatter, Callouts, `mermaid` follow-up diagrams, and Obsidian Tasks checkboxes. Renaming `Speaker 1` or checking off an action item inside the app updates the Markdown note in place, and one click opens the note directly inside Obsidian.

## First-run setup

Open Settings in the top-right corner:

1. Pick your transcription mode: download a local Whisper GGML model in one click for offline use (`Large-v3-Turbo` is recommended on Apple Silicon Macs; `Small-Q5` works well on Windows CPUs), or enter a cloud speech/LLM API key.
2. Select your local Obsidian vault folder. Synced meeting notes are saved under your chosen subfolder (`01-Meetings` by default).

## Data and privacy

Original recordings, audio chunks, session JSON files, API keys (`config.json`), downloaded Whisper models, and custom dictionaries stay on your machine and are never routed through any third-party relay server:

- macOS standalone app: `~/Library/Application Support/VoiceMinutesPro`
- Windows standalone app: `%LOCALAPPDATA%\VoiceMinutesPro`
- Source mode: `data/` inside the repository root (ignored in `.gitignore`)

To fix recurring domain-specific homophones automatically, add a `custom-corrections.json` file inside your data directory:

```json
[
  {
    "from": "星云课记",
    "to": "星云科技",
    "category": "Company",
    "note": "Custom homophone replacement example"
  }
]
```

## Running and building from source

To run or modify the project from source, install Node.js 20+, `ffmpeg`, and `whisper-cpp` (`brew install node ffmpeg whisper-cpp` on macOS).

Start the local web workbench (serves at `http://127.0.0.1:8765` by default):

```bash
git clone https://github.com/BinCrety/voice-minutes-pro.git
cd voice-minutes-pro
npm start
```

Run the test suite:

```bash
npm test
```

Desktop packaging:
- macOS: Run `npm run build:dmg` to build the standalone `.app` bundle and `.dmg` disk image.
- Windows: Pushing to GitHub triggers [`.github/workflows/build-windows.yml`](../../.github/workflows/build-windows.yml) on `windows-latest`, which fetches the standalone win-x64 runtime, runs the test suite, and compiles the Inno Setup installer.

## License

Released under the [MIT License](../../LICENSE).
