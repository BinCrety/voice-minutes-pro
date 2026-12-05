<div align="center">
  <img src="../../macos/AppIcon.iconset/icon_256x256.png" width="88" height="88" alt="Icône Voice Minutes Pro" />
  <h1>Voice Minutes Pro (智声纪要 Pro)</h1>
  <p>Transcrivez intégralement vos longs enregistrements de réunion, générez des comptes rendus structurés avec écoute directe par horodatage et enregistrez-les dans votre coffre Obsidian local.</p>
  <p>
    <a href="../../README.md">简体中文</a> ·
    <a href="./README.zh-TW.md">繁體中文</a> ·
    <a href="./README.en.md">English</a> ·
    <a href="./README.ja.md">日本語</a> ·
    <a href="./README.ko.md">한국어</a> ·
    <a href="./README.es.md">Español</a> ·
    <strong>Français</strong>
  </p>
</div>

<p align="center">
  <img src="../screenshots/home.png" width="100%" alt="Écran d'accueil de Voice Minutes Pro" />
</p>
<p align="center">
  <img src="../screenshots/minutes-detail.png" width="100%" alt="Compte rendu structuré avec horodatages cliquables et panneau de vérification" />
</p>

## Téléchargement (v1.1.0 prêt à l'emploi)

Les installateurs intègrent Node.js, FFmpeg et le moteur hors ligne `whisper.cpp`. Aucune commande dans le terminal ni installation de dépendances supplémentaires n'est requise. Rendez-vous sur [GitHub Releases v1.1.0](https://github.com/BinCrety/voice-minutes-pro/releases/tag/v1.1.0) pour télécharger la version adaptée à votre système :

- Windows 10 / 11 (64 bits) : Téléchargez `VoiceMinutesPro-Setup-1.1.0-win64.exe` et double-cliquez pour installer l'application (fenêtre native `.NET 8` + `WebView2`).
- macOS (puces Apple Silicon série M) : Téléchargez `VoiceMinutesPro-1.1.0-macOS-arm64.dmg` et glissez l'application dans le dossier Applications (fenêtre native Swift `WKWebView`).

## Ce que fait l'application

Sur des réunions d'une à deux heures, beaucoup d'outils ne résument que le début de l'enregistrement, inventent des chiffres lorsque le son est brouillé ou ne permettent pas de réécouter rapidement le passage d'origine. Voice Minutes Pro répond à ces limites sur quatre points :

### Vérification de la durée totale avant toute synthèse
À l'importation d'un fichier audio ou vidéo, l'application lit la durée exacte avec `ffprobe` puis découpe l'audio en segments WAV mono 16 kHz via `ffmpeg`. La génération du compte rendu reste bloquée tant que la totalité des segments n'est pas transcrite, ce qui évite les synthèses partielles fondées sur les premières minutes.

### Mode hors ligne ou API cloud personnelle, sans inventer les passages incertains
Exécutez la transcription entièrement hors ligne sur votre machine avec `whisper.cpp`, ou connectez votre propre clé API (Google Gemini, DeepSeek, SiliconFlow, Groq ou tout service compatible OpenAI). Le post-traitement supprime les répétitions en boucle de Whisper et corrige les homophones courants, tandis que les noms, entreprises, dates, montants et pourcentages peu fiables sont signalés comme inaudibles ou à vérifier au lieu d'être devinés.

### Horodatages cliquables reliés au lecteur audio intégré
Chaque compte rendu suit un plan fixe en 10 sections. Les points retenus comportent une balise `[MM:SS]` qui positionne immédiatement le lecteur intégré sur la phrase correspondante, tout en distinguant les faits établis, les prévisions et les hypothèses non confirmées.

### Écriture directe dans votre coffre Obsidian local
Exportez le compte rendu en un clic sous forme de fichier Markdown dans votre coffre Obsidian local, avec en-tête YAML, blocs Callout, diagramme de suivi `mermaid` et liste de tâches. Renommer un intervenant ou cocher une tâche dans l'application met à jour la note locale et permet de l'ouvrir directement dans Obsidian.

## Configuration au premier lancement

Ouvrez les Paramètres en haut à droite :

1. Choisissez le mode de transcription : téléchargez en un clic un modèle Whisper local pour travailler hors ligne (`Large-v3-Turbo` est conseillé sur Mac Apple Silicon, `Small-Q5` sur processeur Windows), ou renseignez votre clé API cloud.
2. Sélectionnez le dossier de votre coffre Obsidian local. Les notes synchronisées sont enregistrées dans le sous-dossier choisi (`01-Meetings` par défaut).

## Données et confidentialité

Les enregistrements originaux, les segments découpés, l'historique des sessions, les clés API (`config.json`), les modèles téléchargés et le dictionnaire personnalisé restent stockés localement sur votre ordinateur et ne transitent par aucun serveur intermédiaire :

- Application autonome macOS : `~/Library/Application Support/VoiceMinutesPro`
- Application autonome Windows : `%LOCALAPPDATA%\VoiceMinutesPro`
- Exécution depuis les sources : dossier `data/` à la racine du dépôt (ignoré par `.gitignore`)

Pour corriger automatiquement le vocabulaire métier ou les noms propres souvent mal reconnus, ajoutez un fichier `custom-corrections.json` dans votre dossier de données :

```json
[
  {
    "from": "星云课记",
    "to": "星云科技",
    "category": "Entreprise",
    "note": "Exemple de correction phonétique personnalisée"
  }
]
```

## Exécution et compilation depuis les sources

Pour lancer ou modifier le projet depuis les sources, installez Node.js 20+, `ffmpeg` et `whisper-cpp` (`brew install node ffmpeg whisper-cpp` sur macOS).

Démarrez l'interface web locale (accessible par défaut sur `http://127.0.0.1:8765`) :

```bash
git clone https://github.com/BinCrety/voice-minutes-pro.git
cd voice-minutes-pro
npm start
```

Lancez la suite de tests :

```bash
npm test
```

Empaquetage bureau :
- macOS : Exécutez `npm run build:dmg` pour produire l'application autonome `.app` et l'image disque `.dmg`.
- Windows : Chaque push sur GitHub déclenche [`.github/workflows/build-windows.yml`](../../.github/workflows/build-windows.yml) sur `windows-latest`, qui récupère l'environnement autonome win-x64, exécute les tests et compile l'installateur Inno Setup.

## Licence

Publié sous licence [MIT License](../../LICENSE).
