// BATizy — moteur de mise en page PAR ÉTAPES (une étape = un DoScript court, enregistré à la fin).
// Si InDesign plante pendant une étape, le fichier reste dans l'état de l'étape précédente : le superviseur relance
// InDesign et refait SEULEMENT cette étape. Variables fournies par le superviseur : D (plan), ETAPE ("creer" | "page" |
// "finir"), INDEX (n° de page du plan), DEGRADE (true = ne pas placer le visuel de cette page), ENCOURS, JOURNAL_CHEMIN, PANNE.
var JOURNAL = new File(JOURNAL_CHEMIN);
function jn(m) { try { JOURNAL.encoding = "UTF-8"; JOURNAL.open("a"); JOURNAL.writeln(new Date().toTimeString().substr(0, 8) + " " + m); JOURNAL.close(); } catch (e) {} }
function panne(ici) { if (PANNE === ici) { jn("PANNE SIMULÉE : blocage " + ici); $.sleep(900000); } }

var rapport = [];
var doc = null, dst = new File(ENCOURS);

function ouvrir() {
  for (var i = 0; i < app.documents.length; i++) {
    var d0 = app.documents[i];
    try { if (d0.saved && d0.fullName.fsName === dst.fsName) { jn("déjà ouvert"); return d0; } } catch (e) {}
  }
  var d1 = app.open(dst, false); jn("ouvert"); return d1;
}
function preparer() {
  var orange = doc.colors.itemByName("BATIZY_A_DEMANDER");
  if (!orange.isValid) orange = doc.colors.add({ name: "BATIZY_A_DEMANDER", model: ColorModel.PROCESS, space: ColorSpace.CMYK, colorValue: [0, 60, 100, 0] });
  return orange;
}
function aucun() { return doc.swatches.itemByName("None"); }
function cadreVide(page, b) { return page.rectangles.add({ geometricBounds: b, strokeWeight: 0, fillColor: aucun(), strokeColor: aucun() }); }
function placer(cadre, fichier, pageNum) {
  jn("placer " + fichier + " p." + (pageNum || 1));
  app.pdfPlacePreferences.pageNumber = pageNum || 1;
  app.pdfPlacePreferences.pdfCrop = PDFCrop.CROP_MEDIA;
  cadre.frameFittingOptions.fittingOnEmptyFrame = EmptyFrameFittingOptions.PROPORTIONALLY;
  var g = cadre.place(new File(fichier))[0];
  jn("placé");
  return g;
}
function visuelAbsent(cadre, fichier, pageNum) {
  // mode dégradé : InDesign a planté deux fois en plaçant ce visuel → cadre gris + message, le graphiste le place à la main
  cadre.fillColor = doc.swatches.itemByName("Paper");
  cadre.strokeColor = doc.swatches.itemByName("Black"); cadre.strokeWeight = 0.5;
  var b = cadre.geometricBounds, t = cadre.parent.textFrames.add({ geometricBounds: [b[0] + 5, b[1] + 5, b[0] + 30, b[3] - 5] });
  t.contents = "VISUEL À PLACER À LA MAIN : " + File.decode(new File(fichier).name) + (pageNum ? " (page " + pageNum + ")" : "") + " — InDesign a planté en le plaçant.";
  t.texts[0].pointSize = "11pt"; t.texts[0].fillColor = preparer();
  rapport.push("DÉGRADÉ : visuel non placé " + fichier);
}
function texteDe(el) { try { return el.textFrames.length ? String(el.textFrames[0].contents) : ""; } catch (e) { return ""; } }
function losangeNumero(page, n) {
  var it = doc.masterSpreads.itemByName("B-Gabarit").pageItems, base = String(n).replace(/[a-z]$/, "");
  for (var pass = 0; pass < 2; pass++)
    for (var i = 0; i < it.length; i++) {
      var el = it[i].getElements()[0], t = texteDe(el).replace(/\s/g, "");
      if (t === String(n) || (pass === 1 && t === base)) {
        var d = el.duplicate(page);
        if (pass === 1) {
          // cadre du chiffre de 4 mm : élargi autour de son centre pour « 8a », corps réduit si besoin
          var tx = d.textFrames[0], tb = tx.geometricBounds, cx = (tb[1] + tb[3]) / 2;
          tx.textFramePreferences.autoSizingType = AutoSizingTypeEnum.OFF;
          tx.geometricBounds = [tb[0], cx - 6, tb[2], cx + 6];
          tx.contents = String(n);
          var ps = tx.texts[0].pointSize * 0.8; tx.texts[0].pointSize = ps; tx.recompose();
          while (tx.overflows && ps > 5) { ps -= 1; tx.texts[0].pointSize = ps; tx.recompose(); }
        }
        return d;
      }
    }
  throw new Error("losange n°" + n + " introuvable dans « B-Gabarit »");
}
function pageModele(nom) {
  for (var i = 0; i < doc.pages.length; i++) if (doc.pages[i].label === "BATIZY_MODELE_" + nom) return doc.pages[i];
  throw new Error("page modèle " + nom + " introuvable");
}
function objetEtiquete(nom) {
  var it = doc.pages[0].parent.pageItems;
  for (var i = 0; i < it.length; i++) if (it[i].label === nom) return it[i];
  throw new Error("modèle " + nom + " introuvable");
}

