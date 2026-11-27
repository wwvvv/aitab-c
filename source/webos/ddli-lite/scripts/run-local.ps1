$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
Set-Location $root
$mutex=[Threading.Mutex]::new($false,'Local\DDLI-Lite-Local-18138')
if(-not $mutex.WaitOne(0)){exit 0}
try {
  while($true){
    try {
      $config=Get-Content (Join-Path $root '.env.local') -Raw | ConvertFrom-Json
      foreach($key in @('DDLI_LITE_MODE','DDLI_LITE_ORIGIN','DDLI_LITE_DATABASE_URL','DDLI_LITE_CSRF_SECRET')){
        [Environment]::SetEnvironmentVariable($key,$config.$key,'Process')
      }
      & node (Join-Path $PSScriptRoot 'serve-local.mjs') --native-stage (Join-Path $root '.local/native') --defaults (Join-Path $root '../itab-probe/native-defaults.json') >> (Join-Path $root '.local/server.log') 2>&1
    } catch { Add-Content (Join-Path $root '.local/server.log') ('Local service retry at '+(Get-Date -Format o)) }
    Start-Sleep -Seconds 5
  }
} finally { $mutex.ReleaseMutex();$mutex.Dispose() }
