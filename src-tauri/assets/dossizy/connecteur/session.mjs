// Stockage LOCAL des sessions BATizy (tests) — partagé entre GraphiDesk (interface) et le serveur MCP (Claude).
//
//   Documents\GraphiDesk\batizy\<id>\
//     demande.json   écrit par GraphiDesk à la création : dossier choisi, étapes demandées, consignes
//     session.json   écrit UNIQUEMENT par le MCP : état des étapes, fichiers produits, questions, journal
//     entrees\*.json écrit UNIQUEMENT par GraphiDesk : un fichier par action de l'utilisateur
//                    (validation, correction, réponse à une question, photo, message) ; jamais modifié ensuite
//     photos\        photos déposées par l'utilisateur (restent sur SON PC, jamais sur le serveur)
//     apercus\       aperçus PNG produits par le MCP (pages de BAT, rendus…)
//
// Un seul écrivain par fichier : pas de conflit entre l'interface et Claude.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

export const RACINE = process.env.BATIZY_RACINE || path.join(os.homedir(), "Documents", "GraphiDesk", "batizy");

export const ETAPES = [
  { id: "analyse", titre: "Analyse du dossier" },
  { id: "maquette", titre: "Maquette à plat (.ai 1:10)" },
  { id: "mise_en_situation", titre: "Mise en situation (Photoshop)" },
  { id: "bat", titre: "BAT" },
  { id: "vt", titre: "BAT VT (visite technique)" },
  { id: "provisoire", titre: "BAT provisoire" },
  // après le retour de la visite technique (le BAT mairie peut aussi être demandé avant)
  { id: "bat_definitif", titre: "BAT définitif (après la visite technique)" },
  { id: "mairie", titre: "BAT mairie" },
  // le rangement AVANT le message : le mail part avec la pièce jointe rangée sur le serveur (Jordan, 26/11/2026)
  { id: "rangement", titre: "Rangement sur le serveur" },
  { id: "mails", titre: "Brouillon message FreshProcess" },
  { id: "fab", titre: "Fichiers de FAB" },
  // commande chez un fournisseur en ligne (Jordan, 16/12/2026) : panier préparé par l'IA, commandé et payé par le graphiste
  { id: "sous_traitance", titre: "Sous-traitance (commande fournisseur)" },
  // dossier déjà fabriqué qui revient (Jordan, 07/12/2026) : ajoutée par le bouton « Refabrication », jamais à la création
  { id: "refab", titre: "Refabrication" },
];
export const STATUTS = ["a_faire", "en_cours", "a_valider", "valide", "a_corriger", "ignoree"];
// Livrables qui peuvent avoir une nouvelle version après un retour client (« BAT V2 » sous « BAT ») — Jordan, 26/11/2026
export const VERSIONNABLES = ["bat", "vt", "provisoire", "bat_definitif", "mairie", "fab"];
// ce qui se refait après une nouvelle version : le rangement et le message FreshProcess
const APRES_VERSION = ["rangement", "mails"];

const maintenant = () => new Date().toISOString();
const lireJson = (f, defaut = null) => { try { return JSON.parse(fs.readFileSync(f, "utf8").replace(/^﻿/, "")); } catch { return defaut; } };
function ecrireJson(f, obj) {
  const tmp = f + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), "utf8");
  fs.renameSync(tmp, f);   // remplacement atomique : l'interface ne lit jamais un fichier à moitié écrit
}

export const dossierSession = (id) => {
  if (!/^[\w.-]+$/.test(id)) throw new Error("identifiant de session invalide : " + id);
  return path.join(RACINE, id);
};

export function listerSessions() {
  if (!fs.existsSync(RACINE)) return [];
  // dossiers techniques (_captures, _outils, _vm) : pas des dossiers clients
  return fs.readdirSync(RACINE, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith("_")).map((d) => {
    const dir = path.join(RACINE, d.name), demande = lireJson(path.join(dir, "demande.json"), {}), session = lireJson(path.join(dir, "session.json"));
    return { id: d.name, dossier: demande.dossier || null, etapes: demande.etapes || [], cree: demande.cree || null,
             demarree: !!session, nonLues: entreesNonTraitees(d.name).length };
  }).sort((a, b) => String(b.cree).localeCompare(String(a.cree)));
}

