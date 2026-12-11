# Boîtes de dialogue BLOQUANTES ouvertes par une application Adobe (lecture seule : on ne clique sur rien).
# Une alerte que les réglages du script ne coupent pas (ex. Photoshop « Le document ne peut pas être enregistré au format JPEG
# sans perdre d'informations ») bloque le script jusqu'à ce que quelqu'un clique : sans ça, l'IA attendait le délai sans savoir.
# Usage : . dialogues.ps1 ; Get-DialoguesAdobe -Processus Photoshop   → liste de { titre, texte }
if (-not ("DossizyFenetres" -as [type])) {
  Add-Type -TypeDefinition @"
using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Text;
public static class DossizyFenetres {
  delegate bool Rappel(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] static extern bool EnumWindows(Rappel r, IntPtr p);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr parent, Rappel r, IntPtr p);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  static string Classe(IntPtr h) { var s = new StringBuilder(256); GetClassName(h, s, 256); return s.ToString(); }
  static string Texte(IntPtr h) { var s = new StringBuilder(2048); GetWindowText(h, s, 2048); return s.ToString(); }
  // fenêtres de dialogue visibles des processus donnés : standard Windows (#32770) ou propres à Photoshop (PSDialogBox,
  // vu le 26/11/2026 sur l'alerte JPEG) ; titre + textes de leurs contrôles (vides si l'appli dessine elle-même son texte)
  static readonly string[] CLASSES = { "#32770", "PSDialogBox" };
  public static List<string[]> Dialogues(uint[] pids) {
    var sortie = new List<string[]>();
    EnumWindows((h, p) => {
      uint pid; GetWindowThreadProcessId(h, out pid);
      if (Array.IndexOf(pids, pid) < 0 || !IsWindowVisible(h) || Array.IndexOf(CLASSES, Classe(h)) < 0) return true;
      var textes = new List<string>();
      EnumChildWindows(h, (c, q) => { var t = Texte(c).Trim(); if (t.Length > 0 && IsWindowVisible(c)) textes.Add(t); return true; }, IntPtr.Zero);
      sortie.Add(new[] { Texte(h), string.Join(" | ", textes) });
      return true;
    }, IntPtr.Zero);
    return sortie;
  }
}
"@
}
function Get-DialoguesAdobe([string]$Processus) {
  $pids = @(Get-Process -Name $Processus -ErrorAction SilentlyContinue | ForEach-Object { [uint32]$_.Id })
  if (-not $pids.Count) { return @() }
  return @([DossizyFenetres]::Dialogues([uint32[]]$pids) | ForEach-Object { [pscustomobject]@{ titre = $_[0]; texte = $_[1] } })
}
