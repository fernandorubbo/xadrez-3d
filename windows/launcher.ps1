# Xadrez 3D - Lançador e atualizador automático para Windows (zero dependências: só PowerShell + Edge/Chrome)
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$ProgressPreference = 'SilentlyContinue'

$RepoBase   = 'https://github.com/fernandorubbo/xadrez-3d/releases/download/latest'
$InstallDir = Join-Path $env:LOCALAPPDATA 'Xadrez3D'
$AppDir     = Join-Path $InstallDir 'app'
$AppNewDir  = Join-Path $InstallDir 'app_new'
$VersionLoc = Join-Path $InstallDir 'version.json'
$ConfigLoc  = Join-Path $InstallDir 'config.json'
$IconLoc    = Join-Path $InstallDir 'xadrez-3d.ico'
$LauncherLoc= Join-Path $InstallDir 'launcher.ps1'
$BatLoc     = Join-Path $InstallDir 'Jogar Xadrez 3D.bat'
$Port       = 4173
$BaseUrl    = "http://127.0.0.1:$Port/"

New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null

# Copiar lançador e ícone para %LOCALAPPDATA%\Xadrez3D para que o atalho nunca quebre
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
if ($scriptDir -and ($scriptDir -ne $InstallDir)) {
  if (Test-Path (Join-Path $scriptDir 'launcher.ps1')) { Copy-Item (Join-Path $scriptDir 'launcher.ps1') $LauncherLoc -Force }
  if (Test-Path (Join-Path $scriptDir 'xadrez-3d.ico')) { Copy-Item (Join-Path $scriptDir 'xadrez-3d.ico') $IconLoc -Force }
  if (Test-Path (Join-Path $scriptDir 'Jogar Xadrez 3D.bat')) { Copy-Item (Join-Path $scriptDir 'Jogar Xadrez 3D.bat') $BatLoc -Force }
}

function Show-Banner {
  Clear-Host
  $host.UI.RawUI.WindowTitle = 'Xadrez 3D'
  Write-Host ''
  Write-Host '  ==========================================' -ForegroundColor Yellow
  Write-Host '                XADREZ 3D                   ' -ForegroundColor Yellow
  Write-Host '  ==========================================' -ForegroundColor Yellow
  Write-Host ''
}

function Download-WithProgress([string]$Url, [string]$DestPath) {
  $wc = New-Object System.Net.WebClient
  $wc.Headers.Add('User-Agent', 'Xadrez3D-Launcher')
  $done = $false
  $err = $null
  $pct = -1
  $reg1 = Register-ObjectEvent -InputObject $wc -EventName DownloadProgressChanged -Action {
    $Global:X3D_Pct = $EventArgs.ProgressPercentage
    $Global:X3D_MB  = [Math]::Round($EventArgs.BytesReceived / 1MB, 1)
    $Global:X3D_Tot = [Math]::Round($EventArgs.TotalBytesToReceive / 1MB, 1)
  }
  $reg2 = Register-ObjectEvent -InputObject $wc -EventName DownloadFileCompleted -Action {
    $Global:X3D_Done = $true
    $Global:X3D_Err  = $EventArgs.Error
  }
  $Global:X3D_Pct = 0; $Global:X3D_MB = 0; $Global:X3D_Tot = 0; $Global:X3D_Done = $false; $Global:X3D_Err = $null
  try {
    $wc.DownloadFileAsync([Uri]$Url, $DestPath)
    while (-not $Global:X3D_Done) {
      if ($Global:X3D_Tot -gt 0) {
        Write-Host ("`r  Baixando: {0}% ({1:N1} / {2:N1} MB)   " -f $Global:X3D_Pct, $Global:X3D_MB, $Global:X3D_Tot) -NoNewline -ForegroundColor Cyan
      } else {
        Write-Host ("`r  Baixando: {0:N1} MB...             " -f $Global:X3D_MB) -NoNewline -ForegroundColor Cyan
      }
      Start-Sleep -Milliseconds 350
    }
    Write-Host ''
    if ($Global:X3D_Err) { throw $Global:X3D_Err }
  } finally {
    Unregister-Event -SubscriptionId $reg1.Id -ErrorAction SilentlyContinue
    Unregister-Event -SubscriptionId $reg2.Id -ErrorAction SilentlyContinue
    $wc.Dispose()
  }
}

