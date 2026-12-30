/**
 * BATizy v2 « Atelier dossier » (tests, local) — échange avec le serveur MCP `tools/batizy-mcp` par fichiers
 * dans Documents\GraphiDesk\batizy\<id>\ (voir tools/batizy-mcp/README.md). L'interface écrit la demande et les actions
 * de l'utilisateur ; Claude écrit l'état des étapes. En production, l'API Claude prendra la place du MCP.
 */
import { invoke } from "@tauri-apps/api/core";

export const ETAPES_ATELIER = [
  { id: "analyse", titre: "Analyse du dossier", detail: "Mails, note FP, devis, charte, photos du client", defaut: true },
  { id: "maquette", titre: "Maquette à plat", detail: "Illustrator 1:10, CMJN, éléments de la charte", defaut: true },
  { id: "mise_en_situation", titre: "Mise en situation", detail: "Photoshop, rendus 3D calés, objets liés", defaut: true },
  { id: "bat", titre: "BAT", detail: "InDesign : avant, après, sans déformation, zooms", defaut: true },
  { id: "vt", titre: "BAT VT", detail: "Cotes à relever, projection, questionnaire", defaut: false },
  { id: "provisoire", titre: "BAT provisoire", detail: "Affiche provisoire mise en situation + FAB", defaut: false },
  // ---- après le retour de la visite technique (le BAT mairie peut aussi être demandé avant, quand la VT tarde)
  { id: "bat_definitif", titre: "BAT définitif", detail: "BAT remis aux cotes de la visite technique", defaut: false, apresVt: true },
  { id: "mairie", titre: "BAT mairie", detail: "Le BAT sans les adhésifs de vitrine (possible avant la VT)", defaut: false },
  // le rangement AVANT le message : le mail part avec la pièce jointe rangée sur le serveur (Jordan, 26/11/2026)
  // « La suite » (Jordan, 26/11/2026) : à faire, mais ce ne sont pas des livrables ; affichés à part, sous les livrables
  { id: "rangement", titre: "Rangement serveur", detail: "Fichiers finaux, liens reliés au serveur", defaut: true, suite: true },
  { id: "mails", titre: "Brouillon message FreshProcess", detail: "Texte à coller dans FreshProcess, jamais envoyé", defaut: true, suite: true },
  // FAB (Jordan, 26/11/2026) : seulement ce que DossIzy sait faire (recettes validées), le reste revient au graphiste.
  // Cochée par défaut (Jordan, 07/12/2026) : elle reste « à faire » jusqu'au bouton « Passer aux fichiers de FAB » (client d'accord)
  { id: "fab", titre: "Fichiers de FAB", detail: "Après le BAT validé : ce que DossIzy sait faire, le reste pour toi", defaut: true, bientot: false as boolean },
  // Sous-traitance (Jordan, 16/12/2026, O My Sushi) : commande chez un fournisseur en ligne (Pixartprinting…). DossIzy relit les
  // anciennes commandes et prépare le panier dans le navigateur ; le graphiste commande et paie, puis valide : le dossier ne
  // passe « À archiver » qu'une fois la commande passée.
  { id: "sous_traitance", titre: "Sous-traitance", detail: "Commande chez le fournisseur (Pixart…) : DossIzy prépare le panier, tu commandes", defaut: false },
  // dossier déjà fabriqué qui revient (Jordan, 07/12/2026) : ajoutée par le bouton « Refabrication », jamais à la création ni par « Demander »
  { id: "refab", titre: "Refabrication", detail: "Le brief du problème : DossIzy relit tout et recrée les étapes à refaire", defaut: false, cache: true },
] as const;
/** Étape qui ne se coche pas à la création et ne se demande pas (Refabrication : bouton dédié) */
export const estCachee = (id: string) => ETAPES_ATELIER.some((e) => e.id === id && "cache" in e && e.cache);
export type IdEtape = (typeof ETAPES_ATELIER)[number]["id"];
/** Rangement serveur et message FreshProcess : « La suite », pas des livrables */
export const estSuite = (id: string) => ETAPES_ATELIER.some((e) => e.id === id && "suite" in e && e.suite);

export type StatutEtape = "a_faire" | "en_cours" | "a_valider" | "valide" | "a_corriger" | "ignoree";
export const LIBELLE_STATUT: Record<StatutEtape, string> = {
  a_faire: "À faire", en_cours: "DossIzy travaille", a_valider: "À valider", valide: "Validé", a_corriger: "En correction", ignoree: "Non demandé",
};

export interface FichierEtape { chemin: string; libelle?: string; t?: string }
/** `base` / `version` : nouvelle version d'un livrable après un retour client (« bat_v2 » = BAT V2, affiché sous « BAT ») */
export interface EtapeSession { id: string; titre: string; active: boolean; statut: StatutEtape; resume: string; fichiers: FichierEtape[]; apercus: string[]; base?: string; version?: number;
  /** refabrication n°… : étape du nouveau cycle (titre « BAT refab »…) ; `t` = dernière activité (étapes figées de l'historique) */
  cycle?: number; t?: string }
/** Cycle figé par une refabrication (dossier d'origine, refabrication précédente) : affiché en haut, en lecture seule */
export interface CycleFige { titre: string; t: string; etapes: EtapeSession[] }
export interface QuestionSession { id: string; etape: string | null; texte: string; choix: string[] | null; t: string; reponse?: string; tReponse?: string; apercus?: string[];
  /** dossier client proposé par l'IA à la place de l'actuel (accepté en un clic) */
  dossier?: string }
/** `type: "mail"` = texte d'un envoi FreshProcess (outil batizy_mail), affiché en carte à part */
export interface LigneJournal { t: string; par: "claude" | "jordan"; etape: string | null; txt: string; type?: "mail" | "maj_dossier" | "suivi"; destinataire?: string; fichier?: string | null; quand?: string | null; commentaire?: string | null; statut?: string | null; bat_envoye?: boolean }
export interface Session { version: number; id: string; demarree: string; maj: string; etapes: EtapeSession[]; questions: QuestionSession[]; journal: LigneJournal[]; traitees: string[]; historique?: CycleFige[] }
export interface Demande { id: string; cree: string; par?: string | null; dossier: { chemin: string; nom: string; id?: string | null }; etapes: IdEtape[]; consignes: string; modeles?: ModeleBat[];
  /** refabrication : nouveau dossier FreshProcess (numéro CO) rangé dans <dossier client>\REFAB_<co> */
  refab?: { co: string; chemin: string; t: string; devis?: string } }
