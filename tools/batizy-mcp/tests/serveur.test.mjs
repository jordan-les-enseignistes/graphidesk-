// Test de bout en bout du serveur MCP (client MCP officiel, racine temporaire).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const RACINE = fs.mkdtempSync(path.join(os.tmpdir(), "batizy-test-"));
const ID = "2026-11-24_test";
const dir = path.join(RACINE, ID);
fs.mkdirSync(path.join(dir, "entrees"), { recursive: true }); fs.mkdirSync(path.join(dir, "photos"), { recursive: true });
fs.writeFileSync(path.join(dir, "demande.json"), JSON.stringify({ id: ID, cree: "2026-11-24T10:00:00Z", dossier: { chemin: "Y:/x", nom: "TEST" }, etapes: ["analyse", "bat"], consignes: "test" }));
// photo PNG 2x2
fs.writeFileSync(path.join(dir, "photos", "p1.png"), Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==", "base64"));

const client = new Client({ name: "test", version: "1" });
await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.resolve("server.mjs")], env: { ...process.env, BATIZY_RACINE: RACINE } }));
const appel = async (name, args = {}) => { const r = await client.callTool({ name, arguments: args }); assert.ok(!r.isError, JSON.stringify(r.content)); return r; };

test("outils annoncés", async () => {
  const t = (await client.listTools()).tools.map((x) => x.name);
  for (const n of ["batizy_sessions", "batizy_ouvrir", "batizy_etape", "batizy_mail", "batizy_maj_dossier", "batizy_question", "batizy_attendre", "batizy_photo", "batizy_lire_dossier", "batizy_apercu", "batizy_script", "batizy_bat", "batizy_pdf", "batizy_verifier_pdf", "batizy_liens"]) assert.ok(t.includes(n), n);
});

test("session : ouverture, étape, question, attente d'une correction avec photo", async () => {
  const l = JSON.parse((await appel("batizy_sessions")).content[0].text);
  assert.equal(l.sessions[0].id, ID); assert.equal(l.sessions[0].demarree, false);
  const o = JSON.parse((await appel("batizy_ouvrir", { id: ID })).content[0].text);
  assert.equal(o.etapes.find((e) => e.id === "bat").statut, "a_faire");
  assert.equal(o.etapes.find((e) => e.id === "vt").statut, "ignoree");
  await appel("batizy_etape", { id: ID, etape: "bat", statut: "a_valider", resume: "BAT prêt", journal: "BAT généré" });
  // une nouvelle version présentée remplace les fichiers et aperçus de la précédente (pas de mélange V1/V2)
  await appel("batizy_etape", { id: ID, etape: "bat", statut: "a_valider", fichiers: [{ chemin: "V1.pdf" }], apercus: ["v1_p1.png", "v1_p2.png"] });
  await appel("batizy_etape", { id: ID, etape: "bat", statut: "en_cours", fichiers: [{ chemin: "brouillon.indd" }] });
  const v2 = JSON.parse((await appel("batizy_etape", { id: ID, etape: "bat", statut: "a_valider", fichiers: [{ chemin: "V2.pdf" }], apercus: ["v2_p4.png"] })).content[0].text);
  assert.deepEqual(v2.fichiers.map((f) => f.chemin), ["V2.pdf"]);
  assert.deepEqual(v2.apercus, ["v2_p4.png"]);
  // texte d'envoi FreshProcess : ligne « mail » distincte dans le journal
  const m = JSON.parse((await appel("batizy_mail", { id: ID, destinataire: "Catherine (franchiseur)", fichier: "BAT.pdf", quand: "tout de suite", texte: "Bonjour Catherine," })).content[0].text);
  assert.equal(m.type, "mail");
  const md = JSON.parse((await appel("batizy_maj_dossier", { id: ID, etape: "bat", commentaire: "BAT V2 validé", statut: "Attente R.", bat_envoye: true })).content[0].text);
  assert.equal(md.type, "maj_dossier"); assert.equal(md.commentaire, "BAT V2 validé"); assert.equal(md.statut, "Attente R."); assert.equal(md.bat_envoye, true); assert.equal(m.etape, "mails"); assert.equal(m.destinataire, "Catherine (franchiseur)");
  const q = JSON.parse((await appel("batizy_question", { id: ID, etape: "bat", texte: "Drapeau 700 x 500 ?", choix: ["Oui", "Non"] })).content[0].text);
  // l'interface écrit une correction (avec photo) et une réponse
  fs.writeFileSync(path.join(dir, "entrees", "001.json"), JSON.stringify({ id: "e1", t: "2026-11-24T10:01:00Z", type: "correction", etape: "bat", texte: "Le numéro 3 est mal placé", photos: ["p1.png"] }));
  fs.writeFileSync(path.join(dir, "entrees", "002.json"), JSON.stringify({ id: "e2", t: "2026-11-24T10:02:00Z", type: "reponse", question: q.id, texte: "Oui" }));
  const r = await appel("batizy_attendre", { id: ID, secondes: 5 });
  assert.ok(r.content.some((c) => c.type === "image"), "la photo revient en image");
  const s = JSON.parse(fs.readFileSync(path.join(dir, "session.json"), "utf8"));
  assert.equal(s.etapes.find((e) => e.id === "bat").statut, "a_corriger");
  assert.equal(s.questions[0].reponse, "Oui");
  assert.deepEqual(s.traitees, ["e1", "e2"]);
  const r2 = await appel("batizy_attendre", { id: ID, secondes: 2 });
  assert.match(r2.content[0].text, /Rien de nouveau/);
});

