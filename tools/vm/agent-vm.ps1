<#
  Agent DossIzy de la VM (Jordan, 10/12/2026) : exécute DANS LA VM les lanceurs Adobe que DossIzy lançait sur le PC
  (adobe.ps1, superviseur.ps1, pdf.ps1), pour que plus aucune fenêtre Adobe ne s'ouvre sur le PC du graphiste.

  Échange par fichiers, dans un dossier partagé par le PC (aucun port réseau ouvert) :
    <File>\<n>.demande.json   écrit par DossIzy : { "script": "<chemin .ps1>", "args": [...], "delai_ms": 600000 }
    <File>\<n>.en_cours       l'agent l'a pris
    <File>\<n>.resultat.json  écrit par l'agent : { code, stdout_b64, stderr_b64, tue, duree_ms }
    <File>\agent.json         battement de cœur toutes les 5 s (DossIzy sait que la VM est prête)

  Sécurité : seuls les .ps1 des dossiers autorisés (-Racines, ceux du dépôt GraphiDesk) sont exécutés.
  La sortie est renvoyée telle quelle (octets bruts en base64) : DossIzy la lit exactement comme s'il avait lancé le script lui-même.
  Doit tourner dans une session Windows OUVERTE (Adobe ne se pilote pas sans session) : lancé par C:\DossIzy\lancer-agent.ps1.
  1.1 (11/12/2026) : synchro PC -> VM (<File>\synchro_demande.json, préparée par synchro-vm.ps1 sur le PC), versions EXACTES
  d'Adobe dans agent.json, et rechargement tout seul quand ce fichier change (le lanceur le relance en 3 s).
#>
param(
  [string]$ProfilHote = "C:\Users\neauj",   # profil Windows du PC : la VM voit les mêmes chemins (liens de 4-dans-la-vm.ps1)
  [string]$File = "",
  [string[]]$Racines = @(),
  [string]$Connecteur = "",                 # connecteur du pack d'outils (DossIzy-Outils\connecteur) tel que DossIzy le nomme
  [hashtable]$Lecteurs = @{ "X:" = "\\192.168.10.199\Syno-prestataires"; "Y:" = "\\192.168.10.199\Syno-public"; "Z:" = "\\192.168.10.199\Syno-dossiers" },
  [string]$SourceKit = "\\192.168.250.1\DossIzy-Kit",
  [switch]$SansLecteurs
)
$ErrorActionPreference = "Stop"
$VERSION = "1.2"
if (-not $File) { $File = Join-Path $ProfilHote "Documents\GraphiDesk\batizy\_vm" }
if (-not $Racines) { $Racines = @((Join-Path $ProfilHote "Desktop\DEVELOPPEMENT\ACTIF\graphidesk\tools\batizy-mcp\outils"),
                                  (Join-Path $ProfilHote "Desktop\DEVELOPPEMENT\ACTIF\graphidesk\src-tauri\assets\batizy")) }
if (-not $Connecteur) { $Connecteur = Join-Path $ProfilHote "DossIzy-Outils\connecteur" }
New-Item -ItemType Directory -Force -Path $File | Out-Null
$journal = Join-Path $File "agent_journal.txt"
function Noter([string]$t) { try { Add-Content -LiteralPath $journal -Value ("{0:yyyy-MM-dd HH:mm:ss}  {1}" -f (Get-Date), $t) -Encoding UTF8 } catch {} }

