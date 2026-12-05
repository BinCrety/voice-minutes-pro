param(
    [string]$OutRuntimeDir = "build\win-stage\runtime"
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

$resolvedOut = [System.IO.Path]::GetFullPath($OutRuntimeDir)
$binDir = Join-Path $resolvedOut "bin"
$tmpDir = Join-Path ([System.IO.Path]::GetTempPath()) ("vm-win-runtime-" + [System.Guid]::NewGuid().ToString("N"))

if (Test-Path $resolvedOut) {
    Remove-Item -Recurse -Force $resolvedOut
}
New-Item -ItemType Directory -Force -Path $binDir | Out-Null
New-Item -ItemType Directory -Force -Path $tmpDir | Out-Null

try {
    # 1. Official Node.js x64 LTS
    $nodeVersion = "v22.14.0"
    $nodeZip = Join-Path $tmpDir "node.zip"
    $nodeExtract = Join-Path $tmpDir "node"
    $nodeUrl = "https://nodejs.org/dist/$nodeVersion/node-$nodeVersion-win-x64.zip"
    Write-Host "Downloading Node.js ($nodeVersion win-x64)..."
    Invoke-WebRequest -Uri $nodeUrl -OutFile $nodeZip -UseBasicParsing
    Expand-Archive -Path $nodeZip -DestinationPath $nodeExtract -Force
    $nodeExe = Get-ChildItem -Path $nodeExtract -Recurse -Filter "node.exe" | Select-Object -First 1
    if (-not $nodeExe) { throw "node.exe not found in archive" }
    Copy-Item $nodeExe.FullName (Join-Path $binDir "node.exe") -Force

    # 2. Official BtbN FFmpeg GPL win64 build
    $ffmpegZip = Join-Path $tmpDir "ffmpeg.zip"
    $ffmpegExtract = Join-Path $tmpDir "ffmpeg"
    $ffmpegUrl = "https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl.zip"
    Write-Host "Downloading FFmpeg (win64-gpl)..."
    Invoke-WebRequest -Uri $ffmpegUrl -OutFile $ffmpegZip -UseBasicParsing
    Expand-Archive -Path $ffmpegZip -DestinationPath $ffmpegExtract -Force
    $ffmpegExe = Get-ChildItem -Path $ffmpegExtract -Recurse -Filter "ffmpeg.exe" | Select-Object -First 1
    $ffprobeExe = Get-ChildItem -Path $ffmpegExtract -Recurse -Filter "ffprobe.exe" | Select-Object -First 1
    if (-not $ffmpegExe -or -not $ffprobeExe) { throw "ffmpeg.exe or ffprobe.exe not found in archive" }
    Copy-Item $ffmpegExe.FullName (Join-Path $binDir "ffmpeg.exe") -Force
    Copy-Item $ffprobeExe.FullName (Join-Path $binDir "ffprobe.exe") -Force

    # 3. Official ggml-org whisper.cpp Windows x64 binary release
    $whisperZip = Join-Path $tmpDir "whisper.zip"
    $whisperExtract = Join-Path $tmpDir "whisper"
    $whisperUrl = "https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip"
    Write-Host "Downloading whisper.cpp (win-x64)..."
    try {
        Invoke-WebRequest -Uri $whisperUrl -OutFile $whisperZip -UseBasicParsing
    } catch {
        Write-Host "Fallback querying whisper.cpp releases API for whisper-bin-x64.zip..."
        $releases = Invoke-RestMethod -Uri "https://api.github.com/repos/ggml-org/whisper.cpp/releases?per_page=10"
        $assetUrl = $null
        foreach ($rel in $releases) {
            $match = $rel.assets | Where-Object { $_.name -eq "whisper-bin-x64.zip" } | Select-Object -First 1
            if ($match) { $assetUrl = $match.browser_download_url; break }
        }
        if (-not $assetUrl) { throw "Could not find whisper-bin-x64.zip in whisper.cpp releases" }
        Invoke-WebRequest -Uri $assetUrl -OutFile $whisperZip -UseBasicParsing
    }
    Expand-Archive -Path $whisperZip -DestinationPath $whisperExtract -Force

    $whisperExe = Get-ChildItem -Path $whisperExtract -Recurse -Filter "whisper-cli.exe" | Select-Object -First 1
    if (-not $whisperExe) {
        $whisperExe = Get-ChildItem -Path $whisperExtract -Recurse -Filter "main.exe" | Select-Object -First 1
    }
    if (-not $whisperExe) { throw "whisper-cli.exe / main.exe not found in archive" }
    Copy-Item $whisperExe.FullName (Join-Path $binDir "whisper-cli.exe") -Force

    # Copy all accompanying DLLs (whisper.dll, ggml*.dll, etc.) next to whisper-cli.exe
    Get-ChildItem -Path $whisperExtract -Recurse -Filter "*.dll" | ForEach-Object {
        Copy-Item $_.FullName (Join-Path $binDir $_.Name) -Force
    }

    # 4. Smoke-verify all bundled executables
    Write-Host "Verifying bundled Windows executables..."
    & (Join-Path $binDir "node.exe") -v
    if ($LASTEXITCODE -ne 0) { throw "node.exe check failed" }
    & (Join-Path $binDir "ffmpeg.exe") -version | Select-Object -First 1
    if ($LASTEXITCODE -ne 0) { throw "ffmpeg.exe check failed" }
    & (Join-Path $binDir "ffprobe.exe") -version | Select-Object -First 1
    if ($LASTEXITCODE -ne 0) { throw "ffprobe.exe check failed" }
    $null = & (Join-Path $binDir "whisper-cli.exe") --help 2>&1
    if ($LASTEXITCODE -ne 0) { throw "whisper-cli.exe check failed" }

    Write-Host "Successfully bundled and verified Windows x64 runtime at $binDir"
}
finally {
    if (Test-Path $tmpDir) {
        Remove-Item -Recurse -Force $tmpDir -ErrorAction SilentlyContinue
    }
}
