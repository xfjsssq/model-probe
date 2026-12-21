@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
title Model Probe

set "NODE_EXE="
if exist "%~dp0runtime\node.exe" set "NODE_EXE=%~dp0runtime\node.exe"
if not defined NODE_EXE (
  where node >nul 2>nul
  if not errorlevel 1 set "NODE_EXE=node"
)
if not defined NODE_EXE (
  echo.
  echo Node.js runtime was not found.
  echo Please extract the whole package and keep the "runtime" folder next to this launcher.
  echo.
  pause
  exit /b 1
)

"%NODE_EXE%" "%~dp0model-api-lab\server.mjs" %*
if errorlevel 1 (
  echo.
  echo The panel exited with an error. Read the message above for details.
  echo.
  pause
)
endlocal