/** Modèle de BAT : gabarit Les Enseignistes (par défaut) OU Mister Enseignes */
export type ModeleBat = "les_enseignistes" | "mister_enseignes";
/** Un seul modèle par dossier (jamais les deux) */
export const MODELES_BAT: Array<{ id: ModeleBat; titre: string; defaut: boolean; couleur: string }> = [
  { id: "les_enseignistes", titre: "Les Enseignistes", defaut: true, couleur: "#1d71b8" },
  { id: "mister_enseignes", titre: "Mister Enseignes", defaut: false, couleur: "#d62828" },
];
export type TypeEntree = "validation" | "correction" | "reponse" | "photo" | "message" | "demande" | "retrait";
/** Action de l'utilisateur ; `lue` = déjà traitée par l'IA */
export interface Entree { id: string; t: string; type: TypeEntree; etape?: string | null; question?: string | null; texte?: string | null; photos?: string[]; lue?: boolean;
  /** « Envoyer immédiatement » : en route vers l'IA, ou déjà glissé entre deux de ses actions (elle va le lire) */
  immediat?: "en_route" | "transmis" }

/** `attente_client` : BAT parti au client (message FreshProcess validé), on attend son retour ; un message de l'utilisateur l'en sort */
/** `repris` : sorti de l'attente par un retour client, nouvelle version pas encore envoyée → ne repasse pas tout seul en attente */
export interface ResumeSession { id: string; demande: Demande; session: Session | null; non_lues: number; archive: boolean; attente_client: boolean; repris: boolean; retour_client?: boolean;
  /** en attente du client : envoi du BAT (date) et relances déjà faites */
  attente_depuis?: string | null; relances?: string[];
  /** relance décalée (Jordan, 16/12/2026) : pas de relance avant `jusqu` (AAAA-MM-JJ), pour cette raison */
  report?: { jusqu: string; raison: string; t: string } | null;
  /** en attente de la MAIRIE (le dernier envoi est le BAT mairie, ou choisi à la main) : « nous » / « client » = qui dépose la
   *  demande, « » = pas encore noté ; null/absent = pas en mairie */
  mairie?: string | null;
  /** tâches FreshProcess préparées par DossIzy (freshprocess_preparer_tache) et signal « VérifIzy conforme » déjà parti */
  freshprocess?: FreshProcessDossier | null }
export interface FreshProcessDossier {
  preparation_demandee?: string;
  taches?: Record<string, { resultat: "fait" | "refus" | "incomplet" | "connexion"; detail?: string; t: string }>;
}

/** Dernière validation de la FAB (FAB, FAB V2, refabrication…) par le graphiste : date, ou "" */
export function validationFab(r: { session: Session | null }): string {
  return [...(r.session?.journal ?? [])].reverse().find((j) => j.par === "jordan" && /^(fab|refab)/.test(j.etape ?? "") && /^Valid/.test(j.txt))?.t ?? "";
}
/** Tâche « GRAPHISME - Préparation des fichiers » pour la FAB actuelle : résultat de DossIzy (null = pas encore tentée) — un résultat
 *  antérieur à la dernière validation de la FAB (cycle précédent, refabrication) ne compte pas */
export function preparationFp(r: (ResumeSession) | undefined): { resultat: string; detail?: string; t: string } | null {
  if (!r) return null;
  const v = validationFab(r);
  const t = Object.entries(r.freshprocess?.taches ?? {}).find(([nom, x]) => /pr[ée]paration des fichiers/i.test(nom) && x.t >= v);
  return t ? t[1] : null;
}
/** Mise en service du déclencheur « VérifIzy conforme → tâche FreshProcess » : les FAB validées avant ne sont jamais rejouées */
const DEBUT_PREPARATION_FP = "2026-12-16T16:00:00Z";
/** VérifIzy conforme → DossIzy peut préparer la tâche FreshProcess (Jordan, 16/12/2026) : FAB validée depuis la mise en service, signal
 *  pas encore parti pour CETTE validation (une refabrication relance le cycle), pas encore de résultat */
export function attendPreparationFp(r: ResumeSession): boolean {
  if (r.archive || r.attente_client || !fabFaite(r) || preparationFp(r)) return false;
  const v = validationFab(r);
  if (!v || v < DEBUT_PREPARATION_FP) return false;
  return !(r.freshprocess?.preparation_demandee && r.freshprocess.preparation_demandee >= v);
}
/** Signal parti pour la FAB actuelle, sans résultat : depuis combien de minutes (null = pas de signal en cours) */
export function preparationEnCoursFp(r: ResumeSession | undefined): number | null {
  if (!r || preparationFp(r)) return null;
  const d = r.freshprocess?.preparation_demandee, v = validationFab(r);
  if (!d || !v || d < v) return null;
  return (Date.now() - Date.parse(d)) / 60_000;
}
/** Signal « VérifIzy conforme » : un message réveille DossIzy, une fois par validation de la FAB ; false s'il était déjà parti */
export const demanderPreparationFp = (id: string, texte: string, depuis: string) => invoke<boolean>("atelier_preparation_fp", { id, texte, depuis });

/** Jours ouvrés (lundi-vendredi) écoulés depuis une date (jours fériés non comptés à part) */
export function joursOuvres(depuis: string, maintenant = new Date()): number {
  const d = new Date(depuis); d.setHours(0, 0, 0, 0);
  const fin = new Date(maintenant); fin.setHours(0, 0, 0, 0);
  let n = 0;
  for (const j = new Date(d); j < fin;) { j.setDate(j.getDate() + 1); const w = j.getDay(); if (w !== 0 && w !== 6) n++; }
  return n;
}
/** Relances (Jordan, 26/11/2026) : 1re à J+5 jours ouvrés après l'envoi, 2e à J+10, puis tous les 5 jours ouvrés ; appel conseillé
 *  à partir de la 3e. En attente de la MAIRIE (Jordan, 07/12/2026) : un rappel au bout d'un mois (21 jours ouvrés, délai normal
 *  d'une demande en mairie), puis tous les 15 jours ouvrés. `due` : une relance est à faire maintenant. */
