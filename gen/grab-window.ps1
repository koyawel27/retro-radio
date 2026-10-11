# Captures ONLY the app window's own content (PrintWindow/PW_RENDERFULLCONTENT),
# so nothing else on screen — other apps, personal windows — can leak into the shot.
param([string]$Out = 'E:\Projects\retro-radio\docs\screenshot.png')

Add-Type -AssemblyName System.Windows.Forms,System.Drawing
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public struct RECT { public int L, T, R, B; }
public class Win32 {
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr hWnd, IntPtr hdcBlt, uint nFlags);
}
"@

$p = Get-Process retro-radio -ErrorAction Stop | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
if (-not $p) { Write-Output 'WINDOW NOT FOUND'; exit 1 }

$r = New-Object RECT
[Win32]::GetWindowRect($p.MainWindowHandle, [ref]$r) | Out-Null
$w = $r.R - $r.L; $hh = $r.B - $r.T
Write-Output ("rect {0},{1} {2}x{3}" -f $r.L, $r.T, $w, $hh)

$bmp = New-Object System.Drawing.Bitmap $w, $hh
$g = [System.Drawing.Graphics]::FromImage($bmp)
$hdc = $g.GetHdc()
$ok = [Win32]::PrintWindow($p.MainWindowHandle, $hdc, 2)   # 2 = PW_RENDERFULLCONTENT
$g.ReleaseHdc($hdc)
$g.Dispose()
if ($ok) { $bmp.Save($Out); Write-Output "saved $Out" }
else { Write-Output 'PrintWindow failed'; $bmp.Dispose(); exit 1 }
$bmp.Dispose()
