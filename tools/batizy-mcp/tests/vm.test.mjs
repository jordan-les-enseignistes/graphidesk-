// Agent de la VM en vrai (tools/vm/agent-vm.ps1), lancé sur ce PC dans un dossier temporaire, avec des scripts inoffensifs :
// même sortie qu'un lancement direct, refus hors des dossiers autorisés, arrêt d'un script trop long, interrupteur et VM muette.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, execFile } from "node:child_process";
import { modeAdobe, psVm } from "../vm.mjs";

const RACINE = fs.mkdtempSync(path.join(os.tmpdir(), "dossizy-vm-"));
const AUTORISE = path.join(RACINE, "outils"); fs.mkdirSync(AUTORISE);
const AILLEURS = path.join(RACINE, "ailleurs"); fs.mkdirSync(AILLEURS);
fs.mkdirSync(path.join(RACINE, "_vm"));
const ecrire = (f, t) => fs.writeFileSync(f, "﻿" + t, "utf8");
ecrire(path.join(AUTORISE, "echo.ps1"), 'param([string]$A, [string]$B)\nWrite-Output "bonjour é : [$A] [$B]"\n[Console]::Error.WriteLine("sur stderr")\nexit 3\n');
ecrire(path.join(AUTORISE, "long.ps1"), "Start-Sleep -Seconds 30\n");
ecrire(path.join(AILLEURS, "interdit.ps1"), 'Write-Output "ne doit jamais tourner"\n');
const PACK = path.join(RACINE, "pack", "connecteur");   // jamais créé : la VM ne voit pas ce dossier
const AGENT = process.env.DOSSIZY_AGENT_TEST || path.resolve("..", "vm", "agent-vm.ps1");
const agent = spawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", AGENT, "-File", path.join(RACINE, "_vm"), "-Racines", AUTORISE, "-Connecteur", PACK, "-SansLecteurs"], { stdio: "ignore", windowsHide: true });
const local = (f, args) => new Promise((ok) => execFile("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", f, ...args], { encoding: "utf8", windowsHide: true },
  (err, stdout, stderr) => ok({ code: err ? err.code : 0, stdout, stderr })));

test("interrupteur éteint : Adobe du PC, comme avant", () => {
  assert.equal(modeAdobe(RACINE), "local");
});

test("VM activée : l'agent répond, sortie identique à un lancement direct", async () => {
  fs.writeFileSync(path.join(RACINE, "_vm", "config.json"), JSON.stringify({ actif: true }));
  for (let i = 0; i < 60 && modeAdobe(RACINE) !== "vm"; i++) await new Promise((r) => setTimeout(r, 500));
  assert.equal(modeAdobe(RACINE), "vm");
  const args = ["a b", 'c"d \\e\\'];
  const v = await psVm(RACINE, path.join(AUTORISE, "echo.ps1"), args, 20_000, { attente: 150 });
  const l = await local(path.join(AUTORISE, "echo.ps1"), args);
  assert.equal(v.code, 3); assert.equal(l.code, 3);
  assert.equal(v.stdout, l.stdout);
  assert.match(v.stderr, /sur stderr/);
  assert.ok(!fs.readdirSync(path.join(RACINE, "_vm")).some((f) => f.endsWith(".demande.json") || f.endsWith(".resultat.json")), "file nettoyée");
});

test("script hors des dossiers autorisés : refusé, jamais exécuté", async () => {
  const v = await psVm(RACINE, path.join(AILLEURS, "interdit.ps1"), [], 20_000, { attente: 150 });
  assert.equal(v.code, 1); assert.match(v.stderr, /refusé/); assert.doesNotMatch(v.stdout, /jamais tourner/);
  const v2 = await psVm(RACINE, path.join(AUTORISE, "..", "ailleurs", "interdit.ps1"), [], 20_000, { attente: 150 });
  assert.match(v2.stderr, /refusé/);
});

