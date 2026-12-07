(function (params) {
    // Barre de progression — seulement avec l'option fonds perdus intelligents (sans elle, l'outil est strictement inchangé).
    // Ouverte ici, elle est confiée à fp_intelligent.jsx qui la mène jusqu'au message de fin.
    var barre = { maj: function () {}, fermer: function () {} };
    try {
        if (!app || app.documents.length === 0) {
            throw new Error("Aucun document Illustrator n'est ouvert.");
        }

        var doc = app.activeDocument;
        if (params.fpIntelligent === true) barre = creerBarre();
        barre.maj(0.02, "Vectorisation des textes et des contours…");

        // ===== ÉTAPE 1: VECTORISATION CONDITIONNELLE =====
        try {
            var textItems = [];
            var contourItems = [];
            
            for (var i = 0; i < doc.textFrames.length; i++) {
                if (!doc.textFrames[i].locked && !doc.textFrames[i].hidden) {
                    textItems.push(doc.textFrames[i]);
                }
            }
            
            for (var j = 0; j < doc.pathItems.length; j++) {
                var pathItem = doc.pathItems[j];
                if (!pathItem.locked && !pathItem.hidden && pathItem.stroked) {
                    contourItems.push(pathItem);
                }
            }
            
            if (textItems.length > 0) {
                doc.selection = null;
                for (var t = 0; t < textItems.length; t++) {
                    textItems[t].selected = true;
                }
                
                var vectoTexteFile = new File(params.vectoTexteActionPath);
                if (vectoTexteFile.exists) {
                    app.loadAction(vectoTexteFile);
                    app.doScript("vecto_texte", "Ensemble 4");
                    app.unloadAction("Ensemble 4", "");
                }
            }

            if (contourItems.length > 0) {
                doc.selection = null;
                for (var c = 0; c < contourItems.length; c++) {
                    contourItems[c].selected = true;
                }

                var vectoContourFile = new File(params.vectoContourActionPath);
                if (vectoContourFile.exists) {
                    app.loadAction(vectoContourFile);
                    app.doScript("vecto_contour", "Ensemble 5");
                    app.unloadAction("Ensemble 5", "");
                }
            }
            
        } catch (vectoError) {
            // Continue en cas d'erreur
        }

        doc.selection = null;

        // ===== ÉTAPE 2: PHASE 1 =====
        barre.maj(0.06, "Préparation des calques…");
        prepareLayersStructure(doc);
        processArtworkLayer(doc, params.dejaEchelle === true);
        barre.maj(0.1, "Création du contour de découpe…");
        duplicateToCutContour(doc);

        // ===== ÉTAPE 3: PHASE 2 =====
        barre.maj(0.13, "Fonds perdus : décalage de 5 mm…");
        executePhase2Logic(doc, params);

        // ===== ÉTAPE 4: FINALISATION CUTCONTOUR =====
        barre.maj(0.18, "Finalisation du contour de découpe…");
        finalizeCutContour(doc, params);

        // ===== ÉTAPE 5: BLANC DE SOUTIEN (pose en intérieur / vitrophanie) =====
        var blancOk = false;
        if (params.poseInterieur === true) {
            barre.maj(0.21, "Blanc de soutien…");
            blancOk = executeWHITE(doc, params);
        }
        barre.maj(0.23, "Alignement du contour de découpe…");

        // ===== ÉTAPE 6: ALIGNEMENT DU CONTOUR DE DÉCOUPE =====
        // L'alignement d'un contour n'est PAS accessible au script Illustrator
        // (la DOM expose l'extrémité, la jonction, l'épaisseur — pas
        // l'alignement). On passe donc par une action, seule voie possible.
        //
        // ⚠ L'action commence par « Tout sélectionner ». Jouée telle quelle en
        // fin de traitement, elle écraserait l'épaisseur de contour de TOUT le
        // document, visuel compris. On VERROUILLE donc tous les calques sauf
        // CutContour : « Tout sélectionner » ne peut alors attraper que la
        // découpe. Les états de verrouillage sont restaurés juste après.
        alignerContourDecoupe(doc, params);

        app.redraw();

        var msgFin = "🎉 AUTOMATISATION TERMINÉE ! 🎉\n\n" +
              "═══════════════════════════════════\n" +
              "📋 ACTION MANUELLE REQUISE :\n" +
              "• Appliquer la nuance \"CutContour\"\n" +
              "  du nuancier \"Colorado\"\n";
        if (params.poseInterieur === true) {
            msgFin += blancOk
                ? "• Appliquer la vraie nuance \"White\" sur le calque WHITE\n" +
                  "  (surimpression du fond déjà cochée)\n"
                : "• ⚠️ Blanc de soutien : ÉCHEC de la génération, à faire à la main\n";
        }
        msgFin += "\n⚠️  VÉRIFICATIONS IMPORTANTES :\n" +
              "• Contrôler les fonds perdus\n" +
              "• Vérifier les tracés\n" +
              "• Valider la laize de votre adhésif\n\n" +
              "✅ Votre fichier de fabrication est prêt !";
        // Fonds perdus intelligents : on signale à GraphiDesk que l'automatisation est terminée (petit fichier
        // temporaire), puis on enchaîne ICI MÊME sur la correction des fonds perdus — dans le même lancement, donc sans
        // nouvelle confirmation d'Illustrator. C'est elle qui affichera ce message à la fin.
        // Sans cette option, rien ne change : le message s'affiche comme avant.
        if (params.fpIntelligent === true) {
            signalerFin(true, msgFin);
            params.messageFin = msgFin;
            params.barre = barre;
            if (!enchainerFondsPerdus()) {
                barre.fermer();
                if (params.silencieux !== true) alert(msgFin);
            }
        } else {
            alert(msgFin);
        }

        return { success: true, message: "Automatisation terminée" };

    } catch (error) {
        barre.fermer();
        if (params && params.fpIntelligent === true) signalerFin(false, error.message);
        if (!(params && params.silencieux === true)) alert("❌ Erreur : " + error.message);
        return { success: false, error: error.message };
    }

    // ===== FONCTIONS =====
    // Barre de progression : une petite palette au milieu de l'écran, mise à jour entre les étapes.
    // Si elle ne peut pas s'afficher, l'outil continue sans elle. (La même existe dans fp_intelligent.jsx.)
    function creerBarre() {
        var w = null, libelle = null, jauge = null;
        try {
            w = new Window("palette", "GraphiDesk \u2014 Adh\u00e9sif", undefined, { closeButton: false });
            w.orientation = "column"; w.alignChildren = "fill"; w.margins = 18; w.spacing = 10;
            libelle = w.add("statictext", undefined, "Pr\u00e9paration\u2026");
            libelle.preferredSize.width = 400;
            jauge = w.add("progressbar", undefined, 0, 1000);
            jauge.preferredSize = [400, 14];
            w.center(); w.show(); w.update();
        } catch (eBarre) { w = null; }
        return {
            // fraction : 0 à 1 (null = inchangée) ; texte : libellé (null = inchangé)
            maj: function (fraction, texte) {
                if (!w) return;
                try {
                    if (texte !== null && texte !== undefined && libelle.text !== texte) libelle.text = texte;
                    if (fraction !== null && fraction !== undefined) jauge.value = Math.round(Math.max(0, Math.min(1, fraction)) * 1000);
                    w.update();
                } catch (eMaj) {}
            },
            fermer: function () { if (w) { try { w.close(); } catch (eFerme) {} w = null; } }
        };
    }

    // Fonds perdus intelligents : exécute fp_intelligent.jsx (rangé à côté de ce script) à la suite, étape « tout ».
    // Renvoie false s'il n'a pas pu être lancé — GraphiDesk en est alors prévenu et l'outil se termine comme d'habitude.
    function enchainerFondsPerdus() {
        try {
            var f = new File(new File(params.offsetActionPath).parent.parent.fsName + "/scripts/fp_intelligent.jsx");
            if (!f.exists) throw new Error("script fp_intelligent.jsx introuvable");
            f.encoding = "UTF-8";
            if (!f.open("r")) throw new Error("script fp_intelligent.jsx illisible");
            var code = f.read();
            f.close();
            params.etape = "tout";
            eval(code);
            return true;
        } catch (eSuite) {
            ecrireSignal("graphidesk_fp_geometrie.json", false, eSuite.message);
            ecrireSignal("graphidesk_fp_fin.json", false, eSuite.message);
            return false;
        }
    }

    // Écrit <temp>/graphidesk_adhesif_fin.json : {"ok":true|false,"message":"…"} (ou "erreur")
    function signalerFin(ok, texte) { ecrireSignal("graphidesk_adhesif_fin.json", ok, texte); }
    function ecrireSignal(nom, ok, texte) {
        try {
            var s = String(texte), r = "", i, c, n, h;
            for (i = 0; i < s.length; i++) {
                c = s.charAt(i); n = s.charCodeAt(i);
                if (c === "\\") r += "\\\\";
                else if (c === "\"") r += "\\\"";
                else if (n === 10) r += "\\n";
                else if (n === 13) r += "\\r";
                else if (n < 32 || n > 126) { h = n.toString(16); while (h.length < 4) h = "0" + h; r += "\\u" + h; }
                else r += c;
            }
            var tmp = new File(Folder.temp + "/" + nom + ".tmp");
            tmp.encoding = "UTF-8";
            tmp.open("w");
            tmp.write("{\"ok\":" + (ok ? "true" : "false") + ",\"" + (ok ? "message" : "erreur") + "\":\"" + r + "\"}");
            tmp.close();
            var cible = new File(Folder.temp + "/" + nom);
            if (cible.exists) cible.remove();
            tmp.rename(nom);
        } catch (eFin) {}
    }

    function alignerContourDecoupe(doc, params) {
        if (!params || !params.alignCentreActionPath) return;
        var fichier = new File(params.alignCentreActionPath);
        if (!fichier.exists) return;

        var etats = [];
        var i;
        try {
            // mémoriser puis verrouiller tout sauf la découpe
            for (i = 0; i < doc.layers.length; i++) {
                var lay = doc.layers[i];
                etats.push({ calque: lay, verrou: lay.locked, cache: lay.visible });
                var estDecoupe = String(lay.name) === "CutContour";
                lay.locked = !estDecoupe;
                if (estDecoupe) lay.visible = true;
            }
            doc.selection = null;
            app.loadAction(fichier);
            app.doScript("align_centre", "AlignCentre");
            app.unloadAction("AlignCentre", "");
        } catch (eA) {
            // l'action peut manquer sur un poste : le reste du fichier est bon
        }
        // restauration, quoi qu'il arrive
        for (i = 0; i < etats.length; i++) {
            try {
                etats[i].calque.locked = etats[i].verrou;
                etats[i].calque.visible = etats[i].cache;
            } catch (eR) {}
        }
        try { doc.selection = null; } catch (eS) {}
    }

    function prepareLayersStructure(doc) {
        function findLayer(name) {
            for (var i = 0; i < doc.layers.length; i++) {
                if (doc.layers[i].name === name) return doc.layers[i];
            }
            return null;
        }

        function ensureLayer(name) {
            var existing = findLayer(name);
            if (existing) return existing;
            var newLayer = doc.layers.add();
            newLayer.name = name;
            return newLayer;
        }

        var fondPerduLayer = ensureLayer("FondPerdu");
        var artworkLayer = ensureLayer("Artwork");
        var cutContourLayer = ensureLayer("CutContour");

        var originalLayer = findLayer("Calque 1");
        if (originalLayer) {
            for (var i = originalLayer.pageItems.length - 1; i >= 0; i--) {
                var item = originalLayer.pageItems[i];
                try {
                    item.move(artworkLayer, ElementPlacement.PLACEATBEGINNING);
                } catch (e) {}
            }
            try {
                originalLayer.remove();
            } catch (e) {}
        }

        try {
            cutContourLayer.zOrder(ZOrderMethod.SENDTOFRONT);
            artworkLayer.zOrder(ZOrderMethod.BRINGFORWARD);
            fondPerduLayer.zOrder(ZOrderMethod.SENDTOBACK);
        } catch (e) {}
    }

    function mmToPoints(mm) {
        return mm * 2.83465;
    }

    function processArtworkLayer(doc, dejaEchelle) {
        try {
            var artworkLayer = doc.layers.getByName("Artwork");

            var items = [];
            for (var i = 0; i < artworkLayer.pageItems.length; i++) {
                items.push(artworkLayer.pageItems[i]);
            }

            if (items.length === 0) return;

            var group = artworkLayer.groupItems.add();
            for (var i = items.length - 1; i >= 0; i--) {
                try {
                    items[i].moveToBeginning(group);
                } catch (e) {}
            }

            // fichier déjà à l'échelle 1:1 : pas de mise à l'échelle x10
            if (!dejaEchelle) {
                // ⚠ « Mettre à l'échelle les angles » (Préférences > Général) : décoché, les arrondis des formes
                // dynamiques (rectangle à coins arrondis…) ne suivent PAS l'agrandissement x10 → une pilule devient
                // un rectangle presque carré dont les coins dépassent du visuel (Le Choix Funéraire, Carole, 07/12/2026).
                // On le coche le temps de l'agrandissement, puis on remet le réglage du graphiste.
                // (réglage non documenté par Adobe : 1 = coché, 2 = décoché)
                var anglesAvant = null;
                try {
                    anglesAvant = app.preferences.getIntegerPreference("policyForPreservingCorners");
                    app.preferences.setIntegerPreference("policyForPreservingCorners", 1);
                } catch (e) {}
                try {
                    group.resize(1000, 1000);
                } catch (e) {}
                if (anglesAvant === 2) {
                    try { app.preferences.setIntegerPreference("policyForPreservingCorners", 2); } catch (e) {}
                }
            }

            var margin = mmToPoints(20);
            var ab = doc.artboards[0];
            var bounds = group.visibleBounds;
            var left = bounds[0] - margin;
            var top = bounds[1] + margin;
            var right = bounds[2] + margin;
            var bottom = bounds[3] - margin;
            ab.artboardRect = [left, top, right, bottom];

        } catch (err) {
            throw new Error("Erreur regroupement/mise à l'échelle : " + err.message);
        }
    }

    function duplicateToCutContour(doc) {
        var artworkLayer = doc.layers.getByName("Artwork");
        var cutContourLayer = doc.layers.getByName("CutContour");

        for (var i = 0; i < artworkLayer.pageItems.length; i++) {
            try {
                var item = artworkLayer.pageItems[i];
                item.duplicate(cutContourLayer, ElementPlacement.PLACEATBEGINNING);
            } catch (e) {}
        }
    }

    function executePhase2Logic(doc, params) {
        var cutContourLayer = doc.layers.getByName("CutContour");
        var artworkLayer = doc.layers.getByName("Artwork");
        var fondPerduLayer = doc.layers.getByName("FondPerdu");

        if (!cutContourLayer || !artworkLayer || !fondPerduLayer)
            throw new Error("Un ou plusieurs calques sont manquants.");

        cutContourLayer.locked = true;

        for (var i = 0; i < artworkLayer.pageItems.length; i++) {
            try {
                artworkLayer.pageItems[i].duplicate(fondPerduLayer, ElementPlacement.PLACEATBEGINNING);
            } catch (e) {}
        }

        artworkLayer.locked = true;

        var toDelete = [];
        
        function collectWhiteItems(item) {
            if (item.typename === "GroupItem") {
                for (var g = 0; g < item.pageItems.length; g++) {
                    collectWhiteItems(item.pageItems[g]);
                }
            } else if (item.typename === "CompoundPathItem") {
                for (var p = 0; p < item.pathItems.length; p++) {
                    collectWhiteItems(item.pathItems[p]);
                }
            } else {
                try {
                    var shouldDelete = false;
                    
                    if (item.filled && item.fillColor) {
                        if (item.fillColor.typename === "CMYKColor") {
                            var c = item.fillColor.cyan;
                            var m = item.fillColor.magenta;
                            var y = item.fillColor.yellow;
                            var k = item.fillColor.black;
                            
                            if (c === 0 && m === 0 && y === 0 && k === 0) {
                                shouldDelete = true;
                            }
                        }
                        
                        try {
                            if (item.fillColor.typename === "SpotColor" && 
                                item.fillColor.spot && 
                                item.fillColor.spot.name === "Blanc") {
                                shouldDelete = true;
                            }
                        } catch (e) {}
                    }
                    
                    if (item.stroked && item.strokeColor) {
                        if (item.strokeColor.typename === "CMYKColor") {
                            var sc = item.strokeColor.cyan;
                            var sm = item.strokeColor.magenta;
                            var sy = item.strokeColor.yellow;
                            var sk = item.strokeColor.black;
                            
                            if (sc === 0 && sm === 0 && sy === 0 && sk === 0) {
                                shouldDelete = true;
                            }
                        }
                        
                        try {
                            if (item.strokeColor.typename === "SpotColor" && 
                                item.strokeColor.spot && 
                                item.strokeColor.spot.name === "Blanc") {
                                shouldDelete = true;
                            }
                        } catch (e) {}
                    }
                    
                    if (shouldDelete) {
                        toDelete.push(item);
                    }
                } catch (e) {}
            }
        }
        
        for (var j = 0; j < fondPerduLayer.pageItems.length; j++) {
            collectWhiteItems(fondPerduLayer.pageItems[j]);
        }
        
        for (var k = 0; k < toDelete.length; k++) {
            try {
                toDelete[k].remove();
            } catch (e) {}
        }

        doc.selection = null;
        for (var m = 0; m < fondPerduLayer.pageItems.length; m++) {
            var item = fondPerduLayer.pageItems[m];
            if (!item.locked && !item.hidden) {
                item.selected = true;
            }
        }

        if (params.offsetActionPath && doc.selection.length > 0) {
            var offsetActionFile = new File(params.offsetActionPath);
            if (offsetActionFile.exists) {
                app.loadAction(offsetActionFile);
                app.doScript("Offset5mm", "OffsetSet");
                app.unloadAction("OffsetSet", "");
            }
        }

        fondPerduLayer.locked = true;
        cutContourLayer.locked = false;
    }

    function finalizeCutContour(doc, params) {
        try {
            var cutContourLayer = doc.layers.getByName("CutContour");
            
            cutContourLayer.locked = false;
            app.redraw();
            
            doc.selection = null;
            for (var i = 0; i < cutContourLayer.pageItems.length; i++) {
                cutContourLayer.pageItems[i].selected = true;
            }
            
            if (params.pathfinderUnionActionPath) {
                var unionFile = new File(params.pathfinderUnionActionPath);
                if (unionFile.exists) {
                    app.loadAction(unionFile);
                    app.doScript("PathfinderUnion", "Ensemble 6");
                    app.unloadAction("Ensemble 6", "");
                }
            }
            
            app.redraw();
            
            doc.selection = null;
            if (cutContourLayer.pageItems.length > 0) {
                cutContourLayer.pageItems[0].selected = true;
            }
            
            if (doc.selection.length > 0) {
                var obj = doc.selection[0];
                
                var cutColor = new CMYKColor();
                cutColor.cyan = 100;
                cutColor.magenta = 0;
                cutColor.yellow = 100;
                cutColor.black = 0;
                
                function applyColorToItem(item) {
                    if (item.typename === "GroupItem") {
                        for (var g = 0; g < item.pageItems.length; g++) {
                            applyColorToItem(item.pageItems[g]);
                        }
                    } else if (item.typename === "CompoundPathItem") {
                        for (var p = 0; p < item.pathItems.length; p++) {
                            applyColorToItem(item.pathItems[p]);
                        }
                    } else {
                        try {
                            item.filled = false;
                            item.stroked = true;
                            item.strokeColor = cutColor;
                            // ⚠ Extrémité PROJETÉE sur le tracé de découpe.
                            // Avec l'extrémité par défaut (« sans débord »), un
                            // tracé OUVERT s'arrête net au point final : la lame
                            // ne va pas jusqu'au bout et la découpe tombe courte
                            // de la moitié de l'épaisseur du trait à chaque bout.
                            item.strokeCap = StrokeCap.PROJECTINGENDCAP;
                        } catch (e) {}
                    }
                }
                
                applyColorToItem(obj);
            }
            
            doc.selection = null;
            cutContourLayer.locked = false;

        } catch (e) {}
    }

    // ===== BLANC DE SOUTIEN (vitrophanie, pose en intérieur) =====
    // Duplique TOUT l'Artwork sur un calque "WHITE" placé TOUT AU
    // DESSUS (même au-dessus du CutContour), fusionne le tout (action
    // Pathfinder de prod), applique un blanc repère (l'utilisateur pose la
    // vraie nuance "White" à la main, comme pour le CutContour) et coche
    // "Surimp. fond" (fillOverprint) sur l'ensemble de CE calque uniquement.
    function executeWHITE(doc, params) {
        try {
            var artworkLayer = doc.layers.getByName("Artwork");

            // ⚠️ états de verrouillage : à ce stade du script l'Artwork est
            // VERROUILLÉ (phase 2) — on le déverrouille le temps de la copie
            // et on RESTAURE son état exact ensuite
            var artWasLocked = artworkLayer.locked;
            var artWasVisible = artworkLayer.visible;
            artworkLayer.locked = false;
            artworkLayer.visible = true;

            // calque WHITE : purgé s'il existe (relance), créé sinon
            var blancLayer = null;
            for (var l = 0; l < doc.layers.length; l++) {
                if (doc.layers[l].name === "WHITE") { blancLayer = doc.layers[l]; break; }
            }
            if (blancLayer) {
                blancLayer.locked = false;
                blancLayer.visible = true;
                for (var d = blancLayer.pageItems.length - 1; d >= 0; d--) {
                    try { blancLayer.pageItems[d].remove(); } catch (e) {}
                }
            } else {
                blancLayer = doc.layers.add();
                blancLayer.name = "WHITE";
            }

            // copie de TOUS les éléments de l'Artwork
            for (var i = 0; i < artworkLayer.pageItems.length; i++) {
                try {
                    artworkLayer.pageItems[i].duplicate(blancLayer, ElementPlacement.PLACEATBEGINNING);
                } catch (e) {}
            }

            // restaurer l'état du calque Artwork
            artworkLayer.locked = artWasLocked;
            artworkLayer.visible = artWasVisible;

            if (blancLayer.pageItems.length === 0) return false;

            // fusion en une seule forme (même action Pathfinder que le CutContour)
            doc.selection = null;
            for (var s = 0; s < blancLayer.pageItems.length; s++) {
                try { blancLayer.pageItems[s].selected = true; } catch (e) {}
            }
            if (params.pathfinderUnionActionPath && doc.selection.length > 0) {
                var unionFile = new File(params.pathfinderUnionActionPath);
                if (unionFile.exists) {
                    app.loadAction(unionFile);
                    app.doScript("PathfinderUnion", "Ensemble 6");
                    app.unloadAction("Ensemble 6", "");
                }
            }
            doc.selection = null;

            // blanc repère + Surimp. fond sur tout le calque (et RIEN d'autre)
            var blanc = new CMYKColor(); // 0/0/0/0 — la vraie nuance "White" est posée à la main
            function appliquerBlanc(item) {
                if (item.typename === "GroupItem") {
                    for (var g = 0; g < item.pageItems.length; g++) appliquerBlanc(item.pageItems[g]);
                } else if (item.typename === "CompoundPathItem") {
                    for (var p = 0; p < item.pathItems.length; p++) appliquerBlanc(item.pathItems[p]);
                } else {
                    try {
                        item.stroked = false;
                        item.filled = true;
                        item.fillColor = blanc;
                        item.fillOverprint = true; // = case "Surimp. fond" (Options d'objet)
                    } catch (e) {}
                }
            }
            for (var a = blancLayer.pageItems.length - 1; a >= 0; a--) {
                appliquerBlanc(blancLayer.pageItems[a]);
            }

            // TOUT AU DESSUS — même au-dessus du CutContour
            try { blancLayer.zOrder(ZOrderMethod.SENDTOFRONT); } catch (e) {}

            // états finaux : SEUL le calque WHITE reste déverrouillé (et actif),
            // le CutContour est verrouillé comme le reste
            try { doc.layers.getByName("CutContour").locked = true; } catch (e) {}
            blancLayer.locked = false;
            try { doc.activeLayer = blancLayer; } catch (e) {}

            return true;
        } catch (e) { return false; }
    }

})(params);