export const PALIER_RELANCE = 5;
export const enMairie = (r: ResumeSession) => r.mairie !== undefined && r.mairie !== null;
/** Jours ouvrés après l'envoi à partir desquels la relance n° `numero` est à faire */
export const seuilRelance = (r: ResumeSession, numero: number) => (enMairie(r) ? 21 + 15 * (numero - 1) : PALIER_RELANCE * numero);
/** Report en cours (date pas encore atteinte) */
export function reportEnCours(r: ResumeSession, maintenant = new Date()): { jusqu: string; raison: string; date: string } | null {
  const rp = r.report;
  if (!rp?.jusqu) return null;
  const [a, m, j] = rp.jusqu.split("-").map(Number);
  const fin = new Date(a, m - 1, j);
  if (maintenant >= fin) return null;
  return { jusqu: rp.jusqu, raison: rp.raison, date: fin.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" }) };
}
export function etatRelance(r: ResumeSession): { due: boolean; jours: number; numero: number; appel: boolean; depuis: string; mairie: boolean } | null {
  if (!r.attente_client || r.archive || !r.attente_depuis) return null;
  const relances = r.relances ?? [];
  const jours = joursOuvres(r.attente_depuis), numero = relances.length + 1;
  const derniere = relances[relances.length - 1];
  // jamais deux relances coup sur coup : au moins 2 jours ouvrés après la précédente ; rien pendant un report (Jordan, 16/12/2026)
  const due = !reportEnCours(r) && jours >= seuilRelance(r, numero) && (!derniere || joursOuvres(derniere) >= 2);
  return { due, jours, numero, appel: !enMairie(r) && numero >= 3, depuis: r.attente_depuis, mairie: enMairie(r) };
}
/** Décale la prochaine relance jusqu'au `jusqu` (AAAA-MM-JJ), avec la raison (notée au journal du dossier) */
export const decalerRelance = (id: string, jusqu: string, raison: string) => invoke<void>("atelier_relance_decaler", { id, jusqu, raison });
/** Annule la dernière relance notée (clic par erreur) ; renvoie le nombre de relances restantes */
export const annulerRelance = (id: string) => invoke<number>("atelier_relance_annuler", { id });
/** « Mairie · dépôt par le client » : badge d'un dossier qui attend la mairie */
export const libelleMairie = (r: ResumeSession) => (r.mairie === "client" ? "Mairie · dépôt par le client" : r.mairie === "nous" ? "Mairie · dépôt par nous" : "Mairie");
/** « En mairie » / « Pas en mairie », choisi à la main (corrige la détection automatique) */
export const fixerMairie = (id: string, mairie: boolean) => invoke<void>("atelier_mairie", { id, mairie });
/** Relance faite, en clair (Jordan, 02/12/2026 : rien ne disait que le client venait d'être relancé) : « Relancé aujourd'hui (mail) »
 *  et la date à partir de laquelle la suivante sera à faire (mêmes règles que `etatRelance`) */
export function infoRelance(r: ResumeSession): { fait: string; suite: string; nombre: number } | null {
  const rl = etatRelance(r), relances = r.relances ?? [];
  if (!rl || !relances.length) return null;
  const derniere = relances[relances.length - 1], j = new Date(derniere), auj = new Date();
  const ecart = Math.round((new Date(auj).setHours(0, 0, 0, 0) - new Date(j).setHours(0, 0, 0, 0)) / 86_400_000);
  const date = (d: Date) => d.toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
  const jour = ecart <= 0 ? "aujourd'hui" : ecart === 1 ? "hier" : `le ${date(j)}`;
  const mode = modeRelance(r);
  const p = new Date(auj);
  for (let i = 0; i < 400 && !(joursOuvres(rl.depuis, p) >= seuilRelance(r, rl.numero) && joursOuvres(derniere, p) >= 2); i++) p.setDate(p.getDate() + 1);
  return { fait: `Relancé ${jour}${mode ? ` par ${mode === "mail" ? "mail" : "téléphone"}` : ""}${relances.length > 1 ? ` (${relances.length}e fois)` : ""}`,
    suite: rl.due ? (rl.mairie ? "nouveau point mairie à faire" : "nouvelle relance à faire") : `suivante le ${date(p)}`, nombre: relances.length };
}
const RELANCE_NOTEE = /^Relance n°\d+ du client faite/;
/** Comment la dernière relance a été faite (« mail » / « téléphonique »), lu dans le journal du dossier */
const modeRelance = (r: ResumeSession) =>
  [...(r.session?.journal ?? [])].reverse().find((l) => RELANCE_NOTEE.test(l.txt))?.txt.match(/\((mail|téléphonique)\)/)?.[1];
/** Date de la dernière vraie avancée (tri et colonne « Activité ») : en attente du client, c'est l'envoi du BAT — une relance ne
 *  fait pas remonter le dossier */
export function derniereActivite(r: ResumeSession): string {
  if (r.attente_client && r.attente_depuis) return r.attente_depuis;
  return [...(r.session?.journal ?? [])].reverse().find((l) => !RELANCE_NOTEE.test(l.txt))?.t ?? r.demande.cree;
}
export const relanceFaite = (id: string, mode: "mail" | "téléphonique") => invoke<number>("atelier_relance", { id, mode });
/** « 17 nov. · J+7 » : date d'envoi du BAT et jours ouvrés écoulés, en clair */
export function envoiEnClair(depuis: string, jours: number): string {
  const date = new Date(depuis).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
  return jours === 0 ? "aujourd'hui" : `le ${date} · J+${jours}`;
}
/** Texte à coller dans l'éditeur de FreshProcess : un vrai paragraphe par bloc, SANS paragraphe vide. Copié tel quel, chaque
 *  « \n » devenait un paragraphe, donc la ligne vide entre deux paragraphes faisait un trou énorme (Jordan, 27/11/2026). */
export function formatsFreshProcess(txt: string): { html: string; texte: string } {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const paras = txt.replace(/\r\n?/g, "\n").split(/\n[ \t]*\n/).map((p) => p.trim()).filter(Boolean);
  return {
    html: paras.map((p) => `<p>${p.split("\n").map((l) => esc(l.trim())).join("<br>")}</p>`).join(""),
    texte: paras.join("\n"),
  };
}
/** Copie pour FreshProcess (HTML en paragraphes + texte simple sans ligne vide) */
export async function copierPourFreshProcess(txt: string): Promise<void> {
  const { html, texte } = formatsFreshProcess(txt);
  try {
    await navigator.clipboard.write([new ClipboardItem({
      "text/html": new Blob([html], { type: "text/html" }),
      "text/plain": new Blob([texte], { type: "text/plain" }),
    })]);
  } catch {
    await navigator.clipboard.writeText(texte);
  }
}
/** Copie à la main (sélection dans un texte à envoyer) : même nettoyage que le bouton « Copier » */
export function surCopieFreshProcess(e: { clipboardData: DataTransfer; preventDefault: () => void }) {
  const s = window.getSelection()?.toString();
  if (!s) return;
  const { html, texte } = formatsFreshProcess(s);
  e.clipboardData.setData("text/html", html);
  e.clipboardData.setData("text/plain", texte);
  e.preventDefault();
}
/** Texte de relance prêt à copier (modèle de Jordan, 26/11/2026). Jamais deux fois le même mail (Jordan, 14/12/2026 : la 2e relance
 *  reprenait la 1re presque mot pour mot) : chaque numéro a son texte, et à partir de la 4e deux textes alternent.
 *  - Réponse à la relance précédente (mail) : le lien du BAT est déjà dessous, rien à coller. Sinon « [lien du BAT] » à remplacer
 *    (DossIzy ne connaît pas le lien FreshProcess).
 *  - Pas de « Bonne journée, » à la fin : la signature du mail l'ajoute déjà. */
export function texteRelance(r: ResumeSession): { texte: string; conseil: string } {
  const jour = (t: string) => new Date(t).toLocaleDateString("fr-FR", { day: "numeric", month: "long" });
  const relances = r.relances ?? [], numero = relances.length + 1, derniere = relances[relances.length - 1];
  const parMail = !!derniere && modeRelance(r) !== "téléphonique";
  const envoi = r.attente_depuis ? jour(r.attente_depuis) : "", nom = `« ${r.demande.dossier.nom.replace(/_+/g, " ").replace(/\s+/g, " ").trim()} »`;
  const rappel = derniere ? (parMail ? `mon message du ${jour(derniere)}` : `mon appel du ${jour(derniere)}`) : "";
  const lien = parMail ? "Le lien pour consulter le BAT est toujours dans mon message ci-dessous." : "Vous pouvez consulter le BAT via ce lien : [lien du BAT]";
  const rendre = (paras: string[], avecLien = true) => ({
    texte: ["Bonjour,", ...paras].join("\n\n"),
    conseil: !avecLien ? "" : parMail ? `Réponds à ton mail du ${jour(derniere)} : le lien du BAT y est déjà.` : "Remplace « [lien du BAT] » par le lien FreshProcess.",
  });

  // demande déposée en mairie par le client : on lui demande où en est la mairie (Jordan, 07/12/2026)
  if (enMairie(r)) {
    if (numero === 1) return rendre([
      `Je me permets de revenir vers vous concernant votre dossier ${nom} : le BAT pour la mairie vous a été transmis le ${envoi}.`,
      "Avez-vous pu déposer la demande, et avez-vous eu un retour de la mairie ?",
      "Dès que nous avons son accord, nous pourrons poursuivre le traitement de votre dossier. Je reste à votre disposition pour toute question.",
    ], false);
    if (numero % 2 === 0) return rendre([
      `Avez-vous eu des nouvelles de la mairie pour votre dossier ${nom} depuis ${rappel} ?`,
      "Si elle vous a demandé une pièce ou une modification, transmettez-moi son courrier : nous adapterons le BAT.",
    ], false);
    return rendre([
      `Où en est la demande en mairie pour votre dossier ${nom} ?`,
      "Si vous avez reçu l'accord, une simple copie en réponse à ce mail nous permet de reprendre votre dossier. Si la réponse se fait attendre, dites-moi à quelle date la demande a été déposée.",
    ], false);
  }

  if (numero === 1) return rendre([
    `Je me permets de revenir vers vous concernant le BAT de votre dossier ${nom}, que nous vous avons transmis le ${envoi}.`,
    "Pour rappel, vous pouvez le consulter via le lien suivant : [lien du BAT]",
    "Une fois le BAT visualisé, il vous suffit de répondre aux choix proposés pour le valider ou nous faire part d'éventuelles modifications.",
    "Votre retour nous permettra de poursuivre le traitement de votre dossier. Je reste à votre disposition pour toute question.",
  ]);
  if (numero === 2) return rendre([
    `Avez-vous pu regarder le BAT de votre dossier ${nom} ? Je n'ai pas eu de retour de votre part depuis ${rappel}.`,
    "S'il vous convient, vous pouvez le valider en ligne. Si un détail est à revoir ou si un point n'est pas clair, dites-le-moi : nous le corrigerons ou nous en parlerons par téléphone.",
    lien,
    "Votre dossier reprendra dès votre réponse.",
  ]);
  if (numero === 3) return rendre([
    `Votre dossier ${nom} est en pause de notre côté : il nous manque votre retour sur le BAT du ${envoi}.`,
    "Votre projet est-il toujours d'actualité ? S'il est simplement décalé, indiquez-moi vers quelle date revenir vers vous.",
    lien,
    "Si vous préférez en discuter, donnez-moi un créneau et je vous appelle.",
  ]);
  if (numero % 2 === 0) return rendre([
    `Souhaitez-vous donner suite à votre dossier ${nom} ?`,
    "Un simple oui ou non en réponse à ce mail me suffit pour savoir où nous en sommes.",
    lien,
  ]);
  return rendre([
    `Je n'ai toujours pas de réponse au sujet du BAT de votre dossier ${nom}, transmis le ${envoi}.`,
    "Si une autre personne doit le valider, pouvez-vous lui transférer ce message ou me donner ses coordonnées ?",
    lien,
  ]);
}
export interface EtatSession { demande: Demande; session: Session | null; entrees: Entree[]; dossier: string;
  /** le dernier envoi est celui du BAT mairie ; `mairie_par` : qui dépose la demande (« nous » / « client »), noté par l'IA */
  envoi_mairie?: boolean; mairie_par?: string | null }

export const listerSessions = () => invoke<ResumeSession[]>("atelier_lister");
/** Lie le dossier de l'Atelier à un dossier de « Mes Dossiers » (null = délier) */
export const lierDossier = (id: string, dossierId: string | null) => invoke<void>("atelier_lier", { id, dossierId });
/** Mises à jour de « Mes Dossiers » déjà traitées : { horodatage de la ligne : "applique" | "ignore" | "refuse" } */
export const suiviLire = (id: string) => invoke<Record<string, string>>("atelier_suivi_lire", { id });
export const suiviNoter = (id: string, cle: string, etat: "applique" | "ignore" | "refuse") => invoke<void>("atelier_suivi_noter", { id, cle, etat });
/** Range un dossier dans « Archivés » (ou l'en ressort) ; rien n'est supprimé */
export const archiverSession = (id: string, archive: boolean) => invoke<number>("atelier_archiver", { id, archive });
/** « Attente retour client » (avec ménage du PC : tout est rangé sur le serveur) ; renvoie les octets libérés */
export const attenteClient = (id: string, attente: boolean) => invoke<number>("atelier_attente_client", { id, attente });
/** Livrables qui se font APRÈS un retour (visite technique, accord du client) : pas commencés, ils ne retiennent pas le dossier.
 *  BAT mairie ajouté le 02/12/2026 (Jordan : Camif Coutances resté « En cours » alors qu'il attend la visite technique) */
const APRES_RETOUR: string[] = ["bat_definitif", "mairie"];
/** Le BAT est parti : message FreshProcess validé et tous les livrables demandés validés */
export function batParti(s: Session | null): boolean {
  const actives = s?.etapes.filter((e) => e.active) ?? [];
  // ne retiennent jamais un dossier : l'analyse (même si l'IA ne l'a pas close) et les fichiers de FAB, qui ne se font qu'APRÈS
  // la validation du client (Jordan, 27/11/2026 : AXIAL Véhicules relais resté « en cours » après l'envoi du BAT)
  // ni le BAT définitif ou le BAT mairie PAS ENCORE COMMENCÉS : ils attendent un retour (Jordan, 02/12/2026 : AKENA Seclin, Coutances)
  return actives.some((e) => e.id === "mails" && e.statut === "valide")
    // FAB : seulement tant qu'elle n'est pas commencée (Jordan, 07/12/2026 : une FAB V2 de refabrication en cours retient le dossier)
    && actives.every((e) => e.id === "analyse" || ((e.id === "fab" || e.base === "fab" || e.id === "sous_traitance") && e.statut === "a_faire") || (APRES_RETOUR.includes(e.id) && e.statut === "a_faire") || e.statut === "valide");
}
/** Le BAT définitif est prévu mais pas commencé : le dossier attend aussi la visite technique */
export const attendVisite = (s: Session | null): boolean => !!s?.etapes.some((e) => e.id === "bat_definitif" && e.active && e.statut === "a_faire");
/** Place prise sur ce PC par un dossier de l'Atelier (octets) */
export const placeSession = (id: string) => invoke<number>("atelier_place", { id });
export const mo = (o: number) => `${Math.round(o / 1048576).toLocaleString("fr-FR")} Mo`;
export const creerSession = (d: { chemin: string; nom: string; etapes: string[]; consignes: string; par?: string | null; modeles: ModeleBat[]; dossier_id?: string | null }) =>
  invoke<string>("atelier_creer", { demande: d });
export const lireSession = (id: string) => invoke<EtatSession>("atelier_lire", { id });
export const envoyerEntree = (id: string, e: { type: TypeEntree; etape?: string; question?: string; texte?: string; photos?: string[] }) =>
  invoke<string>("atelier_entree", { id, entree: e });
/** « Envoyer immédiatement » : l'IA reçoit ces actions dès qu'elle finit son action en cours, sans attendre la fin de son tour */
export const envoyerMaintenant = (id: string, entrees: string[]) => invoke<void>("atelier_immediat", { id, entrees });
export const imageLocale = (chemin: string) => invoke<string>("atelier_image", { chemin });

/** Un « tour » de l'IA : GraphiDesk le lance, Claude travaille puis rend la main quand il a besoin de l'utilisateur */
export interface TourClaude { ms: number; t: string; sid: string; fin: boolean; fin_ms?: number; resultat?: string; erreur?: boolean; cout?: number | null; reprise?: boolean; profil?: "dossizy" | "personnel" }
/** Tour arrêté par une connexion Claude expirée ou absente : quelle connexion, et quoi faire (null : autre erreur) */
export function erreurConnexion(t: Pick<TourClaude, "resultat" | "profil">): { titre: string; aide: string } | null {
  if (!/failed to authenticate|invalid authentication|authentication_error|oauth token|not logged in|please run \/login/i.test(t.resultat ?? "")) return null;
  if (t.profil === "dossizy") return { titre: "La connexion Claude de DossIzy ne marche plus.", aide: "Renouvelle-la dans Réglages, onglet Compte, puis relance." };
  return { titre: "La connexion Claude personnelle de ce PC a expiré.", aide: "Ce dossier l'utilisait encore. Relance : il passera sur la connexion de DossIzy. Si ce message revient, connecte DossIzy dans Réglages, onglet Compte." };
}
/** `complet` : DossIzy travaille déjà sur le maximum de dossiers en même temps, celui-ci attend une place */
export interface EtatClaude { actif: boolean; complet: boolean; activite: string | null; tours: TourClaude[] | null; claude: string }
export const etatClaude = (id: string) => invoke<EtatClaude>("atelier_claude_etat", { id });
export const lancerClaude = (id: string) => invoke<string>("atelier_claude_lancer", { id });
export const arreterClaude = (id: string) => invoke<void>("atelier_claude_arreter", { id });
/** Lance Claude sur le premier dossier qui l'attend, s'il est libre */
export const ticClaude = () => invoke<{ occupe: string | null; occupes: string[]; lance: string | null; erreur?: string | null }>("atelier_claude_tic");

/** Temps de travail RÉEL de l'IA (hors temps de réponse de l'utilisateur), mesuré à chaque fin de tour (atelier_temps.rs) */
export interface TempsEtape { id: IdEtape; statut: string; production_ms: number; corrections_ms: number; total_ms: number; allers_retours: number; cout: number }
export interface TempsDossier { id: string; nom: string; cree: string; etapes: TempsEtape[]; total_ms: number; attente_adobe_ms?: number; cout: number; tours: number; en_cours: boolean; termine: boolean; par?: string | null; modeles?: ModeleBat[] | null; archive?: boolean }
export interface ResumeTemps { n: number; moyenne_ms: number; mediane_ms: number; min_ms: number; max_ms: number }
export interface StatEtape extends ResumeTemps { id: IdEtape; production_moyenne_ms: number; corrections_moyenne_ms: number; allers_retours_moyen: number; cout_moyen: number }
export interface Statistiques { dossiers: TempsDossier[]; par_etape: StatEtape[]; par_dossier: ResumeTemps }
export const tempsDossier = (id: string) => invoke<TempsDossier>("atelier_temps", { id });
export const statistiques = () => invoke<Statistiques>("atelier_statistiques");
/** 42 s → « < 1 min », 7 min, 1 h 05 */
export function duree(ms: number): string {
  const min = Math.round(ms / 60000);
  if (min < 1) return ms > 0 ? "< 1 min" : "—";
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")}`;
}

/** Copie une photo de l'utilisateur dans la session (elle reste sur son PC) ; renvoie son nom. */
async function enBase64(fichier: File): Promise<string> {
  const octets = new Uint8Array(await fichier.arrayBuffer());
  let bin = "";
  for (let i = 0; i < octets.length; i += 0x8000) bin += String.fromCharCode(...octets.subarray(i, i + 0x8000));
  return btoa(bin);
}
export async function deposerPhoto(id: string, fichier: File): Promise<string> {
  return invoke<string>("atelier_deposer_photo", { id, nom: fichier.name, contenuBase64: await enBase64(fichier) });
}

export async function deposerPiece(id: string, fichier: File): Promise<string> {
  return invoke<string>("atelier_deposer_piece", { id, nom: fichier.name, contenuBase64: await enBase64(fichier) });
}
/** Photo au sens de DossIzy : une image en pixels que GraphiDesk sait déposer et montrer (PNG, JPEG, WebP, TIFF).
 *  Un SVG, un GIF, un PDF ou un .ai est une PIÈCE (dossier « pieces » de la session), jamais une photo. */
export const estImage = (f: File) => /\.(png|jpe?g|webp|tiff?)$/i.test(f.name) || (!/\.\w+$/.test(f.name) && /^image\/(png|jpeg|webp|tiff)$/.test(f.type));

/** Image réduite pour l'IA (1280 px au plus, JPEG) : plus rapide et moins chère, l'original part dans le dossier */
async function imageReduite(f: File, cote = 1280): Promise<string | null> {
  try {
    const img = await createImageBitmap(f);
    const k = Math.min(1, cote / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.85).split(",")[1] ?? null;
  } catch { return null; }
}

/** Capture d'écran (FreshProcess, mail…) plutôt que photo : PNG ou nommée « capture… » */
const estCapture = (f: File) => /\.png$/i.test(f.name) || /capture|screenshot/i.test(f.name) || (!/\.\w+$/.test(f.name) && f.type === "image/png");
/** Bandeau du haut d'une capture large, en pleine définition et découpé en morceaux de 1500 px au plus : la ligne du dossier
 *  FreshProcess (« CO2612-6016 - CLIENT… », « Réf. : CO… ») y est écrite en petit et devient illisible une fois la capture réduite */
async function bandeauxCapture(f: File): Promise<string[]> {
  try {
    const img = await createImageBitmap(f);
    if (img.width <= 1500) return [];
    const h = Math.min(img.height, Math.max(120, Math.round(img.height * 0.12)));
    const n = Math.ceil(img.width / 1400), l = Math.ceil(img.width / n) + 100;
    const sorties: string[] = [];
    for (let i = 0; i < n; i++) {
      const x = Math.max(0, Math.min(img.width - l, Math.round(i * img.width / n) - 50));
      const c = document.createElement("canvas");
      c.width = Math.min(l, img.width); c.height = h;
      c.getContext("2d")!.drawImage(img, x, 0, c.width, h, 0, 0, c.width, h);
      sorties.push(c.toDataURL("image/png").split(",")[1] ?? "");
    }
    return sorties.filter(Boolean);
  } catch { return []; }
}

/** Ce que DossIzy tire des pièces FreshProcess : nom du dossier, dossier client sur le serveur (`existe` = false : à créer
 *  au rangement — nouveau client ou nouvelle agence), autres dossiers possibles, Mister Enseignes ou non, référence CO */
export interface LecturePieces {
  nom: string; client: string; ville: string; magasin?: string; reference: string; mister_enseignes: boolean; explication: string;
  chemin: string; existe: boolean; autres: string[];
}
/** Devis d'une commande lu dans Dolibarr (même Edge Function que VérifIzy : clé côté serveur, lecture seule) */
export interface DevisDolibarrDossizy {
  etat: "recherche" | "trouve" | "absent";
  ref: string;
  fichier?: File;
  raison?: string;
  notes?: { publique: string; privee: string };
}
export const REF_COMMANDE = /CO\d{4}-\d{3,6}/i;
/** Référence à chercher dans Dolibarr : la commande CO en priorité, sinon le devis PR (dans la référence lue puis dans l'explication) */
export function refDolibarr(l: { reference?: string; explication?: string } | null): string {
  const textes = [l?.reference ?? "", l?.explication ?? ""];
  for (const re of [REF_COMMANDE, /PR\d{4}-\d{3,6}/i]) for (const t of textes) { const m = t.match(re); if (m) return m[0].toUpperCase(); }
  return "";
}
export async function devisDolibarr(ref: string): Promise<DevisDolibarrDossizy> {
  const co = ref.toUpperCase();
  try {
    const { supabase } = await import("@/lib/supabase");
    const { data, error } = await supabase.functions.invoke("dolibarr-devis", { body: { ref: co } });
    if (error) return { etat: "absent", ref: co, raison: "Dolibarr injoignable" };
    if (data?.trouve && data.contenu) {
      const bin = atob(data.contenu);
      const octets = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) octets[i] = bin.charCodeAt(i);
      return { etat: "trouve", ref: data.ref ?? co, notes: data.notes,
        fichier: new File([octets], data.fichier ?? `${data.ref ?? co}.pdf`, { type: "application/pdf" }) };
    }
    return { etat: "absent", ref: co, raison: data?.raison ?? "Devis introuvable", notes: data?.notes };
  } catch { return { etat: "absent", ref: co, raison: "Dolibarr injoignable" }; }
}

