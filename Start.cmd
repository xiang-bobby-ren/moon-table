@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Install Node.js 24 or newer from https://nodejs.org and reopen Start.cmd.
  pause
  exit /b 1
)
node server.mjs --open
if errorlevel 1 pause
