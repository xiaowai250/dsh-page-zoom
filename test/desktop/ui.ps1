# Small UI driver for the running DeepSeek Harness window.
#
#   powershell -NoProfile -File ui.ps1 -Max
#   powershell -NoProfile -File ui.ps1 -Click 700,486
#   powershell -NoProfile -File ui.ps1 -Wheel 900,600,-6
#
# The wincu computer-use tool refuses pointer input to the DSH host window, so
# this goes through user32 directly. ASCII only for Windows PowerShell 5.1.
param(
  [switch]$Max,
  [string]$Click,
  [string]$Wheel,
  [switch]$Foreground
)

$ErrorActionPreference = 'Stop'

Add-Type -Namespace DshUi -Name Native -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool SetForegroundWindow(System.IntPtr h);
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool ShowWindow(System.IntPtr h, int c);
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern void mouse_event(uint f, int dx, int dy, int d, System.UIntPtr e);
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
[System.Runtime.InteropServices.StructLayout(System.Runtime.InteropServices.LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }
'@

$proc = Get-Process -Name 'DeepSeek Harness' -ErrorAction SilentlyContinue |
  Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
if ($null -eq $proc) { Write-Output 'no-window'; exit 1 }
$hwnd = $proc.MainWindowHandle

if ($Max) {
  [DshUi.Native]::ShowWindow($hwnd, 3) | Out-Null
  Start-Sleep -Milliseconds 500
}
if ($Foreground) {
  try { (New-Object -ComObject WScript.Shell).AppActivate($proc.Id) | Out-Null } catch {}
  Start-Sleep -Milliseconds 200
  # Windows refuses SetForegroundWindow from a background process; a synthetic
  # Alt press lifts that restriction for the next call.
  Add-Type -Namespace DshUi -Name K -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint f, System.UIntPtr e);
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern System.IntPtr GetForegroundWindow();
'@
  [DshUi.K]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero)
  [DshUi.K]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 80
  [DshUi.Native]::ShowWindow($hwnd, 9) | Out-Null
  [DshUi.Native]::SetForegroundWindow($hwnd) | Out-Null
  Start-Sleep -Milliseconds 350
  $fg = [DshUi.K]::GetForegroundWindow()
  Write-Output "foreground=$($fg.ToInt64()) target=$($hwnd.ToInt64()) match=$($fg -eq $hwnd)"
}

$origin = New-Object DshUi.Native+POINT
[DshUi.Native]::GetCursorPos([ref]$origin) | Out-Null

function Click-Point([int]$x, [int]$y) {
  [DshUi.Native]::SetCursorPos($x, $y) | Out-Null
  Start-Sleep -Milliseconds 120
  [DshUi.Native]::mouse_event(0x02, 0, 0, 0, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 40
  [DshUi.Native]::mouse_event(0x04, 0, 0, 0, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 250
}

if ($Click) {
  $parts = $Click.Split(',')
  Click-Point ([int]$parts[0]) ([int]$parts[1])
  Write-Output "clicked $($parts[0]),$($parts[1])"
}

if ($Wheel) {
  $parts = $Wheel.Split(',')
  $x = [int]$parts[0]; $y = [int]$parts[1]; $n = [int]$parts[2]
  [DshUi.Native]::SetCursorPos($x, $y) | Out-Null
  Start-Sleep -Milliseconds 150
  [DshUi.Native]::mouse_event(0x0800, 0, 0, ($n * 120), [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 500
  Write-Output "wheel $n at $x,$y"
}

[DshUi.Native]::SetCursorPos($origin.X, $origin.Y) | Out-Null
Write-Output "window=$($proc.Id) hwnd=$hwnd"
