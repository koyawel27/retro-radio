param([string]$OutDir = 'E:\Projects\retro-radio\gen')

Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @"
using System;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public struct RECT { public int L, T, R, B; }
public class WinEnum {
  public delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr lParam);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowTextW(IntPtr h, StringBuilder sb, int max);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr hdc, uint flags);

  public static List<IntPtr> WindowsOf(uint target) {
    var list = new List<IntPtr>();
    EnumWindows((h, l) => {
      uint pid; GetWindowThreadProcessId(h, out pid);
      if (pid == target && IsWindowVisible(h)) list.Add(h);
      return true;
    }, IntPtr.Zero);
    return list;
  }
}
"@

$p = Get-Process retro-radio -ErrorAction Stop | Select-Object -First 1
$wins = [WinEnum]::WindowsOf([uint32]$p.Id)
$i = 0
foreach ($h in $wins) {
  $sb = New-Object System.Text.StringBuilder 256
  [WinEnum]::GetWindowTextW($h, $sb, 256) | Out-Null
  $title = $sb.ToString()
  if (-not $title) { $title = 'untitled' }
  $r = New-Object RECT
  [WinEnum]::GetWindowRect($h, [ref]$r) | Out-Null
  $w = $r.R - $r.L; $hh = $r.B - $r.T
  if ($w -le 0 -or $hh -le 0) { Write-Output "skip '$title' ($w x $hh)"; continue }
  $bmp = New-Object System.Drawing.Bitmap $w, $hh
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $hdc = $g.GetHdc()
  $ok = [WinEnum]::PrintWindow($h, $hdc, 2)
  $g.ReleaseHdc($hdc); $g.Dispose()
  $safe = ($title -replace '[^a-zA-Z0-9 -]', '') -replace ' ', '-'
  $out = Join-Path $OutDir ("win-{0}-{1}.png" -f $i, $safe)
  if ($ok) { $bmp.Save($out); Write-Output ("{0}: '{1}' {2}x{3} -> {4}" -f $i, $title, $w, $hh, $out) }
  else { Write-Output ("{0}: '{1}' PrintWindow FAILED" -f $i, $title) }
  $bmp.Dispose()
  $i++
}