/** Livrable que DossIzy coche d'office d'après le devis et les tâches FP, avec la raison */
export interface LivrableDetecte { id: IdEtape; raison: string }

/** Texte d'un PDF (devis, bon de commande…) pour la détection des livrables : 10 pages au plus */
async function textePdf(f: File): Promise<string | null> {
  if (f.size > 30_000_000) return null;
  try {
    const pdfjs = await import("pdfjs-dist");
    const { default: worker } = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
    pdfjs.GlobalWorkerOptions.workerSrc = worker;
    const doc = await pdfjs.getDocument({ data: new Uint8Array(await f.arrayBuffer()) }).promise;
    const pages: string[] = [];
    for (let i = 1; i <= Math.min(doc.numPages, 10); i++) {
      const c = await (await doc.getPage(i)).getTextContent();
      pages.push(c.items.map((x) => ("str" in x ? x.str : "")).join(" "));
    }
    void doc.destroy();
    return pages.join("\n");
  } catch { return null; }
}

async function piecesPourIa(fichiers: File[], avecPdf: boolean) {
  // les captures d'abord : l'IA ne regarde que les premières images, et ce sont elles qui portent client et référence CO
  const ordre = [...fichiers].sort((a, b) => Number(estImage(b) && estCapture(b)) - Number(estImage(a) && estCapture(a)));
  return Promise.all(ordre.map(async (f) => {
    if (estImage(f) && estCapture(f)) {
      const [b, entetes] = await Promise.all([imageReduite(f, 1568), bandeauxCapture(f)]);
      return { nom: f.name.replace(/\.[^.]+$/, "") + ".jpg", contenuBase64: b, entetes };
    }
    if (estImage(f)) { const b = await imageReduite(f); return { nom: f.name.replace(/\.[^.]+$/, "") + ".jpg", contenuBase64: b }; }
    // mail : le texte est au début, les pièces jointes après (300 Ko suffisent)
    if (/\.eml$/i.test(f.name)) return { nom: f.name, contenuBase64: await enBase64(new File([f.slice(0, 300_000)], f.name)) };
    if (avecPdf && /\.pdf$/i.test(f.name)) return { nom: f.name, contenuBase64: null, texte: await textePdf(f) };
    // fiche d'un projet lue dans FreshProcess (« Choisir depuis FreshProcess ») ou autre texte
    if (/\.txt$/i.test(f.name)) return { nom: f.name, contenuBase64: null, texte: (await f.text()).slice(0, 20000) };
    return { nom: f.name, contenuBase64: null };
  }));
}
/** Création du dossier (≈ 5 s) : captures, début des mails et des PDF (devis, bon de commande) → nom, client, dossier sur le serveur */
export async function lirePieces(fichiers: File[], racineServeur: string): Promise<LecturePieces> {
  return invoke<LecturePieces>("atelier_lire_pieces", { pieces: await piecesPourIa(fichiers, true), racineServeur, objet: "dossier" });
}
/** Livrables d'après le devis et les tâches FP (plus long, en parallèle : la création ne l'attend pas) */
export async function detecterLivrables(fichiers: File[]): Promise<LivrableDetecte[]> {
  const r = await invoke<{ livrables: LivrableDetecte[] }>("atelier_lire_pieces", { pieces: await piecesPourIa(fichiers, true), racineServeur: "", objet: "livrables" });
  return r.livrables ?? [];
}

