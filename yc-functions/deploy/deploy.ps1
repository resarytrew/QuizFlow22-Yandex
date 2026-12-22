# Compatibility entry point. Only the router may replace potok-api-quizzes.
param(
  [Parameter(Mandatory=$true)]
  [ValidateSet('api-router','cron-cleanup')]
  [string]$FunctionName,
  [string]$CloudFunctionName = '',
  [ValidateSet('index.handler')][string]$EntryPoint = 'index.handler',
  [ValidateSet('nodejs22')][string]$Runtime = 'nodejs22',
  [int]$Memory = 0,
  [int]$Timeout = 60,
  [string]$FolderId = $env:YC_FOLDER_ID,
  [string]$ServiceAccountId = '',
  [string]$LockboxSecretId = '',
  [switch]$Migrate
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$router = $FunctionName -eq 'api-router'
$target = if ($router) { 'potok-api-quizzes' } else { 'potok-cron-cleanup' }
$expectedMemory = if ($router) { 512 } else { 256 }
if (!$FolderId) { throw 'Set YC_FOLDER_ID or supply -FolderId' }
if ($CloudFunctionName -and $CloudFunctionName -cne $target) { throw "Expected target $target" }
if (($Memory -and $Memory -ne $expectedMemory) -or $Timeout -ne 60) { throw 'Unsupported resource overrides' }
if (!$router -and $Migrate) { throw 'Migrations require api-router' }

$priorFolder = $env:YC_FOLDER_ID
$priorAccount = $env:POTOK_EXPECT_ACCOUNT
$priorSecret = $env:POTOK_EXPECT_LOCKBOX
Push-Location $root
try {
  $env:YC_FOLDER_ID = $FolderId
  if ($ServiceAccountId) { $env:POTOK_EXPECT_ACCOUNT = $ServiceAccountId }
  if ($LockboxSecretId) { $env:POTOK_EXPECT_LOCKBOX = $LockboxSecretId }
  npm run "build:$($FunctionName.ToLowerInvariant())"
  if ($LASTEXITCODE -ne 0) { throw 'Function build failed' }
  if ($router) {
    $flags = @()
    if ($Migrate) {
      npm run build:admin-migration
      if ($LASTEXITCODE -ne 0) { throw 'Migration build failed' }
      $flags += '--migrate'
    }
    node ../deploy/api-release.mjs api @flags
    if ($LASTEXITCODE -ne 0) { throw 'API release failed' }
  } else {
    $ycPath = if ($env:YC_CLI) { $env:YC_CLI } else { 'yc' }
    & ../deploy/deploy-public-quiz-seo.ps1 -Yc $ycPath -CleanupOnly
  }
} finally {
  $env:YC_FOLDER_ID = $priorFolder
  $env:POTOK_EXPECT_ACCOUNT = $priorAccount
  $env:POTOK_EXPECT_LOCKBOX = $priorSecret
  Pop-Location
}
