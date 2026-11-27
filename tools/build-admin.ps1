param([string]$ExistingStage='')
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
$reuse=-not [string]::IsNullOrWhiteSpace($ExistingStage)
if($reuse){
 $stage=[IO.Path]::GetFullPath($ExistingStage)
 $allowed=(Join-Path $root 'artifacts')+[IO.Path]::DirectorySeparatorChar
 if(-not $stage.StartsWith($allowed,[StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path (Join-Path $stage 'node_modules/vite/bin/vite.js'))){throw 'Invalid existing admin build stage'}
 robocopy (Join-Path $root 'source/admin/apps/web-antd/src') (Join-Path $stage 'apps/web-antd/src') /E /NFL /NDL /NJH /NJS | Out-Null
 if($LASTEXITCODE -ge 8){throw 'Admin incremental source staging failed'}
}else{
 $stage=Join-Path $root ('artifacts/admin-build-'+(Get-Date -Format 'yyyyMMddHHmmss'))
 New-Item -ItemType Directory -Path $stage | Out-Null
 robocopy (Join-Path $root 'source/admin') $stage /E /XD node_modules /NFL /NDL /NJH /NJS | Out-Null
 if($LASTEXITCODE -ge 8){throw 'Admin source staging failed'}
}
$env:VITE_APP_TITLE='AiTab '+[char]0x7BA1+[char]0x7406
$env:VITE_APP_NAMESPACE='ddlitab2331-admin'
$env:VITE_APP_STORE_SECURE_KEY='ddlitab-public-cache-not-a-credential'
$env:VITE_BASE='/admin/'
$env:VITE_GLOB_API_URL='/dtab'
$env:VITE_ROUTER_HISTORY='hash'
$env:VITE_COMPRESS='none'
$env:VITE_PWA='false'
$env:VITE_ARCHIVER='false'
$env:VITE_INJECT_APP_LOADING='true'
Set-Content (Join-Path $root 'artifacts/vben-import/current-build.txt') $stage
Push-Location $stage
try {
 if(-not $reuse){
  pnpm install --ignore-scripts --frozen-lockfile
  if($LASTEXITCODE -ne 0){throw 'Admin staged install failed'}
  pnpm -r run --if-present stub
  if($LASTEXITCODE -ne 0){throw 'Admin internal package build failed'}
 }
 Push-Location (Join-Path $stage 'apps/web-antd')
 try {
  node.exe (Join-Path $stage 'node_modules/vite/bin/vite.js') build --mode production
  if($LASTEXITCODE -ne 0){throw 'Admin app build failed'}
 } finally { Pop-Location }
 Write-Output "Admin build output: $stage/apps/web-antd/dist"
}finally{Pop-Location}
