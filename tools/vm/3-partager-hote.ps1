#Requires -RunAsAdministrator
<#
  Étape 3 (sur le PC, en administrateur) : la VM doit voir les MÊMES chemins que le PC, et rien de plus. Partages pour la VM seule :
    DossIzy-Sessions -> <profil>\Documents\GraphiDesk\batizy                                    lecture/écriture (SAUF cles\)
    DossIzy-Outils   -> <profil>\Desktop\DEVELOPPEMENT\ACTIF\graphidesk\tools\batizy-mcp\outils  lecture (lanceur Adobe)
    DossIzy-Moteur   -> <profil>\Desktop\DEVELOPPEMENT\ACTIF\graphidesk\src-tauri\assets\batizy  lecture (moteur BAT, export PDF)
    DossIzy-Agent    -> <profil>\Desktop\DEVELOPPEMENT\ACTIF\graphidesk\tools\vm                 lecture (agent, script de la VM)
    DossIzy-Kit      -> <profil>\Desktop\NOMDUDOSSIER                                            lecture (gabarits du Kit, recopiés dans la VM)
  Inventaire fait sur 23 dossiers (10/12/2026) : les scripts Adobe de DossIzy n'utilisent rien d'autre (plus Y:, Z:).
  Accès réservé à un compte local dédié « dossizy-vm » (sans droits d'administrateur), seulement depuis le réseau privé
  PC <-> VM (192.168.250.0/24). Le dossier cles\ (clé Google…) lui est INTERDIT. Le mot de passe est saisi ici par toi.
#>
param([string]$Profil = $env:USERPROFILE, [string]$Compte = "dossizy-vm", [string]$Reseau = "192.168.250.0/24")
$ErrorActionPreference = "Stop"
$depot = Join-Path $Profil "Desktop\DEVELOPPEMENT\ACTIF\graphidesk"
$sessions = Join-Path $Profil "Documents\GraphiDesk\batizy"
$partages = [ordered]@{
  "DossIzy-Sessions" = @{ chemin = $sessions; ecriture = $true }
  "DossIzy-Outils"   = @{ chemin = Join-Path $depot "tools\batizy-mcp\outils"; ecriture = $false }
  "DossIzy-Moteur"   = @{ chemin = Join-Path $depot "src-tauri\assets\batizy"; ecriture = $false }
  "DossIzy-Agent"    = @{ chemin = Join-Path $depot "tools\vm"; ecriture = $false }
  "DossIzy-Kit"      = @{ chemin = Join-Path $Profil "Desktop\NOMDUDOSSIER"; ecriture = $false }
}
foreach ($p in $partages.Values) { if (-not (Test-Path -LiteralPath $p.chemin)) { throw "Dossier introuvable : $($p.chemin)" } }

if (-not (Get-LocalUser -Name $Compte -ErrorAction SilentlyContinue)) {
  $mdp = Read-Host -AsSecureString "Mot de passe du compte « $Compte » (tu le retaperas dans la VM)"
  New-LocalUser -Name $Compte -Password $mdp -FullName "DossIzy (VM)" -Description "Accès de la VM DossIzy aux dossiers partagés" `
    -PasswordNeverExpires -UserMayNotChangePassword -AccountNeverExpires | Out-Null
  Add-LocalGroupMember -SID "S-1-5-32-545" -Member $Compte   # Utilisateurs
  Write-Host "Compte local « $Compte » créé." -ForegroundColor Green
}
$qui = "$env:COMPUTERNAME\$Compte"
foreach ($nom in $partages.Keys) {
  $p = $partages[$nom]
  & icacls.exe $p.chemin /grant ("{0}:(OI)(CI){1}" -f $qui, $(if ($p.ecriture) { "M" } else { "RX" })) /Q | Out-Null
  if (-not (Get-SmbShare -Name $nom -ErrorAction SilentlyContinue)) {
    if ($p.ecriture) { New-SmbShare -Name $nom -Path $p.chemin -ChangeAccess $qui -CachingMode None | Out-Null }
    else { New-SmbShare -Name $nom -Path $p.chemin -ReadAccess $qui -CachingMode None | Out-Null }
  }
  Write-Host ("Partage {0} -> {1} ({2})" -f $nom, $p.chemin, $(if ($p.ecriture) { "lecture/écriture" } else { "lecture" }))
}
# clés (Google Street View…) : jamais visibles depuis la VM
$cles = Join-Path $sessions "cles"
New-Item -ItemType Directory -Force -Path $cles | Out-Null
& icacls.exe $cles /deny ("{0}:(OI)(CI)F" -f $qui) /Q | Out-Null
Write-Host "Dossier $cles interdit à la VM." -ForegroundColor Green
if (-not (Get-NetFirewallRule -DisplayName "DossIzy VM - partage de fichiers" -ErrorAction SilentlyContinue)) {
  New-NetFirewallRule -DisplayName "DossIzy VM - partage de fichiers" -Direction Inbound -Protocol TCP -LocalPort 445 `
    -RemoteAddress $Reseau -Action Allow -Profile Any | Out-Null
}
Write-Host "Pare-feu : partage de fichiers ouvert uniquement pour la VM ($Reseau)." -ForegroundColor Green
# icône de surveillance (surveillance-vm.ps1) : lire l'état de la VM et ouvrir son écran sans fenêtre administrateur
$moi = "$env:USERDOMAIN\$env:USERNAME"
if (-not (Get-LocalGroupMember -SID "S-1-5-32-578" -ErrorAction SilentlyContinue | Where-Object { $_.Name -eq $moi })) {
  Add-LocalGroupMember -SID "S-1-5-32-578" -Member $moi   # Administrateurs Hyper-V
  Write-Host "$moi ajouté aux « Administrateurs Hyper-V » (pris en compte à la prochaine ouverture de session)." -ForegroundColor Green
}
