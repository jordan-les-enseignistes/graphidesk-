# Plan — DossIzy sur les postes de toute l'équipe

**Demandeur** : Jordan (11/12/2026) — « pour moi tout semble fonctionner maintenant », penser à comment ça marchera pour les autres.
**État** : architecture et ordre des lots validés par Jordan le 11/12 (« on est raccord »). Lot 1 en préparation.

## Décisions de Jordan (11/12/2026)
1. **Sans VM d'abord** : DossIzy doit marcher entièrement sur le PC du graphiste (Adobe s'ouvre chez lui). La VM viendra plus tard, poste par poste.
2. **Rien dans le profil de Jordan** : règles, recettes, scripts, outils = communs à tous, livrés par GraphiDesk. Ce que l'IA apprend sur un poste profite à tous.
3. **Fourni avec GraphiDesk** : Python + modules, Node, Blender, simulateur 3D, connecteur. Calculé pour chaque poste (aucun chemin en dur).
4. **Claude** : un abonnement par graphiste, chacun se connecte avec son compte (le paiement au dossier par clé d'API revient trop cher).
5. **Droits administrateur** : tous les graphistes les ont.
6. **Blender obligatoire** (une grosse partie de la 3D s'y fait).
7. **Street View** : une seule clé pour toute l'équipe.
8. **Dossier de travail** : un dossier « DossIzy » sur le Bureau de chaque graphiste, réservé à DossIzy (aujourd'hui `Documents\GraphiDesk\batizy`).
9. **Règles apprises** : validées par Jordan AVANT de s'appliquer à tous — mais ça ne BLOQUE JAMAIS le dossier du graphiste :
   l'IA applique la correction dans le dossier en cours et continue ; la règle part seulement « en attente de Jordan » pour devenir commune.
   Migration Supabase du lot 1 : OK de Jordan le 11/12/2026.
10. **VM** : DossIzy analyse le poste → « VM possible » ou « VM déconseillée ». Si possible : rappel de vérifier que RustDesk est installé (sinon : installateur Les Enseignistes) ; c'est Jordan qui prend la main à distance et installe tout. Durée annoncée : **de 1 heure à une matinée** (jamais « 30-45 min »).

## Inventaire : ce qui est aujourd'hui SUR LE PC DE JORDAN seulement (vérifié le 11/12/2026)

| Élément | Où c'est aujourd'hui | Preuve |
|---|---|---|
| **Consignes de l'IA (skill `dossier-auto-bat`)** : SKILL.md, recettes de FAB `fab/`, exemples, scripts Illustrator/InDesign/Photoshop/VT (1,2 Mo) | `C:\Users\neauj\.claude\skills\dossier-auto-bat` | chemin écrit en dur dans `tools/batizy-mcp/server.mjs` (ligne ~157) ; l'IA le charge depuis le profil Claude de Jordan |
| **Simulateur 3D** (« l'autre modèle 3D ») = le projet `simulateur-enseigne` (moteur Three.js du simulateur web JMJ COM) | `Desktop\DEVELOPPEMENT\ACTIF\simulateur-enseigne` (src 1,1 Mo + node_modules 193 Mo) | harnais `skill/scripts/simulateur/vite.config.mjs` (chemin en dur, port 5232) ; 1 121 mentions dans les sessions de l'IA. **Ce n'est PAS le module Simulation 3D de GraphiDesk** |
| **Blender 5.1** | `C:\Program Files\Blender Foundation\Blender 5.1` | 105 appels de `blender.exe` par l'IA |
| **Python 3.12 + modules** : Pillow, PyMuPDF, OpenCV, numpy, shapely, scipy, fontTools, svgelements, scikit-image, pypdf, trimesh, matplotlib | `AppData\Local\Programs\Python\Python312` | imports comptés dans les sessions de l'IA (Pillow 1 077, PyMuPDF 787, OpenCV 652…) |
| **Node 24** + `playwright-core` (rendus du simulateur) | `C:\Program Files\nodejs` | `server.mjs` lancé par `node` ; `affiche.mjs` / `elements.mjs` utilisent playwright |
| **Connecteur DossIzy** (`tools/batizy-mcp`) + moteur BAT (`src-tauri/assets/batizy`) | dossier de développement (`depot()` dans `atelier_claude.rs`) | non livré dans l'installateur |
| **Claude Code** (`claude.exe`) et sa configuration | `C:\Users\neauj\.local\bin\claude.exe` + `~\.claude` de Jordan | l'IA de DossIzy hérite aussi des réglages perso de Jordan (consignes globales, rappels automatiques) → à isoler : l'IA ne doit lire QUE les consignes livrées par GraphiDesk |
| **Clé Street View** | fichier local `batizy\cles` | à remplacer par une fonction serveur (clé jamais sur les postes ; plafond quotidien partagé par toute l'équipe) |
| **Règles VérifIzy** (copie locale) | `batizy\regles_verifizy.md` | déjà tenue à jour par GraphiDesk depuis Supabase : OK, modèle à suivre |
| **VM** : profil `C:\Users\neauj` dans l'agent et les scripts `tools/vm` | en dur (paramètres par défaut) | pour plus tard |

## Architecture proposée
- **Consignes communes en base (Supabase)**, comme les règles VérifIzy : SKILL, recettes de FAB, règles apprises. GraphiDesk en garde une copie locale à jour. Quand l'IA apprend une règle sur n'importe quel poste, elle part en base comme PROPOSITION : **Jordan la valide avant qu'elle s'applique à tous** (décision du 11/12, comme VérifIzy).
- **Outils livrés par GraphiDesk** dans un « pack DossIzy » téléchargé au premier lancement puis mis à jour (trop lourd pour l'installateur : Python embarqué + modules, Node + connecteur, simulateur compilé, Blender portable ~400 Mo, scripts). Rangé dans `%LOCALAPPDATA%\GraphiDesk\dossizy\`, jamais dans le dossier de travail.
- **Simulateur** : en sortir une version compilée (une page + son JS, sans les 193 Mo de node_modules) livrée dans le pack.
- **IA isolée** : lancée avec les consignes du pack seulement, sans les réglages perso du profil Claude.

## Bouton « Réglages » de DossIzy (Jordan, 11/12/2026)
Un bouton « Réglages » dans la barre du bas de la colonne des dossiers, JUSTE AU-DESSUS de « Accueil / Statistiques / Thème »
(`BatizyAtelier.tsx`, ~ligne 2426), qui ouvre un écran de réglages PROPRES à DossIzy (pas ceux de GraphiDesk) : tout ce qui suit y est
rangé pour ne pas encombrer l'interface — vérification du poste, pack DossIzy, connexion Claude, règles à valider (Jordan), VM.

## Écran « Vérifier mon poste » (dans Réglages ; lecture seule, puis boutons « Réparer » / « Installer »)
1. Claude Code installé ET connecté à SON compte (bouton « Se connecter »).
2. Pack DossIzy présent et à jour (Python, modules, Node, Blender, simulateur, connecteur).
3. Adobe : Illustrator, Photoshop, InDesign aux versions de l'équipe ; Kit du graphiste à jour (gabarits, nuanciers Colorado, scripts, extensions).
4. Réseau : X:, Y:, Z: en écriture ; Dolibarr ; compte GraphiDesk ; tunnel si télétravail.
5. Dossier « DossIzy » sur le Bureau (créé d'office ; attention au Bureau redirigé par OneDrive).
6. Machine : « VM possible » / « VM déconseillée » (Windows Pro, virtualisation, mémoire, processeurs, disque) + rappel RustDesk et durée « de 1 heure à une matinée ».

## Lots proposés (ordre)
1. Consignes communes en base + copie locale (sort tout du profil de Jordan).
2. Pack DossIzy (Python, Node, connecteur, simulateur compilé, Blender) + chemins calculés.
3. IA isolée + connexion Claude par graphiste.
4. Street View par fonction serveur.
5. Écran « Vérifier mon poste » + dossier sur le Bureau.
6. Pilote chez un graphiste (sans VM). VM plus tard.

## Lot 1 — consignes communes (codé le 11/12/2026, en local, rien de poussé)
- [x] Migration `20261211000000_dossizy_consignes.sql` appliquée en prod (OK de Jordan) : table `dossizy_consignes` (lecture : tout compte connecté ; écriture : admin = Jordan seul, vérifié) + RPC `dossizy_valider_regle`. Aucune table existante modifiée.
- [x] Rust `atelier_consignes.rs` : lecture du skill du poste (import), copie locale `<racine>\_consignes` (bascule atomique, images en base64), propositions `<racine>\_propositions\*.json`. Tests 2/2.
- [x] `src/lib/batizy/consignes.ts` : synchro par empreinte (chemin@maj_le), import (coordonnées clients des exemples anonymisées), envoi des propositions (batizy_regles « proposee », origine « DossIzy | fichier | dossier »).
- [x] Connecteur : `S.dossierConsignes()` (copie commune, sinon repli sur le skill du profil), chemin en dur retiré, outil `batizy_proposer_regle` (jamais bloquant), consigne APPRENDRE réécrite. Tests 12/12.
- [x] Bouton « Réglages » au-dessus d'Accueil / Statistiques / Thème + écran (consignes communes, règles à valider). Aperçu mockIPC vérifié (état normal, état « base vide », clic Valider).
- [x] Jordan : Bêta redémarrée, consignes partagées le 11/12 à 14 h 21 (57 fichiers).
- [x] Contrôle après import : 57/57 identiques au disque (hors anonymisation), copie locale = base ; le connecteur lit `_consignes`.
- Non bloquant, signalé : les politiques de `batizy_regles` (premier prototype) laissent un auteur passer sa propre règle en « validée » → à resserrer plus tard (table existante, hors accord actuel).
- Les 13 règles « validées » du premier prototype (18/11) ne sont PAS envoyées à l'IA : certaines contredisent les consignes actuelles.

## Lot 2 — pack d'outils (codé le 11/12/2026, en local)
Décision Jordan (11/12) : récupéré dans Réglages ; s'il manque ou n'est pas à jour → fenêtre plein écran à l'ouverture de DossIzy (fermable) avec lien vers Réglages.
- Emplacement : `%USERPROFILE%\DossIzy-Outils` (PAS AppData : la Bêta lancée depuis l'appli Claude voit une copie privée d'AppData ; pas Documents/Bureau : OneDrive et chemins longs).
- [x] Rust `atelier_outils.rs` : uv 0.13.14 → Python 3.12 (venv `--seed --relocatable`, 18 modules figés = ceux réellement importés par l'IA), Node 24.14.0 (empreinte officielle écrite), connecteur et simulateur (ressources `assets/dossizy` + `npm ci`), Blender 5.1.2 ; empreinte lue dans le fichier officiel quand elle n'est pas écrite ; téléchargement par morceaux vers `.part`, bascule `.nouveau` → dossier ; refus si une IA travaille ; une seule installation à la fois.
- [x] Lancement de l'IA : Node + connecteur du pack s'ils sont installés (sinon poste / dépôt) ; PATH du processus claude = outils du pack en tête ; variables DOSSIZY_SIMULATEUR / DOSSIZY_BLENDER / DOSSIZY_CONNECTEUR / BATIZY_PYTHON.
- [x] `tools/beta/preparer-dossizy.ps1` (appelé par construire-beta) : instantané connecteur (+ moteur BAT `assets-batizy`) et simulateur-enseigne, fichier VERSION = empreinte du contenu. `src-tauri/assets/dossizy/` ignoré par git. NB : pas encore dans tauri.conf.json (resources) — à ajouter le jour où DossIzy part en production.
- [x] Connecteur : moteur BAT lu dans `assets-batizy` s'il est livré ; `playwright-core` 1.63.0 ajouté (rendus du simulateur ; venait du skill game-polish de Jordan).
- [x] Réglages : section « Pack d'outils » (état, tailles, progression, « Tout installer / mettre à jour ») ; fenêtre plein écran `FenetreOutils`. Aperçu mockIPC vérifié.
- [x] Consignes posées en base (OK Jordan) : vite.config.mjs, affiche.mjs, elements.mjs (variables du pack, Chrome puis Edge), SKILL.md ; exemples → BAT validé de Lourdes sur Z: (5 images retirées), chemins temporaires des scripts → `<DOSSIER_DE_TRAVAIL>`, R07 → `%DOSSIZY_GRAPHIDESK%\fabrik\scripts\caisson_generation.jsx`.
- [x] Corrections après remarques de Jordan : modules Python = ceux réellement RÉUSSIS (scikit-image, trimesh, matplotlib, zxing-cpp retirés ; opencv-python 4.13.0.92) ; outil du poste dans la version EXACTE (lancé : --version / numéros des modules) utilisé tel quel, sans doublon ; connecteur et simulateur TOUJOURS du pack, y compris chez Jordan ; uv « pas nécessaire » si le Python du poste est conforme.
- [x] Tests réels par outil (Réglages → Tester / Tout tester) : Python (14 modules, image + PDF), Node, connecteur (protocole MCP : 25 outils), simulateur (texte « DOSSIZY » en relief 3D dans Chrome/Edge), Blender (rendu Cycles).
- [x] Banc réel isolé (`cargo test banc_installation_reelle -- --ignored`, DOSSIZY_OUTILS=dossier d'essai, DOSSIZY_IGNORER_POSTE=1) : 6 installations depuis les sites officiels (empreintes OK) en ~1 min, 6 tests réussis ; dossier d'essai supprimé.
- [x] Chez Jordan (11/12, 16 h) : Tout installer (connecteur + simulateur seulement, 236 Mo) puis Tout tester : tout réussi.
- NB : la Bêta utilise désormais le connecteur du PACK, plus celui du dépôt : une modif de `tools/batizy-mcp` = reconstruire la Bêta puis « Tout mettre à jour » dans Réglages.

## Conservation et place disque (11/12/2026, décisions Jordan)
- [x] Conversations JAMAIS effacées : `cleanupPeriodDays: 3650` dans `~\.claude\settings.json` de Jordan (Claude Code efface par défaut à 30 jours ; client sans réponse 1 mois, mairie 2 mois). Sauvegarde du réglage : `settings.json.avant-conservation.bak`. Le profil DossIzy (lot 3) aura le même réglage.
- [x] Ménage « attente retour client » GARDÉ (Jordan) mais rendu sûr : en plus de l'ancienne liste, un fichier de travail ne part que si le serveur a la copie identique, le même nom en plus récent, ou une version plus haute (V12 → V1-V11). Sauvegardes (`archive`, `ancien`, `sauvegarde`, `backup`) et fichiers inconnus du serveur gardés. Option A (ancien .indd parti si le PDF est archivé et un .indd plus récent est sur Z:).
- [x] Simulation montrée puis appliquée (accord Jordan) : AKENA 501 → 74 Mo, Coutances 340 → 291 Mo, AXIAL Gontier 118 → 74 Mo. Serveur intact.
- [x] Archivage : la conversation de l'IA est ALLÉGÉE (images/documents base64 → courte note, tout le texte gardé). Testé sur une copie (AXIAL Véhicules relais) : reprise par Claude Code OK, souvenir exact du dossier, original intact. Gain 70-85 %.
- [x] Conversations des 15 dossiers déjà archivés allégées (accord Jordan) : 803 → 114 Mo, 690 Mo libérés, 0 ligne abîmée. Bêta redémarrée 17 h 12.

## Lot 3 — profil Claude réservé à DossIzy + compte du graphiste (codé le 11/12/2026, validé par Jordan)
- Profil `DossIzy-Outils\claude-profil` (CLAUDE_CONFIG_DIR), réglages écrits par GraphiDesk : Opus 5.5, conseiller Fable, mémoire de travail 1 M, conversations 10 ans, mémoire automatique ACTIVÉE mais COMMUNE au poste (`autoMemoryDirectory` = claude-profil\memoire-poste ; Jordan : utile pour « la FAB c'est comme tel dossier ? »). Les règles pour tous passent toujours par les propositions validées par Jordan.
- Chaque dossier retient son profil (`claude/etat.json` → `profil`) : dossiers commencés avant = profil personnel jusqu'au bout (aucune migration) ; dossier neuf = profil DossIzy s'il est connecté. Lecture des pièces à la création : profil DossIzy s'il est connecté.
- `ANTHROPIC_API_KEY` toujours retirée de l'environnement de l'IA (sinon facturation à l'usage au lieu de l'abonnement).
- Réglages → « Compte Claude » (claude auth status / login dans une fenêtre visible / logout) + fenêtre plein écran si pas connecté (après celle des outils). Aperçu vérifié (pas connecté / connecté).
- Vérifié : profil vide → `loggedIn: false`, dossier de config séparé. Tests Rust 2/2.
- [x] Jordan connecté (11/12, 17 h 30) dans le profil DossIzy.
- [x] Tests réels : Opus 5.5 ✅, conseiller réellement appelé (server_tool_use advisor) ✅, pas de clé d'API ✅, mémoire commune ✅, skills perso et rappels absents ✅. PIÈGE trouvé : `~/.claude/CLAUDE.md` personnel ENCORE LU malgré CLAUDE_CONFIG_DIR → exclu par `claudeMdExcludes` dans les réglages du profil (re-testé : plus lu). 21 dossiers existants → profil personnel.
- [ ] Expiration de connexion (`loginExpiresAt` ~1 mois) : vérifier le 22/12 si le profil PERSONNEL de Jordan se renouvelle seul ; sinon jeton 1 an (`claude setup-token`) rangé dans le coffre Windows. Date montrée seulement à 7 jours de l'échéance.
- Hors lot : installation de Claude Code sur un poste qui ne l'a pas (à décider avec Jordan).

## Lot 3 bis — préférences personnelles + connexion d'un an (codé le 11/12/2026, validé par Jordan)
- Règles apprises : l'IA propose (jamais bloquant) → le GRAPHISTE classe dans Réglages → « Mes règles et préférences » : « Juste pour moi » (niveau perso, validée tout de suite, ses dossiers seulement), « Pour tout le monde » (`partagee=true` → Jordan valide dans « Règles apprises à valider », réservé à l'admin), « Ignorer ». Ajout/retrait manuel de préférences. Pastille de compteur sur le bouton Réglages.
- Copie locale `<racine>\_preferences.md` (exportée chaque minute) ; le connecteur l'annonce à l'IA (« en complément des consignes de l'équipe, qui l'emportent ») — vérifié par une présentation MCP réelle (annoncée si le fichier existe, absente sinon).
- Connexion d'un an : jeton officiel `claude setup-token` dans une fenêtre cmd qui RESTE ouverte (`cmd /k ""…claude.exe" setup-token"` via raw_arg — la 1re version se refermait seule, puis guillemets cassés ; lecture en arrière-plan abandonnée : bloquée, le jeton ne s'affiche que dans une vraie console), jeton collé dans Réglages (espaces/retours retirés), vérifié (format), CHIFFRÉ par DPAPI (session Windows), jamais en clair ; passé à l'IA par CLAUDE_CODE_OAUTH_TOKEN ; « Se déconnecter » le supprime. Aller-retour DPAPI testé.
- Connecteur modifié → après redémarrage de la Bêta : Réglages → Pack d'outils → « Tout mettre à jour » (test réel de la mise à jour du connecteur).
- Tests : Rust atelier_* 21 OK (+ DPAPI réel), connecteur 12/12, tsc OK, aperçu mockIPC (étape jeton, règle à classer, pastille).

## Lot 4 — Street View par le serveur (fait le 11-12/12/2026, OK Jordan pour la prod)
- Fonction `dossizy-streetview` (verify_jwt) : clé Google UNIQUEMENT dans le secret `GOOGLE_MAPS_KEY` (posé par Jordan dans le tableau de bord, jamais lue par Claude) ; seuls 4 appels relayés (métadonnées tuiles et Static, panoIds, tuiles) ; session des tuiles créée côté serveur.
- Compteur COMMUN `dossizy_streetview_usage` + `dossizy_sv_reserver` (atomique, plafond 95 000 tuiles/mois, réglable par le secret `DOSSIZY_SV_PLAFOND_TUILES`) ; les 957 tuiles de décembre du compteur local de Jordan y ont été reportées.
- Outil de l'IA (`outils/streetview.py`) : appels via le relais ; s'identifie avec le laissez-passer `<racine>\_session.json` (jeton de session du compte, 1 h) écrit chaque minute par GraphiDesk tant qu'il est ouvert. Rien à faire pour l'utilisateur.
- Tests : sans laissez-passer → message clair ✅ ; sans compte / faux jeton → 401 ✅ ; compteur commun ✅ ; adresse → façade + vue redressée, 7 tuiles via le serveur, compteur 957 → 964 ✅ ; appel hors liste → 403 ✅ ; erreur Google relayée sans clé ✅ ; plafond (mois fictif, limite 5) ✅ ; aucune clé « AIza » dans les sorties ✅.
- [ ] Après accord de Jordan : supprimer la clé locale `Documents\GraphiDesk\batizy\cles\google_maps.txt` (et l'ancien compteur local) — plus utilisée.

## Lot 5 — « Mon poste » + dossier DossIzy (fait le 12/12/2026)
- Onglet « Vérification poste et VM » (DERNIER onglet de Réglages, renommé à la demande de Jordan) : relevés en LECTURE SEULE (`atelier_poste.rs`, une passe PowerShell) — compte Claude, Claude Code, pack d'outils, Illustrator/Photoshop/InDesign comparés à la RÉFÉRENCE de l'équipe, Kit du graphiste (useMajKit), lecteurs X/Y/Z (lecture, 5 s max), dossier de travail, machine.
- Référence Adobe AUTOMATIQUE (Jordan : « je ne penserais jamais à la mettre à jour ») : à chaque vérification sur le poste de Jordan, `reference/versions-adobe.json` (dans dossizy_consignes) suit ses versions.
- VM : possible si Windows Pro/Entreprise (Hyper-V ; Famille → passage à Windows Pro nécessaire), virtualisation activée, 32 Go, 8 processeurs logiques, 150 Go libres ; sinon « déconseillée, pas bloquant (Mon PC) ». Si possible : rappel RustDesk (détecté) + « installation par Jordan à distance, de 1 h à une matinée ».
- Dossier de travail : poste existant (Documents\GraphiDesk\batizy) inchangé ; nouveau poste → Bureau\DossIzy, ou %USERPROFILE%\DossIzy + raccourci si le Bureau est dans OneDrive.
- Relevé réel du poste de Jordan exact (Ai 31.0.1, Ps 28.0, Id 22.0.1, Claude 2.1.331, X/Y/Z OK, Win 11 Pro 62 Go 16 logiques 176 Go, VM possible, RustDesk). Aperçus : poste conforme / poste Famille.
- Barre du bas sur une ligne (Accueil · Statistiques · Réglages), pastille en exposant sur l'icône : rien ne dépasse (mesuré : 281 px / 289).

## Corrections en local après la v1.18.9 (à publier avec la prochaine version)
- 14/12 : textes de relance tous différents (`texteRelance`, atelier.ts) ; le lien du BAT n'est plus à coller si la relance
  précédente était un mail ; pas de « Bonne journée, » (déjà dans la signature) ; nom du dossier sans « _ ».
- 14/12 : agent de la VM 1.2 (chemins du pack d'outils). Déjà actif, hors publication.
- 14/12 : « Envoyer immédiatement » (demande de Jordan, RIA FR10563) : bouton « Immédiatement » à côté d'Envoyer quand l'IA travaille
  (Ctrl + Entrée), et « Envoyer immédiatement » sous un message pas encore lu. L'IA le reçoit à la fin de son action en cours (hook
  PostToolUse `tools/batizy-mcp/immediat.mjs`, réglages écrits dans `claude\reglages.json` au lancement). Essai réel : lu 5 s après.
  Le pack d'outils change : Réglages → mise à jour du connecteur à faire après la publication (sans elle : comme avant).

- [x] (15/12, local, Bêta) **Navigateur DossIzy** : comptes de navigateur par graphiste (Réglages > Navigateur : Pixartprinting,
  FreshProcess, Dolibarr, autre ; plusieurs comptes par fournisseur), outils `navigateur_*` pour l'IA (lire, cliquer, saisir,
  choisir, déposer, télécharger, capture), garde-fous codés (sites du compte, jamais de mot de passe ni carte, jamais
  « Commander / Payer », arrêt sur captcha), journal `claude/navigateur.jsonl`. Tests 21/21. Pas publié.

## Rangement des règles apprises (demande de Jordan, 15/12/2026) — FAIT (Bêta + base)
- [x] « Ajouter à : SKILL.md » remplacé par « Ranger dans la rubrique » : titres « ## » des consignes en clair, groupés
      (Consignes générales / FAB règles communes / Recettes de FAB), « Nouvelle rubrique : Franchise X » si la règle vient
      d'une franchise. Rubrique la plus proche présélectionnée (`src/lib/batizy/rubriques.ts`). La règle est insérée à la fin
      de sa rubrique (fonction `dossizy_valider_regle` à 4 paramètres + `dossizy_inserer_dans_rubrique`, migration
      20261215200000 appliquée ; l'ancienne à 3 paramètres reste pour la version publiée).
- [x] Seul Jordan valide et range (section visible par l'administrateur seulement, fonction réservée à l'administrateur).
- [x] Doublon : cadre orange « Une règle proche existe déjà dans … » avec la citation (mots en commun ≥ 50 %).
      La règle AXIAL ELMTS_AXIAL_.ai n'était dans aucune consigne (jamais appliquée).

## Sites internet : mots de passe (15/12/2026)
- [x] Accès aux fiches limité aux comptes du module (base, migration 20261215180000).
- [x] Mots de passe dans le coffre chiffré de Supabase, lectures notées (migration 20261215183000) ; page Sites internet et
      bouton « Remplir » du navigateur passent par le coffre (Bêta).
- [ ] Bascule finale quand une version publiée sera installée partout : vider puis supprimer la colonne en clair
      `mot_de_passe`, retirer le déclencheur de transition, `site_internet_definir_mot_de_passe` écrit directement dans le coffre.

- [x] (15/12, local, Bêta) **Navigateur INTÉGRÉ à GraphiDesk** : les sites ouverts par DossIzy s'affichent dans la fenêtre
  (vue WebView2 enfant, `atelier_navigateur_vue.rs`, option Tauri « unstable »), panneau `PanneauNavigateur.tsx` : réduit
  (pastille), écran scindé, plein écran ; précédent / suivant / recharger ; la vue s'efface sous une fenêtre de l'interface et
  hors de la page DossIzy. Le connecteur demande l'ouverture par fichier (`navigateur\demandes`), Chrome reste le repli quand
  GraphiDesk est fermé (tests). Connexions de la vue intégrée séparées de celles de Chrome (se reconnecter une fois).
  Aussi : bandeau « Fenêtre de DossIzy », clic robuste (élément qui recouvre), consigne « relevé des anciennes commandes
  avant tout panier ». Tests connecteur 21/21, aperçu des 3 dispositions vérifié. Pas publié.

## 16/12/2026 — relances, sous-traitance, FreshProcess (v1.18.11)
- [x] Relance « Décaler » avec raison et date (bandeau, dossier, tableau) + « Annuler (notée par erreur) » ; commentaire Mes Dossiers.
- [x] Livrable « Sous-traitance » (après la FAB) : panier préparé par DossIzy, bouton « Commande passée » ; « À archiver » seulement après.
- [x] FreshProcess dans le navigateur : notes sur une tâche, fichiers (Éléments), préparation de l'envoi d'un BAT (enveloppe de
      « GRAPHISME - BAT Client ») ; garde-fou codé : jamais Envoyer/Renvoyer, notifier, supprimer, modifier, cocher, interrupteur,
      statut, date, ressource (« Alerter le client une fois terminée » existe sur les tâches). Parcours relevé sur Akena et O My Sushi.
- [ ] Étape 2 : note FreshProcess AUTOMATIQUE à chaque relance / décalage / commande passée (aujourd'hui : sur demande à DossIzy).
- [ ] Étape 3 (Jordan) : début de dossier sans captures FreshProcess — DossIzy lit lui-même le projet et ses tâches.
