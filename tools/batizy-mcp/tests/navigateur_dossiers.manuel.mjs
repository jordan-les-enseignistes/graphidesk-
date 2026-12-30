// Essai MANUEL « un navigateur par dossier » : deux connecteurs (deux discussions) en même temps sur le MÊME compte, dans une
// appli qui utilise le vrai module des vues (atelier_navigateur_vue.rs). Jamais sur le GraphiDesk ouvert du graphiste.
// Construire l'appli (fenêtre hors de l'écran) : cd tests/essai-vues && cargo build --target-dir <dossier temporaire>
// Usage : DOSSIZY_NAVIGATEUR=<dossier vide> ESSAI_APP=<exe de l'appli d'essai> node tests/navigateur_dossiers.manuel.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const NAV = process.env.DOSSIZY_NAVIGATEUR, APP = process.env.ESSAI_APP;
if (!NAV || !APP || /DossIzy-Outils/i.test(NAV)) { console.log("DOSSIZY_NAVIGATEUR (dossier d'essai) et ESSAI_APP obligatoires"); process.exit(2); }
fs.mkdirSync(NAV, { recursive: true });
const N = await import("../navigateur-moteur.mjs");
const attendre = (ms) => new Promise((r) => setTimeout(r, ms));
const page = (t, c) => `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${t}</title></head><body><h1>${t}</h1>${c}</body></html>`;
const site = http.createServer((q, r) => {
  const u = new URL(q.url, "http://x"), d = u.searchParams.get("d") || "?";
  const env = (h, e = {}) => { r.writeHead(200, { "content-type": "text/html; charset=utf-8", ...e }); r.end(h); };
  if (u.pathname === "/entrer") return env(page("Connecté", "ok"), { "set-cookie": "session=graphiste; Path=/" });
  if (u.pathname === "/moi") return env(page("Moi", /session=graphiste/.test(q.headers.cookie || "") ? "Bonjour graphiste" : "Anonyme"));
  if (u.pathname === "/fichier") { r.writeHead(200, { "content-type": "application/octet-stream", "content-disposition": `attachment; filename="${d}.bin"` }); return r.end("contenu " + d); }
  if (u.pathname === "/projet") return env(page("Projet " + d, `<label>Note <input name="note"></label><a href="/projet?d=${d}-onglet" target="_blank">Nouvel onglet</a>
    <button onclick="location.href='/fichier?d=${d}'">Exporter</button><a href="http://localhost:${port}/">Site externe</a><a href="/projet?d=${d}-suite">Suite</a>`));
  env(page("Accueil", ""));
});
await new Promise((r) => site.listen(0, "127.0.0.1", r));
const port = site.address().port, BASE = `http://127.0.0.1:${port}`;
const C = N.ajouterCompte({ nom: "Essai commun", depart: BASE + "/", sites: ["127.0.0.1"] });
const RACINE = path.join(NAV, "batizy");
const app = spawn(APP, [], { env: { ...process.env }, stdio: "ignore" });
const vues = () => { try { return JSON.parse(fs.readFileSync(path.join(NAV, "vues.json"), "utf8")); } catch { return []; } };
const jusqua = async (f, quoi) => { for (let i = 0; i < 40; i++) { if (f()) return; await attendre(250); } assert.fail("attendu : " + quoi + " — " + JSON.stringify(vues())); };
const txt = (r) => r.content.map((c) => c.text || "").join("\n"), json = (r) => JSON.parse(r.content[0].text);
const ref = (r, m) => { const l = txt(r).split("\n").find((x) => m.test(x) && /\[ref=/.test(x)); assert.ok(l, "introuvable " + m + "\n" + txt(r)); return l.match(/\[ref=([\w-]+)\]/)[1]; };
async function discussion(id) {
  fs.mkdirSync(path.join(RACINE, id, "entrees"), { recursive: true });
  fs.writeFileSync(path.join(RACINE, id, "demande.json"), JSON.stringify({ id, cree: "2026-12-30T10:00:00Z", dossier: { chemin: "Y:/x", nom: id }, etapes: ["analyse"] }));
  const c = new Client({ name: id, version: "1" });
  await c.connect(new StdioClientTransport({ command: process.execPath, args: [path.resolve("server.mjs")], env: { ...process.env, BATIZY_RACINE: RACINE } }));
  const brut = (name, a = {}) => c.callTool({ name, arguments: { id, compte: C.id, ...a } });
  return { id, c, brut, appel: async (n, a) => { const r = await brut(n, a); assert.ok(!r.isError, n + " " + JSON.stringify(r.content).slice(0, 500)); return r; } };
}
// comme GraphiDesk : on lit la réponse, pas le code de sortie (Node peut s'interrompre en se fermant sous Windows)
const ligne = async (action) => {
  const r = await promisify(execFile)(process.execPath, ["navigateur-moteur.mjs", action, C.id], { env: process.env }).catch((e) => e);
  const v = JSON.parse(r.stdout); assert.ok(!v.erreur, v.erreur); return v;
};
const ok = (t) => console.log("  ✔ " + t);
let echec = null, A, B;
try {
  for (let i = 0; i < 60 && !N.integreDisponible(); i++) await attendre(250);
  assert.ok(N.integreDisponible(), "l'appli d'essai ne démarre pas");
  [A, B] = await Promise.all([discussion("dossier_A"), discussion("dossier_B")]);
  await Promise.all([A, B].map((x) => x.appel("navigateur_ouvrir", { adresse: `${BASE}/projet?d=${x.id}` })));
  await jusqua(() => vues().length === 2, "deux vues");
  for (const x of [A, B]) await jusqua(() => (vues().find((v) => v.dossier === x.id)?.adresse || "").endsWith("d=" + x.id), "page de " + x.id);
  ok("deux discussions ouvertes en même temps sur le même compte : deux vues, chacune sur sa page");

  await A.appel("navigateur_ouvrir", { adresse: BASE + "/entrer" });
  await B.appel("navigateur_ouvrir", { adresse: BASE + "/moi" });
  assert.match(txt(await B.appel("navigateur_lire", { texte: true })), /Bonjour graphiste/); ok("connexion faite dans l'une, valable dans l'autre");

  // 12 allers-retours simultanés : chacun écrit et lit chez lui, jamais chez l'autre
  await Promise.all([A, B].map(async (x) => { for (let i = 0; i < 12; i++) {
    const r = await x.appel("navigateur_ouvrir", { adresse: `${BASE}/projet?d=${x.id}_${i}` });
    assert.equal(json(r).titre, `Projet ${x.id}_${i}`);
    const s = await x.appel("navigateur_saisir", { ref: ref(r, /Note/), texte: "note " + x.id + i });
    assert.match(txt(s), new RegExp("note " + x.id + i)); assert.equal(json(s).titre, `Projet ${x.id}_${i}`);
    const t = await x.appel("navigateur_cliquer", { ref: ref(s, /link "Suite"/) });
    assert.equal(json(t).titre, `Projet ${x.id}_${i}-suite`);
  } })); ok("24 parcours croisés (page, saisie, clic) sans aucun mélange");

  let [ra, rb] = await Promise.all([A, B].map((x) => x.appel("navigateur_ouvrir", { adresse: `${BASE}/projet?d=${x.id}` })));
  await Promise.all([[A, ra], [B, rb]].map(async ([x, r]) => { for (let i = 0; i < 5; i++) {
    const f = json(await x.appel("navigateur_telecharger", { ref: ref(r, /Exporter/) })).fichier;
    assert.ok(f.includes(x.id + path.sep), f); assert.equal(fs.readFileSync(f, "utf8"), "contenu " + x.id);
    r = await x.appel("navigateur_lire");
  } }));
  ok("téléchargements par bouton simultanés : chacun dans son dossier");

  rb = await B.appel("navigateur_lire"); ra = await A.appel("navigateur_lire");
  const o = await A.appel("navigateur_cliquer", { ref: ref(ra, /Nouvel onglet/) });
  await attendre(800);
  assert.equal(json(await A.appel("navigateur_lire")).titre, "Projet dossier_A-onglet", JSON.stringify(json(o)));
  assert.equal(json(await B.appel("navigateur_lire")).titre, "Projet dossier_B"); ok("lien « nouvel onglet » : reste dans la vue du dossier");
  for (const x of [A, B]) { const r = await x.appel("navigateur_lire"); assert.match(json(await x.appel("navigateur_cliquer", { ref: ref(r, /Site externe/) })).refuse, /hors des sites/); }
  ok("garde-fou des sites actif dans les deux");

  // lecture faite par GraphiDesk (sans dossier) : troisième vue, les deux autres ne bougent pas
  await ligne("ouvrir");
  await jusqua(() => vues().length === 3 && vues().some((v) => !v.dossier), "vue sans dossier");
  assert.equal(json(await B.appel("navigateur_lire")).titre, "Projet dossier_B"); ok("ouverture sans dossier : une vue à part");

  // ancien connecteur (demande sans « par_dossier ») : refusé, aucune vue touchée
  fs.writeFileSync(path.join(NAV, "demandes", "ancien.json"), JSON.stringify({ action: "ouvrir", compte: C.id, dossier: A.id }));
  await jusqua(() => fs.existsSync(path.join(NAV, "reponses", "ancien.json")), "réponse à l'ancien connecteur");
  assert.match(fs.readFileSync(path.join(NAV, "reponses", "ancien.json"), "utf8"), /pas à jour/); assert.equal(vues().length, 3);
  ok("ancien connecteur refusé, avec la marche à suivre");

  await A.appel("navigateur_fermer");
  await jusqua(() => !vues().some((v) => v.dossier === A.id), "vue A fermée");
  assert.equal(json(await B.appel("navigateur_lire")).titre, "Projet dossier_B"); ok("fermer le navigateur d'un dossier laisse celui de l'autre");
  assert.equal(json(await A.appel("navigateur_ouvrir", { adresse: BASE + "/moi" })).titre, "Moi");
  assert.match(txt(await A.appel("navigateur_lire", { texte: true })), /Bonjour graphiste/); ok("réouverture : toujours connecté");

  fs.writeFileSync(path.join(NAV, "archiver.txt"), B.id);
  await jusqua(() => !vues().some((v) => v.dossier === B.id), "vues de B fermées à l'archivage");
  assert.equal(json(await A.appel("navigateur_lire")).titre, "Moi"); ok("archiver un dossier ferme ses vues seulement");

  await ligne("fermer");
  await jusqua(() => vues().length === 0, "tout fermé");
  assert.equal(json(await A.appel("navigateur_ouvrir", { adresse: `${BASE}/projet?d=retour` })).titre, "Projet retour"); ok("tout fermé puis rouvert");
} catch (e) { echec = e; }
await Promise.all([A, B].map((x) => x?.c.close().catch(() => {})));
app.kill(); site.close();
if (echec) { console.log("ÉCHEC : " + (echec.stack || echec.message)); process.exit(1); }
console.log("TOUT EST BON (un navigateur par dossier)"); process.exit(0);
