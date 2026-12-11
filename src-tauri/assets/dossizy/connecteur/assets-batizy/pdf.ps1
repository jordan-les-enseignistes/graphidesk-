# BATizy — « Générer le PDF client » : exporte le BAT (.indd) en PDF léger, prêt à envoyer (mail, WhatsApp).
#  - si le BAT est déjà ouvert dans InDesign, on exporte ce que le graphiste voit (retouches comprises), sans l'enregistrer ni le fermer
#  - sinon on l'ouvre en arrière-plan, on exporte, on le referme sans rien enregistrer
#  - réglages PDF : ceux d'InDesign (les réglages par défaut de l'agence, images HD) ;
#    -Leger (bouton « Réduire », PDF > 20 Mo) : préréglage TEMPORAIRE 150 ppp, supprimé après l'export : rien ne change dans InDesign
#  - aucune boîte de dialogue (NEVER_INTERACT) ; le nom du PDF est choisi par GraphiDesk (jamais un fichier existant)
# Sortie : « OK <chemin du PDF> » ou « ERREUR <message> »
param([string]$Indd, [string]$Pdf, [switch]$Leger)
$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [Text.Encoding]::UTF8
function JsChaine($s) { return '"' + ($s -replace '\\', '/' -replace '"', '\"') + '"' }

if (-not (Test-Path -LiteralPath $Indd)) { Write-Output "ERREUR BAT introuvable : $Indd"; exit 1 }
if (Test-Path -LiteralPath $Pdf) { Write-Output "ERREUR Le PDF existe déjà (jamais écrasé) : $Pdf"; exit 1 }

# connexion (ou lancement) : InDesign qui démarre refuse les appels quelques secondes
$app = $null
for ($i = 0; $i -lt 60 -and -not $app; $i++) {
  try { $a = New-Object -ComObject InDesign.Application; $null = $a.DoScript("1", 1246973031); $app = $a }
  catch { Start-Sleep -Seconds 2 }
}
if (-not $app) { Write-Output "ERREUR InDesign ne répond pas"; exit 1 }

$js = @"
(function () {
  var SRC = new File($(JsChaine $Indd)), DST = new File($(JsChaine $Pdf)), LEGER = $(if ($Leger) { "true" } else { "false" });
  var avant = app.scriptPreferences.userInteractionLevel;
  app.scriptPreferences.userInteractionLevel = UserInteractionLevels.NEVER_INTERACT;
  var doc = null, ouvertParNous = false, preset = null;
  // exporter avec un préréglage modifie les « derniers réglages » d'InDesign : on les remet comme avant
  var reglagesAvant = null; try { reglagesAvant = app.pdfExportPreferences.properties; } catch (e) {}
  try {
    for (var i = 0; i < app.documents.length; i++) {
      try { if (app.documents[i].fullName.fsName.toLowerCase() === SRC.fsName.toLowerCase()) doc = app.documents[i]; } catch (e) {}
    }
    if (!doc) { doc = app.open(SRC, false); ouvertParNous = true; }
    // lien modifié (fichier placé réexporté depuis) : InDesign exporterait son APERÇU basse définition (texte pixelisé,
    // VT Lourdes 24/11/2026) -> mise à jour avant l'export, sans enregistrer le document
    if (ouvertParNous) for (var li = 0; li < doc.links.length; li++) { try { if (doc.links[li].status === LinkStatus.LINK_OUT_OF_DATE) doc.links[li].update(); } catch (e) {} }
    app.pdfExportPreferences.pageRange = PageRange.ALL_PAGES;
    if (!LEGER) {
      // HD : préréglage d'InDesign « [Qualité supérieure] » (images 300 ppp) ; les réglages du dernier export du poste
      // peuvent être allégés (150 ppp constaté sur le poste de Jordan) → jamais utilisés pour le PDF client
      var hd = null;
      for (var k = 0; k < app.pdfExportPresets.length; k++) if (/Qualit. sup.rieure|High Quality Print/i.test(app.pdfExportPresets[k].name)) hd = app.pdfExportPresets[k];
      // [Qualité supérieure] crée un PDF BALISÉ : InDesign y met des flux d'objets (PDF 1.5) sous un en-tête PDF 1.4,
      // refusé par les plateformes d'envoi strictes (dépôt BAT FreshProcess, 24/11/2026). Copie TEMPORAIRE sans balisage :
      // même structure que les BAT faits à la main (xref classique, pas de flux d'objets).
      if (hd) {
        var nomHd = "BATizy PDF client HD (temporaire)";
        try { app.pdfExportPresets.itemByName(nomHd).remove(); } catch (e) {}
        preset = app.pdfExportPresets.add({ name: nomHd });
        preset.properties = hd.properties; preset.name = nomHd;
        try { preset.includeStructure = false; } catch (e) {}
        try { preset.viewPDF = false; } catch (e) {}
        doc.exportFile(ExportFormat.PDF_TYPE, DST, false, preset);
      } else doc.exportFile(ExportFormat.PDF_TYPE, DST, false);
      return DST.exists ? "OK " + DST.fsName : "ERREUR export sans fichier";
    }
    var nom = "BATizy PDF client (temporaire)";
    try { app.pdfExportPresets.itemByName(nom).remove(); } catch (e) {}
    preset = app.pdfExportPresets.add({ name: nom });
    var regle = function (k, v) { try { preset[k] = v; } catch (e) {} };
    regle("exportReaderSpreads", false);
    regle("viewPDF", false);
    regle("colorBitmapSampling", Sampling.BICUBIC_DOWNSAMPLE);
    regle("colorBitmapSamplingDPI", 150);
    regle("thresholdToCompressColor", 225);
    regle("colorBitmapCompression", BitmapCompression.AUTO_COMPRESSION);
    regle("colorBitmapQuality", CompressionQuality.HIGH);
    regle("grayscaleBitmapSampling", Sampling.BICUBIC_DOWNSAMPLE);
    regle("grayscaleBitmapSamplingDPI", 150);
    regle("thresholdToCompressGray", 225);
    regle("grayscaleBitmapCompression", BitmapCompression.AUTO_COMPRESSION);
    regle("grayscaleBitmapQuality", CompressionQuality.HIGH);
    regle("cropMarks", false);
    regle("bleedMarks", false);
    regle("useDocumentBleedWithPDF", false);
    doc.exportFile(ExportFormat.PDF_TYPE, DST, false, preset);
    return DST.exists ? "OK " + DST.fsName : "ERREUR export sans fichier";
  } catch (e) {
    return "ERREUR " + e;
  } finally {
    try { if (preset) preset.remove(); } catch (e) {}
    try { if (reglagesAvant) app.pdfExportPreferences.properties = reglagesAvant; } catch (e) {}
    try { if (ouvertParNous && doc) doc.close(SaveOptions.NO); } catch (e) {}
    app.scriptPreferences.userInteractionLevel = avant;
  }
})();
"@

try { Write-Output ([string]$app.DoScript($js, 1246973031)) }
catch { Write-Output "ERREUR $($_.Exception.Message)"; exit 1 }
