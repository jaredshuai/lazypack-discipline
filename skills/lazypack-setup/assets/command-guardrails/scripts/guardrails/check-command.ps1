# scripts/guardrails/check-command.ps1
# @version 0.1.0
#
# Windows PowerShell fail-closed PreToolUse hook wrapper for command-guardrails.
# Reads PreToolUse JSON from stdin and delegates to guardrails.mjs.
# If Node.js or guardrails.mjs is missing or fails, emits a deterministic
# fail-closed "ask" JSON decision instead of silently allowing.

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
  $escapedArgs = $argList | ForEach-Object {
    if ($_ -match '[\s"]') { '"' + ($_ -replace '"', '\"') + '"' } else { $_ }
  }
  $psi.Arguments = ($escapedArgs -join ' ')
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

  Write-Output $stdout.Trim()
  exit 0
} catch {
  Emit-FailClosed -Code 'FAIL_CLOSED_WRAPPER_ERROR' -Reason 'Fail-closed: unexpected error in PowerShell guardrail wrapper.'
}
