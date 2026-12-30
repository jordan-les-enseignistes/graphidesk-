// Navigateur INTÉGRÉ (une vue par dossier) testé SANS AFFICHAGE : un faux GraphiDesk répond aux demandes du connecteur avec des
// pages d'un Edge / Chrome invisible. Jamais de fenêtre à l'écran (Jordan, 30/12/2026).
// Vérifie : page figée relancée toute seule, message clair, garde-fou « sites du compte » sur les pages seulement.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import net from "node:net";
import { spawn, execFileSync } from "node:child_process";

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "dossizy-vue-")), NAV = path.join(TMP, "navigateur");
process.env.DOSSIZY_NAVIGATEUR = NAV; delete process.env.DOSSIZY_NAVIGATEUR_CHROME;
fs.mkdirSync(path.join(NAV, "demandes"), { recursive: true }); fs.mkdirSync(path.join(NAV, "reponses"), { recursive: true });
const N = await import("../navigateur-moteur.mjs");
const attendre = (ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------ faux sites (127.0.0.1 = site du compte, localhost = site étranger)
const SCRIPTS = 137, vus = { taches: 0, scripts: 0 }, retenues = new Set(), recu = {};
let figer = 0;   // nombre d'ouvertures de /tasks à figer
const PAGE = (t, c) => `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${t}</title></head><body><h1>${t}</h1>${c}</body></html>`;
const site = http.createServer((q, r) => {
  const u = new URL(q.url, "http://x"), html = (h) => { r.writeHead(200, { "content-type": "text/html; charset=utf-8" }); r.end(h); };
  if (u.pathname.startsWith("/s/")) {   // un des 137 scripts ; page figée : 92 ne reçoivent jamais de réponse
    vus.scripts++;
    if (u.searchParams.get("f") === "1" && Number(u.pathname.slice(3)) >= 45) { retenues.add(r); return; }
    r.writeHead(200, { "content-type": "text/javascript", "cache-control": "max-age=600" }); return r.end("window.n=(window.n||0)+1;");
  }
  if (u.pathname === "/tasks") {
    vus.taches++; const f = figer > 0 ? 1 : 0; if (f) figer--;
    return html(`<!doctype html><html><head><title>Freshprocess</title>${Array.from({ length: SCRIPTS }, (_, i) => `<script defer src="/s/${i}?f=${f}"></script>`).join("")}</head>
      <body><header><p class="user">Graph - Essai</p></header><div id="root"></div><script>addEventListener("DOMContentLoaded",()=>{ document.getElementById("root").innerHTML=
      '<div class="MuiAccordion-root"><div class="MuiAccordionSummary-root">Graph - Essai</div><div class="contact-tasks-section"><div class="MuiGrid-container"><div>CO2612-0001 - CLIENT - Enseigne- GRAPHISME – BAT</div><div>A faire</div><div>-</div><div>x</div></div></div></div>'; })</script></body></html>`);
  }
  if (u.pathname === "/vide") return html(PAGE("Vide", ""));
  if (u.pathname === "/liens") return html(PAGE("Liens", `<a id="dehors" href="http://localhost:${port}/vide">Dehors</a><a id="tour" href="/redirige">Tour</a>
    <iframe id="cadre" src="http://localhost:${port}/vide"></iframe><a id="fic" href="/fichier">Fichier</a>
    <form method="post" action="/recu"><input name="a" value="42"><button id="ok">Valider</button></form>`));
  if (u.pathname === "/redirige") { r.writeHead(302, { location: `http://localhost:${port}/vide` }); return r.end(); }
  if (u.pathname === "/recu") { let c = ""; q.on("data", (d) => { c += d; }).on("end", () => { recu.poste = (recu.poste || 0) + 1; recu.corps = c; html(PAGE("Reçu", c)); }); return; }
  if (u.pathname === "/fichier") { r.writeHead(200, { "content-type": "application/octet-stream", "content-disposition": 'attachment; filename="essai.bin"' }); return r.end("contenu"); }
  r.writeHead(404); r.end();
});
await new Promise((r) => site.listen(0, r));
const port = site.address().port, BASE = `http://127.0.0.1:${port}`;

// ------------------------------------------------------------------ faux GraphiDesk : même échange de fichiers que atelier_navigateur_vue.rs
const cdp = await new Promise((r) => { const s = net.createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => r(p)); }); });
const nav = spawn(N.trouverNavigateur(), [`--user-data-dir=${path.join(TMP, "profil")}`, `--remote-debugging-port=${cdp}`, "--headless=new", "--no-first-run", "--window-size=1400,950", "about:blank"], { stdio: "ignore", windowsHide: true });
const vues = new Map();
const battre = () => { try { fs.writeFileSync(path.join(NAV, "graphidesk.json"), JSON.stringify({ pid: process.pid, t: Date.now() })); } catch { /* fin du test */ } };
let occupe = false;
const boucle = setInterval(async () => {
  battre(); if (occupe) return; occupe = true;
  try {
    for (const f of fs.readdirSync(path.join(NAV, "demandes")).filter((x) => x.endsWith(".json"))) {
      const d = JSON.parse(fs.readFileSync(path.join(NAV, "demandes", f), "utf8")); fs.unlinkSync(path.join(NAV, "demandes", f));
      const cle = d.compte + "|" + (d.dossier || "");
      if (d.action === "ouvrir" && !vues.has(cle)) vues.set(cle, (await (await fetch(`http://127.0.0.1:${cdp}/json/new?${encodeURIComponent(d.adresse || BASE + "/vide")}`, { method: "PUT" })).json()).id);
      fs.writeFileSync(path.join(NAV, "reponses", f), JSON.stringify(d.action === "ouvrir" ? { port: cdp, cible: vues.get(cle), vue: cle } : { ferme: true }));
    }
  } catch { /* prochain tour */ } finally { occupe = false; }
}, 100);

