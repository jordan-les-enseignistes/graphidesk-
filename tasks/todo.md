# Plan — DossIzy : navigateur dédié (comptes fournisseurs, FreshProcess, Dolibarr) — 15/12/2026

**Demandeur** : Jordan. **But** : DossIzy retrouve seul les infos sur les sites (anciennes commandes Pixartprinting, FP, Dolibarr…),
prépare le panier, et le graphiste n'a plus qu'à valider. Cas de test : O MY SUSHI (étiquettes Pixartprinting).
**Exigences de Jordan** : chaque graphiste a SES connexions (son FP, son Dolibarr) ; plusieurs comptes possibles chez un même
fournisseur ; « un truc costaud qui fonctionne parfaitement ». Rien publié : Bêta d'abord.

## Choix techniques
- [x] Moteur : `playwright-core` (déjà dans le connecteur) + navigateur du poste (Chrome, sinon Edge), **fenêtre visible**
      (le graphiste voit ce que fait DossIzy et peut reprendre la main). Tourne sur le PC, jamais dans la VM.
- [x] **Un compte = un profil de navigateur isolé** (cookies séparés) : `%USERPROFILE%\DossIzy-Outils\navigateur\<id>\`.
      Registre `navigateur\comptes.json` : id, nom (« Pixartprinting — Les Enseignistes »), sites autorisés, page de départ,
      dernière ouverture, `achats` (fournisseur) ou non (FreshProcess, Dolibarr). Rien n'est envoyé en ligne (cookies = secrets).
- [ ] Propriétaire (id GraphiDesk) : PAS fait — hypothèse « un poste Windows = un graphiste », comme le compte Claude de DossIzy.
- [x] Un profil = un seul Chrome : la fenêtre déjà ouverte est réutilisée (port enregistré) ; Chrome lancé hors de l'arbre de
      processus de l'IA (survit à l'arrêt par GraphiDesk) ; arrêt forcé seulement si le processus est bien notre navigateur.

## Garde-fous codés (pas seulement des consignes)
- [x] Sites : navigation bloquée hors des domaines du compte (+ pages de connexion déclarées).
- [x] Mots de passe / cartes : refus de saisir dans un champ mot de passe ou carte bancaire ; la connexion est faite par le graphiste.
- [x] Achat : un SEUL contrôle pour tout ce qui clique ou valide (clic, téléchargement par bouton, dépôt par bouton, Entrée) →
      l'outil répond « ARRÊT : panier prêt, au graphiste de valider ».
- [x] Captcha VISIBLE / page de défi / connexion demandée → arrêt et main au graphiste (jamais de contournement) ; le badge
      reCAPTCHA invisible et la mention « protégé par reCAPTCHA » ne bloquent pas. Pages « paiement » de Dolibarr lisibles.
- [x] Journal de chaque action (adresse, clic, saisie) dans le dossier de la session.

## Outils pour l'IA (module `tools/batizy-mcp/navigateur.mjs`, branché comme Street View)
- [x] `navigateur_comptes` (liste + sites), `navigateur_ouvrir(compte, adresse)`, `navigateur_lire` (texte + éléments
      repérés), `navigateur_cliquer`, `navigateur_saisir`, `navigateur_choisir`, `navigateur_televerser(fichier)`,
      `navigateur_telecharger` (vers le dossier), `navigateur_capture`, `navigateur_fermer`.
- [x] Consigne dans REGLES (atelier_claude.rs) + descriptions des outils. - [ ] SKILL.md commun : à proposer par le circuit des
      consignes (validation de Jordan), après l'essai réel.

## Écran GraphiDesk
- [x] Réglages DossIzy › onglet « Navigateur » : comptes du graphiste (ajouter avec modèles FreshProcess / Dolibarr /
      Pixartprinting, renommer, supprimer = effacer les cookies après confirmation), bouton « Se connecter » (ouvre la fenêtre
      du compte sur sa page de connexion), état « connecté le … ».
- [x] Commandes Rust `atelier_navigateur_*` (`atelier_navigateur.rs`), enregistrées dans `lib.rs`.

## Vérification
- [x] Tests automatiques sur une page locale : domaine interdit, champ mot de passe, bouton « Payer », captcha, deux comptes isolés
      (`tools/batizy-mcp/tests/navigateur.test.mjs`, vrai serveur MCP + Chrome invisible) — connecteur 21/21.
- [x] Aperçu de l'onglet (mockIPC : liste, ajout prérempli, confirmation de suppression) ; tsc et cargo check OK.
- [ ] Essai réel : Jordan se connecte à Pixartprinting ; DossIzy retrouve les commandes O My Sushi et prépare le panier, sans payer.

## Revue (15/12/2026)
- Moteur : un Chrome (ou Edge) lancé À PART par compte (profil `DossIzy-Outils\navigateur\profils\<id>`, port de pilotage sur
  127.0.0.1), DossIzy s'y branche (CDP) : la fenêtre survit à la fin de son tour (le graphiste valide le panier dedans) et le
  bouton « Se connecter » ouvre le même navigateur. Garde-fous dans `navigateur-moteur.mjs` / `navigateur.mjs`.
- Limite connue : le port de pilotage local est accessible aux autres programmes du poste pendant que la fenêtre est ouverte.
- Relecture : 3 failles corrigées avant livraison (garde-fou d'achat contournable par téléchargement / dépôt / Entrée ; faux
  captcha sur la mention reCAPTCHA ; taskkill sur un pid non vérifié). Liste de mots d'achat à confronter au vrai Pixartprinting.

# Plan — FabRik : Lettres relief PVC rétroéclairées sur entretoises

**Demandeur** : Jordan
**Contexte** : nouveau module d'automatisation FabRik, sur le modèle des "Adhésifs découpés à la forme" (`full_automation.jsx`)
**Version cible** : 1.3.0 (nouvelle feature FabRik)
**Fichiers de référence (placements faits main, vérité terrain)** :
- `\\192.168.10.199\Syno-dossiers\C\CENTRE SERVICES\QUIMPER\FAB_CO2601-4928\PVC_19mm_RETROECLAIREES_SUR_ENTRETOISES_SUR_LISSES_CENTRE_SERVICES_QUIMPER_N2.pdf`
- AMEDEO (cursive, fallback cercles entiers intérieurs)
- LA GRANGE AU BOUC (serif capitales)
- AU P'TIT TERNOIS (VFR Publicité)

## Spécification métier (validée avec Jordan)

### Tracés
- **Rose** : tracé de découpe à l'échelle 1:1 (existant dans le fichier du graphiste)
- **Vert** : offset intérieur de **5mm** (défaut, paramétrable au cas par cas) — généré par le script
- **Entretoises** : cercles de **Ø9mm** (défaut = minimum, paramétrable à la hausse)

### Placement — style par défaut (Centre Services)
- Centre de l'entretoise **sur le tracé vert** → après pathfinder, l'encoche "mange" le vert en demi-cercle
- Contrainte dure : le cercle **entier** doit tenir dans le tracé rose (l'entretoise physique doit rentrer dans la lettre)

### Placement — fallback (style Amedeo)
- Si le cercle centré sur le vert ne tient pas dans le rose → **glisser vers l'intérieur** de la forme
- Avec **marge supplémentaire** au-delà du strict minimum (l'entretoise près du bord se voit dans le halo du rétroéclairage → moins esthétique). Marge paramétrable, défaut à définir (~3mm ?)
- Ces cercles-là ne sont PAS pathfindés (ils ne touchent pas le vert), ils restent des trous entiers

### Intelligence de placement (le cœur du sujet) — règle de COUVERTURE
Principe : la densité d'entretoises est une contrainte **physique du PVC 19mm**, pas un choix par dossier. Fichiers à l'échelle 1:1 → règle en mm absolus.

> **Règle** : tout point de la surface d'une sous-forme doit être à ≤ X mm d'une entretoise.
> X = rayon de couverture, constante calibrée sur les fichiers d'exemple (hypothèse initiale : 120–180mm).

Règles structurelles complémentaires :
1. **Minimum 2 entretoises par sous-forme fermée** (anti-rotation), sauf forme trop petite pour 2 → 1 seule (ex : point de "i")
2. **Priorité aux extrémités et angles** : les premiers candidats sont les maxima de courbure du tracé vert (fins de jambes, coins, pointes) — c'est le placement naturel du graphiste
3. Complétion des longues portions par écartement maximal (farthest-point sampling) jusqu'à satisfaire la couverture

### V2 (plus tard, hors scope V1)
- Mode "sur lisses" : alignement des entretoises sur N lignes horizontales (guides tracés par le graphiste ou hauteurs proposées par le script). Les fichiers Amedeo / La Grange au Bouc montrent ce pattern.

## Workflow utilisateur (2 boutons, comme convenu)

### Bouton 1 — "Placer les entretoises"
1. Dialogue : offset contour (déf. 5mm), Ø entretoise (déf. 9mm), rayon de couverture X (déf. calibré, réglable en avancé), marge fallback
2. Le script :
   - Vérifie/génère le tracé vert (offset intérieur du rose)
   - Décompose en sous-formes fermées
   - Calcule les emplacements (règles ci-dessus)
   - Pose les cercles sur un calque **`ENTRETOISES_PREVIEW`** (éditables : le graphiste peut déplacer/ajouter/supprimer)
   - Rapport : "N entretoises placées, dont M en fallback intérieur, K sous-formes détectées, 0 conflit"
3. Le graphiste ajuste à l'œil si besoin (les 10% de cas où l'algo est moins bon)

### Bouton 2 — "Finaliser"
1. Reprend les cercles du calque preview (y compris ceux ajoutés/déplacés à la main)
2. Re-vérifie la contrainte "cercle dans le rose" (alerte si un cercle déplacé à la main déborde)
3. Pathfinder : découpe les encoches dans le tracé vert (uniquement les cercles qui l'intersectent)
4. Mise au propre : couleurs (rose = tracé découpe, vert = offset), calques, nomenclature → conforme au fichier Centre Services
5. Rapport final

## Architecture technique

- **Script ExtendScript** : `src-tauri/assets/fabrik/scripts/entretoises_automation.jsx` (nouveau, même pattern que `full_automation.jsx`)
- **Formulaire React** : nouveau composant dans `src/components/fabrik/` (s'inspirer de `AdhesifForm.tsx`)
- **Intégration FabRik** : nouvelle entrée dans la page FabRik ("Lettres relief rétroéclairées / entretoises")
- **Géométrie en pur ExtendScript** (pas de lib) :
  - Aplatissement Bézier → polylignes (échantillonnage fin)
  - Distance point-segment, point-in-polygon (ray casting)
  - Offset : `offsetPath` natif d'Illustrator (action ou menu Objet > Tracé > Décalage)
  - Courbure discrète pour détecter angles/extrémités
  - Couverture : échantillonnage de la surface (grille ou points du contour) + test distance aux entretoises posées
  - Pathfinder : `app.executeMenuCommand("group")` + Pathfinder Minus Front par paires, ou opération de groupe composé

## Analyse du dossier POUR_NOUVEAU_GRAPHISTE (05/08/2026)
- BAT_.indd, VT_.indd et BAT_MAIRIE_.indd sont présents DEUX fois (racine +
  squelette), identiques au hash md5. Source classique de désynchronisation.
- BAT_MAIRIE_MR_ENSEIGNES.indd et BAT_MR_MR_ENSEIGNES.indd n'existent qu'à la
  racine et sont bien distincts : à conserver.
- EMPLACEMENT.txt du nuancier vise C:\Program Files\ (droits admin + chemin
  versé « 2026 »). On visera l'équivalent utilisateur, sans droits admin.
- GraphiDesk_1.0.7_x64-setup.exe : périmé (courant = 1.6.1). La librairie doit
  servir le lien de la dernière release, pas un .exe figé.
- BAT_Les_Enseignistes_V5.0.jsx distribué alors que le poste de Jordan a la V5.1.
- Polices Raleway_L.E.* présentes mais hors périmètre V1 (licences à vérifier).

## Choix techniques
- Squelette livré en .zip (le zip sait stocker les dossiers VIDES, et Jordan le
  met à jour en rezippant son dossier). Crate `zip` déjà présente dans le lock.
- Règle de nommage unique et auto-documentée : GraphiDesk remplace le jeton
  littéral NOMDUDOSSIER partout, dossiers ET noms de fichiers. Jordan renomme
  une fois BAT_.indd en BAT_NOMDUDOSSIER.indd dans son zip, et c'est réglé.
- Migration rendue IDEMPOTENTE (drop policy if exists) : elle s'applique qu'elle
  ait déjà tourné ou non, la question ne se pose plus.

## Étapes d'implémentation

- [ ] **Étape 0 — Calibration** : mini-script de mesure à lancer sur les 4 fichiers d'exemple → extrait Ø réels, offsets réels, distances entre entretoises voisines, distance max surface→entretoise. Fixe la valeur par défaut de X.
- [ ] **Étape 1 — Squelette du script** : lecture du document, identification du tracé rose (sélection ou calque), génération de l'offset vert 5mm
- [ ] **Étape 2 — Géométrie de base** : aplatissement, sous-formes, point-in-polygon, distance
- [ ] **Étape 3 — Placement** : candidats sur le vert, filtre "cercle dans le rose", extrémités/angles d'abord, complétion par couverture, fallback glissement intérieur
- [ ] **Étape 4 — Mode Placer** : calque preview + rapport
- [ ] **Étape 5 — Mode Finaliser** : re-validation, pathfinder, couleurs/calques Centre Services
- [ ] **Étape 6 — Formulaire React FabRik** + intégration (2 boutons)
- [ ] **Étape 7 — Tests réels** : rejouer les 4 dossiers d'exemple, comparer aux placements faits main, tuning de X et des heuristiques
- [ ] Bump 1.3.0, commit, tag, push (procédure GitHub Desktop habituelle)

## Points ouverts
1. Valeur de la marge fallback (défaut ~3mm ?) — à valider à l'usage
2. Comment le script identifie le tracé rose en entrée : sélection active ? calque nommé ? couleur ? (les adhésifs découpés ont déjà une convention → reprendre la même)
3. Anti-collision entre entretoises proches (deux encoches qui se chevauchent sur une pointe fine) → distance min entre centres = Ø + qq mm

## Review post-implémentation (V1 validée le jour même sur JŌTŌ + Centre Services)

### Livré
- ✅ `entretoises_automation.jsx` : modes Placer / Finaliser complets
- ✅ `LettresReliefForm.tsx` + carte FabRik "💡 Lettres Relief"
- ✅ `tools/entretoises_calibration.jsx` (outil de mesure, calibration à faire plus tard)
- ✅ Placement : couverture physique + extrémités/angles + min 2/forme + garde bord (2mm déf.) + fallback intérieur bidirectionnel
- ✅ Finalisation : encoches GÉOMÉTRIQUES (arc inséré dans la polyligne) — le Pathfinder scripté d'Illustrator a été abandonné après 3 échecs (résultats vides, il exige des surfaces remplies et reste peu fiable)

### Bugs corrigés en cours de route (leçons)
1. `ZOrderMethod.SENDTOFRONT` n'existe pas → `BRINGTOFRONT`
2. Normale de glissement : direction indécidable par point-dans-forme au milieu d'un trait large → choisir la direction qui ÉLOIGNE du bord, essayer les deux
3. Aplatissement Bézier fixe (10 pas) → adaptatif (~2mm) sinon les grands arcs faussent les distances
4. Tracés "ouverts" à extrémités confondues (flag closed=false) → accepter et refermer implicitement (les O étaient invisibles)
5. Perf : index de parité avec bbox (30-45s → 6s)
6. `setEntirePath` limité à ~1000 points → simplification de polyligne (tol. 0.05mm)
7. Segments droits aplatis en 1 point/sommet → densifier avant encochage (T/macrons sans encoches)

### Limites connues V1 (acceptées)
- Le placement auto nécessite du repositionnement manuel à l'œil (workflow preview prévu pour ça)
- Rayon de couverture 150mm par défaut non calibré (lancer tools/entretoises_calibration.jsx sur Amedeo pour affiner)
- Les anneaux verts encochés deviennent des polylignes denses (déviation < 0.05mm, OK fab)

### V2 envisagée
- Mode "sur lisses" : alignement des entretoises sur N lignes horizontales
- Amélioration des heuristiques de placement d'après retours d'usage

---

# Kit du nouvel arrivant (librairie de ressources) — plan V1

Contexte : arrivée d'une nouvelle graphiste. Objectif = un endroit unique où
chacun récupère et INSTALLE réellement les ressources de l'atelier, au lieu de
recevoir des fichiers à ranger soi-même.

Arbitrages Jordan (05/08/2026) :
- Stockage MIXTE : embarqué pour ce qui est couplé à la version de l'app,
  Supabase pour le reste.
- Personnalisation des gabarits au nom du graphiste : PLUS TARD.
- Squelette de dossier : bouton « Créer l'arborescence » dans GraphiDesk.
- Référence des gabarits = ceux du squelette NOMDUDOSSIER. Les copies à la
  racine sont des résidus SAUF les deux MR ENSEIGNES, qui sont distincts et
  doivent être conservés.
- Préréglages PDF / polices / checklist / espaces de travail : PAS en V1.

Périmètre V1 : nuanciers Illustrator, gabarits InDesign, scripts InDesign,
+ le plugin Cotes BAT déjà existant, regroupés sur une seule page.

## Découvertes (vérifiées sur le poste de Jordan, pas supposées)
- Nuanciers AI  : %APPDATA%\Adobe\Adobe Illustrator 30 Settings\fr_FR\x64\Nuancier\
- Scripts InDD  : %APPDATA%\Adobe\InDesign\Version 21.0\fr_FR\Scripts\Scripts Panel\
- Actions .aia  : <programme>\Presets\fr_FR\Scripts d'action\  (droits admin)
- Gabarits      : aucun dossier système -> Documents\
- PIÈGE 1 : les noms de dossiers Adobe sont LOCALISÉS (Nuancier/Swatches) et le
  numéro de version bouge (Illustrator 30, InDesign 21.0). À résoudre par scan.
- PIÈGE 2 : le Scripts Panel de Jordan contient déjà BAT_Les_Enseignistes_V5.0
  ET V5.1. Un installateur qui empile aggrave le problème.

## Analyse du dossier POUR_NOUVEAU_GRAPHISTE (05/08/2026)
- BAT_.indd, VT_.indd et BAT_MAIRIE_.indd sont présents DEUX fois (racine +
  squelette), identiques au hash md5. Source classique de désynchronisation.
- BAT_MAIRIE_MR_ENSEIGNES.indd et BAT_MR_MR_ENSEIGNES.indd n'existent qu'à la
  racine et sont bien distincts : à conserver.
- EMPLACEMENT.txt du nuancier vise C:\Program Files\ (droits admin + chemin
  versé « 2026 »). On visera l'équivalent utilisateur, sans droits admin.
- GraphiDesk_1.0.7_x64-setup.exe : périmé (courant = 1.6.1). La librairie doit
  servir le lien de la dernière release, pas un .exe figé.
- BAT_Les_Enseignistes_V5.0.jsx distribué alors que le poste de Jordan a la V5.1.
- Polices Raleway_L.E.* présentes mais hors périmètre V1 (licences à vérifier).

## Choix techniques
- Squelette livré en .zip (le zip sait stocker les dossiers VIDES, et Jordan le
  met à jour en rezippant son dossier). Crate `zip` déjà présente dans le lock.
- Règle de nommage unique et auto-documentée : GraphiDesk remplace le jeton
  littéral NOMDUDOSSIER partout, dossiers ET noms de fichiers. Jordan renomme
  une fois BAT_.indd en BAT_NOMDUDOSSIER.indd dans son zip, et c'est réglé.
- Migration rendue IDEMPOTENTE (drop policy if exists) : elle s'applique qu'elle
  ait déjà tourné ou non, la question ne se pose plus.

## Étapes
- [x] 1. Réécrire la migration 20260722190000 (jamais commitée) en idempotente.
- [x] 2. Migration : catégories nuancier|gabarit|script_indesign|autre,
      colonnes fichier_nom (nom réel + extension), description, version, ordre.
      + catégorie squelette. RLS alignée sur le motif maison (authentifié = tout).
- [x] 3. Rust : resoudre_dossier_adobe(cible) — scan par version décroissante,
      tolérant à la locale, erreur explicite listant ce qui a été cherché.
- [x] 4. Rust : installer_ressource() + statut_ressources() (non installé /
      installé / version différente), sur le modèle de get_indesign_plugin_status.
- [x] 5. Rust : détecter les versions PÉRIMÉES d'un même script et les proposer
      à la suppression — jamais de suppression silencieuse.
- [x] 6. Front : useAtelierRessources étendu (statut + install par catégorie).
- [x] 7. Front : page Ressources en sections, chaque ligne = état + bouton,
      carte plugin Cotes BAT intégrée, zone d'ajout réservée aux admins.
- [x] 8. Câblage : route + entrée Sidebar + permission access:ressources
      (aujourd'hui la page existe mais n'est atteignable par personne).
- [ ] 9. Vérification : installer un fichier témoin dans chaque cible sur ce
      poste, puis confirmer qu'Illustrator et InDesign le voient réellement.

## Parqué (non oublié)
- Bugs restants du module Simulation 3D (drapeau) — Jordan n'est pas satisfait,
  à reprendre après ce chantier. Rien n'est poussé, version locale en 1.7.0.

## Fait le 05/08/2026 — reste l'étape 9 (bout en bout dans l'app)
- src-tauri/src/ressources.rs : résolution des dossiers Adobe par SCAN (version
  décroissante + noms localisés), installation, statut, ménage des versions
  périmées, dépliage du squelette. 5 tests unitaires.
- Vérifié sur le poste : nuancier -> ...\Illustrator 30 Settings\fr_FR\x64\Nuancier,
  script -> ...\InDesign\Version 21.0\fr_FR\Scripts\Scripts Panel, et la détection
  de version périmée a bien repéré BAT_Les_Enseignistes_V5.0.jsx à côté de la V5.1.
- PIÈGE ZIP découvert à la mesure : Compress-Archive englobe le dossier racine et
  écrit des « \ » ; .NET part du contenu avec des « / ». Sans normalisation on
  obtenait un dossier imbriqué deux fois. Test qui compare les deux styles.
- Migration APPLIQUÉE en production le 05/08/2026 (feu vert Jordan). Vérifié :
  11 colonnes en place, permission access:ressources accordée à admin + graphiste.
  Constat au passage : le bucket atelier-ressources existait déjà alors que la
  table non — l'ancienne migration avait donc été jouée à moitié. L'idempotence
  a absorbé le cas sans qu'on ait à le diagnostiquer.
- RESTE : téléverser les vrais fichiers depuis la page (Jordan, admin), puis
  confirmer dans Illustrator que le .ase déposé apparaît bien dans
  Fenêtre > Nuancier > Bibliothèque de nuances. C'est le dernier maillon non
  prouvé de la chaîne.

## Kit du graphiste — notification de mise à jour (05/08/2026, fait)
- Colonnes `empreinte` (SHA-256) + `maj_le` sur atelier_ressources ; empreinte
  calculée au téléversement (crypto.subtle) et au statut (SHA-256 maison en
  Rust, validé sur les vecteurs du NIST).
- « À jour ? » se décide par EMPREINTE, pas par taille ni date : les deux
  mentent dès qu'un fichier est réenregistré sans changer.
- Signalement à trois endroits, même palette sky : pastille dans la barre
  latérale (mécanisme `badge` existant, réutilisé), bandeau en tête de page,
  ligne + bouton « Mettre à jour » sur la ressource concernée.
- Vérifié en faussant une empreinte en base : les trois apparaissent, puis
  l'empreinte réelle a été restaurée (aucune fausse alerte laissée).

## Personnalisation des gabarits — état des lieux
- Les coordonnées sont en clair dans les .indd : « Jordan NEAU » +
  « jordan@les-enseignistes.fr », MAIS aussi « Michael Renassia » +
  « contact@les-enseignistes.fr », et le téléphone 04 78 03 95 96 partout.
- Patcher les octets est EXCLU : les chaînes sont précédées de leur longueur,
  un nom plus court ou plus long casserait le fichier.
- Reste donc un script InDesign (find/replace) — en attente des réponses de
  Jordan sur QUOI remplacer et QUAND le déclencher.

## Personnalisation des gabarits (05/08/2026)
Consigne Jordan, après deux fausses pistes de ma part :
- SEULS son nom (« Jordan NEAU », « Jordan », « NEAU ») et son e-mail changent.
- Les autres adresses et TOUS les téléphones sont ceux des COMMERCIAUX :
  intouchables. J'avais commencé une détection automatique des contacts du
  fichier — supprimée, elle serait allée les écraser.
- Les valeurs sont SAISIES par l'utilisateur (pré-remplies depuis le profil,
  jamais imposées) : Jordan prépare parfois un dossier pour quelqu'un d'autre.
- L'identité de référence (celle présente DANS les gabarits) est un réglage
  d'application, `app_settings.gabarits_identite_reference` : elle appartient
  aux fichiers, pas à la personne qui télécharge.

Fait :
- `gabarit_personnaliser.jsx` : remplacements explicites, DANS L'ORDRE reçu
  (nom complet avant prénom seul, sinon le nom complet n'est jamais reconnu).
  Préférences de recherche InDesign remises à zéro puis RESTAURÉES — elles sont
  globales et persistantes, un réglage laissé par un autre script fausserait
  tout en silence. Casse activée, gabarits de page inclus.
- Rust : `personnaliser_gabarit` (COM InDesign via PowerShell, DoScript
  synchrone), `personnaliser_dossier`, `zipper_dossier`, `dossier_temporaire`.
- Les trois parcours passent par le même dialogue : gabarit, « Créer un
  dossier », et « Télécharger le .zip » (déplié → personnalisé → recompressé,
  sinon l'archive resterait au nom du précédent).
- Les échecs partiels sont affichés un par un : un gabarit resté au mauvais nom
  ne doit jamais partir sans qu'on le sache.

RESTE À FAIRE — jamais exécuté sur un vrai gabarit. À tester sur une COPIE.

### Test réel du 05/08/2026 sur une COPIE de BAT_.indd (original intact)
- Le gabarit porte les DEUX formes : « Jordan NEAU » (×3) ET l'emplacement vide
  « xxxx XXXX » (×1) sous le titre « VOTRE GRAPHISTE ». Idem pour les mails.
  La référence liste donc PLUSIEURS formes par champ, pas une seule.
- Résultat vérifié en interrogeant InDesign (pas les octets) : anciennes
  valeurs → 0, nouvelles → 4, et contact@ / Michael Renassia / 04 78 03 95 96
  intacts.
- PIÈGE : `doc.save()` sans argument fait une sauvegarde INCRÉMENTALE — le
  document est juste mais l'ancien nom reste lisible dans le fichier livré.
  `doc.save(File)` force une sauvegarde complète : 3928 Ko → 2600 Ko et plus
  aucun résidu exploitable. Le contrôle par octets seul est TROMPEUR, il faut
  demander à InDesign.
- Diagnostic sur 127 articles : l'unique occurrence restant dans les octets
  n'est rattachée à aucun article, hyperlien ni métadonnée — donnée morte.
- Ajouté ensuite : recherche dans les calques MASQUÉS et les notes de bas de
  page (exclus par défaut) — un nom manqué là partirait chez le client.

## Publication v1.7.0 — le drapeau reste au chaud (05/08/2026)
Jordan : publier SANS la 3D du caisson double face, pas finalisée.
Choix : ne pas extraire les changements du lot (ils sont entremêlés dans
relief3d.ts, Relief3dStudio.tsx…, un tri risquerait de perdre du travail), mais
masquer le CHOIX dans l'interface via `DRAPEAU_PRET = false`.
Vérifié : `typeEnseigne` n'est modifiable qu'à un seul endroit, à l'intérieur du
bloc masqué, et sa valeur par défaut est « lettres ». Le drapeau est donc
inatteignable, moteur intact. Repasser la constante à true le rétablit.

Ne PAS committer : .claude/settings.local.json, .claude/launch.json (locaux).

## Ajourage sur enseignes à plat (05/08/2026)
Demande Jordan, avec l'exemple du caisson « 10ème AVENUE » 6500x750 : seul le
texte + filet + étoiles s'allument. LED BLANCHES à l'intérieur, mais l'adhésif
doré/dégradé est devant → la zone doit s'allumer AUX COULEURS DU FICHIER.

Fait :
- `analyserZoneLumineuse` conserve désormais couleurs ET dégradés de la zone
  (elle ne gardait que les formes ; son résultat n'était utilisé nulle part).
- Deux modes ajoutés à l'éclairage : « Ajourage relief » et « Ajourage à plat ».
- `construireZoneAjouree` : une géométrie par couleur, émissive avec le dégradé
  du fichier en `emissiveMap`. Une seule face (le dos est contre le mur).
- `masqueAjourage` : perce la tôle à l'emplacement de la zone, sinon le plexi
  logé 3 mm derrière reste caché — le défaut déjà rencontré sur le drapeau.

Deux pièges trouvés À LA MESURE, invisibles à la relecture :
1. La rotation de 180° qui redresse le dessin RETOURNE la normale d'une surface
   plane : le plexi de l'ajourage à plat était éliminé comme face arrière.
   → `side: DoubleSide`.
2. Émission trop forte = la zone sature à BLANC PUR, ce qui détruit tout
   l'intérêt (voir l'adhésif traversé). Barème abaissé de `0.9 + 1.6*halo` à
   `0.25 + 0.55*halo`.

Mesuré sur un caisson noir 6500x750 avec logo doré en dégradé :
éteint 0 pixel doré | à plat 3073 | relief 3265, bbox centrée, teinte conservée.

## Ajourages — halo : état réel au 06/08/2026
Le halo est GLOBAL (seuil de luminosité sur toute l'image). Mesuré :
- mur crépi BLANC + ajourage  -> 65 % des pixels du mur saturés  (défaut)
- mur crépi GRIS  + ajourage  -> 0 % saturé, grain 161 conservé  (correct)
CORRIGÉ le 06/08 : sur les ajourages, la clarté du MUR et celle du FOND DE
SCÈNE sont plafonnées sous le seuil du halo. Le piège : le fond se déduit de
la couleur du mur mais est calculé à part — assombrir le mur seul ne changeait
rien, c'était le fond qui cramait. Mesuré en crépi BLANC : 0 % de saturation
(contre 63 %), grain 196 conservé, et la diffusion de l'enseigne répond
toujours au curseur (voile 644 -> 1288 entre les intensités 1,0 et 1,6).

HALO SÉLECTIF (`HALO_SELECTIF_PRET = false`) : la vraie solution, laissée en
place mais DÉSACTIVÉE. La chaîne à deux passes est écrite et la passe
d'addition fonctionne (vérifié : une texture grise injectée fait passer l'image
de 50 à 202). Mais la passe de lueur rend NOIR, même affichée seule à l'écran,
alors que les 9 maillages de la découpe sont bien conservés à l'assombrissement.
Bug non identifié — À REPRENDRE À TÊTE REPOSÉE, pas en fin de session.
Corrigés en route et à conserver : les composers doivent être redimensionnés
(sinon cibles à 300x150) et la texture de lueur relue à chaque image
(`setSize` recrée les cibles) ; il faut aussi une `OutputPass` finale, sans
quoi toute l'image sort assombrie (mur à 133 au lieu de 200).

## Onglet « Suivi VT » — Google Sheet intégré (09/09/2026)
Objectif Jordan : consulter et MODIFIER le tableau partagé avec le prestataire
sans quitter GraphiDesk. Doc en « tout le monde avec le lien → Éditeur »,
édition anonyme acceptée (décision Jordan).

Vérifié AVANT de coder, pas supposé :
- Google n'interdit pas l'intégration : l'éditeur Sheets ne renvoie NI
  `X-Frame-Options` NI `frame-ancestors`. Cadre chargé sans erreur de blocage.
- Ce qui bloquait était NOTRE CSP (`default-src 'self'`, pas de `frame-src`).
- LIMITE trouvée à l'essai : Sheets ouvre un sous-cadre `contacts.google.com`
  que Google refuse d'afficher ailleurs que chez lui → le partage et les
  mentions @ ne marcheront pas dans l'app. D'où le bouton « Ouvrir dans le
  navigateur », qui n'est pas décoratif.

Fait :
- `frame-src https://docs.google.com` ajouté à la CSP, rien d'autre.
- Page SuiviVt.tsx, route, entrée dans « Gestion de projet », permission
  `access:suivi_vt` (admin + graphiste).