/** Dans quel groupe de la liste (et du tableau de bord) va un dossier */
export function groupeDossier(r: ResumeSession, occupe: boolean): "toi" | "cours" | "client" | "archiver" | "archives" {
  if (r.archive) return "archives";
  if (r.attente_client) return "client";
  const ton = occupe ? "travail" : etatGlobal(r).ton;
  if (ton === "fini" && fabFaite(r)) return "archiver";
  return ton === "valider" || ton === "question" ? "toi" : "cours";
}

/** FAB validée : le dossier est fini, il ne reste qu'à l'archiver (Jordan, 26/11/2026 : « À archiver », en vert) */
export function fabFaite(r: { session: Session | null }): boolean {
  // refabrication : c'est la DERNIÈRE version de la FAB (FAB V2…) qui compte
  const f = derniereVersion(r.session, "fab");
  return !!f && f.active && f.statut === "valide";
}
/** Dernière version active d'un livrable (FAB, puis FAB V2…), ou le livrable lui-même */
export function derniereVersion(s: Session | null | undefined, base: string): EtapeSession | undefined {
  const famille = (s?.etapes ?? []).filter((e) => e.id === base || (e.base === base && e.active));
  return famille.sort((a, b) => (a.version ?? 1) - (b.version ?? 1)).pop();
}
/** Refabrication (Jordan, 07/12/2026) : ressort le dossier, note le nouveau dossier FreshProcess et demande l'étape à l'IA avec le brief */
export const refabriquer = (id: string, co: string, brief: string, photos: string[]) =>
  invoke<string>("atelier_refabrication", { id, co, brief, photos });
