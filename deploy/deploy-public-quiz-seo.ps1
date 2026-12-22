# Deploy the isolated read-only renderer; never replace the application API.
param(
  [string]$Yc = 'yc',
  [string]$SourceFunction = 'potok-api-quizzes',
  [switch]$IncludeCleanup,
  [switch]$CleanupOnly
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'yc-functions.ps1')
if ($CleanupOnly -and $IncludeCleanup) { throw 'Choose only one cleanup mode' }

function Write-ReleaseRecord([string]$Line) {
  Write-Host $Line
  if ($env:GITHUB_STEP_SUMMARY) { Add-Content -Path $env:GITHUB_STEP_SUMMARY -Value $Line }
}

$source = Get-CurrentVersion $SourceFunction
$secretArgs = @(Get-DatabaseBindingArgs $source)
$functions = Invoke-YcJson @('serverless','function','list')

function Publish-DatabaseFunction([string]$Name, [string]$BuildName, [string]$Timeout) {
  $bundle = Join-Path $PSScriptRoot "../yc-functions/dist/$BuildName/index.js"
  if (!(Test-Path -LiteralPath $bundle)) { throw "Missing built function $BuildName" }
  $target = $functions | Where-Object name -eq $Name
  if (@($target).Count -gt 1) { throw "Ambiguous function $Name" }
  $network = $source.connectivity.network_id
  $account = $source.service_account_id
  if ($target) {
    $prior = Get-CurrentVersion $Name
    Write-ReleaseRecord "Previous $Name version $($prior.id)"
    if ($prior.connectivity.network_id) { $network = $prior.connectivity.network_id }
    if ($prior.service_account_id) { $account = $prior.service_account_id }
  } elseif ($BuildName -eq 'cron-cleanup') {
    if ($CleanupOnly) { throw 'No potok-cron-cleanup function' }
    Write-Warning 'No potok-cron-cleanup function. Check the scheduled trigger and backups manually.'
    return
  } else {
    $target = Invoke-YcJson @('serverless','function','create','--name',$Name)
  }
  $zip = Join-Path $PSScriptRoot "../yc-functions/dist/$BuildName.zip"
  Compress-Archive -LiteralPath $bundle -DestinationPath $zip -Force
  $versionArgs = @('serverless','function','version','create','--function-id',$target.id,
    '--runtime','nodejs22','--entrypoint','index.handler','--memory','256m',
    '--execution-timeout',$Timeout,'--service-account-id',$account,'--source-path',$zip)
  $versionArgs += $secretArgs
  if ($network) { $versionArgs += @('--network-id', $network) }
  $version = Invoke-YcJson $versionArgs
  if (!$version.id) { throw "No version ID returned for $Name" }
  Write-ReleaseRecord "New $Name version $($version.id)"
  return $target
}

if ($CleanupOnly) {
  $null = Publish-DatabaseFunction 'potok-cron-cleanup' 'cron-cleanup' '60s'
  return
}
$function = Publish-DatabaseFunction 'potok-public-quiz-seo' 'public-quiz-seo' '20s'
if ($IncludeCleanup) { $null = Publish-DatabaseFunction 'potok-cron-cleanup' 'cron-cleanup' '60s' }
$specPath = Join-Path $PSScriptRoot '../yc-functions/dist/public-seo-gateway.yaml'
$spec = @"
openapi: 3.0.0
info:
  title: Potok public quiz pages
  version: 1.0.0
paths:
  /quizzes:
    x-yc-apigateway-any-method:
      x-yc-apigateway-integration:
        type: cloud-functions
        payload_format_version: '1.0'
        function_id: $($function.id)
        service_account_id: $($source.service_account_id)
  /quizzes/:
    x-yc-apigateway-any-method:
      x-yc-apigateway-integration:
        type: cloud-functions
        payload_format_version: '1.0'
        function_id: $($function.id)
        service_account_id: $($source.service_account_id)
  /quizzes/{path+}:
    x-yc-apigateway-any-method:
      parameters:
        - in: path
          name: path
          schema:
            type: string
          required: true
      x-yc-apigateway-integration:
        type: cloud-functions
        payload_format_version: '1.0'
        function_id: $($function.id)
        service_account_id: $($source.service_account_id)
"@
[IO.File]::WriteAllText($specPath, $spec)
$gateways = Invoke-YcJson @('serverless','api-gateway','list')
$gateway = $gateways | Where-Object name -eq 'potok-public-quiz-seo'
if (@($gateway).Count -gt 1) { throw 'Ambiguous SEO gateway' }
$action = if ($gateway) { 'update' } else { 'create' }
$gateway = Invoke-YcJson @('serverless','api-gateway',$action,'--name','potok-public-quiz-seo','--spec',$specPath)
if (!$gateway.domain) { throw 'SEO gateway missing domain' }
Write-ReleaseRecord "Gateway: https://$($gateway.domain)/quizzes/index.html"
