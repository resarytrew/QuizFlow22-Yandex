param(
  [string]$Yc = 'yc',
  [string]$FunctionName = 'potok-auth-migration',
  [string]$SourceFunctionName = 'potok-api-quizzes'
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'yc-functions.ps1')
if ($FunctionName -eq $SourceFunctionName -or $FunctionName -in @('potok-api-quizzes','potok-public-quiz-seo','potok-cron-cleanup')) {
  throw 'The one-off migration requires an isolated function'
}
$repoRoot = Split-Path -Parent $PSScriptRoot
$functionRoot = Join-Path $repoRoot 'yc-functions'

Push-Location $functionRoot
try {
  npm run build:migrate-auth
  if ($LASTEXITCODE -ne 0) { throw 'Auth migration build failed' }
} finally { Pop-Location }

$latest = Get-CurrentVersion $SourceFunctionName
$secretArgs = @(Get-DatabaseBindingArgs $latest)
$existing = @(Invoke-YcJson @('serverless','function','list') | Where-Object name -eq $FunctionName)
if ($existing.Count -gt 1) { throw 'Ambiguous migration function' }
if (!$existing.Count) {
  $null = Invoke-YcJson @('serverless','function','create','--name',$FunctionName,'--description','One-off QuizFlow auth schema migration')
}

$dist = Join-Path $functionRoot 'dist\migrate-auth-schema'
$zip = Join-Path $functionRoot 'dist\migrate-auth-schema.zip'
if (Test-Path $zip) { Remove-Item -LiteralPath $zip }
Add-Type -AssemblyName System.IO.Compression.FileSystem
[System.IO.Compression.ZipFile]::CreateFromDirectory($dist, $zip)

$versionArgs = @('serverless','function','version','create','--function-name', $FunctionName,
  '--runtime','nodejs22','--entrypoint','index.handler','--memory','256m','--execution-timeout','120s',
  '--service-account-id', $latest.service_account_id,'--source-path', $zip) + $secretArgs
if ($latest.connectivity.network_id) { $versionArgs += @('--network-id', $latest.connectivity.network_id) }
$version = Invoke-YcJson $versionArgs
if (!$version.id) { throw 'Auth migration deployment failed' }

$result = Invoke-YcJson @('serverless','function','invoke',$FunctionName)
if ($result.statusCode -ne 200) { throw 'Auth migration invocation failed' }
$payload = $result.body | ConvertFrom-Json
if (!$payload.ok) { throw 'Auth migration did not report success' }
Write-Output ($payload | ConvertTo-Json -Depth 6)