/** Devis de la refabrication retrouvé dans Dolibarr : noté une fois dans la demande et transmis à l'IA */
export const noterDevisRefab = (id: string, fichier: string, texte: string) => invoke<string>("atelier_refab_devis", { id, fichier, texte });

/** Où en est la session, en un mot (pour la liste des dossiers) */
export function etatGlobal(r: { session: Session | null }): { libelle: string; ton: "attente" | "travail" | "valider" | "question" | "fini" } {
  const s = r.session;
  if (!s) return { libelle: "En attente de DossIzy", ton: "attente" };
  const actives = s.etapes.filter((e) => e.active);
  if (s.questions.some((q) => !q.reponse)) return { libelle: "Question de DossIzy", ton: "question" };
  if (actives.some((e) => e.statut === "a_valider")) return { libelle: "À valider", ton: "valider" };
  if (actives.length && actives.every((e) => e.statut === "valide")) return { libelle: "Terminé", ton: "fini" };
  return { libelle: actives.some((e) => e.statut === "en_cours") ? "DossIzy travaille" : "En cours", ton: "travail" };
}

/** « Z:\C\CAMIF HABITAT\LOURDES » → « CAMIF HABITAT - LOURDES » (classement par lettre) */
export function nomDepuisChemin(c: string): string {
  const p = c.replace(/[\\/]+$/, "").split(/[\\/]/).filter(Boolean), n = p.length;
  // Mister Enseignes : toujours « MISTER ENSEIGNES - <nom du dossier> » (règle de Jordan, 25/11/2026)
  if (/mister\s*enseignes/i.test(c)) return `MISTER ENSEIGNES - ${p[n - 1] ?? ""}`.toUpperCase();
  return (n >= 3 && /^[A-Za-z0-9]$/.test(p[n - 3]) ? p.slice(-2).join(" - ") : p[n - 1] ?? c).toUpperCase();
}
/** Rangement sur le serveur pendant les tests : autorisé dossier par dossier, dans son seul dossier client */
export const autoriserServeur = (id: string, autorise: boolean) => invoke<void>("atelier_autoriser_serveur", { id, autorise });
export const serveurAutorise = (id: string) => invoke<boolean>("atelier_serveur_autorise", { id });
/** Change le dossier client (sur un clic de l'utilisateur, jamais pendant que l'IA travaille) ; renvoie le chemin enregistré */
export const changerChemin = (id: string, chemin: string) => invoke<string>("atelier_changer_chemin", { id, chemin });
export const renommerSession = (id: string, nom: string) => invoke<void>("atelier_renommer", { id, nom });

