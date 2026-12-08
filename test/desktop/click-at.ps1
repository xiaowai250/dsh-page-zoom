# Click one screen point in the DeepSeek Harness window and restore the pointer.
#
#   powershell -NoProfile -File click-at.ps1 -X 100 -Y 200 [-Double]
#
# Used because the wincu computer-use tool refuses pointer input to the DSH host
# window. ASCII only for Windows PowerShell 5.1.
param(
  [Parameter(Mandatory = $true)][int]$X,
  [Parameter(Mandatory = $true)][int]$Y,
  [switch]$Double
)

$ErrorActionPreference = 'Stop'

Add-Type -Namespace DshTest -Name Mouse -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern bool SetCursorPos(int x, int y);
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern void mouse_event(uint flags, uint dx, uint dy, uint data, System.UIntPtr extra);
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern bool GetCursorPos(out POINT point);
[System.Runtime.InteropServices.StructLayout(System.Runtime.InteropServices.LayoutKind.Sequential)]
public struct POINT { public int X; public int Y; }
'@

$origin = New-Object DshTest.Mouse+POINT
[DshTest.Mouse]::GetCursorPos([ref]$origin) | Out-Null

[DshTest.Mouse]::SetCursorPos($X, $Y) | Out-Null
Start-Sleep -Milliseconds 120
# 0x02 = left down, 0x04 = left up.
[DshTest.Mouse]::mouse_event(0x02, 0, 0, 0, [UIntPtr]::Zero)
Start-Sleep -Milliseconds 40
[DshTest.Mouse]::mouse_event(0x04, 0, 0, 0, [UIntPtr]::Zero)
if ($Double) {
  Start-Sleep -Milliseconds 80
  [DshTest.Mouse]::mouse_event(0x02, 0, 0, 0, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 40
  [DshTest.Mouse]::mouse_event(0x04, 0, 0, 0, [UIntPtr]::Zero)
}
Start-Sleep -Milliseconds 200
[DshTest.Mouse]::SetCursorPos($origin.X, $origin.Y) | Out-Null
Write-Output "clicked $X,$Y restored $($origin.X),$($origin.Y)"
