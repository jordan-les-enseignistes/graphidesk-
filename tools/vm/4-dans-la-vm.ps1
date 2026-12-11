#Requires -RunAsAdministrator
<#
  Étape 4 (DANS LA VM, en administrateur, avec le compte Windows qui restera connecté) : prépare la VM pour DossIzy.
  Copier ce script dans la VM (glisser-déposer dans la fenêtre de la VM) puis :
    .\4-dans-la-vm.ps1 -NomHote JORDAN
  1. adresse fixe 192.168.250.2 sur le réseau privé PC <-> VM, passerelle = le PC (NAT), DNS du bureau
  2. identifiants du PC (compte dossizy-vm) et du serveur, saisis ici par toi, enregistrés dans le coffre de Windows (cmdkey)
  3. MÊMES CHEMINS que sur le PC : <profil du PC>\Documents\GraphiDesk\batizy, ...\graphidesk, ...\.claude\skills
     (liens vers les partages du PC) ; X:, Y:, Z: branchés par l'agent à chaque ouverture de session
  4. jamais de veille, d'écran de veille ni de redémarrage automatique de Windows Update quand la session est ouverte
  5. l'agent DossIzy démarre tout seul, caché, à l'ouverture de session (sans droits administrateur, comme Adobe)
#>
param(
  [Parameter(Mandatory)][string]$NomHote,
  [string]$ProfilHote = "C:\Users\neauj",
  [string]$IpHote = "192.168.250.1",
  [string]$IpVm = "192.168.250.2",
  [string]$Nas = "192.168.10.199",
  [string[]]$Dns = @("192.168.10.254", "1.1.1.1"),   # DNS du bureau (via le PC), puis public
  [string]$Utilisateur = "$env:USERDOMAIN\$env:USERNAME"
)
$ErrorActionPreference = "Stop"
function Etape([string]$t) { Write-Host "`n== $t" -ForegroundColor Cyan }
function EnClair([Security.SecureString]$s) { [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)) }

Etape "Réseau privé PC <-> VM"
$carte = Get-NetAdapter | Where-Object { $_.MacAddress -eq "00-15-5D-DD-00-01" }
if (-not $carte) { throw "Carte « DossIzy-Interne » introuvable dans la VM (adresse MAC 00-15-5D-DD-00-01) : relancer 2-creer-vm.ps1 sur le PC ?" }
Rename-NetAdapter -Name $carte.Name -NewName "DossIzy-Interne" -ErrorAction SilentlyContinue
# TOUT passe par le PC (NAT « DossIzy-NAT » créé par 2-creer-vm.ps1) : la VM sort avec l'adresse du PC, donc elle suit son
# tunnel WireGuard de télétravail (serveur du bureau, sites filtrés sur l'IP du bureau) comme son réseau direct au bureau.
# Vérifié le 11/12/2026 chez Jordan, tunnel complet allumé : Internet, 192.168.10.199 (SMB 445) et IP publique du bureau.
Get-NetIPAddress -InterfaceAlias "DossIzy-Interne" -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object { $_.IPAddress -ne $IpVm } |
  Remove-NetIPAddress -Confirm:$false -ErrorAction SilentlyContinue
Set-NetIPInterface -InterfaceAlias "DossIzy-Interne" -Dhcp Disabled
if (-not (Get-NetIPAddress -InterfaceAlias "DossIzy-Interne" -IPAddress $IpVm -ErrorAction SilentlyContinue)) {
  New-NetIPAddress -InterfaceAlias "DossIzy-Interne" -IPAddress $IpVm -PrefixLength 24 -DefaultGateway $IpHote | Out-Null
}
if (-not (Get-NetRoute -InterfaceAlias "DossIzy-Interne" -DestinationPrefix "0.0.0.0/0" -ErrorAction SilentlyContinue)) {
  New-NetRoute -InterfaceAlias "DossIzy-Interne" -DestinationPrefix "0.0.0.0/0" -NextHop $IpHote | Out-Null
}
Set-DnsClientServerAddress -InterfaceAlias "DossIzy-Interne" -ServerAddresses $Dns
# MTU réduit : le tunnel WireGuard du PC est plus étroit que 1500 et le NAT ne renvoie pas « paquet trop grand » -> les gros
# transferts restaient bloqués (0 octet en 15 s, 5 Mo en 3 s après réglage, mesuré le 11/12/2026). IPv6 inutile sur ce réseau.
Set-NetIPInterface -InterfaceAlias "DossIzy-Interne" -AddressFamily IPv4 -NlMtuBytes 1380
Disable-NetAdapterBinding -Name "DossIzy-Interne" -ComponentID ms_tcpip6 -ErrorAction SilentlyContinue
# ancienne carte « Default Switch » (VM créées avant le 11/12/2026) : coupée, elle ne passe pas le tunnel du PC
Get-NetAdapter | Where-Object { $_.MacAddress -ne "00-15-5D-DD-00-01" -and $_.Status -ne "Disabled" } | Disable-NetAdapter -Confirm:$false
if (-not (Test-Connection -ComputerName $IpHote -Count 2 -Quiet)) { Write-Host "Le PC ($IpHote) ne répond pas encore au ping (normal si son pare-feu bloque le ping) : on continue." -ForegroundColor Yellow }