# Lecteurs du serveur : mêmes lettres que sur le PC (les identifiants sont enregistrés une fois avec cmdkey, jamais dans ce script)
function Brancher-Lecteurs {
  if ($SansLecteurs) { return }
  foreach ($l in $Lecteurs.Keys) {
    if (-not (Test-Path "$l\")) {
      $null = & net.exe use $l $Lecteurs[$l] /persistent:yes 2>&1
      Noter ("lecteur {0} -> {1} : {2}" -f $l, $Lecteurs[$l], $(if (Test-Path "$l\") { "branché" } else { "ÉCHEC" }))
    }
  }
}

function Version-Adobe {
  # versions EXACTES (ProductVersion des .exe), comparées à celles du PC par l'icône de surveillance
  $v = [ordered]@{}
  $exe = @{ Illustrator = "Support Files\Contents\Windows\Illustrator.exe"; Photoshop = "Photoshop.exe"; InDesign = "InDesign.exe" }
  foreach ($n in "Illustrator", "Photoshop", "InDesign") {
    $p = Get-ChildItem "C:\Program Files\Adobe" -Directory -Filter "Adobe $n 20*" -ErrorAction SilentlyContinue | Sort-Object Name | Select-Object -Last 1
    $x = if ($p) { Join-Path $p.FullName $exe[$n] } else { $null }
    $v[$n.ToLower()] = if ($x -and (Test-Path -LiteralPath $x)) { (Get-Item -LiteralPath $x).VersionInfo.ProductVersion } else { $null }
  }
  $v
}

# --- Synchro PC -> VM : installe le paquet préparé par synchro-vm.ps1 (polices, nuanciers, scripts, extensions, Kit) ---
Add-Type -Namespace DossIzy -Name Polices -MemberDefinition @"
[DllImport("gdi32.dll", CharSet = CharSet.Unicode)] public static extern int AddFontResource(string f);
[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr SendMessageTimeout(IntPtr h, uint m, IntPtr w, IntPtr l, uint f, uint t, out IntPtr r);
"@ -ErrorAction SilentlyContinue
function Dossier-Langue([string]$racine) { Get-ChildItem -LiteralPath $racine -Directory -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '^\w\w_\w\w$' } | Select-Object -First 1 }
function Synchroniser($demande) {
  $p = Join-Path $File "synchro"; $r = [ordered]@{ demande = $demande.t; t = 0; ok = $true; polices = 0; nuanciers = 0; scripts_indesign = 0; extensions = @(); erreurs = @() }
  function Err([string]$m) { $r.ok = $false; $r.erreurs += $m; Noter "synchro : $m" }
  # polices : copiées dans le profil, enregistrées, et chargées tout de suite (AddFontResource + WM_FONTCHANGE)
  try {
    $dest = Join-Path $env:LOCALAPPDATA "Microsoft\Windows\Fonts"; $cle = "HKCU:\Software\Microsoft\Windows NT\CurrentVersion\Fonts"
    New-Item -ItemType Directory -Force -Path $dest | Out-Null; if (-not (Test-Path $cle)) { New-Item -Path $cle | Out-Null }
    $r.polices_ignorees = 0
    foreach ($fo in Get-ChildItem -LiteralPath (Join-Path $p "polices") -File -ErrorAction Stop) {
      $c = Join-Path $dest $fo.Name
      if ((Test-Path -LiteralPath $c) -and (Get-Item -LiteralPath $c).Length -eq $fo.Length) { continue }
      # police livrée avec Windows (arial…) : déjà dans le système de la VM, on n'y touche pas
      if (Test-Path -LiteralPath (Join-Path $env:WINDIR "Fonts\$($fo.Name)")) { continue }
      try {
        Copy-Item -LiteralPath $fo.FullName -Destination $c -Force -ErrorAction Stop
        New-ItemProperty -Path $cle -Name ("{0} ({1})" -f $fo.BaseName, $(if ($fo.Extension -match "otf") { "OpenType" } else { "TrueType" })) -Value $c -PropertyType String -Force | Out-Null
        $null = [DossIzy.Polices]::AddFontResource($c); $r.polices++
      } catch { $r.polices_ignorees++ }   # police déjà chargée par Windows (fichier en service) : gardée telle quelle
    }
    if ($r.polices) { $o = [IntPtr]::Zero; $null = [DossIzy.Polices]::SendMessageTimeout([IntPtr]0xffff, 0x001D, [IntPtr]::Zero, [IntPtr]::Zero, 2, 1000, [ref]$o) }
  } catch { Err "polices : $($_.Exception.Message)" }
  # nuanciers d'Illustrator : dossier du profil (pas de droits administrateur ; Illustrator lit les deux)
  try {
    $prof = Get-ChildItem (Join-Path $env:APPDATA "Adobe") -Directory -Filter "Adobe Illustrator * Settings" -ErrorAction SilentlyContinue | Where-Object { $_.Name -notmatch "Library" } | Sort-Object Name -Descending | Select-Object -First 1
    if (-not $prof) { throw "Illustrator jamais ouvert dans la VM" }
    $lg = Dossier-Langue $prof.FullName; $nd = Join-Path $lg.FullName "x64\Nuancier"
    $null = & robocopy.exe (Join-Path $p "nuancier_ai") $nd /E /R:1 /W:1 /NP /NFL /NDL /NJH /NJS
    if ($LASTEXITCODE -ge 8) { throw "robocopy $LASTEXITCODE" }; $r.nuanciers = @(Get-ChildItem -LiteralPath $nd -Recurse -File).Count
  } catch { Err "nuanciers : $($_.Exception.Message)" }
  # panneau Scripts d'InDesign
  try {
    $v = Get-ChildItem (Join-Path $env:APPDATA "Adobe\InDesign") -Directory -Filter "Version*" -ErrorAction SilentlyContinue | Sort-Object Name -Descending | Select-Object -First 1
    if (-not $v) { throw "InDesign jamais ouvert dans la VM" }
    $sp = Join-Path (Dossier-Langue $v.FullName).FullName "Scripts\Scripts Panel"
    $null = & robocopy.exe (Join-Path $p "scripts_id") $sp /E /R:1 /W:1 /NP /NFL /NDL /NJH /NJS
    if ($LASTEXITCODE -ge 8) { throw "robocopy $LASTEXITCODE" }; $r.scripts_indesign = @(Get-ChildItem -LiteralPath $sp -Recurse -File).Count
  } catch { Err "scripts InDesign : $($_.Exception.Message)" }
  # extensions : installeur officiel d'Adobe, seulement celles qui manquent (nom = id_version du dossier installé sur le PC)
  try {
    $upia = "C:\Program Files\Common Files\Adobe\Adobe Desktop Common\RemoteComponents\UPI\UnifiedPluginInstallerAgent\UnifiedPluginInstallerAgent.exe"
    $installees = Join-Path $env:APPDATA "Adobe\UXP\Plugins\External"   # dossier du profil, comme sur le PC
    foreach ($ccx in Get-ChildItem -LiteralPath (Join-Path $p "uxp") -Filter *.ccx -ErrorAction SilentlyContinue) {
      if (Test-Path -LiteralPath (Join-Path $installees $ccx.BaseName)) { $r.extensions += "$($ccx.BaseName) (déjà là)"; continue }
      # nouvelle version : l'ANCIENNE d'abord retirée, sinon l'installeur d'Adobe garde les deux et InDesign charge la plus
      # ancienne (piège connu, mémoire Cotes BAT). Retrait par le nom affiché, lu dans son manifest.
      $id = $ccx.BaseName -replace '_[^_]+$', ''
      foreach ($vieille in Get-ChildItem -LiteralPath $installees -Directory -Filter "$($id)_*" -ErrorAction SilentlyContinue) {
        $nom = try { (Get-Content -LiteralPath (Join-Path $vieille.FullName "manifest.json") -Raw -Encoding UTF8 | ConvertFrom-Json).name } catch { $null }
        if ($nom) { $null = & $upia /remove $nom 2>&1 }
        if (Test-Path -LiteralPath $vieille.FullName) { Remove-Item -LiteralPath $vieille.FullName -Recurse -Force -ErrorAction SilentlyContinue }
        $r.extensions += "$($vieille.Name) (ancienne version retirée)"
      }
      $tmp = Join-Path $env:TEMP $ccx.Name; Copy-Item -LiteralPath $ccx.FullName -Destination $tmp -Force
      $sortie = & $upia /install $tmp 2>&1 | Out-String
      if (Test-Path -LiteralPath (Join-Path $installees $ccx.BaseName)) { $r.extensions += "$($ccx.BaseName) (installée)" } else { Err "extension $($ccx.BaseName) : $($sortie.Trim())" }
    }
  } catch { Err "extensions : $($_.Exception.Message)" }
  Copier-Kit
  $script:adobe = Version-Adobe
  $r.t = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); $r.versions_vm = $script:adobe
  [IO.File]::WriteAllText((Join-Path $File "synchro_resultat.json.tmp"), ($r | ConvertTo-Json -Compress -Depth 4), [Text.UTF8Encoding]::new($false))
  Move-Item -LiteralPath (Join-Path $File "synchro_resultat.json.tmp") -Destination (Join-Path $File "synchro_resultat.json") -Force
  Noter ("synchro : {0} polices ajoutées, {1} nuanciers, {2} scripts InDesign, extensions : {3}{4}" -f $r.polices, $r.nuanciers, $r.scripts_indesign, ($r.extensions -join ", "), $(if ($r.ok) { "" } else { " — ERREURS : " + ($r.erreurs -join " ; ") }))
}

function Battement([string]$etat, [string]$demande = $null) {
  $o = [ordered]@{ t = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); version = $VERSION; pc = $env:COMPUTERNAME; pid = $PID; etat = $etat; demande = $demande; adobe = $script:adobe }
  $tmp = Join-Path $File "agent.json.tmp"
  [IO.File]::WriteAllText($tmp, ($o | ConvertTo-Json -Compress), [Text.UTF8Encoding]::new($false))
  Move-Item -LiteralPath $tmp -Destination (Join-Path $File "agent.json") -Force
}

# Depuis le pack d'outils (11/12/2026), DossIzy nomme ses lanceurs « DossIzy-Outils\connecteur\... », un dossier que la VM ne voit
# pas : on les ramène aux MÊMES fichiers des dossiers autorisés (-Racines). Aucun dossier de plus n'est ouvert, et Autorise
# contrôle toujours le chemin obtenu. Vaut aussi pour les arguments (moteur.jsx du montage de BAT). Panne du 14/12/2026.
function Traduire([string]$chemin) {
  $paires = @(@("outils", 0), @("assets-batizy", 1))
  foreach ($p in $paires) {
    $de = (Join-Path $Connecteur $p[0]) + '\'
    if ($p[1] -lt $Racines.Count -and $chemin.StartsWith($de, [StringComparison]::OrdinalIgnoreCase)) { return (Join-Path $Racines[$p[1]] $chemin.Substring($de.Length)) }
  }
  $chemin
}

function Autorise([string]$script) {
  try { $plein = [IO.Path]::GetFullPath($script) } catch { return $false }
  if (-not $plein.EndsWith(".ps1", [StringComparison]::OrdinalIgnoreCase)) { return $false }
  foreach ($r in $Racines) { if ($plein.StartsWith(([IO.Path]::GetFullPath($r).TrimEnd('\') + '\'), [StringComparison]::OrdinalIgnoreCase)) { return $true } }
  $false
}

# Un argument pour la ligne de commande de powershell.exe (mêmes règles que Node pour execFile sous Windows)
function Citer([string]$a) {
  if ($a -ne "" -and $a -notmatch '[\s"]') { return $a }
  '"' + ($a -replace '(\\*)"', '$1$1\"' -replace '(\\+)$', '$1$1') + '"'
}

function Executer($d) {
  $psi = [Diagnostics.ProcessStartInfo]::new("powershell.exe")
  $psi.Arguments = (@("-NoProfile", "-ExecutionPolicy", "Bypass", "-File", $d.script) + @($d.args) | ForEach-Object { Citer ([string]$_) }) -join " "
  $psi.UseShellExecute = $false; $psi.RedirectStandardOutput = $true; $psi.RedirectStandardError = $true; $psi.CreateNoWindow = $true
  $p = [Diagnostics.Process]::Start($psi)
  $out = [IO.MemoryStream]::new(); $err = [IO.MemoryStream]::new()
  $t1 = $p.StandardOutput.BaseStream.CopyToAsync($out); $t2 = $p.StandardError.BaseStream.CopyToAsync($err)
  $delai = [int]([Math]::Min([double]$d.delai_ms, [double][int]::MaxValue))
  $tue = $false
  # attente par tranches de 5 s : le signe de vie continue pendant un long script (l'icône de surveillance du PC reste verte)
  $finAttente = (Get-Date).AddMilliseconds($delai)
  while (-not $p.WaitForExit(5000)) {
    try { Battement "travaille" ([IO.Path]::GetFileName([string]$d.script)) } catch {}
    if ((Get-Date) -ge $finAttente) { $tue = $true; try { & taskkill.exe /T /F /PID $p.Id | Out-Null } catch {} ; $p.WaitForExit(10000) | Out-Null; break }
  }
  try { [Threading.Tasks.Task]::WaitAll(@($t1, $t2), 10000) | Out-Null } catch {}
  @{ code = $(if ($tue) { 1 } else { $p.ExitCode }); stdout_b64 = [Convert]::ToBase64String($out.ToArray()); stderr_b64 = [Convert]::ToBase64String($err.ToArray()); tue = $tue }
}

# Kit du graphiste (gabarits) : copie locale tenue à jour depuis le PC (au démarrage puis toutes les heures)
function Copier-Kit {
  if ($SansLecteurs -or -not $SourceKit) { return }
  $dest = Join-Path $ProfilHote "Desktop\NOMDUDOSSIER"
  $null = & robocopy.exe $SourceKit $dest /MIR /R:1 /W:2 /NP /NFL /NDL /NJH /NJS
  Noter ("Kit recopié depuis {0} (code robocopy {1})" -f $SourceKit, $LASTEXITCODE)
}

function Ecrire-Resultat([string]$base, $r) {
  [IO.File]::WriteAllText("$base.resultat.json.tmp", ($r | ConvertTo-Json -Compress), [Text.UTF8Encoding]::new($false))
  Move-Item -LiteralPath "$base.resultat.json.tmp" -Destination "$base.resultat.json" -Force
}
function Refus([string]$t) { @{ code = 1; stdout_b64 = ""; stderr_b64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes("agent VM : " + $t)); tue = $false } }
$maintenantMs = { [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }

Noter "agent $VERSION démarré (pid $PID) sur $env:COMPUTERNAME, file $File"
Brancher-Lecteurs
Copier-Kit
$script:adobe = Version-Adobe
# demande interrompue par l'arrêt de l'agent (VM éteinte en plein travail) : JAMAIS rejouée (elle a pu agir à moitié), signalée
Get-ChildItem -LiteralPath $File -Filter "*.en_cours" -ErrorAction SilentlyContinue | ForEach-Object {
  $base = $_.FullName -replace '\.en_cours$', ''
  if (-not (Test-Path -LiteralPath "$base.resultat.json")) { Ecrire-Resultat $base (Refus "travail interrompu (agent ou VM arrêtés pendant l'exécution) : à relancer") }
  Remove-Item -LiteralPath $_.FullName -Force
  Noter "interrompue : $($_.Name)"
}
$dernierBattement = [DateTime]::MinValue
$dernierKit = Get-Date
$script:dateAgent = (Get-Item -LiteralPath $PSCommandPath).LastWriteTime
# une synchro déjà traitée avant un redémarrage de l'agent n'est pas refaite
try { $script:derniereSynchro = (Get-Content -LiteralPath (Join-Path $File "synchro_resultat.json") -Raw -Encoding UTF8 | ConvertFrom-Json).demande } catch { $script:derniereSynchro = $null }
while ($true) {
  try {
    if (((Get-Date) - $dernierBattement).TotalSeconds -ge 5) { Battement "pret"; $dernierBattement = Get-Date }
    if (((Get-Date) - $dernierKit).TotalHours -ge 1) { Copier-Kit; $dernierKit = Get-Date }
    # synchro demandée par le PC (synchro-vm.ps1) : traitée entre deux travaux Adobe, jamais pendant
    $sd = Join-Path $File "synchro_demande.json"
    if (Test-Path -LiteralPath $sd) {
      $d = Get-Content -LiteralPath $sd -Raw -Encoding UTF8 | ConvertFrom-Json
      if ($d.t -ne $script:derniereSynchro) { $script:derniereSynchro = $d.t; Battement "synchro" "synchro"; Synchroniser $d; Battement "pret"; $dernierBattement = Get-Date }
    }
    # nouvelle version de l'agent posée sur le PC : on s'arrête, le lanceur relance la nouvelle en 3 s
    if ((Get-Item -LiteralPath $PSCommandPath).LastWriteTime -ne $script:dateAgent) { Noter "nouvelle version de l'agent détectée : redémarrage"; exit 0 }
    # résultats jamais relus (DossIzy arrêté entre-temps) : supprimés au bout d'une heure
    Get-ChildItem -LiteralPath $File -Filter "*.resultat.json" -ErrorAction SilentlyContinue | Where-Object { $_.LastWriteTime -lt (Get-Date).AddHours(-1) } |
      Remove-Item -Force -ErrorAction SilentlyContinue
    $suivante = Get-ChildItem -LiteralPath $File -Filter "*.demande.json" -ErrorAction SilentlyContinue | Sort-Object Name | Where-Object {
      -not (Test-Path -LiteralPath ($_.FullName -replace '\.demande\.json$', '.en_cours')) -and -not (Test-Path -LiteralPath ($_.FullName -replace '\.demande\.json$', '.resultat.json'))
    } | Select-Object -First 1
    if (-not $suivante) { Start-Sleep -Milliseconds 400; continue }
    $base = $suivante.FullName -replace '\.demande\.json$', ''
    [IO.File]::WriteAllText("$base.en_cours", "$PID", [Text.UTF8Encoding]::new($false))
    $debut = Get-Date
    try {
      $d = Get-Content -LiteralPath $suivante.FullName -Raw -Encoding UTF8 | ConvertFrom-Json
      # demande que DossIzy n'attend plus (tour arrêté, connecteur tué) : jamais exécutée sur un Adobe qui sert à autre chose
      if ($d.expire -and (& $maintenantMs) -gt [int64]$d.expire) { throw "demande expirée, non exécutée" }
      $d.script = Traduire ([string]$d.script)
      $d.args = @(@($d.args) | ForEach-Object { Traduire ([string]$_) })
      if (-not (Autorise $d.script)) { throw "script refusé (hors des dossiers autorisés) : $($d.script)" }
      Battement "travaille" ([IO.Path]::GetFileName([string]$d.script))
      Brancher-Lecteurs
      $r = Executer $d
    } catch { $r = Refus $_.Exception.Message }
    $r.duree_ms = [int]((Get-Date) - $debut).TotalMilliseconds
    Ecrire-Resultat $base $r
    Remove-Item -LiteralPath "$base.en_cours" -Force -ErrorAction SilentlyContinue
    Noter ("{0} : code {1}{2} en {3} s" -f (Split-Path $suivante.FullName -Leaf), $r.code, $(if ($r.tue) { " (délai dépassé, arrêté)" } else { "" }), [Math]::Round($r.duree_ms / 1000, 1))
    Battement "pret"; $dernierBattement = Get-Date
  } catch {
    # partage du PC coupé un instant, fichier pris par un autre programme… : on note et on continue
    Noter ("erreur passagère : " + $_.Exception.Message)
    Start-Sleep -Seconds 2
  }
}
