# Paste text into the focused control of the DeepSeek Harness window.
#
#   powershell -NoProfile -File paste.ps1 -Text "界面"
#
# Chinese cannot be typed with keybd_event, so this puts the text on the
# clipboard and sends Ctrl+V. ASCII only for Windows PowerShell 5.1.
param([Parameter(Mandatory = $true)][string]$Text)

$ErrorActionPreference = 'Stop'

Add-Type -Namespace DshPaste -Name K -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint f, System.UIntPtr e);
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern uint MapVirtualKey(uint code, uint map);
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool SetForegroundWindow(System.IntPtr h);
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool ShowWindow(System.IntPtr h, int c);
'@

$proc = Get-Process -Name 'DeepSeek Harness' -ErrorAction SilentlyContinue |
  Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
if ($null -eq $proc) { Write-Output 'no-window'; exit 1 }

Set-Clipboard -Value $Text
try { (New-Object -ComObject WScript.Shell).AppActivate($proc.Id) | Out-Null } catch {}
Start-Sleep -Milliseconds 200
[DshPaste.K]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero)
[DshPaste.K]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)
[DshPaste.K]::ShowWindow($proc.MainWindowHandle, 9) | Out-Null
[DshPaste.K]::SetForegroundWindow($proc.MainWindowHandle) | Out-Null
Start-Sleep -Milliseconds 350

# Ctrl+V
[DshPaste.K]::keybd_event(0x11, 0, 0, [UIntPtr]::Zero)
Start-Sleep -Milliseconds 50
$scan = [byte]([DshPaste.K]::MapVirtualKey(0x56, 0) -band 0xFF)
[DshPaste.K]::keybd_event(0x56, $scan, 0, [UIntPtr]::Zero)
Start-Sleep -Milliseconds 60
[DshPaste.K]::keybd_event(0x56, $scan, 2, [UIntPtr]::Zero)
Start-Sleep -Milliseconds 40
[DshPaste.K]::keybd_event(0x11, 0, 2, [UIntPtr]::Zero)
Start-Sleep -Milliseconds 500
Write-Output "pasted '$Text' into $($proc.Id)"
