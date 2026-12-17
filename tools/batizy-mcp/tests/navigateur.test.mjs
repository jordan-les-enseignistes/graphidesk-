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
test("garde-fous : FreshProcess (notes, fichiers, préparation du BAT seulement)", () => {
  const fp = { modele: "freshprocess", sites: ["freshprocess.eu"] };
  const refus = (info, o) => N.refusGestion(fp, { texte: "", label: "", aria: "", placeholder: "", name: "", type: "", role: "", classe: "", ...info }, o);
  for (const t of ["RENVOYER", "Envoyer", "Notifier les collaborateurs", "Delete", "Supprimer", "Edit", "Edition rapide", "Réaffectation : ON", "Ajouter une ressource", "Valider", "Fait", "A faire", "En cours"])
    assert.ok(refus({ texte: t }), t);
  assert.ok(refus({ aria: "Delete" }), "bouton Supprimer sans texte");
  assert.ok(refus({ tag: "input", type: "checkbox" }), "interrupteur « Activer l'envoi automatique »");
  assert.ok(refus({ classe: "MuiButtonBase-root MuiSwitch-switchBase" }), "interrupteur MUI");
  assert.ok(refus({ role: "checkbox" }), "case d'action");
  for (const t of ["Ajouter", "Notes (3)", "Éléments (0)", "Validation BAT", "ST – Commande et expédition directe chez le client", "Rechercher", "Close", "Envoyé le 02/12/2026 à 11:50 •", "Envoyez vos fichiers (images, docs Word...)", ""])
    assert.equal(refus({ texte: t }), null, t);
  assert.equal(refus({ placeholder: "Rechercher" }, { entree: true }), null, "Entrée dans la recherche");
  assert.ok(refus({ label: "Destinataire(s)" }, { entree: true }), "Entrée ailleurs");
  assert.ok(refus({ texte: "17/12/2026 11:40" }, { saisie: true }), "date de la tâche");
  assert.ok(refus({ label: "Date de début" }, { saisie: true }));
  assert.equal(refus({ classe: "rdw-editor" }, { saisie: true }), null, "note");
  // les autres comptes ne sont pas concernés
  assert.equal(N.refusGestion({ modele: "pixartprinting", sites: ["pixartprinting.fr"] }, { texte: "Supprimer" }), null);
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
  if (u.pathname === "/fp") return envoyer(PAGE("Projets", `<label>Rechercher <input name="q" placeholder="Rechercher"></label><div role="tablist"><button role="tab">Notes (3)</button></div><div contenteditable="true" class="rdw-editor" aria-label="rdw-editor"></div><button id="aj" onclick="document.title='Note ajoutée'">Ajouter</button><button aria-label="Delete">x</button><button>RENVOYER</button><span class="MuiSwitch-root"><span class="MuiButtonBase-root MuiSwitch-switchBase"><input type="checkbox" class="MuiSwitch-input" aria-label="Activer l'envoi automatique"></span></span><label>Date de début <input name="debut" value="17/12/2026 11:40"></label><label>Statut <select name="statut"><option>En cours</option><option>Fait</option></select></label>`));
  // menu latéral qui RECOUVRE la page (comme FreshProcess dans un panneau étroit, Les Selkies 16/12/2026) : les clics de souris y butent
  if (u.pathname === "/projects") return envoyer(PAGE("Projets", `<input name="search" placeholder="Rechercher"><div class="MuiDrawer-root" style="position:fixed;left:0;top:40px;width:100%;height:100%;z-index:9;background:rgba(0,0,0,.05)"></div><div id="res"></div>
<script>
const T=[["COMMERCE – Descriptif projet","Fait",""],["GRAPHISME - Préparation des fichiers","A faire",""],["ST – Commande et expédition directe chez le client","A faire","Mail : Les Enseignistes - commande expédiée"],["Validation BAT","En cours",""],["BAT mairie","A faire",""],["GRAPHISME - BAT Client","A faire",""],["GRAPHISME - BAT Client (V1)","Fait",""]];
document.querySelector("input").addEventListener("keydown",e=>{ if(e.key!=="Enter")return; const r=document.getElementById("res");
  r.innerHTML='<div id="titre">CO2612-6083 - O My Sushi - 2 x 20000 etiquettes</div><div id="taches"></div>';
  document.getElementById("titre").onclick=()=>{ document.getElementById("taches").innerHTML=T.map((x,i)=>'<div class="TaskItemComponent" data-i="'+i+'"><div class="nom"><span>'+x[0]+'</span></div>'+(/BAT Client/.test(x[0])?'<div class="task-name-utils task-name-bat"><div class="LayeringIcon"><svg viewBox="0 0 24 24"><path d="M0 0"></path></svg></div></div>':'')+'<span class="task-status-content">'+x[1]+'</span></div>').join("");
    document.querySelectorAll(".TaskItemComponent").forEach(l=>{ const i=+l.dataset.i;
      l.querySelector(".nom span").onclick=()=>{ const d=document.createElement("div"); d.setAttribute("role","dialog");
        if(i===0){ d.innerHTML='<div role="tab">NOTES (1)</div><div role="tab">ÉLÉMENTS (1)</div><div id="corps"></div><button aria-label="Close"><svg viewBox="0 0 24 24"><path d="M0 0h24v24"></path></svg></button>';
          d.querySelectorAll("[role=tab]")[0].onclick=()=>{ d.querySelector("#corps").innerHTML='<p>Normal</p><p>AJOUTER</p><p>Z:\\M\\Mister Enseignes\\KRE</p><p>Lettres relief PVC 19 mm rétroéclairées</p>'; };
          d.querySelectorAll("[role=tab]")[1].onclick=()=>{ d.querySelector("#corps").innerHTML='<div class="MuiPaper-root"><p>Logo client.pdf</p><button aria-label="Open">o</button><button aria-label="Delete">d</button></div>';
            d.querySelector("[aria-label=Open]").onclick=()=>window.open(location.origin+"/fichier.pdf?hash=x"); };
          d.querySelector("[aria-label=Close]").onclick=()=>d.remove(); document.body.appendChild(d); return; }
        // panneau complet : Général (réglage « Alerter le client »), Notes (éditeur + AJOUTER), Éléments (dépôt) ; notes et fichiers gardés
        // dans sessionStorage (la page est rechargée à chaque outil)
        const cle=(k)=>"fp_"+k+"_"+i, lire=(k)=>JSON.parse(sessionStorage.getItem(cle(k))||"[]"), ecrire=(k,v)=>sessionStorage.setItem(cle(k),JSON.stringify(v));
        d.innerHTML='<p>'+T[i][0]+'</p><button aria-label="Close"><svg viewBox="0 0 24 24"><path d="M0 0h24v24"></path></svg></button><button role="tab">GÉNÉRAL</button><button role="tab">NOTES</button><button role="tab">ÉLÉMENTS</button><div id="corps"></div>';
        const general=()=>{ d.querySelector("#corps").innerHTML='<h6>Alerter le client une fois terminée</h6><div><input class="MuiSelect-nativeInput" value="'+(T[i][2]?"x1":"")+'"><div role="combobox">'+(T[i][2]||"​")+'</div></div>'; };
        const notes=()=>{ d.querySelector("#corps").innerHTML='<div contenteditable="true" class="public-DraftEditor-content" aria-label="rdw-editor"></div><button id="ajn">AJOUTER</button>'+lire("n").map(t=>'<div><p>'+t+'</p><button aria-label="Edit">e</button></div>').join("");
          d.querySelector("#ajn").onclick=()=>{ const t=d.querySelector("[contenteditable]").innerText.trim(); if(t){ ecrire("n",[t,...lire("n")]); window.ajouts=(window.ajouts||0)+1; notes(); } }; };
        const elements=()=>{ d.querySelector("#corps").innerHTML='<input type="file" multiple>'+lire("f").map(t=>'<div><p>'+t+'</p><button aria-label="Open">o</button></div>').join("");
          d.querySelector("input[type=file]").onchange=(e)=>{ ecrire("f",[...lire("f"),...[...e.target.files].map(f=>f.name)]); setTimeout(elements,300); }; };
        const onglets=d.querySelectorAll("[role=tab]"); onglets[0].onclick=general; onglets[1].onclick=notes; onglets[2].onclick=elements; general();
        d.querySelector("[aria-label=Close]").onclick=()=>d.remove(); document.body.appendChild(d); };
      // enveloppe d'envoi du BAT : formulaire « Nouveau message » (gabarit FreshProcess) ou historique si le BAT est déjà parti
      const env=l.querySelector(".task-name-bat .LayeringIcon"); if(env) env.onclick=()=>{ const d=document.createElement("div"); d.setAttribute("role","dialog");
        if(/V1/.test(T[i][0])){ d.innerHTML='<div>Envoyé le 09/12/2026 à 17:22 • GRAPHISME - BAT Client</div><p>Salut, voilà pour toi</p><button id="renv">RENVOYER</button><button aria-label="Close"><svg viewBox="0 0 24 24"><path d="M0 0"></path></svg></button>';
          d.querySelector("#renv").onclick=()=>{ document.title="RENVOYÉ"; }; }
        else { d.innerHTML='<div>Nouveau message</div><label>Destinataire(s) <input id="dest"></label><label>Sujet <input id="sujet" value="#[REF] - Validation BAT"></label><div contenteditable="true" class="public-DraftEditor-content" aria-label="rdw-editor"><div>Bonjour, </div><div><br></div><div>Veuillez trouver ci-joint, votre BAT.</div><div>[BAT] </div><div>Une fois le BAT visualisé, merci de répondre aux choix.</div><div>Merci de lire attentivement tous les éléments.</div></div><p>Transmettre votre BAT monté :</p><input type="file" id="bm"><div id="pj"></div><label>Activer l&#39;envoi automatique <input type="checkbox" checked></label><button id="env">ENVOYER</button><button aria-label="Close"><svg viewBox="0 0 24 24"><path d="M0 0"></path></svg></button>';
          d.querySelector("#env").onclick=()=>{ document.title="ENVOYÉ"; };
          d.querySelector("#bm").onchange=(e)=>{ d.querySelector("#pj").textContent=[...e.target.files].map(f=>f.name).join(", "); }; }
        d.querySelector("[aria-label=Close]").onclick=()=>d.remove(); document.body.appendChild(d); };
      l.querySelector(".task-status-content").onclick=(e)=>{ const m=document.createElement("ul"); m.setAttribute("role","menu");
        m.innerHTML=["A faire","En cours","Bloqué","Refusé","Fait"].map(s=>'<li role="menuitem">'+s+'</li>').join("");
        m.querySelectorAll("li").forEach(li=>li.onclick=()=>{ l.querySelector(".task-status-content").textContent=li.textContent; window.changements=(window.changements||0)+1; m.remove(); });
        document.body.appendChild(m); }; }); }; });
</script>`));
  if (u.pathname === "/captcha") return envoyer(PAGE("Just a moment...", `<p>Vérifiez que vous êtes humain</p>`));
  res.writeHead(404); res.end();
});
await new Promise((r) => site.listen(0, "127.0.0.1", r));
const port = site.address().port; const BASE = `http://127.0.0.1:${port}`;