export function lireDemande(id) {
  const d = lireJson(path.join(dossierSession(id), "demande.json"));
  if (!d) throw new Error("session introuvable : " + id);
  return d;
}

export function lireSession(id) { return lireJson(path.join(dossierSession(id), "session.json")); }

// Crée l'état de la session à partir de la demande (première ouverture par Claude).
export function ouvrirSession(id) {
  const demande = lireDemande(id);
  let s = lireSession(id);
  if (!s) {
    s = { version: 1, id, demarree: maintenant(), maj: maintenant(), traitees: [], questions: [], journal: [],
          etapes: ETAPES.map((e) => ({ id: e.id, titre: e.titre, active: (demande.etapes || []).includes(e.id),
                                       statut: (demande.etapes || []).includes(e.id) ? "a_faire" : "ignoree",
                                       resume: "", fichiers: [], apercus: [] })) };
    s.journal.push({ t: maintenant(), par: "claude", etape: null, txt: "Session ouverte par Claude." });
    enregistrer(id, s);
  }
  // session créée avant l'ajout d'une étape (ex. « BAT définitif ») : l'étape manquante est ajoutée à sa place
  // (les nouvelles versions « BAT V2 »… restent juste sous leur livrable)
  if (ETAPES.some((e) => !s.etapes.some((x) => x.id === e.id))) {
    s.etapes = ETAPES.flatMap((e) => [s.etapes.find((x) => x.id === e.id)
      ?? { id: e.id, titre: e.titre, active: false, statut: "ignoree", resume: "", fichiers: [], apercus: [] },
      ...s.etapes.filter((x) => x.base === e.id).sort((a, b) => a.version - b.version)]);
    enregistrer(id, s);
  }
  // titre d'un livrable renommé depuis la création du dossier (ex. « Fichiers de FAB (bientôt) » → « Fichiers de FAB ») : mis à jour
  let renomme = false;
  for (const e of s.etapes) {
    const d = !e.base && !e.cycle && ETAPES.find((x) => x.id === e.id);
    if (d && e.titre !== d.titre) { e.titre = d.titre; renomme = true; }
  }
  if (renomme) enregistrer(id, s);
  return { demande, session: s };
}

export function enregistrer(id, s) {
  s.maj = maintenant();
  ecrireJson(path.join(dossierSession(id), "session.json"), s);
}

