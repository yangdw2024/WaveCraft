@echo off
setlocal
cd /d "%~dp0"
if "%~1"=="" (
    if exist "start_wavecraft_silent.vbs" (
        wscript //nologo "%~dp0start_wavecraft_silent.vbs"
        exit /b 0
    )
)
echo [WaveCraft v4.0] Starting Rust QC core and WebGL workbench...
if exist "target\release\wavecraft-app.exe" (
    "target\release\wavecraft-app.exe" %*
) else if exist "target\debug\wavecraft-app.exe" (
    "target\debug\wavecraft-app.exe" %*
) else (
    cargo run --release --bin wavecraft-app -- %*
)
