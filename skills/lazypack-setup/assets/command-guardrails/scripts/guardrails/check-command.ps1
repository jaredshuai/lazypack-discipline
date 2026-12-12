# scripts/guardrails/check-command.ps1
# @version 0.1.0
#
# Windows PowerShell fail-closed PreToolUse hook wrapper for command-guardrails.
# Reads PreToolUse JSON from stdin and delegates to guardrails.mjs.
# If Node.js or guardrails.mjs is missing, fails, or emits a non-decision
# envelope, emits a deterministic fail-closed "ask" JSON decision.

[CmdletBinding()]
param(
  [Parameter(ValueFromRemainingArguments = $true)]
  [string[]]$ForwardArgs
)

$ErrorActionPreference = 'Stop'

function Emit-FailClosed {
  param(
    [string]$Code,
    [string]$Reason
  )
  $payload = [ordered]@{
    schema = 'lazypack-guardrails/1'
    decision = 'ask'
    code = $Code
    reason = $Reason
    hookSpecificOutput = [ordered]@{
      hookEventName = 'PreToolUse'
      permissionDecision = 'ask'
      permissionDecisionReason = $Reason
    }
  }
  Write-Output ($payload | ConvertTo-Json -Compress -Depth 4)
  exit 0
}

function Format-Win32Arg {
  param([string]$Arg)
  if ($null -eq $Arg -or $Arg.Length -eq 0) { return '""' }
  if ($Arg -notmatch '[\s"]') { return $Arg }
  # Full Win32 CommandLineToArgvW quoting: double backslashes before quotes and before closing quote.
  $escaped = [regex]::Replace($Arg, '(\\*)"', '$1$1\"')
  $escaped = [regex]::Replace($escaped, '(\\+)$', '$1$1')
  return '"' + $escaped + '"'
}

function Test-DecisionEnvelope {
  param([string]$RawText)
  if ([string]::IsNullOrWhiteSpace($RawText)) { return $false }
  try {
    $d = $RawText.Trim() | ConvertFrom-Json -ErrorAction Stop
    if ($null -eq $d -or $d -is [System.Array]) { return $false }
    if ($d.schema -ne 'lazypack-guardrails/1') { return $false }
    if ($d.decision -notin @('allow', 'ask', 'deny')) { return $false }
    if (-not ($d.code -is [string]) -or -not ($d.reason -is [string])) { return $false }
    if ($d.decision -eq 'allow') {
      if ($null -ne $d.hookSpecificOutput -and $d.hookSpecificOutput.permissionDecision -eq 'allow') {
        return $false
      }
      return $true
    }
    if ($null -eq $d.hookSpecificOutput -or $d.hookSpecificOutput.permissionDecision -ne $d.decision) {
      return $false
    }
    return $true
  } catch {
    return $false
  }
}

try {
  $nodeCmd = Get-Command node -ErrorAction SilentlyContinue
  if (-not $nodeCmd) {
    Emit-FailClosed -Code 'FAIL_CLOSED_NO_NODE' -Reason 'Fail-closed: node runtime not found on PATH.'
  }

  $engine = if ($env:LAZYPACK_GUARDRAILS_ENGINE) {
    $env:LAZYPACK_GUARDRAILS_ENGINE
  } else {
    Join-Path $PSScriptRoot 'guardrails.mjs'
  }

  if (-not (Test-Path -LiteralPath $engine -PathType Leaf)) {
    Emit-FailClosed -Code 'FAIL_CLOSED_HELPER_MISSING' -Reason 'Fail-closed: guardrails.mjs helper script is missing.'
  }
  $engineItem = Get-Item -LiteralPath $engine -Force
  if ($engineItem.Attributes -band [IO.FileAttributes]::ReparsePoint) {
    Emit-FailClosed -Code 'FAIL_CLOSED_HELPER_MISSING' -Reason 'Fail-closed: guardrails.mjs helper script is a symlink or reparse point.'
  }

  $stdinText = [Console]::In.ReadToEnd()

  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = $nodeCmd.Source
  $argList = @($engine, 'hook')
  if ($ForwardArgs) { $argList += $ForwardArgs }

  if ($null -ne $psi.PSObject.Properties['ArgumentList']) {
    foreach ($a in $argList) {
      [void]$psi.ArgumentList.Add($a)
    }
  } else {
    $psi.Arguments = (($argList | ForEach-Object { Format-Win32Arg $_ }) -join ' ')
  }

  $psi.UseShellExecute = $false
  $psi.RedirectStandardInput = $true
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  $psi.StandardOutputEncoding = [System.Text.Encoding]::UTF8
  $psi.StandardErrorEncoding = [System.Text.Encoding]::UTF8

  $proc = [System.Diagnostics.Process]::Start($psi)
  $stderrTask = $proc.StandardError.ReadToEndAsync()
  $proc.StandardInput.Write($stdinText)
  $proc.StandardInput.Close()
  $stdout = $proc.StandardOutput.ReadToEnd()
  $null = $stderrTask.GetAwaiter().GetResult()
  $proc.WaitForExit()

  if ($proc.ExitCode -ne 0 -or [string]::IsNullOrWhiteSpace($stdout)) {
    Emit-FailClosed -Code 'FAIL_CLOSED_RUNNER_ERROR' -Reason 'Fail-closed: guardrails.mjs exited abnormally.'
  }

  $trimmedOut = $stdout.Trim()
  if (-not (Test-DecisionEnvelope -RawText $trimmedOut)) {
    Emit-FailClosed -Code 'FAIL_CLOSED_INVALID_OUTPUT' -Reason 'Fail-closed: guardrails.mjs returned a non-decision output.'
  }

  Write-Output $trimmedOut
  exit 0
} catch {
  Emit-FailClosed -Code 'FAIL_CLOSED_WRAPPER_ERROR' -Reason 'Fail-closed: unexpected error in PowerShell guardrail wrapper.'
}
