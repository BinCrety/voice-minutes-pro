<div align="center">
  <img src="../../macos/AppIcon.iconset/icon_256x256.png" width="88" height="88" alt="Voice Minutes Pro 아이콘" />
  <h1>지성기요 Pro (Voice Minutes Pro)</h1>
  <p>긴 회의 녹음을 끝까지 전사하고, 타임스탬프를 눌러 원음을 바로 다시 들을 수 있는 구조화된 회의록을 만들어 로컬 Obsidian 보관함에 직접 저장합니다.</p>
  <p>
    <a href="../../README.md">简体中文</a> ·
    <a href="./README.zh-TW.md">繁體中文</a> ·
    <a href="./README.en.md">English</a> ·
    <a href="./README.ja.md">日本語</a> ·
    <strong>한국어</strong> ·
    <a href="./README.es.md">Español</a> ·
    <a href="./README.fr.md">Français</a>
  </p>
</div>

<p align="center">
  <img src="../screenshots/home.png" width="100%" alt="Voice Minutes Pro 홈 작업 화면" />
</p>
<p align="center">
  <img src="../screenshots/minutes-detail.png" width="100%" alt="클릭하여 원음을 재생할 수 있는 회의록 및 우측 검토 패널" />
</p>

## 다운로드 및 설치 (v1.1.0 단독 실행 버전)

설치 파일에 Node.js, FFmpeg, 오프라인 음성 인식 엔진 `whisper.cpp`가 모두 내장되어 있어 터미널 명령어나 별도 런타임 설치 없이 바로 사용할 수 있습니다. [GitHub Releases v1.1.0](https://github.com/BinCrety/voice-minutes-pro/releases/tag/v1.1.0)에서 운영체제에 맞는 파일을 내려받으세요:

- Windows 10 / 11 (64비트): `VoiceMinutesPro-Setup-1.1.0-win64.exe` 파일을 내려받아 실행하면 설치됩니다 (`.NET 8` + `WebView2` 네이티브 창).
- macOS (Apple Silicon M 시리즈): `VoiceMinutesPro-1.1.0-macOS-arm64.dmg` 파일을 열고 앱을「응용 프로그램」폴더로 끌어다 놓습니다 (Swift `WKWebView` 네이티브 창).

## 주요 특징

1~2시간 분량의 긴 녹음을 처리할 때 앞부분만 요약하거나, 잘 들리지 않는 숫자를 임의로 지어내거나, 요약문이 실제 발언과 맞는지 다시 확인하기 어려운 문제를 해결하기 위해 네 가지 원칙으로 설계했습니다:

### 전체 녹음 길이를 먼저 확인한 뒤 회의록 생성
오디오나 비디오 파일을 불러오면 먼저 `ffprobe`로 정확한 전체 길이를 확인하고, `ffmpeg`로 16kHz 모노 구간으로 나누어 순서대로 전사합니다. 전체 구간의 전사가 100% 끝나야만 요약 단계로 넘어갈 수 있어 초반 내용만으로 성급하게 요약하는 일을 막습니다.

### 로컬 오프라인 및 클라우드 겸용, 불확실한 내용은 추측 금지
내 PC의 `whisper.cpp`로 완전 오프라인 전사를 실행하거나 Google Gemini, DeepSeek, SiliconFlow, Groq, OpenAI 호환 API 키를 연결해 사용할 수 있습니다. Whisper 특유의 끝부분 반복 문장 제거와 동음이의어 오타 교정을 지원하며, 인명·회사명·날짜·금액·비율 등 신뢰도가 낮은 구간은 임의로 추측하지 않고 확인 필요 항목으로 명확히 표시합니다.

### 타임스탬프 클릭으로 해당 발언 즉시 다시 듣기
생성된 회의록은 10개 표준 섹션으로 구성됩니다. 본문 속 핵심 결론마다 `[MM:SS]` 시간 태그가 붙어 있어 클릭 한 번으로 내장 오디오 플레이어가 해당 발언 시점으로 이동하며, 발언 성격을「명확한 진술」「판단 및 전망」「미확인 추측」세 가지로 구분해 보여줍니다.

### 로컬 Obsidian 보관함(Vault) 직접 동기화
버튼 한 번으로 로컬 Obsidian 보관함에 YAML 프론트매터, Callouts, `mermaid` 후속 일정표, 할 일 체크리스트가 포함된 Markdown 노트를 생성합니다. 앱에서「화자 1, 화자 2」의 이름을 바꾸거나 할 일을 체크하면 로컬 노트 파일도 함께 갱신되며, Obsidian 앱을 바로 호출해 해당 노트를 열 수 있습니다.

## 첫 실행 설정

오른쪽 상단의「설정」화면을 엽니다:

1. 음성 전사 방식 선택: 완전 오프라인으로 쓰려면 모델 관리 탭에서 Whisper 모델을 내려받습니다 (Apple Silicon Mac은 `Large-v3-Turbo`, Windows CPU 환경은 가벼운 `Small-Q5` 권장). 빠른 처리가 필요하면 클라우드 API 키를 입력합니다.
2. 로컬 Obsidian 보관함 폴더 지정: 동기화된 회의록은 지정한 하위 폴더(기본값 `01-Meetings`)에 자동 저장됩니다.

## 데이터 저장 위치 및 개인정보 보호

원본 녹음 파일, 분할 오디오 조각, 회의 기록, API 키 설정(`config.json`), 내려받은 모델 및 사용자 사전은 모두 사용자 PC 로컬에만 저장되며 외부 중계 서버로 전송되지 않습니다:

- macOS 단독 실행 앱: `~/Library/Application Support/VoiceMinutesPro`
- Windows 단독 실행 앱: `%LOCALAPPDATA%\VoiceMinutesPro`
- 소스 코드 실행 모드: 저장소 루트의 `data/` 폴더 (`.gitignore`에 의해 제외됨)

자주 틀리는 사내 용어나 고유명사가 있다면 위 데이터 폴더에 `custom-corrections.json` 파일을 만들어 자동 교정 규칙을 추가할 수 있습니다:

```json
[
  {
    "from": "星云课记",
    "to": "星云科技",
    "category": "회사명",
    "note": "동음이의어 고유명사 교정 예시"
  }
]
```

## 소스 코드로 실행 및 빌드

직접 코드를 수정하거나 빌드하려면 Node.js 20 이상, `ffmpeg`, `whisper-cpp`를 먼저 설치하세요 (macOS는 `brew install node ffmpeg whisper-cpp` 실행).

로컬 웹 워크벤치 시작 (기본 주소 `http://127.0.0.1:8765`):

```bash
git clone https://github.com/BinCrety/voice-minutes-pro.git
cd voice-minutes-pro
npm start
```

전체 자동화 테스트 실행:

```bash
npm test
```

데스크톱 앱 패키징:
- macOS: `npm run build:dmg` 명령으로 런타임이 내장된 `.app` 및 `.dmg` 이미지를 생성합니다.
- Windows: 코드를 푸시하면 [`.github/workflows/build-windows.yml`](../../.github/workflows/build-windows.yml) 워크플로가 `windows-latest` 환경에서 단독 실행 런타임을 내려받고 테스트를 통과한 뒤 Inno Setup 설치 파일을 빌드합니다.

## 라이선스

[MIT License](../../LICENSE)에 따라 배포됩니다.