export function majEtape(id, etapeId, { statut, resume, fichiers, apercus, journal } = {}) {
  const { session: s } = ouvrirSession(id);
  // l'étape Refabrication = le constat et le plan, jamais un livrable (Jordan, 07/12/2026 : le BAT de refab était rangé dedans)
  if (etapeId === "refab" && s.historique?.length && (fichiers?.length || apercus?.length))
    throw new Error("l'étape refab ne contient que le constat et le plan : mets le BAT de la refabrication (et sa maquette) dans l'étape bat (« BAT refab »), " +
      "le rangement dans rangement, le texte FreshProcess dans mails, la FAB dans fab (« Fichiers de FAB refab »)");
  const e = s.etapes.find((x) => x.id === etapeId);
  if (!e) throw new Error("étape inconnue : " + etapeId + " (étapes du dossier : " + s.etapes.map((x) => x.id).join(", ") + ")");
  // le BAT définitif (ou le BAT mairie) démarre après un premier envoi : il sera rangé et envoyé à son tour (sinon le dossier ne repasse jamais
  // en « Attente retour client » après son envoi)
  if (["bat_definitif", "mairie"].includes(etapeId) && ["a_faire", "ignoree"].includes(e.statut) && ["en_cours", "a_valider"].includes(statut)) {
    for (const x of s.etapes) if (APRES_VERSION.includes(x.id) && x.active && x.statut === "valide") { x.statut = "a_faire"; x.resume = ""; x.fichiers = []; x.apercus = []; }
  }
  if (statut) { if (!STATUTS.includes(statut)) throw new Error("statut inconnu : " + statut); e.statut = statut; e.active = statut !== "ignoree"; }
  // L'analyse se valide d'elle-même dès que l'IA passe à un autre livrable (Jordan, 27/11/2026 : restée « en cours » sur tous les
  // dossiers, l'IA ne la clôt jamais, et le dossier ne passait plus en « Attente retour client » après l'envoi du BAT)
  if (etapeId !== "analyse" && ["en_cours", "a_valider", "valide"].includes(statut)) {
    const a = s.etapes.find((x) => x.id === "analyse");
    if (a && a.active && ["a_faire", "en_cours"].includes(a.statut)) a.statut = "valide";
  }
  if (resume !== undefined) e.resume = resume;
  // Nouvelle version présentée à Jordan : ses fichiers et aperçus REMPLACENT ceux de la version précédente
  // (sinon la carte « À valider » mélange les anciennes pages non validées et les nouvelles — retour de Jordan, 25/11).
  if (statut === "a_valider") { if (fichiers?.length) e.fichiers = []; if (apercus?.length) e.apercus = []; }
  for (const f of fichiers || []) { e.fichiers = e.fichiers.filter((x) => x.chemin !== f.chemin); e.fichiers.push({ ...f, t: maintenant() }); }
  for (const a of apercus || []) { if (!e.apercus.includes(a)) e.apercus.push(a); }
  // « suivi » : avancement du travail, replié dans la conversation (seuls les messages comptent pour Jordan)
  if (journal) s.journal.push({ t: maintenant(), par: "claude", etape: etapeId, type: "suivi", txt: journal });
  enregistrer(id, s);
  return e;
}

/**
 * Nouvelle version d'un livrable après un retour client : « BAT V2 » s'ajoute JUSTE SOUS « BAT » (puis V3…), à faire ;
 * le rangement et le message FreshProcess repassent « à faire » (ils seront refaits pour cette version). La maquette et la
 * mise en situation ne prennent PAS de version : leur mise à jour fait partie du BAT V2.
 */
export function nouvelleVersion(id, base, motif) {
  if (!VERSIONNABLES.includes(base)) throw new Error("pas de nouvelle version pour « " + base + " » (possible : " + VERSIONNABLES.join(", ") + ")");
  const { session: s } = ouvrirSession(id);
  const parent = s.etapes.find((x) => x.id === base);
  if (!parent || !parent.active) throw new Error("le livrable « " + base + " » n'est pas dans ce dossier");
  const famille = s.etapes.filter((x) => x.id === base || x.base === base);
  const en_cours = famille.find((x) => x.id !== base && x.statut !== "valide" && x.statut !== "ignoree");
  if (en_cours) return { deja: true, etape: en_cours };   // une version est déjà en cours : on la reprend
  const n = Math.max(...famille.map((x) => x.version || 1)) + 1;
  const titre = (parent.cycle ? parent.titre : (ETAPES.find((x) => x.id === base)?.titre || base).replace(/\s*\(.*\)$/, "")) + " V" + n;
  const e = { id: base + "_v" + n, base, version: n, titre, active: true, statut: "a_faire", resume: motif || "", fichiers: [], apercus: [], ...(parent.cycle ? { cycle: parent.cycle } : {}) };
  const apres = s.etapes.indexOf(famille[famille.length - 1]);
  s.etapes.splice(apres + 1, 0, e);
  const refaites = [];
  // une nouvelle FAB (refabrication) ne repart pas chez le client : le rangement et le message ne bougent pas
  if (base !== "fab") for (const x of s.etapes) {
    if (APRES_VERSION.includes(x.id) && x.active && x.statut !== "a_faire") { x.statut = "a_faire"; x.resume = ""; x.fichiers = []; x.apercus = []; refaites.push(x.titre); }
  }
  s.journal.push({ t: maintenant(), par: "claude", etape: e.id, type: "suivi",
    txt: "Nouvelle version : " + titre + (motif ? " (" + motif + ")" : "") + (refaites.length ? " ; à refaire ensuite : " + refaites.join(", ") : "") });
  enregistrer(id, s);
  return { etape: e, refaites };
}