test("aperçu d'un PDF", async () => {
  const pdf = path.join(RACINE, "t.pdf");
  // PDF minimal d'une page via python (fitz)
  const { execFileSync } = await import("node:child_process");
  execFileSync("python", ["-I", "-c", `import fitz; d=fitz.open(); p=d.new_page(); p.insert_text((72,72),"BATizy"); d.save(r"${pdf}")`]);
  const r = await appel("batizy_apercu", { id: ID, chemin: pdf, pages: "1", dpi: 30 });
  assert.ok(r.content.some((c) => c.type === "image"));
  const v = await appel("batizy_verifier_pdf", { id: ID, pdf });
  assert.ok(v.content.some((c) => c.type === "image"));
});

test("mairie : qui dépose la demande, noté dès l'analyse", async () => {
  const r = JSON.parse((await appel("batizy_mairie", { id: ID, par: "client", source: "devis" })).content[0].text);
  assert.equal(r.par, "client");
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, "mairie.json"), "utf8")).par, "client");
  const faux = await client.callTool({ name: "batizy_mairie", arguments: { id: ID, par: "peut-etre" } });
  assert.ok(faux.isError);
});

test("refabrication : le dossier d'origine est figé, un nouveau cycle BAT refab → FAB refab démarre", async () => {
  const sess = path.join(dir, "session.json"), dem = path.join(dir, "demande.json");
  const s = JSON.parse(fs.readFileSync(sess, "utf8"));
  for (const e of s.etapes) if (["bat", "fab", "mails", "rangement"].includes(e.id)) { e.active = true; e.statut = "valide"; e.fichiers = [{ chemin: "Z:/X/" + e.id + ".pdf" }]; }
  fs.writeFileSync(sess, JSON.stringify(s));
  const d = JSON.parse(fs.readFileSync(dem, "utf8")); d.refab = { co: "CO2612-6051", chemin: "Z:/X/REFAB_CO2612-6051", t: "2026-12-07T15:59:00Z" }; fs.writeFileSync(dem, JSON.stringify(d));
  fs.writeFileSync(path.join(dir, "entrees", "003.json"), JSON.stringify({ id: "e3", t: "2026-12-07T16:00:00Z", type: "demande", etape: "refab", texte: "Lettres à 20 cm" }));
  await appel("batizy_attendre", { id: ID, secondes: 5 });
  const a = JSON.parse(fs.readFileSync(sess, "utf8"));
  assert.equal(a.historique.length, 1); assert.equal(a.historique[0].titre, "Dossier d'origine");
  assert.deepEqual(a.historique[0].etapes.map((e) => e.id).sort(), ["analyse", "bat", "fab", "mails", "rangement"].filter((x) => a.historique[0].etapes.some((e) => e.id === x)).sort());
  assert.equal(a.historique[0].etapes.find((e) => e.id === "bat").fichiers[0].chemin, "Z:/X/bat.pdf");
  const et = (i) => a.etapes.find((e) => e.id === i);
  assert.equal(et("refab").resume, "Lettres à 20 cm"); assert.equal(et("refab").statut, "a_faire");
  for (const [i, titre] of [["bat", "BAT refab"], ["rangement", "Rangement serveur refab"], ["mails", "Message FreshProcess refab"], ["fab", "Fichiers de FAB refab"]]) {
    assert.equal(et(i).statut, "a_faire"); assert.equal(et(i).titre, titre); assert.deepEqual(et(i).fichiers, []);
  }
  assert.ok(!a.etapes.some((e) => e.base), "pas de versions dans le nouveau cycle");
  // les titres refab survivent à la réouverture ; l'étape refab refuse les fichiers ; les décisions d'origine ne remontent plus
  const o = JSON.parse((await appel("batizy_ouvrir", { id: ID })).content[0].text);
  assert.equal(o.etapes.find((e) => e.id === "bat").titre, "BAT refab");
  assert.ok(o.decisionsJordan.every((x) => x.t >= "2026-12-07T15:59:00Z"));
  const refus = await client.callTool({ name: "batizy_etape", arguments: { id: ID, etape: "refab", statut: "a_valider", fichiers: [{ chemin: "BAT.pdf" }] } });
  assert.ok(refus.isError);
  await appel("batizy_etape", { id: ID, etape: "bat", statut: "a_valider", fichiers: [{ chemin: "Z:/X/REFAB_CO2612-6051/BAT.pdf" }] });
  // version du BAT refab : « BAT refab V2 »
  await appel("batizy_etape", { id: ID, etape: "bat", statut: "valide" });
  const v = JSON.parse((await appel("batizy_nouvelle_version", { id: ID, etape: "bat", motif: "retour client" })).content[0].text);
  assert.equal(v.etape.titre, "BAT refab V2");
  // deuxième refabrication : la première est figée à son tour
  d.refab_historique = [{ co: "CO2612-6051" }]; d.refab = { co: "CO2701-0001", chemin: "Z:/X/REFAB_CO2701-0001", t: "2026-12-08T08:59:00Z" }; fs.writeFileSync(dem, JSON.stringify(d));
  fs.writeFileSync(path.join(dir, "entrees", "004.json"), JSON.stringify({ id: "e4", t: "2026-12-08T09:00:00Z", type: "demande", etape: "refab", texte: "Autre couleur" }));
  await appel("batizy_attendre", { id: ID, secondes: 5 });
  const b = JSON.parse(fs.readFileSync(sess, "utf8"));
  assert.equal(b.historique.length, 2); assert.equal(b.historique[1].titre, "Refabrication CO2612-6051");
  assert.equal(b.etapes.find((e) => e.id === "refab").resume, "Autre couleur");
  assert.equal(b.etapes.find((e) => e.id === "bat").statut, "a_faire");
});

test.after(async () => { await client.close(); fs.rmSync(RACINE, { recursive: true, force: true }); });
