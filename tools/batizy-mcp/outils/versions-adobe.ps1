<#
  Versions exactes d'Illustrator, Photoshop et InDesign (sur le PC ou, lancé par l'agent, dans la VM) : à comparer des deux côtés.
#>
$exe = [ordered]@{
  Illustrator = "C:\Program Files\Adobe\Adobe Illustrator 2027\Support Files\Contents\Windows\Illustrator.exe"
  Photoshop   = "C:\Program Files\Adobe\Adobe Photoshop 2027\Photoshop.exe"
  InDesign    = "C:\Program Files\Adobe\Adobe InDesign 2027\InDesign.exe"
}
foreach ($n in $exe.Keys) {
  $v = if (Test-Path -LiteralPath $exe[$n]) { (Get-Item -LiteralPath $exe[$n]).VersionInfo.ProductVersion } else { "absent" }
  "{0} {1}" -f $n, $v
}
"Machine $env:COMPUTERNAME"
