<#
  Icône de surveillance de la VM DossIzy (sur le PC, sans droits administrateur), à côté du son, de la langue et du réseau.
    conhost.exe --headless powershell.exe -NoProfile -STA -ExecutionPolicy Bypass -File surveillance-vm.ps1
  Couleur de l'icône :
    vert   = l'agent de la VM répond, Adobe prêt
    bleu   = la VM travaille (script Adobe en cours)
    rouge  = l'interrupteur envoie Adobe dans la VM MAIS la VM ne répond plus : DossIzy est bloqué (une bulle prévient)
    gris   = la VM ne répond pas et DossIzy utilise l'Adobe du PC (rien de bloqué)
  Clic droit : état détaillé, ouvrir l'écran de la VM, journal de l'agent, interrupteur, démarrage avec Windows.
  Clic gauche : ouvre l'écran de la VM (ou le ramène devant s'il est déjà ouvert).
  Ne lit que <Documents>\GraphiDesk\batizy\_vm (signe de vie de l'agent toutes les 5 s) ; l'état Hyper-V de la VM s'affiche en
  plus si le compte fait partie du groupe « Administrateurs Hyper-V » (ajouté par 3-partager-hote.ps1).
#>
param([string]$NomVm = "DossIzy-VM", [switch]$Etat, [string]$DossierVm)
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Windows.Forms, System.Drawing

# une seule icône à la fois
$creee = $false
if (-not $Etat) {
  $mutex = [Threading.Mutex]::new($true, "Local\DossIzy-SurveillanceVM", [ref]$creee)
  if (-not $creee) { return }
}

$vm = if ($DossierVm) { $DossierVm } else { Join-Path $env:USERPROFILE "Documents\GraphiDesk\batizy\_vm" }
$cfg = Join-Path $vm "config.json"
$fAgent = Join-Path $vm "agent.json"
$fJournal = Join-Path $vm "agent_journal.txt"
$raccourci = Join-Path ([Environment]::GetFolderPath("Startup")) "Surveillance VM DossIzy.lnk"
$SILENCE_MAX = 30

function Lire-Json([string]$f) { try { [IO.File]::ReadAllText($f) | ConvertFrom-Json } catch { $null } }
function Interrupteur-Actif { $c = Lire-Json $cfg; [bool]($c -and $c.actif -eq $true) }
function Repli-Local { $c = Lire-Json $cfg; [bool]($c -and $c.repli -eq "local") }
function Duree([double]$s) {
  if ($s -lt 60) { return "{0} s" -f [int]$s }
  if ($s -lt 3600) { return "{0} min" -f [int]($s / 60) }
  if ($s -lt 172800) { return "{0} h" -f [int]($s / 3600) }
  "{0} j" -f [int]($s / 86400)
}

# icônes dessinées (pas de fichier à fournir) : pastille de couleur avec un « A » blanc
function Nouvelle-Icone([Drawing.Color]$c) {
  $b = [Drawing.Bitmap]::new(32, 32)
  $g = [Drawing.Graphics]::FromImage($b)
  $g.SmoothingMode = "AntiAlias"; $g.TextRenderingHint = "AntiAliasGridFit"
  $g.FillEllipse([Drawing.SolidBrush]::new($c), 1, 1, 30, 30)
  $f = [Drawing.Font]::new("Segoe UI", 15, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
  $sf = [Drawing.StringFormat]::new(); $sf.Alignment = "Center"; $sf.LineAlignment = "Center"
  $g.DrawString("A", $f, [Drawing.Brushes]::White, [Drawing.RectangleF]::new(0, 1, 32, 32), $sf)
  $g.Dispose()
  [Drawing.Icon]::FromHandle($b.GetHicon())
}
$ICONES = @{
  vert  = Nouvelle-Icone ([Drawing.Color]::FromArgb(46, 160, 67))
  bleu  = Nouvelle-Icone ([Drawing.Color]::FromArgb(36, 113, 214))
  rouge = Nouvelle-Icone ([Drawing.Color]::FromArgb(207, 34, 46))
  gris  = Nouvelle-Icone ([Drawing.Color]::FromArgb(128, 128, 128))
}

# état Hyper-V de la VM (seulement si le compte a le droit de le lire, sinon on s'en passe)
$etatHyperV = $null; $dernierHyperV = [DateTime]::MinValue
function Lire-EtatHyperV {
  try {
    $v = Get-VM -Name $NomVm -ErrorAction Stop
    $noms = @{ Running = "allumée"; Off = "éteinte"; Saved = "en pause (état sauvegardé)"; Paused = "en pause"; Starting = "démarre"; Stopping = "s'arrête"; Saving = "se met en pause" }
    $t = $noms[[string]$v.State]; if (-not $t) { $t = [string]$v.State }
    $t
  } catch { $null }
}

function Lire-Etat {
  $actif = Interrupteur-Actif
  $a = Lire-Json $fAgent
  # l'agent remplace ce fichier toutes les 5 s : lecture ratée pendant le remplacement = PAS une panne (fausses alertes du 11/12)
  if (-not $a) { Start-Sleep -Milliseconds 80; $a = Lire-Json $fAgent }
  if (-not $a -and $script:dernierAgent -and (Test-Path -LiteralPath $fAgent)) { $a = $script:dernierAgent }
  if ($a) { $script:dernierAgent = $a }
  $age = [double]::PositiveInfinity
  if ($a) {
    $parT = ([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() - [double]$a.t) / 1000
    $parFichier = try { ((Get-Date) - (Get-Item -LiteralPath $fAgent).LastWriteTime).TotalSeconds } catch { [double]::PositiveInfinity }
    $age = [Math]::Max(0, [Math]::Min($parT, $parFichier))
  }
  $repond = $age -lt $SILENCE_MAX
  $couleur = if ($repond -and $a.etat -eq "travaille") { "bleu" } elseif ($repond) { "vert" } elseif ($actif -and -not (Repli-Local)) { "rouge" } else { "gris" }
  $titre = switch ($couleur) {
    "vert"  { "VM DossIzy : prête" }
    "bleu"  { "VM DossIzy : travaille" + $(if ($a.demande) { " (" + $a.demande + ")" } else { "" }) }
    "rouge" { "VM DossIzy : NE RÉPOND PLUS, DossIzy bloqué" }
    "gris"  { if ($actif) { "VM DossIzy : pas joignable, travail sur le PC" } else { "VM DossIzy : ne répond pas (Adobe du PC utilisé)" } }
  }
  $dernier = $null
  try { $dernier = Get-Content -LiteralPath $fJournal -Tail 1 -Encoding UTF8 -ErrorAction Stop } catch {}
  [pscustomobject]@{ couleur = $couleur; titre = $titre; actif = $actif; agent = $a; age = $age; repond = $repond; dernier = $dernier }
}

# diagnostic sans icône : .\surveillance-vm.ps1 -Etat
if ($Etat) { $e = Lire-Etat; [pscustomobject]@{ couleur = $e.couleur; titre = $e.titre; interrupteur = $e.actif; age_s = [Math]::Round($e.age, 1) } | ConvertTo-Json -Compress; return }

# --- interface ---------------------------------------------------------------------------------------------------------
$icone = [Windows.Forms.NotifyIcon]::new()
$menu = [Windows.Forms.ContextMenuStrip]::new()
$lTitre = $menu.Items.Add("…"); $lTitre.Enabled = $false; $lTitre.Font = [Drawing.Font]::new($lTitre.Font, [Drawing.FontStyle]::Bold)
$lVm = $menu.Items.Add("…"); $lVm.Enabled = $false
$lAgent = $menu.Items.Add("…"); $lAgent.Enabled = $false
$lAdobe = $menu.Items.Add("…"); $lAdobe.Enabled = $false
$lDernier = $menu.Items.Add("…"); $lDernier.Enabled = $false
$menu.Items.Add("-") | Out-Null
$lSynchro = $menu.Items.Add("…"); $lSynchro.Enabled = $false
$lVersions = $menu.Items.Add("…"); $lVersions.Enabled = $false
$menu.Items.Add("-") | Out-Null
$mEcran = $menu.Items.Add("Ouvrir l'écran de la VM")
$mSynchro = $menu.Items.Add("Mettre à jour la VM (polices, nuanciers, scripts, extensions, Kit)")
$mJournal = $menu.Items.Add("Journal de l'agent")
$menu.Items.Add("-") | Out-Null
$mInter = $menu.Items.Add("Adobe de DossIzy dans la VM")
$mDemarrage = $menu.Items.Add("Lancer cette icône avec Windows")
$menu.Items.Add("-") | Out-Null
$mQuitter = $menu.Items.Add("Fermer cette icône (la VM continue de tourner)")
$icone.ContextMenuStrip = $menu

function Ouvrir-Ecran {
  # écran déjà ouvert : on le ramène devant au lieu d'en ouvrir un deuxième
  if ((New-Object -ComObject WScript.Shell).AppActivate("$NomVm sur localhost")) { return }
  # vmconnect démarre sans droits puis échoue (« pas l'autorisation ») si le compte n'est pas « Administrateur Hyper-V » :
  # dans ce cas on le lance directement en administrateur (Windows pose la question)
  $droits = [bool](Lire-EtatHyperV)
  try { if ($droits) { Start-Process vmconnect.exe -ArgumentList "localhost", $NomVm } else { Start-Process vmconnect.exe -ArgumentList "localhost", $NomVm -Verb RunAs } } catch {}
}
# clic gauche = écran de la VM ; clic droit = menu
# --- synchro PC -> VM (synchro-vm.ps1) : à la demande, et toute seule quand une ressource change sur le PC ---
$scriptSynchro = Join-Path $PSScriptRoot "synchro-vm.ps1"
$script:synchroEnCours = $null; $script:derniereVerif = [DateTime]::MinValue
function Lancer-Synchro([bool]$manuelle) {
  if ($script:synchroEnCours -and -not $script:synchroEnCours.HasExited) { return }
  $script:synchroManuelle = $manuelle
  $script:synchroEnCours = Start-Process -FilePath "$env:WINDIR\System32\conhost.exe" -PassThru -ArgumentList "--headless powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$scriptSynchro`""
}
$mSynchro.add_Click({ Lancer-Synchro $true; $icone.ShowBalloonTip(3000, "VM DossIzy", "Mise à jour de la VM lancée…", "Info") })
$icone.add_MouseClick({ param($s, $e) if ($e.Button -eq [Windows.Forms.MouseButtons]::Left) { Ouvrir-Ecran } })
$mEcran.add_Click({ Ouvrir-Ecran })
$mJournal.add_Click({ if (Test-Path -LiteralPath $fJournal) { Start-Process notepad.exe -ArgumentList "`"$fJournal`"" } else { [Windows.Forms.MessageBox]::Show("Pas encore de journal : l'agent de la VM n'a jamais tourné.", "VM DossIzy") | Out-Null } })
$mInter.add_Click({
  $actif = Interrupteur-Actif
  $q = if ($actif) { "Remettre DossIzy sur l'Adobe du PC ?`n(Les fenêtres Adobe de DossIzy s'ouvriront de nouveau devant toi.)" }
       else { "Envoyer l'Adobe de DossIzy dans la VM ?`n(Si la VM ne répond pas, DossIzy s'arrête et te prévient.)" }
  if ([Windows.Forms.MessageBox]::Show($q, "VM DossIzy", "YesNo", "Question") -ne "Yes") { return }
  New-Item -ItemType Directory -Force -Path $vm | Out-Null
  [IO.File]::WriteAllText($cfg, $(if ($actif) { '{"actif":false}' } else { '{"actif":true,"repli":"local"}' }), [Text.UTF8Encoding]::new($false))
  Rafraichir
})
$mDemarrage.add_Click({
  if (Test-Path -LiteralPath $raccourci) { Remove-Item -LiteralPath $raccourci -Force }
  else {
    $w = (New-Object -ComObject WScript.Shell).CreateShortcut($raccourci)
    # conhost --headless : AUCUNE fenêtre (avec Windows Terminal comme console par défaut, -WindowStyle Hidden laisse une
    # fenêtre PowerShell vide ouverte, et la fermer fermait l'icône)
    $w.TargetPath = Join-Path $env:WINDIR "System32\conhost.exe"
    $w.Arguments = "--headless powershell.exe -NoProfile -STA -ExecutionPolicy Bypass -File `"$PSCommandPath`""
    $w.WorkingDirectory = $PSScriptRoot
    $w.Description = "Icône de surveillance de la VM DossIzy"
    $w.Save()
  }
  Rafraichir
})
$mQuitter.add_Click({ $minuterie.Stop(); $icone.Visible = $false; [Windows.Forms.Application]::Exit() })

$precedent = $null
function Rafraichir {
  $e = Lire-Etat
  if (((Get-Date) - $script:dernierHyperV).TotalSeconds -ge 15) { $script:etatHyperV = Lire-EtatHyperV; $script:dernierHyperV = Get-Date }
  $icone.Icon = $ICONES[$e.couleur]
  # infobulle : 63 caractères au plus (limite de Windows)
  $t = $e.titre; if ($t.Length -gt 63) { $t = $t.Substring(0, 62) + "…" }
  $icone.Text = $t
  $lTitre.Text = $e.titre
  $lVm.Text = "Machine virtuelle : " + $(if ($script:etatHyperV) { $script:etatHyperV } else { "état non lisible (droits Hyper-V)" })
  $lAgent.Text = if ($e.agent) { "Signe de vie de l'agent : il y a " + (Duree $e.age) } else { "Agent : jamais vu (VM pas encore prête)" }
  $lAdobe.Text = if ($e.agent -and $e.agent.adobe) { "Adobe dans la VM : Illustrator {0} · Photoshop {1} · InDesign {2}" -f $e.agent.adobe.illustrator, $e.agent.adobe.photoshop, $e.agent.adobe.indesign } else { "Adobe dans la VM : inconnu" }
  $lDernier.Text = if ($e.dernier) { "Dernier passage : " + $e.dernier } else { "Dernier passage : aucun" }
  # synchro : dernier compte rendu de la VM, et bulle quand une synchro se termine
  $rs = try { Get-Content -LiteralPath (Join-Path $vm "synchro_resultat.json") -Raw -Encoding UTF8 | ConvertFrom-Json } catch { $null }
  $dm = try { Get-Content -LiteralPath (Join-Path $vm "synchro_demande.json") -Raw -Encoding UTF8 | ConvertFrom-Json } catch { $null }
  $lSynchro.Text = if (-not $rs) { "Synchro : jamais faite" } elseif ($dm -and $dm.t -ne $rs.demande) { "Synchro : en cours…" } else {
    "Synchro : " + $(if ($rs.ok) { "à jour" } else { "ERREUR (" + ($rs.erreurs -join " ; ") + ")" }) + " — " + ([DateTimeOffset]::FromUnixTimeMilliseconds([int64]$rs.t).LocalDateTime.ToString("dd/MM HH:mm")) }
  if ($rs -and $script:dernierCR -and $rs.t -ne $script:dernierCR -and ($script:synchroManuelle -or -not $rs.ok)) {
    $icone.ShowBalloonTip(5000, "VM DossIzy", $(if ($rs.ok) { "VM à jour (" + $rs.polices + " polices ajoutées, extensions : " + ($rs.extensions -join ", ") + ")" } else { "Mise à jour de la VM en ERREUR : " + ($rs.erreurs -join " ; ") }), $(if ($rs.ok) { "Info" } else { "Warning" }))
    $script:synchroManuelle = $false
  }
  if ($rs) { $script:dernierCR = $rs.t }
  # versions d'Adobe : PC (paquet de synchro) contre VM (signe de vie de l'agent)
  $vp = try { Get-Content -LiteralPath (Join-Path $vm "synchro\versions.json") -Raw -Encoding UTF8 | ConvertFrom-Json } catch { $null }
  if ($vp -and $e.agent -and $e.agent.adobe) {
    $ecarts = foreach ($k in "illustrator", "photoshop", "indesign") { if ($vp.$k -ne $e.agent.adobe.$k) { "$k PC $($vp.$k) / VM $($e.agent.adobe.$k)" } }
    $lVersions.Text = if ($ecarts) { "⚠ Versions Adobe différentes : " + ($ecarts -join ", ") } else { "Versions Adobe : identiques au PC" }
    if ($ecarts -and -not $script:alerteVersions) { $icone.ShowBalloonTip(10000, "VM DossIzy", "Adobe n'a plus la même version sur le PC et dans la VM : " + ($ecarts -join ", ") + ". Mets à jour les deux.", "Warning"); $script:alerteVersions = $true }
    if (-not $ecarts) { $script:alerteVersions = $false }
  } else { $lVersions.Text = "Versions Adobe : comparées après la première synchro" }
  $mInter.Checked = $e.actif
  $mInter.Text = if ($e.actif) { "Adobe de DossIzy : dans la VM (cliquer pour revenir au PC)" } else { "Adobe de DossIzy : sur le PC (cliquer pour passer dans la VM)" }
  $mDemarrage.Checked = Test-Path -LiteralPath $raccourci
  # bulle seulement quand ça bloque DossIzy, puis quand ça repart
  if ($script:precedent -and $script:precedent -ne $e.couleur) {
    if ($e.couleur -eq "rouge" -and $script:avantDernier -eq "rouge") { $icone.ShowBalloonTip(10000, "VM DossIzy", "La VM ne répond plus : DossIzy ne peut plus lancer Adobe. Ouvre l'écran de la VM (double-clic sur l'icône).", "Warning") }
    elseif ($script:precedent -eq "rouge") { $icone.ShowBalloonTip(5000, "VM DossIzy", "La VM répond de nouveau.", "Info") }
  }
  $script:avantDernier = $script:precedent; $script:precedent = $e.couleur
}

$minuterie = [Windows.Forms.Timer]::new()
$minuterie.Interval = 3000
$minuterie.add_Tick({
  try { Rafraichir } catch {}
  # toutes les 10 min : une ressource a changé sur le PC ? (empreinte en ~0,3 s) -> synchro automatique
  try {
    if (((Get-Date) - $script:derniereVerif).TotalMinutes -ge 10 -and (Test-Path -LiteralPath $scriptSynchro)) {
      $script:derniereVerif = Get-Date
      $sig = & $scriptSynchro -Signature
      $dem = try { (Get-Content -LiteralPath (Join-Path $vm "synchro_demande.json") -Raw -Encoding UTF8 | ConvertFrom-Json).empreinte } catch { $null }
      if ($sig -and $sig -ne $dem) { Lancer-Synchro $false }
    }
  } catch {}
})
Rafraichir
$icone.Visible = $true
$minuterie.Start()
[Windows.Forms.Application]::Run()
$icone.Dispose()
$mutex.ReleaseMutex()