// ------------------------------------------------------------------ étape « créer » : gabarit, page 1, modèles
function creer() {
  for (var od = app.documents.length - 1; od >= 0; od--) { try { if (app.documents[od].fullName.fsName === dst.fsName) app.documents[od].close(SaveOptions.NO); } catch (e) {} }
  if (dst.exists) dst.remove();                       // reste d'un essai interrompu : c'est un fichier « en cours » à nous
  if (!new File(D.gabarit).copy(dst)) throw new Error("copie du gabarit impossible");
  jn("gabarit copié");
  doc = ouvrir();
  preparer();
  // date automatique du gabarit (« Bon à tirer daté du ») : avec la police Raleway_L.E. Light, les espaces normales d'une
  // variable de date ne s'affichent pas (« 18novembre202615:45 ») ; l'espace quart de cadratin, elle, s'affiche (testé 18/11)
  for (var tv = 0; tv < doc.textVariables.length; tv++) {
    try { var o = doc.textVariables[tv].variableOptions; if (o.format && String(o.format).indexOf(" ") >= 0 && /M|y|d/.test(String(o.format))) o.format = String(o.format).replace(/ /g, "\u2005"); } catch (e) {}
  }
  var p1 = doc.pages[0];
  doc.pages[1].label = "BATIZY_MODELE_avant"; doc.pages[2].label = "BATIZY_MODELE_apres"; doc.pages[3].label = "BATIZY_MODELE_vue";
  var m = doc.masterSpreads.itemByName(D.pageGabaritCommercial);
  if (m.isValid) p1.appliedMaster = m; else rapport.push("page de gabarit " + D.pageGabaritCommercial + " absente");
  for (var i = 0; i < p1.textFrames.length; i++) {
    var tf = p1.textFrames[i], y = tf.geometricBounds[0];
    if (y > 28 && y < 36) { tf.contents = D.dossier; tf.textFramePreferences.autoSizingReferencePoint = AutoSizingReferenceEnum.TOP_LEFT_POINT; tf.textFramePreferences.autoSizingType = AutoSizingTypeEnum.HEIGHT_ONLY; }
    if (y > 52 && y < 58) tf.contents = D.reference;
  }
  for (var lk = doc.links.length - 1; lk >= 0; lk--) {
    var L = doc.links[lk], par = L.parent, nomPar = par.constructor.name;
    if (nomPar !== "Story" && nomPar !== "TextFrame") continue;          // seulement les TEXTES liés
    var st = nomPar === "Story" ? par : par.parentStory;
    jn("texte lié coupé : " + L.name);
    L.unlink();
    st.contents = D.dossier;                                              // garde la mise en forme de l'en-tête
  }
  var bleu = doc.swatches.itemByName("BLEU_LES_ENSEIGNISTES");
  for (var k = 0; k < p1.rectangles.length; k++) {
    var r = p1.rectangles[k], b = r.geometricBounds, on = false;
    if (b[0] > 60 && b[0] < 63) on = b[1] > 250 ? D.cases.definitives : D.cases.provisoires;
    else if (b[0] > 100 && b[0] < 103) on = D.cases.mairie;
    else if (b[0] > 108 && b[0] < 111) on = D.cases.pose;
    else if (b[0] > 115 && b[0] < 118) on = D.cases.retrait;
    else if (b[0] > 122 && b[0] < 125) on = D.cases.livraison;
    if (on) r.fillColor = bleu;
  }
  var tVue = pageModele("vue"), tApres = pageModele("apres");
  for (var j = 0; j < tVue.textFrames.length; j++) {
    var c = tVue.textFrames[j].contents;
    if (c === "1 :") { var a = tVue.textFrames[j].duplicate(p1); a.label = "BATIZY_MODN"; a.move([-150, 160]); }
    if (c === "Xxxxx") { var bb = tVue.textFrames[j].duplicate(p1); bb.label = "BATIZY_MODT"; bb.move([-150, 170]); }
  }
  for (var g = tVue.groups.length - 1; g >= 0; g--) tVue.groups[g].remove();
  for (var j2 = tVue.textFrames.length - 1; j2 >= 0; j2--) { var c2 = tVue.textFrames[j2].contents; if (c2 === "1 :" || c2 === "Xxxxx") tVue.textFrames[j2].remove(); }
  if (!D.lumineux) {
    var mi = tApres.masterPageItems;
    for (var q = 0; q < mi.length; q++)
      if (mi[q].constructor.name === "TextFrame" && mi[q].contents.indexOf("arrivée électrique") >= 0) mi[q].override(tApres).remove();
  }
}

