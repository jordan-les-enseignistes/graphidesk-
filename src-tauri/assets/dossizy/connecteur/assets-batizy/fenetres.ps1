# Fenêtres visibles d'un processus (pour reconnaître le « Rapport d'erreur » d'Adobe ou une boîte de dialogue d'InDesign).
# « Adobe Crash Processor » tourne avec CHAQUE InDesign, même sain : seul sa FENÊTRE « Rapport d'erreur… » signe un plantage.
if (-not ("FenetresID" -as [type])) {
Add-Type @"
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public class FenetresID { public delegate bool P(IntPtr h, IntPtr l);
[DllImport("user32.dll")] static extern bool EnumWindows(P f, IntPtr l);
[DllImport("user32.dll")] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
[DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
[DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
public static List<string> Titres(uint pid) { var l = new List<string>(); EnumWindows((h, x) => { uint p; GetWindowThreadProcessId(h, out p); if (p == pid && IsWindowVisible(h)) { var sb = new StringBuilder(256); GetWindowText(h, sb, 256); l.Add(sb.ToString()); } return true; }, IntPtr.Zero); return l; } }
"@
}
function Plantage-Depuis($depuis) {
  # source sûre : le journal Windows enregistre chaque plantage d'InDesign (événement 1000)
  return [bool](Get-WinEvent -FilterHashtable @{ LogName = 'Application'; Id = 1000; StartTime = $depuis } -ErrorAction SilentlyContinue | Where-Object { $_.Message -match 'InDesign\.exe' } | Select-Object -First 1)
}
function Rapport-Erreur-Ouvert {
  foreach ($p in @(Get-Process 'Adobe Crash Processor', InDesign -ErrorAction SilentlyContinue)) {
    if ([FenetresID]::Titres([uint32]$p.Id) | Where-Object { $_ -match "Rapport d.erreur|Error Report|erreur s.est produite" }) { return $true }
  }
  return $false
}
