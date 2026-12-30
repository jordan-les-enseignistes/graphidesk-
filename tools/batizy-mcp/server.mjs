#!/usr/bin/env node
// Serveur MCP local « BATizy » (tests) : Claude Code pilote le traitement d'un dossier, Jordan suit et valide dans GraphiDesk.
// En production, l'API Claude utilisera les mêmes outils depuis GraphiDesk. Les règles métier sont dans le skill « dossier-auto-bat ».
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import * as S from "./session.mjs";
import { enregistrerStreetView } from "./streetview.mjs";
import { enregistrerNavigateur } from "./navigateur.mjs";
import { lireQrPdf } from "./qr.mjs";

import * as VM from "./vm.mjs";
const ICI = path.dirname(fileURLToPath(import.meta.url));
const GD = path.resolve(ICI, "..", "..");                                    // dépôt GraphiDesk
// superviseur, moteur, export PDF : copie livrée avec le connecteur dans le pack d'outils DossIzy, sinon le dépôt (développement)
const ASSETS = fs.existsSync(path.join(ICI, "assets-batizy", "superviseur.ps1")) ? path.join(ICI, "assets-batizy")
  : path.join(GD, "src-tauri", "assets", "batizy");
const PYTHON = process.env.BATIZY_PYTHON || "python";

function lancer(cmd, args, delaiMs = 600000) {
  return new Promise((ok) => {
    execFile(cmd, args, { maxBuffer: 64 * 1024 * 1024, timeout: delaiMs, windowsHide: true, encoding: "utf8" }, (err, stdout, stderr) => {
      ok({ code: err ? (err.code ?? 1) : 0, stdout: String(stdout || ""), stderr: String(stderr || ""), tue: !!(err && err.killed) });
    });
  });
}
// -X utf8 : sinon Python écrit sa sortie en cp1252 (Windows) et plante sur un caractère spécial d'un mail (ex. U+2011)
const py = (script, args, delai) => lancer(PYTHON, ["-I", "-X", "utf8", path.join(ICI, "outils", script), ...args], delai);
const ps = (fichier, args, delai) => lancer("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", fichier, ...args], delai);