/**
 * Remet le dossier en « Attente retour client » (Jordan, 26/11/2026 : une action lancée par erreur sur un dossier envoyé) :
 * date d'envoi d'ORIGINE gardée (dernier « Message envoyé »), questions encore ouvertes fermées « sans objet ».
 */
export function remettreEnAttente(id, motif) {
  const { session: s } = ouvrirSession(id);
  const dir = path.join(dossierSession(id), "entrees");
  const envois = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => lireJson(path.join(dir, f), {}))
    .filter((e) => e.type === "validation" && e.etape === "mails").map((e) => e.t).sort() : [];
  const t = envois[envois.length - 1] || maintenant();
  const fermees = [];
  for (const q of s.questions) if (!q.reponse) { q.reponse = "Sans objet : " + (motif || "dossier remis en attente du retour client"); q.tReponse = maintenant(); fermees.push(q.id); }
  s.journal.push({ t: maintenant(), par: "claude", etape: null, type: "suivi", txt: "Dossier remis en « Attente retour client » (envoi du " + t.slice(0, 10) + ")" + (motif ? " : " + motif : "") });
  enregistrer(id, s);
  ecrireJson(path.join(dossierSession(id), "attente_client.json"), { attente: true, t });
  return { attente: true, depuis: t, questionsFermees: fermees };
}

/**
 * Refabrication (Jordan, 07/12/2026) : le cycle en cours (dossier d'origine, ou refabrication précédente) est FIGÉ dans
 * s.historique (affiché en haut, en lecture seule) et un nouveau cycle démarre avec les étapes standard remises à zéro, titrées
 * « … refab » : BAT, rangement, message FreshProcess, FAB. Toute la mécanique (envoi, attente client, FAB, VérifIzy) s'applique
 * telle quelle au nouveau cycle. L'étape refab porte le brief, puis le constat et le plan.
 */
export function demarrerCycle(s, demande, brief, t) {
  s.historique = s.historique || [];
  const cycle = s.historique.length + 1;
  const derniereLigne = (eid) => [...s.journal].reverse().find((j) => j.etape === eid || j.etape?.startsWith(eid + "_v"))?.t || t;
  const precedent = (demande.refab_historique || []).slice(-1)[0];
  const figees = s.etapes.filter((x) => x.id !== "refab" && x.active).map((x) => ({ ...x, t: derniereLigne(x.id) }));
  s.historique.push({ titre: cycle === 1 ? "Dossier d'origine" : "Refabrication " + (precedent?.co || cycle - 1), t, etapes: figees });
  const nouvelles = { bat: "BAT refab", rangement: "Rangement serveur refab", mails: "Message FreshProcess refab", fab: "Fichiers de FAB refab" };
  s.etapes = ETAPES.map((d) => {
    if (d.id === "refab") return { id: "refab", titre: d.titre, active: true, statut: "a_faire", resume: brief || "", fichiers: [], apercus: [], cycle };
    if (nouvelles[d.id]) return { id: d.id, titre: nouvelles[d.id], active: true, statut: "a_faire", resume: "", fichiers: [], apercus: [], cycle };
    return { id: d.id, titre: d.titre, active: false, statut: "ignoree", resume: "", fichiers: [], apercus: [] };
  });
  s.questions = s.questions.map((q) => (q.reponse ? q : { ...q, reponse: "Sans objet : refabrication lancée", tReponse: t }));
  s.journal.push({ t, par: "claude", etape: "refab", type: "suivi",
    txt: "Refabrication " + (demande.refab?.co || "") + " : " + s.historique[s.historique.length - 1].titre.toLowerCase() + " figé ; nouvelles étapes : " + Object.values(nouvelles).join(", ") });
  return s;
}