// ------------------------------------------------------------------ étape « page » : UNE page du plan
function construirePage(i) {
  doc = ouvrir();
  var orange = preparer(), sp = D.pages[i];
  var modele = pageModele(sp.type === "avant" ? "avant" : sp.type === "apres" ? "apres" : "vue");
  for (var pp = doc.pages.length - 1; pp >= 0; pp--) if (doc.pages[pp].label === "BATIZY_PAGE_" + i) { doc.pages[pp].remove(); jn("page " + (i + 1) + " déjà présente : refaite"); }
  var page = doc.pages.itemByID(modele.duplicate(LocationOptions.AT_END).id);
  page.label = "BATIZY_PAGE_" + i;
  jn("page " + (i + 1) + " " + sp.type + (DEGRADE ? " (DÉGRADÉ)" : ""));
  panne("page" + (i + 1));
  if (sp.type === "avant" || sp.type === "apres") {
    for (var tf = page.textFrames.length - 1; tf >= 0; tf--) {
      var x = page.textFrames[tf], cx = x.contents;
      if (cx.indexOf("Mise en situation") === 0) {
        app.findTextPreferences = NothingEnum.NOTHING; app.changeTextPreferences = NothingEnum.NOTHING;
        app.findTextPreferences.findWhat = sp.type === "avant" ? "après travaux" : "avant travaux";
        app.changeTextPreferences.changeTo = sp.type === "avant" ? "avant travaux" : "après travaux";
        x.changeText();
        x.texts[0].hyphenation = false;
        var xb = x.geometricBounds; x.geometricBounds = [xb[0], xb[1], xb[2], xb[3] + 6];
        app.findTextPreferences = NothingEnum.NOTHING; app.changeTextPreferences = NothingEnum.NOTHING;
      }
      if (sp.type === "avant" && cx.indexOf("Attention, la mise en situation") === 0) x.remove();
      if (sp.type === "apres" && D.peinture && cx.indexOf("Attention, la mise en situation") === 0) {
        x.parentStory.insertionPoints[-1].contents = "\rLa peinture de la façade n'est pas réalisée par Les Enseignistes.";
        x.textFramePreferences.autoSizingReferencePoint = AutoSizingReferenceEnum.BOTTOM_LEFT_POINT;
        x.textFramePreferences.autoSizingType = AutoSizingTypeEnum.HEIGHT_ONLY;
      }
    }
    if (sp.type === "apres" && D.mentionApres) {
      var mpa = page.masterPageItems;
      for (var qa = 0; qa < mpa.length; qa++)
        if (mpa[qa].constructor.name === "TextFrame" && mpa[qa].contents.indexOf("arrivée électrique") >= 0) {
          // l'override déplace le cadre (gabarit ≠ page) : on lui redonne la place qu'il a sur la page, puis on le laisse grandir vers le haut
          var gbm = mpa[qa].geometricBounds, fa = mpa[qa].override(page);
          fa.geometricBounds = gbm;
          fa.parentStory.insertionPoints[-1].contents = " " + D.mentionApres;
          fa.textFramePreferences.autoSizingReferencePoint = AutoSizingReferenceEnum.BOTTOM_LEFT_POINT;
          fa.textFramePreferences.autoSizingType = AutoSizingTypeEnum.HEIGHT_ONLY;
          jn("mention après : " + D.mentionApres + " (cadre " + fa.geometricBounds.join("/") + ")");
        }
    }
    if (sp.type === "avant") {
      var mp = page.masterPageItems;
      for (var q = 0; q < mp.length; q++)
        if (mp[q].constructor.name === "TextFrame" && mp[q].contents.indexOf("arrivée électrique") >= 0) mp[q].override(page).remove();
    }
    var cadre = null;
    for (var r = 0; r < page.rectangles.length; r++) if (page.rectangles[r].geometricBounds[0] > 25) cadre = page.rectangles[r];
    if (!cadre) { cadre = cadreVide(page, [31, 12.7, 185, 284.3]); cadre.sendToBack(); }
    if (DEGRADE) visuelAbsent(cadre, sp.fichier, sp.page);
    else { placer(cadre, sp.fichier, sp.page); cadre.fit(FitOptions.PROPORTIONALLY); cadre.fit(FitOptions.CENTER_CONTENT); }
    return;
  }
  if (sp.titre) {
    for (var tt = 0; tt < page.textFrames.length; tt++) {
      var tx0 = page.textFrames[tt];
      if (String(tx0.contents).indexOf("Mise en situation") === 0) {
        app.findTextPreferences = NothingEnum.NOTHING; app.changeTextPreferences = NothingEnum.NOTHING;
        app.findTextPreferences.findWhat = "sans déformation"; app.changeTextPreferences.changeTo = sp.titre; tx0.changeText();
        app.findTextPreferences.findWhat = "Mise en situation : "; app.changeTextPreferences.changeTo = ""; tx0.changeText();
        app.findTextPreferences = NothingEnum.NOTHING; app.changeTextPreferences = NothingEnum.NOTHING;
      }
    }
  }
  var modN = objetEtiquete("BATIZY_MODN"), modT = objetEtiquete("BATIZY_MODT");
  var leg = [];
  var cle = function (x) { var m = String(x).match(/^(\d+)(.*)$/); return m ? [Number(m[1]), m[2]] : [9999, String(x)]; };
  var tries = sp.elements.slice().sort(function (a, b) { var A = cle(a[0]), B = cle(b[0]); return A[0] - B[0] || (A[1] < B[1] ? -1 : A[1] > B[1] ? 1 : 0); });
  // pages « Zoom » : AUCUNE légende (comme les BAT des graphistes) : la fiche prend toute la page
  var sansLegende = /^zoom/i.test(String(sp.titre || ""));
  for (var e2 = 0; e2 < tries.length && !sansLegende; e2++) {
    var num = String(tries[e2][0]), dejaVu = false;
    for (var e3 = 0; e3 < e2; e3++) if (String(tries[e3][0]) === num) dejaVu = true;
    if (dejaVu) continue;
    var n = modN.duplicate(page), t = modT.duplicate(page);
    n.label = ""; t.label = "";
    n.contents = num + " :";
    var nb = n.geometricBounds; n.geometricBounds = [nb[0], nb[1], nb[2], nb[1] + 8];
    t.geometricBounds = [t.geometricBounds[0], 21.5, t.geometricBounds[2], 284.3];
    t.contents = D.legendes[num];
    t.textFramePreferences.autoSizingReferencePoint = AutoSizingReferenceEnum.TOP_LEFT_POINT;
    t.textFramePreferences.autoSizingType = AutoSizingTypeEnum.HEIGHT_ONLY;
    jn("légende " + num);
    // demande au client (kit d'informations) en bleu italique
    app.findGrepPreferences = NothingEnum.NOTHING; app.findGrepPreferences.findWhat = "CLIENT :.*$";
    var bl = t.parentStory.findGrep();
    for (var q2 = 0; q2 < bl.length; q2++) { bl[q2].fillColor = doc.swatches.itemByName("BLEU_LES_ENSEIGNISTES"); try { bl[q2].fontStyle = "Italic"; } catch (e) {} }
    app.findGrepPreferences = NothingEnum.NOTHING;
    leg.push([n, t]);
  }
  if (D.mentionLegendes && !sansLegende) {
    var tm = modT.duplicate(page); tm.label = "";
    tm.geometricBounds = [tm.geometricBounds[0], 12.7, tm.geometricBounds[2], 284.3];
    tm.contents = D.mentionLegendes;
    tm.textFramePreferences.autoSizingReferencePoint = AutoSizingReferenceEnum.TOP_LEFT_POINT;
    tm.textFramePreferences.autoSizingType = AutoSizingTypeEnum.HEIGHT_ONLY;
    try { tm.texts[0].fontStyle = "Italic"; } catch (e) {}
    leg.push([null, tm]);
  }
  var total = 0;
  var ECART_LEG = 0.6;   // interligne entre deux légendes (était 1 mm) : chaque mm gagné va à la maquette
  for (var l = 0; l < leg.length; l++) { var tb = leg[l][1].geometricBounds; total += (tb[2] - tb[0]) + ECART_LEG; }
  var y = Math.min(188, 196 - total);
  for (var l2 = 0; l2 < leg.length; l2++) { if (leg[l2][0]) leg[l2][0].move([12.7, y]); leg[l2][1].move([leg[l2][0] ? 21.5 : 12.7, y]); y = leg[l2][1].geometricBounds[2] + ECART_LEG; }
  var haut = 23, bas = Math.min(188, 196 - total) - 2.5;   // bandeau de titre fini à 20 mm ; 2,5 mm au-dessus des légendes
  if (bas - haut < 70) rapport.push("page " + page.name + " : peu de place pour la maquette (" + Math.round(bas - haut) + " mm)");
  var imgs = sp.images || [{ fichier: sp.fichier, page: sp.page, zone: sp.zone }];
  var cellules = [], H = bas - haut, ECART = 10;
  // 1er passage : placer chaque visuel pour connaître ses proportions
  for (var im = 0; im < imgs.length; im++) {
    var cv = cadreVide(page, [haut, 12.7, bas, 284.3]);
    if (DEGRADE) { visuelAbsent(cv, imgs[im].fichier, imgs[im].page); return; }
    var g0 = placer(cv, imgs[im].fichier, imgs[im].page);
    var gb0 = g0.geometricBounds, k0 = g0.horizontalScale / 100;
    var nw = (gb0[3] - gb0[1]) / k0, nh = (gb0[2] - gb0[0]) / k0, z0 = imgs[im].zone || [0, 0, nw, nh];
    if (imgs[im].zone && D.coordsPct) z0 = [nw * z0[0] / 100, nh * z0[1] / 100, nw * z0[2] / 100, nh * z0[3] / 100];
    cellules.push({ cadre: cv, g: g0, z: z0, r: (z0[2] - z0[0]) / (z0[3] - z0[1]) });
  }
  // hauteur commune : tout tient dans la largeur utile
  var somme = 0; for (var c1 = 0; c1 < cellules.length; c1++) somme += cellules[c1].r;
  var Hc = Math.min(H, (271.6 - ECART * (cellules.length - 1)) / somme);
  var largeurTot = Hc * somme + ECART * (cellules.length - 1), xc = 12.7 + (271.6 - largeurTot) / 2;
  for (var c2 = 0; c2 < cellules.length; c2++) {
    var ce = cellules[c2], zz = ce.z, s0 = Hc / (zz[3] - zz[1]);
    ce.g.horizontalScale = s0 * 100; ce.g.verticalScale = s0 * 100;
    var w0 = (zz[2] - zz[0]) * s0, y00 = haut + (H - Hc) / 2;
    ce.cadre.geometricBounds = [y00, xc, y00 + Hc, xc + w0];
    ce.g.move([xc - zz[0] * s0, y00 - zz[1] * s0]);
    ce.cadre.sendToBack();
    ce.x0 = xc; ce.y0 = y00; ce.s = s0;
    xc += w0 + ECART;
  }
  for (var e = 0; e < sp.elements.length; e++) {
    var el = sp.elements[e], ci = cellules[el[4] || 0], lo = losangeNumero(page, el[0]);
    var lb = lo.geometricBounds, lw = lb[3] - lb[1], lh = lb[2] - lb[0];
    // coordonnées en mm de la page, ou (plan produit par l'IA) en % de la page / de la zone cadrée
    var exm = D.coordsPct ? ci.z[0] + (el[1] / 100) * (ci.z[2] - ci.z[0]) : el[1];
    var eym = D.coordsPct ? ci.z[1] + (el[2] / 100) * (ci.z[3] - ci.z[1]) : el[2];
    var ex = ci.x0 + (exm - ci.z[0]) * ci.s, ey = ci.y0 + (eym - ci.z[1]) * ci.s, cote = el[3] || "gauche";
    var px = ex - lw - 1, py = ey - lh / 2;
    if (cote === "haut") { px = ex; py = ey - lh - 1; }
    if (cote === "bas") { px = ex; py = ey + 1; }
    if (cote === "droite") { px = ex + 1; py = ey - lh / 2; }
    if (px < 3) { px = ex; py = ey - lh - 1; }
    if (sansLegende) {
      // page Zoom : le numéro va TOUJOURS dans la marge, à gauche du visuel (jamais sur l'objet ni sur ses petits textes),
      // à la hauteur visée ; visuel trop large pour la marge → au-dessus de son coin gauche
      // la marge doit être libre : ni hors page, ni sur le visuel précédent (plusieurs visuels côte à côte) ; sinon au-dessus du
      // coin gauche du visuel, les numéros d'un même visuel côte à côte (jamais empilés au même endroit)
      var xMarge = ci.x0 - lw - 3, yVis = ci.y0, hVis = (ci.z[3] - ci.z[1]) * ci.s;
      var ip = (el[4] || 0) - 1, finPrec = ip >= 0 ? cellules[ip].x0 + (cellules[ip].z[2] - cellules[ip].z[0]) * cellules[ip].s : 0;
      if (xMarge >= Math.max(12.7, finPrec + 1)) { px = xMarge; py = Math.min(Math.max(ey - lh / 2, yVis), yVis + hVis - lh); }
      else { ci.auCoin = (ci.auCoin || 0) + 1; px = ci.x0 + (ci.auCoin - 1) * (lw + 2); py = yVis - lh - 1.5; }
    }
    lo.move([px, Math.max(22, py)]);
  }
}

