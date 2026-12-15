# VM DossIzy — Adobe dans une machine virtuelle

But (Jordan, 09-10/12/2026) : DossIzy pilote Illustrator, Photoshop et InDesign **dans une VM sur le PC du graphiste**.
Plus aucune fenêtre Adobe ne s'ouvre devant lui, son Adobe à lui reste libre, il travaille à côté.
Une VM **par graphiste** (jamais une VM commune : une seule suite Adobe pour tous = tout le monde se gêne).

## Comment ça marche

```
PC du graphiste                                   VM (Hyper-V, sur le même PC)
  GraphiDesk + l'IA (inchangés)                     Illustrator / Photoshop / InDesign (compte Adobe dédié)
  DossIzy veut lancer Adobe ──► _vm\<n>.demande.json ──► agent-vm.ps1 exécute le lanceur
                            ◄── _vm\<n>.resultat.json ◄── (adobe.ps1, superviseur.ps1, pdf.ps1)
```

- **Un seul point de bascule** dans DossIzy : `psAdobe` (`tools/batizy-mcp/server.mjs`) → `vm.mjs`.
  Interrupteur : `Documents\GraphiDesk\batizy\_vm\config.json` (`5-interrupteur.ps1`). Éteint = Adobe du PC, comme avant.
  Inventaire des 23 dossiers (10/12/2026) : aucun pilotage d'Adobe en dehors de `psAdobe`.
- **Mêmes chemins des deux côtés** (liens vers des partages du PC) : `Documents\GraphiDesk\batizy` (dossiers de travail),
  les dossiers des lanceurs du dépôt (`tools\batizy-mcp\outils`, `src-tauri\assets\batizy`, `tools\vm`), `X:`, `Y:`, `Z:`,
  et une COPIE du Kit `Desktop\NOMDUDOSSIER` (gabarits BAT_.indd, VT, DOSSIER MAIRIE), recopiée par l'agent toutes les heures.
  Inventaire des 23 dossiers : les scripts Adobe n'utilisent rien d'autre.
- **Sécurité** : partages en lecture seule (sauf les dossiers de travail), réservés au compte local `dossizy-vm`, ouverts
  seulement au réseau privé PC ↔ VM (192.168.250.0/24). **Le dossier `batizy\cles` (clé Google) est interdit à la VM** ;
  ni le reste du dépôt (`.mcp.json`, `.claude`, `.git`…) ni `.claude\skills` ne sont partagés. L'agent n'exécute que les
  `.ps1` des dossiers des lanceurs, n'ouvre aucun port réseau, et ne rejoue jamais une demande que DossIzy n'attend plus
  (échéance 1 min) ni une demande interrompue.
- **Interrupteur dans DossIzy** (colonne de gauche, sous « Nouveau dossier ») : « Mon PC » / « Ma VM ». Règle de Jordan (11/12/2026) :
  **VM pas joignable = DossIzy travaille sur le PC** et l'écran l'indique (`{"actif": true, "repli": "local"}`). Sans `repli`,
  DossIzy s'arrêterait et préviendrait (comportement d'origine, gardé pour les tests).

## Installation (qui fait quoi)