const A = N.ajouterCompte({ nom: "Fournisseur A", depart: BASE + "/", sites: ["127.0.0.1"] });
const B = N.ajouterCompte({ nom: "Fournisseur B", depart: BASE + "/", sites: ["127.0.0.1"] });
const G = N.ajouterCompte({ nom: "Mon Dolibarr", modele: "dolibarr", depart: BASE + "/", sites: ["127.0.0.1"] });
const F = N.ajouterCompte({ nom: "Mon FreshProcess", modele: "freshprocess", depart: BASE + "/fp", sites: ["127.0.0.1"] });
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
  await N.fermerNavigateur(A.id); await N.fermerNavigateur(B.id); await N.fermerNavigateur(G.id); await N.fermerNavigateur(F.id);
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

  // FreshProcess : note permise ; envoyer, supprimer, interrupteur, date, statut, Entrée hors recherche REFUSÉS
  r = await appel("navigateur_ouvrir", { compte: F.id, adresse: BASE + "/fp" });
  for (const motif of [/button "RENVOYER"/, /button "Delete"/, /checkbox/]) {
    const x = await appel("navigateur_cliquer", { compte: F.id, ref: ref(r, motif) });
    assert.match(json(x).refuse || "", /refusée dans FreshProcess/, String(motif));
  }
  assert.match(json(await appel("navigateur_saisir", { compte: F.id, ref: ref(r, /Date de début/), texte: "18/12/2026 10:00" })).refuse || "", /date/);
  assert.match(json(await appel("navigateur_choisir", { compte: F.id, ref: ref(r, /Statut/), option: "Fait" })).refuse || "", /refusé/);
  assert.match(json(await appel("navigateur_saisir", { compte: F.id, ref: ref(r, /rdw-editor/), texte: "Relance", entree: true })).refuse || "", /Entrée/);
  await appel("navigateur_saisir", { compte: F.id, ref: ref(r, /Rechercher/), texte: "CO2611-5977", entree: true });
  r = await appel("navigateur_lire", { compte: F.id });
  await appel("navigateur_saisir", { compte: F.id, ref: ref(r, /rdw-editor/), texte: "Relance mail le 16/12/2026" });
  r = await appel("navigateur_lire", { compte: F.id });
  r = await appel("navigateur_cliquer", { compte: F.id, ref: ref(r, /button "Ajouter"/) });
  assert.equal(json(r).titre, "Note ajoutée");

  // FreshProcess : ouvrir le panneau d'une tâche (Notes / Éléments) par l'outil dédié, sans rien changer
  const rOuv = await appel("freshprocess_tache_ouvrir", { compte: F.id, ref: "CO2612-6083", tache: "COMMERCE – Descriptif projet", onglet: "elements" });
  const ouv = json(rOuv);
  assert.equal(ouv.panneau, "ouvert", JSON.stringify(ouv).slice(0, 300)); assert.equal(ouv.onglet, "Éléments");
  assert.match(instant(rOuv), /Logo client\.pdf/, "onglet Éléments affiché");
  const inconnue = json(await appel("freshprocess_tache_ouvrir", { compte: F.id, ref: "CO2612-6083", tache: "Tâche qui n'existe pas" }));
  assert.match(inconnue.refuse || "", /introuvable/);
  // FreshProcess : tâche interne préparée en une fois (note = chemin seul, PDF déposé, Fait) — rejouable sans doublon
  await assert.rejects(appel("freshprocess_preparer_tache", { compte: F.id, ref: "CO2612-6083", tache: "BAT mairie", chemin: "FAB prête : Z:\\M" }), /ERREUR : note/);
  const mairie = json(await appel("freshprocess_preparer_tache", { compte: F.id, ref: "CO2612-6083", tache: "BAT mairie", chemin: "Z:\\M\\O My Sushi", fichier: pdf }));
  assert.equal(mairie.ok, true, JSON.stringify(mairie)); assert.equal(mairie.statut, "Fait"); assert.equal(mairie.note, "ajoutee");
  const prep = json(await appel("freshprocess_preparer_tache", { compte: F.id, ref: "CO2612-6083", tache: "ST – Commande et expédition directe chez le client", chemin: "Z:\\M\\O My Sushi\\FAB_CO2612-6083", fichier: pdf }));
  assert.equal(prep.note, "ajoutee", JSON.stringify(prep)); assert.equal(prep.depot, "depose"); assert.match(prep.refus_fait || "", /alerte le client/); assert.notEqual(prep.statut, "Fait");
  const prep2 = json(await appel("freshprocess_preparer_tache", { compte: F.id, ref: "CO2612-6083", tache: "ST – Commande et expédition directe chez le client", chemin: "Z:\\M\\O My Sushi\\FAB_CO2612-6083", fichier: pdf }));
  assert.equal(prep2.note, "deja", JSON.stringify(prep2)); assert.equal(prep2.depot, "deja");
  assert.match(json(await appel("freshprocess_preparer_tache", { compte: F.id, ref: "CO2612-6083", tache: "Validation BAT", chemin: "Z:\\M\\X" })).refuse || "", /tâche interne/);
  assert.doesNotMatch(instant(await appel("navigateur_lire", { compte: F.id })), /AJOUTER|Alerter le client/, "panneau refermé");
  // FreshProcess : PRÉPARER l'envoi du BAT (enveloppe) — texte remplacé, PDF joint, jamais ENVOYER ni l'envoi automatique
  const texteBat = "Bonjour,\n\nVeuillez trouver ci-joint le BAT de vos étiquettes.\n\n\n1. Merci de nous confirmer la quantité.\n";
  const rBat = await appel("freshprocess_preparer_envoi_bat", { compte: F.id, ref: "CO2612-6083", texte: texteBat, fichier: pdf });
  const envoiBat = json(rBat);
  assert.equal(envoiBat.pret, true, JSON.stringify(envoiBat)); assert.equal(envoiBat.texte_remplace, true); assert.equal(envoiBat.paragraphes_vides, 0, "pas de paragraphe vide entre les lignes"); assert.equal(envoiBat.piece_jointe, "joint");
  assert.equal(envoiBat.envoi_automatique, true); assert.equal(envoiBat.envoi_automatique_inchange, true); assert.equal(envoiBat.fenetre, "ouverte");
  const vueBat = await appel("navigateur_lire", { compte: F.id });
  assert.notEqual(json(vueBat).titre, "ENVOYÉ", "jamais envoyé"); assert.match(instant(vueBat), /Veuillez trouver ci-joint le BAT de vos étiquettes/); assert.match(instant(vueBat), /\[BAT\]/);
  assert.doesNotMatch(instant(vueBat), /Veuillez trouver ci-joint, votre BAT/, "début du gabarit remplacé");
  const dejaParti = json(await appel("freshprocess_preparer_envoi_bat", { compte: F.id, ref: "CO2612-6083", texte: texteBat, tache: "GRAPHISME - BAT Client (V1)" }));
  assert.match(dejaParti.refuse || "", /déjà envoyé/, JSON.stringify(dejaParti));
  const vueV1 = await appel("navigateur_lire", { compte: F.id });
  assert.notEqual(json(vueV1).titre, "RENVOYÉ"); assert.doesNotMatch(instant(vueV1), /RENVOYER/, "historique refermé, rien touché");
  // FreshProcess : passer en « Fait » une tâche interne (liste blanche + réglage « Alerter le client ») — seul chemin d'un statut
  const faite = json(await appel("freshprocess_tache_faite", { compte: F.id, ref: "CO2612-6083", tache: "GRAPHISME - Préparation des fichiers" }));
  assert.equal(faite.ok, true, JSON.stringify(faite)); assert.equal(faite.statut, "Fait");
  // le panneau « Alerter le client » a bien été refermé (bouton Fermer en icône SVG, comme dans FreshProcess)
  assert.doesNotMatch(instant(await appel("navigateur_lire", { compte: F.id })), /Alerter le client/);
  const alerte = json(await appel("freshprocess_tache_faite", { compte: F.id, ref: "CO2612-6083", tache: "ST – Commande et expédition directe chez le client" }));
  assert.match(alerte.refuse || "", /alerte le client/, JSON.stringify(alerte));
  const pasInterne = json(await appel("freshprocess_tache_faite", { compte: F.id, ref: "CO2612-6083", tache: "Validation BAT" }));
  assert.match(pasInterne.refuse || "", /liste des tâches internes/, JSON.stringify(pasInterne));
  assert.ok(!N.estTacheInterne("GRAPHISME - BAT Client")); assert.ok(N.estTacheInterne("ST – Réception et contrôle")); assert.ok(N.estTacheInterne("VT - Préparation BAT"));
  // « Choisir depuis FreshProcess » : lecture du projet, notes et pièce jointe de la première tâche (Collecte d'informations)
  const projet = await N.fpProjet("CO2612-6083");
  assert.equal(projet.collecte.tache, "COMMERCE – Descriptif projet", JSON.stringify(projet).slice(0, 400));
  assert.match(projet.collecte.notes, /Lettres relief PVC/);
  assert.equal(projet.collecte.fichiers.length, 1); assert.equal(projet.collecte.fichiers[0].nom, "Logo client.pdf");
  assert.match(Buffer.from(projet.collecte.fichiers[0].base64, "base64").toString(), /^%PDF/);
  assert.ok(projet.taches.some((x) => x.nom === "GRAPHISME - Préparation des fichiers"));
  // le statut n'est toujours pas cliquable directement par navigateur_cliquer
  r = await appel("navigateur_ouvrir", { compte: F.id, adresse: BASE + "/fp" });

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
  assert.match(j, /achat_refuse/); assert.match(j, /saisie_refusee/); assert.match(j, /gestion_refusee/);
  assert.doesNotMatch(j, /secret/);
});

test("la fenêtre survit au serveur et se rouvre (même navigateur)", { timeout: 60000 }, async () => {
  const e1 = await N.etatNavigateur(A.id); assert.ok(e1.ouvert);
  const r = await N.demarrerNavigateur(A.id); assert.equal(r.lance, false); assert.equal(r.port, e1.port);
  await N.fermerNavigateur(B.id);
  assert.equal((await N.etatNavigateur(B.id)).ouvert, false);
  assert.ok(e1.pid, "pid du navigateur relevé par son port de pilotage");
});