// ------------------------------------------------------------------ étape « finir » : liens, modèles retirés
function finir() {
  doc = ouvrir();
  for (var k = 0; k < doc.links.length; k++) {
    var L = doc.links[k];
    if (L.status === LinkStatus.LINK_MISSING || L.status === LinkStatus.LINK_INACCESSIBLE) { rapport.push("LIEN MANQUANT : " + L.name); continue; }
    if (L.status !== LinkStatus.LINK_OUT_OF_DATE) continue;
    var nomPar = L.parent.constructor.name;
    if (nomPar === "Story" || nomPar === "TextFrame") { jn("texte lié périmé coupé : " + L.name); L.unlink(); continue; }   // jamais update() sur un texte
    jn("mise à jour image " + L.name); try { L.update(); } catch (e) { rapport.push("lien non mis à jour : " + L.name); }
  }
  for (var pl = 0; pl < doc.pages.length; pl++) if (String(doc.pages[pl].label).indexOf("BATIZY_PAGE_") === 0) doc.pages[pl].label = "";
  jn("retrait des pages modèles");
  pageModele("avant").remove(); pageModele("apres").remove(); pageModele("vue").remove();
  jn("retrait des modèles de légende");
  objetEtiquete("BATIZY_MODN").remove(); objetEtiquete("BATIZY_MODT").remove();
  if (D.apercu) {
    try {
      var dos = new Folder(D.apercu);
      if (dos.exists) { var vieux = dos.getFiles("*.jpg"); for (var v = 0; v < vieux.length; v++) vieux[v].remove(); } else dos.create();
      app.jpegExportPreferences.jpegExportRange = ExportRangeOrAllPages.EXPORT_ALL;
      app.jpegExportPreferences.exportResolution = 110;
      app.jpegExportPreferences.jpegQuality = JPEGOptionsQuality.MEDIUM;
      try { app.jpegExportPreferences.exportingSpread = false; } catch (e) {}
      doc.exportFile(ExportFormat.JPG, new File(dos.fsName + "/page.jpg"), false);
      jn("aperçus exportés");
    } catch (e) { rapport.push("aperçus impossibles : " + e); }
  }
  jn("fini");
}

