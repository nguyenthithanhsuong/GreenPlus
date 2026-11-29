# GreenPlus local preflight mirrors required GitHub CI commands where safe.
# It intentionally never pushes images, edits remote Supabase, resets DBs or removes volumes.
[CmdletBinding()]
param(
  [ValidateSet('Quick', 'Web', 'Full')][string]$Mode = 'Full',
  [ValidateSet('all', 'admin', 'client', 'shipper')][string]$App = 'all',
  [switch]$SkipNpmCi,
  [switch]$SkipBrowserInstall,
  [switch]$IncludeActionlint,
  [switch]$IncludeDockerReadOnly,
  [switch]$IncludeSupabaseLocal,
  [switch]$IncludeAI,
  [switch]$IncludeDockerBuild
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$root = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$reportDir = Join-Path $root 'artifacts\testing\local-ci-parity'
$steps = New-Object 'System.Collections.Generic.List[object]'
$start = Get-Date
$oldLocation = Get-Location
$oldEnv = @{}
$ciEnv = @{
  CI = 'true'
  NEXT_TELEMETRY_DISABLED = '1'
  NEXT_PUBLIC_SUPABASE_URL = 'https://ci-placeholder.supabase.co'
  NEXT_PUBLIC_SUPABASE_ANON_KEY = 'ci-placeholder-anon-key'
  SUPABASE_SERVICE_ROLE_KEY = 'ci-placeholder-service-role-only'
  AUTH_HANDOFF_SECRET = 'ci-only-shared-session-key-not-for-production-2026'
  SENTRY_SUPPRESS_GLOBAL_ERROR_HANDLER_FILE_WARNING = '1'
}
foreach ($key in $ciEnv.Keys) {
  $oldEnv[$key] = [Environment]::GetEnvironmentVariable($key, 'Process')
  [Environment]::SetEnvironmentVariable($key, $ciEnv[$key], 'Process')
}

function Add-Skip {
  param([string]$Group, [string]$Name, [string]$Reason)
  $steps.Add([pscustomobject]@{ group=$Group; step=$Name; status='SKIPPED'; seconds=0; note=$Reason })
  Write-Host "[SKIP] $Group / $Name - $Reason" -ForegroundColor Yellow
}
function Invoke-Step {
  param([string]$Group, [string]$Name, [string]$Exe, [string[]]$CommandArgs, [string]$WorkDir = $root)
  $command = Get-Command $Exe -ErrorAction SilentlyContinue
  if (-not $command) {
    $steps.Add([pscustomobject]@{ group=$Group; step=$Name; status='FAIL'; seconds=0; note="Executable not found: $Exe" })
    Write-Host "[FAIL] $Group / $Name - missing $Exe" -ForegroundColor Red
    return $false
  }
  Write-Host "`n>>> $Group / $Name" -ForegroundColor Cyan
  Write-Host ("    " + $Exe + ' ' + ($CommandArgs -join ' '))
  $watch = [System.Diagnostics.Stopwatch]::StartNew()
  $exitCode = 0
  try {
    Push-Location $WorkDir
    try {
      $global:LASTEXITCODE = 0
      # Send process output to the host: callers must receive only the boolean status.
      & $Exe @CommandArgs 2>&1 | Out-Host
      $exitCode = [int]$global:LASTEXITCODE
    } finally { Pop-Location }
  } catch {
    $exitCode = 1
    Write-Host ("    Process error: " + $_.Exception.Message) -ForegroundColor Red
  }
  $watch.Stop()
  $status = if ($exitCode -eq 0) { 'PASS' } else { 'FAIL' }
  $steps.Add([pscustomobject]@{ group=$Group; step=$Name; status=$status; seconds=[math]::Round($watch.Elapsed.TotalSeconds,2); note="exit $exitCode" })
  $color = if ($exitCode -eq 0) {'Green'} else {'Red'}
  Write-Host "[$status] $Group / $Name ($([math]::Round($watch.Elapsed.TotalSeconds,1))s)" -ForegroundColor $color
  return ($exitCode -eq 0)
}
function Test-FilesExist {
  param([string[]]$Paths)
  foreach ($path in $Paths) {
    if (-not (Test-Path (Join-Path $root $path))) { return $false }
  }
  return $true
}
function NodeTests {
  param([string]$Group, [string]$Name, [string]$Directory, [string]$Pattern, [switch]$StripTypes)
  $files = @(Get-ChildItem -LiteralPath (Join-Path $root $Directory) -Filter $Pattern -File -ErrorAction SilentlyContinue |
    Sort-Object Name | ForEach-Object { Join-Path $Directory $_.Name })
  if ($files.Count -eq 0) {
    $steps.Add([pscustomobject]@{ group=$Group; step=$Name; status='FAIL'; seconds=0; note='No matching tests found' })
    return $false
  }
  $args = @()
  if ($StripTypes) { $args += '--experimental-strip-types' }
  $args += '--test'
  $args += $files
  return (Invoke-Step -Group $Group -Name $Name -Exe 'node' -CommandArgs $args)
}
function Write-Report {
  New-Item -ItemType Directory -Path $reportDir -Force | Out-Null
  $passCount = @($steps | Where-Object status -eq 'PASS').Count
  $failCount = @($steps | Where-Object status -eq 'FAIL').Count
  $skipCount = @($steps | Where-Object status -eq 'SKIPPED').Count
  $duration = [math]::Round(((Get-Date) - $start).TotalSeconds,2)
  $overall = if ($failCount -gt 0) { 'FAIL' } elseif ($skipCount -gt 0) { 'PARTIAL' } else { 'PASS' }
  $report = [ordered]@{
    title='GreenPlus local GitHub Actions preflight'; mode=$Mode; app=$App
    started=$start.ToString('o'); finished=(Get-Date).ToString('o'); duration_seconds=$duration
    overall=$overall; passed=$passCount; failed=$failCount; skipped=$skipCount
    warning='Windows local preflight is not identical to ubuntu-latest GitHub Actions. SKIPPED gates have not been verified.'
    remote_writes_performed=$false; steps=@($steps.ToArray())
  }
  $report | ConvertTo-Json -Depth 10 | Set-Content -Path (Join-Path $reportDir 'report.json') -Encoding UTF8
  $lines = New-Object 'System.Collections.Generic.List[string]'
  $lines.Add('# GreenPlus local CI preflight')
  $lines.Add('')
  $lines.Add("Mode: **$Mode**; app: **$App**; result: **$overall**; PASS: $passCount; FAIL: $failCount; SKIPPED: $skipCount")
  $lines.Add('')
  $lines.Add('> Windows execution does not certify Ubuntu GitHub Actions parity. Skipped gates are not PASS. No remote writes.')
  $lines.Add('')
  $lines.Add('| Gate | Step | Result | Seconds | Note |')
  $lines.Add('|---|---|---|---:|---|')
  foreach ($item in $steps) {
    $safeNote = $item.note -replace '\|','/'
    $lines.Add("| $($item.group) | $($item.step) | $($item.status) | $($item.seconds) | $safeNote |")
  }
  $lines | Set-Content -Path (Join-Path $reportDir 'report.md') -Encoding UTF8
  Write-Host "`n========== LOCAL CI: $overall ==========" -ForegroundColor $(if ($failCount -gt 0) {'Red'} else {'Yellow'})
  Write-Host "PASS=$passCount FAIL=$failCount SKIPPED=$skipCount  elapsed=${duration}s"
  Write-Host "Report: $reportDir\report.md"
  Write-Host 'GitHub ubuntu-latest, disposable Docker DB and local Supabase reset are not automatically reproduced.'
  return $failCount
}

try {
  Set-Location $root
  Write-Host "GreenPlus local CI preflight | mode=$Mode app=$App | root=$root" -ForegroundColor Cyan
  $nodeCmd = Get-Command node -ErrorAction SilentlyContinue
  $nodeVersion = if ($nodeCmd) { (& node --version) } else { '' }
  if ($nodeVersion -notmatch '^v24\.') {
    $steps.Add([pscustomobject]@{group='Prerequisite';step='Node.js 24 as in GitHub Actions';status='FAIL';seconds=0;note="Installed: $nodeVersion; install Node 22"})
    throw 'Node.js 24 required for CI parity.'
  }
  $steps.Add([pscustomobject]@{group='Prerequisite';step='Node.js 24';status='PASS';seconds=0;note=$nodeVersion})

  # Fast, source-only contracts. No Docker DB or Supabase Cloud writes.
  if ($IncludeActionlint) {
    [void](Invoke-Step -Group 'CI Rules' -Name 'Actionlint container' -Exe 'docker' -CommandArgs @('run','--rm','-v',"${root}:/repo",'--workdir','/repo','rhysd/actionlint:1.7.12','-color'))
  } else { Add-Skip 'CI Rules' 'actionlint' 'Use -IncludeActionlint to check workflow YAML with the same pinned image as CI' }
  [void](Invoke-Step 'CI Rules' 'CI and external checks tests' 'node' @('--test','tests/ci-pipeline.test.mjs'))
  [void](Invoke-Step 'CI Rules' 'Required files / Dockerfile safety' 'node' @('scripts/ci/validate-ci.mjs'))
  [void](Invoke-Step 'CI Rules' 'Immutable Supabase migration policy' 'node' @('scripts/ci/supabase-migration-gate.mjs','--static'))
  [void](Invoke-Step 'CI Rules' 'Storage contract' 'node' @('scripts/ci/check-storage.mjs'))
  [void](Invoke-Step 'CI Rules' 'Docker three-tier static parity' 'node' @('scripts/ci/three-tier-parity-audit.mjs','--static'))
  [void](Invoke-Step 'CI Rules' 'Migration and tier contract tests' 'node' @('--test','tests/ci-migration-safety.test.mjs'))

  if ($Mode -eq 'Quick') {
    Add-Skip 'Frontend CI' 'Web checks & browser E2E' 'Quick mode only'
    Add-Skip 'Backend CI' 'Root and HTTP tests, dependency gate' 'Quick mode only'
  } else {
    $apps = if ($App -eq 'all') { @('admin','client','shipper') } else { @($App) }
    if (-not $SkipNpmCi) {
      $installed = Invoke-Step 'Prerequisite' 'npm ci (exact locked dependencies)' 'npm' @('ci')
    } else {
      $installed = Test-Path (Join-Path $root 'node_modules')
      if ($installed) { Add-Skip 'Prerequisite' 'npm ci' 'Requested -SkipNpmCi; using current node_modules (not exact CI installation)' }
      else {
        $steps.Add([pscustomobject]@{group='Prerequisite';step='node_modules';status='FAIL';seconds=0;note='Cannot skip npm ci when node_modules is missing'})
      }
    }
    if ($installed) {
      $built = @{}
      foreach ($appName in $apps) {
        $group = "${appName} CI"
        $workspace = "web-${appName}"
        $lint = Invoke-Step $group 'ESLint' 'npm' @('run','lint','-w',$workspace)
        # GitHub CI still runs typecheck when lint fails; do the same.
        $types = Invoke-Step $group 'TypeScript typecheck' 'npm' @('run','typecheck','-w',$workspace)
        if ($appName -eq 'client') {
          if ($lint -and $types) { [void](NodeTests $group 'Client multi-tenant tests' 'web-client/tests' '*.test.mjs' -StripTypes) }
          else { Add-Skip $group 'Client tests' 'Blocked by lint/typecheck like GitHub Actions' }
        }
        if ($appName -eq 'shipper') {
          if ($lint -and $types) { [void](Invoke-Step $group 'Shipper unit/integration' 'npm' @('test','-w','web-shipper')) }
          else { Add-Skip $group 'Shipper unit/integration' 'Blocked by lint/typecheck like GitHub Actions' }
        }
        if ($lint -and $types) { $built[$appName] = Invoke-Step $group 'Production Next.js build' 'npm' @('run','build','-w',$workspace) }
        else { $built[$appName] = $false; Add-Skip $group 'Production Next.js build' 'Blocked by lint/typecheck like GitHub Actions' }
      }
      $canRunE2E = $true
      if (-not $SkipBrowserInstall) {
        $canRunE2E = Invoke-Step 'Browser E2E' 'Install Playwright Chromium' 'npx' @('playwright','install','chromium')
      } else { Add-Skip 'Browser E2E' 'Install Chromium' 'Requested -SkipBrowserInstall; browser must already be installed' }
      foreach ($appName in $apps) {
        if (-not $built[$appName] -or -not $canRunE2E) {
          Add-Skip "${appName} CI" 'Browser E2E' 'Requires passing production build and browser installation'
          continue
        }
        if ($appName -eq 'shipper') {
          [void](Invoke-Step 'shipper CI' 'Shipper Playwright E2E (production build)' 'npm' @('run','test:e2e','-w','web-shipper'))
        } else {
          [Environment]::SetEnvironmentVariable('GREENPLUS_E2E_APP',$appName,'Process')
          try {
            [void](Invoke-Step "${appName} CI" 'Cross-app Playwright E2E (production build)' 'npx' @('playwright','test','--config=playwright.ci.config.mts'))
          } finally { [Environment]::SetEnvironmentVariable('GREENPLUS_E2E_APP',$null,'Process') }
        }
      }
    } else { Add-Skip 'Frontend CI' 'lint/typecheck/build/E2E' 'npm ci did not complete; dependencies unavailable' }
  }
  if ($Mode -eq 'Full') {
    if ($installed) { [void](NodeTests 'Backend CI' 'Root unit and security tests' 'tests' '*.test.mjs' -StripTypes) }
    else { Add-Skip 'Backend CI' 'Root unit and security tests' 'npm ci did not complete' }
    [void](Invoke-Step 'Backend CI' 'Pinned Next.js version' 'node' @('scripts/ci/dependency-version-gate.mjs'))
    [void](Invoke-Step 'Backend CI' 'Production dependency audit' 'node' @('scripts/ci/dependency-audit.mjs'))
    [void](NodeTests 'Backend CI' 'HTTP integration' 'tests/integration' '*.test.mjs' -StripTypes)
    foreach ($path in @('docker/three-tier/gateway/server.mjs','scripts/three-tier-docker.mjs','scripts/repair-three-tier-commerce.mjs','scripts/test-three-tier-transactions.mjs','scripts/test-three-tier-lifecycle.mjs')) {
      [void](Invoke-Step 'Backend CI' "Syntax $path" 'node' @('--check',$path))
    }
    [void](Invoke-Step 'Services CI' 'Offline service probes' 'node' @('--test','tests/ci-pipeline.test.mjs'))
    [void](Invoke-Step 'Docker DB CI' 'Canonical PG17 plan, no writes' 'npm' @('run','docker:three-tier:full-plan'))
    if ($IncludeDockerReadOnly) {
      [void](Invoke-Step 'Docker DB CI' 'Check existing Docker 3-tier (read-only)' 'npm' @('run','docker:three-tier:check'))
      [void](Invoke-Step 'Docker DB CI' 'PG17 full-check (read-only)' 'npm' @('run','docker:three-tier:full-check'))
    } else { Add-Skip 'Docker DB CI' 'Disposable up/migrations/rollback tests' 'Not run: CI uses disposable Linux volumes; will not touch local persistent Docker data' }
    if ($IncludeSupabaseLocal) {
      [void](Invoke-Step 'Supabase DB CI' 'pgTAP on already-running LOCAL Supabase' 'npx' @('--yes','supabase@2','test','db'))
    } else { Add-Skip 'Supabase DB CI' 'Local Supabase reset + pgTAP' 'Not run: reset is destructive; enable -IncludeSupabaseLocal for tests only (no reset)' }
    if ($IncludeAI) {
      [Environment]::SetEnvironmentVariable('PYTHONPATH','services/ai-assist','Process')
      [Environment]::SetEnvironmentVariable('AI_SERVICE_KEY','ci-only-private-ai-key-2026-not-production','Process')
      try { [void](Invoke-Step 'AI Assist CI' 'Python pytest' 'python' @('-m','pytest','-q','services/ai-assist/tests')) }
      finally {
        [Environment]::SetEnvironmentVariable('PYTHONPATH',$null,'Process')
        [Environment]::SetEnvironmentVariable('AI_SERVICE_KEY',$null,'Process')
      }
    } else { Add-Skip 'AI Assist CI' 'Python API tests and service container' 'Enable -IncludeAI; Python is optional on Windows' }
    if ($IncludeDockerBuild) {
      foreach ($appName in @('admin','client','shipper')) {
        [void](Invoke-Step 'Docker Build' "Local web-${appName} image" 'docker' @('build','--file',"web-${appName}/Dockerfile",'--build-arg','NEXT_PUBLIC_SUPABASE_URL=https://ci-placeholder.supabase.co','--build-arg','NEXT_PUBLIC_SUPABASE_ANON_KEY=ci-placeholder-anon-key','--tag',"greenplus/web-${appName}:ci-local",'.'))
      }
      [void](Invoke-Step 'Docker Build' 'Local AI image' 'docker' @('build','--tag','greenplus/ai-assist:ci-local','services/ai-assist'))
      Add-Skip 'Docker Build' 'Image smoke/publish' 'No GHCR publish; smoke requires isolated disposable container names and Linux bash'
    } else { Add-Skip 'Docker Build' 'Web and AI images, smoke, GHCR publish' 'Enable -IncludeDockerBuild for local image builds only; never auto-publish' }
    Add-Skip 'Services CI' 'Live provider and gateway probes' 'Require real GitHub secrets and branch context; never imitate PASS'
  }
} catch {
  Write-Host ("Local CI preflight aborted: " + $_.Exception.Message) -ForegroundColor Red
  if (@($steps | Where-Object status -eq 'FAIL').Count -eq 0) {
    $steps.Add([pscustomobject]@{group='Runner';step='Unexpected exception';status='FAIL';seconds=0;note=$_.Exception.Message})
  }
} finally {
  $failed = Write-Report
  foreach ($key in $ciEnv.Keys) { [Environment]::SetEnvironmentVariable($key, $oldEnv[$key], 'Process') }
  Set-Location $oldLocation
}
if ($failed -gt 0) { exit 1 }
exit 0