- URL rangée dans `app_settings.suivi_vt_url` — changer de document ne doit
  pas demander une version.

RESTE — l'inconnue qui décide de tout : dans un cadre, les cookies Google sont
TIERS. L'éditeur peut s'afficher et refuser d'enregistrer. À prouver dans la
vraie webview Tauri : Jordan tape une valeur, et on relit le document côté
Drive pour confirmer l'enregistrement (empreinte avant l'essai : document VIDE).

## Suivi VT — lecture dans GraphiDesk + bouton navigateur (09/09/2026)

Décision : l'édition intégrée est un cul-de-sac (Google bloque les navigateurs
embarqués, politique assumée). Les gestionnaires de pose n'ont pas GraphiDesk :
la saisie DOIT rester dans le Sheet. GraphiDesk affiche donc le tableau en
LECTURE, et un bouton renvoie au navigateur pour modifier.

Mécanismes vérifiés le 09/09 sur un document public réel :
- [x] Noms des onglets : page `/edit` récupérée en anonyme, motif
      `docs-sheet-tab-caption">NOM` (le bandeau d'onglets est dans le HTML servi)
- [x] Données d'un onglet : `gviz/tq?tqx=out:csv&sheet=NOM` → 200 text/csv,
      anonyme, CSV correct (colonnes vides en queue à rogner)
- [x] CORS : impossible depuis le webview → passage par `tauri-plugin-http`,
      limité par capability au seul `https://docs.google.com/*`

Tâches :
- [x] tauri-plugin-http (Cargo + npm + capability scopée)
- [x] Retirer `ouvrir_fenetre_web` (fenêtre dédiée : échec prouvé, code mort)
- [x] Page Suivi VT : onglets, tableau, recherche, rafraîchir, bouton navigateur
- [x] Message clair si le document n'est pas partagé « tout le monde avec le lien »
- [x] Bump 1.9.0 → 1.10.0

Vérifié par harnais jetable (supprimé) sur un document public réel :
analyse CSV correcte sur 31 lignes, 22 colonnes fantômes rognées, guillemets
doublés / virgules et sauts de ligne internes préservés.
RESTE À CONFIRMER sur le vrai document : la liste des onglets (testée sur un
document mono-onglet seulement). Repli déjà en place : onglet actif affiché.

### Suite du 09/09 — chargement sans fin, puis vrai document

`tauri-plugin-http` a d'abord planté (commande absente : versions Rust/JS
désaccordées), puis, une fois accordées, sa promesse de requête ne se terminait
JAMAIS : écran « Lecture du tableau » perpétuel, aucune trace dans le journal.
Plutôt que de continuer à sonder une boîte noire, le plugin a été retiré au
profit d'une commande Rust maison `lire_page_google` :
  - adresse bornée à docs.google.com (pas de passe-plat vers le web) ;
  - délai maximum de 20 s : un blocage devient une erreur affichée ;
  - chaque appel journalisé (`[suivi-vt] url -> statut (type, octets)`), donc
    diagnosticable sans ouvrir les outils de développement du webview.
⚠ La cause du blocage du plugin n'a PAS été identifiée — le composant a été
supprimé, pas réparé.

Durcissement de la page : plus aucun chemin ne laisse l'écran en chargement
(adresse mal formée, onglet indéterminé).

Vérifié sur le VRAI document (1MHnyUgpuOmGOWTaacLz4iH8XE-ohOyK-, un .xlsx
déposé dans Drive et non une feuille native — les points d'accès répondent
malgré tout) :
- 5 onglets détectés : Mode d'emploi, Suivi VT, Anomalies, Tableau de bord, Listes
- les 5 renvoient leurs données en CSV (200), apostrophe comprise
- réglage `suivi_vt_url` basculé sur ce document
- dernier onglet consulté mémorisé, pour ne pas rouvrir sur « Mode d'emploi »

## Export de la maquette au 1:100e (09/09/2026)

Demande de Quentin : les grands bâtiments ne rentrent pas dans le plan de
travail Illustrator au 1:10.

⚠ Piège trouvé AVANT de coder : l'échelle n'est pas une simple option
d'export. `recale_vt.jsx` divise par 10 EN DUR (cible absolue + garde-fou de
dérive). Une maquette exportée au 1:100 serait donc recalée dix fois trop
grande à la suite VT. L'échelle doit voyager de l'export jusqu'au recalage.

- [x] `svgExport.ts` : `SCALE` devient une option (`echelle`, défaut 10) —
      tout passe déjà par `u()`, la propagation est acquise
- [x] Titre du SVG : « échelle 1:N » au lieu du 1:10 écrit en dur
- [x] `MeasureDoc.echelle?: number` — persisté avec le projet, donc disponible
      à la suite VT sans migration (le doc est déjà sérialisé)
- [x] Case « Échelle 1:100e » sous « Générer le PSD photomontage », libellé du
      bouton prémaquette mis à jour
- [~] `recale_vt.jsx` : ÉCARTÉ par Jordan le 09/09 (« on ignore la partie
      importation et rescale après VT, ça reste hyper rare »). À la place, la
      suite VT REFUSE le recalage d'une maquette qui n'est pas au 1:10, avec
      un message explicite : les cotes VT restent enregistrées, le report se
      fait à la main. Mieux vaut un refus lisible qu'un fichier détruit d'un
      facteur 10 en silence.
