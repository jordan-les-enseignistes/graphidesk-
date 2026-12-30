// Navigateur DossIzy (Jordan, 15/12/2026) : DossIzy consulte les sites (fournisseurs, FreshProcess, Dolibarr…) avec les
// connexions du graphiste, prépare le panier, et c'est TOUJOURS le graphiste qui commande et paie.
//
// - Un COMPTE = un profil de navigateur isolé (cookies à part) : « Pixartprinting — Les Enseignistes », « Mon FreshProcess »…
//   Registre : <DossIzy-Outils>\navigateur\comptes.json ; profil : <DossIzy-Outils>\navigateur\profils\<id>\.
//   Rien ne part en ligne : les connexions restent sur le poste du graphiste.
// - Chaque compte ouvert = UN Chrome (ou Edge) lancé à part, fenêtre visible, sur lequel DossIzy se branche (CDP, 127.0.0.1) :
//   la fenêtre survit à la fin du tour de l'IA (le graphiste y valide son panier), et le bouton « Se connecter » de GraphiDesk
//   ouvre le MÊME navigateur (un profil ne peut être ouvert que par un seul Chrome).
// - Dans GraphiDesk (cas normal), chaque DOSSIER a SA vue sur le compte (Jordan, 30/12/2026) : mêmes connexions, page à lui.
//   GraphiDesk donne l'identifiant de la page (`cible`) ; l'IA d'un dossier ne lit et ne pilote jamais la page d'un autre.
// - Garde-fous dans le CODE (pas seulement dans les consignes) : sites du compte uniquement, jamais de saisie dans un champ mot de
//   passe / carte, jamais de clic « Commander / Payer », arrêt sur captcha. Chaque action est notée dans le journal du dossier.
//
// Ligne de commande (GraphiDesk, onglet « Navigateur » des réglages) :
//   node navigateur-moteur.mjs lister | modeles | ajouter <json> | modifier <json> | supprimer <id> | ouvrir <id> | fermer <id>
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import net from "node:net";
import { spawn, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export const RACINE_OUTILS = process.env.DOSSIZY_OUTILS || path.join(os.homedir(), "DossIzy-Outils");
export const DOSSIER = process.env.DOSSIZY_NAVIGATEUR || path.join(RACINE_OUTILS, "navigateur");
const REGISTRE = () => path.join(DOSSIER, "comptes.json");
export const dossierProfil = (id) => path.join(DOSSIER, "profils", id);
const etatFichier = (id) => path.join(dossierProfil(id), "dossizy-etat.json");

// ------------------------------------------------------------------ modèles proposés à l'ajout d'un compte
export const MODELES = [
  { modele: "pixartprinting", nom: "Pixartprinting", depart: "https://www.pixartprinting.fr/", sites: ["pixartprinting.fr", "pixartprinting.com", "pixartprinting.it", "pixartprinting.net"] },
  { modele: "freshprocess", nom: "Mon FreshProcess", depart: "https://jmj-com.freshprocess.eu/", sites: ["freshprocess.eu"], achats: false },
  { modele: "dolibarr", nom: "Mon Dolibarr", depart: "", sites: [], achats: false },
  { modele: "autre", nom: "", depart: "", sites: [] },
];

// ------------------------------------------------------------------ registre des comptes
const lireJson = (f, defaut) => { try { return JSON.parse(fs.readFileSync(f, "utf8").replace(/^\uFEFF/, "")); } catch { return defaut; } };
function ecrireJson(f, v) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = f + ".tmp"; fs.writeFileSync(tmp, JSON.stringify(v, null, 2), "utf8"); fs.renameSync(tmp, f);
}
export const lireComptes = () => (lireJson(REGISTRE(), { comptes: [] }).comptes || []);
const ecrireComptes = (comptes) => ecrireJson(REGISTRE(), { comptes });
export function compte(id) {
  const c = lireComptes().find((x) => x.id === id);
  if (!c) throw new Error(`compte de navigateur inconnu : « ${id} ». Comptes : ${lireComptes().map((x) => x.id).join(", ") || "aucun (le graphiste en ajoute dans Réglages > Navigateur)"}`);
  return c;
}
const slug = (s) => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "compte";
/** « www.pixartprinting.fr/x » ou « https://… » → « pixartprinting.fr » ; liste nettoyée, sans doublon */
export function nettoyerSites(sites) {
  const out = [];
  for (const s of [].concat(sites || [])) {
    let h = String(s).trim().toLowerCase();
    if (!h) continue;
    try { h = new URL(h.includes("://") ? h : "https://" + h).hostname; } catch { continue; }
    h = h.replace(/^www\./, "");
    if (h && !out.includes(h)) out.push(h);
  }
  return out;
}
const siteDe = (adresse) => { try { return new URL(adresse).hostname.replace(/^www\./, ""); } catch { return ""; } };

export function ajouterCompte({ nom, modele = "autre", depart = "", sites = [], note = "" }) {
  nom = String(nom || "").trim();
  if (!nom) throw new Error("donne un nom au compte (ex. « Pixartprinting — Les Enseignistes »)");
  const comptes = lireComptes();
  let id = slug(nom); for (let i = 2; comptes.some((c) => c.id === id); i++) id = slug(nom) + "-" + i;
  const s = nettoyerSites([...sites, depart && siteDe(depart)].filter(Boolean));
  if (!s.length) throw new Error("indique au moins un site autorisé (ex. pixartprinting.fr) ou une page de départ");
  // achats : site où l'on commande (fournisseur) → page de paiement bloquée ; FreshProcess / Dolibarr : outils de gestion
  const achats = !["freshprocess", "dolibarr"].includes(modele);
  const c = { id, nom, modele, depart: String(depart || "").trim() || "https://" + s[0] + "/", sites: s, note, achats, cree: new Date().toISOString(), ouvert: null };
  ecrireComptes([...comptes, c]);
  return c;
}
export function modifierCompte({ id, nom, depart, sites, note }) {
  const comptes = lireComptes(); const c = comptes.find((x) => x.id === id);
  if (!c) throw new Error("compte inconnu : " + id);
  if (nom != null && String(nom).trim()) c.nom = String(nom).trim();
  if (depart != null) c.depart = String(depart).trim() || c.depart;
  if (sites != null) { const s = nettoyerSites([...sites, siteDe(c.depart)].filter(Boolean)); if (!s.length) throw new Error("au moins un site autorisé"); c.sites = s; }
  if (note != null) c.note = String(note);
  ecrireComptes(comptes);
  return c;
}
export async function supprimerCompte(id) {
  const comptes = lireComptes(); if (!comptes.some((c) => c.id === id)) throw new Error("compte inconnu : " + id);
  await fermerNavigateur(id, { tout: true });
  ecrireComptes(comptes.filter((c) => c.id !== id));
  // connexions (cookies) effacées avec le profil ; Chrome relâche ses fichiers une seconde après sa fermeture
  for (let i = 0; i < 10; i++) {
    try { fs.rmSync(dossierProfil(id), { recursive: true, force: true }); fs.rmSync(path.join(DOSSIER, "vues", id), { recursive: true, force: true }); break; } catch { await attendre(500); }
  }
  return { supprime: id, profil_efface: !fs.existsSync(dossierProfil(id)) && !fs.existsSync(path.join(DOSSIER, "vues", id)) };
}

