<#
  Étape 5 (sur le PC, sans droits administrateur) : DossIzy utilise-t-il l'Adobe de la VM ou celui du PC ?
    .\5-interrupteur.ps1            -> état (interrupteur + dernier signe de vie de l'agent de la VM)
    .\5-interrupteur.ps1 -Activer   -> Adobe dans la VM (si la VM ne répond pas, DossIzy s'arrête et te prévient)
    .\5-interrupteur.ps1 -Couper    -> Adobe du PC, comme avant
  Pris en compte au prochain lancement Adobe de DossIzy, sans redémarrer quoi que ce soit.
#>
param([switch]$Activer, [switch]$Couper)
$vm = Join-Path $env:USERPROFILE "Documents\GraphiDesk\batizy\_vm"
New-Item -ItemType Directory -Force -Path $vm | Out-Null
$cfg = Join-Path $vm "config.json"
if ($Activer) { [IO.File]::WriteAllText($cfg, '{"actif":true}', [Text.UTF8Encoding]::new($false)) }
if ($Couper) { [IO.File]::WriteAllText($cfg, '{"actif":false}', [Text.UTF8Encoding]::new($false)) }

$actif = (Test-Path $cfg) -and ((Get-Content $cfg -Raw | ConvertFrom-Json).actif -eq $true)
Write-Host ("Interrupteur : " + $(if ($actif) { "Adobe dans la VM" } else { "Adobe du PC" })) -ForegroundColor $(if ($actif) { "Green" } else { "Gray" })
$a = Join-Path $vm "agent.json"
if (Test-Path $a) {
  $j = Get-Content $a -Raw | ConvertFrom-Json
  $age = ([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() - $j.t) / 1000
  $etat = if ($age -lt 30) { "répond" } else { "NE RÉPOND PLUS" }
  Write-Host ("Agent de la VM : {0} (signe de vie il y a {1} s, {2}, état « {3} »)" -f $etat, [int]$age, $j.pc, $j.etat) -ForegroundColor $(if ($age -lt 30) { "Green" } else { "Yellow" })
  Write-Host ("Adobe dans la VM : Illustrator {0} · Photoshop {1} · InDesign {2}" -f $j.adobe.illustrator, $j.adobe.photoshop, $j.adobe.indesign)
} else { Write-Host "Agent de la VM : jamais vu (VM pas encore installée ou agent pas lancé)." -ForegroundColor Gray }