- [x] Harnais hors-ligne avant de livrer : vérifier les cotes obtenues aux
      deux échelles (cf. [[feedback-preuve-avant-ship]])

Preuve (harnais jetable, supprimé) sur une zone de 4000 × 2000 mm :
| échelle | page | rectangle de la zone |
|---|---|---|
| 1:10 | 460 × 310 mm | 400 × 200 |
| 1:100 | 46 × 31 mm | 40 × 20 |
Rapport exactement décuplé, titre du document conforme à l'échelle.

## Kit du graphiste — nouveaux BAT/VT + livraison à l'unité (09/09/2026)

Vérifications AVANT de coder :
- Nouveau `BAT_.indd` : « Jordan NEAU » ×8 et son mail ×8 → personnalisable
  tel quel. Les repères « xxxx XXXX » que j'avais introduits ne servent plus.
- `VT_.indd` : aucune identité. Le seul « Jordan » est dans les métadonnées
  d'un logo Illustrator importé, hors de portée de la recherche InDesign.
- `BAT_MR.indd` : seulement `florent@mr-enseignes.fr` → à NE PAS personnaliser
  (contact MR ENSEIGNES, même règle que les commerciaux). À confirmer.
- Zip : reconstruit à partir du squelette d'ORIGINE. Comparaison fichier par
  fichier — seuls BAT_ et VT_ diffèrent, `BAT_MAIRIE_.indd` est identique à
  l'octet près et se retrouve intact dans l'archive.

Fait :
- [x] `lister_archive` / `extraire_entree` (Rust) — mêmes normalisation et
      garde-fou « zip slip » que `creer_arborescence`
- [x] Bouton « Contenu » sur le squelette : chaque fichier livrable seul, un
      `.indd` passant par la MÊME personnalisation que le dossier complet
- [x] Bouton « Remplacer le fichier » (admin) : met à jour une ressource sur
      place — rang, description et notification de MAJ préservés
- [x] 3 tests unitaires : liste sans dossier racine (deux styles de zip),
      extraction d'un seul fichier, erreur lisible sur entrée absente — 9/9
- [ ] Téléverser les 2 fichiers dans la librairie : Jordan seul (bucket privé)

## Extensions InDesign : les deux traitées pareil (09/09/2026)

Remarque de Jordan : « pourquoi Cotes BAT n'est pas fait pareil ? c'est pareil
en soi ». Vérifié sur son poste — il avait raison, et le problème était pire
que sa question : le « Rédacteur » est bien une extension UXP
(`com.izy.enseignistes` v6.0.0), alors que le Kit distribuait encore
`BAT_Les_Enseignistes_V5.1.jsx`, l'ANCIEN script d'avant l'extension.

- [x] Aperçu redimensionnable (Enseignistes-UXP) : `resize` CSS n'a AUCUN effet
      sous UXP → poignée dessinée à la main + glisser à la souris. L'ajustement
      automatique reste, et ne cède qu'après un vrai glisser ; « Réinitialiser »
      le rétablit. Version portée à 6.1.0, paquet `BAT-Enseignistes.ccx`.
- [x] Rust généralisé à N extensions : table `PLUGINS_UXP`, statut/installation
      par `id`, et `desinstaller_plugin_indesign` (registre UXP + dossiers,
      InDesign fermé exigé).
- [x] `version.txt` supprimé : la version se lit DANS le `.ccx` (manifest.json).
      Un fichier à tenir synchrone d'un autre finit toujours par diverger.
- [x] Encart unique « Extensions InDesign » : installer / mettre à jour /
      désinstaller, même vocabulaire que le reste du Kit.
