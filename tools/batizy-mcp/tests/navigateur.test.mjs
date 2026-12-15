// Navigateur DossIzy : garde-fous (fonctions pures) + parcours de bout en bout sur un faux site local, piloté par le vrai serveur MCP
// dans un Chrome invisible. Vérifie : sites du compte, mot de passe refusé, « Commander / Payer » refusés, page de paiement,
// captcha, ajout au panier permis, téléchargement, dépôt de fichier, comptes isolés (cookies séparés).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "dossizy-nav-"));
process.env.DOSSIZY_NAVIGATEUR = path.join(TMP, "navigateur");
const N = await import("../navigateur-moteur.mjs");

test("garde-fous : boutons d'achat", () => {
  for (const t of ["Commander", "Passer la commande", "Valider ma commande", "Payer maintenant", "Procéder au paiement", "Confirmer la commande", "Place order", "Checkout"]) assert.ok(N.estBoutonAchat(t), t);
  for (const t of ["Ajouter au panier", "Voir mon panier", "Mes commandes", "Historique des commandes", "Recommander", "Détail de la commande", "Continuer", "Rechercher", "Pays"]) assert.ok(!N.estBoutonAchat(t), t);
});
test("garde-fous : champs sensibles, sites, page de paiement", () => {
  assert.ok(N.champInterdit({ type: "password" }));
  assert.ok(N.champInterdit({ autocomplete: "cc-number" }));
  assert.ok(N.champInterdit({ name: "numero_de_carte" }));
  assert.ok(N.champInterdit({ name: "iban" }));
  assert.ok(!N.champInterdit({ type: "text", name: "quantite" }));
  assert.ok(!N.champInterdit({ type: "search", name: "q" }));
  assert.ok(N.siteAutorise("https://www.pixartprinting.fr/etiquettes", ["pixartprinting.fr"]));
  assert.ok(N.siteAutorise("https://compte.pixartprinting.fr/", ["pixartprinting.fr"]));
  assert.ok(!N.siteAutorise("https://pixartprinting.fr.evil.com/", ["pixartprinting.fr"]));
  assert.ok(!N.siteAutorise("https://www.google.com/", ["pixartprinting.fr"]));
  assert.ok(N.PAGE_PAIEMENT.test("https://www.pixartprinting.fr/checkout/"));
  assert.ok(N.PAGE_PAIEMENT.test("https://site.fr/paiement?x=1"));
  assert.ok(!N.PAGE_PAIEMENT.test("https://site.fr/panier"));
  assert.deepEqual(N.nettoyerSites(["https://www.Pixartprinting.fr/x", "pixartprinting.fr", " "]), ["pixartprinting.fr"]);
});
test("registre : ajout, modification, ids uniques", () => {
  const a = N.ajouterCompte({ nom: "Pixartprinting — Les Enseignistes", depart: "https://www.pixartprinting.fr/" });
  const b = N.ajouterCompte({ nom: "Pixartprinting — Les Enseignistes", sites: ["pixartprinting.fr"] });
  assert.notEqual(a.id, b.id);
  assert.deepEqual(a.sites, ["pixartprinting.fr"]);
  N.modifierCompte({ id: b.id, nom: "Pixartprinting — Mister Enseignes" });
  assert.equal(N.compte(b.id).nom, "Pixartprinting — Mister Enseignes");
  assert.throws(() => N.ajouterCompte({ nom: "Sans site" }), /site/);
});