| # | Étape | Où | Qui |
|---|---|---|---|
| 0 | Adresse email dédiée (ex. `dossizy.jordan@…`) + licence Adobe en stock attribuée à cette adresse (console d'administration Adobe), invitation acceptée | navigateur | Jordan |
| 1 | `1-activer-hyperv.ps1` (administrateur), puis **redémarrer le PC quand DossIzy ne travaille pas** | PC | Jordan |
| 2 | Télécharger l'ISO officielle de Windows 11 (microsoft.com, ~7 Go, français, x64) dans `C:\VM` | PC | Claude, avec l'accord de Jordan |
| 3 | `2-creer-vm.ps1 -Iso C:\VM\<iso>` (administrateur) : crée et démarre la VM | PC | Jordan lance, Claude prépare |
| 4 | Installer Windows 11 **Professionnel** : « Je n'ai pas de clé de produit » ; **compte LOCAL** (à l'écran du compte Microsoft : « Options de connexion » › « Rejoindre un domaine à la place ») — c'est ce compte qui lance le script 4 et reste connecté | VM | Jordan (clics dans la fenêtre de la VM) |
| 5 | Activer Windows avec sa clé (Paramètres › Système › Activation) | VM | Jordan |
| 6 | `3-partager-hote.ps1` (administrateur) : compte `dossizy-vm` (mot de passe saisi par Jordan), partages, `cles\` interdit, pare-feu | PC | Jordan |
| 7 | `4-dans-la-vm.ps1 -NomHote JORDAN` (administrateur, copié dans la VM) : réseau, identifiants (saisis par Jordan), chemins, Kit, veille, agent | VM | Jordan |
| 8 | `netplwiz` : connexion automatique de la session de la VM | VM | Jordan |
| 9 | Creative Cloud avec le **compte Adobe dédié**, puis Illustrator / Photoshop / InDesign aux **mêmes versions que le PC** ; polices et plugins du Kit (Raleway L.E., Cotes BAT…) | VM | Jordan + Claude |
| 10 | Redémarrer la VM → `5-interrupteur.ps1` sur le PC doit dire « Agent de la VM : répond » ; lancer l'icône `surveillance-vm.ps1` (menu › « Lancer cette icône avec Windows ») | PC | Claude + Jordan |
| 11 | Banc de mesure (critères ci-dessous) : mêmes scripts réels sur le PC et dans la VM, chronométrés ; Jordan travaille à côté et juge la gêne | PC + VM | Claude |
| 12 | `5-interrupteur.ps1 -Activer` : DossIzy passe sur la VM | PC | Jordan décide |

Réglages de la VM (modifiables dans `2-creer-vm.ps1`) : 6 processeurs, 20 Go de mémoire fixe, disque 200 Go (réellement
occupé : ~70-100 Go) dans `C:\VM` — le seul SSD rapide du PC (D: et E: sont des disques USB, trop lents).

## Critères du banc (étape 11), avant d'activer l'interrupteur

1. **Fenêtre de la VM fermée** : un BAT complet (moteur + export PDF) et la détection des boîtes de dialogue passent quand la
   fenêtre de la VM est fermée (en session améliorée, fermer la fenêtre déconnecte la session). Sinon : session de base.
2. **Liens InDesign** : après un script dans la VM, les liens du `.indd` restent en `C:\Users\neauj\…` ou `Z:\…`, jamais en
   `\\192.168.250.1\…` (sinon ils sont manquants côté PC). Plan B : relier les liens en fin de script (comme `relier_serveur.jsx`).
3. **Reprise** : PC éteint puis rallumé → la VM reprend (état sauvegardé), l'agent répond, Adobe toujours prêt.
4. **Vitesse** : durée VM / PC sur les mêmes scripts (attendu +15 à 30 % sur Adobe, soit ~2-3 % sur un dossier).
5. **Gêne** : Jordan travaille dans son Illustrator / Photoshop pendant le banc ; rien ne s'ouvre ni ne ralentit de façon gênante.

## Icône de surveillance (`surveillance-vm.ps1`)

Pastille « A » à côté du son, de la langue et du réseau (demande de Jordan, 10/12/2026) :
**vert** = VM prête · **bleu** = la VM travaille (nom du script) · **rouge** = Adobe de DossIzy réglé sur la VM mais la VM ne
répond plus (DossIzy bloqué, une bulle prévient) · **gris** = la VM ne répond pas, DossIzy utilise l'Adobe du PC.
Clic gauche = écran de la VM (ramené devant s'il est déjà ouvert). Clic droit = état détaillé (VM, signe de vie, versions Adobe, dernier passage du journal),
journal, interrupteur (avec confirmation), démarrage avec Windows. Fermer l'écran de la VM (la croix) ne l'arrête PAS.
Diagnostic sans icône : `.\surveillance-vm.ps1 -Etat`. L'état Hyper-V et l'écran sans fenêtre administrateur demandent le groupe
« Administrateurs Hyper-V » (ajouté par `3-partager-hote.ps1`, actif à la session suivante).

## Synchro PC -> VM (`synchro-vm.ps1`, 11/12/2026)

Tout ce que le PC a, la VM l'a, sans droits administrateur :
- **polices** du compte + polices ajoutées au système (installées ET chargées tout de suite dans la VM) ;
- **nuanciers** d'Illustrator, **panneau Scripts** d'InDesign, **extensions maison** (`com.izy.*`, refaites en .ccx depuis leur
  dossier installé et installées par l'installeur officiel d'Adobe), **Kit** (`NOMDUDOSSIER`) ;
- **versions d'Adobe** comparées : alerte de la pastille si le PC et la VM divergent (mettre à jour les deux ; la mise à jour
  automatique de Creative Cloud est coupée dans la VM).
Fonctionnement : le PC prépare `_vm\synchro\` (seulement ce qui change) et dépose `_vm\synchro_demande.json` ; l'agent installe et
répond dans `_vm\synchro_resultat.json` (~3 s). **Déclencheurs** : menu de la pastille « Mettre à jour la VM », et vérification
automatique toutes les 10 min (empreinte des sources en 0,3 s). L'agent se recharge tout seul quand `agent-vm.ps1` change.
Outils dans `tools\batizy-mcp\outils` (exécutables par l'agent) : `versions-adobe.ps1`, `resolution-vm.ps1` (1920 x 1080).

## À savoir

- **Démarrage de l'agent (validé le 11/12/2026)** : clé Run « DossIzyAgent » de la session + `C:\DossIzy\lancer-agent.ps1`
  (réessaie toutes les 3 s, relance l'agent s'il s'arrête, un seul à la fois). Mesuré : agent prêt **2,8 s après la reprise**
  d'une VM en pause (extinction du PC = cas normal) et 32 s après un redémarrage complet de Windows.
- ⚠️ **Jamais `Restart-VM` / `Stop-VM -TurnOff`** pour tester : c'est une coupure de courant (les réglages écrits juste avant
  sont perdus). Redémarrer depuis la VM (`shutdown /r /t 0`) ou `Save-VM` / `Start-VM`.
- Outil `piloter-vm.ps1` : attend la fin de la frappe avant la touche suivante (sinon Entrée coupait les longues commandes).
- **Coller un mot de passe dans la VM** : fenêtre de la VM › menu **Presse-papiers › « Taper le texte du Presse-papiers »** (Hyper-V tape
  le texte copié sur le PC). Pas de session améliorée (vrai copier-coller) : elle exige un mot de passe sur le compte de la VM et
  fermer sa fenêtre peut fermer la session Windows dont Adobe a besoin.
- **Réseau (11/12/2026)** : la VM sort par le PC (NAT « DossIzy-NAT »), donc par son tunnel WireGuard de télétravail. MTU 1380 et
  IPv6 coupé sur la carte de la VM, sinon les gros téléchargements bloquent dans le tunnel.
- Claude pilote l'écran de la VM avec `piloter-vm.ps1` (capture, texte, touches, clic) ; une fenêtre PowerShell ADMINISTRATEUR
  de la VM refuse le texte tapé ainsi : lancer les commandes par Win+R (Ctrl+Maj+Entrée pour l'administrateur).

- Licence Adobe : 2 activations mais **un seul appareil à la fois** ; la VM compte comme un appareil → compte dédié par VM.
- Pas de carte graphique dans la VM : Photoshop / Illustrator calculent sur le processeur. Mesure (23 dossiers) : Adobe = 9 %
  du temps de DossIzy → +15-30 % sur Adobe ≈ +2-3 % sur un dossier. Blender et le simulateur 3D restent sur le PC (RTX).
- La session Windows de la VM doit rester **ouverte** (Adobe ne se pilote pas sans session) : connexion automatique,
  jamais de veille ; la VM se met en pause (état sauvegardé) quand le PC s'éteint et reprend au démarrage.
- Versions d'Adobe identiques sur le PC et dans la VM (sinon fichiers incompatibles, ex. InDesign 2027).
- Agent : journal dans `_vm\agent_journal.txt`, signe de vie dans `_vm\agent.json` (toutes les 5 s).
- Tests : `cd tools/batizy-mcp && node --test tests/vm.test.mjs` (l'agent réel, sur ce PC, avec des scripts inoffensifs).

## Pannes connues
- **« script refusé (hors des dossiers autorisés) »** (14/12/2026) : le connecteur tourne depuis le pack (`%USERPROFILE%\DossIzy-Outils\connecteur`),
  que la VM ne voit pas. Agent 1.2 : `Traduire` ramène `connecteur\outils` et `connecteur\assets-batizy` aux dossiers partagés du
  dépôt (script ET arguments). La VM exécute donc la version du DÉPÔT : identique au pack sur le PC de Jordan. Pour la VM d'un
  graphiste (pas de dépôt), les partages « DossIzy-Outils » et « DossIzy-Moteur » de `3-partager-hote.ps1` devront viser le pack.
- **Photoshop : erreur COM 80080005 au bout de 2 min** : alerte « processeur graphique incompatible » au démarrage à froid (la VM n'a
  pas de carte graphique). Cocher « Ne plus afficher » puis OK, une fois par VM (à faire à l'installation).