test("lanceur nommé par le pack d'outils (panne du 14/12/2026) : ramené au dossier autorisé, arguments compris, sans rien ouvrir de plus", async () => {
  const v = await psVm(RACINE, path.join(PACK, "outils", "echo.ps1"), [path.join(PACK, "outils", "x y.jsx"), "simple"], 20_000, { attente: 150 });
  assert.equal(v.code, 3, v.stderr);
  assert.ok(v.stdout.includes(`[${path.join(AUTORISE, "x y.jsx")}] [simple]`), v.stdout);
  // sortir du dossier par « .. », ou un autre dossier du pack : toujours refusé
  for (const f of [PACK + "\\outils\\..\\ailleurs\\interdit.ps1", path.join(PACK, "autre", "interdit.ps1")]) {
    const r = await psVm(RACINE, f, [], 20_000, { attente: 150 });
    assert.equal(r.code, 1); assert.match(r.stderr, /refusé/);
  }
});

test("demande que DossIzy n'attend plus (échéance passée) : jamais exécutée", async () => {
  const base = path.join(RACINE, "_vm", "0_orpheline");
  fs.writeFileSync(base + ".demande.json", JSON.stringify({ script: path.join(AUTORISE, "echo.ps1"), args: [], delai_ms: 20_000, expire: Date.now() - 1000 }));
  let r = null;
  for (let i = 0; i < 40 && !r; i++) { await new Promise((ok) => setTimeout(ok, 250)); try { r = JSON.parse(fs.readFileSync(base + ".resultat.json", "utf8").replace(/^﻿/, "")); } catch { /* pas encore */ } }
  assert.ok(r, "l'agent a répondu");
  assert.match(Buffer.from(r.stderr_b64, "base64").toString("utf8"), /expirée/);
  assert.equal(r.stdout_b64, "");
  fs.rmSync(base + ".demande.json"); fs.rmSync(base + ".resultat.json");
});

test("script trop long : arrêté au délai", async () => {
  const t = Date.now();
  const v = await psVm(RACINE, path.join(AUTORISE, "long.ps1"), [], 2_000, { attente: 150 });
  assert.equal(v.tue, true); assert.ok(Date.now() - t < 20_000);
});

test("long script : le signe de vie continue (« travaille », nom du script) pour l'icône de surveillance", async () => {
  const fa = path.join(RACINE, "_vm", "agent.json");
  const lire = () => { try { return JSON.parse(fs.readFileSync(fa, "utf8").replace(/^﻿/, "")); } catch { return null; } };
  const enCours = psVm(RACINE, path.join(AUTORISE, "long.ps1"), [], 14_000, { attente: 150 });
  await new Promise((ok) => setTimeout(ok, 11_000));   // au-delà d'un seul battement de 5 s
  const a = lire();
  assert.equal(a.etat, "travaille"); assert.equal(a.demande, "long.ps1");
  assert.ok(Date.now() - a.t < 7_000, "battement récent pendant le script");
  const v = await enCours; assert.equal(v.tue, true);
});

test("VM activée mais muette : erreur claire, pas de repli silencieux (sauf repli local demandé)", async () => {
  agent.kill(); await new Promise((ok) => setTimeout(ok, 1500));
  // dernier signe de vie il y a 10 min : date écrite ET date du fichier anciennes
  const fa = path.join(RACINE, "_vm", "agent.json"), vieux = new Date(Date.now() - 10 * 60_000);
  fs.writeFileSync(fa, JSON.stringify({ t: vieux.getTime() })); fs.utimesSync(fa, vieux, vieux);
  const m = modeAdobe(RACINE);
  assert.ok(m.erreur && /ne répond pas/.test(m.erreur));
  fs.writeFileSync(path.join(RACINE, "_vm", "config.json"), JSON.stringify({ actif: true, repli: "local" }));
  assert.equal(modeAdobe(RACINE), "local");
});

test.after(() => { try { agent.kill(); } catch { /* déjà arrêté */ } setTimeout(() => fs.rmSync(RACINE, { recursive: true, force: true }), 1500); });