// ------------------------------------------------------------------ garde-fous (fonctions pures, testées)
/** l'adresse appartient-elle à un site du compte (sous-domaines compris) ? */
export function siteAutorise(adresse, sites) {
  let h;
  try { const u = new URL(adresse); if (u.protocol === "about:" || u.protocol === "data:" || u.protocol === "blob:" || u.protocol === "chrome-error:") return true; h = u.hostname.toLowerCase(); }
  catch { return false; }
  h = h.replace(/^www\./, "");
  return sites.some((s) => h === s || h.endsWith("." + s));
}
// Boutons d'achat : le graphiste valide lui-même (« Ajouter au panier », « Panier » restent permis)
const ACHAT = /\b(commander|commandez|passer (la |ma |une )?commande|valider (la |ma |le |mon )?(commande|paiement|achat)|confirmer (la |ma |le |mon |l['’] ?)?(commande|paiement|achat)|finaliser (la |ma )?commande|payer|paiement|proc[ée]der au (paiement|r[èe]glement)|r[èe]gler|acheter|buy|checkout|check out|place (your |the )?order|pay|order now|complete (the )?(order|purchase)|bestellen|kaufen|zahlen|ordina|paga|acquista)\b/i;
const PAS_ACHAT = /\b(ajouter au panier|add to (cart|basket)|voir (le |mon )?panier|mon panier|historique|mes commandes|suivi de commande|commandes pr[ée]c[ée]dentes|d[ée]tail de la commande|recommander|r[ée]-?commander)\b/i;
export function estBoutonAchat(texte) {
  const t = String(texte || "").replace(/\s+/g, " ").trim();
  if (!t) return false;
  if (PAS_ACHAT.test(t) && !/\b(payer|paiement|checkout|pay)\b/i.test(t)) return false;
  return ACHAT.test(t);
}
// ------------------------------------------------------------------ outils de gestion (FreshProcess) — Jordan, 16/12/2026
// Dans FreshProcess, DossIzy peut SEULEMENT : chercher et lire, ajouter une note sur une tâche (onglet Notes → « Ajouter »),
// déposer un fichier sur une tâche (onglet Éléments) et PRÉPARER l'envoi d'un BAT (enveloppe de la tâche « BAT Client » :
// brouillon, pièce jointe). JAMAIS : envoyer / renvoyer, notifier, supprimer, modifier une note existante, cocher une action,
// basculer un interrupteur (« Activer l'envoi automatique »), changer un statut, une date ou une ressource — une tâche passée
// à « Fait » peut alerter le client. Garde-fou codé, en plus de la consigne.
export const estGestion = (c) => c?.modele === "freshprocess" || (c?.sites || []).some((s) => /freshprocess\./i.test(s));
// limites de mot qui connaissent les accents (\b de JavaScript coupe « expédition » en « exp|édition »)
const GESTION_INTERDIT = /(?<!\p{L})(envoyer|renvoyer|envoi|send|resend|notifier|notify|supprimer|delete|effacer|archiver|cl[ôo]turer|terminer|refuser|bloquer|valider|modifier|edit|[ée]dition|r[ée]affectation|ressources?|collaborateurs?|dupliquer)(?!\p{L})/iu;
const STATUT_TACHE = /^(fait|[àa] faire|en cours|refus[ée]e?|bloqu[ée]e?|urgent|termin[ée]e?|en attente)$/i;
/** Raison du refus d'une action dans un outil de gestion (null = permis). `entree` : touche Entrée dans un champ. */
export function refusGestion(compte, info, { entree = false, saisie = false } = {}) {
  if (!estGestion(compte)) return null;
  const champ = [info.placeholder, info.label, info.name, info.aria].join(" ");
  if (entree) return /recherch|search|filtr/i.test(champ) ? null : "touche Entrée hors d'un champ de recherche";
  if (saisie) {
    if (/date|statut|dur[ée]e|temps|heure|ressource/i.test(champ) || /^\d{1,2}\/\d{1,2}\/\d{2,4}/.test(info.texte || "")) return "champ de date, de statut ou de temps de la tâche";
    return null;
  }
  if (/^(checkbox|radio)$/i.test(info.type || "") || /^(switch|checkbox|radio|menuitemcheckbox)$/i.test(info.role || "") || /MuiSwitch|Checkbox|Radio/i.test(info.classe || ""))
    return "case à cocher ou interrupteur";
  const libelle = [info.texte, info.label, info.aria].join(" ").replace(/\s+/g, " ").trim();
  if (STATUT_TACHE.test(libelle)) return "statut d'une tâche";
  const m = libelle.match(GESTION_INTERDIT);
  return m ? `« ${m[0]} »` : null;
}
// Tâches INTERNES que DossIzy peut passer en « Fait » (Jordan, 16/12/2026 : « tout ce qui ne déclenche rien pour le client » ;
// liste élargie au fur et à mesure, par Jordan). En plus, l'outil refuse toute tâche dont « Alerter le client une fois terminée »
// affiche un modèle de mail.
export const TACHES_INTERNES = [
  /pr[ée]paration des fichiers/i,         // GRAPHISME - Préparation des fichiers
  /^ST\s*[-–—]/i,                         // ST – Commande…, ST – Réception… (sous-traitance)
  /^VT\s*[-–—]\s*pr[ée]paration (du )?BAT/i, /BAT\s*VT/i,   // BAT VT
  /BAT\s*mairie|mairie\s*[-–—]\s*BAT/i,   // BAT mairie
];
const normaliserTache = (s) => String(s || "").normalize("NFC").replace(/[–—]/g, "-").replace(/\s+/g, " ").trim().toLowerCase();
export const estTacheInterne = (nom) => TACHES_INTERNES.some((r) => r.test(String(nom || "").replace(/\s+/g, " ").trim()));

export const MESSAGE_GESTION = "Dans FreshProcess, DossIzy peut seulement chercher, lire, ajouter une note sur une tâche, déposer un fichier sur une tâche et " +
  "préparer l'envoi d'un BAT (brouillon, pièce jointe). Envoyer, renvoyer, notifier, supprimer, modifier, cocher, changer un statut ou une date : c'est au graphiste.";

/** page de paiement / validation de commande : on n'y agit plus, le graphiste prend la main */
export const PAGE_PAIEMENT = /\/(checkout|payment|paiement|pagamento|kasse|zahlung|order-?review|commande\/(validation|confirmation|paiement)|confirm(ation)?-?(de-)?commande)(\/|$|\?|#)/i;
/** champ à ne JAMAIS remplir par l'IA : mot de passe, carte, IBAN, code de sécurité */
export function champInterdit(a) {
  if (!a) return false;
  const type = String(a.type || "").toLowerCase(), auto = String(a.autocomplete || "").toLowerCase();
  if (type === "password") return "champ mot de passe";
  if (/^cc-|one-time-code|current-password|new-password/.test(auto)) return "champ de paiement ou mot de passe";
  const nom = [a.name, a.id, a.placeholder, a.label].join(" ").toLowerCase();
  if (/(password|passwd|mot.?de.?passe|mdp|card.?number|num[ée]ro.?de.?carte|cardnumber|cvc|cvv|cryptogramme|iban|bic\b|expir)/.test(nom)) return "champ sensible (mot de passe ou paiement)";
  return false;
}
/** texte d'une page qui trahit un captcha / une vérification anti-robot */
export const CAPTCHA_TEXTE = /(v[ée]rifi(ez|cation)( que vous [êe]tes)? humain|verify you are human|are you a robot|[êe]tes-vous un robot|just a moment\.\.\.|checking your browser|attention required|access denied|acc[èe]s refus[ée])/i;
/** un cadre de captcha VISIBLE (le badge reCAPTCHA invisible, présent sur beaucoup de sites, ne compte pas) */
export const captchaVisible = (cadres) => cadres.some((c) => CAPTCHA_CADRE.test(c.src) && !/size=invisible|recaptcha\/api2\/(anchor|aframe)\?[^ ]*size=invisible/i.test(c.src) && c.l >= 150 && c.h >= 60 && c.visible);
export const CAPTCHA_CADRE = /(recaptcha|hcaptcha|challenges\.cloudflare\.com|turnstile|captcha|arkoselabs|funcaptcha|datadome)/i;

// ------------------------------------------------------------------ navigateur du poste
const attendre = (ms) => new Promise((r) => setTimeout(r, ms));
export function trouverNavigateur() {
  const pf = process.env.ProgramFiles || "C:\\Program Files", pf86 = process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
  const local = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
  const candidats = [
    process.env.DOSSIZY_CHROME,
    path.join(pf, "Google", "Chrome", "Application", "chrome.exe"), path.join(pf86, "Google", "Chrome", "Application", "chrome.exe"),
    path.join(local, "Google", "Chrome", "Application", "chrome.exe"),
    path.join(pf86, "Microsoft", "Edge", "Application", "msedge.exe"), path.join(pf, "Microsoft", "Edge", "Application", "msedge.exe"),
  ].filter(Boolean);
  const exe = candidats.find((c) => fs.existsSync(c));
  if (!exe) throw new Error("ni Google Chrome ni Microsoft Edge trouvés sur ce poste");
  return exe;
}
const portLibre = () => new Promise((ok, ko) => { const s = net.createServer(); s.unref(); s.on("error", ko); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => ok(p)); }); });
async function repond(port) {
  try { const r = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(1500) }); return r.ok; } catch { return false; }
}
async function pidNavigateur(port) {
  try {
    const { chromium } = await import("playwright-core");
    const b = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 5000 });
    const s = await b.newBrowserCDPSession();
    const info = await s.send("SystemInfo.getProcessInfo");
    await b.close().catch(() => {});
    return (info.processInfo || []).find((x) => x.type === "browser")?.id || null;
  } catch { return null; }
}
/** le processus est-il bien NOTRE navigateur (chrome / msedge lancé sur ce profil) ? Un numéro de processus peut être réattribué. */
function estNotreNavigateur(pid, profil) {
  if (!pid) return false;
  try {
    const ligne = execFileSync("powershell.exe", ["-NoProfile", "-Command",
      `(Get-CimInstance Win32_Process -Filter "ProcessId=${Number(pid)}").CommandLine`], { encoding: "utf8", windowsHide: true, timeout: 15000 });
    return /(chrome|msedge)\.exe/i.test(ligne) && ligne.toLowerCase().includes(String(profil).toLowerCase());
  } catch { return false; }
}
const vivant = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };
// ------------------------------------------------------------------ navigateur INTÉGRÉ à GraphiDesk (vue web dans sa fenêtre)
/** GraphiDesk est-il ouvert (il écrit son battement toutes les 2 s) ? DOSSIZY_NAVIGATEUR_CHROME=1 force Chrome (tests). */
export function integreDisponible() {
  if (process.env.DOSSIZY_NAVIGATEUR_CHROME === "1") return false;
  const b = lireJson(path.join(DOSSIER, "graphidesk.json"), null);
  return !!(b && b.t && Date.now() - b.t < 10000 && b.pid && vivant(b.pid));
}
async function demandeGraphidesk(action, donnees, delaiMs = 45000) {
  const nom = Date.now() + "_" + process.pid + "_" + Math.random().toString(36).slice(2, 8) + ".json";
  const dem = path.join(DOSSIER, "demandes"), rep = path.join(DOSSIER, "reponses");
  fs.mkdirSync(dem, { recursive: true });
  fs.writeFileSync(path.join(dem, nom + ".tmp"), JSON.stringify({ action, ...donnees }));
  fs.renameSync(path.join(dem, nom + ".tmp"), path.join(dem, nom));
  const fin = Date.now() + delaiMs;
  while (Date.now() < fin) {
    const r = lireJson(path.join(rep, nom), null);
    if (r) { try { fs.unlinkSync(path.join(rep, nom)); } catch { /* déjà lu */ } if (r.erreur) throw new Error(r.erreur); return r; }
    await attendre(200);
  }
  try { fs.unlinkSync(path.join(dem, nom)); } catch { /* déjà pris */ }
  throw new Error("GraphiDesk ne répond pas à la demande d'ouverture du navigateur intégré");
}
const etatIntegre = new Map(); // compte -> port de la vue intégrée (connu de ce processus)

