<div align="center">
  <img src="../../macos/AppIcon.iconset/icon_256x256.png" width="88" height="88" alt="Icono de Voice Minutes Pro" />
  <h1>Voice Minutes Pro (智声纪要 Pro)</h1>
  <p>Transcribe grabaciones largas de principio a fin, genera actas estructuradas con marcas de tiempo interactivas y guárdalas directamente en tu bóveda local de Obsidian.</p>
  <p>
    <a href="../../README.md">简体中文</a> ·
    <a href="./README.zh-TW.md">繁體中文</a> ·
    <a href="./README.en.md">English</a> ·
    <a href="./README.ja.md">日本語</a> ·
    <a href="./README.ko.md">한국어</a> ·
    <strong>Español</strong> ·
    <a href="./README.fr.md">Français</a>
  </p>
</div>

<p align="center">
  <img src="../screenshots/home.png" width="100%" alt="Pantalla principal de Voice Minutes Pro" />
</p>
<p align="center">
  <img src="../screenshots/minutes-detail.png" width="100%" alt="Actas estructuradas con marcas de tiempo reproducibles y panel lateral de revisión" />
</p>

## Descarga e instalación (v1.1.0 sin dependencias externas)

Los instaladores ya incluyen Node.js, FFmpeg y el motor de reconocimiento de voz sin conexión `whisper.cpp`, por lo que no necesitas abrir la terminal ni instalar paquetes adicionales. Descarga la versión para tu sistema desde [GitHub Releases v1.1.0](https://github.com/BinCrety/voice-minutes-pro/releases/tag/v1.1.0):

- Windows 10 / 11 (64 bits): Descarga `VoiceMinutesPro-Setup-1.1.0-win64.exe` y haz doble clic para instalar (ventana nativa con `.NET 8` y `WebView2`).
- macOS (chips Apple Silicon serie M): Descarga `VoiceMinutesPro-1.1.0-macOS-arm64.dmg` y arrastra la aplicación a la carpeta Aplicaciones (ventana nativa Swift `WKWebView`).

## Qué resuelve

Al trabajar con reuniones de una o dos horas, muchas herramientas resumen solo los primeros minutos, inventan cifras cuando el audio pierde claridad o impiden comprobar rápido qué se dijo exactamente. Voice Minutes Pro aborda estos problemas en cuatro pasos:

### Verificación de la duración completa antes de resumir
Al importar un archivo de audio o vídeo, la aplicación comprueba primero su duración exacta con `ffprobe` y lo divide en fragmentos WAV mono a 16 kHz mediante `ffmpeg`. La generación del acta permanece bloqueada hasta que se transcribe el 100 % de la grabación, evitando resúmenes incompletos basados únicamente en el inicio.

### Modo local sin conexión o con tu propia API en la nube, sin inventar datos dudosos
Puedes transcribir localmente en tu equipo con `whisper.cpp` o conectar tu propia clave API de Google Gemini, DeepSeek, SiliconFlow, Groq o cualquier servicio compatible con OpenAI. El posprocesamiento limpia las repeticiones finales típicas de Whisper y corrige errores fonéticos frecuentes; cuando aparecen nombres, empresas, fechas, importes o porcentajes con baja confianza, los marca como dudosos o pendientes de revisión en lugar de adivinarlos.

### Marcas de tiempo clicables conectadas al reproductor integrado
Cada acta sigue una estructura fija de 10 secciones. Las conclusiones incluyen etiquetas `[MM:SS]` que llevan el reproductor directamente a esa frase exacta, además de clasificar cada intervención en afirmación confirmada, previsión o suposición no verificada.

### Escritura directa en tu bóveda local de Obsidian
Guarda el acta con un clic como archivo Markdown dentro de tu bóveda local de Obsidian, generando automáticamente metadatos YAML, bloques Callout, diagramas `mermaid` de seguimiento y listas de tareas. Si cambias el nombre de un hablante o marcas una tarea en la aplicación, la nota local se actualiza al instante y puedes abrirla directamente en Obsidian.

## Configuración inicial

Abre Ajustes en la esquina superior derecha:

1. Elige el modo de transcripción: descarga un modelo Whisper local con un clic para trabajar sin conexión (se recomienda `Large-v3-Turbo` en Mac con Apple Silicon y `Small-Q5` en equipos Windows por CPU), o introduce tu clave API en la nube.
2. Selecciona la carpeta de tu bóveda local de Obsidian. Las notas sincronizadas se guardarán en la subcarpeta indicada (`01-Meetings` por defecto).

## Datos y privacidad

Las grabaciones originales, los fragmentos temporales, el historial de sesiones, las claves API (`config.json`), los modelos descargados y los diccionarios personalizados se guardan exclusivamente en tu ordenador y no pasan por servidores intermediarios:

- Aplicación independiente en macOS: `~/Library/Application Support/VoiceMinutesPro`
- Aplicación independiente en Windows: `%LOCALAPPDATA%\VoiceMinutesPro`
- Ejecución desde el código fuente: carpeta `data/` en la raíz del proyecto (excluida en `.gitignore`)

Para corregir automáticamente nombres propios o términos internos que suelen transcribirse mal, crea un archivo `custom-corrections.json` dentro de tu carpeta de datos:

```json
[
  {
    "from": "星云课记",
    "to": "星云科技",
    "category": "Empresa",
    "note": "Ejemplo de corrección fonética personalizada"
  }
]
```

## Ejecución y compilación desde el código fuente

Para ejecutar o modificar el proyecto desde el código fuente, instala Node.js 20+, `ffmpeg` y `whisper-cpp` (`brew install node ffmpeg whisper-cpp` en macOS).

Inicia el entorno web local (disponible por defecto en `http://127.0.0.1:8765`):

```bash
git clone https://github.com/BinCrety/voice-minutes-pro.git
cd voice-minutes-pro
npm start
```

Ejecuta las pruebas automatizadas:

```bash
npm test
```

Empaquetado de escritorio:
- macOS: Ejecuta `npm run build:dmg` para generar el paquete `.app` autónomo y la imagen `.dmg`.
- Windows: Al subir cambios a GitHub, el flujo [`.github/workflows/build-windows.yml`](../../.github/workflows/build-windows.yml) descarga en `windows-latest` el entorno win-x64 independiente, ejecuta las pruebas y compila el instalador con Inno Setup.

## Licencia

Distribuido bajo la licencia [MIT License](../../LICENSE).
