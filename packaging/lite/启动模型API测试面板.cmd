@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
title Model Probe

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo Node.js 18+ was not found in PATH.
  echo This is the lightweight package, which needs Node.js installed: https://nodejs.org
  echo Or use the full portable package, which includes its own Node.js runtime.
  echo.
  pause
  exit /b 1
)
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 18 ? 0 : 1)" >nul 2>nul
if errorlevel 1 (
  echo.
  echo Node.js 18 or newer is required. Please upgrade Node.js: https://nodejs.org
  echo.
  pause
  exit /b 1
)

node "%~dp0server.mjs" %*
if errorlevel 1 (
  echo.
  echo The panel exited with an error. Read the message above for details.
  echo.
  pause
)
endlocal