- [ ] Retirer `BAT_Les_Enseignistes_V5.1.jsx` de la librairie (suppression pour
      toute l'équipe — geste de Jordan)
- [ ] Décider si `Enseignistes-UXP` rejoint `plugins/` comme `cotes-bat-uxp` :
      aujourd'hui GraphiDesk embarque un paquet dont la source vit hors dépôt.

## Rédacteur BAT (plugin UXP 6.2.0) — refonte de la logique d'écriture (21/09/2026)
Validé par Jordan point par point (1,2,3,4,5,6,7,8,9,11,12a,13,15,16,17 ; 10 et 14 abandonnés).
- [x] UN seul moteur : produits de base = configs (builtins-config) passées au moteur catalog.js ; products.js supprimé
- [x] Moteur : case à cocher, condition multi-valeurs + en chaîne, blocs optionnels `[ … ]`, repli `A|B`, valeurs ignorées (quantité 1), plusieurs parties auto
- [x] Finition collée à l'élément (« Laqué RAL 7016 mat », « Adhésif occultant mat contrecollé »)
- [x] (en attente de dimension) / case « Dimension provisoire »
- [x] Fixations : Vissé panneau ; caisson simple face (Vissé / entretoises / lisses) et double face (potence / monopotence + RAL)
- [x] RAL vide → « (à définir) » ; teinté masse sans réf conservé ; dépoli sans lamination par défaut
- [x] Plusieurs parties : > 3050 ou (> 1500 et > 1500) ; caisson = plaque (L + 2 ép.) × (H + 2 ép.)
- [x] Caisson : face plexi, ajourage relief PMMA 30 mm, « Rétroéclairage LED » ; lettres « Rétroéclairées », tranches laquées RAL, adhésif contrecollé sur la face
- [x] Harmonisation « 3 mm », « 1200 x 300 mm », tiret normal
- [x] Migration : modèles de base déjà rendus modifiables remplacés par la v2 au premier lancement
- [x] Banc de test réparé : spécification (phrases attendues) + balayage de toutes les combinaisons
- [x] Paquet .ccx 6.2.0 embarqué dans GraphiDesk

### Revue (21/09/2026)
- `node plugins/enseignistes-uxp/tests/redaction.test.js` : 82 phrases conformes, 200 312 combinaisons sans phrase cassée, migration conforme.
- Catalogue réel de Jordan : produits sur-mesure (Temporis) → 0 différence sur 100 combinaisons, ancien vs nouveau moteur.
- Panneau chargé hors InDesign (UXP simulé, navigateur de test) : migration v1 → v2 + message, saisies réelles sur les 4 produits, éditeur « Modifier » sans erreur.
- Paquet 6.2.0 dans src-tauri/assets/indesign/. Reste : essai de Jordan dans InDesign (installation via GraphiDesk).

## Lot feedbacks 05/10/2026 (v1.13.0, Rédacteur 6.3.0) — en test chez Jordan
- [x] 3D : zoom +/− (tablette de Carole)
- [x] 3D : platines murales systématiques au pied des tubes, débord réglable (40 mm)
- [x] 3D : cotes largeur × hauteur avec flèches (case), aussi dans le PNG ; dessinées hors chaîne du halo
- [x] Photomontage : reflet de vitrine (image de Carole) en calque Écran 45 % sur les zones vitrage — case décochée par défaut, mémorisée par poste ; prouvé par lecture des octets du PSD
- [x] Rédacteur : caisson rond (« Diamètre 600 mm » en toutes lettres) ; double face adhésivé « x 2 (recto/verso) » (coché d'office, décochable) ; lettres rétroéclairées sur entretoises d'office + choix « Entretoises + lisses » — 95 phrases conformes
- [x] Retours Jordan : molette de zoom continue (curseur) ; cotes réorganisées (une par côté, petites cotes nommées en bas), textes alignés sur leur ligne et pivotant autour d'elle, jamais masqués ; profondeur de potence + épaisseur caisson ; cotes de profondeur des lettres (épaisseur, déport)
- [x] Reflet vitrine : l'image de Carole devient le contenu à 100 % (bleu conservé en calque masqué)
- [x] Rédacteur 6.3.1 : adhésif diffusant (dos blanc) d'office en caisson lumineux — 98 phrases conformes
- [x] FabRik Néon flex : deux couleurs en deux sélections (marquage couleur 1, puis génération) — un seul néon (plaque/échelle/cotes communes), fusion et habillage par couleur ; mini tuto. Syntaxe vérifiée, PAS testé dans Illustrator
- [ ] Plus tard : néon multicolore dans la 3D, bâches (nouveau produit, à spécifier) ; Mesure photo : ne pas toucher pour l'instant (tag `mesure-photo-avant-fiabilisation`)

## Vérif FAB — « mini Claude » de vérification des dossiers (spec du 19/10/2026, À VALIDER)

**Demande** : Jordan, suite au mail de Léa (14/10) sur les erreurs récurrentes en fab. Test de faisabilité réussi
sur `Y:\JORDAN\TEST` (QR code retiré volontairement → détecté ; process CutContour / fonds perdus 20 mm droite+bas appris).

### Principes validés
- Claude (API) est l'interlocuteur unique : il lit, compare BAT / devis / maquette / fab, juge, POSE DES QUESTIONS en cas de doute.
- GraphiDesk MESURE en tâche de fond (lecture seule, jamais Illustrator) et donne des faits ; Claude juge.
- Base de règles évolutive ; une réponse « c'est notre façon de faire » = PROPOSITION de règle ; **seul Jordan valide**.
  Une réponse « spécifique à ce dossier » (refus mairie, demande client) reste dans l'historique du dossier.
- Lecture seule sur le serveur ; aucun module existant modifié en dehors du bouton d'entrée ; module réservé à Jordan d'abord (RBAC).

### Architecture
- **Clé API** : nouvelle clé dédiée (compte API de Jordan, plafond de dépense), stockée en SECRET Supabase
  (`npx supabase secrets set`, tapée par Jordan) — jamais dans l'application ni dans le dépôt.
- **Edge Function `verif-fab`** : relais authentifié (JWT de l'utilisateur) → API Claude en streaming.
  Vérifie le plafond mensuel, enregistre l'usage EXACT de chaque appel (tokens entrée / sortie / cache lu / cache écrit,
  modèle, coût calculé) rattaché à l'utilisateur et à la conversation.
- **Boucle d'outils côté GraphiDesk** : Claude appelle des outils exécutés localement, en lecture seule :
  `lister_dossier`, `analyser_pdf` (boîtes, cotes des tracés, textes, couleurs CMJN, calques, tons directs, images/dpi —
  via pdfjs-dist déjà présent), `voir_page` (rendu image envoyé à Claude), `lire_regles(categorie)`,
  `demander_devis` (ouvre la zone de dépôt), `proposer_regle`, `rendre_rapport` (format fixe).
- **Modèle** : Claude Opus 5.5, réflexion adaptative. Base de règles en cache (≈10× moins chère après le 1er appel).

### Données (Supabase, RLS : chacun voit SES conversations, l'admin voit tout)
- `verif_conversations` : id, user_id, dossier_id (nullable), chemin_dossier, titre, statut (en_cours / terminee), is_archived
  (archiver ne supprime JAMAIS), rapport (JSON), timestamps.
- `verif_messages` : conversation_id, role, contenu (JSON des blocs), fichiers joints, created_at — permet de rouvrir une ancienne conversation.
- `verif_usage` : user_id, conversation_id, modèle, input/output/cache_read/cache_write tokens, cout_usd, created_at.
- `verif_regles` : catégorie (général, adhésif, plaque, bâche, enseigne…), titre, texte, conditions/exceptions, statut
  (proposee / validee / refusee), proposé_par, validé_par, dates, source (conversation). Seules les `validee` partent à Claude.
- `verif_constats` : conversation_id, type (erreur / oubli / question), catégorie, règle liée, libellé — alimente les stats.

### Écrans
1. **Entrée depuis un dossier** : bouton « Passer en vérification » à côté d'Archiver (`DossiersTable.tsx`) → choix du
   dossier serveur (mémorisé) → ouverture de la conversation.
2. **Vérif FAB** (nouvel onglet) : à gauche mes conversations (recherche, archivées repliables) ; au centre la discussion
   façon Claude (streaming, zone de glisser-déposer pour le devis et tout fichier) ; rapport ✓ / ⚠ / ❓ affiché en carte.
   Garde-fou immédiat, SANS appel API : « Pas de devis dans ce dossier — glisse-le ici ».
3. **Admin (Jordan)** : coûts par graphiste / par jour / par conversation (exacts) ; qui a vérifié quel dossier ;
   erreurs et oublis les plus fréquents ; file des règles proposées à valider / refuser ; édition de la base.

### Lot 1 + lot 2 — livrés le 19/10/2026 (v1.14.0, NON poussée — en attente de validation)
- [x] Tables + RLS + permission `access:verif_fab` (admin seul) — appliquées en base par Claude, avec l'accord de Jordan
- [x] Edge Function `verif-fab` déployée : clé en secret, modèle Opus 5.5 effort medium, repli « fallbacks: default », usage exact journalisé
- [x] Onglet Vérif FAB : conversations par utilisateur, flux en direct, glisser-déposer, archivage (rien n'est supprimé), réouverture
- [x] Lecture des PDF sans Illustrator (pdf-lib + pdf.js) — mesures identiques à PyMuPDF sur VLC Conseil
- [x] Bilan structuré (⚠ erreurs + ✓ une ligne) + questions à boutons ; réflexion masquée (sortait en anglais)
- [x] Base de règles : 5 règles de Jordan reprises, proposition par Claude, validation/refus/édition par l'admin seul
- [x] Bouton « Passer en vérification » dans les dossiers (lien dossier ↔ conversation)
- [x] Espace admin : coûts (mois, graphiste, dossier), statistiques (catégories, graphistes, dernières erreurs), règles
- [x] Testé dans la vraie fenêtre de dev sur Y:\JORDAN\TEST : QR manquant trouvé, questions/réponses, règle proposée, rapport, question de suivi
- [ ] Non testé : glisser-déposer d'un vrai devis (pas de devis dans le dossier de test)

### Revue — coûts mesurés (Opus 5.5)
- Vérification complète (analyse + questions + rapport, 6 appels) : 0,165 $ ; question de suivi : quelques centimes
- Poste principal : écriture en cache des images de pages (~0,09 $), puis texte produit (~0,065 $)

### Session 2 (19/10/2026 soir, sans appel API — demandé par Jordan)
- [x] Bible du graphiste (PROCESS-IMPRESSION, 7 p.) → 21 règles validées en base (remplacent 4 règles provisoires ; CutContour en série conservée)
- [x] Devis reconnu sous son vrai nom : bon de commande Dolibarr « CO<numéro>.pdf » (souvent dans MAQUETTE) ; prompt mis à jour
- [x] Recherche du dossier serveur depuis le nom GraphiDesk (<racine>\<initiale>\<CLIENT>\<sous-dossier>, mots collés gérés, racine par poste) — testée sur 9 vrais noms
- [x] Outil comparer_visuels : contours BAT/maquette ↔ FAB recalés (échelle + position), % retrouvé, déformation, image rouge/bleu — prouvé hors ligne (VLC : QR seul en rouge ; City Locker : PVC 19, PVC 10, caisson conformes)
- [ ] Non testé dans l'app : comparer_visuels côté navigateur (même code, rendu pdf.js au lieu de PyMuPDF) et la fenêtre de choix du dossier serveur
- Hors périmètre (Jordan) : devis depuis Dolibarr — le graphiste le donne
- [x] Hauteur de CHAQUE lettre (sous-tracés regroupés, capitale par ligne, lettres rondes tolérées) — Optic Duroc corrigé : 66,6 mm partout
- [x] Surimpression mesurée par ton direct (City Locker : White 100 % en surimpression ; graphisme quadri non — question à Jordan)
- [x] 6 règles tirées des erreurs réelles (Guy Hoquet, Optic Duroc, miroir/pose, surimpression) → 28 règles validées
- [x] Prompt : lecture de la VT et du dossier MAIRIE (« ATTENTION LA MAIRIE REFUSE »), photos brutes limitées à 4

## VérifIzy — retours du test Camif (20/10/2026)
- [x] Recherche dans tous les dossiers GraphiDesk (accueil)
- [x] L'analyse continue hors de VérifIzy (page gardée montée dans MainLayout) + toast à la fin
- [x] Badge du menu : vérifications prêtes (a_voir) + règles proposées (admin)
- [x] Plus d'appel API après rendre_rapport (le résumé en double coûtait ~0,045 $)
- [x] Cache 1 h pour outils + consignes + règles
- [x] Règles : trou de numérotation = alerte, zoom sans numéro, pas de FAB = vérif avant FAB, raccord sur la dimension finale
- [x] Rapport compact (lignes, conformes repliés, discussion plus étroite)
- Constat : le « 1 $ » = deux analyses lancées en parallèle (navigation), pas les réponses aux questions (0,12 $)
- [x] Recherche limitée à « Mes dossiers » (les miens, non archivés), comme la page
- [x] Vérifications de test supprimées (14 + messages + coûts) le 20/10, avant la mise en service
- [x] Relance auto du cache : lun-ven 8h30-18h (Paris), après la 1re vérif du jour, 45 min sans appel, un seul poste (réservation atomique), arrêt du jour si une relance ne relit rien
- [x] Modèle choisi par l'admin (verif_parametres) dans « Coûts » ; liste des modèles via l'API, le plus récent en tête
- [ ] À vérifier : 1re ligne « Entretien du cache (auto) » dans les coûts ≈ 0,002 $ (cache_read ≈ 10 500 tokens)
- [x] Raccord : règle dédiée « dimension FINALE » + renvoi depuis « Limites machines » et « laize par matière » (Camif 2e test : l'IA s'était appuyée sur Limites machines)
- [x] Bandeau : nom du dossier cliquable → Explorateur (commande Rust verif_ouvrir_dossier) ; bouton « Vérifier un autre dossier »
- [x] Constat « Corrigé » / « Rouvrir » sans relancer d'analyse (rapport JSON : corrige, corrige_le) ; verdict « Tout est corrigé » si plus d'erreur ni de question
- [x] Coûts et statistiques remis à zéro le 20/10

## VérifIzy — niveau « Remarque » (en ligne le 20/10, v1.15.0)
- [x] App : niveau remarque (pastille, groupe du rapport, compteurs, stats à part), bouton « Tout valider » par groupe, éditeur de règles agrandi
- [x] Au push : consignes déployées, règles de gravité passées à 4 niveaux, rapport Camif reclassé
      1. déployer verif-fab (consignes 4 niveaux + enum « remarque » déjà modifiés dans index.ts)
      2. appliquer supabase/migrations/20261020023000_verif_fab_niveau_remarque.sql

## v1.16.1 — VérifIzy : PDF lourds (> 60 Mo)
- [x] Banc hors-ligne sur les fichiers réels Bagelstein (120 → 556 Mo) : mesures identiques à la méthode complète (N3C, N2A), et sur 4 PDF vectoriels City Locker / Camif (CMJN, tons directs, boîtes)
- [x] Rust : `verif_lire_plage` (lecture par morceaux) + `verif_squelette_pdf` (PDF sans données d'images ni données privées Illustrator)
- [x] JS : au-delà de 60 Mo, pdf.js lit à la demande, pdf-lib reçoit le squelette ; délai max 5 min
- [x] Test dans l'app (Y:\JORDAN\TEST_LOURD, fichier de 556 Mo) : mesuré (format, résolution, fonds aux 4 bords)
- [x] Bandeau « vérification plus longue » à la préparation + durée estimée selon le poids
- [x] Espace de couleur de chaque image (CMJN / RVB / gris / ton direct) : fausse alerte « RVB » sur un fichier tout en images CMJN ; description d'analyser_pdf précisée (edge function déployée)
- Constat : l'ancienne méthode comptait des « tracés » dans les données privées d'Illustrator (bruit) ; la nouvelle ne les lit plus.

## Rédacteur BAT 6.5.0 (dans la v1.16.1)
- [x] Panneau : adhésif « Dos blanc » → « Adhésif diffusant contrecollé » (Caroline : plexi transparent de caisson)
- [x] Nouveau produit « Bâche » (spec Jordan 21/10) : Bâche PVC occultante - Impression recto|recto/verso - dimensions - bords (ourlet, œillets avec renfort de 44 mm / sans renfort tous les 500 mm maximum, fourreaux haut/bas/côtés/périmétraux) - fixation tendeurs|serflex - quantité
- [x] Banc : 120 phrases conformes, 152 755 combinaisons sans phrase cassée, migration conforme ; BUILTIN_VERSION 6
- [x] Paquet .ccx 6.5.0 dans src-tauri/assets/indesign (14 entrées, sans antislash)
- [ ] Essai de Jordan dans InDesign

## BATizy — prototype (28/10/2026, en test, rien dans l'app)
Demande de Jordan : générer le BAT .indd à partir de la maquette, des avant/après, du devis, de la VT et du dossier mairie ; RELECTURE OBLIGATOIRE par le graphiste.
- Livrable : un .indd modifiable, PAS d'export PDF (sinon « tout cuit »). Infos manquantes en ORANGE « [À DEMANDER : …] » + notes hors page.
- Gabarit = celui du graphiste connecté (nom/mail personnalisés par le Kit) ; page de gabarit = celle du commercial du devis (ex. « M-Michael »).
- Notes FreshProcess obligatoires : les demander si absentes du dossier (accès API FP en cours chez FreshProcess).
- Test 1 (Camif Bouguenais, dossier connu) : page 1, éléments 1-3, retrait du drapeau (arrêté mairie) = conformes au BAT réel ; manquaient : refs couleur tapis (nuancier fournisseur), détails intérieurs (fixation double face, adhésif « Groupe Hexaom ») → FP.
- Script prototype : scratchpad batizy/batizy_camif.jsx (données en dur, à généraliser).
- [ ] Test 2 : dossier piège jamais vu, sans projection dans la VT.
- Test 2 (Illico Travaux, piège) : 11 p. générées vs BAT réel 12 p. Leçons :
  - questions posées DANS le logiciel avant génération (comme VérifIzy), le BAT ne garde que l'orange non répondu
  - couleur réelle de la maquette > RAL du devis (9016 blanc au devis, panneaux noirs → RAL 9005) : comparer au nuancier RAL de GraphiDesk
  - façade/mur repeint sur la mise en situation → mention « peinture non réalisée par Les Enseignistes »
  - un numéro PAR pièce (habillage comptoir : 12 numéros), et numéros aussi sur les pages de cotes/zoom
  - lettrage + flèche d'un même mur = un seul élément (« 4550 x 1209 mm ») ; ligne de devis sans élément sur la maquette (adhésif mural 16000 x 3000) = question, pas un élément
  - adhésif sur panneau laqué de couleur = « découpé à la forme », pas découpe droite
  - page « après » intérieure quand il y a un photomontage intérieur
- Test 3 (Destia Saint-Brieuc) : génération .indd en 35 s ; pages PAR ZONE (avant → après → sans déformation) validé.
  - numéros : collés au bord de l'élément (milieu du côté gauche), sans chevaucher un autre numéro/élément (détection de collision)
  - chaque « après » a son « avant » : si pas de photo avant dans FP, chercher dans les photos VT, sinon question
  - dépoli SEUL (bureau) : le BAT réel est en pose EXTÉRIEURE → question au graphiste, pas de défaut « intérieur »
  - vitrage de porte avec logo sur fond clair : BAT réel = transparent + blanc de soutien sélectif (devis disait occultant) → question
  - notes FP d'un autre dossier détectées et ignorées (contrôle client / n° de commande)
- Test 4 (Emmanuelle Haziza V2, BAT refait par Jordan) : 5 p., retouches de Jordan :
  - inscription blanche sur dépoli/vitrage = « en blanc de soutien sélectif » tout court : le blanc n'est pas une couleur imprimée, jamais « imprimé en blanc avec blanc de soutien »
  - pas de « x 2 » pour dire recto/verso (on croirait 2 caissons) : « (recto/verso) » suffit ; « x N » = nombre de pièces uniquement
  - toutes les planches de la maquette deviennent des pages (planche 2 = zoom 3D du caisson oubliée) ; cotes illisibles → page zoom
  - numéro À CÔTÉ de l'élément, jamais dessus (option « droite » quand l'élément touche le bord gauche d'un autre)
  - choix lumineux / non lumineux : partir sur la version du devis, l'alternative va en note
- Test 5 (TBES / Police Municipale, 10/11/2026, cas particulier : sous-traitance) : contexte donné par Jordan en une phrase
  (garder seulement vue de face, vue de côté et coupe du plan du sous-traitant, tout le reste à notre charte, pas de photo avant).
  Résultat : 5 p. (page 1, 2 mises en situation après, 2 pages « Plan de structure » avec numéro 1 + légende réécrite depuis
  l'encadré « Spécifications »). Fichier rempli = le BAT_TBES.indd vierge du dossier (copie d'origine gardée).
  - le gabarit déborde : le titre « sans déformation » a 4 caractères hors cadre → travailler sur parentStory, pas sur le cadre
  - titre de page à garder court (bandeau de largeur fixe) : « Plan de structure : face et côté / vue en coupe »
  - retours de Jordan (appliqués, 4 p.) :
    - référence du BAT = le numéro de commande CO (dossier FAB_CO…), jamais le PR du devis
    - commercial = celui du dossier FreshProcess (ici Antoine Jestin → page « A-Antoine ») : à lire via l'API FP (en attente)
    - plusieurs mises en situation « après » sans « avant » = UNE seule page, visuels côte à côte (deux pages feraient croire à un avant/après)
    - le plan d'un sous-traitant peut être faux : le filet tricolore est ajouré à plat comme le texte → la légende suit la réalité, pas le plan
    - pas de référence d'adhésif en question orange : on ne l'ajoute pas au BAT
    - sous-traitance : retirer la mention « Toute enseigne fournie par Les Enseignistes est livrée avec un kit d'installation »
  - durée : génération 25 s ; les 10 min = mise au point du prototype (exploration du dossier, 6 relances pour le titre du gabarit)
- Test 6 (Mr Enseignes / WellCom CO2611-5920, 10/11/2026) : 2e société, revendeur web, gabarit BAT_MR.indd (couverture + 1 page),
  seul intrant = BRIEF_FP.txt (fiche FreshProcess : produit, adresse de livraison, réf. client) + fichier client PDF 1000x3000. Script : scratchpad/mr/batizy_mr.jsx.
  Résultat : BAT_WELLCOM.indd, 6 p. (couverture, adhésif entier coté, 4 zooms), 16 s.
  - nom du fichier = BAT_<DOSSIER> (ici BAT_WELLCOM.indd), pas le nom du gabarit
  - couverture MR : cadre d'adresse CHAÎNÉ aux lignes vides → remplir parentStory ; case livraison = losange rempli de sa couleur de contour
  - visuel fourni par le client : le plus grand possible + mention « Fichier fourni par le client »
  - adhésif découpé de lecture difficile : pages « Zoom pour relecture » (bandes coupées dans les blancs pleine largeur, mesurés sur le rendu ;
    chevauchement quand aucun blanc ne traverse ; même échelle pour toutes) → l'atelier peut relire
  - cotes : valeur affichée, centrée sur la flèche, dans la police du gabarit (dupliquer le cadre de légende, pas de police posée à la main)
  - piège : scriptPreferences en mm → pointSize = "8pt" (un nombre seul = des mm)
  - validé par Jordan : réf. client du revendeur ajoutée à la référence (« CO… / Réf. client : … ») ; mention « kit d'installation »
    retirée pour un adhésif seul ; cotes = celles du fichier (L x H) même si la fiche FP les inverse ; QR/éléments fins = géré à la FAB, pas une question BAT
- Test 7 (GDS Sarzeau CO2606-5490, 18/11/2026) : 9 p. en 42 s (zone rue Paul Helleu : avant / après / maquette / zoom porte ; zone rue du Maréchal Foch : avant / après / maquette ; vue 3D).
  Devis absent du dossier (fourni par Jordan) : dans le logiciel, le récupérer via la fonction `dolibarr-devis` (comme VérifIzy).
  - le BAT suit la MAQUETTE, chaque écart avec le devis ou les notes FP passe en orange (dimensions de l'enseigne, base line en 1 ou 2 plaques, drapeau lumineux ou non, porte blanc teinté masse, mur de mots et adhésifs « double fenêtre » absents de la maquette)
  - même enseigne sur deux rues = mêmes numéros + « x 2 » ; numéros de FAB 8a / 8b repris tels quels
  - la VT peut être une maquette PROVISOIRE (tél. et horaires périmés) : on suit la maquette
  - PIÈGES InDesign : gabarit d'une ancienne version → document « converti », `doc.save()` refuse (« L'utilisateur a annulé ») → `doc.save(fichier)` ; à terme, réenregistrer le gabarit du Kit en 2027 (feu vert de Jordan)
  - PIÈGE BLOQUANT : un script lancé SANS NEVER_INTERACT a ouvert la fenêtre « Problèmes avec des liens » et figé InDesign → UN SEUL lanceur qui coupe l'interaction avant TOUT script et la rétablit dans un finally ; à l'ouverture, liens périmés mis à jour, liens manquants listés dans le rapport et en orange ; délai max côté lanceur (InDesign muet → abandon + message au graphiste)
  - légendes calées en bas de page AVANT de placer la maquette (sinon débordement sur le pied de page)
  - COMPARAISON au BAT validé (Quentin, Z:\G\GDS\SARZEAU, 7 p.) — retours de Jordan :
    - UNE ENSEIGNE = UN NUMÉRO = UNE LIGNE (logo + lettres + ligne ensemble : « PVC Blanc - Épaisseur 19 mm - Non lumineuses - Face adhésivée - Adhésif occultant sur la face des lettres - 2850x270 mm - Hauteur des lettres 110 mm - Mat - Sur entretoises ») ; une sous-ligne seulement quand le matériau change (« Panneau - Plexi transparent 3 mm - … ») sous le MÊME numéro. J'avais éclaté en 4 numéros en suivant le devis : faux.
    - même enseigne sur les deux rues = le même n°1 sur chaque page, sans « x 2 »
    - légende courte : Type - Matière - Finition - Découpe - Dimensions - Pose ; le BAT suit la maquette (drapeau « lumineux » comme la maquette, alors que le devis dit non lumineux)
    - zones claires de la vitrine sur la maquette = adhésifs dépolis NEUFS (n°5 découpe à la forme, n°6 découpe droite, 1660 x 700, pose ext., sans lamination), pas un « dépoli existant » ; un élément sans fichier de FAB reste un élément
    - cadre B2 de la vitrine = adhésif occultant 900x1200 (n°3) + porte-affiche B1 suspendu, « visuel à venir », pose intérieure (n°4)
    - vitrophanies de porte et ultra-transparent : pose EXTÉRIEURE ; 8b = dimensions de chaque pièce
    - réseau franchisé (GDS) : page « Kit horaire » (adhésif de porte seul, note bleue « FRANCHISÉ : merci de vérifier nom de l'agence, horaires, téléphone / lien URL »)
    - drapeau lumineux → mention « arrivée électrique » gardée sur la page après
    - nom du dossier : nom complet (« Générale des Services - Sarzeau ») ou court, les deux conviennent ; légendes : libres tant qu'elles respectent nos process
    - à NE PAS apprendre (erreurs du BAT réel) : page « Détails techniques » avec d'anciennes cotes (3180 x 280, caisson 500x500) ; 9a/9b sur la page kit au lieu de 8a/8b
  - DÉCISIONS de Jordan (18/11) :
    - UNE PAGE PAR ZONE (avant / après / sans déformation), confirmé
    - kit horaire : TOUJOURS une demande au client de vérifier le kit, OU de nous communiquer les infos (nom d'agence, horaires, téléphone, URL du QR) qu'on n'a parfois pas encore
    - écarts devis / maquette / notes : QUESTION POSÉE EN AMONT dans le logiciel (changement demandé par le client, appel, mail…), jamais en orange dans le BAT
    - VERSIONS DE BAT : un dossier passe par V1, V2… au fil des retours client → UI à penser « Quel dossier on gère ? » ; option « BAT suivant » / « Passer ce BAT en Vx » ; version dans le nom du fichier ; garder les X versions dans le logiciel sans archiver tout de suite, mais ne pas stocker le lourd (garder au besoin le seul plan/script qui permet de regénérer)
    - ne pas regénérer GDS Sarzeau (« trop simple ») : le prochain test se fait sur un dossier jamais vu
    - RÈGLES PAR NIVEAU : chaque graphiste ajoute des règles à ses dossiers, et des règles PAR FRANCHISE (« pour GDS je mets TOUJOURS cette mention », « je fais TOUJOURS attention à ça », « je ne mets JAMAIS cette info pour GDS »)
    - QUESTIONS DE L'IA : propres, avec une RÉPONSE PRÉ-REMPLIE (proposition + source : devis / maquette / note) pour valider en un clic
    - BAT MISTER ENSEIGNES : même outil, gabarit BAT_MR, en général plus simple (voir test 6)
  - CADRAGE validé par Jordan (18/11) :
    - règle PERSONNELLE = sur les dossiers de son auteur seulement, avec un bouton « Proposer aux autres » (chacun choisit de l'adopter) ;
      règle de FRANCHISE = tous les dossiers de cette franchise, quel que soit le graphiste
    - VérifIzy et BATizy : bases de règles SÉPARÉES ; BATizy peut LIRE les règles VérifIzy comme « remarques », sans jamais les modifier
    - apprentissage : comparer le BAT GÉNÉRÉ au BAT V1 ENVOYÉ par le graphiste (c'est là qu'il corrige l'IA) ; le passage en V2+ = demande du client,
      avec un champ « La demande du client » (pas une source de règles)
    - fin de génération, 3 boutons : « Valider le BAT tel quel » / « Demander des modifications » (le graphiste écrit, l'IA corrige) /
      « Validé mais BAT modifié manuellement » (GraphiDesk relit le BAT final du dossier, ou le PDF joint, et en tire des propositions de règles)
    - BATizy se lance au DÉPART du projet, après maquette à plat + montage : JAMAIS de FAB disponible → ne jamais s'appuyer dessus
    - notes FreshProcess : API demandée depuis 1 mois sans retour → copier-coller OBLIGATOIRE, ou bouton « Aucune note FP »
    - périmètre : BAT CLIENT seulement pour l'instant (BAT mairie, BAT provisoire : plus tard)
    - InDesign 2027 obligatoire sur tous les postes → gabarit BAT du Kit à réenregistrer en 2027
  - Test 8 (Centre Services Beauvais CO2607-5511, 18/11) : questions + pré-réponses AVANT génération (format du logiciel), plan séparé
    du moteur (donnees.js = le « contrat » que l'IA produira). 7 p. Retours Jordan : « rien à redire c'est top », 2 numéros mal placés.
    Comparaison au BAT réel (Z:\C\CENTRE SERVICES\BEAUVAIS, 5 p., 28/08) :
    - numéros dans l'ordre de LECTURE de la façade (gauche → droite : drapeau 1, bandeau 2, porte 3, vitrine 4, interpompier 5) ; moi j'avais mis le bandeau en 1
    - bandeau CS = « Caisson - Simple-face - 4480 x 660 mm - En plusieurs parties - Épaisseur 40 mm - Non lumineux - Laqué RAL 7016 - Mat + Lettres reliefs … » (épaisseur 40 mm tirée de la fiche franchiseur, que j'avais ratée)
    - un seul page « détails » (lettres + drapeau + panneau ensemble), pas 3
    - kit de la porte : zoom à côté de la maquette + « Attente information mail + numéro de téléphone » en bleu quand la maquette porte des 00 00…
    - réponses de cadrage : mairie JAMAIS connue en V1 (on suit la maquette) ; CS : horaires sur le QR code, jamais imprimés ; jamais d'adresse au BAT ;
      pas de mention de dépose (page 1 le couvre) ; « succursale » → la mention « Entreprise indépendante & franchisée » de la maquette est un exemple à corriger
      dans la MAQUETTE (BATizy doit alerter le graphiste AVANT de générer, il ne retouche pas l'image)
  - Test 9 (Meilleurtaux Vichy CO2610-5843, 18/11) — réponses de Jordan devenues règles :
    - 95 % des dossiers = « AVANT VISITE TECHNIQUE » : case « Dimensions provisoires » cochée en page 1 ET, sous les légendes,
      « Toutes les dimensions sont provisoires en attente de la visite technique »
    - ce qui est écrit dans les notes FP a été validé avec le client (Caroline fait le point) → la note l'emporte
    - charte technique présente dans la maquette (fiche du drapeau) → on part dessus
    - vitrophanie / adhésif vitrine : pose EXTÉRIEURE par défaut (l'intérieur coûte plus cher), sauf mention contraire
    - élément du devis sans visuel sur la maquette → retiré du BAT
    - dépose au devis : peut être indiquée ; on ne garantit pas l'état de la façade sous l'ancienne enseigne (déjà en page 1)
    Comparaison au BAT réel (Caroline, Z:\M\MEILLEURTAUX\VICHY, 10/11, 6 p.) :
    - texte/logo BLANC sur vitrine = « Adhésif - Teinté masse blanc - Mat - Découpe à la forme » (pas un occultant imprimé) ; idem kit horaires
    - vitrophanie : UN NUMÉRO PAR VITRE (5 à 10), « (en attente de dimension) » quand la VT manque — pas une ligne globale en mètres linéaires
    - dimension provisoire indiquée DANS la légende (« 2056 x 200 mm (dimension provisoire) »), en plus de la case page 1
    - drapeau LUMINEUX (devis) : la note « on avait fait un similaire (en non lumineux) » désignait le dossier de RÉFÉRENCE technique, pas la version
      → j'ai mal interprété ; une note qui cite un autre dossier = référence, pas décision
    - tranches des lettres RAL 9011 (repris du devis concurrent) ; « Éclairage face avant », « Boîtiers 30 mm », « Sur lisses RAL 9011 »
    - kit : « En attente des infos horaires, tel, QR code » en bleu + ZOOM du kit en vignette sur la page « sans déformation »
    - numéros : enseigne principale en 1, drapeau 2, puis adhésifs (l'ordre de lecture strict n'est pas une règle absolue)
    - pages « Zoom » (une par élément technique) + mention colle renforcée en extérieur (décollement non garanti) sous la fiche du drapeau
    - RETOURS DE JORDAN sur mon BAT Vichy (ne rien corriger, à appliquer au prochain) :
      - j'ai OUBLIÉ LE ZOOM DU KIT HORAIRES : tout kit horaires / kit porte a sa vignette « Zoom kit horaires » sur la page sans déformation
      - fiches techniques (drapeau, enseigne) TROP PETITES : j'en avais mis deux côte à côte sur une page → illisible.
        Règle : UNE page « Zoom » PAR fiche technique, la fiche à la plus grande taille possible ; jamais deux fiches réduites sur la même page
        si leur texte devient illisible (vérifier la taille du plus petit texte une fois placé). La page « détails » unique de Beauvais
        n'est valable que si tout reste lisible.
      - mesures sur le BAT de Caroline (PDF) : légendes 12 pt ; page Zoom enseigne = cotes à ~10 pt ; page Zoom drapeau = textes de la fiche
        à 6,6–7,8 pt (le minimum acceptable) ; pages Zoom SANS légende (titre « ZOOM ») ; vignette du kit en haut à droite de la page
        sans déformation avec le titre « ZOOM KIT HORAIRES ». → seuil à contrôler après placement : plus petit texte de la fiche ≥ 6,5 pt.
  - PLANTAGES InDesign 2027 (18/11, 5 fois) — CAUSE TROUVÉE : `Link.update()` sur le TEXTE LIÉ du nom de dossier (page 1 → en-tête) plante dans
    « GENERIC PAGE ITEM.RPLN » (0xc0000005, journal Windows). Solution : couper le lien (`unlink`) à la création et écrire l'en-tête soi-même ; ne JAMAIS update() un texte lié.
  - ARCHITECTURE ANTI-PLANTAGE (superviseur.ps1 + sentinelle.ps1 + moteur.jsx, scratchpad beauvais) — à reprendre telle quelle dans GraphiDesk :
    - génération en ÉTAPES courtes (créer / une page / finir), chaque étape = un DoScript qui enregistre à la fin dans un fichier « _encours » renommé à la fin
    - journal ligne à ligne (dernière ligne = étape fautive) ; sentinelle = processus séparé qui ferme InDesign + « Adobe Crash Processor » (le rapport d'erreur qui garde
      InDesign figé) dès qu'il apparaît, ou si le journal se tait 90 s ; le DoScript bloqué échoue alors et l'étape est refaite
    - après plantage : document récupéré fermé sans enregistrer, verrou .idlk supprimé ; 2e plantage sur une page → mode dégradé (« visuel à placer à la main ») ; 4 relances max
    - jamais si InDesign a un document à quelqu'un d'autre (sauf « Sans titre-N » vierge qu'InDesign ouvre seul au lancement par COM)
    - la VT sert à voir si elle est REMPLIE (cotes, photos, réponses) ; sa page « Projection projet client » (légendes du graphiste) n'est
      JAMAIS une source pour le BAT (test 8 Beauvais : je l'avais lue avant la consigne, déclaré à Jordan)
- Architecture visée : l'IA produit le PLAN (éléments, légendes, positions, questions) ; le script, testé sur un banc de vrais dossiers, le met en page.
  Apprentissage comme VérifIzy : à la validation, comparer la proposition BATizy au BAT final du graphiste → propositions de règles → Jordan valide. Une seule base de règles (la « bible ») pour VérifIzy et BATizy.

## v1.16.4 — VérifIzy lit les mails .eml (05/11/2026)
Demande de Jordan (test Camif Nantes Nord : « Mails mairie (.eml) illisibles ») : lire les mails automatiquement, sans rien cocher.
- [x] `src/lib/verifFab/mail.ts` : lecture MIME sans dépendance (en-têtes RFC 2047, base64 / quoted-printable / 8 bits, charsets, multipart, mail transféré, noms RFC 2231) ; liens et images de signature retirés du texte
- [x] Outil `lire_mail` : mail seul (texte + liste numérotée des pièces jointes), puis `pieces = [n]` pour ouvrir un PDF ou une image jointe à la demande
- [x] Préparation : les .eml sont des annexes COCHÉES d'office (mairie ou autre)
- [x] Prompt : mails = réponse mairie, accord client, consigne commerciale (vérifiés comme le devis)
- [x] Banc hors ligne sur les 2 vrais mails Camif (accents, fil de réponses, PNG décodés intacts) + mail synthétique (latin-1 QP, HTML, PDF joint au nom accentué)
- [ ] Déployer verif-fab (embarque aussi le prompt figé par vérification, correctif du 400 de Quentin) + release 1.16.4
- [ ] Re-test Camif Nantes Nord par Jordan
- Non traité : .msg d'Outlook (format binaire) — aucun trouvé pour l'instant

## Rédacteur BAT 6.7.0 (dans la v1.16.4) — film solaire (feedback Caroline 03/11/2026)
- [x] Adhésif : matière « Film solaire » (sans lamination d'office, pose intérieure ou extérieure, aucune mention spéciale — décision Jordan : rester simple, pas de types/teintes pour l'instant)
- [x] BUILTIN_VERSION 8, manifest 6.7.0 ; banc : 128 phrases conformes, 155 267 combinaisons sans phrase cassée, migration conforme
- [x] Paquet .ccx 6.7.0 dans src-tauri/assets/indesign (14 entrées, même structure)
- [ ] Essai de Jordan dans InDesign

## Fonds perdus intelligents — relance (10/11/2026, à la demande de Jordan) : banc d'essai hors Illustrator
Chantier abandonné le 22/07/2026 (4 itérations ratées en ExtendScript), relancé par Jordan avec une exigence : PROUVER sur fichiers réels avant de dire « faisable ».
Besoin : l'outil Adhésif décale chaque objet de 5 mm sans regarder autour → (1) le débord d'une couleur déborde sur la pièce voisine ou sur son débord,
(2) la couleur change le long d'un même trait de coupe (blanc qui arrive à la coupe) mais le débord reste d'une seule couleur.
Règle retenue : dans la chute, à moins de 5 mm d'une pièce, la couleur est celle du point le plus proche juste sous le trait de coupe ;
deux pièces proches se partagent l'espace par moitié ; on n'ajoute QUE des correctifs sur le calque FondPerdu (jamais toucher CutContour ni Artwork).
- [x] Environnement de test : `Y:\JORDAN\TEST\FP_INTELLIGENT\` (source = copies des FAB, validation, resultats, banc = code). Rien n'est modifié sur Z:.
- [x] Banc : `extraire.py` (PDF de FAB → géométrie, calques FondPerdu/Artwork/CutContour, dégradés) → `moteur.js` (Node + clipper-lib) → `rendu.py` (4 vues : outil actuel / main / moteur / correctifs)
- [x] Moteur : pièces = zones fermées par la coupe et couvertes par le visuel ; couleurs lues sous la coupe (éclats < 0,6 mm ignorés) ; trait de coupe découpé
      en tronçons par couleur, extrudés perpendiculairement (extrémités droites, tangente commune aux deux voisins) ; recouvrements départagés au plus proche ;
      correctifs = carte correcte − débord actuel, dépassement 0,3 mm (pas de liseré), tracés fermés, pointes conservées
- [x] Fichiers de mise au point : Camif Obernai (biseaux maison/carré), Centre Services Rambouillet (pointes bleues), Viva Chambéry (blanc prolongé)
- [x] Fichiers jamais vus : Temporis Parentis (chevauchement noir/rouge), Destia Saint-Brieuc (piège du puzzle), Bonaparte Rennes (dégradé : aucun faux correctif),
      Viva Sète N4/N5/N7, Camif Cholet N1/N6 → 0 échec ; Viva Sète N2 (coupe à 2,5 mm du visuel) → doute signalé, rien modifié
- [x] Angles (défauts vus par Jordan à très fort zoom) : chaque frontière est accrochée au point exact — sommet de l'angle du bord des pièces
      (bissectrice exacte) ou croisement visuel/coupe ; distances mesurées sur le vrai tracé ; lissage limité aux zones où deux pièces se font face
- [x] Moteur unique : `src/lib/fabrik/fondPerdu/moteur.ts` (l'application) — le banc `banc.mjs` l'importe tel quel (Node 24 lit le .ts)
- [x] Indépendance vis-à-vis de l'état du CutContour : après l'outil, le calque contient le contour brut de chaque objet (fusion = effet finalisé
      par le graphiste) → pièces collées soudées en blocs (sinon 1 152 contours sur le QR code de Camif, 44 s et de faux doutes ; maintenant 8 s)
- [x] Intégration dans l'outil Adhésif (10/11/2026, LOCAL, non poussé, pas de bump de version tant que ce n'est pas validé) :
      - `full_automation.jsx` : inchangé sauf la fin — avec `fpIntelligent`, écrit `graphidesk_adhesif_fin.json` au lieu d'afficher le message
      - `fp_intelligent.jsx` (nouveau) : étape « export » (relevé Artwork / CutContour / FondPerdu → `graphidesk_fp_geometrie.json`),
        étape « dessin » (groupe « Correctifs FP (GraphiDesk) » en haut du calque FondPerdu, tracés fermés, couleur empruntée à l'objet d'origine,
        calque non imprimable « FP a verifier (a supprimer) » pour les doutes, message de fin)
      - `src/lib/fabrik/fondPerdu/` : `moteur.ts`, `illustrator.ts` (Bézier → polygones, mm ↔ points, masques, contours), `orchestration.ts`
      - `AdhesifForm.tsx` : option « Fonds perdus intelligents (test) », cochée par défaut, mémorisée ; décochée = outil d'origine strictement
      - `FabRik.tsx` : enchaînement + suivi par toast ; dépendance `clipper-lib` ajoutée
- [x] Sauvegarde avant intégration : tag git local `sauvegarde/adhesif-avant-fp-intelligent` + copies dans `Y:\JORDAN\TEST\FP_INTELLIGENT\backup_outil_adhesif_2026-11-10\` (LISEZ-MOI)
- [x] Essais dans Illustrator sur copies (scripts dans `banc\essai_illustrator_scripts`) : design seul → vraie automatisation → relevé → calcul → pose,
      sur Camif (8 correctifs, 8 s), Viva (10, 1 s), Destia (25, 17 s) ; résultats `.ai` et captures dans `essai_illustrator\`
- [x] 1er test réel de Jordan (10/11 après-midi) : ça marche de bout en bout, mais (a) 2 confirmations Illustrator en plus à l'étape des fonds perdus,
      (b) défauts aux angles sur tout sauf Camif, (c) c'est long, sans aucun retour → corrigé ci-dessous
- [x] Angles (défauts du test réel, reproduits hors ligne à partir des VRAIS relevés Illustrator `reel_*.json`) : micro-trou de la soudure pris pour un
      angle, bissectrice instable aux angles fermés, partage approché dans l'angle → demi-disques aux sommets (bissectrice exacte sur toute la largeur),
      nettoyage `sansAiguilles` (pointes des rencontres rendues), lissage sur la LIGNE de partage et non sur les surfaces
- [x] Tout automatique : UN SEUL lancement de script. `full_automation.jsx` enchaîne lui-même sur `fp_intelligent.jsx` (étape « tout », lu à côté de lui
      puis `eval`) → plus de 2e/3e confirmation d'Illustrator. Dialogue par fichiers du dossier temp, avec jeton de lancement :
      `graphidesk_adhesif_fin.json` → `graphidesk_fp_geometrie.json` → (`graphidesk_fp_progression.json`) → `graphidesk_fp_correctifs.json` → `graphidesk_fp_fin.json`.
      GraphiDesk muet 2 min → Illustrator termine seul (fonds perdus de l'outil habituel, message explicite)
- [x] Barre de progression dans Illustrator (palette ScriptUI) sur TOUTES les étapes : ouverte par `full_automation.jsx` (option FP seulement), confiée à
      `fp_intelligent.jsx` ; % réel pendant le relevé (tracés lus / tracés du document) et pendant le calcul (avancement envoyé par GraphiDesk)
- [x] Vitesse du calcul : 28 s → 2,5 s (Viva Sète N7), 21 s → 2,2 s (Destia), tous les fichiers ≤ 3 s, résultat équivalent (écart = bruit du lissage).
      Partage « au plus proche » ADAPTATIF (on n'affine un intervalle de distances que si deux couleurs s'y disputent du terrain) + tronçons allégés
      avant décalage + réunions faites en une fois. Calcul dans un Web Worker (`calcul.worker.ts`) : l'interface ne fige plus, repli sur place si indisponible
- [x] Preuves SANS Illustrator (Jordan : « ne lance pas toi de script ») : `essai/a_blanc.mjs` exécute les VRAIS .jsx dans un faux Illustrator reconstruit
      depuis un relevé réel (enchaînement, relevé identique à l'original, jeton, fichier partiel, GraphiDesk muet, erreur de calcul, barre croissante 0→1,
      une seule palette fermée avant le message, tracés fermés) ; `verif_es3.mjs` (syntaxe ES3 stricte, acorn) ; worker testé dans le serveur Vite local ;
      `vite build` produit bien `assets/calcul.worker-*.js`
- [ ] **RELEVÉ LENT ET QUI S'ALOURDIT — cause trouvée, correctif à faire** : Illustrator garde en mémoire, pour toute la session, un tableau par
      coordonnée lue (`anchor`, `leftDirection`, `rightDirection`, `geometricBounds` : `$.summary()` → 664 000 Array après une journée d'essais, jamais
      libérés, même document fermé, même après `$.gc()`), et chaque NOUVELLE lecture coûte un temps proportionnel à ce stock (0,6 ms à 664 000).
      Relevé Camif (78 000 lectures) : ~3 s dans un Illustrator frais, puis +5 s à chaque utilisation de la session (7 s, 17 s… 60 s mesurés).
      Correctif visé : ne plus lire les points un par un — `doc.exportFile(SVG)` (essai : 1,1 Mo écrit en < 1 s, calques = `<g id>`, 7 décimales),
      lecture du SVG dans GraphiDesk, couleurs exactes prises sur l'objet d'origine (lectures numériques `left/top/width/height`, sans tableau),
      repli sur le relevé actuel si le SVG ne colle pas. ⚠ l'export SVG a laissé une boîte de dialogue ouverte chez Jordan (pas de `DONTDISPLAYALERTS`
      dans l'essai) → à encadrer. À valider par les tests de Jordan (je ne lance plus de script dans son Illustrator)
- [ ] Reste aux angles : quand deux débords se croisent dans la chute (pas sur le trait de coupe), la pointe du correctif est rabotée de ~0,35 mm
      (ex. Viva Sète N7, bout de la frontière vert/orange, à 5 mm de la coupe). Essai « rendre le triangle de chaque sommet franc » : trop de retouches
      ailleurs (20 mm² sur Destia) → annulé. Piste : ouvertures de rayon décroissant, acceptées de proche en proche
- [x] 2e test réel de Jordan (10/11, 15 h 07) : ÉCHEC — Illustrator figé 2 minutes (« Ne répond pas »), puis « GraphiDesk ne répond pas », aucun correctif.
      Cause (horodatage des fichiers d'échange : relevé écrit à 15:07:51, réponse de GraphiDesk à 15:10:02, soit juste après la fin du script) :
      `Illustrator.exe -run` ne rend la main au lanceur qu'une fois le script TERMINÉ ; GraphiDesk attendait ce retour avant de dialoguer, le script
      attendait GraphiDesk → les deux s'attendaient. Mon essai de bout en bout passait par COM + un programme à part : il ne couvrait pas ce point.
- [x] Correction : le lancement n'est plus attendu (`deroulement.ts`, sans rien de propre à Tauri ; `orchestration.ts` = branchement). Signe de vie
      immédiat puis battement chaque seconde ; Illustrator abandonne après 30 s de silence (au lieu de 2 min) ; calcul borné à 3 min ; barre jamais en arrière.
- [x] Preuve : `essai/protocole.mjs` — vrai déroulement + vrais .jsx (faux Illustrator sur un fil bloquant) + lanceur qui ne rend la main qu'à la fin.
      Sur le relevé du test raté de Jordan : ancienne façon → même échec ; nouvelle → 18 correctifs en 3 s ; calcul de 40 s → Illustrator patiente ;
      GraphiDesk disparu → abandon en 32 s. Idem Camif (8) et Destia (31).
- [ ] 3e TEST RÉEL PAR JORDAN : une seule confirmation ? barre visible sur toutes les étapes ? correctifs posés ? angles ?
      (« Ne répond pas » peut encore s'afficher quelques secondes si on clique dans Illustrator pendant le script : Windows l'écrit dès qu'une
      application est occupée plus de 5 s — relevé + calcul + pose. Le supprimer vraiment = rendre la main entre le relevé et la pose, donc 2 lancements.)
- [ ] Règle à trancher par Jordan : pièce blanche à 5–10 mm d'une couleur (Destia, femme/maison) → moitié/moitié (actuel) ou laisser les 5 mm ?
- [ ] Dégradé : hors V1 (accord Jordan) — un dégradé garde sa zone, n'a pas de correctif, et un doute est signalé s'il en faudrait un
- [ ] Si validé : bump de version (3 fichiers), message de commit à faire valider, Kit du graphiste si un script/gabarit change


## Lettres rétroéclairées sur entretoises — process V2 « rainure LED » (demande de Léa, 12/11/2026)
Nouvel outil FabRik « Lettre rétroéclairée sur entretoises », À CÔTÉ de « Lettres Relief » (inchangé).
Règles (Jordan, 13/11) : rainure en BORD de lettre (bordure 6 mm, 10 mm de large, jamais < 6 mm, sinon calque « A verifier ») ;
liaison automatique contour ↔ intérieurs (O, A…) ; pas de passage entre lettres ; couleurs pour nous seulement : rose = découpe,
vert = rainure, bleu = entretoises (la profondeur est réglée par l'opérateur) ; entretoises CENTRÉES dans la matière restante
entre les rainures (invisibles), jamais dans le vide ; PDP = fichier à part, vue de face, noir et blanc, `PDP_PAPIER_<CLIENT>_N<n>`, généré par l'outil.
- [x] Copies de test : `Y:\JORDAN\TEST\LETTRES_RETRO\source\` (Maison Peppino N1/N2, YesAgain cœur/coche, Centre Services Quimper N2/N3)
- [x] Moteur `src/lib/fabrik/retro/moteur.ts` (clipper-lib, hors Illustrator) + banc `Y:\JORDAN\TEST\LETTRES_RETRO\banc\` (extraire.py, banc.mjs, rendu.py)
      Peppino N1 : 14 pièces, 7 liaisons, 58 entretoises, 0 doute, 0,8 s. Cœur YesAgain : 0 doute.
- [x] Contrainte (Jordan, 13/11) : UN fichier = UN process. Jamais d'entretoises encastrées (ancien process) mélangées à des
      entretoises posées sur la matière pleine : elles ne seraient pas à la même hauteur. → pas de repli « évidement complet » par
      lettre ; le moteur pose TOUTES les entretoises sur la matière pleine (jamais sur la rainure : en bout de jambage, la rainure
      s'arrête 1 mm avant l'entretoise).
- [ ] Petites lettres (Quimper, jambage ~25 mm) : 6 + 10 + 10 + 6 > 25 → la rainure prend tout le milieu, plus de place pour l'entretoise,
      bouts fins non éclairés → RÈGLE À DEMANDER À LÉA
- [ ] Ornements (rameau Peppino N2) : tiges trop fines, rainures non reliées → signalé « A verifier » (normal ?)
- [x] v1.18.0 (17/11, BÊTA, pour tester en direct avec Léa) : carte « Lettres rétroéclairées » (badge Bêta), réglages modifiables
      (bordure, rainure, rainure mini, Ø, couverture, garde + avancés), alerte « hors standard » si bordure ≠ 6 ou rainure hors 6–10,
      réglages mémorisés par poste. Script `retro_entretoises.jsx`, même dialogue par fichiers que les fonds perdus.
      1. Placer : découpe (sélection > calque DECOUPE > tout) en rose, rainure ENTIÈRE en vert, entretoises en cercles bleus LIBRES
         (Jordan : « s'il me pathfinde mes entretoises je ne pourrai plus les déplacer »).
      2. Finaliser : relit les entretoises déplacées ; rainure écourtée 1 mm avant une entretoise qui la touche ; bloquants seulement
         (hors lettre, coupe la rainure en deux, pièce sans entretoise) ; PDP à partir des entretoises DU FICHIER retouché
         (noir, croix de perçage, option miroir, enregistré en PDF à côté). Rainure entière gardée sur un calque caché → re-finalisable.
      Preuves hors ligne : banc deux_etapes.mjs (6 fichiers, mêmes résultats qu'avant) + protocole_retro.mjs (dialogue complet).
      PAS testé dans Illustrator (règle : c'est Jordan qui teste).
- [x] Rainure ADAPTATIVE (idée de Jordan, 17/11) : deux bandes de 10 mm en bord là où il y a la place pour deux rainures + une
      entretoise ; sinon UNE rainure centrée, largeur = place entre bordures (≤ 10), qui s'affine jusqu'à 1 mm (câble) ; trait plus
      fin que 2 × bordure + 1 : la rainure continue au milieu en réduisant la bordure jusqu'à 2 mm (barre du e, épaule du n),
      raccordée par ses deux bouts ; zones < 6 mm surlignées en jaune (calque non imprimable). Lissage (fermeture + ouverture 1,5 mm).
      Mesures Quimper N2 : barre du t 14,0 mm, barre du e 11,4, bas du e 15,6, haut du e 14,2, bras du r 17,8 → avec bordure 6,
      rainure de 2 à 6 mm : les lettres sont réellement fines. Exemples vectoriels : Y:\JORDAN\TEST\LETTRES_RETRO\exemples\adaptatif\
      Guide des fraises (atelier) : gravure PVC 19 = fraise 6 ou 10 → rainure < 6 mm = fraise plus fine, À VALIDER avec Léa.
- [ ] Test réel par Jordan (réunion Léa 17/11 15h) → retours
- [x] v1.18.1 (17/11, retours du 1er test de Jordan) : « Illegal Argument » dans Illustrator sur Peppino (Placer arrêté en plein
      dessin : ni rainure sur m / n / point du i, ni entretoises) et sur Centre Services (Finaliser : ancienne rainure effacée puis
      dessin en échec → rainure perdue). Cause exacte non reproduite hors Illustrator (tracés valides au banc).
      → dessin forme par forme protégé (d'un bloc, sinon point par point, sinon allégé), anomalies listées dans le message de fin ;
        Finaliser dessine la nouvelle rainure à part et ne remplace l'ancienne qu'en cas de succès ; erreur avec n° de ligne ;
        tracés allégés (≤ 0,01 mm, Peppino 4466 → 421 points max) ; tracé « ouvert » à moins de 2 mm de se fermer = fermé ;
        prérequis « Pathfinder › Réunion » dans l'écran.
- [ ] Récupérer de Jordan %TEMP%\graphidesk_retro_geometrie.json + graphidesk_retro_resultat.json si l'erreur revient
- [x] v1.18.2 (17/11, 2e test de Jordan) : après « Finaliser » la rainure était en facettes (~15 mm) : c'était la roue de secours
      de la v1.18.1 (un point sur deux, jusqu'à 4 fois) quand Illustrator refuse setEntirePath → remplacée par un dessin point
      par point qui n'écarte QUE les points refusés, avec leurs coordonnées dans le message (pour enfin trouver la cause).
      Finaliser nettoie le fichier pour la CNC (elle lit même les calques cachés) : restent Découpe / Rainure LED / Entretoises,
      calques vides supprimés ; la rainure entière est mémorisée hors du document (Folder.userData/GraphiDesk/retro/), effacée
      au prochain « Placer » → on peut toujours re-déplacer et re-finaliser.
- [x] v1.18.2 (suite, 17/11) — placement des entretoises refait d'après le replacement à la main de Jordan (Centre Services) :
      grandes surfaces = le long de la rainure côté intérieur, tous les 30 cm (réglable), rien au milieu sauf surface > 50 cm
      (réglable) ; lettres fines = 2 entretoises sur l'AXE de la lettre (centrées, moins visibles), bouts de trait en priorité,
      écartées en largeur + hauteur et équilibrées autour du centre (c, e : un bout + côté gauche) ; JAMAIS de morceau de rainure
      isolé : au bout (rainure raccourcie, pointe supprimée) ou décalée sur le côté (passage ≥ câble), point du i décalé pour
      garder de la lumière. Test « coupe » rendu monotone (cercle élargi de la largeur du câble) : Placer et Finaliser
      d'accord sur les 6 fichiers (protocole_retro.mjs, chemin points Illustrator), 0 bloquant hors rameau Peppino N2.
- [ ] Mesurer l'écart auto / main par lettre sur le fichier placé à la main par Jordan (à demander)
- [x] v1.18.4 (17/11, prête, non poussée) — règles générales du placement, d'après le placement main de Jordan (Services,
      relevé sur sa capture : banc/main_jordan.py) et celui de l'atelier sur le cœur YesAgain (PDP papier) :
      lettres fines = squelette affiné (Zhang-Suen) + ébranchage des fourches/branches d'angle (seuil 1,7 × demi-épaisseur),
      un par PIED (bout de trait du bas) + un d'ÉQUILIBRE (meilleur appui : longueur − écart au centre) ; jamais de boucle
      ouverte ni de rainure coupée (test monotone, Placer = Finaliser) ; grandes surfaces = ANGLES de la forme d'abord
      (contour extérieur, > 35°), puis compléments ≤ 30 cm. Mesure Services : 15/17 à ≤ 4,4 mm de la main.
- [x] 17/11 : v1.18.4 validée en réunion avec Léa.
- [ ] Test sur le PC de Léa : récupère-t-elle le « reste de la FAB » (l'atelier place lui-même les entretoises selon ses besoins) ? Puis évolutions.

## BATizy — interface (18/11/2026, LOCAL, rien de poussé)
Demande de Jordan : espace « Automatisation » entre Gestion de projet et Mes outils (VérifIzy + BATizy ; FabRik reste dans Mes outils),
BATizy de la même famille que VérifIzy mais d'une autre couleur (ne pas confondre), parcours utilisateur exemplaire. Jordan juge la DA sur captures.
- [x] Sidebar : groupe « Automatisation » (VérifIzy, BATizy « Bêta ») ; VérifIzy retiré de « Mes outils » ; groupe ouvert par défaut
- [x] Route /batizy (admin seulement tant que c'est en test)
- [x] Thème BATizy = thème VérifIzy + accent sarcelle ; logo losange + page de BAT
- [x] Écrans (données de démo des tests, pas d'IA) : accueil « Quel dossier on gère ? » → préparation (sources, notes FP obligatoires ou « Aucune note FP ») →
      lecture → questions (réponses pré-remplies + source, éléments numérotés, alerte « maquette à corriger ») → génération (étapes + relances) →
      résultat (aperçu, Ouvrir dans InDesign, 3 boutons de validation) → versions (V1, V2…, « La demande du client », « Passer en V2 »)
- [x] Vérif : build TypeScript (tsc OK) ; interface validée par Jordan pour la bêta (18/11), « reste à voir si tout fonctionne »
- [x] Supabase (18/11, accord de Jordan) : tables batizy_bat / batizy_usage / batizy_regles (+ 13 règles de départ), fonction `batizy`
      (secret ANTHROPIC_API_KEY_BATIZY, clé dédiée « graphidesk-batizy ») — migration 20261118000000_batizy.sql appliquée par `supabase db query --remote --yes`
      (les migrations ne sont PAS suivies côté distant : jamais de `db push`)
- [x] GraphiDesk local : src-tauri/src/batizy.rs (batizy_generer / batizy_suivi / batizy_ouvrir), assets/batizy (superviseur, sentinelle,
      fenêtres, moteur ; -NbPages, coordonnées en %), src/lib/batizy/moteur.ts (boucle d'outils VérifIzy + PSD via ag-psd, devis Dolibarr,
      plan → donnees.js), page BATizy branchée (dossier → sources → lecture IA → questions → plan → InDesign → validation → versions),
      espace admin (stats + validation des règles). tsc + cargo check OK ; chaîne InDesign testée sur un plan au format IA (Vichy, 5 p., 0 relance)
- [x] Retours de Jordan (18/11) : « Mes dossiers en cours » sur l'accueil (mêmes chemins mémorisés que VérifIzy) + Parcourir ;
      PSD lourds : aperçu lu par Rust dans l'image fusionnée du PSD/PSB, d'un seul bloc (97 Mo → 5 s ; ligne à ligne sur le serveur = 44 s) ;
      nom du BAT comme un graphiste (BAT_<DOSSIER>_<CO>.indd, _V2…), sans « BATIZY » ; JAMAIS d'écrasement (nom libre _2, _3 + arrêt du
      superviseur si le fichier apparaît) ; nettoyage des verrous .idlk limité au fichier « _encours » de BATizy (jamais celui d'un collègue)
- [x] 1er test réel de Jordan (Vichy, 18/11) → corrections :
      BLOCAGE « Invalid signature in thinking block … tools list differs » : la liste d'outils doit être IDENTIQUE à chaque appel d'une
      conversation (la réflexion est liée aux outils) → tous les outils finaux toujours envoyés ; repli sans réflexion si 400 « signature » ;
      FabRik dans « Automatisation » ; case « Pas de VT sur ce dossier » ; chaque tâche horodatée (+ « L'IA analyse… » entre deux lectures)
      et chronologie gardée en base (batizy_bat.conversation) pour savoir où passe le temps ; alertes tranchées une par une ;
      texte libre sous chaque question ; question = titre + résumé d'une phrase + « Dans le détail » ; 5 questions au plus ;
      nom du dossier = « CLIENT - VILLE » (ou nom GraphiDesk), plus « BATIZY - … »
- [x] 2e test (Vichy) : mise en page arrêtée « code 1 » → Tauri donne le dossier des ressources en « \?\C:\… » et PowerShell n'en tire pas
      le dossier du script (Join-Path null) → préfixe retiré côté Rust + $PSScriptRoot ; « Relancer la mise en page » sans rappeler l'IA
      (aussi en rouvrant un BAT dont le plan est fait) ; chargement visible pendant le parcours du dossier ; « Ce que je vais mettre dans
      le BAT » suit les choix (chaque option donne les légendes qu'elle change)
- [x] Travail en ARRIÈRE-PLAN comme VérifIzy : BATizy reste monté (MainLayout) ; un seul travail à la fois (lecture, plan, mise en
      page, apprentissage) ; retour à l'accueil ou ailleurs dans GraphiDesk à tout moment, notification quand c'est prêt, bouton du
      travail en cours dans l'en-tête ; conversation perdue (redémarrage) → plan refait en repartant du dossier + questions/réponses ;
      archiver / supprimer un BAT (toutes ses versions, jamais les fichiers du serveur), « Voir les archivés » (colonne archive ajoutée)
- [x] 3e test (Vichy) : BAT GÉNÉRÉ à 14h05 mais affiché « arrêtée (code 0) » → compte rendu PowerShell écrit dans la page de code
      de la console (« TERMINÉ » illisible) → [Console]::OutputEncoding UTF-8 dans le superviseur + détection tolérante ; un « Relancer »
      avait lancé un doublon _2 (arrêté, nettoyé). « Mes règles » pour tous : « Juste pour moi » (active de suite, ses dossiers) ou
      « Pour tout le monde » (proposée, validée par Jordan), tous les dossiers ou une franchise ; gabarit : bouton Parcourir
- [x] Comparaison BAT BATizy Vichy / BAT de Caroline (18/11) → consignes IA : AUCUN maximum de questions (toutes celles qui changent le
      BAT, jamais deviner) ; un numéro par vitre ; pages Zoom SANS légende, numéro à côté de l'objet (jamais sur une cote) ; zoom d'un
      élément de façade = zone de la MAQUETTE (le fichier source du kit est blanc sur transparent : invisible) ; légendes courtes, pas de
      « (dimension provisoire) » par ligne (mention unique ; une enseigne dessinée par nous garde ses cotes) ; page 1 : retrait/livraison
      seulement si le devis le dit ; commercial lu dès la lecture. Moteur : zooms sans légende, maquette jusqu'à 188 mm de haut, tri
      naturel des numéros, aperçus JPEG de chaque page (vignettes réelles). UI : surbrillance / appui visibles partout, « Ouverture… »,
      bandeau « BAT validé ».
- [ ] Test réel par Jordan sur le PC (lecture IA de bout en bout, coût réel par BAT)
- [ ] (était) Brancher le vrai moteur : plan produit par l'IA (format donnees.js) → superviseur InDesign par étapes (Rust/PowerShell, voir architecture anti-plantage)
- [ ] Espace admin BATizy (comme VérifIzy) : STATISTIQUES pour Jordan (BAT générés, validés tels quels / modifiés / corrigés, temps gagné, relances InDesign),
      VALIDATION des règles proposées (retouches des graphistes, règles perso « Proposer aux autres », règles de franchise), historique
- [ ] Règles par niveau (perso / franchise / générales) + questions pré-remplies à partir des règles
- [ ] Versions en base (V1, V2…, « La demande du client »), sans stocker le lourd (plan + script seulement)

### BATizy — retours du 18/11 soir
- [x] Coût : la conversation n'était PAS mise en cache (seul le système l'était) → ~35 k tokens refacturés plein tarif à chaque outil (1,40 $/BAT). Repère de cache sur le dernier bloc de chaque tour (`avecCache`). À mesurer sur le prochain BAT.
- [x] Vignettes cliquables → visionneuse plein écran (← → / Échap / bande de miniatures), export JPEG 110 ppp.
- [x] Vitrophanie : 1 vitrine = 1 numéro = 1 ligne (2 si 2 matières), pas de détail par motif.
- [x] Zoom : toujours depuis la maquette (liée : la MAJ du fichier met à jour le BAT).
- [x] Mesure du cache (Vichy V1 app) : lecture 0,39 $ (au lieu de ~1,10 $), plan 0,29 $ car cache 5 min expiré pendant les réponses (8 min) → cache 1 h. Total 0,67 $.
- [x] Zoom : zone serrée (élément ≥ 80 % de la zone) ; numéro forcé dans la marge à gauche du visuel (moteur).
- [x] « Générer le PDF client » : pdf.ps1 (préréglage temporaire 150 ppp, supprimé après ; doc déjà ouvert = exporté tel quel sans l'enregistrer), commande batizy_pdf, nom libre. Testé sur Vichy : 7 pages, 1,5 Mo, 13 s.
- [ ] Vichy : « vitrophanie de confidentialité » reprise du devis sans question → attendre ce que Jordan reproche (terme ? vitres 7-8 ?).
- [x] Lot 18/11 fin d'après-midi : modif = 0,13 $ + 92 s InDesign (pas de relecture du dossier).
- [x] « ANCIEN BAT » : corrections avant envoi = même version (nom inchangé), l'ancien .indd + .pdf rangés dans ANCIEN BAT (horodaté si collision) ; V2 → BAT de la V1 rangé. Ouvert/verrouillé → nom libre _2 + nom final relu dans « TERMINÉ : ». Testé sur fichiers factices.
- [x] PDF client : préréglage [Qualité supérieure] (300 ppp), réglages d'export d'InDesign restaurés après (testé), plus d'ouverture auto (Illustrator), taille affichée, > 20 Mo → Réduire (150 ppp) / Laisser. Vichy : HD 3,7 Mo vs 1,2 Mo.
- [x] « Prochain BAT (Vn+1) » sur la carte d'accueil (BAT validé) avec la demande du client.
- [x] Consigne IA : terme du devis hors de notre format → jamais recopié, matière réelle ou question.
- [ ] Piste : modifier l'INDD existant page par page (garde les retouches manuelles) au lieu de tout refaire.
- [x] Accueil : pastille « Validé » masquée sur la carte (confusion avec validé client) ; toute la carte ouvre la fiche.
- [x] Prochain BAT : pièces jointes (fichiers ou dossier) ; hors dossier client → copiées dans « RETOUR CLIENT Vn » (nom libre), citées dans la demande. Test Rust joindre_pieces OK.
- [x] Vérifié sur Y: : le PDF regénéré a bien rangé l'ancien _2.pdf (BD 1,25 Mo) dans ANCIEN BAT, nouveau _2.pdf HD 3,9 Mo.
- [x] Test V2 Vichy (fausse VT + demande piégée) : 3 pièges repérés en questions ; V1 (_2) rangée dans ANCIEN BAT ; RETOUR CLIENT V2 créé ; _V2.indd ; cotes VT, kit 260x468, drapeau non lumineux, plus de « provisoires », DÉFINITIVES coché, pas d'interpompier ni de ligne caisson.
- [x] FAUSSE ALERTE (c'était la demande de modif V1 de Jordan : teinté masse blanc) — consignes gardées quand même (génériques) : vitrophanie réécrite en « Teinté masse blanc - Découpe à la forme » (matière devinée d'après l'élément 5, effet de ma règle « terme du devis ») et 5 fusionné en une ligne. Consignes : matière lue dans un document sinon question, jamais déduite d'un autre élément ; en V2 tout ce que la demande ne touche pas reste mot pour mot.
- [ ] Date page 1 sans espaces (« 18novembre202615:45 ») : vient du gabarit ? à comparer avec un BAT fait à la main.
- [x] Date page 1 sans espaces : variable « Date de modification » du gabarit (Raleway_L.E. Light) → espaces normales et insécables invisibles ; quart de cadratin U+2005 OK (testé sur copie, export PDF). Corrigé dans moteur.jsx (étape creer), gabarit du Kit NON modifié.
- [x] Archiver un BAT relié à un de « Mes dossiers » : « Archiver seulement » ou « Archiver et passer en <statut> » (STATUTS de constants.ts, update dossiers + updated_by).
- [x] « Mes dossiers » : 200 chargés pour la recherche, 9 affichés sans recherche, serveur fouillé d'office pour les 9 seulement (les autres au clic).
- [x] Test BONAPARTE ROUEN (dossier neuf) : 5 questions pertinentes ; écarts avec le BAT de Caroline : cotes provisoires des panneaux absentes (devis 900x1150 / 1000x1940), vitrine 1000x600 (devis) au lieu de 1040x1700 (notes FP), A4 paysage (pré-rempli maquette) vs verticaux (devis + Caroline), fixation entretoises vs mastic-colle (devis ambigu), n°3 mal placé (sur la porte cochère), panneau + lettres en 1 numéro (Caroline : 2). Consignes ajoutées : cotes provisoires toujours écrites, devis ambigu = question.
- [x] Décidé (Jordan 18/11) : on garde « ANCIEN BAT ». Porte-affiches paysage = choix de Jordan pour tester vite (pas une erreur de l'IA).
- [x] Décidé : panneau + lettres = UNE ligne bien décrite (+ zooms). Ni l'un ni l'autre n'est une erreur.
- [x] Zooms et page sans déformation : zone resserrée sur le DESSIN réel (pixels non blancs, pdf.js) avant la mise en page (resserrerZones + boiteDessin), numéros recalculés. Bonaparte : zoom lettrage occupait 58 % x 46 % de sa zone, page vue 90 % x 79 %.
- [x] Page sans déformation : interligne des légendes 1 → 0,6 mm, haut 26 → 23 mm, marge au-dessus des légendes 4 → 2,5 mm (~ +7 mm de maquette).
- [ ] Coordonnées des numéros parfois en % de PAGE au lieu de % de ZONE (zoom Bonaparte) et n°3 mal placé : surveiller.

### BATizy — test « dossier A à Z » Camif Lourdes (23-24/11, copies dans Y:\JORDAN\TEST\AUTO_CAMIF_LOURDES)
- [x] Maquette 1:10 (.ai), BAT 8 pages, mise en situation validée par Jordan, PDF exporté (préréglage HD, pdf.ps1).
- [x] Mise en situation : simulateur 3D calé sur un élément aux dimensions connues (bandeau du devis) → rendus détourés (fond noir/blanc)
      → PSD monté par Photoshop, chaque rendu en objet dynamique LIÉ (dossier calques/) ; modif maquette = nouveau rendu + « Mettre à jour
      les contenus modifiés », les retouches du graphiste restent. Photoshop refuse toute perspective (distorsion) par script sur un objet dynamique.
- [ ] À DÉCIDER plus tard (question de Jordan 24/11) : dans le logiciel, l'IA se met en pause pendant les retouches du graphiste
      (mise en situation, puis reprise pour le BAT), ou elle fait tout et le graphiste retouche après ?
- [x] Page « Mise en situation : sans déformation » = TOUTE la devanture + TOUS les numéros + toutes les légendes (Jordan 24/11) ;
      les autres pages techniques = zooms (titre « Zoom… », sans légendes).
- [x] moteur.jsx (local) : numéros des pages Zoom plus jamais empilés au même endroit (côte à côte au-dessus du visuel,
      ou au-dessus de chaque visuel quand la marge est occupée par le visuel précédent). Titres de zoom courts (bandeau limité).
- [x] PDF refusé par le dépôt BAT FreshProcess (« Fichiers invalides ») : le préréglage [Qualité supérieure] fait un PDF BALISÉ → flux d'objets
      et xref en flux (PDF 1.5) sous un en-tête PDF 1.4. pdf.ps1 (local) exporte maintenant via une copie temporaire du préréglage SANS balisage
      (= structure des BAT faits à la main). Vérifié sur les 3 PDF Lourdes ; aucun préréglage temporaire laissé dans InDesign.
- [x] (clos 24/11) Liserés blancs en quadrillage vus par Jordan dans le PDF : absents du fichier (PyMuPDF + Chrome/PDFium propres),
      pas liés à la transparence (pages sans transparence touchées) ; écart constant ~360 px écran → tuiles d'affichage
      de sa visionneuse. Confirmé par Jordan : absents dans le navigateur et dans Acrobat, seul l'aperçu de la plateforme d'envoi les montre → rien à corriger.
- [ ] Suite du test : BAT VT, BAT provisoire (tél. franchisé à faire valider), brouillon de mail au franchisé (BAT provisoire + BAT VT).

## BATizy v2 — « Atelier dossier » piloté par MCP (24/11/2026, LOCAL, rien de poussé)
Demande de Jordan : refaire TOTALEMENT l'interface BATizy pour traiter un dossier de A à Z en choisissant les étapes
(analyse, maquette .ai, mise en situation, BAT, BAT VT, BAT provisoire, BAT mairie, mails, rangement ; FAB plus tard).
Pour les tests : le « cerveau » = Claude Code via un serveur MCP local ; en prod : l'API Claude avec les MÊMES outils.
Jordan : « fais TOUT solo », on regarde ensemble au prochain dossier ce qui manque. Prévoir le dépôt de photos
(stockées sur le PC de l'utilisateur, jamais sur notre serveur) transmises à Claude via MCP (comme les tâches FP).

Architecture :
- État partagé LOCAL : `Documents\GraphiDesk\batizy\<id-dossier>\` (session.json = étapes, statuts, questions, validations,
  fichiers produits ; photos\ = photos déposées). L'UI (Tauri) et le MCP lisent/écrivent ces fichiers ; rien sur Supabase/Z: pour les tests.
- Serveur MCP `tools/batizy-mcp/` (Node, stdio, SDK officiel) : outils de session (lister/ouvrir dossier, lire état, mettre à jour
  une étape, poser une question, attendre la validation de Jordan, lire les photos déposées en IMAGES) + outils d'action
  (lecture dossier/eml/devis, scripts Illustrator/Photoshop/InDesign, rendu de page en image, export PDF contrôlé, liens).
- UI GraphiDesk (page BATizy refaite, admin seulement) : choix du dossier, choix des étapes, suivi en direct, aperçus,
  questions/réponses, validation/correction par étape, dépôt de photos.
- Règles : skill `dossier-auto-bat` (deviendra les consignes de l'API).

Étapes :
- [x] Explorer l'existant (aucun dépôt de photo FP dans GraphiDesk : le dépôt de photos est donc NOUVEAU, à valider avec Jordan)
- [x] Format session.json + dossier local (spécifié dans tools/batizy-mcp/README.md : un seul écrivain par fichier)
- [x] Serveur MCP (13 outils : session, attente avec photos en images, lecture dossier/eml, aperçus, scripts Adobe, BAT, PDF contrôlé, liens) ; 3 tests Node OK (client MCP officiel) ; .mcp.json
- [x] Commandes Tauri `atelier.rs` (lister, créer, lire, entrée, déposer photo, image locale limitée au dossier BATizy) ; test Rust OK
- [x] UI `pages/BatizyAtelier.tsx` (montée à la place de BATizy, ancien BATizy accessible par un bouton) : accueil (dossier, étapes, consignes, dossiers confiés), dossier (étapes, aperçus, fichiers, valider/corriger + photos, questions, écrire à Claude). Vérifiée sur banc Vite avec faux Tauri (4 écrans capturés), tsc OK. À voir dans l'app au prochain test.
- [x] Outils d'action MCP génériques (script Adobe avec garde-fous, BAT, PDF contrôlé, liens, aperçus) ; les scripts du test Lourdes restent dans le skill, adaptés à chaque dossier
- [x] GraphiDesk Bêta : app de test séparée (tools/beta/construire-beta.ps1, raccourci Bureau « GraphiDesk Bêta »), à côté du vrai GraphiDesk, sans mise à jour auto
- [ ] Premier vrai test : redémarrer Claude Code dans le dépôt GraphiDesk (connecteur batizy), confier un dossier dans l'app, le traiter de bout en bout

## Camif Lourdes — BAT définitif après VT du franchisé (25/11/2026)
Source : VT complétée (rangée dans Z:\C\CAMIF HABITAT\LOURDES\VT\, avec la nouvelle photo). Copie de travail : Y:\JORDAN\TEST\AUTO_CAMIF_LOURDES\VT_DEFINITIF\.
- [x] Ranger la VT du client + la nouvelle photo sur le serveur (VT\)
- [x] Maquette V9 aux cotes de la VT (logo décalé de 60 mm pour que le joint ne coupe pas le « c », choix de Jordan) : enseigne 1 3235 x 570 en 1620 + 1615 (joint au milieu du montant de 65 mm, PAS le F de 55), enseigne 2 995 x 575, vitrine 3125 x 1730, porte 860 x 1745 (kit remis en page), façade blanche + menuiseries RAL 7046, planche technique cotée
- [x] Mise en situation sur la NOUVELLE photo (caméra calée sur un élément aux cotes VT, reprojection ~0 px), rendus, PSD à objets liés, façade blanche / menuiseries 7046 en calques modifiables
- [x] ⏸ Validation de Jordan (maquette + mise en situation) — après 2 corrections : calage sur toute la hauteur (photo penchée), peinture en calques de réglage + masque
- [x] BAT définitif (25/11, serveur, sauvegarde SERVEUR_AVANT_BAT_DEFINITIF_2026-11-25) + mention « peinture non réalisée par Les Enseignistes » p3 et p4 : sauvegarde serveur, garde « Définitives », mention provisoire retirée, légendes aux cotes VT, p2 avant = nouvelle photo, p3 après, planches 7-9, export, rangement serveur + liens

## BATizy Atelier — temps de Claude par étape et statistiques (25/11/2026, demande de Jordan)
Constat test n°2 (Lourdes) : temps RÉEL de Claude (hors attente de Jordan) mesurable depuis les journaux des tours (événements horodatés + outil BATizy portant l'étape). Prototype : scratchpad `temps_etapes.py`. Le champ `cout` des tours est CUMULÉ sur la session (total_cost_usd) : le vrai coût d'un tour = `model_usage_since_last_result[*].costUSD`.
- [x] Rust `atelier_claude.rs` : en fin de tour, calculer et ranger dans le tour `duree_ms`, `cout_tour`, `etapes_ms` {étape: ms} et `correction` (tour déclenché par une correction) ; recalcul des anciens tours s'il manque
- [x] Commande `atelier_statistiques` : par dossier (temps par étape, 1re version / corrections, nb d'allers-retours, total) + tous dossiers (moyenne, médiane, min, max par étape et par dossier)
- [x] Interface : bloc « Temps de Claude » dans la colonne Livrables du dossier + bouton « Statistiques » dans la liste des dossiers
- [x] Tests Rust sur un journal type ; Bêta reconstruite APRÈS le tour VT en cours (la reconstruction ferme la Bêta)
Fait (25/11) : `atelier_temps.rs` (mesure + `atelier_temps` + `atelier_statistiques`, tests `dates_iso`, `mesure_d_un_tour`, `statistiques_copie` ignoré sur copie), bloc « Temps de Claude » et panneau « Statistiques » ; vérifié sur une copie de Lourdes (mêmes chiffres que le prototype) ; Bêta reconstruite. Reste : relire l'affichage avec Jordan.

## BATizy Atelier ↔ Mes Dossiers ↔ VérifIzy (25/11/2026, demande de Jordan — PLAN À VALIDER)
But : tout faire depuis GraphiDesk. Constat (exploration) : « Mes Dossiers » = table Supabase `dossiers` (une ligne = un dossier : statut, commentaires texte, bat_count, dernier_bat) ; aucun lien en base avec le chemin serveur ni le CO (chemin mémorisé en local : `verifizy_chemins_dossiers`) ; VérifIzy s'ouvre par `/verif-fab?dossier=<id>&nom=…` (écran Préparation). L'IA (MCP) n'a pas accès à Supabase : les écritures passent par l'interface (session de l'utilisateur, droits normaux).
- [ ] A1. Nouveau dossier Atelier : lier à un dossier de « Mes Dossiers » (recherche par nom/CO/chemin) ou le créer ; `dossier_id` dans demande.json ; chemin mémorisé dans `verifizy_chemins_dossiers`
- [ ] A2. Outil MCP `batizy_maj_dossier` : l'IA PROPOSE (statut, commentaire, BAT envoyé) → carte « Mettre à jour Mes Dossiers » dans la conversation [Appliquer] [Ignorer] → l'interface écrit dans Supabase (format des commentaires de BatCell : `[jj/mm/aaaa] …`)
- [ ] A3. Événements : livrable validé → commentaire ; envoi FreshProcess → BAT envoyé (bat_count) + statut « Attente R. » proposé ; standby → « Stand-by » proposé
- [ ] B1. Étape FAB (après les tests FAB) : bouton « Passer le dossier dans VérifIzy » → chemin mémorisé + `/verif-fab?dossier=…`
- [ ] Tests : Rust/MCP + essai sur un dossier choisi par Jordan

## DossIzy — point d'arrêt du 25/11/2026 au soir (reprise le 26/11)
Fait aujourd'hui (local, Bêta, rien poussé) : BATizy → DossIzy (« l'IA » dans l'interface), 3 dossiers en parallèle (verrou Adobe partagé, attentes retirées des stats), temps par étape + Statistiques, Mes Dossiers (lien, commentaires style équipe, statut/BAT envoyé sur clic), VérifIzy (bouton), questions groupées (relance seulement avec toutes les réponses), avancement replié, textes FreshProcess en cartes, choix « étape suivante / standby », BAT définitif (VT obligatoire), retrait d'étape au survol, archivage léger + ménage disque + serveurs oubliés fermés, rangement serveur autorisé par la demande (dossier client seul), carte de fin (ranger / ajouter / archiver → accueil), nom « MISTER ENSEIGNES - … » / « FRANCHISE - VILLE » modifiable.
Tests : n°2 Camif Lourdes (complet, supprimé de DossIzy ; le vrai est sur Z:) ; n°3 Mister Enseignes Antoine Le Bihan (BAT validé, rangé sur Z:).
- [ ] Demain : nouveaux dossiers test (objectif 10) ; relire l'interface complète avec Jordan ; FAB + VérifIzy ; PDF < 5 Mo (textures en image)
- [ ] Lourdes réel : attendre le franchiseur → BAT définitif au franchisé → BAT mairie → FAB

## DossIzy — cycle de vie « Attente retour client » + poids sur le PC (26/11/2026, demande de Jordan — validé, fait dans la Bêta)
Constat : on archive des dossiers qui reviendront (retour client → BAT V2). Pontchartrain = 140 Mo, dont 114 Mo de copie
du dossier client (PSD de mise en situation 75 Mo) et 19 Mo d'aperçus PNG pleine taille.
- [x] Liste de gauche : « À toi de jouer » / « Dossiers en cours » / « Attente retour client » / « Archivés »
- [x] Message FreshProcess validé (BAT parti) → dossier en « Attente retour client » + Mes Dossiers « Attente R. » (remplace l'archivage)
- [x] À ce passage : ménage local (copie du dossier client supprimée — tout est rangé sur Z: —, aperçus allégés) → quelques Mo
- [x] Retour client : capture + demandes collées dans le dossier → « BAT V2 » : l'IA repart des fichiers rangés sur Z:, V2 sans écraser, re-range, nouveau texte FreshProcess
- [x] Pendant le travail : aperçus gardés en HD (choix de Jordan) mais supprimés au fur et à mesure (consigne IA + ménage des aperçus non affichés à la mise en attente)
- [x] « Archivés » = dossier fini (FAB faite), à la main
- [ ] Plus tard : brancher la FAB sur les outils FabRik existants
- Revue : tests Rust (ménage d'attente rangé / pas rangé ; entrée/sortie de l'attente) OK, TypeScript OK, Bêta reconstruite 26/11 10:42. Premier vrai passage : Pontchartrain.

## DossIzy — accueil, capture FreshProcess, nouveau client (26/11/2026, demande de Jordan — fait dans la Bêta)
- [x] « Rangement serveur » coché d'office dans « Nouveau dossier »
- [x] Capture FreshProcess (glisser / Ctrl+V) : l'IA (CLI, Sonnet, Read + Glob en lecture seule sur Z:) lit client, ville, CO et trouve le dossier client → nom propre + chemin + modèle Mister Enseignes ; ~35 s, ~0,08 $
- [x] Nouveau client : chemin à créer proposé, consigne à l'IA (travail depuis captures/photos, dossier créé au rangement) ; règle ajoutée au skill §9
- [x] Accueil = tableau de bord (À toi de jouer / En cours / Attente retour client + « Nouveau dossier ») ; on y revient en rouvrant l'onglet, par le logo ou « Accueil »
- [x] Antoine Le Bihan sorti des archives → passe en « Attente retour client » à l'ouverture de DossIzy
- Revue : test réel de la commande Rust sur la capture Pontchartrain → Z:\T\Tartine et chocolat\PONTCHARTRAIN6 (34 s) ; tests Rust OK ; TypeScript OK ; Bêta reconstruite 26/11 11:59.

## DossIzy — retours de Jordan sur l'accueil et « Nouveau dossier » (26/11/2026, après-midi — fait dans la Bêta)
- [x] Tableau de bord refait : en-tête, 3 compteurs cliquables (À toi / DossIzy travaille / Attente client), tableau filtrable (onglets + recherche) : dossier + chemin, livrables en pastilles (x/y), où ça en est, qui a la main, activité
- [x] « Pièces FreshProcess » : une seule zone qui prend TOUT (capture, .eml, PDF, photos) ; images → photos\, le reste → pieces\ de la session ; consigne IA (pièces = derniers échanges, copiées dans MAQUETTE\FP au rangement)
- [x] Lecture rapide : mails lus en Rust, UN appel IA sans outils (Sonnet, effort bas, images réduites à 1568 px) puis recherche serveur par GraphiDesk : 3,9 s mesurées (au lieu de 2 min), ≈ 0,03 $
- [x] Recherche serveur : client reconnu dans les deux sens (plus de « Boulanger » pour « Boulangerie Dupontel »), dossier d'année (CO26… → 2026), clients Mister Enseignes, nouvelle agence (client\VILLE à créer), nouveau client (initiale\CLIENT, ou n° suivant chez Mister) ; testé sur 6 cas réels de Z:
- [x] Formulaire en sections numérotées + barre d'action en bas ; « Trouvé » / « À créer au rangement » ; autres dossiers possibles cliquables
- [x] Antoine Le Bihan : en « Attente retour client »
- Revue : aperçu visuel (vite + mockIPC) du tableau de bord et du formulaire, dépôt simulé de 3 pièces, console sans erreur ; tests Rust 8/8 + 2 tests réels ; TypeScript OK ; Bêta reconstruite 26/11 12:27.
- [ ] Plus tard (API réelle) : faire baisser le coût d'un BAT (objectif : quelques $, pas 30-50 $) — FreshProcess ne fournit pas d'API

## DossIzy — lecture complète, livrables auto, bandeau (26/11/2026, fin de matinée)
- [x] dossier.py : mails en ENTIER, pièces jointes extraites ET lues (PDF, mails transférés, textes), PDF toutes pages, textes complets dans dossier_extrait\textes\ ; PDF sans texte signalés (scan à regarder) ; consigne « TOUT LIRE » (citer la source)
- [x] Création en deux appels parallèles : nom + dossier serveur (≈ 5 s, 2 images + début des mails) ; livrables d'après devis (texte PDF via pdfjs) et tâches FP (≈ 10-40 s, n'empêche pas de lancer)
- [x] Livrables détectés cochés d'office en bleu avec « Auto » et la raison ; une case touchée à la main ne bouge plus
- [x] Bandeau : « Attente retour client » repliable (mémorisé) ; bouton « Ancien BATizy » retiré
- Revue : dossier.py testé sur les pièces Nouvelle Attitude (0,4 s ; scan de 4 pages trouvé dans « Message from KM_C258 ») ; détection testée en réel (maquette + BAT + mise en situation) ; aperçu visuel des cases Auto ; tests Rust 8/8 ; TypeScript OK ; Bêta reconstruite dès que l'IA est libre.

## DossIzy — retours client en V2 + « La suite » (26/11/2026, midi)
- [x] Bug : dossier renvoyé tout seul en attente juste après un retour client → marqueur « repris » (Rust) : pas de retour en attente tant que le message FreshProcess de la nouvelle version n'est pas validé ; jamais avec une question ouverte ; carte de fin masquée si question ouverte ou action non lue
- [x] Nouvelle version d'un livrable : outil MCP batizy_nouvelle_version (BAT, VT, provisoire, BAT définitif, mairie) → « BAT V2 » juste sous « BAT », rangement + message repassent à faire ; pas de V2 de maquette / mise en situation (inclus dans le BAT V2) ; consigne IA + skill
- [x] Interface : versions en retrait sous leur livrable (panneau, liste, tableau de bord) ; temps de l'IA d'une V2 compté pour son livrable
- [x] « La suite » : rangement serveur + message FreshProcess séparés des livrables (formulaire et panneau)
- [x] Antoine Le Bihan : sorti de l'attente (« repris »), sa question sur le format attend la réponse de Jordan
- Revue : tests Rust 8/8 (cycle complet avec « repris ») ; TypeScript OK ; aperçu visuel (BAT V2 sous BAT, « La suite ») ; Bêta reconstruite 26/11 12:54.
- [ ] Coût : un tour de reprise sur un long dossier = 19 $ (380 000 jetons de contexte relus) → à traiter avec le budget API

## DossIzy — à faire plus tard (demande de Jordan, 26/11/2026 — NE PAS faire tout de suite)
- [x] (fait le 26/11 à 13 h 50 : consigne IA + skill §2) Cotes des maquettes / propositions : ajouter des lignes de rappel en POINTILLÉS qui descendent de la barre de cote jusqu'aux bords mesurés de l'élément (comme sur ses fichiers ; les barres verticales en bout de cote lui conviennent, pas besoin de flèches). Exemple : planche des 3 formats d'Antoine Le Bihan (150 x 100 mm). Ensuite : en faire une règle du skill dossier-auto-bat.

## DossIzy — questions à choix + Camif reconstitué (26/11/2026, 13 h)
- [x] Un choix (formats A/B/C…) = une QUESTION avec ses images (nouveau : images dans les questions) ; une question posée sur un livrable « à valider » le repasse « en cours » (plus de carte Valider/Corriger trompeuse) ; consigne IA
- [x] Info introuvable → l'IA propose directement le WhatsApp au commercial (2-3 lignes, question fermée) + choix « Je demande au commercial »
- [x] Camif Habitat Lourdes reconstitué dans DossIzy depuis le serveur (lecture seule) : 9 étapes validées avec fichiers du serveur et aperçus (BAT définitif, BAT V1, VT, provisoire, maquette V9), mails du 24/11, en « Attente retour client » ; tour d'import pour que l'IA ne se lance pas seule. Script : scratchpad reconstituer_camif.py (à transformer en fonction « Importer un dossier existant » si besoin)
- [ ] Lier Camif Lourdes à Mes Dossiers (panneau de droite, « Lier ») : Jordan

## DossIzy — relances + coût réel (26/11/2026, après-midi)
- [x] Relances (Jordan) : 1re à J+5 jours ouvrés après l'envoi, 2e à J+10, puis tous les 5 j ouvrés ; appel CONSEILLÉ à partir de la 3e (jamais imposé) ; au moins 2 j ouvrés entre deux relances. Groupe et compteur « À relancer » (liste, tableau de bord, tri : appel conseillé puis le plus en retard), carte du dossier : date d'envoi, J+n, « Copier un texte de relance » (court), « Relance faite » (datée, notée au journal). Test Rust (cycle complet) + aperçu visuel ; Bêta 15:39.
- [x] Coût réel vérifié : 25,80 $ (Antoine, V2 comprise), 21,99 $ (Nouvelle Attitude), 9,42 $ (Pontchartrain) — mon « 532 $ » additionnait des cumuls (leçon notée). Statistiques DossIzy justes.
- [ ] Baisse du coût avant l'API : conversation neuve (résumé) à chaque tour au lieu de reprendre tout l'historique (68 M jetons relus sur Antoine), modèle moins cher pour les étapes simples, aperçus plus légers ; mesurer sur 2 dossiers
- [ ] Retour client : glisser le mail .eml dans la conversation (lu entièrement, pièces jointes comprises)
- [ ] FAB : seulement les cas déjà couverts par FabRik (adhésif, caisson, rétro, fonds perdus), pas d'automatisation générale
- [ ] Plus tard : jours fériés dans le calcul des relances ; statuts Mes Dossiers « Mairie » / « Stand-by » exclus des relances

## DossIzy — à faire plus tard (26/11/2026)
- [ ] VérifIzy lancé depuis DossIzy en arrière-plan (carte d'avancement + résultat dans la conversation, puis correction par l'IA) — Jordan : « restons comme ça pour l'instant, on verra plus tard »

## Liaisons entre onglets (26/11/2026) — fait, local
- [x] `src/lib/liaisons.ts` : point commun = dossier « Mes Dossiers » (sinon chemin du dossier client) ; canal `annoncer`/`useLiaison` entre onglets
- [x] DossIzy : ligne « Vérification VérifIzy » dans La suite dès que la FAB est au dossier (À faire / En cours / Tes réponses / À corriger / Conforme / Corrigé), carte de fin selon le verdict
- [x] Archiver dans DossIzy archive la vérification VérifIzy, et inversement (ressortir reste local)
- [ ] Prochaines liaisons possibles : Mes Dossiers ↔ DossIzy (archivage), autres onglets selon besoin

## VérifIzy ↔ DossIzy (30/11/2026)
- [x] Carte FAB à valider : « Envoyer à VérifIzy » / « Valider sans vérification » (ou « quand même ») / « Corriger »
- [x] VérifIzy ouvert sur le dossier de la COMMANDE (parent du FAB_…) ; commandes verif_* en async (plus de gel) ; alerte > 400 fichiers
- [x] Liaison VérifIzy → DossIzy : points ouverts du rapport sur la carte FAB + « Envoyer les corrections à DossIzy » (message pré-rempli)
- [x] Bouton Supprimer (admin) dans VérifIzy — migration 20261130000000_verif_suppression.sql À APPLIQUER par Jordan (SQL Editor)

## VérifIzy piloté depuis DossIzy (30/11/2026, validé et codé — alpha fermée : Bêta + admin, lib/alpha.ts)
Principe : le moteur de VérifIzy ne bouge pas (page VerifFab, toujours montée) ; il publie son état dans un petit store partagé
et accepte des commandes ; DossIzy affiche les MÊMES écrans (EcranAnalyse) dans la carte « Fichiers de FAB ».
- [x] Store `verifizyDirect` : état publié par VerifFab (conversation, progression, occupé, questions, « déjà repéré », rapport) + actions (lancer, répondre, cibler)
- [x] Lancement depuis DossIzy sans écran de préparation : dossier de la commande, annexes cochées par défaut, devis du dossier ou de Dolibarr, note client mémorisée
      - pas de devis trouvé / > 400 fichiers → la question est posée dans DossIzy (continuer sans devis / ouvrir VérifIzy)
- [x] Carte FAB : progression + « Déjà repéré » en direct + questions avec les mêmes boutons ; « Envoyer les corrections à DossIzy » dès les premiers points (sans attendre le rapport)
- [x] Rapport fini : résumé + points dans la carte (déjà fait), lien « Voir le détail dans VérifIzy »
- [x] Une vérification à la fois (moteur unique) : si VérifIzy est occupé sur un autre dossier, DossIzy le dit
- [x] Aperçu mockIPC des états, puis Bêta ; VérifIzy (prod) ne change pas de comportement quand on l'utilise directement
- [x] Preuve d'isolement : build publié (sans VITE_BETA) → 0 trace de DossIzy / du pilotage dans dist ; corbeille admin et correctifs VérifIzy présents
- [ ] Test réel par Jordan dans la Bêta (lancement, questions, envoi des points)
- [x] Boucle VérifIzy ↔ DossIzy : « Envoyer les points et mes réponses à DossIzy » (réponses présélectionnées incluses) → VérifIzy « en attente de DossIzy » (panneau replié) → FAB corrigée représentée → reprise automatique (réponses + retour de DossIzy + nouvel inventaire)
- [x] Statut « Vérification VérifIzy » juste dès le lancement (état en direct, plus d'« À faire » pendant 1 min)
- [ ] Test réel par Jordan (nouvelle vérification de bout en bout)

## Street View dans DossIzy (alpha, 30/11/2026)
- [x] Projet Google Cloud « graphidesk » : Street View Static (métadonnées) + Map Tiles ; clé locale `Documents\GraphiDesk\batizy\cles\google_maps.txt` ; plafonds Google 300 images/j et 3 000 tuiles/j
- [x] `tools/batizy-mcp/outils/streetview.py` : chercher (adresse/GPS, `source=outdoor`), lieu/voisins (se déplacer), tour d'horizon (4 vues redressées), vue HD redressée (tuiles, zoom auto), années (grille 81 points ±40 m → toutes les dates, Google d'abord), comparer (même façade par date, ≤ 30 m) ; compteur mensuel 95 000 tuiles ; cache tuiles par session ; clé jamais dans une sortie
- [x] `tools/batizy-mcp/streetview.mjs` : 5 outils MCP (lieu, tour, vue, annees, comparer) — testés hors serveur + essai de branchement sur copie (23 outils listés)
- [x] Libellés GraphiDesk des 5 outils (`atelier_claude.rs`, test OK)
- [x] DÉPLOYÉ le 30/11/2026 15:3x : 2 lignes dans server.mjs (import + enregistrerStreetView), Bêta reconstruite 15:25 (libellés), appel réel OK
- [ ] Test Jordan sur un vrai dossier, SANS consigne dans le skill (voir si l'IA dit seule « pas de Street View ici »)

## DossIzy : un navigateur par dossier (Jordan, 30/12/2026)
Un compte = un seul jeu de connexions et un seul port ; chaque dossier a SA vue sur ce compte, repérée par son identifiant interne (cible CDP).
- [x] Rust (`atelier_navigateur_vue.rs`) : vues par (compte, dossier), port gardé par compte, ouverture sans voler la frappe, fermeture à l'archivage
- [x] Connecteur : l'IA d'un dossier ne pilote que SA vue (jamais « la dernière page »), `navigateur_fermer` ne ferme que la sienne
- [x] Interface : panneau et pastille du dossier affiché seulement ; réduit / scindé / plein écran retenu par dossier
- [x] Preuve : appli d'essai isolée (vrai module Rust + vrai connecteur, 2 dossiers en même temps sur le même compte), sans toucher au GraphiDesk de Jordan
- [x] Trouvé pendant l'essai : deux téléchargements par bouton en même temps se mélangeaient (réglage commun au compte) → dossier provisoire commun, chacun reprend le sien
- [ ] Publication (accord de Jordan), puis test réel par Jordan avec deux dossiers

## Photoshop : plus d'année en dur, chemin modifiable (30/12/2026)
- [x] `adobe_installe` (lib.rs) : chemin demandé s'il existe, sinon la version la plus récente installée (Photoshop et Illustrator)
- [x] Réglage « Photoshop » dans les deux fenêtres « Générer le PSD » (Mesure photo, Maquette VT) : Parcourir, saisie, Automatique
- [x] Tests Rust, tsc, aperçu du réglage (automatique, choisi, introuvable, choix désinstallé)
- [x] Vrai PSD ouvert depuis la Bêta (2026 demandé, 2027 lancé), publication avec la 1.18.14

## Lecture des QR codes par VérifIzy et DossIzy (30/12/2026, accord de Jordan)
Principe : le code LIT et transmet des faits (contenu exact, page, place, taille), l'IA juge, seul Jordan valide les règles. Aucune table client/adresse, aucune requête vers l'adresse lue.
- [x] `src/lib/verifFab/qr.ts` : décodage (zxing-wasm embarqué, jamais téléchargé), quatre états toujours écrits : lu / aucun / illisible / non_recherche
- [x] VérifIzy : `qrCodes` ajouté d'office au résultat d'`analyser_pdf` ; `voir_page` et `voir_image` décodent aussi ce qu'ils montrent
- [x] Inventaire : un fichier de QR fourni par le client est coché d'office (sinon seule la cohérence interne est vérifiée)
- [x] DossIzy : `qr.mjs` (même `qr.ts` que VérifIzy, pages affichées par `outils/rendu_zones.py`) branché dans `batizy_pdf` et `batizy_verifier_pdf`, copie embarquée régénérée
- [x] Banc : vrais fichiers en lecture seule (hors dépôt), QR synthétiques seulement dans le dépôt ; même contenu lu par les deux moteurs ; durée mesurée, fichier lourd compris
- [x] Essai dans une vraie fenêtre Tauri isolée (politique de sécurité, hors ligne)
- [x] Règle validée par Jordan le 30/12, publication en 1.18.15
- [x] Consigne de l'Edge Function déployée le 30/12 (verif-fab version 35), accord de Jordan
- [ ] Premier essai réel de VérifIzy sur une copie d'un dossier avec un mauvais QR code
- Résultat (30/12) : 149 vrais fichiers relus par les deux outils, un seul écart (un BAT au QR code déformé, lu par DossIzy, « illisible » pour VérifIzy). Tests du connecteur réussis ; BAT de 5 pages environ 10 s, FAB 1 à 3 s, PDF de 75 Mo 6 s. Jamais encore jugé par l'IA : premier essai à faire après déploiement, sur une copie du dossier d'origine.
- Leçon 1 : le « plantage du décodeur » venait de MON affichage (zone PyMuPDF multipliée deux fois → image de hauteur nulle). Lire le message de l'exception avant d'ajouter une relecture de secours (retirée).
- Leçon 2 : pdf.js attend l'écran entre deux tranches ; fenêtre masquée = une tranche par seconde. Pour une lecture en tâche de fond : `intent: "print"` + `onContinue` par MessageChannel. Tester fenêtre réduite ET masquée.
- Leçon 3 : compter les fichiers comparés, pas seulement les écarts (3 fichiers manquaient à la référence, coupée par le délai du banc).
- Leçon 4 : un « aucun » d'un côté et un « lu » de l'autre n'est pas un écart acceptable. Sur un BAT : QR code de 1,3 mm dans une photo, invisible à 34 pixels par mm, lu dès 45 (morceaux passés de 3600 à 4800 px).
- Ordre de mise en service : l'application d'abord, l'Edge Function ensuite (sinon « champ absent » = alerte sur les postes pas à jour).

## Navigateur intégré : page FreshProcess figée (30/12/2026)
Constat : « page.goto: Timeout 45000ms » sur /tasks. Vue en 1400 x 950 (la taille n'y est pour rien), FreshProcess répond en 0,2 s, mais 92 scripts sur 137 jamais arrivés, page blanche ; un `fetch` du même fichier depuis la page passait en 0,3 s. Cause exacte NON prouvée (blocage jamais reproduit ; pilote tué en plein chargement = la page finit quand même).
- [x] `allerA` : essais de 12, 15 puis 20 s, chargement coupé (`Page.stopLoading`) entre deux ; seulement pour ouvrir une page, jamais après une action
- [x] Trace `navigateur\pages_figees.jsonl` (état de la page, scripts manquants, relance réussie ou non), sans contenu ni paramètres d'adresse
- [x] Garde-fou « sites du compte » : la vue intégrée ne contrôle plus que les pages, plus chaque fichier (chargement environ 3 fois plus rapide)
- [x] Messages en français + bouton « Réessayer » dans « Mes dossiers FreshProcess »
- [x] `tests/navigateur_vue.test.mjs` : faux GraphiDesk + navigateur invisible, page figée comme le jour même
- [x] Publié en 1.18.16 le 30/12 (accord de Jordan)
- [ ] Usage réel par Jordan ; si une page se fige encore, lire `pages_figees.jsonl` pour trouver la cause
- Leçon 1 : `essai-vues` lancé 3 fois en boucle a couvert l'écran de Jordan de fenêtres. Essais du navigateur : SANS AFFICHAGE uniquement.
- Leçon 2 : recharger une page figée ne suffit pas (les fichiers bloqués gardent les connexions) : couper le chargement d'abord. Trouvé par le test, pas par la relecture.

## Bulle du navigateur réduit : déplaçable (Jordan, 30/12/2026)
Sur certains écrans, la bulle en bas à droite cachait des boutons.
- [x] Se tire à la souris, place gardée en proportion de la page (toujours entière à l'écran), double-clic = coin d'origine
- [x] Essai sans affichage : 560 à 1920 px de large, place gardée après relance, boutons « Afficher » et « Plein écran » intacts
- [x] Publication en 1.18.17 le 30/12 (accord de Jordan)

## « Consulter le dossier » : serveur ou provisoire (accord de Jordan, 30/12/2026)
Le bouton ouvrait toujours le dossier où le livrable a été créé, même une fois rangé.
- [x] `src/lib/batizy/dossierLivrable.ts` : serveur si livrable et rangement validés et livrable pas plus récent que le rangement (ou dossier archivé), sinon provisoire ; « (serveur) » ou « (provisoire) » sur le bouton
- [x] Vérifié sur les 27 vrais dossiers (136 livrables, aucun chemin serveur introuvable) et les cas de correction ; carte affichée sans fenêtre
- [x] Publication en 1.18.17 le 30/12 (accord de Jordan)