Etape "Identifiants (enregistrés dans le coffre de Windows de la VM, jamais dans un fichier)"
# déjà enregistrés (script relancé) : on ne redemande rien
if ((& cmdkey.exe /list:$IpHote) -match "dossizy-vm") { Write-Host "Identifiants du PC déjà enregistrés." }
else {
  $mdp = Read-Host -AsSecureString "Mot de passe du compte « dossizy-vm » du PC"
  & cmdkey.exe /add:$IpHote /user:"$NomHote\dossizy-vm" /pass:(EnClair $mdp) | Out-Null
  Remove-Variable mdp
}
if ((& cmdkey.exe /list:$Nas) -match [regex]::Escape($Nas)) { Write-Host "Identifiants du serveur déjà enregistrés." }
else {
  $nasUser = Read-Host "Identifiant du serveur $Nas (le même que sur ton PC)"
  $nasMdp = Read-Host -AsSecureString "Mot de passe du serveur $Nas"
  & cmdkey.exe /add:$Nas /user:$nasUser /pass:(EnClair $nasMdp) | Out-Null
  Remove-Variable nasMdp
}

Etape "Mêmes chemins que sur le PC"
& fsutil.exe behavior set SymlinkEvaluation L2L:1 L2R:1 R2L:1 R2R:1 | Out-Null
$depot = Join-Path $ProfilHote "Desktop\DEVELOPPEMENT\ACTIF\graphidesk"
$liens = [ordered]@{
  (Join-Path $ProfilHote "Documents\GraphiDesk\batizy")  = "\\$IpHote\DossIzy-Sessions"
  (Join-Path $depot "tools\batizy-mcp\outils")           = "\\$IpHote\DossIzy-Outils"
  (Join-Path $depot "src-tauri\assets\batizy")           = "\\$IpHote\DossIzy-Moteur"
  (Join-Path $depot "tools\vm")                          = "\\$IpHote\DossIzy-Agent"
}
foreach ($lien in $liens.Keys) {
  if (Test-Path -LiteralPath $lien) { Write-Host "déjà là : $lien"; continue }
  New-Item -ItemType Directory -Force -Path (Split-Path $lien) | Out-Null
  New-Item -ItemType SymbolicLink -Path $lien -Target $liens[$lien] | Out-Null
  Write-Host "$lien -> $($liens[$lien])"
}
# lecteurs réseau visibles aussi bien en administrateur qu'en session normale
New-ItemProperty -Path "HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System" -Name EnableLinkedConnections -Value 1 -PropertyType DWord -Force | Out-Null
if (-not (Test-Path -LiteralPath (Join-Path $depot "tools\vm\agent-vm.ps1"))) {
  throw "Les dossiers du PC ne sont pas visibles depuis la VM : vérifier 3-partager-hote.ps1 et le mot de passe de dossizy-vm."
}
# Kit du graphiste (gabarits BAT_.indd, VT, DOSSIER MAIRIE…) : une COPIE locale, tenue à jour par l'agent (InDesign ouvre mal un
# gabarit sur un partage en lecture seule) ; le compte de la session doit pouvoir y écrire
$kit = Join-Path $ProfilHote "Desktop\NOMDUDOSSIER"
New-Item -ItemType Directory -Force -Path $kit | Out-Null
& icacls.exe $kit /grant ("{0}:(OI)(CI)M" -f $Utilisateur) /Q | Out-Null

Etape "Jamais de veille ni de redémarrage surprise"
& powercfg.exe /change standby-timeout-ac 0; & powercfg.exe /change monitor-timeout-ac 0; & powercfg.exe /hibernate off
Set-ItemProperty -Path "HKCU:\Control Panel\Desktop" -Name ScreenSaveActive -Value "0"
$au = "HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate\AU"
if (-not (Test-Path $au)) { New-Item -Path $au -Force | Out-Null }   # jamais -Force sur une clé existante : il la recrée vide
New-ItemProperty -Path $au -Name NoAutoRebootWithLoggedOnUsers -Value 1 -PropertyType DWord -Force | Out-Null
$ux = "HKLM:\SOFTWARE\Microsoft\WindowsUpdate\UX\Settings"
New-ItemProperty -Path $ux -Name ActiveHoursStart -Value 6 -PropertyType DWord -Force | Out-Null
New-ItemProperty -Path $ux -Name ActiveHoursEnd -Value 23 -PropertyType DWord -Force | Out-Null
if (-not (Test-Path "HKCU:\Software\Microsoft\Windows\CurrentVersion\PushNotifications")) { New-Item -Path "HKCU:\Software\Microsoft\Windows\CurrentVersion\PushNotifications" | Out-Null }
New-ItemProperty -Path "HKCU:\Software\Microsoft\Windows\CurrentVersion\PushNotifications" -Name ToastEnabled -Value 0 -PropertyType DWord -Force | Out-Null
# rend à nouveau visible la case « Les utilisateurs doivent entrer un nom d'utilisateur et un mot de passe » de netplwiz
New-ItemProperty -Path "HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\PasswordLess\Device" -Name DevicePasswordLessBuildVersion -Value 0 -PropertyType DWord -Force | Out-Null