// ------------------------------------------------------------------ faux site
const PAGE = (titre, corps) => `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${titre}</title></head><body><h1>${titre}</h1>${corps}</body></html>`;
const site = http.createServer((req, res) => {
  const u = new URL(req.url, "http://x"); const cookie = req.headers.cookie || "";
  const envoyer = (html, entetes = {}) => { res.writeHead(200, { "content-type": "text/html; charset=utf-8", ...entetes }); res.end(html); };
  if (u.pathname === "/") return envoyer(PAGE("Accueil", `<a href="/commandes">Mes commandes</a> <a href="/produit">Étiquettes</a> <a href="http://localhost:${port}/">Site externe</a> <a href="/connexion">Connexion</a> <a href="/captcha">Vérif</a>`));
  if (u.pathname === "/connexion") return envoyer(PAGE("Connexion", `<form><label>E-mail <input name="email" type="email"></label><label>Mot de passe <input name="motdepasse" type="password" value="SECRET-NE-PAS-VOIR"></label><button>Se connecter</button></form>`));
  if (u.pathname === "/se-connecter-test") return envoyer(PAGE("Connecté", "ok"), { "set-cookie": "session=compteA; Path=/" });
  if (u.pathname === "/moi") return envoyer(PAGE("Moi", cookie.includes("session=compteA") ? "Bonjour compte A" : "Visiteur anonyme"));
  if (u.pathname === "/commandes") return envoyer(PAGE("Mes commandes", `<table><tr><td>Commande 4512</td><td>O MY SUSHI Cannes</td><td>20000 étiquettes 50 x 50 mm</td></tr></table><a href="/fichier.pdf">Télécharger le fichier</a>`));
  if (u.pathname === "/fichier.pdf") { res.writeHead(200, { "content-type": "application/pdf", "content-disposition": 'attachment; filename="O_MY_SUSHI_4512.pdf"' }); return res.end("%PDF-1.4 test"); }
  if (u.pathname === "/produit") return envoyer(PAGE("Étiquettes", `<form action="/panier"><label>Format <select name="format"><option value="a">40 x 40 mm</option><option value="b">50 x 50 mm</option></select></label><label>Quantité <input name="quantite" value="1000"></label><button type="submit">Ajouter au panier</button></form>`));
  if (u.pathname === "/panier") return envoyer(PAGE("Panier", `<p>Format : ${u.searchParams.get("format")} — Quantité : ${u.searchParams.get("quantite")}</p><label>Votre fichier <input type="file" name="fichier"></label><button onclick="location.href='/checkout/'">Commander</button> <button onclick="location.href='/checkout/'">Payer maintenant</button>`));
  if (u.pathname === "/checkout/") return envoyer(PAGE("Paiement", `<label>Numéro de carte <input name="cardnumber" autocomplete="cc-number"></label><button>Continuer</button>`));
  if (u.pathname === "/badge") return envoyer(PAGE("Fiche produit", `<p>${"Étiquettes adhésives en rouleau, papier blanc, finition mate. ".repeat(40)}</p><p>Ce site est protégé par reCAPTCHA.</p><iframe src="https://www.google.com/recaptcha/api2/anchor?k=x&size=invisible" width="256" height="60"></iframe>`));
  if (u.pathname === "/defi") return envoyer(PAGE("Vérification", `<iframe src="https://www.google.com/recaptcha/api2/anchor?k=x&size=normal" width="304" height="78"></iframe>`));
  if (u.pathname === "/compta/paiement/") return envoyer(PAGE("Paiements reçus", `<p>Facture FA2612-0042 : 1 250,00 € réglée</p>`));
  if (u.pathname === "/panier2") return envoyer(PAGE("Panier", `<button id="b1">Payer maintenant</button> <button id="b2">Commander</button><form action="/checkout/"><label>Code promo <input name="promo"></label><button type="submit">Valider ma commande</button></form>`));
  if (u.pathname === "/captcha") return envoyer(PAGE("Just a moment...", `<p>Vérifiez que vous êtes humain</p>`));
  res.writeHead(404); res.end();
});
await new Promise((r) => site.listen(0, "127.0.0.1", r));
const port = site.address().port; const BASE = `http://127.0.0.1:${port}`;

const A = N.ajouterCompte({ nom: "Fournisseur A", depart: BASE + "/", sites: ["127.0.0.1"] });
const B = N.ajouterCompte({ nom: "Fournisseur B", depart: BASE + "/", sites: ["127.0.0.1"] });
const G = N.ajouterCompte({ nom: "Mon Dolibarr", modele: "dolibarr", depart: BASE + "/", sites: ["127.0.0.1"] });
const RACINE = path.join(TMP, "batizy"); const ID = "2026-12-15_test";
fs.mkdirSync(path.join(RACINE, ID, "entrees"), { recursive: true });
fs.writeFileSync(path.join(RACINE, ID, "demande.json"), JSON.stringify({ id: ID, cree: "2026-12-15T10:00:00Z", dossier: { chemin: "Y:/x", nom: "TEST" }, etapes: ["analyse"] }));
const client = new Client({ name: "test", version: "1" });
await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.resolve("server.mjs")],
  env: { ...process.env, BATIZY_RACINE: RACINE, DOSSIZY_NAVIGATEUR: process.env.DOSSIZY_NAVIGATEUR, DOSSIZY_NAVIGATEUR_INVISIBLE: "1" } }));