export async function etatNavigateur(id) {
  if (etatIntegre.has(id) && await repond(etatIntegre.get(id))) return { ouvert: true, port: etatIntegre.get(id), integre: true };
  const e = lireJson(etatFichier(id), null);
  if (e && e.port && await repond(e.port)) return { ouvert: true, port: e.port, pid: e.pid };
  return { ouvert: false };
}
/** Démarre (ou retrouve) le navigateur du compte, fenêtre visible. Renvoie son port de pilotage. */
export async function demarrerNavigateur(id, adresse, dossierSession, { discret = false } = {}) {
  const c = compte(id);
  if (integreDisponible()) {
    // `discret` : lecture faite par GraphiDesk (liste des tâches FreshProcess…) : la vue reste réduite, elle ne s'ouvre pas à côté
    const { port, cible } = await demandeGraphidesk("ouvrir", { compte: id, adresse: adresse || null, dossier: dossierSession || null, discret, par_dossier: true });
    for (let i = 0; i < 80 && !(await repond(port)); i++) await attendre(250);
    if (!(await repond(port))) throw new Error("la vue intégrée du navigateur ne répond pas");
    etatIntegre.set(id, port);
    const comptes = lireComptes(); const cc = comptes.find((x) => x.id === id); if (cc) { cc.ouvert = new Date().toISOString(); ecrireComptes(comptes); }
    return { ouvert: true, port, cible, integre: true, lance: true };
  }
  const deja = await etatNavigateur(id);
  if (deja.ouvert) return { ...deja, lance: false };
  const ancien = lireJson(etatFichier(id), null);
  if (ancien && ancien.pid && vivant(ancien.pid) && estNotreNavigateur(ancien.pid, dossierProfil(id))) {
    // le Chrome de ce profil tourne encore sans répondre (arrêt brutal ?) : on le ferme, sinon le nouveau lui passerait la main
    try { execFileSync("taskkill", ["/PID", String(ancien.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true }); } catch { /* déjà parti */ }
    await attendre(800);
  }
  const profil = dossierProfil(id); fs.mkdirSync(profil, { recursive: true });
  const port = await portLibre();
  const exe = trouverNavigateur();
  const args = [
    `--user-data-dir=${profil}`, `--remote-debugging-port=${port}`, "--remote-debugging-address=127.0.0.1",
    "--no-first-run", "--no-default-browser-check", "--disable-search-engine-choice-screen",
    "--window-size=1400,950", ...(process.env.DOSSIZY_NAVIGATEUR_INVISIBLE === "1" ? ["--headless=new"] : []), adresse || c.depart,
  ];
  // « start » de cmd : Chrome n'a plus l'IA pour parent (cmd se termine aussitôt), donc l'arrêt de l'IA par GraphiDesk
  // (taskkill /T) ne ferme pas la fenêtre où le graphiste valide son panier
  const q = (s) => '"' + String(s).replace(/"/g, "") + '"';
  const p = spawn(process.env.ComSpec || "cmd.exe", ["/d", "/s", "/c", `start "" ${q(exe)} ${args.map(q).join(" ")}`],
    { detached: true, stdio: "ignore", windowsHide: true, windowsVerbatimArguments: true });
  p.unref();
  for (let i = 0; i < 60; i++) {
    if (await repond(port)) {
      const pid = await pidNavigateur(port);
      ecrireJson(etatFichier(id), { port, pid, exe, profil, depuis: new Date().toISOString() });
      const comptes = lireComptes(); const cc = comptes.find((x) => x.id === id); if (cc) { cc.ouvert = new Date().toISOString(); ecrireComptes(comptes); }
      return { ouvert: true, port, pid, lance: true };
    }
    await attendre(250);
  }
  throw new Error("le navigateur du compte ne répond pas. Si une fenêtre de ce compte est déjà ouverte, ferme-la puis réessaie.");
}
/** `dossier` : seulement la vue de ce dossier (navigateur intégré) ; sans : toutes les vues du compte */
export async function fermerNavigateur(id, { tout = false, dossier = null } = {}) {
  if (integreDisponible()) {
    try { await demandeGraphidesk("fermer", { compte: id, dossier }, 15000); } catch { /* pas de vue intégrée */ }
    etatIntegre.delete(id);
    if (!tout) return { ferme: true, integre: true };
  }
  const e = lireJson(etatFichier(id), null);
  if (!e) return { ferme: false };
  if (e.port && await repond(e.port)) {
    try { // fermeture propre (les cookies sont enregistrés)
      const { chromium } = await import("playwright-core");
      const b = await chromium.connectOverCDP(`http://127.0.0.1:${e.port}`, { timeout: 5000 });
      const s = await b.newBrowserCDPSession(); await s.send("Browser.close").catch(() => {});
    } catch { /* on force ci-dessous */ }
    await attendre(800);
  }
  if (e.pid && vivant(e.pid) && estNotreNavigateur(e.pid, dossierProfil(id))) { try { execFileSync("taskkill", ["/PID", String(e.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true }); } catch { /* déjà parti */ } }
  try { fs.unlinkSync(etatFichier(id)); } catch { /* déjà effacé */ }
  return { ferme: true };
}

// ------------------------------------------------------------------ pilotage (utilisé par les outils de l'IA)
const sessions = new Map(); // « compte|dossier » -> { browser, context, page, cible, bloques: [] }
// Téléchargements : le réglage est commun à toutes les vues d'un compte (le dernier connecteur branché l'emporte). Tous posent donc
// le MÊME dossier provisoire, où chaque fichier porte un numéro unique : chacun y reprend le sien.
const dossierTelechargements = (id) => path.join(DOSSIER, "telechargements", id);
async function poserTelechargements(s) {
  fs.mkdirSync(dossierTelechargements(s.compte.id), { recursive: true });
  // session gardée ouverte : la refermer remettrait le réglage d'origine (dossier Téléchargements du graphiste)
  s.reglage ??= await s.browser.newBrowserCDPSession();
  await s.reglage.send("Browser.setDownloadBehavior", { behavior: "allowAndName", downloadPath: dossierTelechargements(s.compte.id), eventsEnabled: true });
}
/** Lance un téléchargement (`declencher` : le clic) et l'enregistre dans `dossier`. Renvoie le chemin du fichier. */
export async function telecharger(s, page, declencher, dossier) {
  if (s.cible) await poserTelechargements(s);
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), declencher()]);
  const f = path.join(dossier, dl.suggestedFilename().replace(/[<>:"/\\|?*]+/g, "_"));
  if (!s.cible) { await dl.saveAs(f); return f; }
  const prevu = await dl.path();   // attend la fin ; son nom est le numéro du téléchargement
  const commun = path.join(dossierTelechargements(s.compte.id), path.basename(prevu));
  const source = [commun, prevu].find((x) => fs.existsSync(x));
  if (!source) throw new Error("fichier téléchargé introuvable : réessaie");
  fs.copyFileSync(source, f); fs.rmSync(source, { force: true });
  return f;
}
/** la page de NOTRE vue parmi celles du compte (les autres sont celles des autres dossiers) */
async function pageDeLaVue(context, cible) {
  for (let i = 0; i < 40; i++) {
    for (const p of context.pages()) {
      try {
        const cdp = await context.newCDPSession(p);
        const { targetInfo } = await cdp.send("Target.getTargetInfo");
        await cdp.detach().catch(() => {});
        if (targetInfo.targetId === cible) return p;
      } catch { /* page en cours de fermeture */ }
    }
    await attendre(250);
  }
  throw new Error("la vue du navigateur de ce dossier est introuvable : réessaie");
}
/** Garde-fou « sites du compte » de la vue intégrée : seules les PAGES passent par nous, plus chaque fichier (Jordan, 30/12/2026 :
 *  FreshProcess charge ~140 scripts, tous retenus un par un et sans cache ; la page Tâches mettait 3 fois plus de temps). */
async function garderSites(s) {
  s.garde = await s.context.newCDPSession(s.page);
  s.garde.on("Fetch.requestPaused", (e) => {
    // frameId de la page principale = identifiant de la vue ; une redirection est suivie (connexion d'un site par un autre domaine),
    // `diagnostic` signale alors « hors_site »
    const refuser = e.frameId === s.cible && !e.redirectedRequestId && !siteAutorise(e.request.url, s.compte.sites);
    if (refuser) s.bloques.push(e.request.url);
    void (refuser ? s.garde.send("Fetch.failRequest", { requestId: e.requestId, errorReason: "BlockedByClient" })
      : s.garde.send("Fetch.continueRequest", { requestId: e.requestId })).catch(() => { /* page fermée ou navigation remplacée */ });
  });
  await s.garde.send("Fetch.enable", { patterns: [{ urlPattern: "*", resourceType: "Document", requestStage: "Request" }] });
}

// ------------------------------------------------------------------ ouverture d'une page qui se relance toute seule
const DELAIS_PAGE = [12000, 15000, 20000];
/** Erreur technique du navigateur → phrase pour le graphiste (jamais « page.goto: Timeout… Call log ») */
export function messageClair(e, adresse = "") {
  const t = String(e?.message || e).replace(/\u001b?\[\d+m/g, "");
  if (/ERR_(INTERNET_DISCONNECTED|NAME_NOT_RESOLVED|CONNECTION|ADDRESS|NETWORK|TIMED_OUT|PROXY)/.test(t)) return `${siteDe(adresse || t.match(/https?:\/\/\S+/)?.[0] || "") || "Le site"} est injoignable : vérifie la connexion internet, puis réessaie.`;
  if (/Timeout \d+ms exceeded/.test(t)) return "La page a mis trop de temps à répondre : réessaie.";
  const reseau = t.match(/net::(ERR_\w+)/)?.[1];
  if (reseau && !/BLOCKED_BY_CLIENT/.test(reseau)) return `${siteDe(adresse) || "Le site"} n'a pas pu s'ouvrir (${reseau}) : réessaie.`;
  return t.split(/\n\s*Call log|\s+Call log:/)[0].replace(/^[\w.]+: (?=Error|Target|Protocol)/, "").trim();
}
/** Trace des pages figées (navigateur\pages_figees.jsonl) : l'adresse sans ses paramètres, jamais de contenu */
async function noterPageFigee(page, adresse, infos) {
  const etat = await Promise.race([attendre(3000).then(() => ({ muette: true })), page.evaluate(() => {
    const vus = new Set(performance.getEntriesByType("resource").map((r) => r.name)), sc = [...document.scripts].filter((x) => x.src);
    return { page: location.origin + location.pathname, etat: document.readyState, visible: document.visibilityState, taille: innerWidth + "x" + innerHeight,
      age_ms: Math.round(performance.now()), scripts: sc.length, scripts_manquants: sc.filter((x) => !vus.has(x.src)).length };
  }).catch((e) => ({ illisible: String(e.message).slice(0, 80) }))]);
  noterPage({ demande: String(adresse).split(/[?#]/)[0], ...infos, ...etat });
}
function noterPage(ligne) {
  try {
    const f = path.join(DOSSIER, "pages_figees.jsonl");
    if (fs.existsSync(f) && fs.statSync(f).size > 200000) fs.renameSync(f, f + ".ancien");
    fs.appendFileSync(f, JSON.stringify({ t: new Date().toISOString(), ...ligne }) + "\n");
  } catch { /* facultatif */ }
}
/** Coupe le chargement en cours : les fichiers bloqués gardent sinon toutes les connexions au site, et la page rechargée se fige aussi */
async function arreterChargement(page) {
  let cdp = null;
  const couper = async () => { cdp = await page.context().newCDPSession(page); await cdp.send("Page.stopLoading"); };
  await Promise.race([couper().catch(() => {}), attendre(3000)]);
  await cdp?.detach().catch(() => {});
}
/** Va à une adresse ; une page figée en plein chargement (Jordan, 30/12/2026 : 92 fichiers de FreshProcess jamais arrivés, page blanche,
 *  45 s d'attente pour rien) est relancée toute seule. `pret` : fonction de la page, vraie quand son contenu est là.
 *  Seulement pour OUVRIR une page : jamais après une action (un envoi ne doit pas partir deux fois). */
export async function allerA(page, adresse, { pret = null, delais = DELAIS_PAGE } = {}) {
  let croisees = 0;
  for (let i = 0; i < delais.length; i++) {
    let etape = "chargement";
    try {
      await page.goto(adresse, { waitUntil: "domcontentloaded", timeout: delais[i] });
      if (pret) { etape = "contenu"; await page.waitForFunction(pret, null, { timeout: delais[i] }); }
      if (i) noterPage({ demande: String(adresse).split(/[?#]/)[0], repartie_a_l_essai: i + 1 });
      return;
    } catch (e) {
      if (!/Timeout \d+ms exceeded/.test(String(e.message))) {
        if (/ERR_BLOCKED_BY_CLIENT/.test(e.message)) throw e;
        // la page précédente bougeait encore (page de départ, page d'erreur) : on repart aussitôt, sans compter un essai
        if (/interrupted by another navigation/.test(e.message) && croisees++ < 3) { await attendre(400); i--; continue; }
        throw new Error(messageClair(e, adresse));
      }
      await noterPageFigee(page, adresse, { essai: i + 1, etape });
      await arreterChargement(page);
    }
  }
  throw new Error(`${siteDe(adresse) || "Le site"} ne finit pas de s'afficher, même après ${delais.length} essais. Réessaie dans un instant.`);
}
export async function brancher(id, adresse, dossierSession, options = {}) {
  const c = compte(id);
  const cle = id + "|" + (dossierSession || "");
  let s = sessions.get(cle);
  // vue fermée par le graphiste : le navigateur du compte peut rester ouvert pour un autre dossier → on rouvre la nôtre
  if (s && s.browser.isConnected() && !(s.cible && s.page.isClosed())) return s;
  if (s) { sessions.delete(cle); await s.browser.close().catch(() => {}); }
  const { port, integre, cible } = await demarrerNavigateur(id, adresse, dossierSession, options);
  const { chromium } = await import("playwright-core");
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 15000 });
  const context = browser.contexts()[0] || await browser.newContext();
  s = { browser, context, page: cible ? await pageDeLaVue(context, cible) : null, cible: cible || null, bloques: [], compte: c };
  // garde-fou « sites du compte » : toute navigation de la page principale hors des sites autorisés est refusée
  // (vue intégrée : sur NOTRE page seulement, les pages des autres dossiers ont leur propre connecteur)
  if (cible) await garderSites(s);
  else await context.route("**/*", (route) => {   // Chrome de secours : tout le contexte, à cause des nouveaux onglets
    const r = route.request();
    let principale = false;
    try { principale = r.isNavigationRequest() && r.frame() === r.frame().page().mainFrame(); } catch { /* cadre détaché */ }
    if (principale && !siteAutorise(r.url(), c.sites)) { s.bloques.push(r.url()); return route.abort("blockedbyclient"); }
    return route.continue();
  });
  // bandeau « Fenêtre de DossIzy » (Jordan, 15/12/2026 : on doit comprendre que cette fenêtre est la sienne et ne pas la fermer
  // pendant qu'il travaille) ; ne gêne aucun clic (pointer-events: none) et reste hors de l'instantané lu par l'IA (aria-hidden)
  // seulement pour la fenêtre Chrome de secours : dans GraphiDesk, le panneau dit déjà que c'est le navigateur de DossIzy (Jordan)
  if (!integre) {
    const bandeau = bandeauScript(c.nom);
    await context.addInitScript(bandeau).catch(() => {});
    for (const p of context.pages()) await p.evaluate(bandeau).catch(() => {});
  }
  browser.on("disconnected", () => { if (sessions.get(cle) === s) sessions.delete(cle); });
  sessions.set(cle, s);
  return s;
}
export function bandeauScript(nomCompte) {
  const texte = `Fenêtre de DossIzy · ${nomCompte} — DossIzy y travaille : ne la fermez pas. C'est vous qui commandez et payez.`;
  return `(() => {
    const T = ${JSON.stringify(texte)};
    const poser = () => {
      if (!document.body || document.getElementById("dossizy-bandeau")) return;
      const b = document.createElement("div");
      b.id = "dossizy-bandeau"; b.setAttribute("aria-hidden", "true"); b.textContent = T;
      b.style.cssText = "position:fixed;left:12px;bottom:12px;z-index:2147483647;pointer-events:none;max-width:70vw;" +
        "background:#0A1424;color:#EAF1FB;border:2px solid #4DA3E8;border-radius:10px;padding:8px 14px;" +
        "font:600 13px/1.35 system-ui,Segoe UI,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.35);opacity:.95";
      document.body.appendChild(b);
    };
    const titre = () => { if (document.title && !document.title.startsWith("[DossIzy] ")) document.title = "[DossIzy] " + document.title; };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => { poser(); titre(); }); else { poser(); titre(); }
    setInterval(() => { poser(); titre(); }, 2000);
  })();`;
}
export async function pageActive(s) {
  if (s.cible) {   // vue du dossier : toujours celle-là, jamais « la dernière page » (ce serait celle d'un autre dossier)
    if (s.page.isClosed()) throw new Error("la vue du navigateur de ce dossier a été fermée : rouvre-la avec navigateur_ouvrir");
    for (let i = 0; i < 40 && /^about:blank/.test(s.page.url()); i++) await attendre(250);
    return s.page;
  }
  const pages = s.context.pages().filter((p) => !p.isClosed());
  if (s.page && !s.page.isClosed() && pages.includes(s.page)) return s.page;
  s.page = pages.filter((p) => !/^(about:blank|chrome:\/\/newtab)/.test(p.url())).pop() || pages.pop() || await s.context.newPage().catch(() => null);
  if (!s.page) throw new Error("aucune page dans le navigateur du compte");
  for (let i = 0; i < 40 && /^about:blank/.test(s.page.url()); i++) await attendre(250);
  return s.page;
}
export async function deconnecterTout() {
  for (const [, s] of sessions) { try { await s.browser.close(); } catch { /* déjà fermé */ } }
  sessions.clear();
}

/** captcha, connexion demandée, page de paiement : ce que l'IA doit savoir AVANT d'agir */
export async function diagnostic(page, c) {
  const r = { adresse: page.url(), titre: (await page.title().catch(() => "")).replace(/^\[DossIzy\] /, "") };
  if (c.achats !== false && PAGE_PAIEMENT.test(page.url())) r.paiement = true;
  if (!siteAutorise(page.url(), c.sites)) r.hors_site = true;
  try {
    const info = await page.evaluate(() => ({
      texte: (document.body?.innerText || "").slice(0, 4000),
      mdp: [...document.querySelectorAll("input[type=password]")].some((e) => e.offsetParent !== null),
      cadres: [...document.querySelectorAll("iframe")].map((f) => { const b = f.getBoundingClientRect(), s = getComputedStyle(f);
        return { src: f.src || "", l: b.width, h: b.height, visible: s.visibility !== "hidden" && s.display !== "none" && Number(s.opacity) > 0.1 }; }),
    }));
    if (info.mdp) r.connexion_demandee = true;
    // texte anti-robot : seulement si la page est presque vide (une vraie page de défi), pas une mention dans un pied de page
    const defiTexte = (CAPTCHA_TEXTE.test(r.titre) || (CAPTCHA_TEXTE.test(info.texte) && info.texte.length < 1500));
    if (captchaVisible(info.cadres) || defiTexte) r.captcha = true;
  } catch { /* page en cours de chargement */ }
  return r;
}
export function messageArret(d) {
  if (d.captcha) return "ARRÊT : vérification anti-robot (captcha) sur la page. Ne la contourne pas : demande au graphiste de la faire dans la fenêtre du navigateur (batizy_question), puis termine ton tour.";
  if (d.paiement) return "ARRÊT : page de paiement / validation de commande. C'est au graphiste de commander et payer : préviens-le que le panier est prêt (batizy_message) et termine ton tour.";
  if (d.connexion_demandee) return "CONNEXION DEMANDÉE : le site attend un identifiant et un mot de passe. Tu ne les saisis jamais : demande au graphiste de se connecter dans la fenêtre du navigateur (ou Réglages > Navigateur > Se connecter), puis termine ton tour.";
  return "";
}

/** éléments interactifs repérés : le graphiste voit la même fenêtre, l'IA reçoit le texte et les repères [ref=eN] */
/** Valeurs des champs mot de passe / carte de la page (tous les cadres) : à ne JAMAIS montrer à l'IA */
async function valeursSecretes(page) {
  const out = [];
  for (const f of page.frames()) {
    const v = await f.evaluate(() => [...document.querySelectorAll("input")].filter((i) => i.type === "password" ||
      /^cc-|password/.test(i.autocomplete || "") || /(password|passwd|mot.?de.?passe|cvc|cvv|card.?number|cardnumber)/i.test((i.name || "") + " " + (i.id || "")))
      .map((i) => i.value).filter(Boolean)).catch(() => []);
    out.push(...v);
  }
  return out;
}
export async function masquerSecrets(page, texte) {
  let t = String(texte);
  for (const s of await valeursSecretes(page)) t = t.split(s).join("••••••");
  // filet : valeur d'une zone de texte nommée « mot de passe » dans un instantané
  return t.replace(/(textbox "[^"]*(?:mot de passe|password|passe)[^"]*"[^\n]*?\]): .+/gi, "$1: ••••••");
}
export async function instantane(page, { max = 30000 } = {}) {
  let t = "";
  try { t = await page.ariaSnapshot({ mode: "ai", timeout: 15000 }); } catch (e) { t = "(instantané indisponible : " + e.message + ")"; }
  t = await masquerSecrets(page, t);
  if (t.length > max) t = t.slice(0, max) + `\n… (tronqué : ${t.length} caractères ; utilise navigateur_lire avec « texte: true » ou ouvre une page plus précise)`;
  return t;
}
export const element = (page, ref) => page.locator(`aria-ref=${String(ref).replace(/^\[?ref=|\]$/g, "")}`);
export async function decrireElement(loc) {
  return loc.evaluate((el) => {
    const lab = el.labels && el.labels[0] ? el.labels[0].innerText : "";
    const sw = el.closest("[class*=MuiSwitch],[role=switch],[role=checkbox]");
    return {
      role: el.getAttribute("role") || (sw ? sw.getAttribute("role") || "switch" : ""), classe: String(el.className && el.className.baseVal !== undefined ? el.className.baseVal : el.className || "").slice(0, 160) + (sw ? " MuiSwitch" : ""),
      aria: el.getAttribute("aria-label") || "",
      tag: el.tagName.toLowerCase(), type: el.getAttribute("type") || "", name: el.getAttribute("name") || "", id: el.id || "",
      autocomplete: el.getAttribute("autocomplete") || "", placeholder: el.getAttribute("placeholder") || "", label: lab,
      texte: (el.innerText || (el.type === "password" ? "" : el.value) || el.getAttribute("aria-label") || el.getAttribute("title") || el.getAttribute("alt") || "").trim().slice(0, 200),
      href: el.closest("a") ? el.closest("a").href : "",
      formulaireTexte: el.form ? [...el.form.querySelectorAll("button,input[type=submit]")].map((b) => (b.innerText || b.value || "").trim()).join(" | ").slice(0, 300) : "",
    };
  }, null, { timeout: 8000 });
}

// ------------------------------------------------------------------ FreshProcess lu par GraphiDesk (Jordan, 16/12/2026)
// « Nouveau dossier → Choisir depuis FreshProcess » : la liste de MES tâches (page Tâches, bloc à mon nom), puis la fiche du projet
// choisi (tâches, statuts, contact) jointe au dossier comme une pièce. Lecture seule, avec le compte FreshProcess du graphiste.
const STATUTS_FP = ["A faire", "En cours", "Bloqué", "Refusé", "Fait"];
/** Largeur de bureau pendant une opération automatique (Jordan, 16/12/2026 : le résultat ne doit pas dépendre de la taille du panneau
 *  du navigateur — FreshProcess change sa mise en page sur un écran étroit). La page affichée reprend sa taille ensuite. */
export async function avecLargeurBureau(page, fn) {
  let cdp = null;
  try {
    const [large, haut] = await page.evaluate(() => [window.innerWidth, window.innerHeight]).catch(() => [1400, 950]);
    if (large < 1280) {
      // la page de bureau est RÉDUITE pour tenir dans le panneau (Jordan, 16/12/2026 : à 1400 px sans réduction, elle débordait
      // du panneau étroit, coupée et clignotante)
      const echelle = large / 1400;
      cdp = await page.context().newCDPSession(page);
      await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1400, height: Math.max(600, Math.round(haut / echelle)), deviceScaleFactor: 0, mobile: false, scale: echelle });
    }
  } catch { cdp = null; }
  try { return await fn(); }
  finally { if (cdp) { await cdp.send("Emulation.clearDeviceMetricsOverride").catch(() => {}); await cdp.detach().catch(() => {}); } }
}
/** Clic DIRECT sur l'élément (événement click du navigateur), sans passer par la souris : le menu latéral de FreshProcess
 *  ne peut plus l'intercepter, quelle que soit la taille du panneau (Jordan, 16/12/2026, Les Selkies). Le clic part de l'élément
 *  le plus profond (premier descendant HTML sans enfant) et remonte jusqu'au gestionnaire de la page. */
export async function clicDirect(loc, timeout = 10000) {
  const l = loc.first();
  await l.waitFor({ state: "attached", timeout });
  // on ne descend que dans des éléments HTML : une icône SVG (bouton Fermer…) n'a pas de .click() — le bouton lui-même le reçoit
  await l.evaluate((el) => { let x = el; while (x.firstElementChild instanceof HTMLElement) x = x.firstElementChild; x.click(); });
}
/** « CO2612-6084 - MR ENSEIGNES - KRE CONCEPT - Urban Science- GRAPHISME – Attribution du dossier » → ref, client, projet, tâche */
export function lireTitreTacheFp(titre) {
  const t = String(titre || "").replace(/\s+/g, " ").trim();
  const m = t.match(/^(\S+) - (.*\S)- (.+)$/);
  if (!m) return { ref: t.split(" ")[0] || "", client: "", projet: t, tache: "" };
  const [client, ...projet] = m[2].split(" - ");
  return { ref: m[1], client: (client || "").trim(), projet: projet.join(" - ").trim(), tache: m[3].trim() };
}
async function pageFreshProcess(chemin) {
  const c = lireComptes().find((x) => estGestion(x));
  if (!c) return { erreur_compte: "Aucun compte FreshProcess dans Réglages > Navigateur : ajoute « Mon FreshProcess » et connecte-toi." };
  const s = await brancher(c.id, undefined, undefined, { discret: true });
  const page = await pageActive(s);
  // prêt dès que la page affiche son contenu (ou la connexion) — pas d'attente fixe (Jordan, 16/12/2026 : « un peu long »)
  await allerA(page, new URL(c.depart).origin + chemin,
    { pret: () => /\/login/i.test(location.pathname) || !!document.querySelector("input[name=search], .contact-tasks-section") });
  if (/\/login/i.test(page.url())) return { c, connexion: true };
  return { c, page };
}
export async function fpTaches() {
  const { c, page, connexion, erreur_compte } = await pageFreshProcess("/tasks");
  if (erreur_compte) return { erreur_compte };
  if (connexion) return { compte: c.id, connexion: true };
  return avecLargeurBureau(page, () => lireTachesFp(c, page));
}
async function lireTachesFp(c, page) {
  await page.waitForSelector(".contact-tasks-section", { timeout: 25000 }).catch(() => {});
  // la page finit de se charger après coup (en-tête « Chargement... », tâches qui arrivent) : on attend qu'elle soit stable
  await page.waitForFunction(() => {
    const entete = document.querySelector("header")?.innerText || "";
    return !/chargement/i.test(entete) && /\S/.test(entete) && document.querySelectorAll(".contact-tasks-section .MuiGrid-container").length > 0;
  }, null, { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(1000);
  await deplierNonDatees(page);
  const r = await page.evaluate((statuts) => {
    // nom du compte connecté : en haut à droite (« Graph - Jordan ») ou dans le menu latéral ; reconnu parmi les blocs de la page
    const entete = [document.querySelector("p.user")?.innerText, document.querySelector("header")?.innerText].filter(Boolean).join("\n");
    const groupes = [...document.querySelectorAll(".MuiAccordion-root")].map((g) => {
      const nom = (g.querySelector(".MuiAccordionSummary-root")?.innerText || "").split("\n").map((x) => x.trim()).find(Boolean) || "";
      const lignes = [...g.querySelectorAll(".contact-tasks-section .MuiGrid-container")]
        .filter((el) => el.children.length >= 4 && /^\S+ - /.test((el.children[0].innerText || "").trim()))
        .map((el) => { const l = el.innerText.split("\n").map((x) => x.trim()).filter(Boolean); return { titre: l[0], statut: l.find((x) => statuts.includes(x)) || "", dates: l.find((x) => /‧|\d{1,2} \w+\.? /.test(x) && x !== l[0]) || "" }; });
      return { nom, lignes };
    });
    const moi = groupes.map((g) => g.nom).find((n) => n && entete.includes(n)) || entete.split("\n").map((x) => x.trim()).find(Boolean) || "";
    return { moi, groupes };
  }, STATUTS_FP);
  const mien = r.groupes.find((g) => g.nom === r.moi) || null;
  const vus = new Set();
  const taches = (mien?.lignes || []).filter((l) => !vus.has(l.titre) && vus.add(l.titre)).map((l) => ({ ...lireTitreTacheFp(l.titre), titre: l.titre, statut: l.statut, dates: l.dates }));
  return { compte: c.id, moi: r.moi, trouve: !!mien, groupes: r.groupes.map((g) => g.nom), taches };
}
/** Sections « Non datées (n) » de la page Tâches : repliées par défaut, leurs tâches ne sont pas dans la page tant qu'on ne les
 *  ouvre pas (Jordan, 17/12/2026 : Temporis 735c8105, tâche sans date, invisible). Chacune est ouverte ; si le clic l'a refermée
 *  (elle était déjà ouverte : moins de lignes après), on la rouvre. Lecture seule : déplier ne change rien dans FreshProcess. */
async function deplierNonDatees(page) {
  const n = await page.evaluate(() => {
    let i = 0;
    for (const e of document.querySelectorAll(".contact-tasks-section span, .contact-tasks-section p")) {
      if (e.children.length === 0 && /^\s*Non dat[ée]es\s*\((\d+)\)/i.test(e.textContent || "") && !/\(0\)/.test(e.textContent)) e.setAttribute("data-dossizy-nd", String(i++));
    }
    return i;
  });
  const lignes = () => page.evaluate(() => document.querySelectorAll(".contact-tasks-section .MuiGrid-container").length);
  for (let i = 0; i < n; i++) {
    const loc = page.locator(`[data-dossizy-nd="${i}"]`);
    const avant = await lignes();
    await clicDirect(loc, 5000).catch(() => {});
    await page.waitForFunction((a) => document.querySelectorAll(".contact-tasks-section .MuiGrid-container").length !== a, avant, { timeout: 4000 }).catch(() => {});
    if ((await lignes()) < avant) {   // elle était ouverte : on vient de la fermer
      await clicDirect(loc, 5000).catch(() => {});
      await page.waitForFunction((a) => document.querySelectorAll(".contact-tasks-section .MuiGrid-container").length >= a, avant, { timeout: 4000 }).catch(() => {});
    }
  }
}
export async function fpProjet(ref) {
  if (!/^[\w-]{4,30}$/.test(String(ref || ""))) throw new Error("référence de projet invalide");
  const { c, page, connexion, erreur_compte } = await pageFreshProcess("/projects");
  if (erreur_compte) return { erreur_compte };
  if (connexion) return { compte: c.id, connexion: true };
  return avecLargeurBureau(page, () => lireProjetFp(c, page, ref));
}
async function lireProjetFp(c, page, ref) {
  const champ = page.locator("input[name=search]").first();
  await champ.fill(ref, { timeout: 20000 });
  await champ.press("Enter");
  const titre = page.locator(`text=/^${ref.replace(/[-]/g, "\\-")} - /`).first();
  await titre.waitFor({ timeout: 15000 });
  await clicDirect(titre, 15000);
  await page.waitForSelector(".TaskItemComponent", { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(300);
  const r = await page.evaluate((statuts) => {
    const taches = [...document.querySelectorAll(".TaskItemComponent")].map((el) => {
      const l = el.innerText.split("\n").map((x) => x.trim()).filter(Boolean);
      return { nom: l[0], statut: (el.querySelector(".task-status-content")?.innerText || l.find((x) => statuts.includes(x)) || "").trim(), dates: l[l.length - 1] || "" };
    });
    const bloc = document.querySelector(".TaskItemComponent")?.closest(".project-tasks-table")?.parentElement?.parentElement;
    const entete = (bloc?.innerText || "").split("\n").map((x) => x.trim()).filter(Boolean).slice(0, 12).join(" | ");
    return { taches, entete };
  }, STATUTS_FP);
  // « Bon de projet » : note publique (descriptif du commercial), produits du devis, adresse de livraison, commercial — lecture seule
  let bon = "";
  try {
    await clicDirect(page.locator("button", { hasText: /^\s*Bon de projet\s*$/ }), 8000);
    await page.waitForFunction(() => /R[ée]f\. ?:/.test(document.querySelector("[role=dialog]")?.innerText || ""), null, { timeout: 10000 }).catch(() => {});
    bon = await page.evaluate(() => (document.querySelector("[role=dialog]")?.innerText || "").replace(/\n{3,}/g, "\n\n").trim());
    await clicDirect(page.locator("[role=dialog] button[aria-label=Close]"), 5000).catch(() => {});
  } catch { /* projet sans bon de projet */ }
  const collecte = await lireCollecteFp(page).catch((e) => ({ tache: "", notes: "", fichiers: [], erreur: e.message }));
  return { compte: c.id, ref, ...r, bon: bon.slice(0, 12000), collecte };
}

/** PREMIÈRE tâche du projet (« Collecte d'informations », renommée « COMMERCE – Descriptif projet ») : là où le commercial
 *  explique tout le projet (Jordan, 16/12/2026). Ses notes (texte) et ses pièces jointes (onglet Éléments, bouton « Open » :
 *  l'adresse du fichier est récupérée sans ouvrir d'onglet, puis le fichier est téléchargé avec la session du graphiste). */
async function lireCollecteFp(page) {
  const collecte = { tache: "", notes: "", fichiers: [] };
  collecte.tache = await page.evaluate(() => {
    const l = document.querySelector(".TaskItemComponent"); if (!l) return "";
    const nom = l.innerText.split("\n")[0].trim();
    const el = [...l.querySelectorAll("*")].find((e) => e.children.length === 0 && e.textContent.trim() === nom);
    el?.setAttribute("data-dossizy", "collecte");
    return nom;
  });
  if (!collecte.tache) return collecte;
  await clicDirect(page.locator("[data-dossizy=collecte]"));
  await page.waitForSelector("[role=dialog] [role=tab]", { timeout: 15000 });
  const onglet = async (re, pret) => {
    await clicDirect(page.locator("[role=dialog] [role=tab]", { hasText: re }), 8000);
    await page.waitForFunction(pret, null, { timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(250);
  };
  try {
    await onglet(/^\s*NOTES/i, () => /\bAJOUTER\b/i.test(document.querySelector("[role=dialog]")?.innerText || ""));
    collecte.notes = await page.evaluate(() => {
      const l = (document.querySelector("[role=dialog]")?.innerText || "").split("\n").map((x) => x.trim()).filter(Boolean);
      const i = l.findIndex((x) => /^AJOUTER$/i.test(x));
      return l.slice(i + 1).join("\n").slice(0, 15000);
    });
    await onglet(/^\s*[ÉE]L[ÉE]MENTS/i, () => /Envoyer un ou plusieurs fichiers|T[ÉE]L[ÉE]CHARGER TOUS/i.test(document.querySelector("[role=dialog]")?.innerText || ""));
    // un bouton « Open » par pièce ; son nom est le premier paragraphe de la plus petite carte qui le contient
    const noms = await page.evaluate(() => [...document.querySelectorAll("[role=dialog] button[aria-label=Open]")].map((b, i) => {
      b.setAttribute("data-dossizy-pj", String(i));
      let x = b.parentElement;
      while (x && !x.querySelector("p")) x = x.parentElement;
      return (x?.querySelector("p")?.textContent || "").trim();
    }));
    const aTelecharger = [];
    for (let i = 0; i < noms.length && aTelecharger.length < 12; i++) {
      const nom = noms[i];
      // seulement les FICHIERS (nom avec extension) : les autres « Open » ouvrent une note ou une zone de dessin
      if (!/\.[a-z0-9]{2,5}$/i.test(nom || "")) continue;
      // « Open » appelle window.open(adresse du fichier) : on la note au lieu d'ouvrir un onglet
      await page.evaluate(() => { window.__dossizyOuverts = []; window.__dossizyOpen = window.__dossizyOpen || window.open; window.open = (u) => { window.__dossizyOuverts.push(String(u)); return null; }; });
      const dialogues = await page.locator("[role=dialog]").count();
      await page.evaluate((i) => document.querySelector(`[role=dialog] button[data-dossizy-pj="${i}"]`)?.click(), i);
      await page.waitForFunction(() => (window.__dossizyOuverts || []).length > 0, null, { timeout: 3000 }).catch(() => {});
      const url = await page.evaluate(() => { const u = (window.__dossizyOuverts || [])[0] || ""; window.open = window.__dossizyOpen; return u; });
      // une fenêtre en plus s'est ouverte (visionneuse, dessin) : on la referme
      if ((await page.locator("[role=dialog]").count()) > dialogues) { await page.keyboard.press("Escape").catch(() => {}); await page.waitForTimeout(500); }
      // seulement un fichier de FreshProcess (ou du même site), jamais une adresse extérieure
      const memeSite = (() => { try { return new URL(url).origin === new URL(page.url()).origin; } catch { return false; } })();
      if (!/^https:\/\/[\w.-]*freshprocess\.eu\//i.test(url) && !memeSite) continue;
      aTelecharger.push({ nom: nom.replace(/[<>:"/\\|?*]+/g, "_"), url });
    }
    // téléchargements en parallèle (taille plafonnée)
    const recus = await Promise.all(aTelecharger.map(async (f) => {
      const rep = await page.request.get(f.url, { timeout: 30000 }).catch(() => null);
      if (!rep || !rep.ok()) return null;
      const corps = await rep.body().catch(() => null);
      return corps && corps.length <= 12e6 ? { nom: f.nom, corps } : null;
    }));
    let total = 0;
    for (const f of recus) {
      if (!f || total + f.corps.length > 30e6) continue;
      total += f.corps.length;
      collecte.fichiers.push({ nom: f.nom, base64: f.corps.toString("base64") });
    }
  } finally {
    await page.evaluate(() => { if (window.__dossizyOpen) window.open = window.__dossizyOpen; }).catch(() => {});
    await clicDirect(page.locator("[role=dialog] button[aria-label=Close]"), 5000).catch(() => {});
  }
  return collecte;
}

/** Passe une tâche INTERNE d'un projet en « Fait » (seul chemin permis pour un statut) ; vérifie d'abord le projet, la liste blanche
 *  et le réglage « Alerter le client une fois terminée ». */
export const fpTacheFaite = (page, origine, ref, tache) => avecLargeurBureau(page, () => passerFaite(page, origine, ref, tache));
/** Projet `ref` ouvert dans FreshProcess et tâche `tache` repérée : son nom (data-dossizy=nom) et son statut (data-dossizy=statut) */
async function repererTacheFp(page, origine, ref, tache) {
  if (!/^[\w-]{4,30}$/.test(String(ref || ""))) throw new Error("référence de projet invalide");
  const voulu = normaliserTache(tache);
  if (!voulu) throw new Error("nom de tâche manquant");
  await allerA(page, origine + "/projects");
  await page.waitForTimeout(1500);
  if (/\/login/i.test(page.url())) return { connexion: true };
  const champ = page.locator("input[name=search]").first();
  await champ.fill(ref, { timeout: 20000 }); await champ.press("Enter");
  await page.waitForTimeout(2500);
  await clicDirect(page.locator(`text=/^${ref.replace(/-/g, "\\-")} - /`), 15000);
  await page.waitForSelector(".TaskItemComponent", { timeout: 20000 });
  await page.waitForTimeout(600);
  const trouve = await marquerTacheFp(page, voulu);
  if (!trouve.nom) return { refuse: `tâche « ${tache} » introuvable dans le projet ${ref}`, taches: trouve.noms };
  return trouve;
}

/** Repère la ligne de la tâche (data-dossizy=nom / statut) dans le projet affiché — refait avant un changement de statut :
 *  la ligne peut avoir été redessinée entre-temps (note, dépôt) */
function marquerTacheFp(page, voulu) {
  return page.evaluate((voulu) => {
    const norm = (s) => String(s || "").normalize("NFC").replace(/[–—]/g, "-").replace(/\s+/g, " ").trim().toLowerCase();
    for (const el of document.querySelectorAll("[data-dossizy]")) el.removeAttribute("data-dossizy");
    const lignes = [...document.querySelectorAll(".TaskItemComponent")];
    const noms = lignes.map((l) => l.innerText.split("\n")[0].trim());
    const i = noms.findIndex((n) => norm(n) === voulu) >= 0 ? noms.findIndex((n) => norm(n) === voulu) : noms.findIndex((n) => norm(n).startsWith(voulu));
    if (i < 0) return { noms };
    const l = lignes[i];
    const nom = [...l.querySelectorAll("*")].find((e) => e.children.length === 0 && norm(e.textContent) === norm(noms[i]));
    if (nom) nom.setAttribute("data-dossizy", "nom");
    l.querySelector(".task-status-content")?.setAttribute("data-dossizy", "statut");
    return { nom: noms[i], statut: (l.querySelector(".task-status-content")?.innerText || "").trim() };
  }, voulu);
}

/** Ouvre le PANNEAU d'une tâche (Notes / Éléments) : le clic se fait sur le nom même de la tâche, en largeur bureau (Jordan,
 *  16/12/2026 : l'IA n'arrivait pas à l'ouvrir à la main sur Les Selkies). Le panneau reste ouvert pour la suite (note, dépôt). */
export const fpTacheOuvrir = (page, origine, ref, tache, onglet) => avecLargeurBureau(page, async () => {
  const trouve = await repererTacheFp(page, origine, ref, tache);
  if (trouve.connexion || trouve.refuse) return trouve;
  await ouvrirPanneauTache(page);
  const re = onglet === "elements" ? /^\s*[ÉE]L[ÉE]MENTS/i : /^\s*NOTES/i;
  await clicDirect(page.locator("[role=dialog] [role=tab]", { hasText: re }), 8000).catch(() => {});
  await page.waitForTimeout(600);
  return { tache: trouve.nom, statut: trouve.statut, panneau: "ouvert", onglet: onglet === "elements" ? "Éléments" : "Notes" };
});

async function passerFaite(page, origine, ref, tache) {
  const trouve = await repererTacheFp(page, origine, ref, tache);
  if (trouve.connexion || trouve.refuse) return trouve;
  if (!estTacheInterne(trouve.nom)) return { refuse: `« ${trouve.nom} » n'est pas dans la liste des tâches internes que DossIzy peut passer en Fait : le graphiste le fait lui-même` };
  if (trouve.statut === "Fait") return { deja: true, tache: trouve.nom, statut: "Fait" };
  // « Alerter le client une fois terminée » : rien d'affiché, sinon refus
  await ouvrirPanneauTache(page);
  const alerte = await lireAlerteFp(page);
  await fermerPanneauFp(page);
  const refus = refusAlerte(alerte);
  if (refus) return { refuse: refus };
  return { tache: trouve.nom, ...(await choisirFait(page, trouve.statut)) };
}

/** Le panneau de la tâche repérée (data-dossizy=nom) : ouvert, onglets affichés */
async function ouvrirPanneauTache(page) {
  await clicDirect(page.locator("[data-dossizy=nom]"));
  await page.waitForSelector("[role=dialog] [role=tab]", { timeout: 15000 });
  await page.waitForTimeout(800);
}
/** Lecture du réglage « Alerter le client une fois terminée » (onglet Général du panneau ouvert) */
async function lireAlerteFp(page) {
  await clicDirect(page.locator("[role=dialog] [role=tab]", { hasText: /^\s*G[ÉE]N[ÉE]RAL/i }), 5000).catch(() => {});
  await page.waitForTimeout(600);
  return page.evaluate(() => {
    const d = [...document.querySelectorAll("[role=dialog]")].filter((x) => x.querySelector("[role=tab]")).pop() || document.querySelector("[role=dialog]");
    const titre = d && [...d.querySelectorAll("*")].find((e) => e.children.length === 0 && e.textContent.trim() === "Alerter le client une fois terminée");
    if (!titre) return { lu: false };
    const natif = [...d.querySelectorAll("input.MuiSelect-nativeInput")].find((x) => titre.compareDocumentPosition(x) & Node.DOCUMENT_POSITION_FOLLOWING);
    const affiche = (natif?.parentElement?.querySelector("[role=combobox]")?.innerText || "").replace(/[\u200b\s]+/g, " ").trim();
    return { lu: true, affiche };
  });
}
const refusAlerte = (a) => !a.lu ? "réglage « Alerter le client une fois terminée » illisible : par prudence, le graphiste passe la tâche en Fait lui-même"
  : a.affiche ? `la tâche alerte le client une fois terminée (« ${a.affiche.slice(0, 80)} ») : c'est au graphiste de la passer en Fait` : null;
/** Ferme le panneau ouvert et VÉRIFIE qu'il est fermé (bouton Fermer, sinon Échap) */
async function fermerPanneauFp(page) {
  const avant = await page.locator("[role=dialog]").count();
  if (!avant) return;
  await clicDirect(page.locator("[role=dialog] button[aria-label=Close]").last(), 5000).catch(() => {});
  await page.waitForFunction((n) => document.querySelectorAll("[role=dialog]").length < n, avant, { timeout: 4000 }).catch(() => {});
  if ((await page.locator("[role=dialog]").count()) >= avant) {
    await page.keyboard.press("Escape").catch(() => {});
    await page.waitForFunction((n) => document.querySelectorAll("[role=dialog]").length < n, avant, { timeout: 3000 }).catch(() => {});
  }
  if ((await page.locator("[role=dialog]").count()) >= avant) throw new Error("le panneau de la tâche ne se ferme pas");
}
/** Statut de la tâche repérée (data-dossizy=statut) → « Fait », puis contrôle */
async function choisirFait(page, avant) {
  await clicDirect(page.locator("[data-dossizy=statut]"));
  await clicDirect(page.locator("[role=menu] [role=menuitem]", { hasText: /^\s*Fait\s*$/ }), 8000);
  await page.waitForTimeout(1500);
  const apres = await page.evaluate(() => (document.querySelector("[data-dossizy=statut]")?.innerText || "").trim());
  return { avant, statut: apres, ok: apres === "Fait" };
}

/** Tâche interne préparée EN UNE FOIS (Jordan, 16/12/2026) : note = le chemin du dossier SEUL, le PDF déposé dans Éléments,
 *  puis passage en Fait. Contrôles avant toute écriture (liste blanche, réglage « Alerter le client ») ; rejouable : une note
 *  déjà présente ou un fichier déjà déposé ne sont pas refaits (DossIzy ne peut rien supprimer). */
export const fpPreparerTache = (page, origine, o) => avecLargeurBureau(page, () => preparerTache(page, origine, o));
async function preparerTache(page, origine, { ref, tache, chemin, fichier, faite = true, essai = false }) {
  chemin = String(chemin || "").trim();
  if (!/^[A-Za-z]:\\\S/.test(chemin) && !/^\\\\\S/.test(chemin)) throw new Error("note : le chemin du dossier sur le serveur, seul (ex. Z:\\…\\FAB_CO…)");
  if (/[\r\n]/.test(chemin) || chemin.length > 300) throw new Error("note : le chemin seul, sur une ligne");
  if (fichier && !fs.existsSync(fichier)) throw new Error("fichier introuvable : " + fichier);
  const trouve = await repererTacheFp(page, origine, ref, tache);
  if (trouve.connexion || trouve.refuse) return trouve;
  if (!estTacheInterne(trouve.nom)) return { refuse: `« ${trouve.nom} » n'est pas une tâche interne de la liste : DossIzy n'y prépare rien` };
  await ouvrirPanneauTache(page);
  const r = { tache: trouve.nom, note: "", depot: fichier ? "" : "aucun", statut: trouve.statut };
  try {
    const alerte = await lireAlerteFp(page);   // lu AVANT toute écriture
    const dlg = page.locator("[role=dialog]").filter({ has: page.locator("[role=tab]") }).last();
    // --- note : le chemin seul ; déjà là = rien
    await clicDirect(dlg.locator("[role=tab]", { hasText: /^\s*NOTES/i }), 8000);
    await dlg.locator("button", { hasText: /^\s*AJOUTER\s*$/i }).first().waitFor({ state: "attached", timeout: 10000 });
    const notes = await dlg.locator("p").allInnerTexts();
    if (notes.some((t) => t.trim() === chemin)) r.note = "deja";
    else if (essai) r.note = "a_ajouter";
    else {
      const editeur = dlg.locator(".public-DraftEditor-content, [contenteditable=true]").first();
      await editeur.fill(chemin, { timeout: 10000 });
      await clicDirect(dlg.locator("button", { hasText: /^\s*AJOUTER\s*$/i }));
      await page.waitForFunction((c) => [...document.querySelectorAll("[role=dialog] p")].some((p) => p.innerText.trim() === c), chemin, { timeout: 15000 });
      r.note = "ajoutee";
    }
    // --- fichier : déposé dans Éléments ; déjà là = rien
    if (fichier) {
      const nom = path.basename(fichier);
      await clicDirect(dlg.locator("[role=tab]", { hasText: /^\s*[ÉE]L[ÉE]MENTS/i }), 8000);
      await dlg.locator("input[type=file]").first().waitFor({ state: "attached", timeout: 10000 });
      await page.waitForTimeout(500);
      if ((await dlg.locator("p").allInnerTexts()).some((t) => t.trim() === nom)) r.depot = "deja";
      else if (essai) r.depot = "a_deposer";
      else {
        await dlg.locator("input[type=file]").first().setInputFiles(fichier);
        await page.waitForFunction((n) => [...document.querySelectorAll("[role=dialog] p")].some((p) => p.innerText.trim() === n), nom, { timeout: 60000 });
        r.depot = "depose";
      }
    }
    await fermerPanneauFp(page);
    // --- Fait : seulement si rien n'alerte le client
    if (faite && trouve.statut !== "Fait") {
      const refus = refusAlerte(alerte);
      if (refus) r.refus_fait = refus;
      else if (essai) r.statut_prevu = "Fait";
      else {
        const re = await marquerTacheFp(page, normaliserTache(trouve.nom));
        if (!re.nom) throw new Error("ligne de la tâche introuvable avant le passage en Fait");
        Object.assign(r, await choisirFait(page, trouve.statut));
      }
    }
    if (essai) { r.essai = true; r.alerte = alerte; return r; }   // essai : rien n'a été écrit
    r.ok = !!r.note && !!r.depot && (!faite || r.statut === "Fait");
    return r;
  } finally {
    if (await page.locator("[role=dialog]").count()) await fermerPanneauFp(page).catch(() => {});
  }
}

/** PRÉPARE l'envoi du BAT dans l'enveloppe de la tâche « GRAPHISME - BAT Client » (Jordan, 16/12/2026 : « il peut tout préparer,
 *  le brouillon, rajouter la PJ, mais jamais cliquer sur Envoyer, ça reste au graphiste »). Le début du message du gabarit
 *  (« Bonjour, / Veuillez trouver ci-joint, votre BAT. ») est remplacé par le texte validé ; [BAT] et les mentions restent. Le PDF
 *  est joint. Destinataires, sujet, « Activer l'envoi automatique » et ENVOYER ne sont JAMAIS touchés. La fenêtre reste OUVERTE
 *  (un brouillon fermé est perdu) : le graphiste complète, relit et envoie lui-même. BAT déjà parti : rien n'est touché. */
export const fpPreparerEnvoiBat = (page, origine, o) => avecLargeurBureau(page, () => preparerEnvoiBat(page, origine, o));
async function preparerEnvoiBat(page, origine, { ref, texte, fichier, tache = "GRAPHISME - BAT Client" }) {
  texte = String(texte || "").replace(/\r\n?/g, "\n").trim();
  if (!texte) throw new Error("texte du message vide");
  if (texte.length > 3000) throw new Error("texte trop long : seulement le début du message (salutation, phrase, questions)");
  if (fichier && !fs.existsSync(fichier)) throw new Error("fichier introuvable : " + fichier);
  const trouve = await repererTacheFp(page, origine, ref, tache);
  if (trouve.connexion || trouve.refuse) return trouve;
  const enveloppe = await page.evaluate(() => {
    const l = document.querySelector("[data-dossizy=nom]")?.closest(".TaskItemComponent");
    const e = l?.querySelector(".task-name-bat .LayeringIcon") || l?.querySelector(".task-name-bat");
    if (e) e.setAttribute("data-dossizy", "enveloppe");
    return !!e;
  });
  if (!enveloppe) return { refuse: `pas d'enveloppe d'envoi de BAT sur « ${trouve.nom} »` };
  await clicDirect(page.locator("[data-dossizy=enveloppe]"));
  await page.waitForSelector("[role=dialog]", { timeout: 15000 });
  await page.waitForTimeout(1500);
  const dlg = page.locator("[role=dialog]").last();
  const editeur = dlg.locator(".public-DraftEditor-content, [contenteditable=true]").first();
  // pas de formulaire « Nouveau message » (BAT déjà parti : historique d'envoi) → on ne touche à rien
  if (!(await editeur.count())) {
    const lu = (await dlg.innerText().catch(() => "")).replace(/\s+/g, " ").slice(0, 160);
    await fermerPanneauFp(page).catch(() => {});
    return { refuse: "pas de nouveau message à préparer (BAT déjà envoyé ?) : rien n'a été touché", vu: lu };
  }
  const auto = await dlg.locator("input[type=checkbox]").first().isChecked().catch(() => null);
  // remplacement du DÉBUT du message seulement : du premier caractère à la fin de « Veuillez trouver ci-joint… »
  const marque = await editeur.evaluate((ed) => {
    const blocs = [...ed.querySelectorAll("[data-block=true], [data-contents=true] > div, :scope > div")].filter((b) => !b.querySelector("[data-block=true]"));
    const liste = blocs.length ? blocs : [ed];
    const i = liste.findIndex((b) => /veuillez trouver ci-joint/i.test(b.innerText || ""));
    if (i < 0 || !/\[BAT\]/.test(ed.innerText)) return { ok: false, debut: (ed.innerText || "").slice(0, 120) };
    const textes = (n) => { const w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT); const r = []; while (w.nextNode()) r.push(w.currentNode); return r; };
    const premiers = textes(ed), fin = textes(liste[i]);
    if (!premiers.length || !fin.length) return { ok: false, debut: "" };
    ed.focus();
    const r = document.createRange();
    r.setStart(premiers[0], 0);
    r.setEnd(fin[fin.length - 1], fin[fin.length - 1].length);
    const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
    document.dispatchEvent(new Event("selectionchange"));
    return { ok: true };
  });
  if (!marque.ok) { return { refuse: "gabarit du message inattendu (pas de « Veuillez trouver ci-joint » ou de [BAT]) : rien n'a été modifié, le graphiste colle le texte lui-même", debut: marque.debut }; }
  await page.waitForTimeout(200);
  // une ligne vide = un paragraphe vide en plus dans FreshProcess (les paragraphes y sont déjà espacés) : on les retire
  const lignes = texte.split("\n").map((l) => l.trimEnd()).filter((l) => l.trim());
  for (let k = 0; k < lignes.length; k++) {
    if (lignes[k]) await page.keyboard.insertText(lignes[k]);
    if (k < lignes.length - 1) await page.keyboard.press("Enter");
  }
  await page.waitForTimeout(500);
  const apres = (await editeur.innerText()).replace(/​/g, "");
  const norm = (x) => x.replace(/\s+/g, " ").trim();
  const texteOk = norm(apres).startsWith(norm(texte)) && /\[BAT\]/.test(apres) && !/veuillez trouver ci-joint, votre bat/i.test(apres);
  // paragraphes vides dans la partie remplacée (avant [BAT]) : ils font de grands trous dans le mail
  const vides = await editeur.evaluate((ed) => {
    const blocs = [...ed.querySelectorAll("[data-block=true], [data-contents=true] > div, :scope > div")].filter((b) => !b.querySelector("[data-block=true]"));
    const i = blocs.findIndex((b) => /\[BAT\]/.test(b.innerText || ""));
    return (i < 0 ? [] : blocs.slice(0, i)).filter((b) => !(b.innerText || "").replace(/[\s\u200b]/g, "")).length;
  }).catch(() => null);
  // le PDF du BAT monté
  let joint = fichier ? "" : "aucun";
  if (fichier) {
    const nom = path.basename(fichier);
    const champ = dlg.locator("input[type=file]").first();
    if (await champ.count()) {
      await champ.setInputFiles(fichier);
      joint = await page.waitForFunction((n) => ([...document.querySelectorAll("[role=dialog]")].pop()?.innerText || "").includes(n), nom, { timeout: 60000 }).then(() => "joint", () => "envoye_au_champ");
    } else joint = "pas_de_champ";
  }
  const autoApres = await dlg.locator("input[type=checkbox]").first().isChecked().catch(() => null);
  return { tache: trouve.nom, pret: texteOk && (joint === "joint" || joint === "aucun"), texte_remplace: texteOk, piece_jointe: joint, paragraphes_vides: vides,
    envoi_automatique: auto, envoi_automatique_inchange: auto === autoApres, fenetre: "ouverte",
    rappel: "rien n'est envoyé : le graphiste complète le(s) destinataire(s), relit, ajuste et clique lui-même sur ENVOYER" };
}

// ------------------------------------------------------------------ ligne de commande (GraphiDesk)
async function principal(args) {
  const [cmd, arg] = args;
  const sortie = (v) => { process.stdout.write(JSON.stringify(v)); };
  switch (cmd) {
    case "lister": {
      const comptes = lireComptes();
      const etats = await Promise.all(comptes.map((c) => etatNavigateur(c.id)));
      return sortie({ dossier: DOSSIER, comptes: comptes.map((c, i) => ({ ...c, fenetre_ouverte: etats[i].ouvert })) });
    }
    case "modeles": return sortie({ modeles: MODELES });
    case "ajouter": return sortie(ajouterCompte(JSON.parse(arg)));
    case "modifier": return sortie(modifierCompte(JSON.parse(arg)));
    case "supprimer": return sortie(await supprimerCompte(arg));
    case "ouvrir": { const r = await demarrerNavigateur(arg); return sortie(r); }
    case "fermer": return sortie(await fermerNavigateur(arg));
    case "navigateur": return sortie({ exe: trouverNavigateur() });
    case "fp_taches": return sortie(await fpTaches());
    case "fp_projet": return sortie(await fpProjet(arg));
    default: throw new Error("commande inconnue : " + cmd);
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  principal(process.argv.slice(2)).then(() => process.exit(0), (e) => { process.stdout.write(JSON.stringify({ erreur: messageClair(e) })); process.exit(1); });
}