Etape "Agent DossIzy au démarrage de la session"
# Méthode VALIDÉE le 11/12/2026 (après 3 essais) : clé Run de la session + lanceur local qui réessaie toutes les 3 s.
#  - tâche planifiée « à l'ouverture de session » : échouait en 0x80070003 ; conhost --headless : PowerShell ne partait pas ;
#  - la console par défaut est remise sur la console classique (pas Windows Terminal) : -WindowStyle Hidden cache alors
#    VRAIMENT la fenêtre (avec Terminal, une fenêtre vide restait et la fermer tuait l'agent).
# Mesuré : agent prêt 32 s après un redémarrage de Windows, 2,8 s après la reprise d'une VM en pause.
$agent = Join-Path $ProfilHote "Desktop\DEVELOPPEMENT\ACTIF\graphidesk\tools\vm\agent-vm.ps1"
$lanceur = "C:\DossIzy\lancer-agent.ps1"
New-Item -ItemType Directory -Force -Path (Split-Path $lanceur) | Out-Null
$code = @"
# Lanceur de l'agent DossIzy (VM) : relance l'agent dès que les dossiers du PC répondent, puis à chaque arrêt (3 s d'écart)
`$agent = "$agent"
`$file = "$(Join-Path $ProfilHote "Documents\GraphiDesk\batizy\_vm")"
`$journal = "C:\DossIzy\lancer-agent.log"
try { Add-Content -LiteralPath `$journal -Value ("{0:yyyy-MM-dd HH:mm:ss}  lanceur démarré" -f (Get-Date)) } catch {}
`$verrou = New-Object Threading.Mutex(`$false, "Local\DossIzy-LanceurAgent")
if (-not `$verrou.WaitOne(0)) { exit }
while (`$true) {
  try {
    if ((Test-Path -LiteralPath `$agent) -and (Test-Path -LiteralPath `$file)) {
      Add-Content -LiteralPath `$journal -Value ("{0:yyyy-MM-dd HH:mm:ss}  lancement de l'agent" -f (Get-Date))
      & `$agent -ProfilHote "$ProfilHote"
      Add-Content -LiteralPath `$journal -Value ("{0:yyyy-MM-dd HH:mm:ss}  l'agent s'est arrêté, relance" -f (Get-Date))
    }
  } catch { try { Add-Content -LiteralPath `$journal -Value ("{0:yyyy-MM-dd HH:mm:ss}  erreur : {1}" -f (Get-Date), `$_.Exception.Message) } catch {} }
  Start-Sleep -Seconds 3
}
"@
[IO.File]::WriteAllText($lanceur, $code, [Text.UTF8Encoding]::new($true))
$console = "HKCU:\Console\%%Startup"
if (-not (Test-Path $console)) { New-Item -Path $console -Force | Out-Null }
New-ItemProperty -Path $console -Name DelegationConsole -Value "{B23D10C0-E52E-411E-9D5B-C09FDF709C7D}" -PropertyType String -Force | Out-Null
New-ItemProperty -Path $console -Name DelegationTerminal -Value "{B23D10C0-E52E-411E-9D5B-C09FDF709C7D}" -PropertyType String -Force | Out-Null
New-ItemProperty -Path "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run" -Name DossIzyAgent -PropertyType String -Force `
  -Value "$env:WINDIR\System32\WindowsPowerShell\v1.0\powershell.exe -WindowStyle Hidden -NoProfile -ExecutionPolicy Bypass -File $lanceur" | Out-Null
# ancienne tâche planifiée (VM installées avant le 11/12/2026) : retirée
Unregister-ScheduledTask -TaskName "DossIzy - agent" -Confirm:$false -ErrorAction SilentlyContinue
Write-Host "Agent lancé à chaque ouverture de session (clé Run « DossIzyAgent », lanceur $lanceur)."
Write-Host "`nReste à faire dans la VM (voir LISEZMOI.md) :" -ForegroundColor Green
Write-Host " - netplwiz : décocher « Les utilisateurs doivent entrer un nom d'utilisateur… » (connexion automatique)"
Write-Host " - installer Creative Cloud, se connecter avec le compte Adobe DÉDIÉ, puis Illustrator / Photoshop / InDesign (mêmes versions que le PC)"
Write-Host " - polices et plugins du Kit du graphiste (Raleway L.E., Cotes BAT…)"
Write-Host " - redémarrer Windows DANS la VM (jamais Restart-VM : c'est une coupure de courant) : l'agent revient seul en ~30 s"