const FP = N.ajouterCompte({ nom: "Mon FreshProcess", modele: "freshprocess", depart: BASE + "/", sites: ["127.0.0.1"] });
const A = N.ajouterCompte({ nom: "Fournisseur", depart: BASE + "/vide", sites: ["127.0.0.1"] });
const journal = () => { try { return fs.readFileSync(path.join(NAV, "pages_figees.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l)); } catch { return []; } };
before(async () => { battre(); for (let i = 0; i < 80; i++) { try { await fetch(`http://127.0.0.1:${cdp}/json/version`); return; } catch { await attendre(200); } } assert.fail("navigateur invisible absent"); });
after(async () => {
  clearInterval(boucle); await N.deconnecterTout(); for (const r of retenues) r.destroy(); site.closeAllConnections(); site.close();
  try { execFileSync("taskkill", ["/PID", String(nav.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true }); } catch { /* déjà parti */ }
  for (let i = 0; i < 10; i++) { try { fs.rmSync(TMP, { recursive: true, force: true }); break; } catch { await attendre(300); } }
});

test("tâches FreshProcess : page figée (92 fichiers jamais arrivés) relancée toute seule", { timeout: 60000 }, async () => {
  figer = 1;
  const d = Date.now(), r = await N.fpTaches();
  assert.equal(vus.taches, 2, "une seule relance");
  assert.equal(r.trouve, true, JSON.stringify(r)); assert.equal(r.taches.length, 1); assert.equal(r.taches[0].ref, "CO2612-0001");
  assert.ok(Date.now() - d < 30000, "relancée au bout de 12 s : " + (Date.now() - d));
  const j = journal(); assert.equal(j[0].scripts_manquants, 92, JSON.stringify(j[0])); assert.equal(j[0].scripts, SCRIPTS); assert.equal(j[0].etat, "interactive");
  assert.equal(j[1].repartie_a_l_essai, 2);
});
test("tâches FreshProcess : page saine ouverte du premier coup, sans trace", { timeout: 30000 }, async () => {
  const avant = vus.taches, traces = journal().length;
  assert.equal((await N.fpTaches()).taches.length, 1);
  assert.equal(vus.taches, avant + 1); assert.equal(journal().length, traces);
});
test("page figée pour de bon, contenu absent, site injoignable : messages clairs", { timeout: 60000 }, async () => {
  const s = await N.brancher(FP.id, undefined, "messages"), page = await N.pageActive(s);
  const clair = async (p, motif) => { const e = await p.then(() => null, (x) => x); assert.ok(e, "erreur attendue"); assert.match(e.message, motif); assert.doesNotMatch(e.message, /Call log|page\.|\u001b|\[\d+m|ms exceeded/); };
  figer = 9; await clair(N.allerA(page, BASE + "/tasks", { delais: [1200, 1200] }), /ne finit pas de s'afficher, même après 2 essais/); figer = 0;
  await clair(N.allerA(page, BASE + "/vide", { pret: () => !!document.querySelector(".absent"), delais: [600, 600] }), /ne finit pas de s'afficher/);
  await clair(N.allerA(page, "http://127.0.0.1:1/", { delais: [4000] }), /n'a pas pu s'ouvrir/);
  await clair(N.allerA(page, "http://127.0.0.1:59999/", { delais: [4000] }), /127\.0\.0\.1 est injoignable/);
  assert.equal(N.messageClair(new Error('page.goto: Timeout 45000ms exceeded.\nCall log:\n\u001b[2m  - navigating to "https://x.fr/"\u001b[22m')), "La page a mis trop de temps à répondre : réessaie.");
  await N.allerA(page, BASE + "/tasks", { delais: [8000] }); assert.equal(await page.evaluate(() => window.n), SCRIPTS, "la même vue repart ensuite");
});
test("vue déjà figée quand DossIzy s'y branche", { timeout: 60000 }, async () => {
  figer = 1;
  const d = Date.now(), s = await N.brancher(FP.id, BASE + "/tasks", "deja_figee"), page = await N.pageActive(s), branche = Date.now() - d;
  await N.allerA(page, BASE + "/tasks", { pret: () => !!document.querySelector(".contact-tasks-section"), delais: [6000, 8000] });
  assert.equal(await page.evaluate(() => window.n), SCRIPTS); assert.ok(branche < 8000, "branchement en " + branche + " ms");
});
test("garde-fou « sites du compte » : pages seulement", { timeout: 60000 }, async () => {
  const s = await N.brancher(A.id, undefined, "dossier"), page = await N.pageActive(s);
  await N.allerA(page, BASE + "/liens");
  await page.frameLocator("#cadre").locator("h1").waitFor({ timeout: 5000 });
  assert.equal(s.bloques.length, 0, "cadre d'un autre site : affiché");
  // lien vers un autre site : refusé, signalé, on reste sur la page
  await page.locator("#dehors").click(); await attendre(700);
  assert.deepEqual(s.bloques.splice(0), [`http://localhost:${port}/vide`]); assert.doesNotMatch(page.url(), /localhost/);
  await N.allerA(page, BASE + "/liens");
  await page.evaluate((u) => { location.href = u; }, `http://localhost:${port}/vide`).catch(() => {}); await attendre(700);
  assert.equal(s.bloques.splice(0).length, 1, "navigation par script : refusée");
  await assert.rejects(N.allerA(page, `http://localhost:${port}/vide`), /ERR_BLOCKED_BY_CLIENT/); s.bloques.splice(0);
  // téléchargement et formulaire : passent, une seule fois
  await N.allerA(page, BASE + "/liens");
  const f = await N.telecharger(s, page, () => page.locator("#fic").click(), TMP); assert.equal(fs.readFileSync(f, "utf8"), "contenu");
  await page.locator("#ok").click(); await page.locator("h1", { hasText: "Reçu" }).waitFor({ timeout: 5000 });
  assert.equal(recu.corps, "a=42"); assert.equal(recu.poste, 1);
  // redirection vers un autre site : suivie comme avant, mais signalée à l'IA
  await N.allerA(page, BASE + "/liens"); await page.locator("#tour").click(); await page.waitForURL(/localhost/, { timeout: 5000 });
  assert.equal((await N.diagnostic(page, s.compte)).hors_site, true);
});
