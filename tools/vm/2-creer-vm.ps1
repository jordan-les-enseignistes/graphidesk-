#Requires -RunAsAdministrator
<#
  Étape 2 (sur le PC, en administrateur, après le redémarrage) : crée la VM DossIzy et la démarre sur l'ISO de Windows 11.
    .\2-creer-vm.ps1 -Iso "C:\VM\Win11_Francais_x64.iso"
  - Windows 11 : génération 2, démarrage sécurisé, TPM virtuel.
  - Une seule carte réseau : « DossIzy-Interne » (réseau privé PC <-> VM à adresses FIXES : PC 192.168.250.1, VM 192.168.250.2)
    + NAT « DossIzy-NAT » sur le PC : la VM sort par le PC, donc par son tunnel WireGuard de télétravail (serveur du bureau,
    sites filtrés sur l'IP du bureau) ou par le réseau du bureau. Le « Default Switch » ne passe PAS un tunnel complet (11/12/2026).
  - Pas de DHCP sur ce réseau : pendant l'installation de Windows, à l'écran « pas de connexion », Maj+F10 puis
      netsh interface ipv4 set address name="Ethernet" static 192.168.250.2 255.255.255.0 192.168.250.1 1
      netsh interface ipv4 set dnsservers name="Ethernet" static 192.168.10.254 primary
      netsh interface ipv4 set subinterface "Ethernet" mtu=1380 store=persistent   (sinon les gros téléchargements bloquent dans le tunnel)
  - Mémoire fixe (Photoshop se règle mal avec une mémoire qui varie), pas de points de contrôle automatiques,
    redémarre avec le PC et se met en pause (état sauvegardé, Adobe resté ouvert) quand le PC s'éteint.
#>
param(
  [Parameter(Mandatory)][string]$Iso,
  [string]$Nom = "DossIzy-VM",
  [string]$Dossier = "C:\VM",
  [int]$Processeurs = 6,
  [int]$MemoireGo = 20,
  [int]$DisqueGo = 200,
  [string]$IpHote = "192.168.250.1"
)
$ErrorActionPreference = "Stop"
if (-not (Test-Path -LiteralPath $Iso)) { throw "ISO introuvable : $Iso" }
if (Get-VM -Name $Nom -ErrorAction SilentlyContinue) { throw "La VM « $Nom » existe déjà : rien n'est modifié." }

# réseau privé PC <-> VM, adresse fixe côté PC
if (-not (Get-VMSwitch -Name "DossIzy-Interne" -ErrorAction SilentlyContinue)) {
  New-VMSwitch -Name "DossIzy-Interne" -SwitchType Internal | Out-Null
  Start-Sleep -Seconds 3
}
$carte = Get-NetAdapter | Where-Object { $_.Name -eq "vEthernet (DossIzy-Interne)" }
if (-not (Get-NetIPAddress -InterfaceIndex $carte.ifIndex -IPAddress $IpHote -ErrorAction SilentlyContinue)) {
  New-NetIPAddress -InterfaceIndex $carte.ifIndex -IPAddress $IpHote -PrefixLength 24 | Out-Null
}
if (-not (Get-NetNat -Name "DossIzy-NAT" -ErrorAction SilentlyContinue)) {
  New-NetNat -Name "DossIzy-NAT" -InternalIPInterfaceAddressPrefix "192.168.250.0/24" | Out-Null
}

$vhd = Join-Path $Dossier "$Nom\$Nom.vhdx"
New-Item -ItemType Directory -Force -Path (Split-Path $vhd) | Out-Null
New-VM -Name $Nom -Generation 2 -MemoryStartupBytes ($MemoireGo * 1GB) -NewVHDPath $vhd -NewVHDSizeBytes ($DisqueGo * 1GB) -SwitchName "DossIzy-Interne" -Path $Dossier | Out-Null
Set-VM -Name $Nom -ProcessorCount $Processeurs -StaticMemory -AutomaticCheckpointsEnabled $false -CheckpointType Production `
  -AutomaticStartAction Start -AutomaticStartDelay 30 -AutomaticStopAction Save
Get-VMNetworkAdapter -VMName $Nom | Rename-VMNetworkAdapter -NewName "DossIzy-Interne"
Set-VMNetworkAdapter -VMName $Nom -Name "DossIzy-Interne" -StaticMacAddress "00155DDD0001"
Set-VMKeyProtector -VMName $Nom -NewLocalKeyProtector
Enable-VMTPM -VMName $Nom
Set-VMFirmware -VMName $Nom -EnableSecureBoot On -SecureBootTemplate MicrosoftWindows
$dvd = Add-VMDvdDrive -VMName $Nom -Path $Iso -Passthru
Set-VMFirmware -VMName $Nom -FirstBootDevice $dvd

Start-VM -Name $Nom
Start-Process vmconnect.exe -ArgumentList "localhost", $Nom
Write-Host "VM « $Nom » créée et démarrée : $Processeurs processeurs, $MemoireGo Go, disque $DisqueGo Go ($vhd)." -ForegroundColor Green
Write-Host "Dans la fenêtre qui s'ouvre : appuie sur une touche pour démarrer sur le DVD, puis installe Windows 11 Professionnel"
Write-Host "(« Je n'ai pas de clé de produit », l'activation se fera ensuite dans Paramètres > Système > Activation)."
