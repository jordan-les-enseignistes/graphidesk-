// Navigateur DossIzy (Jordan, 15/12/2026) : DossIzy consulte les sites (fournisseurs, FreshProcess, Dolibarr…) avec les
// connexions du graphiste, prépare le panier, et c'est TOUJOURS le graphiste qui commande et paie.
//
// - Un COMPTE = un profil de navigateur isolé (cookies à part) : « Pixartprinting — Les Enseignistes », « Mon FreshProcess »…
//   Registre : <DossIzy-Outils>\navigateur\comptes.json ; profil : <DossIzy-Outils>\navigateur\profils\<id>\.
//   Rien ne part en ligne : les connexions restent sur le poste du graphiste.
// - Chaque compte ouvert = UN Chrome (ou Edge) lancé à part, fenêtre visible, sur lequel DossIzy se branche (CDP, 127.0.0.1) :
//   la fenêtre survit à la fin du tour de l'IA (le graphiste y valide son panier), et le bouton « Se connecter » de GraphiDesk
//   ouvre le MÊME navigateur (un profil ne peut être ouvert que par un seul Chrome).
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
export async function demarrerNavigateur(id, adresse, dossierSession) {
  const c = compte(id);
  if (integreDisponible()) {
    const { port } = await demandeGraphidesk("ouvrir", { compte: id, adresse: adresse || null, dossier: dossierSession || null });
    for (let i = 0; i < 80 && !(await repond(port)); i++) await attendre(250);
    if (!(await repond(port))) throw new Error("la vue intégrée du navigateur ne répond pas");
    etatIntegre.set(id, port);
    const comptes = lireComptes(); const cc = comptes.find((x) => x.id === id); if (cc) { cc.ouvert = new Date().toISOString(); ecrireComptes(comptes); }
    return { ouvert: true, port, integre: true, lance: true };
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
export async function fermerNavigateur(id, { tout = false } = {}) {
  if (integreDisponible()) {
    try { await demandeGraphidesk("fermer", { compte: id }, 15000); } catch { /* pas de vue intégrée */ }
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
const sessions = new Map(); // id du compte -> { browser, context, page, bloques: [] }
export async function brancher(id, adresse, dossierSession) {
  const c = compte(id);
  let s = sessions.get(id);
  if (s && s.browser.isConnected()) return s;
  const { port, integre } = await demarrerNavigateur(id, adresse, dossierSession);
  const { chromium } = await import("playwright-core");
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 15000 });
  const context = browser.contexts()[0] || await browser.newContext();
  s = { browser, context, page: null, bloques: [], compte: c };
  // garde-fou « sites du compte » : toute navigation de la page principale hors des sites autorisés est refusée
  await context.route("**/*", (route) => {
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
  browser.on("disconnected", () => sessions.delete(id));
  sessions.set(id, s);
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
    return {
      tag: el.tagName.toLowerCase(), type: el.getAttribute("type") || "", name: el.getAttribute("name") || "", id: el.id || "",
      autocomplete: el.getAttribute("autocomplete") || "", placeholder: el.getAttribute("placeholder") || "", label: lab,
      texte: (el.innerText || (el.type === "password" ? "" : el.value) || el.getAttribute("aria-label") || el.getAttribute("title") || el.getAttribute("alt") || "").trim().slice(0, 200),
      href: el.closest("a") ? el.closest("a").href : "",
      formulaireTexte: el.form ? [...el.form.querySelectorAll("button,input[type=submit]")].map((b) => (b.innerText || b.value || "").trim()).join(" | ").slice(0, 300) : "",
    };
  }, null, { timeout: 8000 });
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
    default: throw new Error("commande inconnue : " + cmd);
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  principal(process.argv.slice(2)).then(() => process.exit(0), (e) => { process.stdout.write(JSON.stringify({ erreur: e.message || String(e) })); process.exit(1); });
}
