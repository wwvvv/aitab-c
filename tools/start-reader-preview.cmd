@echo off
cd /d "%~dp0.."
node tools\start-reader-preview.mjs
if errorlevel 1 (
  pause
  exit /b 1
)
start "" "http://127.0.0.1:18139/"