export function poserQuestion(id, etapeId, texte, choix, apercus, dossier) {
  const { session: s } = ouvrirSession(id);
  const q = { id: "q" + Date.now().toString(36), etape: etapeId || null, texte, choix: choix && choix.length ? choix : null, t: maintenant(),
              ...(apercus && apercus.length ? { apercus } : {}), ...(dossier ? { dossier } : {}) };
  s.questions.push(q);
  // une question sur un livrable « à valider » n'est pas une validation : le livrable repasse « en cours » (sinon la carte
  // Valider / Corriger reste affichée alors que Jordan a répondu à la question — retour de Jordan, 26/11/2026)
  const e = etapeId && s.etapes.find((x) => x.id === etapeId);
  if (e && e.statut === "a_valider") e.statut = "en_cours";
  s.journal.push({ t: maintenant(), par: "claude", etape: etapeId || null, txt: "Question : " + texte });
  enregistrer(id, s);
  return q;
}

export function ecrireMessage(id, texte, etapeId) {
  const { session: s } = ouvrirSession(id);
  const ligne = { t: maintenant(), par: "claude", etape: etapeId || null, txt: texte };
  s.journal.push(ligne);
  enregistrer(id, s);
  return ligne;
}

/** Texte d'un envoi FreshProcess : ligne de journal « mail », affichée en carte distincte dans GraphiDesk */
export function ecrireMail(id, { destinataire, fichier, quand, texte }) {
  const { session: s } = ouvrirSession(id);
  const ligne = { t: maintenant(), par: "claude", etape: "mails", type: "mail", destinataire, fichier: fichier || null, quand: quand || null, txt: texte };
  s.journal.push(ligne);
  enregistrer(id, s);
  return ligne;
}

/** Qui dépose la demande en mairie (Jordan, 07/12/2026) : « nous », « client » ou « aucune » (pas de demande en mairie), noté dès
 *  le début du dossier. Quand le BAT mairie est parti, GraphiDesk affiche le dossier en « Mairie » (badge, relances espacées). */
export function noterMairie(id, par, source) {
  if (!["nous", "client", "aucune"].includes(par)) throw new Error("par : nous, client ou aucune");
  const { session: s } = ouvrirSession(id);
  ecrireJson(path.join(dossierSession(id), "mairie.json"), { par, source: source || null, t: maintenant() });
  const libelle = par === "aucune" ? "pas de demande en mairie" : "demande en mairie déposée par " + (par === "nous" ? "nous" : "le client");
  s.journal.push({ t: maintenant(), par: "claude", etape: null, type: "suivi", txt: "Mairie : " + libelle + (source ? " (" + source + ")" : "") });
  enregistrer(id, s);
  return { par, libelle };
}

/** Mise à jour de « Mes Dossiers » : ligne de journal « maj_dossier », appliquée par GraphiDesk (commentaire auto, statut / BAT sur clic) */
export function majDossier(id, { etape, commentaire, statut, bat_envoye }) {
  if (!commentaire && !statut && !bat_envoye) throw new Error("rien à mettre à jour : donner un commentaire, un statut ou bat_envoye");
  const { session: s } = ouvrirSession(id);
  const resume = [commentaire, statut && "statut « " + statut + " » proposé", bat_envoye && "BAT envoyé proposé"].filter(Boolean).join(" ; ");
  const ligne = { t: maintenant(), par: "claude", etape: etape || null, type: "maj_dossier", commentaire: commentaire || null,
                  statut: statut || null, bat_envoye: !!bat_envoye, txt: resume };
  s.journal.push(ligne);
  enregistrer(id, s);
  return ligne;
}

export function entreesNonTraitees(id) {
  const dir = path.join(dossierSession(id), "entrees");
  if (!fs.existsSync(dir)) return [];
  const s = lireSession(id), deja = new Set((s && s.traitees) || []);
  return fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort()
    .map((f) => ({ fichier: f, ...lireJson(path.join(dir, f), {}) }))
    .filter((e) => e.id && !deja.has(e.id));
}