function Ensure-DesktopShortcut {
  try {
    $desktop = [Environment]::GetFolderPath('Desktop')
    $lnkPath = Join-Path $desktop 'Xadrez 3D.lnk'
    if (Test-Path $lnkPath) { return }
    $ws = New-Object -ComObject WScript.Shell
    $sc = $ws.CreateShortcut($lnkPath)
    $sc.TargetPath = 'powershell.exe'
    $sc.Arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$LauncherLoc`""
    $sc.WorkingDirectory = $InstallDir
    $sc.Description = 'Abrir Xadrez 3D (verifica atualizacoes automaticamente)'
    if (Test-Path $IconLoc) { $sc.IconLocation = $IconLoc }
    $sc.Save()
    Write-Host '  Atalho "Xadrez 3D" criado na Area de Trabalho!' -ForegroundColor Green
  } catch {}
}

function Open-GameWindow([string]$Url) {
  $candidates = @()
  if (${env:ProgramFiles(x86)}) {
    $candidates += (Join-Path ${env:ProgramFiles(x86)} 'Microsoft\Edge\Application\msedge.exe')
    $candidates += (Join-Path ${env:ProgramFiles(x86)} 'Google\Chrome\Application\chrome.exe')
  }
  if ($env:ProgramFiles) {
    $candidates += (Join-Path $env:ProgramFiles 'Microsoft\Edge\Application\msedge.exe')
    $candidates += (Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe')
  }
  if ($env:LOCALAPPDATA) {
    $candidates += (Join-Path $env:LOCALAPPDATA 'Google\Chrome\Application\chrome.exe')
  }
  foreach ($exe in $candidates) {
    if ($exe -and (Test-Path $exe)) {
      Start-Process -FilePath $exe -ArgumentList "--app=$Url", '--start-maximized'
      return
    }
  }
  Start-Process $Url
}

function Test-ServerRunning {
  try {
    $r = Invoke-WebRequest -UseBasicParsing -Uri "${BaseUrl}api/ping" -TimeoutSec 2
    return ($r.StatusCode -eq 200 -and $r.Content -eq 'xadrez-3d-ok')
  } catch { return $false }
}

Show-Banner

# 1. Verificar nova versão no GitHub
$localVer = $null
if (Test-Path $VersionLoc) {
  try { $localVer = Get-Content $VersionLoc -Raw | ConvertFrom-Json } catch {}
}
$hasApp = Test-Path (Join-Path $AppDir 'index.html')

Write-Host '  Verificando se há uma nova versão...' -ForegroundColor Gray
$remoteVer = $null
try {
  $cb = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
  $remoteVer = Invoke-RestMethod -UseBasicParsing -Uri "$RepoBase/version.json?t=$cb" -TimeoutSec 12
} catch {
  Write-Host '  Sem conexão com a internet no momento.' -ForegroundColor DarkYellow
}

$needsUpdate = (-not $hasApp) -or ($remoteVer -and (
  (-not $localVer) -or ($localVer.sha -ne $remoteVer.sha) -or ($localVer.version -ne $remoteVer.version)
))

if ($needsUpdate -and $remoteVer) {
  $verLabel = if ($remoteVer.version) { "v$($remoteVer.version) ($($remoteVer.sha))" } else { 'nova' }
  if (-not $hasApp) {
    Write-Host "  Primeira vez! Baixando Xadrez 3D $verLabel..." -ForegroundColor Yellow
  } else {
    Write-Host "  Nova versão encontrada ($verLabel)! Atualizando..." -ForegroundColor Yellow
  }
  $zipPath = Join-Path $InstallDir 'update.zip'
  try {
    Download-WithProgress "$RepoBase/xadrez-3d-web.zip?t=$([DateTimeOffset]::UtcNow.ToUnixTimeSeconds())" $zipPath
    Write-Host '  Instalando arquivos (suas configurações são mantidas)...' -ForegroundColor Gray
    if (Test-Path $AppNewDir) { Remove-Item $AppNewDir -Recurse -Force }
    Expand-Archive -Path $zipPath -DestinationPath $AppNewDir -Force
    if (-not (Test-Path (Join-Path $AppNewDir 'index.html'))) { throw 'Pacote incompleto.' }
    if (Test-Path $AppDir) { Remove-Item $AppDir -Recurse -Force }
    Move-Item $AppNewDir $AppDir -Force
    $remoteVer | ConvertTo-Json -Compress | Set-Content -Path $VersionLoc -Encoding UTF8
    Remove-Item $zipPath -Force -ErrorAction SilentlyContinue
    # Atualizar também ícone e script lançador para a próxima abertura
    try { Invoke-WebRequest -UseBasicParsing -Uri "$RepoBase/xadrez-3d.ico" -OutFile $IconLoc -TimeoutSec 10 } catch {}
    try { Invoke-WebRequest -UseBasicParsing -Uri "$RepoBase/launcher.ps1" -OutFile "$LauncherLoc.new" -TimeoutSec 10; Move-Item "$LauncherLoc.new" $LauncherLoc -Force } catch {}
    $hasApp = $true
    Write-Host "  Atualizado com sucesso para $verLabel!" -ForegroundColor Green
  } catch {
    Write-Host "  Aviso: não foi possível concluir a atualização ($($_.Exception.Message))." -ForegroundColor DarkYellow
    Remove-Item $zipPath -Force -ErrorAction SilentlyContinue
    if (Test-Path $AppNewDir) { Remove-Item $AppNewDir -Recurse -Force -ErrorAction SilentlyContinue }
  }
} elseif ($hasApp -and $remoteVer) {
  Write-Host "  Você já está na versão mais recente (v$($remoteVer.version))!" -ForegroundColor Green
} elseif ($hasApp) {
  Write-Host '  Abrindo a versão já salva no computador (modo offline).' -ForegroundColor Green
}

if (-not $hasApp) {
  Write-Host ''
  Write-Host '  Não foi possível baixar o jogo. Conecte-se à internet e clique 2x novamente.' -ForegroundColor Red
  Write-Host ''
  Read-Host '  Pressione Enter para fechar'
  exit 1
}

Ensure-DesktopShortcut

# 2. Se o servidor local já estiver aberto (ex.: clicou 2x sem querer), apenas abre/reabre a janela do jogo
if (Test-ServerRunning) {
  Write-Host '  Abrindo o Xadrez 3D...' -ForegroundColor Cyan
  Open-GameWindow $BaseUrl
  Start-Sleep -Seconds 2
  exit 0
}

# 3. Iniciar servidor HTTP local leve em 127.0.0.1:4173 (porta fixa = configurações sempre salvas!)
$mime = @{
  '.html' = 'text/html; charset=utf-8'
  '.js'   = 'application/javascript; charset=utf-8'
  '.mjs'  = 'application/javascript; charset=utf-8'
  '.css'  = 'text/css; charset=utf-8'
  '.json' = 'application/json; charset=utf-8'
  '.glb'  = 'model/gltf-binary'
  '.jpg'  = 'image/jpeg'
  '.jpeg' = 'image/jpeg'
  '.png'  = 'image/png'
  '.webp' = 'image/webp'
  '.svg'  = 'image/svg+xml'
  '.ico'  = 'image/x-icon'
}

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add($BaseUrl)
try {
  $listener.Start()
} catch {
  Write-Host "  Não foi possível abrir a porta local $Port. Feche outra janela do Xadrez 3D e tente novamente." -ForegroundColor Red
  Read-Host '  Pressione Enter para fechar'
  exit 1
}

$appRootFull = [IO.Path]::GetFullPath($AppDir)
if (-not $appRootFull.EndsWith([IO.Path]::DirectorySeparatorChar)) {
  $appRootFull += [IO.Path]::DirectorySeparatorChar
}

Write-Host ''
Write-Host '  Xadrez 3D aberto!' -ForegroundColor Green
Write-Host '  Deixe esta janela minimizada enquanto joga.' -ForegroundColor Gray
Write-Host '  Pode fechá-la normalmente quando terminar de jogar.' -ForegroundColor Gray

Open-GameWindow $BaseUrl

# Minimiza suavemente a janela do console após abrir o jogo
try {
  Add-Type -Name Win32Hide -Namespace X3D -MemberDefinition '[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow); [DllImport("kernel32.dll")] public static extern IntPtr GetConsoleWindow();'
  Start-Sleep -Milliseconds 1200
  $hwnd = [X3D.Win32Hide]::GetConsoleWindow()
  if ($hwnd -ne [IntPtr]::Zero) { [void][X3D.Win32Hide]::ShowWindow($hwnd, 6) } # SW_MINIMIZE
} catch {}

try {
  while ($listener.IsListening) {
    $ctx = $listener.GetContext()
    $req = $ctx.Request
    $res = $ctx.Response
    try {
      $rawPath = $req.Url.AbsolutePath
      $res.Headers['Cache-Control'] = 'no-store, must-revalidate'

      if ($rawPath -eq '/api/ping') {
        $bytes = [Text.Encoding]::UTF8.GetBytes('xadrez-3d-ok')
        $res.ContentType = 'text/plain; charset=utf-8'
        $res.ContentLength64 = $bytes.Length
        $res.OutputStream.Write($bytes, 0, $bytes.Length)
      } elseif ($rawPath -eq '/api/prefs' -and $req.HttpMethod -eq 'GET') {
        $json = if (Test-Path $ConfigLoc) { Get-Content $ConfigLoc -Raw -Encoding UTF8 } else { '{}' }
        $bytes = [Text.Encoding]::UTF8.GetBytes($json)
        $res.ContentType = 'application/json; charset=utf-8'
        $res.ContentLength64 = $bytes.Length
        $res.OutputStream.Write($bytes, 0, $bytes.Length)
      } elseif ($rawPath -eq '/api/prefs' -and $req.HttpMethod -eq 'POST') {
        if ($req.ContentLength64 -gt 65536) {
          $res.StatusCode = 413
        } else {
          $reader = New-Object IO.StreamReader($req.InputStream, [Text.Encoding]::UTF8)
          $body = $reader.ReadToEnd()
          $reader.Dispose()
          $null = $body | ConvertFrom-Json # valida JSON antes de gravar
          Set-Content -Path $ConfigLoc -Value $body -Encoding UTF8
          $res.StatusCode = 204
        }
      } else {
        $rel = [Uri]::UnescapeDataString($rawPath).TrimStart('/')
        if ([string]::IsNullOrEmpty($rel)) { $rel = 'index.html' }
        $rel = $rel -replace '/', [IO.Path]::DirectorySeparatorChar
        $full = [IO.Path]::GetFullPath((Join-Path $AppDir $rel))
        if ($full.StartsWith($appRootFull, [StringComparison]::OrdinalIgnoreCase) -and (Test-Path -LiteralPath $full -PathType Leaf)) {
          $ext = [IO.Path]::GetExtension($full).ToLowerInvariant()
          $res.ContentType = if ($mime.ContainsKey($ext)) { $mime[$ext] } else { 'application/octet-stream' }
          $bytes = [IO.File]::ReadAllBytes($full)
          $res.ContentLength64 = $bytes.Length
          $res.OutputStream.Write($bytes, 0, $bytes.Length)
        } else {
          $res.StatusCode = 404
        }
      }
    } catch {
      try { $res.StatusCode = 500 } catch {}
    } finally {
      try { $res.OutputStream.Close() } catch {}
    }
  }
} finally {
  $listener.Stop()
  $listener.Close()
}
