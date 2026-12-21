<#
.SYNOPSIS
  从源码打 Windows 便携版 zip（自带 Node.js 运行时）。

.DESCRIPTION
  需要 runtime\node.exe 与 runtime\NODE-LICENSE.txt（Windows x64）。
  可从 https://nodejs.org/en/download 的 win-x64 zip 里取 node.exe 与 LICENSE。
  产物：release\Model-Probe-v<Version>-win-x64-portable.zip

.EXAMPLE
  pwsh -File scripts\build-portable.ps1 -Version 0.1.0
#>
param(
  [string]$Version = '0.1.0',
  [string]$NodeExe = '',
  [string]$NodeLicense = '',
  [string]$OutDir = ''
)

$ErrorActionPreference = 'Stop'

$repo = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
if (-not $NodeExe) { $NodeExe = Join-Path $repo 'runtime\node.exe' }
if (-not $NodeLicense) { $NodeLicense = Join-Path $repo 'runtime\NODE-LICENSE.txt' }
if (-not $OutDir) { $OutDir = Join-Path $repo 'release' }
if (-not (Test-Path -LiteralPath $NodeExe)) { throw "找不到 Node 运行时：$NodeExe（见 README「打包 Windows 便携版」）" }
if (-not (Test-Path -LiteralPath $NodeLicense)) { throw "找不到 Node 许可证：$NodeLicense" }
if ($Version -notmatch '^[0-9A-Za-z._+-]+$') { throw "版本号含非法字符：$Version" }

$stageRoot = Join-Path ([System.IO.Path]::GetTempPath()) ('model-probe-build-' + [guid]::NewGuid().ToString('N'))
$stage = Join-Path $stageRoot 'Model-Probe'
$app = Join-Path $stage 'model-api-lab'

try {
  New-Item -ItemType Directory -Path (Join-Path $app 'public'), (Join-Path $stage 'runtime') -Force | Out-Null

  Copy-Item -LiteralPath (Join-Path $repo 'server.mjs') -Destination $app
  Copy-Item -Path (Join-Path $repo 'public\*') -Destination (Join-Path $app 'public')
  Copy-Item -LiteralPath (Join-Path $repo 'README.md') -Destination $app
  Copy-Item -LiteralPath (Join-Path $repo 'LICENSE') -Destination $app
  Copy-Item -LiteralPath $NodeExe -Destination (Join-Path $stage 'runtime\node.exe')
  Copy-Item -LiteralPath $NodeLicense -Destination (Join-Path $stage 'runtime\NODE-LICENSE.txt')
  Copy-Item -Path (Join-Path $repo 'packaging\*') -Destination $stage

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
  $zip = Join-Path $OutDir ("Model-Probe-v$Version-win-x64-portable.zip")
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
