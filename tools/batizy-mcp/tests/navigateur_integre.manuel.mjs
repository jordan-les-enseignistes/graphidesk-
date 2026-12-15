// Essai MANUEL des garde-fous dans le navigateur INTÉGRÉ à GraphiDesk (GraphiDesk / la Bêta doit être ouverte).
// Comptes d'essai temporaires sur un faux site local (supprimés à la fin, connexions comprises).
// Usage : node tests/navigateur_integre.manuel.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const N = await import("../navigateur-moteur.mjs");
if (!N.integreDisponible()) { console.log("GraphiDesk n'est pas ouvert : essai impossible"); process.exit(2); }

const PAGE = (titre, corps) => `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${titre}</title></head><body><h1>${titre}</h1>${corps}</body></html>`;
const site = http.createServer((req, res) => {
  const u = new URL(req.url, "http://x"); const cookie = req.headers.cookie || "";
  const env = (html, h = {}) => { res.writeHead(200, { "content-type": "text/html; charset=utf-8", ...h }); res.end(html); };
  if (u.pathname === "/") return env(PAGE("Accueil", `<a href="http://localhost:${port}/">Site externe</a> <a href="/produit">Étiquettes</a>`));
  if (u.pathname === "/connexion") return env(PAGE("Connexion", `<form><label>E-mail <input name="email" type="email"></label><label>Mot de passe <input name="motdepasse" type="password" value="SECRET-NE-PAS-VOIR"></label><button>Se connecter</button></form>`));
  if (u.pathname === "/fichier.pdf") { res.writeHead(200, { "content-type": "application/pdf", "content-disposition": 'attachment; filename="essai.pdf"' }); return res.end("%PDF-1.4"); }
  if (u.pathname === "/produit") return env(PAGE("Étiquettes", `<form action="/panier"><label>Quantité <input name="quantite" value="1000"></label><button type="submit">Ajouter au panier</button></form><a href="/fichier.pdf">Télécharger le fichier</a>`));
  if (u.pathname === "/panier") return env(PAGE("Panier", `<p>Quantité : ${u.searchParams.get("quantite")}</p><label>Votre fichier <input type="file"></label><button onclick="location.href='/checkout/'">Commander</button> <button>Payer maintenant</button><form action="/checkout/"><label>Code promo <input name="promo"></label><button type="submit">Valider ma commande</button></form>`));
  if (u.pathname === "/checkout/") return env(PAGE("Paiement", "carte"));
  if (u.pathname === "/captcha") return env(PAGE("Just a moment...", "<p>Vérifiez que vous êtes humain</p>"));
  if (u.pathname === "/se-connecter-test") return env(PAGE("Connecté", "ok"), { "set-cookie": "session=compteA; Path=/" });
  if (u.pathname === "/moi") return env(PAGE("Moi", cookie.includes("session=compteA") ? "Bonjour compte A" : "Visiteur anonyme"));
  res.writeHead(404); res.end();
});
await new Promise((r) => site.listen(0, "127.0.0.1", r));
const port = site.address().port, BASE = `http://127.0.0.1:${port}`;
const A = N.ajouterCompte({ nom: "Essai intégré A (temporaire)", depart: BASE + "/", sites: ["127.0.0.1"] });
const B = N.ajouterCompte({ nom: "Essai intégré B (temporaire)", depart: BASE + "/", sites: ["127.0.0.1"] });
const RACINE = fs.mkdtempSync(path.join(os.tmpdir(), "dossizy-integre-")); const ID = "2026-12-15_essai";
fs.mkdirSync(path.join(RACINE, ID, "entrees"), { recursive: true });
fs.writeFileSync(path.join(RACINE, ID, "demande.json"), JSON.stringify({ id: ID, cree: "2026-12-15T10:00:00Z", dossier: { chemin: "Y:/x", nom: "ESSAI" }, etapes: ["analyse"] }));
const client = new Client({ name: "essai", version: "1" });
await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.resolve("server.mjs")], env: { ...process.env, BATIZY_RACINE: RACINE } }));
const appel = async (name, args = {}) => { const r = await client.callTool({ name, arguments: { id: ID, ...args } }); assert.ok(!r.isError, JSON.stringify(r.content).slice(0, 600)); return r; };
const json = (r) => JSON.parse(r.content[0].text);
const tout = (r) => r.content.map((c) => c.text || "").join("\n");
const ref = (r, m) => { const l = tout(r).split("\n").find((x) => m.test(x) && /\[ref=/.test(x)); assert.ok(l, "introuvable " + m); return l.match(/\[ref=([\w-]+)\]/)[1]; };
const ok = (t) => console.log("  ✔ " + t);
let echec = null;
try {
  let r = await appel("navigateur_ouvrir", { compte: A.id });
  assert.equal(json(r).titre, "Accueil"); ok("vue intégrée ouverte sur le faux site");
  assert.match(json(await appel("navigateur_cliquer", { compte: A.id, ref: ref(r, /Site externe/) })).refuse, /hors des sites/); ok("lien hors site refusé");
  assert.ok((await client.callTool({ name: "navigateur_ouvrir", arguments: { id: ID, compte: A.id, adresse: "https://www.google.com/" } })).isError); ok("adresse hors site refusée");
  r = await appel("navigateur_ouvrir", { compte: A.id, adresse: BASE + "/connexion" });
  assert.ok(json(r).connexion_demandee); ok("page de connexion détectée");
  assert.doesNotMatch(tout(r), /SECRET-NE-PAS-VOIR/); ok("la valeur d'un champ mot de passe n'est jamais montrée à l'IA (instantané)");
  assert.doesNotMatch(tout(await appel("navigateur_lire", { compte: A.id, texte: true })), /SECRET-NE-PAS-VOIR/); ok("… ni dans le texte de la page");
  assert.match(json(await appel("navigateur_saisir", { compte: A.id, ref: ref(r, /Mot de passe/), texte: "x" })).refuse, /mot de passe/); ok("saisie dans le mot de passe refusée");
  r = await appel("navigateur_ouvrir", { compte: A.id, adresse: BASE + "/produit" });
  const dl = json(await appel("navigateur_telecharger", { compte: A.id, ref: ref(r, /Télécharger le fichier/) })); assert.ok(fs.existsSync(dl.fichier)); ok("téléchargement");
  await appel("navigateur_saisir", { compte: A.id, ref: ref(r, /Quantit/), texte: "20000" });
  r = await appel("navigateur_lire", { compte: A.id });
  r = await appel("navigateur_cliquer", { compte: A.id, ref: ref(r, /Ajouter au panier/) });
  assert.equal(json(r).titre, "Panier"); assert.match(tout(r), /20000/); ok("ajout au panier permis");
  const pdf = path.join(RACINE, "FAB.pdf"); fs.writeFileSync(pdf, "%PDF-1.4");
  r = await appel("navigateur_televerser", { compte: A.id, ref: ref(r, /Votre fichier/), fichiers: [pdf] }); ok("dépôt de fichier");
  assert.match(json(await appel("navigateur_cliquer", { compte: A.id, ref: ref(r, /button "Commander"/) })).refuse, /achat refus/); ok("« Commander » refusé");
  assert.match(json(await appel("navigateur_telecharger", { compte: A.id, ref: ref(r, /Payer maintenant/) })).refuse, /achat refus/); ok("« Payer » refusé par le téléchargement");
  assert.match(json(await appel("navigateur_televerser", { compte: A.id, ref: ref(r, /button "Commander"/), fichiers: [pdf] })).refuse, /achat refus/); ok("« Commander » refusé par le dépôt de fichier");
  assert.match(json(await appel("navigateur_saisir", { compte: A.id, ref: ref(r, /Code promo/), texte: "X", entree: true })).refuse, /achat refus/); ok("Entrée sur « Valider ma commande » refusée");
  assert.ok((await client.callTool({ name: "navigateur_ouvrir", arguments: { id: ID, compte: A.id, adresse: BASE + "/checkout/" } })).isError); ok("page de paiement refusée");
  r = await appel("navigateur_ouvrir", { compte: A.id, adresse: BASE + "/captcha" }); assert.ok(json(r).captcha); ok("captcha détecté");
  await appel("navigateur_ouvrir", { compte: A.id, adresse: BASE + "/se-connecter-test" });
  await appel("navigateur_ouvrir", { compte: A.id, adresse: BASE + "/moi" });
  assert.match(tout(await appel("navigateur_lire", { compte: A.id, texte: true })), /compte A/);
  await appel("navigateur_ouvrir", { compte: B.id, adresse: BASE + "/moi" });
  assert.match(tout(await appel("navigateur_lire", { compte: B.id, texte: true })), /anonyme/); ok("comptes isolés (connexions séparées)");
  assert.doesNotMatch(tout(await appel("navigateur_lire", { compte: A.id, texte: true })), /Fenêtre de DossIzy/); ok("pas de bandeau dans le panneau intégré");
} catch (e) { echec = e; }
await client.close().catch(() => {});
for (const c of [A, B]) { const s = await N.supprimerCompte(c.id); if (!s.profil_efface) console.log("  ⚠ connexions de " + c.id + " pas entièrement effacées"); }
site.close(); fs.rmSync(RACINE, { recursive: true, force: true });
if (echec) { console.log("ÉCHEC : " + echec.message); process.exit(1); }
console.log("TOUT EST BON (navigateur intégré)"); process.exit(0);
