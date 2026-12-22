# Maintains the historical scope of this command: router and existing cron only.
param(
  [string]$FolderId = $env:YC_FOLDER_ID,
  [string]$ServiceAccountId = '',
  [string]$LockboxSecretId = '',
  [switch]$Migrate
)
$ErrorActionPreference = 'Stop'
if (!$FolderId) { throw 'Set YC_FOLDER_ID or supply -FolderId' }
Push-Location (Split-Path -Parent $PSScriptRoot)
try {
  npm ci
  if ($LASTEXITCODE -ne 0) { throw 'npm ci failed' }
  npm run build:shared
  if ($LASTEXITCODE -ne 0) { throw 'TypeScript check failed' }
} finally { Pop-Location }

$settings = @{ FolderId = $FolderId; ServiceAccountId = $ServiceAccountId; LockboxSecretId = $LockboxSecretId }
& "$PSScriptRoot/deploy.ps1" -FunctionName api-router -Migrate:$Migrate @settings
& "$PSScriptRoot/deploy.ps1" -FunctionName cron-cleanup @settings
