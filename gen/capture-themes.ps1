Add-Type -AssemblyName System.Windows.Forms,System.Drawing
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public struct RECT { public int L, T, R, B; }
public class Win32 {
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
}
"@

$names = @('crt', 'walnut', 'field', 'sunset', 'boombox')
$shell = New-Object -ComObject WScript.Shell

for ($i = 0; $i -lt $names.Count; $i++) {
  if ($i -gt 0) {
    $shell.AppActivate('RADIO-TRON 3000') | Out-Null
    Start-Sleep -Milliseconds 500
    $shell.SendKeys('{F2}')
    Start-Sleep -Milliseconds 1100
  }

  $p = Get-Process retro-radio -ErrorAction Stop | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
  $r = New-Object RECT
  [Win32]::GetWindowRect($p.MainWindowHandle, [ref]$r) | Out-Null
  $w = $r.R - $r.L; $hh = $r.B - $r.T

  $bmp = New-Object System.Drawing.Bitmap $w, $hh
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.CopyFromScreen($r.L, $r.T, 0, 0, (New-Object System.Drawing.Size $w, $hh))
  $out = 'E:\Projects\retro-radio\docs\theme-' + $names[$i] + '.png'
  $bmp.Save($out)
  $g.Dispose(); $bmp.Dispose()
  Write-Output ("{0}: rect {1},{2} {3}x{4} saved" -f $names[$i], $r.L, $r.T, $w, $hh)
}