/** Tout ce que Jordan a dit ou décidé sur le dossier (validations, corrections, réponses, messages, demandes), en texte :
 *  c'est le résumé fiable qui permet de reprendre un dossier dans une NOUVELLE conversation sans relire tout l'historique. */
export function decisionsJordan(id) {
  const dir = path.join(dossierSession(id), "entrees");
  if (!fs.existsSync(dir)) return [];
  const s = lireSession(id), questions = new Map(((s && s.questions) || []).map((q) => [q.id, q.texte]));
  // refabrication : les décisions du dossier d'origine (BAT validé, message envoyé…) ne valent pas pour le nouveau cycle
  const depuis = (s?.historique?.length && lireJson(path.join(dossierSession(id), "demande.json"), {})?.refab?.t) || "";
  return fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort().map((f) => lireJson(path.join(dir, f), {}))
    .filter((e) => e.id && e.type !== "retrait" && (!depuis || (e.t || "") >= depuis))
    .map((e) => ({ t: e.t, type: e.type, etape: e.etape || null, texte: e.texte || "",
                   ...(e.question ? { question: questions.get(e.question) || e.question } : {}),
                   ...(e.photos && e.photos.length ? { photos: e.photos } : {}) }));
}

export function marquerTraitees(id, ids) {
  const { session: s } = ouvrirSession(id);
  for (const i of ids) if (!s.traitees.includes(i)) s.traitees.push(i);
  enregistrer(id, s);
}

export function cheminPhoto(id, nom) {
  const p = path.join(dossierSession(id), "photos", path.basename(nom));
  if (!fs.existsSync(p)) throw new Error("photo introuvable : " + nom);
  return p;
}

export const dossierApercus = (id) => { const d = path.join(dossierSession(id), "apercus"); fs.mkdirSync(d, { recursive: true }); return d; };

// ------------------------------------------------------------------ consignes communes (Jordan, 11/12/2026)
// Les consignes de l'IA sont COMMUNES à l'équipe : GraphiDesk en tient une copie à jour dans <racine>\_consignes (base Supabase
// dossizy_consignes). Tant que cette copie n'existe pas encore sur le poste, repli sur le skill du profil Claude (ancien emplacement).
export function dossierConsignes() {
  const commune = path.join(RACINE, "_consignes");
  if (fs.existsSync(path.join(commune, "SKILL.md")) && fs.existsSync(path.join(commune, "fab", "00_ANNUAIRE.md"))) return commune;
  return path.join(os.homedir(), ".claude", "skills", "dossier-auto-bat");
}

// Règle apprise : déposée pour Jordan, SANS bloquer le dossier (GraphiDesk l'envoie en base « proposée », Jordan la valide dans
// Réglages, et elle rejoint alors les consignes de toute l'équipe).
export function proposerRegle(id, { texte, fichier, franchise }) {
  const t = String(texte ?? "").trim();
  if (!t) throw new Error("Règle vide");
  const f = String(fichier ?? "SKILL.md").trim().replace(/\\/g, "/");
  if (f.includes("..") || !/^[A-Za-z0-9_./-]+\.md$/.test(f)) throw new Error(`Fichier de consignes invalide : ${f} (ex. « fab/01_COMMUN.md »)`);
  const demande = lireDemande(id);
  const d = path.join(RACINE, "_propositions");
  fs.mkdirSync(d, { recursive: true });
  const nom = `${Date.now()}_${String(id).replace(/[^A-Za-z0-9_-]/g, "")}.json`;
  const contenu = { texte: t, fichier: f, franchise: String(franchise ?? "").trim() || null,
                    dossier: demande?.dossier?.nom ?? "", session: id, t: new Date().toISOString() };
  fs.writeFileSync(path.join(d, nom + ".tmp"), JSON.stringify(contenu, null, 2), "utf8");
  fs.renameSync(path.join(d, nom + ".tmp"), path.join(d, nom));
  return "Règle proposée à Jordan (il la validera pour toute l'équipe). Applique-la dès maintenant dans CE dossier et continue : rien n'est bloqué.";
}