// ------------------------------------------------------------------ exécution d'une étape
app.scriptPreferences.measurementUnit = MeasurementUnits.MILLIMETERS;
var resultat;
try {
  jn("---- étape " + ETAPE + (ETAPE === "page" ? " " + (INDEX + 1) : ""));
  if (ETAPE === "creer") creer();
  else if (ETAPE === "page") construirePage(INDEX);
  else if (ETAPE === "finir") finir();
  else throw new Error("étape inconnue " + ETAPE);
  doc.save(dst);
  jn("enregistré");
  if (ETAPE === "page") panne("apres-page" + (INDEX + 1));   // test : blocage APRÈS l'enregistrement (l'étape rejouée ne doit pas doubler la page)
  resultat = "OK " + ETAPE + (rapport.length ? " | " + rapport.join(" | ") : "") + " | pages " + doc.pages.length;
} catch (e) {
  jn("ERREUR " + e + " ligne " + e.line);
  resultat = "ERREUR " + ETAPE + " : " + e + " (ligne " + e.line + ")";
} finally {
  // jamais d'enregistrement partiel : en cas d'erreur, le fichier reste à l'état de l'étape précédente
  try { if (doc && doc.isValid && (ETAPE === "finir" || String(resultat).indexOf("ERREUR") === 0)) doc.close(SaveOptions.NO); } catch (e2) {}
  app.scriptPreferences.measurementUnit = AutoEnum.AUTO_VALUE;
}
resultat;
