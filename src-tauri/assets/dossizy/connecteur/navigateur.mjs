// Outils « navigateur » de DossIzy : consulter les sites avec les connexions du graphiste (fournisseurs, FreshProcess, Dolibarr),
// préparer un panier. Le moteur et les garde-fous sont dans navigateur-moteur.mjs.
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import * as N from "./navigateur-moteur.mjs";

export function enregistrerNavigateur(serveur, { texte, image, repondre, proteger, S }) {
  const journal = (id, quoi) => {
    try {
      const d = path.join(S.dossierSession(id), "claude"); fs.mkdirSync(d, { recursive: true });
      fs.appendFileSync(path.join(d, "navigateur.jsonl"), JSON.stringify({ t: new Date().toISOString(), ...quoi }) + "\n");
    } catch { /* journal facultatif */ }
  };
  const apres = async (s, page) => {
    await page.waitForLoadState("domcontentloaded", { timeout: 15000 }).catch(() => {});
    await new Promise((r) => setTimeout(r, 700));
    // un clic qui ouvre un nouvel onglet : on le suit
    const pages = s.context.pages().filter((p) => !p.isClosed());
    const derniere = pages[pages.length - 1];
    if (derniere && derniere !== page && !/^about:blank/.test(derniere.url())) { s.page = derniere; await derniere.waitForLoadState("domcontentloaded", { timeout: 15000 }).catch(() => {}); return derniere; }
    return page;
  };
  const rapport = async (s, page, extra = {}, { complet = true } = {}) => {
    const d = await N.diagnostic(page, s.compte);
    const arret = N.messageArret(d);
    const bloques = s.bloques.splice(0);
    const r = { compte: s.compte.id, ...d, ...extra };
    if (bloques.length) r.navigation_bloquee = bloques.slice(-3).map((u) => u + " (site hors du compte : si c'est normal, le graphiste l'ajoute dans Réglages > Navigateur)");
    if (arret) r.ARRET = arret;
    const contenu = [texte(r)];
    if (complet) contenu.push(texte(await N.instantane(page)));
    return repondre(...contenu);
  };
  // GARDE-FOU UNIQUE pour tout ce qui clique ou valide (clic, téléchargement par bouton, dépôt par bouton, Entrée) :
  // page de paiement, bouton de commande / paiement, lien hors des sites du compte
  const paiement = (s, page) => s.compte.achats !== false && N.PAGE_PAIEMENT.test(page.url());
  const controler = async (a, s, page, loc, { entree = false } = {}) => {
    if (paiement(s, page)) return { refus: repondre(texte({ ARRET: N.messageArret({ paiement: true }), adresse: page.url() })) };
    const info = await N.decrireElement(loc);
    const libelle = [info.texte, info.label].join(" ").trim();
    const achat = entree
      ? N.estBoutonAchat(info.formulaireTexte)                                     // Entrée = bouton principal du formulaire
      : N.estBoutonAchat(libelle) || (info.type === "submit" && !info.texte && N.estBoutonAchat(info.formulaireTexte));
    if (achat) {
      journal(a.id, { action: "achat_refuse", compte: s.compte.id, element: (entree ? info.formulaireTexte : libelle).slice(0, 120), adresse: page.url() });
      return { refus: repondre(texte({ refuse: `action d'achat refusée (« ${(entree ? info.formulaireTexte : libelle).slice(0, 80)} ») : c'est au graphiste de commander et payer.`,
        ARRET: "Le panier est prêt ? Préviens le graphiste (batizy_message : ce qui est dans le panier, quantités, options, prix) et termine ton tour." })) };
    }
    if (!entree && info.href && !/^javascript:|^#/.test(info.href) && !N.siteAutorise(info.href, s.compte.sites))
      return { refus: repondre(texte({ refuse: `ce lien mène hors des sites du compte : ${info.href}` })) };
    return { info, libelle };
  };
  // clic robuste : un en-tête fixe, un bandeau de cookies ou une fenêtre de notifications recouvre souvent la cible
  // (Pixartprinting, 15/12/2026) → on centre l'élément à l'écran et on réessaie, puis on explique au lieu d'un « Timeout »
  const cliquerSur = async (loc) => {
    try { await loc.click({ timeout: 6000 }); return; }
    catch (e) {
      if (!/intercepts pointer events|not visible|outside of the viewport|Timeout/i.test(String(e.message))) throw e;
      await loc.evaluate((el) => el.scrollIntoView({ block: "center", inline: "center" })).catch(() => {});
      await new Promise((r) => setTimeout(r, 400));
      try { await loc.click({ timeout: 6000 }); return; }
      catch (e2) {
        const m = String(e2.message).match(/<([a-z]+)[^>]*?(?:class="([^"]*)")?[^>]*>[^<]{0,60}.*?intercepts pointer events/i);
        throw new Error("clic impossible : un autre élément recouvre la cible" + (m ? ` (${m[1]}${m[2] ? "." + m[2].split(" ")[0] : ""})` : "") +
          ". Ferme d'abord le bandeau ou la fenêtre qui la recouvre (cookies, notifications), ou clique sur le libellé texte de l'option plutôt que sur son image.");
      }
    }
  };
  const ouvrirSession = async (a) => { const s = await N.brancher(a.compte, undefined, a.id); return { s, page: await N.pageActive(s) }; };
  const base = { id: z.string().describe("id de la session BATizy"), compte: z.string().describe("id du compte de navigateur (voir navigateur_comptes)") };

  serveur.registerTool("navigateur_comptes", {
    title: "Navigateur : comptes du graphiste",
    description: "Liste les comptes de navigateur du graphiste (un compte = ses connexions à un site : un fournisseur comme Pixartprinting, " +
      "son FreshProcess, son Dolibarr…), avec leurs sites autorisés. Plusieurs comptes peuvent exister chez un même fournisseur (ex. un par " +
      "société) : si le bon compte n'est pas évident d'après le dossier, DEMANDE au graphiste (batizy_question) avant d'ouvrir. " +
      "Aucun compte adapté : demande-lui d'en ajouter un dans Réglages > Navigateur et de s'y connecter.",
    inputSchema: {},
  }, () => proteger(async () => {
    const comptes = N.lireComptes();
    const etats = await Promise.all(comptes.map((c) => N.etatNavigateur(c.id)));
    return repondre(texte({ comptes: comptes.map((c, i) => ({ id: c.id, nom: c.nom, sites: c.sites, depart: c.depart, note: c.note || "", fenetre_ouverte: etats[i].ouvert, derniere_ouverture: c.ouvert })) }));
  }));

  serveur.registerTool("navigateur_ouvrir", {
    title: "Navigateur : ouvrir une page",
    description: "Ouvre le navigateur du compte (fenêtre visible chez le graphiste, avec SES connexions) et va à une adresse (par défaut la page " +
      "de départ du compte). Seuls les sites du compte sont permis. Renvoie l'état de la page (connexion demandée, captcha, page de paiement) " +
      "et un instantané des éléments repérés [ref=eN] à utiliser avec navigateur_cliquer / navigateur_saisir. " +
      "Si la réponse contient ARRET, obéis-lui (le graphiste prend la main).",
    inputSchema: { ...base, adresse: z.string().optional().describe("adresse complète https://… (sur un site du compte)") },
  }, (a) => proteger(async () => {
    const c = N.compte(a.compte);
    if (a.adresse && !N.siteAutorise(a.adresse, c.sites)) throw new Error(`adresse hors des sites du compte (${c.sites.join(", ")}) : ${a.adresse}`);
    if (a.adresse && c.achats !== false && N.PAGE_PAIEMENT.test(a.adresse)) throw new Error("page de paiement : c'est au graphiste de commander et payer");
    const { s, page } = await ouvrirSession(a);
    if (a.adresse) await page.goto(a.adresse, { waitUntil: "domcontentloaded", timeout: 45000 }).catch((e) => { if (!/ERR_BLOCKED_BY_CLIENT/.test(e.message)) throw e; });
    journal(a.id, { action: "ouvrir", compte: c.id, adresse: a.adresse || page.url() });
    return rapport(s, await N.pageActive(s));
  }));

  serveur.registerTool("navigateur_lire", {
    title: "Navigateur : lire la page",
    description: "Relit la page en cours du compte : instantané des éléments repérés [ref=eN] (par défaut) ou texte brut de la page (texte: true, " +
      "pratique pour lire un historique de commandes, un tableau de prix, une fiche produit).",
    inputSchema: { ...base, texte: z.boolean().default(false) },
  }, (a) => proteger(async () => {
    const { s, page } = await ouvrirSession(a);
    if (!a.texte) return rapport(s, page);
    const t = await N.masquerSecrets(page, await page.evaluate(() => document.body?.innerText || "").catch(() => ""));
    const r = await rapport(s, page, {}, { complet: false });
    r.content.push(texte(t.length > 40000 ? t.slice(0, 40000) + "\n… (tronqué)" : t));
    return r;
  }));

  serveur.registerTool("navigateur_cliquer", {
    title: "Navigateur : cliquer",
    description: "Clique sur un élément repéré [ref=eN] de la page. REFUSÉ (garde-fou) : boutons de commande / paiement (« Commander », « Payer », " +
      "« Valider la commande »…) et toute action sur une page de paiement — le graphiste valide lui-même. « Ajouter au panier » est permis.",
    inputSchema: { ...base, ref: z.string().describe("repère de l'élément, ex. e42") },
  }, (a) => proteger(async () => {
    const { s, page } = await ouvrirSession(a);
    const loc = N.element(page, a.ref);
    const g = await controler(a, s, page, loc); if (g.refus) return g.refus;
    const libelle = g.libelle;
    await cliquerSur(loc);
    journal(a.id, { action: "clic", compte: s.compte.id, element: libelle.slice(0, 120), adresse: page.url() });
    return rapport(s, await apres(s, page), { clic: libelle.trim().slice(0, 120) });
  }));

  serveur.registerTool("navigateur_saisir", {
    title: "Navigateur : saisir du texte",
    description: "Remplit un champ repéré [ref=eN] (recherche, quantité, dimensions, référence, nom de fichier…). REFUSÉ (garde-fou) : mot de passe, " +
      "carte bancaire, IBAN, codes de sécurité — le graphiste se connecte et paie lui-même. « entree: true » appuie sur Entrée après la saisie.",
    inputSchema: { ...base, ref: z.string(), texte: z.string(), entree: z.boolean().default(false) },
  }, (a) => proteger(async () => {
    const { s, page } = await ouvrirSession(a);
    if (paiement(s, page)) return repondre(texte({ ARRET: N.messageArret({ paiement: true }), adresse: page.url() }));
    const loc = N.element(page, a.ref);
    const info = await N.decrireElement(loc);
    const interdit = N.champInterdit(info);
    if (interdit) { journal(a.id, { action: "saisie_refusee", compte: s.compte.id, champ: info.name || info.id, raison: interdit }); return repondre(texte({ refuse: interdit + " : jamais rempli par l'IA, le graphiste le fait lui-même dans la fenêtre" })); }
    if (a.entree) { const g = await controler(a, s, page, loc, { entree: true }); if (g.refus) return g.refus; }
    await loc.fill(a.texte, { timeout: 15000 });
    if (a.entree) await loc.press("Enter");
    journal(a.id, { action: "saisie", compte: s.compte.id, champ: info.name || info.id || info.placeholder, valeur: a.texte.slice(0, 200), entree: a.entree });
    return rapport(s, await apres(s, page));
  }));

  serveur.registerTool("navigateur_choisir", {
    title: "Navigateur : choisir dans une liste",
    description: "Choisit une option d'une liste déroulante repérée [ref=eN] (par son texte affiché ou sa valeur) : format, papier, finition, quantité…",
    inputSchema: { ...base, ref: z.string(), option: z.string() },
  }, (a) => proteger(async () => {
    const { s, page } = await ouvrirSession(a);
    if (paiement(s, page)) return repondre(texte({ ARRET: N.messageArret({ paiement: true }) }));
    const loc = N.element(page, a.ref);
    try { await loc.selectOption({ label: a.option }, { timeout: 8000 }); } catch { await loc.selectOption(a.option, { timeout: 8000 }); }
    journal(a.id, { action: "choix", compte: s.compte.id, option: a.option });
    return rapport(s, await apres(s, page));
  }));

  serveur.registerTool("navigateur_televerser", {
    title: "Navigateur : déposer des fichiers",
    description: "Dépose des fichiers (PDF de FAB…) dans un champ d'envoi ou un bouton « Charger / Télécharger votre fichier » repéré [ref=eN]. " +
      "Chemins complets ; les fichiers doivent exister.",
    inputSchema: { ...base, ref: z.string(), fichiers: z.array(z.string()).min(1) },
  }, (a) => proteger(async () => {
    for (const f of a.fichiers) if (!fs.existsSync(f)) throw new Error("fichier introuvable : " + f);
    const { s, page } = await ouvrirSession(a);
    if (paiement(s, page)) return repondre(texte({ ARRET: N.messageArret({ paiement: true }) }));
    const loc = N.element(page, a.ref);
    const info = await N.decrireElement(loc);
    if (info.tag === "input" && info.type === "file") await loc.setInputFiles(a.fichiers);
    else {
      const g = await controler(a, s, page, loc); if (g.refus) return g.refus;
      const [choix] = await Promise.all([page.waitForEvent("filechooser", { timeout: 15000 }), loc.click()]);
      await choix.setFiles(a.fichiers);
    }
    journal(a.id, { action: "televersement", compte: s.compte.id, fichiers: a.fichiers });
    return rapport(s, await apres(s, page), { deposes: a.fichiers.map((f) => path.basename(f)) });
  }));

  serveur.registerTool("navigateur_telecharger", {
    title: "Navigateur : télécharger un fichier",
    description: "Télécharge un fichier (ancien fichier de commande, facture, gabarit du fournisseur…) depuis un lien ou bouton repéré [ref=eN], " +
      "ou depuis une adresse du site. Rangé dans <session>\\telechargements\\ (jamais directement sur le serveur).",
    inputSchema: { ...base, ref: z.string().optional(), adresse: z.string().optional() },
  }, (a) => proteger(async () => {
    const { s, page } = await ouvrirSession(a);
    const dest = path.join(S.dossierSession(a.id), "telechargements"); fs.mkdirSync(dest, { recursive: true });
    let url = a.adresse || "";
    if (a.ref) { const g = await controler(a, s, page, N.element(page, a.ref)); if (g.refus) return g.refus; url = g.info.href || url; if (!url) {
      const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), N.element(page, a.ref).click()]);
      const f = path.join(dest, dl.suggestedFilename().replace(/[<>:"/\\|?*]+/g, "_")); await dl.saveAs(f);
      journal(a.id, { action: "telechargement", compte: s.compte.id, fichier: f });
      return repondre(texte({ fichier: f, octets: fs.statSync(f).size }));
    } }
    if (!url) throw new Error("donne un repère (ref) ou une adresse");
    url = new URL(url, page.url()).href;
    if (!N.siteAutorise(url, s.compte.sites)) throw new Error("adresse hors des sites du compte : " + url);
    const r = await s.context.request.get(url, { timeout: 120000 });
    if (!r.ok()) throw new Error(`téléchargement refusé (${r.status()}) : ${url}`);
    const cd = r.headers()["content-disposition"] || "";
    const nom = (decodeURIComponent((cd.match(/filename\*?=(?:UTF-8'')?"?([^";]+)/i) || [])[1] || "") || path.basename(new URL(url).pathname) || "fichier").replace(/[<>:"/\\|?*]+/g, "_");
    const f = path.join(dest, nom); fs.writeFileSync(f, await r.body());
    journal(a.id, { action: "telechargement", compte: s.compte.id, adresse: url, fichier: f });
    return repondre(texte({ fichier: f, octets: fs.statSync(f).size, type: r.headers()["content-type"] || "" }));
  }));

  serveur.registerTool("navigateur_capture", {
    title: "Navigateur : capture d'écran",
    description: "Capture d'écran de la page en cours (pour VOIR un visuel, un aperçu de produit, un panier). Rangée dans apercus\\ de la session.",
    inputSchema: { ...base, page_entiere: z.boolean().default(false), nom: z.string().optional() },
  }, (a) => proteger(async () => {
    const { s, page } = await ouvrirSession(a);
    const base2 = ("navigateur_" + (a.nom || s.compte.id)).replace(/[^\w.-]+/g, "_").slice(0, 80);
    let f = path.join(S.dossierApercus(a.id), base2 + ".png");
    for (let i = 2; fs.existsSync(f); i++) f = path.join(S.dossierApercus(a.id), base2 + "_" + i + ".png");
    await page.screenshot({ path: f, fullPage: a.page_entiere, timeout: 30000 });
    return repondre(texte({ capture: f, adresse: page.url() }), image(f));
  }));

  serveur.registerTool("navigateur_fermer", {
    title: "Navigateur : fermer la fenêtre du compte",
    description: "Ferme la fenêtre du navigateur d'un compte (les connexions restent enregistrées). NE PAS fermer quand un panier attend la " +
      "validation du graphiste : il valide dans cette fenêtre.",
    inputSchema: { compte: z.string() },
  }, (a) => proteger(async () => repondre(texte(await N.fermerNavigateur(a.compte)))));
}
