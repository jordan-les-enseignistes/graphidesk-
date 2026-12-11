<#
  Pilote l'écran de la VM DossIzy sans fenêtre (Hyper-V, groupe « Administrateurs Hyper-V » suffisant, pas d'admin) :
    .\piloter-vm.ps1 -Capture C:\chemin\ecran.png [-Largeur 1280]   capture de l'écran de la VM
    .\piloter-vm.ps1 -Texte "bonjour"                                  tape du texte
    .\piloter-vm.ps1 -Touche Entree|Tab|Echap|Espace|Retour|Haut|Bas|Gauche|Droite|F10|Suppr   (+ -Maj, -Ctrl, -Alt)
    .\piloter-vm.ps1 -Clic 640,480 [-Largeur 1280]                    clic gauche aux coordonnées d'une capture de cette largeur
  Sert à installer et régler la VM (Claude ne peut pas cliquer dans la fenêtre de connexion, protégée par Windows).
#>
param([string]$NomVm = "DossIzy-VM", [string]$Capture, [int]$Largeur = 1280, [string]$Texte, [string]$Touche,
      [switch]$Maj, [switch]$Ctrl, [switch]$Alt, [switch]$Win, [int[]]$Clic)
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing
$ns = "root\virtualization\v2"
$vm = Get-CimInstance -Namespace $ns -ClassName Msvm_ComputerSystem -Filter "ElementName='$NomVm'"
if (-not $vm) { throw "VM « $NomVm » introuvable" }

function Resolution {
  $tete = Get-CimAssociatedInstance -InputObject $vm -ResultClassName Msvm_VideoHead | Select-Object -First 1
  if ($tete -and $tete.CurrentHorizontalResolution) { return @([int]$tete.CurrentHorizontalResolution, [int]$tete.CurrentVerticalResolution) }
  @(1024, 768)
}

if ($Capture) {
  $res = Resolution
  $l = [Math]::Min($Largeur, $res[0]); $h = [int]([Math]::Round($l * $res[1] / $res[0]))
  $svc = Get-CimInstance -Namespace $ns -ClassName Msvm_VirtualSystemManagementService
  $vssd = Get-CimAssociatedInstance -InputObject $vm -ResultClassName Msvm_VirtualSystemSettingData | Where-Object { $_.VirtualSystemType -eq "Microsoft:Hyper-V:System:Realized" } | Select-Object -First 1
  $r = Invoke-CimMethod -InputObject $svc -MethodName GetVirtualSystemThumbnailImage -Arguments @{ TargetSystem = $vssd; WidthPixels = [uint16]$l; HeightPixels = [uint16]$h }
  $o = $r.ImageData
  if (-not $o) { throw "capture vide (code $($r.ReturnValue))" }
  # RGB565 -> PNG
  $b = [Drawing.Bitmap]::new($l, $h, [Drawing.Imaging.PixelFormat]::Format16bppRgb565)
  $z = $b.LockBits([Drawing.Rectangle]::new(0, 0, $l, $h), "WriteOnly", $b.PixelFormat)
  for ($y = 0; $y -lt $h; $y++) { [Runtime.InteropServices.Marshal]::Copy($o, $y * $l * 2, [IntPtr]($z.Scan0.ToInt64() + $y * $z.Stride), $l * 2) }
  $b.UnlockBits($z); $b.Save($Capture, [Drawing.Imaging.ImageFormat]::Png)
  "capture $l x $h (écran de la VM : $($res[0]) x $($res[1])) -> $Capture"
}

$clavier = Get-CimAssociatedInstance -InputObject $vm -ResultClassName Msvm_Keyboard | Select-Object -First 1
$VK = @{ Entree = 0x0D; Tab = 0x09; Echap = 0x1B; Espace = 0x20; Retour = 0x08; Haut = 0x26; Bas = 0x28; Gauche = 0x25; Droite = 0x27;
         F1 = 0x70; F2 = 0x71; F4 = 0x73; F5 = 0x74; F10 = 0x79; F11 = 0x7A; Suppr = 0x2E; Win = 0x5B; Maj = 0x10; Ctrl = 0x11; Alt = 0x12; Fin = 0x23; Debut = 0x24 }
if ($Texte) {
  $null = Invoke-CimMethod -InputObject $clavier -MethodName TypeText -Arguments @{ asciiText = $Texte }
  # la frappe continue dans la VM après le retour de l'appel : attendre qu'elle finisse, sinon une touche envoyée
  # juste après (Entrée) arrive AU MILIEU du texte et coupe la commande (vécu le 11/12/2026)
  Start-Sleep -Milliseconds (300 + 25 * $Texte.Length)
  "texte tapé ($($Texte.Length) caractères)"
}
if ($Touche) {
  $mods = @(); if ($Ctrl) { $mods += 0x11 }; if ($Alt) { $mods += 0x12 }; if ($Maj) { $mods += 0x10 }; if ($Win) { $mods += 0x5B }
  foreach ($m in $mods) { $null = Invoke-CimMethod -InputObject $clavier -MethodName PressKey -Arguments @{ keyCode = [int]$m } }
  $code = if ($VK.ContainsKey($Touche)) { $VK[$Touche] } elseif ($Touche.Length -eq 1) { [int][char]$Touche.ToUpper() } else { throw "touche inconnue : $Touche" }
  $null = Invoke-CimMethod -InputObject $clavier -MethodName TypeKey -Arguments @{ keyCode = [int]$code }
  [array]::Reverse($mods); foreach ($m in $mods) { $null = Invoke-CimMethod -InputObject $clavier -MethodName ReleaseKey -Arguments @{ keyCode = [int]$m } }
  "touche $Touche"
}
if ($Clic) {
  $res = Resolution; $f = $res[0] / [double][Math]::Min($Largeur, $res[0])
  $souris = Get-CimAssociatedInstance -InputObject $vm -ResultClassName Msvm_SyntheticMouse | Select-Object -First 1
  if (-not $souris) { throw "souris de la VM indisponible" }
  $x = [int]($Clic[0] * $f); $y = [int]($Clic[1] * $f)
  $null = Invoke-CimMethod -InputObject $souris -MethodName SetAbsolutePosition -Arguments @{ horizontalPosition = $x; verticalPosition = $y }
  Start-Sleep -Milliseconds 150
  $null = Invoke-CimMethod -InputObject $souris -MethodName ClickButton -Arguments @{ buttonIndex = 1 }
  "clic en $x,$y (écran de la VM)"
}
