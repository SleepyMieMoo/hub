@echo off
rem Starts Hub quietly in the background and opens it in your browser.
rem If Hub is already running this just opens the page.
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Hub needs Node.js to run.
  echo Install it from https://nodejs.org and then double-click this file again.
  pause
  exit /b 1
)

powershell -NoProfile -WindowStyle Hidden -Command "Start-Process node -ArgumentList 'server.js','--open' -WindowStyle Hidden"
