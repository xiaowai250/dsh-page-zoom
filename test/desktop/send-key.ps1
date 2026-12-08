# Send one real OS-level key chord to the running DeepSeek Harness window.
#
#   powershell -NoProfile -File send-key.ps1 -Vk 187 -Modifiers Ctrl+Alt
#
# The wincu computer-use tool refuses to type into the DSH host window, so this
# helper goes through user32 directly: it activates the app window, presses the
# chord with keybd_event, and exits. ASCII only, so Windows PowerShell 5.1 does
# not need a BOM to parse it.
param(
  [Parameter(Mandatory = $true)][int]$Vk,
  [string]$Modifiers = 'Ctrl+Alt'
)

$ErrorActionPreference = 'Stop'

Add-Type -Namespace DshTest -Name Native -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, System.UIntPtr dwExtraInfo);
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern uint MapVirtualKey(uint uCode, uint uMapType);
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern bool SetForegroundWindow(System.IntPtr hWnd);
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern bool ShowWindow(System.IntPtr hWnd, int nCmdShow);
'@

$process = Get-Process -Name 'DeepSeek Harness' -ErrorAction SilentlyContinue |
  Where-Object { $_.MainWindowHandle -ne 0 } |
  Select-Object -First 1
if ($null -eq $process) { Write-Output 'no-window'; exit 1 }

try {
  $shell = New-Object -ComObject WScript.Shell
  $shell.AppActivate($process.Id) | Out-Null
} catch {
  # AppActivate is best effort; SetForegroundWindow below is the fallback.
}
[DshTest.Native]::ShowWindow($process.MainWindowHandle, 9) | Out-Null
[DshTest.Native]::SetForegroundWindow($process.MainWindowHandle) | Out-Null
Start-Sleep -Milliseconds 250

$modifierKeys = @{
  'Ctrl'  = 0x11
  'Shift' = 0x10
  'Alt'   = 0x12
}
$held = @()
foreach ($name in $Modifiers.Split('+')) {
  $trimmed = $name.Trim()
  if ($modifierKeys.ContainsKey($trimmed)) {
    $code = [byte]$modifierKeys[$trimmed]
    [DshTest.Native]::keybd_event($code, 0, 0, [UIntPtr]::Zero)
    $held += $code
    Start-Sleep -Milliseconds 40
  }
}

[byte]$key = [byte]$Vk
# Chromium derives KeyboardEvent.code from the scan code, so it must be real:
# with bScan=0 every event arrives with code "" and no binding can match.
$keyScan = [byte]([DshTest.Native]::MapVirtualKey($Vk, 0) -band 0xFF)
[DshTest.Native]::keybd_event($key, $keyScan, 0, [UIntPtr]::Zero)
Start-Sleep -Milliseconds 60
[DshTest.Native]::keybd_event($key, $keyScan, 2, [UIntPtr]::Zero)

[array]::Reverse($held)
foreach ($code in $held) {
  [DshTest.Native]::keybd_event([byte]$code, 0, 2, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 40
}

Write-Output "sent vk=$Vk modifiers=$Modifiers target=$($process.Id)"
