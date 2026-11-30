<#
.SYNOPSIS
  Runs a command with the project-local portable Node.js 24 (and its bundled npm/npx) first on PATH.

.DESCRIPTION
  Everything is process-scoped: the Windows PATH, user PATH, registry, PowerShell profile and global
  npm configuration are never modified. The original environment is restored when the command ends.
  npm is pointed at project-local config/cache/prefix so the global ~/.npmrc and
  %APPDATA%\npm are neither read nor written.

.EXAMPLE
  powershell -NoProfile -File scripts\node24.ps1 node -v
  powershell -NoProfile -File scripts\node24.ps1 npm -v
  powershell -NoProfile -File scripts\node24.ps1 npm install
  powershell -NoProfile -File scripts\node24.ps1 npx next --version
#>
# NOTE: deliberately no param()/CmdletBinding block, so flags such as "-v" reach node/npm
# instead of being captured as PowerShell common parameters (-Verbose).
$Command = @($args)

$ErrorActionPreference = 'Stop'
$ProjectRoot = Split-Path -Parent $PSScriptRoot
$NodeHome    = Join-Path $ProjectRoot '.tools\node24'
$ToolsDir    = Join-Path $ProjectRoot '.tools'

if (-not (Test-Path (Join-Path $NodeHome 'node.exe'))) {
  Write-Error "Project-local Node.js 24 not found at $NodeHome"
  exit 2
}
if (-not $Command -or $Command.Count -eq 0) {
  Write-Host "Usage: scripts\node24.ps1 <node|npm|npx|...> [args]"
  Write-Host "Node home: $NodeHome"
  exit 0
}

$saved = @{}
$vars = 'PATH', 'NPM_CONFIG_USERCONFIG', 'NPM_CONFIG_GLOBALCONFIG', 'NPM_CONFIG_PREFIX', 'NPM_CONFIG_CACHE', 'NODE_PATH'
foreach ($v in $vars) { $saved[$v] = [Environment]::GetEnvironmentVariable($v, 'Process') }

try {
  $env:PATH                    = "$NodeHome;$($saved['PATH'])"
  $env:NPM_CONFIG_USERCONFIG   = Join-Path $ToolsDir 'npmrc-user-unused'     # bypass global ~/.npmrc
  $env:NPM_CONFIG_GLOBALCONFIG = Join-Path $ToolsDir 'npmrc-global-unused'
  $env:NPM_CONFIG_PREFIX       = Join-Path $ToolsDir 'npm-global'
  $env:NPM_CONFIG_CACHE        = Join-Path $ToolsDir 'npm-cache'
  $env:NODE_PATH               = $null

  Push-Location $ProjectRoot
  $exe  = $Command[0]
  [string[]] $rest = @()
  if ($Command.Count -gt 1) { $rest = @($Command[1..($Command.Count - 1)]) }
  # Prefer the .cmd shims over .ps1 shims so flags like -v are not parsed by PowerShell.
  if ($exe -in 'npm', 'npx', 'corepack') { $exe = "$exe.cmd" }
  & $exe @rest
  $code = $LASTEXITCODE
}
finally {
  Pop-Location -ErrorAction SilentlyContinue
  foreach ($v in $vars) { [Environment]::SetEnvironmentVariable($v, $saved[$v], 'Process') }
}
exit $code
