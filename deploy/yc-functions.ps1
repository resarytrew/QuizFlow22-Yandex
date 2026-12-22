# Shared helpers for the isolated PostgreSQL functions. Carry references only.
function Invoke-YcJson([string[]]$Arguments) {
  if ($env:YC_FOLDER_ID) { $Arguments += @('--folder-id', $env:YC_FOLDER_ID) }
  $result = & $Yc @Arguments --format json 2>$null
  if ($LASTEXITCODE -ne 0) { throw "Yandex CLI failed: $($Arguments[0..2] -join ' ')" }
  try { return ($result | ConvertFrom-Json -ErrorAction Stop) }
  catch { throw "Invalid Yandex CLI response: $($Arguments[0..2] -join ' ')" }
}

function Get-CurrentVersion([string]$Name) {
  $version = Invoke-YcJson @('serverless','function','version','get-by-tag','--function-name',$Name,'--tag','$latest')
  if (!$version.id) { throw "No active version for $Name" }
  return $version
}

function Get-DatabaseBindingArgs($Source) {
  if (!$Source.service_account_id) { throw 'Source service account is missing' }
  if ($env:POTOK_EXPECT_ACCOUNT -and $env:POTOK_EXPECT_ACCOUNT -cne $Source.service_account_id) {
    throw 'Source account mismatch'
  }
  foreach ($name in @('PG_HOST','PG_DATABASE','PG_USER','PG_PASSWORD','PG_CA_CERT','PG_PORT')) {
    $bindings = @($Source.secrets | Where-Object environment_variable -CEQ $name)
    if ($name -eq 'PG_PORT' -and !$bindings.Count -and !$Source.environment.PG_PORT) { continue }
    if ($bindings.Count -ne 1 -or $bindings[0].id -notmatch '^[A-Za-z0-9_-]+$' -or
        $bindings[0].key -notmatch '^[A-Za-z0-9_.-]+$') {
      throw "Missing or ambiguous Lockbox binding for $name"
    }
    $binding = $bindings[0]
    if ($env:POTOK_EXPECT_LOCKBOX -and $env:POTOK_EXPECT_LOCKBOX -cne $binding.id) {
      throw "Lockbox mismatch for $name"
    }
    $secret = "environment-variable=$name,id=$($binding.id),key=$($binding.key)"
    if ($binding.version_id) {
      if ($binding.version_id -notmatch '^[A-Za-z0-9_-]+$') { throw "Invalid Lockbox version for $name" }
      $secret += ",version-id=$($binding.version_id)"
    }
    '--secret'
    $secret
  }
}