/** Dernière ligne du journal (aperçu dans la liste des dossiers) */
export function derniereLigne(r: { session: Session | null }): LigneJournal | null {
  const j = r.session?.journal ?? [];
  return j.length ? j[j.length - 1] : null;
}

export function titreEtape(id?: string | null): string {
  const v = id?.match(/^(.+)_v(\d+)$/);
  if (v) return `${titreEtape(v[1])} V${v[2]}`;
  return ETAPES_ATELIER.find((e) => e.id === id)?.titre ?? id ?? "";
}
/** Étapes d'une session dans l'ordre d'affichage : chaque livrable suivi de ses nouvelles versions (BAT, BAT V2, BAT V3…) */
export function etapesOrdonnees(s: Session | null | undefined): EtapeSession[] {
  if (!s) return [];
  return ETAPES_ATELIER.flatMap((d) => {
    const e = s.etapes.find((x) => x.id === d.id);
    const versions = s.etapes.filter((x) => x.base === d.id).sort((a, b) => (a.version ?? 0) - (b.version ?? 0));
    return e ? [e, ...versions] : versions;
  });
}

/** Qui a la main sur une étape, en clair */
export function quiSurEtape(statut: StatutEtape): { libelle: string; toi: boolean } {
  switch (statut) {
    case "a_valider": return { libelle: "à toi de valider", toi: true };
    case "a_corriger": return { libelle: "DossIzy corrige", toi: false };
    case "en_cours": return { libelle: "DossIzy travaille", toi: false };
    case "valide": return { libelle: "validé", toi: false };
    case "a_faire": return { libelle: "à faire", toi: false };
    default: return { libelle: LIBELLE_STATUT[statut], toi: false };
  }
}

