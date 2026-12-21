<#
.SYNOPSIS
  从源码打 Windows 发布包：便携版（自带 Node.js 运行时）或轻量版（需要系统 Node 18+）。

.DESCRIPTION
  便携版需要 runtime\node.exe 与 runtime\NODE-LICENSE.txt（Windows x64），
  可从 https://nodejs.org/en/download 的 win-x64 zip 里取 node.exe 与 LICENSE。
  轻量版不需要运行时，产物只有约 110 KB。

.EXAMPLE
  pwsh -File scripts\build-portable.ps1 -Version 0.1.0
  pwsh -File scripts\build-portable.ps1 -Version 0.1.0 -Lite
#>
param(
  [string]$Version = '0.1.0',
  [switch]$Lite,
  [string]$NodeExe = '',
  [string]$NodeLicense = '',
  [string]$OutDir = ''
)

$ErrorActionPreference = 'Stop'

$repo = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
if (-not $OutDir) { $OutDir = Join-Path $repo 'release' }
if ($Version -notmatch '^[0-9A-Za-z._+-]+$') { throw "版本号含非法字符：$Version" }

if (-not $Lite) {
  if (-not $NodeExe) { $NodeExe = Join-Path $repo 'runtime\node.exe' }
  if (-not $NodeLicense) { $NodeLicense = Join-Path $repo 'runtime\NODE-LICENSE.txt' }
  if (-not (Test-Path -LiteralPath $NodeExe)) { throw "找不到 Node 运行时：$NodeExe（见 README「打包 Windows 便携版」）" }
  if (-not (Test-Path -LiteralPath $NodeLicense)) { throw "找不到 Node 许可证：$NodeLicense" }
}

$stageRoot = Join-Path ([System.IO.Path]::GetTempPath()) ('model-probe-build-' + [guid]::NewGuid().ToString('N'))
$stage = Join-Path $stageRoot 'Model-Probe'

try {
  if ($Lite) {
    # 轻量版：server.mjs + public + README + 轻量版启动器/说明，全部在 zip 根目录
    New-Item -ItemType Directory -Path (Join-Path $stage 'public') -Force | Out-Null
    Copy-Item -LiteralPath (Join-Path $repo 'server.mjs') -Destination $stage
    Copy-Item -Path (Join-Path $repo 'public\*') -Destination (Join-Path $stage 'public')
    Copy-Item -LiteralPath (Join-Path $repo 'README.md') -Destination $stage
    Copy-Item -LiteralPath (Join-Path $repo 'LICENSE') -Destination $stage
    Copy-Item -Path (Join-Path $repo 'packaging\lite\*') -Destination $stage
    $zipName = "Model-Probe-v$Version-win-x64-lite.zip"
  } else {
    # 便携版：model-api-lab/ + runtime/ + 启动器（结构与 v0.1.0 附件一致）
    $app = Join-Path $stage 'model-api-lab'
    New-Item -ItemType Directory -Path (Join-Path $app 'public'), (Join-Path $stage 'runtime') -Force | Out-Null
    Copy-Item -LiteralPath (Join-Path $repo 'server.mjs') -Destination $app
    Copy-Item -Path (Join-Path $repo 'public\*') -Destination (Join-Path $app 'public')
    Copy-Item -LiteralPath (Join-Path $repo 'README.md') -Destination $app
    Copy-Item -LiteralPath (Join-Path $repo 'LICENSE') -Destination $app
    Copy-Item -LiteralPath $NodeExe -Destination (Join-Path $stage 'runtime\node.exe')
    Copy-Item -LiteralPath $NodeLicense -Destination (Join-Path $stage 'runtime\NODE-LICENSE.txt')
    Get-ChildItem -LiteralPath (Join-Path $repo 'packaging') -File | Copy-Item -Destination $stage
    $zipName = "Model-Probe-v$Version-win-x64-portable.zip"
  }

  # SHA256SUMS.txt：相对路径（正斜杠）+ 两个空格 + sha256，按路径排序
  $files = Get-ChildItem -LiteralPath $stage -Recurse -File |
    Where-Object { $_.Name -ne 'SHA256SUMS.txt' } |
    Sort-Object { $_.FullName.Substring($stage.Length + 1).Replace('\', '/') }
  $lines = foreach ($f in $files) {
    $rel = $f.FullName.Substring($stage.Length + 1).Replace('\', '/')
    $hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $f.FullName).Hash.ToLowerInvariant()
    "$hash  $rel"
  }
  [System.IO.File]::WriteAllLines((Join-Path $stage 'SHA256SUMS.txt'), [string[]]$lines, (New-Object System.Text.UTF8Encoding($false)))

  New-Item -ItemType Directory -Path $OutDir -Force | Out-Null
  $zip = Join-Path $OutDir $zipName
  if (Test-Path -LiteralPath $zip) { Remove-Item -LiteralPath $zip -Force }
  Compress-Archive -Path (Join-Path $stage '*') -DestinationPath $zip -CompressionLevel Optimal

  $zipHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $zip).Hash.ToLowerInvariant()
  Write-Host ""
  Write-Host "zip:    $zip"
  Write-Host "size:   $((Get-Item -LiteralPath $zip).Length) bytes"
  Write-Host "sha256: $zipHash"
} finally {
  if (Test-Path -LiteralPath $stageRoot) { Remove-Item -LiteralPath $stageRoot -Recurse -Force }
}