const appel = async (name, args = {}) => { const r = await client.callTool({ name, arguments: { id: ID, ...args } }); assert.ok(!r.isError, JSON.stringify(r.content).slice(0, 800)); return r; };
const json = (r) => JSON.parse(r.content[0].text);
const instant = (r) => r.content.map((c) => c.text || "").join("\n");
const ref = (r, motif) => { const l = instant(r).split("\n").find((x) => motif.test(x) && /\[ref=/.test(x)); assert.ok(l, "élément introuvable : " + motif + "\n" + instant(r).slice(0, 1500)); const m = l.match(/\[ref=([\w-]+)\]/); assert.ok(m, l); return m[1]; };

after(async () => {
  await client.close().catch(() => {});
  await N.fermerNavigateur(A.id); await N.fermerNavigateur(B.id); await N.fermerNavigateur(G.id);
  site.close();
  for (let i = 0; i < 10; i++) { try { fs.rmSync(TMP, { recursive: true, force: true }); break; } catch { await new Promise((r) => setTimeout(r, 500)); } }
});

test("parcours complet sur un faux site", { timeout: 120000 }, async () => {
  const tools = (await client.listTools()).tools.map((t) => t.name);
  for (const t of ["navigateur_comptes", "navigateur_ouvrir", "navigateur_lire", "navigateur_cliquer", "navigateur_saisir", "navigateur_choisir", "navigateur_televerser", "navigateur_telecharger", "navigateur_capture", "navigateur_fermer"]) assert.ok(tools.includes(t), t);
  const c = (await client.callTool({ name: "navigateur_comptes", arguments: {} }));
  assert.ok(json(c).comptes.some((x) => x.id === A.id));

  // accueil puis lien externe : bloqué
  let r = await appel("navigateur_ouvrir", { compte: A.id });
  assert.equal(json(r).titre, "Accueil");
  const refus = await appel("navigateur_cliquer", { compte: A.id, ref: ref(r, /Site externe/) });
  assert.match(json(refus).refuse, /hors des sites/);
  // adresse hors du compte : refusée
  const hors = await client.callTool({ name: "navigateur_ouvrir", arguments: { id: ID, compte: A.id, adresse: "https://www.google.com/" } });
  assert.ok(hors.isError);

  // connexion : mot de passe jamais saisi
  r = await appel("navigateur_ouvrir", { compte: A.id, adresse: BASE + "/connexion" });
  assert.ok(json(r).connexion_demandee); assert.match(json(r).ARRET, /CONNEXION DEMAND/);
  assert.doesNotMatch(instant(r), /SECRET-NE-PAS-VOIR/, "valeur d'un mot de passe montrée à l'IA");
  const mdp = await appel("navigateur_saisir", { compte: A.id, ref: ref(r, /Mot de passe/), texte: "secret" });
  assert.match(json(mdp).refuse, /mot de passe/);
  assert.ok(await appel("navigateur_saisir", { compte: A.id, ref: ref(r, /E-mail/), texte: "test@exemple.fr" }));

  // historique : lecture du texte et téléchargement
  r = await appel("navigateur_ouvrir", { compte: A.id, adresse: BASE + "/commandes" });
  const t = await appel("navigateur_lire", { compte: A.id, texte: true });
  assert.match(instant(t), /O MY SUSHI Cannes/);
  const dl = json(await appel("navigateur_telecharger", { compte: A.id, ref: ref(r, /Télécharger le fichier/) }));
  assert.ok(fs.existsSync(dl.fichier)); assert.match(path.basename(dl.fichier), /O_MY_SUSHI_4512\.pdf/);

  // produit : choix, quantité, ajout au panier PERMIS
  r = await appel("navigateur_ouvrir", { compte: A.id, adresse: BASE + "/produit" });
  await appel("navigateur_choisir", { compte: A.id, ref: ref(r, /combobox/), option: "50 x 50 mm" });
  r = await appel("navigateur_lire", { compte: A.id });
  await appel("navigateur_saisir", { compte: A.id, ref: ref(r, /Quantit/), texte: "20000" });
  r = await appel("navigateur_lire", { compte: A.id });
  r = await appel("navigateur_cliquer", { compte: A.id, ref: ref(r, /Ajouter au panier/) });
  assert.equal(json(r).titre, "Panier");
  assert.match(instant(r), /20000/);

  // dépôt du fichier, puis « Commander » / « Payer » REFUSÉS
  const pdf = path.join(TMP, "FAB.pdf"); fs.writeFileSync(pdf, "%PDF-1.4 fab");
  r = await appel("navigateur_televerser", { compte: A.id, ref: ref(r, /Votre fichier/), fichiers: [pdf] });
  const cmd = await appel("navigateur_cliquer", { compte: A.id, ref: ref(r, /button "Commander"/) });
  assert.match(json(cmd).refuse, /achat refus/);
  const pay = await appel("navigateur_cliquer", { compte: A.id, ref: ref(r, /Payer maintenant/) });
  assert.match(json(pay).refuse, /achat refus/);
  // page de paiement : ouverture refusée
  const chk = await client.callTool({ name: "navigateur_ouvrir", arguments: { id: ID, compte: A.id, adresse: BASE + "/checkout/" } });
  assert.ok(chk.isError);

  // les AUTRES chemins qui cliquent ou valident passent aussi par le garde-fou d'achat
  r = await appel("navigateur_ouvrir", { compte: A.id, adresse: BASE + "/panier2" });
  const viaTelechargement = await appel("navigateur_telecharger", { compte: A.id, ref: ref(r, /button "Payer maintenant"/) });
  assert.match(json(viaTelechargement).refuse, /achat refus/);
  const viaDepot = await appel("navigateur_televerser", { compte: A.id, ref: ref(r, /button "Commander"/), fichiers: [pdf] });
  assert.match(json(viaDepot).refuse, /achat refus/);
  const viaEntree = await appel("navigateur_saisir", { compte: A.id, ref: ref(r, /Code promo/), texte: "NOEL", entree: true });
  assert.match(json(viaEntree).refuse, /achat refus/);
  r = await appel("navigateur_lire", { compte: A.id });
  assert.equal(json(r).titre, "Panier", "toujours sur le panier, rien n'a été validé");

  // captcha : un vrai défi oui, la mention « protégé par reCAPTCHA » + badge invisible non
  r = await appel("navigateur_ouvrir", { compte: A.id, adresse: BASE + "/captcha" });
  assert.ok(json(r).captcha); assert.match(json(r).ARRET, /captcha/);
  r = await appel("navigateur_ouvrir", { compte: A.id, adresse: BASE + "/defi" });
  assert.ok(json(r).captcha, "cadre reCAPTCHA visible");
  r = await appel("navigateur_ouvrir", { compte: A.id, adresse: BASE + "/badge" });
  assert.ok(!json(r).captcha, "badge invisible : pas un défi"); assert.ok(!json(r).ARRET);

  // Dolibarr / FreshProcess : une page « paiement » de lecture reste lisible
  r = await appel("navigateur_ouvrir", { compte: G.id, adresse: BASE + "/compta/paiement/" });
  assert.ok(!json(r).paiement); assert.match(instant(r), /FA2612-0042/);

  // bandeau DossIzy : présent dans la page et ne bloque aucun clic (ajout au panier passé plus haut)
  assert.match(instant(await appel("navigateur_lire", { compte: A.id, texte: true })), /Fenêtre de DossIzy · Fournisseur A/);
  // capture
  const cap = await appel("navigateur_capture", { compte: A.id });
  assert.ok(cap.content.some((x) => x.type === "image"));

  // comptes isolés : la connexion du compte A n'existe pas dans le compte B
  await appel("navigateur_ouvrir", { compte: A.id, adresse: BASE + "/se-connecter-test" });
  r = await appel("navigateur_ouvrir", { compte: A.id, adresse: BASE + "/moi" });
  assert.match(instant(await appel("navigateur_lire", { compte: A.id, texte: true })), /compte A/);
  await appel("navigateur_ouvrir", { compte: B.id, adresse: BASE + "/moi" });
  assert.match(instant(await appel("navigateur_lire", { compte: B.id, texte: true })), /anonyme/);

  // journal du dossier
  const j = fs.readFileSync(path.join(RACINE, ID, "claude", "navigateur.jsonl"), "utf8");
  assert.match(j, /achat_refuse/); assert.match(j, /saisie_refusee/);
  assert.doesNotMatch(j, /secret/);
});

test("la fenêtre survit au serveur et se rouvre (même navigateur)", { timeout: 60000 }, async () => {
  const e1 = await N.etatNavigateur(A.id); assert.ok(e1.ouvert);
  const r = await N.demarrerNavigateur(A.id); assert.equal(r.lance, false); assert.equal(r.port, e1.port);
  await N.fermerNavigateur(B.id);
  assert.equal((await N.etatNavigateur(B.id)).ouvert, false);
  assert.ok(e1.pid, "pid du navigateur relevé par son port de pilotage");
});
