# batizy-mcp — serveur MCP local de BATizy (tests)

Pour les tests (au moins 10 dossiers avant la prod), le « cerveau » de BATizy est **Claude Code** : il pilote le
traitement d'un dossier par ce serveur MCP, pendant que Jordan suit, valide et corrige **dans GraphiDesk** (page
« Atelier dossier »). En production, l'API Claude appellera les mêmes outils depuis GraphiDesk.
Les règles métier sont dans le skill `dossier-auto-bat` (`~/.claude/skills/dossier-auto-bat/SKILL.md`).

## Installation
```
cd tools/batizy-mcp
npm install
npm test
```
Le serveur est déclaré dans `.mcp.json` à la racine du dépôt (Claude Code le propose à l'ouverture du projet).
Prérequis sur le poste : Node ≥ 20, Python 3 avec `pymupdf` et `opencv-python`, InDesign / Illustrator / Photoshop.

## Échange avec GraphiDesk : fichiers locaux, un seul écrivain par fichier
`Documents\GraphiDesk\batizy\<id>\` (sur le PC de l'utilisateur, jamais sur le serveur) :

| Fichier | Écrit par | Contenu |
|---|---|---|
| `demande.json` | GraphiDesk | `{ id, cree, dossier: { chemin, nom, client?, reference? }, etapes: [ids], consignes, par }` |
| `session.json` | MCP | `{ version, id, demarree, maj, etapes: [{ id, titre, active, statut, resume, fichiers: [{chemin, libelle, t}], apercus: [png] }], questions: [{ id, etape, texte, choix, t, reponse?, tReponse? }], journal: [{ t, par: "claude"\|"jordan", etape, txt }], traitees: [ids d'entrées] }` |
| `entrees\<horodatage>_<type>.json` | GraphiDesk | une action de l'utilisateur, jamais modifiée : `{ id, t, type: "validation"\|"correction"\|"reponse"\|"photo"\|"message", etape?, question?, texte?, photos?: [noms] }` |
| `immediat.json` | GraphiDesk | actions à transmettre tout de suite (« Envoyer immédiatement ») : `{ ids: [...] }` |
| `immediat_transmis.json` | `immediat.mjs` (hook) | actions déjà glissées à l'IA pendant son travail |
| `photos\` | GraphiDesk | photos déposées (copiées depuis le PC de l'utilisateur) |
| `apercus\`, `scripts\`, `dossier_extrait\` | MCP | aperçus PNG, scripts Adobe lancés, pièces jointes extraites des mails |

Étapes : `analyse, maquette, mise_en_situation, bat, vt, provisoire, mairie, mails, rangement, fab`.
Statuts : `a_faire, en_cours, a_valider, valide, a_corriger, ignoree`.

## Outils
- Session : `batizy_sessions`, `batizy_ouvrir`, `batizy_etape`, `batizy_question`, `batizy_attendre` (renvoie les photos en images), `batizy_photo`.
- Dossier et contrôle : `batizy_lire_dossier`, `batizy_apercu` (Claude voit le résultat), `batizy_verifier_pdf`, `batizy_liens`.
- Production : `batizy_script` (Illustrator / Photoshop / InDesign avec garde-fous), `batizy_bat` (moteur BATizy), `batizy_pdf` (export HD non balisé + liens mis à jour + planche de contrôle).

## Navigateur DossIzy (15/12/2026)
`navigateur-moteur.mjs` (registre des comptes, profils isolés, lancement de Chrome/Edge, garde-fous ; aussi en ligne de commande
pour GraphiDesk : `lister | modeles | ajouter | modifier | supprimer | ouvrir | fermer`) et `navigateur.mjs` (outils `navigateur_*`).
Tests : `tests/navigateur.test.mjs` (faux site local, Chrome invisible avec `DOSSIZY_NAVIGATEUR_INVISIBLE=1`).
