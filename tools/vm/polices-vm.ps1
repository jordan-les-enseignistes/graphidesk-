<#
  DANS LA VM, sans droits administrateur : installe pour le compte de la session les polices du PC du graphiste
  (archive C:\DossIzy\polices.zip, faite sur le PC : polices installées pour son compte + polices ajoutées au système).
  Les polices Adobe Fonts n'en font pas partie : Creative Cloud les synchronise tout seul avec le compte Adobe.
    powershell -ExecutionPolicy Bypass -File C:\DossIzy\polices-vm.ps1
#>
param([string]$Archive = "C:\DossIzy\polices.zip")
$ErrorActionPreference = "Stop"
$dest = Join-Path $env:LOCALAPPDATA "Microsoft\Windows\Fonts"
$cle = "HKCU:\Software\Microsoft\Windows NT\CurrentVersion\Fonts"
New-Item -ItemType Directory -Force -Path $dest | Out-Null
if (-not (Test-Path $cle)) { New-Item -Path $cle | Out-Null }
$tmp = Join-Path $env:TEMP "polices_dossizy"
if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
Expand-Archive -Path $Archive -DestinationPath $tmp
$n = 0; $deja = 0
foreach ($f in Get-ChildItem $tmp -File) {
  $cible = Join-Path $dest $f.Name
  if (Test-Path -LiteralPath $cible) { $deja++; continue }
  Copy-Item -LiteralPath $f.FullName -Destination $cible
  $type = if ($f.Extension -match "otf") { "OpenType" } else { "TrueType" }
  New-ItemProperty -Path $cle -Name ("{0} ({1})" -f $f.BaseName, $type) -Value $cible -PropertyType String -Force | Out-Null
  $n++
}
Remove-Item $tmp -Recurse -Force
Write-Host "$n polices installées, $deja déjà présentes. Les logiciels Adobe ouverts doivent être relancés pour les voir." -ForegroundColor Green
