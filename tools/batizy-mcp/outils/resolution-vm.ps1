# Résolution d'écran de la session (sans fenêtre de confirmation) : 1920 x 1080 par défaut
param([int]$Largeur = 1920, [int]$Hauteur = 1080)
Add-Type @"
using System; using System.Runtime.InteropServices;
public class EcranVm {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] public struct DEVMODE {
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string dmDeviceName;
    public short dmSpecVersion, dmDriverVersion, dmSize, dmDriverExtra; public int dmFields;
    public int dmPositionX, dmPositionY, dmDisplayOrientation, dmDisplayFixedOutput;
    public short dmColor, dmDuplex, dmYResolution, dmTTOption, dmCollate;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string dmFormName;
    public short dmLogPixels; public int dmBitsPerPel, dmPelsWidth, dmPelsHeight, dmDisplayFlags, dmDisplayFrequency,
      dmICMMethod, dmICMIntent, dmMediaType, dmDitherType, dmReserved1, dmReserved2, dmPanningWidth, dmPanningHeight; }
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern bool EnumDisplaySettings(string d, int m, ref DEVMODE dm);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int ChangeDisplaySettings(ref DEVMODE dm, int f);
}
"@
$dm = New-Object EcranVm+DEVMODE; $dm.dmSize = [Runtime.InteropServices.Marshal]::SizeOf($dm)
$null = [EcranVm]::EnumDisplaySettings($null, -1, [ref]$dm)
"avant : $($dm.dmPelsWidth) x $($dm.dmPelsHeight)"
$dm.dmPelsWidth = $Largeur; $dm.dmPelsHeight = $Hauteur; $dm.dmFields = 0x80000 -bor 0x100000
$r = [EcranVm]::ChangeDisplaySettings([ref]$dm, 1)   # 1 = enregistré, gardé aux prochains démarrages
"résultat : $r (0 = réussi)"