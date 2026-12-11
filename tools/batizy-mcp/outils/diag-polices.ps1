# Diagnostic des polices (lancé dans la VM par l'agent) : fichiers, registre, et familles vues par Windows
param([string]$Motif = "Raleway")
$d = Join-Path $env:LOCALAPPDATA "Microsoft\Windows\Fonts"
"Utilisateur : $env:USERNAME — dossier $d : " + (Get-ChildItem $d -File -ErrorAction SilentlyContinue).Count + " fichiers"
Get-ChildItem $d -File -ErrorAction SilentlyContinue | Where-Object { $_.Name -match $Motif } | ForEach-Object { "fichier : " + $_.Name }
(Get-ItemProperty "HKCU:\Software\Microsoft\Windows NT\CurrentVersion\Fonts" -ErrorAction SilentlyContinue).PSObject.Properties | Where-Object { $_.Name -match $Motif } | ForEach-Object { "registre : " + $_.Name + " = " + $_.Value }
Add-Type -AssemblyName System.Drawing
(New-Object System.Drawing.Text.InstalledFontCollection).Families | Where-Object { $_.Name -match $Motif } | ForEach-Object { "Windows voit la famille : " + $_.Name }