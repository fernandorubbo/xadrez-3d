@echo off
chcp 65001 >nul
title Xadrez 3D
set "INSTALL_DIR=%LOCALAPPDATA%\Xadrez3D"
if not exist "%INSTALL_DIR%" mkdir "%INSTALL_DIR%"
if exist "%~dp0launcher.ps1" (
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0launcher.ps1"
) else if exist "%INSTALL_DIR%\launcher.ps1" (
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%INSTALL_DIR%\launcher.ps1"
) else (
  echo Preparando a primeira instalacao do Xadrez 3D...
  powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; Invoke-WebRequest -UseBasicParsing 'https://github.com/fernandorubbo/xadrez-3d/releases/download/latest/launcher.ps1' -OutFile '%INSTALL_DIR%\launcher.ps1'"
  if exist "%INSTALL_DIR%\launcher.ps1" (
    powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%INSTALL_DIR%\launcher.ps1"
  ) else (
    echo Nao foi possivel baixar o jogo. Verifique sua conexao com a internet e tente novamente.
    pause
  )
)