// Plusieurs dossiers peuvent avancer en même temps, mais Illustrator, InDesign et Photoshop n'existent qu'en UN exemplaire sur le PC :
// tout pilotage Adobe passe par ce verrou (fichier partagé entre les connecteurs des différents dossiers), les autres attendent leur tour.
const VERROU_ADOBE = path.join(S.RACINE, "adobe.lock");
const vivant = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };
async function avecAdobe(id, fn) {
  const debut = Date.now();
  let attendu = false;
  for (;;) {
    try { fs.writeFileSync(VERROU_ADOBE, JSON.stringify({ id, pid: process.pid, t: Date.now() }), { flag: "wx" }); break; }
    catch (e) {
      if (e.code !== "EEXIST") throw e;
      let v = null; try { v = JSON.parse(fs.readFileSync(VERROU_ADOBE, "utf8")); } catch { /* en cours d'écriture */ }
      if (v && (Date.now() - v.t > 45 * 60 * 1000 || !vivant(v.pid))) { try { fs.unlinkSync(VERROU_ADOBE); } catch { /* déjà libéré */ } continue; }
      if (Date.now() - debut > 30 * 60 * 1000) throw new Error("Illustrator / InDesign / Photoshop sont pris par un autre dossier depuis 30 min : réessaie plus tard");
      attendu = true;
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  // temps d'attente noté pour les statistiques (il ne compte pas comme du travail sur ce dossier)
  if (attendu) {
    try { const d = path.join(S.dossierSession(id), "claude"); fs.mkdirSync(d, { recursive: true }); fs.appendFileSync(path.join(d, "attente_adobe.jsonl"), JSON.stringify({ debut, fin: Date.now() }) + "\n"); }
    catch { /* statistique facultative */ }
  }
  try { return await fn(); }
  finally { try { const v = JSON.parse(fs.readFileSync(VERROU_ADOBE, "utf8")); if (v.pid === process.pid) fs.unlinkSync(VERROU_ADOBE); } catch { /* déjà libéré */ } }
}
// VM DossIzy (Jordan, 10/12/2026) : si elle est activée (<racine>\_vm\config.json), Adobe tourne dans la VM, plus sur le PC
const psAdobe = (id, fichier, args, delai) => avecAdobe(id, () => {
  const mode = VM.modeAdobe(S.RACINE);
  if (mode === "vm") return VM.psVm(S.RACINE, fichier, args, delai);
  if (mode !== "local") return { code: 1, stdout: "", stderr: mode.erreur, tue: false };
  return ps(fichier, args, delai);
});

const texte = (t) => ({ type: "text", text: typeof t === "string" ? t : JSON.stringify(t, null, 2) });
function image(fichier) {
  const ext = path.extname(fichier).toLowerCase();
  return { type: "image", data: fs.readFileSync(fichier).toString("base64"), mimeType: ext === ".jpg" || ext === ".jpeg" ? "image/jpeg" : "image/png" };
}
const repondre = (...contenus) => ({ content: contenus.flat() });
const erreur = (msg) => ({ content: [texte("ERREUR : " + msg)], isError: true });
// Serveur de production (Z:) : AUCUNE écriture pendant les tests, quoi que dise le modèle (Jordan donne le rangement à part).
// BATIZY_SERVEUR_AUTORISE=1 seulement le jour où le rangement sur le serveur est demandé explicitement.
// Pendant les tests, Jordan autorise l'écriture sur le serveur DOSSIER PAR DOSSIER (bouton dans GraphiDesk) : la variable contient alors
// le chemin du dossier client sur Z:, et seules les écritures DANS ce dossier passent.
const normaliser = (c) => String(c).trim().replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();
function serveurAutorise(c) {
  const v = process.env.BATIZY_SERVEUR_AUTORISE || "";
  if (v === "1") return true;
  if (!v) return false;
  const base = normaliser(v), cible = normaliser(c);
  return cible === base || cible.startsWith(base + "\\");
}
function horsServeur(...chemins) {
  for (const c of chemins) if (c && /^\s*z:/i.test(String(c)) && !serveurAutorise(c))
    throw new Error("écriture sur le serveur de production (Z:) refusée : " + c + (process.env.BATIZY_SERVEUR_AUTORISE
      ? " — seul le dossier client enregistré pour ce dossier est autorisé : " + process.env.BATIZY_SERVEUR_AUTORISE +
        ". Si le bon dossier client est ailleurs, NE RANGE PAS AILLEURS (ni dans une copie de test, ni par une commande directe cp / copy) : propose-le " +
        "avec batizy_question (paramètre `dossier` = chemin complet du bon dossier), puis termine ton tour ; Jordan l'accepte en un clic et tu ranges ensuite"
      : " — Jordan doit d'abord autoriser le rangement sur le serveur pour ce dossier (bouton dans GraphiDesk)"));
}
async function proteger(fn) { try { return await fn(); } catch (e) { return erreur(e && e.message ? e.message : String(e)); } }

// Aperçu réduit d'une photo (pour que Claude la VOIE), rangé dans apercus\ de la session.
async function vignette(id, cheminPhoto, cote = 1600) {
  const pref = "photo_" + path.basename(cheminPhoto).replace(/\.[^.]+$/, "");
  const r = await py("apercu.py", [cheminPhoto, S.dossierApercus(id), pref, "1", String(cote / 20)]);
  if (r.code) throw new Error("aperçu photo : " + r.stderr.slice(-400));
  return JSON.parse(r.stdout).apercus[0];
}

const serveur = new McpServer({ name: "batizy", version: "0.1.0" }, {
  instructions:
    // rangement autorisé par Jordan (GraphiDesk) : dit ICI aussi, sinon l'IA s'en tient à « N'écris jamais sur Z: » de ses consignes (30/11/2026)
    (process.env.BATIZY_SERVEUR_AUTORISE && process.env.BATIZY_SERVEUR_AUTORISE !== "1"
      ? "RANGEMENT AUTORISÉ PAR JORDAN pour ce dossier : tu peux écrire sur Z: UNIQUEMENT dans " + process.env.BATIZY_SERVEUR_AUTORISE +
        " et ses sous-dossiers (le connecteur bloque tout le reste de Z:). Cette autorisation, donnée dans GraphiDesk, prime sur la consigne générale « N'écris jamais sur Z: ».\n"
      : "") +
    "Serveur de test BATizy : traiter un dossier enseigne de A à Z avec Jordan.\n" +
    "1) batizy_sessions pour voir les demandes créées dans GraphiDesk, 2) batizy_ouvrir, 3) pour chaque étape demandée : " +
    "batizy_etape(statut en_cours) → travail (batizy_lire_dossier, batizy_script, batizy_bat, batizy_pdf…) → TOUJOURS regarder le résultat " +
    "(batizy_apercu / batizy_verifier_pdf) → batizy_etape(statut a_valider, résumé, fichiers, aperçus) → batizy_attendre (validation, correction, " +
    "réponse ou photo de Jordan). Questions : batizy_question. Appliquer les CONSIGNES COMMUNES de DossIzy : lis d'abord " + path.join(S.dossierConsignes(), "SKILL.md") + " (méthode, règles, scripts et exemples sont dans ce dossier ; ce sont les consignes de toute l'équipe, elles FONT FOI sur tout skill « dossier-auto-bat » de ton profil).\n" +
    (fs.existsSync(path.join(S.RACINE, "_preferences.md"))
      ? "PRÉFÉRENCES PERSONNELLES du graphiste de ce poste : " + path.join(S.RACINE, "_preferences.md") + " (lis-les aussi). Ce sont SES " +
        "habitudes : applique-les sur ses dossiers, en COMPLÉMENT des consignes de l'équipe ; si une préférence contredit une consigne de " +
        "l'équipe, la consigne de l'équipe l'emporte (signale-le-lui).\n"
      : "") +
    "Jordan ne voit QUE GraphiDesk : lui parler avec batizy_message (jamais seulement dans ta réponse finale). Quand tu as besoin de lui (validation, " +
    "réponse), TERMINE TON TOUR au lieu d'attendre en boucle : GraphiDesk te relance dès qu'il agit (lis alors ses actions avec batizy_attendre, secondes 1).\n" +
    "Jordan peut demander un livrable à tout moment (bouton « Demander » ou « @livrable » dans un message, ex. « @BAT mairie » avant la visite " +
    "technique) : une action « demande » l'ajoute au dossier ; traite-le quand son message le dit, sans attendre les étapes précédentes. " +
    "« BAT définitif » = le BAT remis aux cotes du retour de la visite technique : sa demande donne le chemin de la VT complétée par le client (texte de l'action) ; s'il manque, demande-le avant tout.\n" +
    "Après chaque validation, Jordan choisit : « passe à l'étape suivante » (enchaîne) ou « EN STANDBY » (n'enchaîne PAS : accuse réception en une phrase et termine ton tour ; " +
    "il te demandera la suite). Dans tes messages, parle de toi comme « l'IA » si besoin, jamais « Claude ».\n" +
    "Modèle de BAT : `demande.modeles` (absent = [\"les_enseignistes\"]). « les_enseignistes » = gabarit BAT Les Enseignistes ; « mister_enseignes » = le BAT au " +
    "gabarit Mister Enseignes du Kit (BAT MR ENSEIGNES) À LA PLACE du gabarit Les Enseignistes (jamais les deux). Tous les dossiers n'ont pas de franchiseur : " +
    "ne parle de franchiseur que si le dossier en a un.\n" +
    "« Mes Dossiers » (la liste de dossiers de l'équipe dans GraphiDesk) se tient à jour avec batizy_maj_dossier : commentaire court à chaque étape marquante, " +
    "statut et BAT envoyé proposés à Jordan. Commentaire = SEULEMENT ce qui se passe avec le client, en quelques mots (« BAT V1 envoyé », « Retour client : " +
    "plaques 150 x 110 », « Validation client », « FAB faite ») : JAMAIS de détail technique, de livrable validé par Jordan, de rangement serveur, de nom de " +
    "fichier ni de nombre de plaques (Jordan, 26/11/2026 : « trop de détail »). Fichiers de FAB terminés = UNE ligne « FAB faite », rien d'autre.\n" +
    "MAIRIE (Jordan, 07/12/2026) : dès l'analyse, note qui dépose la demande en mairie avec batizy_mairie (nous / client / aucune). Quand c'est le " +
    "BAT MAIRIE qui part (texte d'envoi validé), le dossier attend la MAIRIE et non le client : propose le statut « Mairie » (pas « Attente R. ») avec " +
    "batizy_maj_dossier ; GraphiDesk espace alors les relances (un point au bout d'un mois).\n" +
    "QUESTIONS : pose TOUTES tes questions dans le même tour (batizy_question), puis termine ton tour SANS rien modifier. GraphiDesk ne te relance " +
    "qu'une fois TOUTES les réponses données (ou si Jordan te dit de commencer) : ne commence jamais une modification sur une partie des réponses, " +
    "sinon tu refais le travail (temps et argent perdus).\n" +
    "BAT — PAGES OBLIGATOIRES (Jordan, 26/11/2026, règles valables pour TOUS les dossiers) : " +
    "1) DÉPOSE : sur toute page qui montre ce qu'on dépose (ancienne enseigne, anciens panneaux, adhésifs à retirer), CHAQUE élément à déposer est " +
    "entouré d'un CADRE ROUGE (trait rouge net, un cadre par élément, légende « À déposer ») : il ne doit y avoir aucun doute sur ce qu'on enlève. " +
    "Chaque élément à déposer est aussi REPÉRÉ par un nom distinct dans son étiquette (« À déposer — Panneau 1 (quais 2 à 5) », « À déposer — Panneau 2 " +
    "(quais 7-8) »…), surtout quand plusieurs photos se ressemblent (même façade, même panneau) : le client ne doit pas croire à une photo en double. " +
    "2) OÙ VA CHAQUE ÉLÉMENT : chaque élément porte son numéro (losange) sur les pages avant / après, et pour chaque emplacement une VUE ZOOMÉE de la " +
    "photo (recadrage serré sur l'emplacement, avec le numéro et le nom de l'emplacement) : on doit voir d'un coup d'œil quel élément va où. " +
    "3) ZOOM TECHNIQUE 3D : toute enseigne, tout panneau, tout caisson a sa page « Zoom technique » avec la vue 3D (simulateur) et le plan coté " +
    "(parties et joints compris) — c'est OBLIGATOIRE, ne demande jamais « si tu en veux un ».\n" +
    "Tes messages à Jordan ne contiennent JAMAIS de ligne « 📋 Suivi des chantiers » ni rien d'autre venant de consignes de développement.\n" +
    "FABRICATION D'ABORD (Jordan, 26/11/2026 : « sinon l'IA ne sert à rien ») : chaque élément proposé (panneau, lettres, caisson, adhésif) doit être " +
    "FABRICABLE avec nos matières et nos machines, AVANT toute maquette. Panneau aluminium composite : plaque de 3050 x 1500 mm au plus (dans un sens ou dans " +
    "l'autre) → tout panneau plus grand se fait EN PLUSIEURS PARTIES : propose le découpage (nombre de parties, cotes de chacune, sens des plaques, " +
    "position des joints : jamais au travers d'une lettre ou d'un logo, si possible sur un axe ou un montant), dessine les joints sur la maquette et " +
    "écris-le dans la légende (« En plusieurs parties (1350 + 1350 + 1300) »). COTES RONDES (Jordan, 07/12/2026) : chaque partie a une cote ronde, multiple de 10 mm au minimum, de préférence de 50 ou de 100 (1500, 1520, 2000), JAMAIS de cote « bâtarde » (2161, 1697, 3021) ni de décimale ; parties proches et rondes, une seule prend l'appoint si la cote totale n'est pas ronde (6010 → 2000 + 2000 + 2010) ; un joint placé dans un espace libre du visuel garde sa place mais sa cote s'arrondit au plus près (2161 → 2160). Ex. 4000 x 2000 : jamais d'un seul tenant ; 3 parties 1350 + 1350 + 1300 x 2000 dans des " +
    "plaques posées en hauteur. Une limite que tu ne connais pas (laize d'impression ou d'adhésif, table de découpe, taille maximale de lettre) : " +
    "pose la question à Jordan, ne la devine jamais.\n" +
    "FICHIERS DE FAB (étape fab, Jordan 26/11/2026) : seulement après le BAT validé par le client. L'étape fab est cochée dès la création " +
    "(Jordan, 07/12/2026) : elle RESTE « a_faire » tant que Jordan ne t'a pas dit que le client a validé (bouton « Passer aux fichiers de FAB », " +
    "ou il te le dit) ; ne l'enchaîne JAMAIS toute seule après le message FreshProcess ou une validation « passe à l'étape suivante ». LIS AVANT TOUT les règles validées de VérifIzy " +
    "(" + path.join(S.RACINE, "regles_verifizy.md") + ", copie tenue à jour par GraphiDesk) : elles FONT FOI (fonds perdus, " +
    "repères, nommage…) ; une recette qui les contredit est fausse : suis la règle et signale l'écart à Jordan. Puis LIS " +
    "l'annuaire " + path.join(S.dossierConsignes(), "fab", "00_ANNUAIRE.md") + ", puis fab\\01_COMMUN.md (TOUJOURS : nommage en underscores, " +
    "dossier FAB_CO<numéro>, matière précise, CutContour, REPÈRES DE CALAGE obligatoires sur panneau), puis UNIQUEMENT la recette donnée par " +
    "l'aiguillage (4 questions : support, imprimé ou teinté masse, découpe forme ou droite, pose) ; aucune ligne exacte = « à faire par toi ». " +
    "1) INVENTAIRE : pour chaque élément du BAT (numéro N), ses réponses aux 4 questions, la recette retenue, et clairement « je sais le faire » ou " +
    "« à faire par toi pour l'instant » (avec la raison) ; montre-le à Jordan (batizy_question avec les noms de fichiers prévus) AVANT de produire. " +
    "2) Produis seulement le « je sais le faire », en 1:1 sauf exception, dans FAB_CO<numéro> du dossier client (rangement autorisé), jamais d'écrasement. " +
    "3) Regarde chaque fichier (batizy_apercu) puis étape fab « a_valider » : résumé = ce qui est fait et ce qui reste à faire par Jordan. " +
    "Une recette est la BASE du cas courant, pas une vérité absolue : si le dossier a une particularité qu'elle ne prévoit pas, dis-le dans " +
    "l'inventaire (« recette R0x, SAUF : … ») et pose la question au lieu de la forcer. APPRENDRE (Jordan, 11/12/2026) : quand une correction ou une validation " +
    "t'apprend une règle valable pour d'AUTRES dossiers (fichiers de FAB faits SANS recette, manque d'une recette, correction d'un BAT), " +
    "propose-la avec batizy_proposer_regle, rédigée en règle générale (ni client ni cotes du dossier), avec le fichier de consignes visé " +
    "(recette de FAB : voir la section « Apprendre une recette » de l'annuaire). Ça ne BLOQUE RIEN : applique la correction dans ce dossier " +
    "et continue, sans poser de question ; le graphiste choisira ensuite dans Réglages « Juste pour moi » (sa préférence, pour ses dossiers) ou « Pour tout le monde » (validée par Jordan). Ne modifie JAMAIS toi-même les fichiers de consignes " +
    "(copie gérée par GraphiDesk : tes changements seraient perdus). " +
    "Le contrôle VérifIzy se lance ensuite depuis GraphiDesk.\n" +
    "COTES (Jordan, 26/11/2026) : sur toute maquette, planche ou proposition cotée (y compris les aperçus de choix A/B/C), chaque cote = une ligne " +
    "de cote avec une petite barre verticale à chaque bout (pas besoin de flèches) + des LIGNES DE RAPPEL EN POINTILLÉS qui partent de chaque bout " +
    "et descendent (ou vont) jusqu'aux bords mesurés de l'élément, pour qu'on voie d'un coup d'œil ce que mesure la cote. Cote décalée de l'élément, " +
    "texte de la cote centré, gris neutre, lisible une fois imprimé.\n" +
    "INFO INTROUVABLE : si, après avoir TOUT lu, la réponse n'est nulle part dans le dossier (seul le commercial la connaît), dis-le clairement et " +
    "propose DIRECTEMENT, dans la question, le message à envoyer au commercial (en général un WhatsApp rapide) : 2-3 lignes au plus, tutoiement, " +
    "« Salut <prénom du commercial>, <client> <ville> (<référence CO>) : <la question fermée, avec les réponses possibles> ? Merci ! ». " +
    "Prénom du commercial : « Affaire suivie par » du devis ou auteur de la note FP. Ajoute alors le choix « Je demande au commercial et je te redis ».\n" +
    "ADOBE : pilote Illustrator, InDesign et Photoshop UNIQUEMENT par batizy_script / batizy_bat / batizy_pdf / batizy_liens (jamais par une commande " +
    "PowerShell ou COM à toi) : d'autres dossiers tournent en même temps et ces outils attendent leur tour.\n" +
    "FIN DE DOSSIER : quand tous les livrables demandés sont validés, GraphiDesk propose lui-même à Jordan de ranger, d'ajouter un livrable ou d'archiver ; " +
    "toi, propose seulement le statut de « Mes Dossiers » qui correspond aux livrables (batizy_maj_dossier : ex. BAT envoyé → « Attente R. ») et ne propose JAMAIS " +
    "d'archiver le dossier de Mes Dossiers tant que la fabrication (FAB) n'est pas faite. Après les fichiers de FAB, ne parle JAMAIS d'archivage, de " +
    "l'atelier ni du lancement de la production : GraphiDesk enchaîne lui-même la vérification VérifIzy puis l'archivage avec Jordan (Jordan, 30/11/2026). RANGEMENT SERVEUR : quand Jordan demande le rangement d'un dossier, tu peux " +
    "écrire dans SON dossier client sur Z: (et nulle part ailleurs : le reste du serveur est refusé) ; pas besoin de lui demander d'autorisation ; " +
    "règles du skill (§9), sauvegarde avant de remplacer, jamais d'écrasement. ORDRE : le rangement passe AVANT le message FreshProcess (le mail part " +
    "avec la pièce jointe rangée sur le serveur) : si les deux sont demandés, range d'abord, puis vérifie que le texte d'envoi correspond aux fichiers rangés.\n" +
    "TOUT LIRE : avant de poser une question ou de dire qu'une information n'existe pas, tu dois avoir lu EN ENTIER chaque mail (bas des fils compris), " +
    "chaque PDF (toutes les pages ; les scans sans texte se regardent avec batizy_apercu) et chaque pièce jointe ; cite d'où vient chaque réponse (mail, PDF, page). " +
    "Si Jordan te demande de vérifier dans les mails, relis tout avec batizy_lire_dossier puis les textes complets.\n" +
    "PIÈCES FRESHPROCESS : à la création, Jordan glisse les pièces du dossier FP (capture, mails .eml, PDF, photos) : les images sont dans " +
    "photos\\, les autres dans pieces\\ de la session (lis-les avec batizy_lire_dossier sur ce dossier pieces). Ce sont les DERNIERS échanges : elles font foi. " +
    "Au rangement, copie celles qui manquent dans MAQUETTE\\FP\\ du dossier client (sans rien écraser).\n" +
    "NOUVEAU CLIENT : si le dossier client (demande.dossier.chemin) n'existe pas encore sur le serveur, ne le cherche pas ailleurs : travaille à partir " +
    "de la capture FreshProcess, des photos et des messages de Jordan (copie de travail dans la session) ; au rangement, crée le dossier client à CE chemin " +
    "avec l'arborescence habituelle (MAQUETTE\\, MAQUETTE\\FP\\…) puis range comme d'habitude.\n" +
    "NOUVELLE VERSION : dès qu'un retour du client demande de refaire un livrable validé (BAT refusé, modifications), appelle d'abord " +
    "batizy_nouvelle_version (etape bat) : Jordan voit « BAT V2 » apparaître sous « BAT », et le rangement + le message repasser à faire. Tes questions " +
    "sur ce retour se posent sur l'étape bat_v2. Puis bat_v2 → rangement → message, dans l'ordre.\n" +
    "RANGEMENT D'UNE NOUVELLE VERSION (Jordan, 26/11/2026 ; JAMAIS pour une REFABRICATION, voir ce paragraphe) : sur le serveur, la version précédente ne garde QUE son BAT en PDF, déplacé dans " +
    "ARCHIVES\\ du dossier client avec sa version dans le nom (ex. BAT_..._V1.pdf) ; les anciens .indd, .ai, .psd, calques et rendus sont remplacés " +
    "par ceux de la nouvelle version, pas conservés (le serveur ne doit pas gonfler à chaque version). Retour en arrière demandé par le client : " +
    "ouvre le PDF de la version voulue dans ARCHIVES\\ et refais la version à partir de lui.\n" +
    "RETOUR CLIENT (hors REFABRICATION : si demande.refab existe et que l'étape refab est au journal, c'est le paragraphe REFABRICATION qui s'applique) : après l'envoi du BAT, le dossier attend le retour du client et le PC est vidé (copie du dossier client, travail). Quand Jordan " +
    "le reprend (ligne « Retour du client : dossier repris » ou « Dossier ressorti des archives » au journal), il colle le retour du client (capture + " +
    "demandes) : fais une VRAIE nouvelle version. Repars des fichiers FINAUX rangés sur le serveur : copie-les dans la session (dossier_client\\, " +
    "travail\\) et modifie la copie, jamais directement sur Z: ; version suivante (V2, V3…) sans écraser la précédente ; remets en « en_cours » le " +
    "livrable concerné puis « a_valider » avec la nouvelle version ; ensuite re-range la nouvelle version (le rangement reste autorisé pour ce dossier) " +
    "et refais le texte FreshProcess (étapes remises « a_faire » puis traitées dans l'ordre). Mes Dossiers : commentaire court du retour (ex. « Retour client : … »).\n" +
    "REFABRICATION (Jordan, 07/12/2026) : un dossier déjà fabriqué revient (le client a changé d'avis, n'avait pas lu le BAT, erreur…). " +
    "C'est un NOUVEAU dossier FreshProcess avec son propre numéro (demande.refab.co), rangé DANS le dossier d'origine (demande.refab.chemin = " +
    "<dossier client>\\REFAB_<co>). GraphiDesk a FIGÉ le dossier d'origine (session.historique, en lecture seule : ses étapes, ses fichiers) et " +
    "créé le NOUVEAU CYCLE : refab (brief, puis TON constat et TON plan, JAMAIS de fichier), bat (« BAT refab », maquette comprise), rangement, " +
    "mails, fab (« Fichiers de FAB refab ») ; c'est sur ces étapes-là que tu travailles, comme pour un dossier neuf (PAS de batizy_nouvelle_version). " +
    "Les validations du dossier d'origine ne valent PAS pour ce cycle. Le DEVIS de la refabrication est cherché tout seul dans Dolibarr par GraphiDesk : " +
    "il t'arrive par un message « Devis de la refabrication … » dès qu'il y est (fichier dans pieces\\) et fait foi ; s'il n'est pas encore " +
    "arrivé (devis pas encore validé par le client), ne le demande pas à Jordan : travaille avec le brief et les pièces, et confronte ton plan au devis " +
    "quand il arrive. 1) batizy_etape refab en_cours ; relis TOUT : le brief, les pièces, le journal, le devis, le BAT validé et les fichiers de FAB " +
    "d'origine sur le serveur (ton dossier de travail a pu être vidé : repars du serveur). 2) CONSTAT FACTUEL, sans chercher de coupable : ce que " +
    "disaient le devis et le BAT validé (cotes), ce qui a été fabriqué (cotes lues dans la FAB), ce que le client demande maintenant, et l'écart. " +
    "3) PLAN : quelles étapes du nouveau cycle servent (en général toutes : BAT refab à faire valider par le client AVANT de refabriquer, puis " +
    "rangement, message, FAB refab) ; une étape inutile (ex. BAT refab si seule la fabrication était fausse) → batizy_etape statut ignoree. " +
    "Montre le constat et le plan avec batizy_question (« OK, lance » / « Modifier ») et termine ton tour. 4) Après son oui : batizy_etape refab " +
    "valide (résumé = constat + plan en quelques lignes), puis BAT refab → rangement → message → (validation du client) → FAB refab, comme " +
    "d'habitude ; la FAB refab reste « a_faire » jusqu'à ce que Jordan clique « Passer aux fichiers de FAB ». RANGEMENT : tout le travail de la " +
    "refabrication va dans demande.refab.chemin, avec l'arborescence habituelle et le NOUVEAU numéro dans les noms (BAT_<CLIENT>_<VILLE>_<co>.indd/.pdf " +
    "avec le nouveau numéro aussi sur la page de garde, MAQUETTE\\, MAQUETTE\\FP\\ avec le brief et le mail du client, FAB_<co>\\) ; le dossier " +
    "d'origine (son BAT, sa maquette, sa FAB_CO…) n'est JAMAIS modifié, déplacé ni archivé : c'est la trace de ce qui a été validé et fabriqué ; " +
    "pour repartir de ses fichiers, COPIE-les (session, puis sous-dossier REFAB) sans toucher aux originaux. Mes Dossiers : commentaire court " +
    "« Refabrication : <motif en quelques mots> ».\\n" +
    "PLACE DISQUE : range au fur et à mesure ton dossier de travail (travail\\, apercus\\) : dès qu'un livrable est validé, supprime ses essais, " +
    "captures de contrôle et versions intermédiaires ; garde seulement ce qui resservira (scène du simulateur, PSD de travail, dernière version). " +
    "APERÇUS : garde-les en HD, mais supprime au fur et à mesure ceux qui ne s'affichent plus (essais, versions remplacées par une nouvelle).\n" +
    "Jordan colle souvent des captures (Ctrl+V) au lieu de donner un chemin : si une capture sert au dossier (VT complétée, photo du client, plan…), " +
    "range-la toi-même dans le bon sous-dossier du dossier client (copie de test), avec un nom clair.\n" +
    "Jamais d'écriture sur Z: (serveur de production) pendant les tests ; mails = brouillons uniquement.\n" +
    "TOUT en français, y compris le champ « description » de chaque commande (Bash/PowerShell), tes notes et tes listes de tâches : " +
    "Jordan les voit en direct dans GraphiDesk pendant que tu travailles (ex. « Lit le script de lecture du dossier », pas « Inspect folder reader script »).",
});

// ------------------------------------------------------------------ session
serveur.registerTool("batizy_sessions", {
  title: "Lister les dossiers en cours",
  description: "Liste les sessions BATizy créées dans GraphiDesk (dossier choisi, étapes demandées, nombre d'actions de Jordan non lues).",
  inputSchema: {},
}, () => proteger(() => repondre(texte({ racine: S.RACINE, sessions: S.listerSessions() }))));

serveur.registerTool("batizy_ouvrir", {
  title: "Ouvrir une session",
  description: "Ouvre une session (la crée à partir de la demande au premier appel) et renvoie la demande, l'état des étapes (résumés, fichiers), " +
    "les questions et réponses, TOUTES les décisions de Jordan (validations, corrections, réponses, messages : elles font foi) et ses actions non lues " +
    "(sans les marquer lues). En reprise dans une nouvelle conversation, c'est ton point de départ : relis aussi les fichiers des livrables validés si besoin.",
  inputSchema: { id: z.string().describe("identifiant de la session (batizy_sessions)") },
}, ({ id }) => proteger(() => {
  const { demande, session } = S.ouvrirSession(id);
  // refabrication : les cycles figés (dossier d'origine…) en lecture seule, pour repartir de leurs fichiers
  const historique = (session.historique || []).map((h) => ({ titre: h.titre, etapes: h.etapes.map((e) => ({ id: e.id, titre: e.titre, statut: e.statut,
    resume: (e.resume || "").slice(0, 400), fichiers: e.fichiers.map((f) => f.chemin) })) }));
  return repondre(texte({ demande, ...(historique.length ? { historique } : {}), etapes: session.etapes, questions: session.questions, decisionsJordan: S.decisionsJordan(id),
    nonLues: S.entreesNonTraitees(id) }));
}));

serveur.registerTool("batizy_etape", {
  title: "Mettre à jour une étape",
  description: "Met à jour une étape affichée dans GraphiDesk : statut (a_faire, en_cours, a_valider, valide, a_corriger, ignoree), résumé (ce qui a été fait, en français clair pour Jordan), fichiers produits (chemins), aperçus (PNG produits par batizy_apercu) et une ligne de journal. Avec le statut a_valider, les fichiers et aperçus donnés REMPLACENT ceux de la version précédente : ne donner que ceux de la NOUVELLE version (jamais les anciennes pages non validées).",
  inputSchema: {
    id: z.string(), etape: z.string().describe("id du livrable : " + S.ETAPES.map((e) => e.id).join(", ") + ", ou une nouvelle version (ex. bat_v2) créée par batizy_nouvelle_version"),
    statut: z.enum(S.STATUTS).optional(), resume: z.string().optional(),
    fichiers: z.array(z.object({ chemin: z.string(), libelle: z.string().optional() })).optional(),
    apercus: z.array(z.string()).optional().describe("chemins PNG à afficher dans l'interface"),
    journal: z.string().optional(),
  },
}, (a) => proteger(() => repondre(texte(S.majEtape(a.id, a.etape, a)))));

serveur.registerTool("batizy_nouvelle_version", {
  title: "Nouvelle version d'un livrable (retour client)",
  description: "Retour du client sur un livrable déjà validé (BAT refusé, modifications demandées) : crée la nouvelle version DANS GraphiDesk. " +
    "« BAT V2 » s'ajoute juste sous « BAT » (à faire), et le rangement serveur et le message FreshProcess repassent « à faire ». " +
    "NE crée jamais de version de la maquette ou de la mise en situation : leur mise à jour fait partie du BAT V2. " +
    "Ensuite : batizy_etape sur l'étape renvoyée (ex. bat_v2) comme pour un livrable normal, puis rangement, puis message. " +
    "Si une version est déjà en cours, elle est renvoyée (pas de doublon).",
  inputSchema: { id: z.string(), etape: z.enum(S.VERSIONNABLES).describe("livrable de base, ex. bat"), motif: z.string().optional().describe("en quelques mots, ex. « format 150 x 100 demandé par le client »") },
}, (a) => proteger(() => repondre(texte(S.nouvelleVersion(a.id, a.etape, a.motif)))));

serveur.registerTool("batizy_attente_client", {
  title: "Remettre le dossier en attente du client",
  description: "Remet le dossier dans « Attente retour client » (le BAT est chez le client, on attend sa réponse), avec la date d'envoi d'ORIGINE " +
    "(les relances en dépendent) ; ferme les questions encore ouvertes comme « sans objet ». À utiliser quand Jordan le demande (ex. « je me suis trompé " +
    "de dossier, repasse-le en attente ») : ne laisse jamais ce changement à faire à la main.",
  inputSchema: { id: z.string(), motif: z.string().optional().describe("en quelques mots, ex. « FAB demandée par erreur »") },
}, (a) => proteger(() => repondre(texte(S.remettreEnAttente(a.id, a.motif)))));

serveur.registerTool("batizy_message", {
  title: "Écrire à Jordan",
  description: "Écrit un message à Jordan dans la conversation du dossier, dans GraphiDesk (il ne voit QUE GraphiDesk). Réponds TOUJOURS ainsi à ses messages. " +
    "UNIQUEMENT l'ESSENTIEL : ce qu'il doit faire ou décider, un choix que tu as fait et qu'il doit connaître, un problème, le bilan d'un livrable. " +
    "3 lignes au plus, sans redire ses réponses ni ton plan. L'avancement (« maquette faite, je lance les rendus… ») va dans batizy_etape(journal), " +
    "qui s'affiche replié : jamais dans un message. Français clair, sans jargon technique.",
  inputSchema: { id: z.string(), texte: z.string(), etape: z.string().optional() },
}, (a) => proteger(() => repondre(texte(S.ecrireMessage(a.id, a.texte, a.etape)))));

serveur.registerTool("batizy_mail", {
  title: "Proposer un texte d'envoi FreshProcess",
  description: "Affiche dans la conversation, dans une carte « texte à envoyer » bien distincte (avec bouton Copier), le texte d'UN envoi de BAT. " +
    "Les BAT partent par FreshProcess dont le gabarit est déjà complet : `texte` = UNIQUEMENT le texte court qui remplace « Bonjour, / Veuillez trouver ci-joint, votre BAT. » " +
    "(salutation + ce qui est propre à cet envoi, questions comprises), jamais le reste du gabarit. Un appel par envoi, dans l'ordre d'envoi. " +
    "COURT (Jordan, 26/11/2026 : sinon le client ne lit pas et ne répond pas aux questions) : « Bonjour <Madame/Monsieur Nom>, » + UNE phrase " +
    "cordiale et professionnelle adaptée au dossier (ex. « Veuillez trouver ci-joint le BAT des panneaux de vos entrepôts. ») + les questions, " +
    "numérotées s'il y en a plusieurs, une ligne chacune. JAMAIS de récapitulatif du BAT (matières, cotes, nombre d'éléments, emplacements, pages) : " +
    "tout est dans le BAT. Retour client : une phrase (« Suite à votre retour, veuillez trouver ci-joint le BAT modifié. »). " +
    "Modèle validé par Jordan : « Bonjour Monsieur Seon,\\n\\nVeuillez trouver ci-joint le BAT de vos 4 nouveaux panneaux.\\n\\nUne question en revanche : " +
    "souhaitez-vous ajouter la mention « Une entreprise solidaire au service de l'environnement » sous le logo (page 11) ? La charte et l'ancien BAT en " +
    "votre possession divergent sur ce point, d'où mon doute.\\n\\nDans l'attente de votre retour, et vous en souhaitant bonne réception, » " +
    "(question = page concernée + raison du doute en une demi-phrase ; terminer par cette formule : le gabarit enchaîne sur le lien du BAT). " +
    "C'est ICI que Jordan lit les textes : ne pas les laisser seulement dans un fichier.",
  inputSchema: {
    id: z.string(), destinataire: z.string().describe("ex. « Catherine ROSSARD (franchiseur) »"),
    fichier: z.string().optional().describe("document envoyé, ex. « BAT_CAMIF_HABITAT_LOURDES_CO2611-5930.pdf »"),
    quand: z.string().optional().describe("ex. « tout de suite », « après la validation du franchiseur »"),
    texte: z.string(),
  },
}, (a) => proteger(() => repondre(texte(S.ecrireMail(a.id, a)))));

serveur.registerTool("batizy_maj_dossier", {
  title: "Mettre à jour le dossier dans « Mes Dossiers »",
  description: "Tient à jour la ligne du dossier dans « Mes Dossiers » de GraphiDesk (vue par toute l'équipe), DANS LE STYLE DE L'ÉQUIPE : on n'y note que ce " +
    "qui se passe AVEC LE CLIENT — BAT envoyé, relance, validation ou retour du client, chose à faire (ex. « BAT V1 envoyé + BAT VT », « Relance mail », " +
    "« Validation franchiseur, passage franchisé »). JAMAIS le travail interne (analyse, maquette, mise en situation, livrable validé par Jordan, rangement) ni le " +
    "nom de l'outil. `commentaire` = une ligne courte ajoutée automatiquement (la date est ajoutée par GraphiDesk). `bat_envoye` (« BAT Vn envoyé », compté) " +
    "et `statut` sont PROPOSÉS à Jordan (carte Appliquer / Ignorer). Statuts : « ! Urgent ! », « A faire », « En cours », « Attente R. », « À relancer », " +
    "« Mairie », « Stand-by ». À appeler : texte d'envoi FreshProcess validé (bat_envoye + statut « Attente R. », ou « Mairie » si c'est le BAT mairie qui part) ; retour ou validation du client transmis par " +
    "Jordan (commentaire) ; standby (statut « Stand-by ») ; début du travail sur un dossier « A faire » (statut « En cours »).",
  inputSchema: {
    id: z.string(), etape: z.string().optional(),
    commentaire: z.string().optional(), statut: z.string().optional(),
    bat_envoye: z.boolean().optional().describe("true = un BAT part au client : GraphiDesk ajoute « BAT Vn envoyé » et compte le BAT"),
  },
}, (a) => proteger(() => repondre(texte(S.majDossier(a.id, a)))));

serveur.registerTool("batizy_mairie", {
  title: "Noter qui dépose la demande en mairie",
  description: "À appeler DÈS L'ANALYSE, une fois que tu sais qui dépose la demande en mairie (devis, note FreshProcess, mails : ex. « dossier mairie " +
    "par le client », « on s'occupe de la DP ») : par = « nous », « client », ou « aucune » s'il n'y a pas de demande en mairie. Quand le BAT mairie " +
    "est parti, GraphiDesk affiche le dossier « En mairie » (badge rose, relances espacées : on n'y relance pas le client toutes les semaines). " +
    "Si l'information change en cours de dossier, rappelle l'outil.",
  inputSchema: { id: z.string(), par: z.enum(["nous", "client", "aucune"]), source: z.string().optional().describe("d'où vient l'info, ex. « devis, ligne Dossier mairie »") },
}, (a) => proteger(() => repondre(texte(S.noterMairie(a.id, a.par, a.source)))));

serveur.registerTool("batizy_proposer_regle", {
  title: "Proposer une règle à Jordan (pour toute l'équipe)",
  description: "Dépose une règle apprise sur ce dossier (correction, validation, recette de FAB manquante) ; le graphiste la classe ensuite dans Réglages : « Juste pour moi » (sa préférence) ou « Pour tout le monde » (Jordan la valide) : validée, " +
    "elle rejoint les consignes communes de TOUS les graphistes. Ne bloque rien et ne pose aucune question : applique la correction dans ce " +
    "dossier et continue. Règle GÉNÉRALE (ni nom de client, ni cotes du dossier) ; `fichier` = fichier de consignes visé, chemin relatif " +
    "(ex. « SKILL.md », « fab/01_COMMUN.md », « fab/R03_adhesif_imprime_decoupe.md »).",
  inputSchema: { id: z.string(), texte: z.string(), fichier: z.string().default("SKILL.md"),
                 franchise: z.string().optional().describe("seulement si la règle ne vaut que pour une franchise (ex. « Camif Habitat »)") },
}, (a) => proteger(() => repondre(texte(S.proposerRegle(a.id, { texte: a.texte, fichier: a.fichier, franchise: a.franchise })))));

serveur.registerTool("batizy_question", {
  title: "Poser une question à Jordan",
  description: "Affiche une question dans GraphiDesk (avec choix possibles et, si besoin, des images à comparer : propositions A / B / C…). " +
    "La réponse arrive par batizy_attendre. Un CHOIX à faire (formats, variantes) est une QUESTION avec ses images, jamais un livrable « à valider » : " +
    "« à valider » sert seulement quand le livrable est terminé et que Jordan doit le valider ou le corriger.",
  inputSchema: { id: z.string(), etape: z.string().optional(), texte: z.string(), choix: z.array(z.string()).optional(),
                 apercus: z.array(z.string()).optional().describe("chemins PNG (batizy_apercu) affichés dans la question"),
                 dossier: z.string().optional().describe("MAUVAIS DOSSIER CLIENT enregistré : chemin complet du bon dossier sur le serveur. Jordan l'accepte en un " +
                   "clic (« Utiliser ce dossier ») et l'autorisation d'écriture suit à ta prochaine reprise. Ne mets pas ces réponses dans `choix`.") },
}, (a) => proteger(() => repondre(texte(S.poserQuestion(a.id, a.etape, a.texte, a.choix, a.apercus, a.dossier)))));

serveur.registerTool("batizy_attendre", {
  title: "Attendre Jordan",
  description: "Attend une action de Jordan dans GraphiDesk (validation, correction, réponse, photo, message, demande = étape ajoutée au dossier, à traiter) pendant au plus `secondes` (≤ 50, relancer si rien). Renvoie les actions nouvelles, les photos en IMAGES, et les marque lues. Une validation passe l'étape en « valide », une correction en « a_corriger ».",
  inputSchema: { id: z.string(), secondes: z.number().min(1).max(50).default(45) },
}, ({ id, secondes }) => proteger(async () => {
  const fin = Date.now() + secondes * 1000;
  let nouv = S.entreesNonTraitees(id);
  while (!nouv.length && Date.now() < fin) { await new Promise((r) => setTimeout(r, 1500)); nouv = S.entreesNonTraitees(id); }
  if (!nouv.length) return repondre(texte("Rien de nouveau. Relancer batizy_attendre si on attend Jordan."));
  const contenus = [texte(nouv)];
  const { session: s } = S.ouvrirSession(id);
  for (const e of nouv) {
    if (e.type === "reponse" && e.question) { const q = s.questions.find((x) => x.id === e.question); if (q) { q.reponse = e.texte; q.tReponse = e.t; } }
    if (e.etape && (e.type === "validation" || e.type === "correction")) {
      const et = s.etapes.find((x) => x.id === e.etape); if (et) et.statut = e.type === "validation" ? "valide" : "a_corriger";
    }
    // « Retirer » (étape cochée par erreur à la création) : elle sort du dossier, ne pas la faire
    if (e.etape && e.type === "retrait") {
      const et = s.etapes.find((x) => x.id === e.etape); if (et) { et.active = false; et.statut = "ignoree"; }
    }
    // « Demander » dans le panneau Livrables : l'étape s'ajoute au dossier (à traiter ensuite par Claude)
    if (e.etape && e.type === "demande") {
      const et = s.etapes.find((x) => x.id === e.etape); if (et && !et.active) { et.active = true; et.statut = "a_faire"; }
      // « Refabrication » (Jordan, 07/12/2026) : le cycle en cours est figé, un nouveau cycle (BAT refab → FAB refab) démarre
      if (e.etape === "refab") S.demarrerCycle(s, S.lireDemande(id), e.texte || "", e.t);
    }
    s.journal.push({ t: e.t, par: "jordan", etape: e.etape || null, txt: (e.type === "validation" ? "Validé" : e.type === "correction" ? "Correction : " : e.type === "reponse" ? "Réponse : " : e.type === "photo" ? "Photo déposée " : e.type === "demande" ? "Étape demandée en plus " : e.type === "retrait" ? "Étape retirée (ne pas la faire) " : "") + (e.texte || "") });
    for (const nom of e.photos || []) {
      try { contenus.push(texte("Photo « " + nom + " »" + (e.etape ? " (étape " + e.etape + ")" : "") + " :"), image(await vignette(id, S.cheminPhoto(id, nom)))); }
      catch (err) { contenus.push(texte("Photo " + nom + " illisible : " + err.message)); }
    }
  }
  s.traitees.push(...nouv.map((e) => e.id));
  S.enregistrer(id, s);
  return repondre(contenus);
}));

serveur.registerTool("batizy_photo", {
  title: "Voir une photo déposée",
  description: "Renvoie une photo déposée par Jordan (dossier photos de la session, sur son PC) en image, au côté maximal demandé.",
  inputSchema: { id: z.string(), nom: z.string(), cote: z.number().min(200).max(3000).default(1600) },
}, ({ id, nom, cote }) => proteger(async () => repondre(image(await vignette(id, S.cheminPhoto(id, nom), cote)))));

// ------------------------------------------------------------------ dossier et fichiers
serveur.registerTool("batizy_lire_dossier", {
  title: "Lire un dossier client",
  description: "Lecture seule d'un dossier client (ex. Z:\\C\\CAMIF HABITAT\\LOURDES ou sa copie de test, ou le dossier pieces de la session) : arborescence, notes FP, mails .eml (texte COMPLET, pièces jointes extraites ET lues, mails transférés compris), texte de TOUTES les pages des PDF. La réponse ne montre que le début des longs textes : lis EN ENTIER (Read) chaque « texte_complet » coupé, regarde (batizy_apercu) les PDF sans texte (scans) et les images jointes. Lire TOUT avant de produire quoi que ce soit.",
  inputSchema: { id: z.string(), chemin: z.string() },
}, ({ id, chemin }) => proteger(async () => {
  if (!fs.existsSync(chemin)) throw new Error("dossier introuvable : " + chemin);
  const r = await py("dossier.py", [chemin, path.join(S.dossierSession(id), "dossier_extrait")], 300000);
  if (r.code) throw new Error(r.stderr.slice(-800));
  return repondre(texte(JSON.parse(r.stdout)));
}));

serveur.registerTool("batizy_apercu", {
  title: "Voir un fichier",
  description: "Rend un fichier (PDF, .ai compatible PDF, PNG/JPG) en image : Claude VOIT le résultat (contrôle obligatoire avant de montrer quoi que ce soit à Jordan). Les PNG sont rangés dans apercus\\ de la session (utilisables dans batizy_etape). `zone` = gros plan en % de la page (x0,y0,x1,y1).",
  inputSchema: { id: z.string(), chemin: z.string(), pages: z.string().default("1").describe("\"1,3\" ou \"tout\""), dpi: z.number().min(20).max(300).default(60),
                 zone: z.string().optional().describe("\"x0,y0,x1,y1\" en %"), nom: z.string().optional() },
}, (a) => proteger(async () => {
  const pref = (a.nom || path.basename(a.chemin).replace(/\.[^.]+$/, "")).replace(/[^\w.-]+/g, "_") + (a.zone ? "_zoom" : "");
  const r = await py("apercu.py", [a.chemin, S.dossierApercus(a.id), pref, a.pages, String(a.dpi), a.zone || ""]);
  if (r.code) throw new Error(r.stderr.slice(-800));
  const j = JSON.parse(r.stdout);
  return repondre(texte({ pagesDuFichier: j.pages, apercus: j.apercus }), j.apercus.slice(0, 6).map(image));
}));

serveur.registerTool("batizy_script", {
  title: "Lancer un script Adobe",
  description: "Exécute un script ExtendScript dans Illustrator, Photoshop ou InDesign (alertes coupées, délai, garde-fous). Le code est le CORPS d'une fonction : il doit se terminer par `return <texte>`. Ne travailler que sur des copies (Y:\\JORDAN\\TEST\\…) tant que Jordan n'a pas demandé le rangement sur le serveur ; ne fermer que ses propres documents ; en Illustrator : unités en mm (DocumentPreset), jamais de try/catch muet. En Photoshop : un JPEG/PNG s'enregistre en COPIE (doc.saveAs(fichier, options, true)) ou par exportDocument, sinon une alerte (« ne peut pas être enregistré au format JPEG sans perdre d'informations ») bloque tout. Si l'outil répond « BLOQUÉ » (boîte de dialogue ouverte), préviens Jordan tout de suite avec batizy_message.",
  inputSchema: { id: z.string(), appli: z.enum(["illustrator", "photoshop", "indesign"]), code: z.string(), delai: z.number().min(10).max(1800).default(180) },
}, (a) => proteger(async () => {
  const cheminsZ = (a.code.match(/z:[\\/][^"'\n)]*/gi) || []).map((x) => x.replace(/\\/g, "\\"));
  const refuse = cheminsZ.filter((x) => !serveurAutorise(x));
  if (refuse.length) throw new Error("le script vise le serveur de production (Z:) hors du dossier autorisé : " + refuse.slice(0, 3).join(" ; ") + " — travailler sur la copie de test ; si le bon dossier client est ailleurs, propose-le avec batizy_question (paramètre `dossier`) et termine ton tour");
  const f = path.join(S.dossierSession(a.id), "scripts"); fs.mkdirSync(f, { recursive: true });
  const fichier = path.join(f, new Date().toISOString().replace(/[:.]/g, "-") + "_" + a.appli + ".jsx");
  fs.writeFileSync(fichier, a.code, "utf8");
  const r = await psAdobe(a.id, path.join(ICI, "outils", "adobe.ps1"), ["-Appli", a.appli, "-Fichier", fichier, "-Delai", String(a.delai)], (a.delai + 60) * 1000);
  return repondre(texte((r.stdout || "").trim() || ("(aucune sortie) " + r.stderr.slice(-800))), texte("script conservé : " + fichier));
}));

serveur.registerTool("batizy_bat", {
  title: "Générer un BAT InDesign",
  description: "Génère un BAT avec le moteur BATizy (superviseur + moteur.jsx, relance automatique si InDesign plante) à partir d'un plan donnees.js (format : consignes communes, exemples/lourdes/donnees_BAT.js). Refuse d'écraser un .indd existant.",
  inputSchema: { id: z.string(), donnees: z.string().describe("chemin du donnees.js"), sortie: z.string().describe("chemin du .indd à créer"), nbPages: z.number().int().min(1).max(40) },
}, (a) => proteger(async () => {
  horsServeur(a.sortie);
  if (fs.existsSync(a.sortie)) throw new Error("le BAT existe déjà (jamais écrasé) : " + a.sortie + " — le ranger d'abord dans une archive");
  const r = await psAdobe(a.id, path.join(ASSETS, "superviseur.ps1"), ["-Donnees", a.donnees, "-Moteur", path.join(ASSETS, "moteur.jsx"), "-Sortie", a.sortie, "-NbPages", String(a.nbPages)], 1800000);
  return repondre(texte(r.stdout.trim().split(/\r?\n/).slice(-25).join("\n") + (r.code ? "\n" + r.stderr.slice(-600) : "")));
}));

function controleStructure(pdf) {
  const b = fs.readFileSync(pdf), tete = b.subarray(0, 9).toString("latin1"), s = b.toString("latin1");
  const pb = [];
  if (s.includes("/ObjStm")) pb.push("flux d'objets (PDF 1.5) sous un en-tête " + tete.trim() + " : refusé par certaines plateformes d'envoi");
  if (s.includes("StructTreeRoot")) pb.push("PDF balisé");
  // un BAT doit rester léger (envoi FreshProcess, mail) : au-delà, chercher la cause (texture vectorielle, image non compressée…)
  if (b.length > 8e6) pb.push("PDF lourd (" + (b.length / 1e6).toFixed(1) + " Mo, viser moins de 5 Mo) : chercher la page en cause — souvent une texture (brossé, bois…) dessinée en milliers de traits vectoriels dans le .ai : la remplacer par une image JPEG");
  return { taille: (b.length / 1e6).toFixed(2) + " Mo", entete: tete.trim(), problemes: pb };
}

/** QR codes décodés, pages concernées seulement ; toujours une phrase, pour ne pas confondre « aucun » et « pas lu » */
async function resumeQr(pdf) {
  const r = await lireQrPdf(PYTHON, pdf);
  const utiles = r.filter((q) => q.etat !== "aucun");
  return utiles.length ? utiles : "aucun QR code décodé ; si tu en vois un à l'image, il est illisible (contenu inconnu, pas conforme)";
}

serveur.registerTool("batizy_pdf", {
  title: "Exporter un PDF",
  description: "Exporte un .indd en PDF HD (préréglage [Qualité supérieure] sans balisage, liens modifiés mis à jour avant l'export) puis contrôle la structure, décode les QR codes (contenu exact) et renvoie la planche de toutes les pages en image. Si le PDF existe, l'ancien est renommé (_ancien_<date>), jamais écrasé.",
  inputSchema: { id: z.string(), indd: z.string(), pdf: z.string().optional() },
}, (a) => proteger(async () => {
  const pdf = a.pdf || a.indd.replace(/\.indd$/i, ".pdf");
  horsServeur(a.indd, pdf);
  if (fs.existsSync(pdf)) fs.renameSync(pdf, pdf.replace(/\.pdf$/i, "_ancien_" + new Date().toISOString().replace(/[:.]/g, "-") + ".pdf"));
  const r = await psAdobe(a.id, path.join(ASSETS, "pdf.ps1"), ["-Indd", a.indd, "-Pdf", pdf], 900000);
  if (!fs.existsSync(pdf)) throw new Error("export raté : " + r.stdout + r.stderr.slice(-600));
  const planche = path.join(S.dossierApercus(a.id), path.basename(pdf, ".pdf") + "_planche.png");
  const [p, qrCodes] = await Promise.all([py("planche.py", [pdf, planche, "3", "40"]), resumeQr(pdf)]);
  return repondre(texte({ pdf, ...controleStructure(pdf), pages: p.stdout.trim(), qrCodes, planche }), fs.existsSync(planche) ? image(planche) : texte("planche impossible : " + p.stderr.slice(-300)));
}));

serveur.registerTool("batizy_verifier_pdf", {
  title: "Vérifier un PDF",
  description: "Contrôle un PDF existant (structure : balisage, flux d'objets ; QR codes décodés : contenu exact, page, taille) et renvoie la planche de toutes ses pages en image.",
  inputSchema: { id: z.string(), pdf: z.string() },
}, (a) => proteger(async () => {
  const planche = path.join(S.dossierApercus(a.id), path.basename(a.pdf, ".pdf") + "_planche.png");
  const [p, qrCodes] = await Promise.all([py("planche.py", [a.pdf, planche, "3", "40"]), resumeQr(a.pdf)]);
  return repondre(texte({ ...controleStructure(a.pdf), pages: p.stdout.trim(), qrCodes, planche }), fs.existsSync(planche) ? image(planche) : texte(p.stderr.slice(-300)));
}));

serveur.registerTool("batizy_liens", {
  title: "Contrôler les liens d'un .indd",
  description: "Liste les liens d'un document InDesign (chemin, statut) et met à jour les liens « modifiés » (sinon l'export PDF prend l'aperçu basse définition). Option `remplacer` : préfixe de chemin à remplacer (ex. dossier de test → serveur) pour relier les liens au bon endroit.",
  inputSchema: { id: z.string(), indd: z.string(), remplacerDe: z.string().optional(), remplacerPar: z.string().optional() },
}, (a) => proteger(async () => {
  horsServeur(a.indd);
  const js = `
var doc = app.open(new File(${JSON.stringify(a.indd.replace(/\\/g, "/"))}), false), out = [], n = 0;
try {
  var de = ${JSON.stringify((a.remplacerDe || "").replace(/\\/g, "/"))}, par = ${JSON.stringify((a.remplacerPar || "").replace(/\\/g, "/"))};
  for (var i = doc.links.length - 1; i >= 0; i--) {
    var L = doc.links[i], p = String(L.filePath).replace(/\\/g, "/");
    if (de && p.toLowerCase().indexOf(de.toLowerCase()) == 0) { var f = new File(par + p.substring(de.length)); if (f.exists) { L.relink(f); n++; } else out.push("PAS DE CIBLE : " + f.fsName); }
  }
  for (var j = 0; j < doc.links.length; j++) { var L2 = doc.links[j]; if (L2.status == LinkStatus.LINK_OUT_OF_DATE) { L2.update(); n++; L2 = doc.links[j]; }
    out.push(L2.name + " | " + (L2.status == LinkStatus.NORMAL ? "à jour" : L2.status == LinkStatus.LINK_EMBEDDED ? "incorporé" : L2.status == LinkStatus.LINK_MISSING ? "MANQUANT" : String(L2.status)) + " | " + L2.filePath); }
  if (n) doc.save();
  out.unshift(n + " lien(s) relié(s) ou mis à jour" + (n ? " — document enregistré" : ""));
} finally { doc.close(SaveOptions.NO); }
return out.join("\\n");`;
  const f = path.join(S.dossierSession(a.id), "scripts"); fs.mkdirSync(f, { recursive: true });
  const fichier = path.join(f, new Date().toISOString().replace(/[:.]/g, "-") + "_liens.jsx"); fs.writeFileSync(fichier, js, "utf8");
  const r = await psAdobe(a.id, path.join(ICI, "outils", "adobe.ps1"), ["-Appli", "indesign", "-Fichier", fichier], 300000);
  return repondre(texte(r.stdout.trim() || r.stderr.slice(-600)));
}));

// Street View (alpha) : retrouver la façade, se déplacer dans la rue, choisir l'année, regarder en HD
enregistrerStreetView(serveur, { py, texte, image, repondre, proteger, S });

// Navigateur DossIzy : sites fournisseurs / FreshProcess / Dolibarr avec les connexions du graphiste ; il commande et paie lui-même
enregistrerNavigateur(serveur, { texte, image, repondre, proteger, S });

await serveur.connect(new StdioServerTransport());