/** Récap de l'étape en cours d'un dossier (liste des dossiers) : la plus urgente pour toi, sinon celle où travaille Claude */
export function recapDossier(r: { session: Session | null }): { texte: string; toi: boolean } {
  const s = r.session;
  if (!s) return { texte: "En attente de DossIzy", toi: false };
  const q = s.questions.find((x) => !x.reponse);
  if (q) return { texte: `${q.etape ? titreEtape(q.etape) + " · " : ""}question de DossIzy`, toi: true };
  const actives = etapesOrdonnees(s).filter((e) => e.active);
  const e = actives.find((x) => x.statut === "a_valider") ?? actives.find((x) => x.statut === "a_corriger") ?? actives.find((x) => x.statut === "en_cours")
    ?? actives.find((x) => x.statut === "a_faire");
  if (!e) return { texte: actives.length ? "Toutes les étapes sont validées" : "En attente de DossIzy", toi: false };
  const qui = quiSurEtape(e.statut);
  return { texte: `${e.cycle ? e.titre : titreEtape(e.id)} · ${qui.libelle}`, toi: qui.toi };
}

/** « @BAT mairie » dans un message : livrables cités (le plus long titre d'abord, insensible à la casse) */
export function livrablesCites(texte: string): IdEtape[] {
  let t = texte.toLowerCase();
  const ids: IdEtape[] = [];
  for (const d of [...ETAPES_ATELIER].sort((a, b) => b.titre.length - a.titre.length)) {
    if (("bientot" in d && d.bientot) || estCachee(d.id)) continue;
    const m = "@" + d.titre.toLowerCase();
    // « @BAT mairie » ne doit pas aussi compter pour « @BAT » : le passage reconnu est effacé
    if (t.includes(m)) { ids.push(d.id); t = t.split(m).join(" "); }
  }
  return ETAPES_ATELIER.map((d) => d.id).filter((id) => ids.includes(id));
}

/** Note Dolibarr (HTML : <br />, &eacute;, <strong>…) → texte lisible (Jordan, 16/12/2026 : « le formatage est dégueulasse ») */
export function texteDepuisHtml(html: string | null | undefined): string {
  const brut = String(html ?? "");
  if (!/[<&]/.test(brut)) return brut.trim();
  const avecLignes = brut.replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li|tr|h\d)>/gi, "\n").replace(/<li[^>]*>/gi, "• ");
  const texte = new DOMParser().parseFromString(avecLignes, "text/html").body.textContent ?? "";
  return texte.replace(/\u00a0/g, " ").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}
