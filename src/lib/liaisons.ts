/**
 * Liaisons entre les onglets de GraphiDesk (Jordan, 26/11/2026 : « que l'ensemble du logiciel soit connecté »).
 *
 * Le point commun de tous les onglets est le dossier de « Mes Dossiers » (table `dossiers`) : DossIzy le garde dans
 * `demande.dossier.id`, VérifIzy dans `verif_conversations.dossier_id`. À défaut, on rapproche par le chemin du dossier
 * client sur le serveur.
 *
 *  - `annoncer` / `useLiaison` : un onglet prévient les autres qu'un dossier a changé (vérification finie, archivage…),
 *    ceux qui l'affichent se rafraîchissent aussitôt (tous les onglets restent montés dans la même fenêtre).
 *  - `verificationDuDossier` : où en est la vérification VérifIzy d'un dossier (DossIzy l'affiche dans « La suite »).
 *  - `archiverVerifications` / `archiverDansDossizy` / `archiverMesDossiers` : archiver d'un côté archive de l'autre.
 */
import { useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { supabase } from "@/lib/supabase";
import type { Rapport } from "@/lib/verifFab/conversation";
import { verdictEffectif } from "@/components/verifizy/EcranAccueil";

export type Liaison =
  | { type: "verification"; dossierId: string | null; chemin: string | null }
  | { type: "archive"; source: "dossizy" | "verifizy" | "mesdossiers"; dossierId: string | null; chemin: string | null; archive: boolean };

const EVENEMENT = "graphidesk:liaison";

export function annoncer(l: Liaison) {
  window.dispatchEvent(new CustomEvent<Liaison>(EVENEMENT, { detail: l }));
}

/** Écoute les annonces des autres onglets (le rappel peut changer à chaque rendu : on garde le dernier) */
export function useLiaison(rappel: (l: Liaison) => void) {
  const ref = useRef(rappel);
  ref.current = rappel;
  useEffect(() => {
    const f = (e: Event) => ref.current((e as CustomEvent<Liaison>).detail);
    window.addEventListener(EVENEMENT, f);
    return () => window.removeEventListener(EVENEMENT, f);
  }, []);
}

/** Même dossier client ? (casse, séparateurs et barre finale ignorés) */
export function memeChemin(a: string | null | undefined, b: string | null | undefined): boolean {
  const n = (c: string) => c.trim().replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();
  return !!a && !!b && n(a) === n(b);
}

export type EtatVerification = "en_cours" | "conforme" | "corrige" | "a_corriger" | "questions";
/** Un point du rapport VérifIzy encore ouvert (pas marqué corrigé) */
export interface PointVerif { niveau: "erreur" | "alerte" | "question" | "remarque"; titre: string; detail: string; attendu: string; fichiers: string }
export interface VerificationDossier { id: string; etat: EtatVerification; archive: boolean; maj: string; points: PointVerif[] }

const ORDRE_NIVEAU = { erreur: 0, question: 1, alerte: 2, remarque: 3 } as const;
/** Points encore ouverts du rapport, du plus grave au moins grave (ancien format de rapport compris) */
function pointsOuverts(r: Rapport | null): PointVerif[] {
  if (!r) return [];
  const p: PointVerif[] = r.constats
    ? r.constats.filter((k) => !k.corrige).map((k) => ({ niveau: k.niveau, titre: k.titre, detail: k.detail, attendu: k.attendu, fichiers: k.fichiers }))
    : (r.points ?? []).filter((x) => x.statut !== "ok").map((x) => ({ niveau: x.statut as PointVerif["niveau"], titre: x.categorie, detail: x.constat, attendu: "", fichiers: x.fichier }));
  return p.sort((a, b) => ORDRE_NIVEAU[a.niveau] - ORDRE_NIVEAU[b.niveau]);
}

/** Texte de correction pour l'IA de DossIzy : les points de VérifIzy, mot pour mot (Jordan, 30/11/2026 : « liaison VérifIzy → DossIzy ») */
export function texteCorrectionsVerif(v: VerificationDossier): string {
  return texteCorrections(v.points, `vérification du ${new Date(v.maj).toLocaleDateString("fr-FR")}`);
}
/** Même texte depuis les points « déjà repérés » d'une analyse en cours (avant le rapport : Jordan, 30/11/2026) */
export function texteCorrectionsBilan(b: { erreurs: string[]; alertes: string[]; remarques: string[] },
  reponses?: Array<{ question: string; reponse: string }>, precision?: string): string {
  const p = (niveau: PointVerif["niveau"]) => (t: string): PointVerif => ({ niveau, titre: t, detail: "", attendu: "", fichiers: "" });
  const rep = (reponses ?? []).filter((r) => r.reponse.trim());
  const suite = [
    ...(rep.length ? ["", "Mes réponses aux questions de VérifIzy :", ...rep.map((r) => `- ${r.question} → ${r.reponse}`)] : []),
    ...(precision?.trim() ? ["", precision.trim()] : []),
  ];
  return texteCorrections([...b.erreurs.map(p("erreur")), ...b.alertes.map(p("alerte")), ...b.remarques.map(p("remarque"))], "analyse en cours, avant le rapport", suite);
}
function texteCorrections(points: PointVerif[], quand: string, suite: string[] = []): string {
  const NOM = { erreur: "Erreur", question: "Question", alerte: "Alerte", remarque: "Remarque" } as const;
  return [
    `Points relevés par VérifIzy sur les fichiers de FAB (${quand}) : corrige les fichiers, puis représente-les. Pour chaque point, dis dans ton résumé s'il est corrigé, ou pourquoi tu n'es pas d'accord (VérifIzy reprendra sa vérification avec ta réponse).`,
    ...points.map((p) => `- ${NOM[p.niveau]} : ${p.titre}${p.detail ? " — " + p.detail : ""}${p.attendu ? ` (attendu : ${p.attendu})` : ""}${p.fichiers ? ` [${p.fichiers}]` : ""}`),
    ...suite,
    "",
    "Ma décision : ",
  ].join("\n");
}

/** Ce que VérifIzy reçoit quand la FAB corrigée revient de DossIzy : les réponses de Jordan, le retour de DossIzy point par point,
 *  les nouveaux fichiers et l'inventaire du dossier (il a changé depuis le début de la vérification) */
export function texteRetourDossizy(resumeFab: string, fichiers: string[], inventaire: string, precisionJordan: string): string {
  return [
    precisionJordan.trim() ? `Précisions de Jordan :\n${precisionJordan.trim()}` : "",
    "Les points de ton bilan sont partis en correction dans DossIzy (l'IA de production de l'atelier). Voici son retour, fichiers de FAB refaits :",
    `"""\n${resumeFab.trim()}\n"""`,
    fichiers.length ? `Fichiers représentés :\n${fichiers.map((f) => `• ${f}`).join("\n")}` : "",
    inventaire ? `Inventaire ACTUEL du dossier (il remplace celui du début) :\n${inventaire}` : "",
    "Relis les nouveaux fichiers (ils remplacent les anciens) et termine la vérification : pour chaque point de ton bilan, dis s'il est corrigé ; quand DossIzy conteste un point (« VérifIzy s'est trompé »), réexamine-le sur le fichier et tranche, preuve à l'appui. Puis rends ton rapport.",
  ].filter(Boolean).join("\n\n");
}

interface LigneVerif { id: string; dossier_id: string | null; chemin_dossier: string | null; rapport: Rapport | null; is_archived: boolean; updated_at: string }

/** Les vérifications VérifIzy de ce graphiste pour ce dossier, de la plus récente à la plus ancienne */
async function verifications(monId: string, dossierId: string | null, chemin: string | null): Promise<LigneVerif[]> {
  const colonnes = "id, dossier_id, chemin_dossier, rapport, is_archived, updated_at";
  const lignes: LigneVerif[] = [];
  if (dossierId) {
    const { data, error } = await supabase.from("verif_conversations").select(colonnes).eq("user_id", monId).eq("dossier_id", dossierId);
    if (error) throw new Error(error.message);
    lignes.push(...((data ?? []) as LigneVerif[]));
  }
  if (chemin) {
    // vérification lancée à la main dans VérifIzy (sans lien Mes Dossiers) : même dossier client sur le serveur
    // (deux égalités exactes plutôt qu'un « in » : un chemin avec virgule ou parenthèses y serait mal lu)
    const c = chemin.replace(/[\\/]+$/, "");
    for (const variante of [c, c + "\\"]) {
      const { data, error } = await supabase.from("verif_conversations").select(colonnes).eq("user_id", monId).eq("chemin_dossier", variante);
      if (error) throw new Error(error.message);
      for (const l of (data ?? []) as LigneVerif[]) if (!lignes.some((x) => x.id === l.id)) lignes.push(l);
    }
  }
  return lignes.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
}

/** Où en est la vérification du dossier (la plus récente) ; null si le dossier n'est jamais passé dans VérifIzy */
export async function verificationDuDossier(monId: string, dossierId: string | null, chemin: string | null): Promise<VerificationDossier | null> {
  const [v] = await verifications(monId, dossierId, chemin);
  if (!v) return null;
  const verdict = v.rapport ? verdictEffectif(v.rapport) : null;
  const etat: EtatVerification = !verdict ? "en_cours" : verdict === "questions_en_suspens" ? "questions" : verdict;
  return { id: v.id, etat, archive: v.is_archived, maj: v.updated_at, points: pointsOuverts(v.rapport) };
}

/** Archive (ou ressort) les vérifications VérifIzy du dossier ; renvoie combien ont changé */
export async function archiverVerifications(monId: string, dossierId: string | null, chemin: string | null, archive: boolean): Promise<number> {
  const ids = (await verifications(monId, dossierId, chemin)).filter((v) => v.is_archived !== archive).map((v) => v.id);
  if (!ids.length) return 0;
  const { error } = await supabase.from("verif_conversations").update({ is_archived: archive }).in("id", ids);
  if (error) throw new Error(error.message);
  return ids.length;
}

/** Archive la ligne de « Mes Dossiers » (si elle ne l'est pas déjà) ; renvoie true si elle vient d'être archivée */
export async function archiverMesDossiers(dossierId: string, monId: string): Promise<boolean> {
  const { data, error } = await supabase.from("dossiers").update({ is_archived: true, updated_by: monId })
    .eq("id", dossierId).eq("is_archived", false).select("id");
  if (error) throw new Error(error.message);
  return !!data?.length;
}

/** « Mes Dossiers » vient d'archiver une ligne : DossIzy et VérifIzy suivent (sans erreur bloquante : la ligne est archivée) */
export async function suivreArchivageMesDossiers(dossierId: string, monId: string): Promise<void> {
  await archiverDansDossizy(dossierId, null, true).catch(() => 0);
  await archiverVerifications(monId, dossierId, null, true).catch(() => 0);
  annoncer({ type: "archive", source: "mesdossiers", dossierId, chemin: null, archive: true });
}

/** Copie les règles VALIDÉES de VérifIzy dans un fichier local lu par l'IA de DossIzy avant toute FAB : une seule source de
 *  vérité (les règles que Jordan valide dans VérifIzy), plus de recette qui s'en écarte. Renvoie le nombre de règles copiées. */
export async function exporterReglesVerifizy(): Promise<number> {
  const { data, error } = await supabase.from("verif_regles").select("categorie, titre, texte").eq("statut", "validee").order("categorie").order("titre");
  if (error) throw new Error(error.message);
  const regles = (data ?? []) as Array<{ categorie: string; titre: string; texte: string }>;
  if (!regles.length) return 0;   // pas de droit de lecture ou base vide : on garde la copie précédente
  const texte = [
    "# Règles VérifIzy validées par Jordan",
    "",
    `Copie faite par GraphiDesk le ${new Date().toLocaleString("fr-FR")} (table verif_regles, statut « validée »).`,
    "Ces règles FONT FOI pour les fichiers de FAB : une recette du skill qui les contredit est fausse — suis la règle et signale l'écart à Jordan.",
    "",
    ...regles.map((r) => `- [${r.categorie}] **${r.titre}** : ${r.texte.replace(/\s*\n\s*/g, " ")}`),
    "",
  ].join("\n");
  await invoke("atelier_regles_verifizy", { texte });
  return regles.length;
}

interface SessionDossizy { id: string; archive: boolean; demande: { dossier: { id?: string | null; chemin: string } } }

/** Archive (ou ressort) les dossiers DossIzy liés ; renvoie combien ont changé (0 hors de la Bêta : DossIzy n'y est pas) */
export async function archiverDansDossizy(dossierId: string | null, chemin: string | null, archive: boolean): Promise<number> {
  let sessions: SessionDossizy[] = [];
  try { sessions = await invoke<SessionDossizy[]>("atelier_lister"); } catch { return 0; }
  const liees = sessions.filter((s) => s.archive !== archive
    && ((dossierId && s.demande.dossier.id === dossierId) || memeChemin(s.demande.dossier.chemin, chemin)));
  for (const s of liees) await invoke("atelier_archiver", { id: s.id, archive });
  return liees.length;
}
