/**
 * DossIzy — consignes COMMUNES à toute l'équipe (Jordan, 11/12/2026 : « rien dans mon profil, des règles communes à tous »).
 *
 * - Source de vérité : table `dossizy_consignes` (méthode, recettes de FAB, scripts, images d'exemple). GraphiDesk en garde
 *   une copie sur le poste (`<racine>\_consignes\`), lue par l'IA ; mise à jour seulement quand la base a changé (empreinte).
 * - Règles apprises : l'IA les dépose dans `<racine>\_propositions\` SANS bloquer le dossier ; GraphiDesk les envoie en base
 *   (batizy_regles, statut « proposee ») et Jordan les valide dans Réglages : la règle validée s'ajoute au fichier visé.
 */
import { invoke } from "@tauri-apps/api/core";
import { supabase, supabaseAnonKey, supabaseUrl } from "@/lib/supabase";

export interface FichierConsigne { chemin: string; contenu: string }

/** Origine des règles proposées par l'IA de DossIzy : « DossIzy | <fichier visé> | <dossier> » (les autres règles de
 *  batizy_regles viennent du premier prototype et ne sont pas mêlées aux consignes) */
export const PREFIXE_ORIGINE = "DossIzy | ";

export interface PropositionBase {
  id: string; texte: string; niveau: string; franchise: string | null; origine: string | null;
  statut: string; auteur: string | null; created_at: string;
}

export function lireOrigine(origine: string | null): { fichier: string; dossier: string } {
  const [, fichier = "", dossier = ""] = (origine ?? "").split(" | ");
  return { fichier: fichier.trim(), dossier: dossier.trim() };
}

/** Empreinte de la base : chemins + dates de mise à jour (le contenu n'est téléchargé que s'il a changé) */
async function empreinteBase(): Promise<{ empreinte: string; nombre: number }> {
  const { data, error } = await supabase.from("dossizy_consignes").select("chemin, maj_le").order("chemin");
  if (error) throw new Error(error.message);
  const lignes = (data ?? []) as Array<{ chemin: string; maj_le: string }>;
  return { empreinte: lignes.map((l) => `${l.chemin}@${l.maj_le}`).join("\n"), nombre: lignes.length };
}

/** Met la copie locale à jour si la base a changé. Base vide ou injoignable : la copie précédente est gardée. */
export async function synchroniserConsignes(): Promise<{ maj: boolean; nombre: number }> {
  const { empreinte, nombre } = await empreinteBase();
  if (!nombre) return { maj: false, nombre: 0 };
  const locale = await invoke<string>("atelier_consignes_empreinte");
  if (locale === empreinte) return { maj: false, nombre };
  const { data, error } = await supabase.from("dossizy_consignes").select("chemin, contenu").order("chemin");
  if (error) throw new Error(error.message);
  const fichiers = (data ?? []) as FichierConsigne[];
  await invoke<number>("atelier_consignes_ecrire", { fichiers, empreinte });
  return { maj: true, nombre: fichiers.length };
}

/** Coordonnées de clients retirées des fichiers d'exemple avant de les rendre lisibles par toute l'équipe */
export function anonymiser(f: FichierConsigne): FichierConsigne {
  if (f.contenu.startsWith("base64:")) return f;
  const contenu = f.contenu
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.(?:fr|com|net|org|eu|io)\b/g, "contact@exemple.fr")
    .replace(/(?<![\d.])(?:\+33\s?|0)[1-9](?:[ .-]?\d{2}){4}(?![\d.])/g, "06 00 00 00 00");
  return { ...f, contenu };
}

/** Import initial (Jordan seulement, base vide) : les consignes du profil Claude de CE poste deviennent les consignes communes */
export async function importerConsignesDuPoste(): Promise<number> {
  const { nombre } = await empreinteBase();
  if (nombre) throw new Error("Les consignes communes existent déjà : rien n'est remplacé.");
  const fichiers = (await invoke<FichierConsigne[]>("atelier_consignes_du_poste")).map(anonymiser);
  for (let i = 0; i < fichiers.length; i += 8) {
    const { error } = await supabase.from("dossizy_consignes").insert(fichiers.slice(i, i + 8));
    if (error) throw new Error(`Import interrompu (${i}/${fichiers.length}) : ${error.message}`);
  }
  await synchroniserConsignes();
  return fichiers.length;
}

interface PropositionLocale {
  nom: string;
  contenu: { texte?: string; fichier?: string; franchise?: string | null; dossier?: string; session?: string; t?: string };
}

/** Envoie en base les règles proposées par l'IA sur ce poste (« en attente de Jordan ») ; renvoie combien sont parties */
export async function envoyerPropositions(): Promise<number> {
  const locales = await invoke<PropositionLocale[]>("atelier_propositions_lire");
  let envoyees = 0;
  for (const p of locales) {
    const texte = (p.contenu.texte ?? "").trim();
    if (!texte) { await invoke("atelier_proposition_envoyee", { nom: p.nom }); continue; }
    const franchise = (p.contenu.franchise ?? "").trim() || null;
    const { error } = await supabase.from("batizy_regles").insert({
      texte, niveau: franchise ? "franchise" : "generale", franchise, statut: "proposee",
      origine: `${PREFIXE_ORIGINE}${(p.contenu.fichier ?? "").trim() || "SKILL.md"} | ${(p.contenu.dossier ?? "").trim()}`,
    });
    if (error) break;   // hors ligne : on réessaiera au prochain passage, rien n'est perdu
    await invoke("atelier_proposition_envoyee", { nom: p.nom });
    envoyees++;
  }
  return envoyees;
}

/** Propositions que leur graphiste a classées « Pour tout le monde » : en attente de Jordan */
export async function propositionsEnAttente(): Promise<PropositionBase[]> {
  const { data, error } = await supabase.from("batizy_regles").select("*")
    .eq("statut", "proposee").eq("partagee", true).like("origine", `${PREFIXE_ORIGINE}%`).order("created_at");
  if (error) throw new Error(error.message);
  return (data ?? []) as PropositionBase[];
}

/** Fichiers de consignes texte (cibles possibles d'une règle) et état de la base */
export async function etatConsignes(): Promise<{ fichiers: Array<{ chemin: string; maj_le: string }>; locale: string }> {
  const { data, error } = await supabase.from("dossizy_consignes").select("chemin, maj_le").order("chemin");
  if (error) throw new Error(error.message);
  const locale = await invoke<string>("atelier_consignes_empreinte").catch(() => "");
  return { fichiers: (data ?? []) as Array<{ chemin: string; maj_le: string }>, locale };
}

/** Contenu des fichiers de consignes texte (pour les rubriques et la recherche de doublons ; administrateur) */
export async function contenusConsignes(): Promise<Array<{ chemin: string; contenu: string }>> {
  const { data, error } = await supabase.from("dossizy_consignes").select("chemin, contenu").like("chemin", "%.md").order("chemin");
  if (error) throw new Error(error.message);
  return (data ?? []) as Array<{ chemin: string; contenu: string }>;
}

/** Valide une règle et la range à la fin de la rubrique `rubrique` (titre exact « ## … » ; créée si absente) */
export async function validerProposition(id: string, chemin: string, texte: string, rubrique: string): Promise<void> {
  const { error } = await supabase.rpc("dossizy_valider_regle" as never, { p_id: id, p_chemin: chemin, p_texte: texte, p_rubrique: rubrique } as never);
  if (error) throw new Error(error.message);
  await synchroniserConsignes();
}

export async function refuserProposition(id: string): Promise<void> {
  const { error } = await supabase.from("batizy_regles").update({ statut: "refusee", validee_le: null }).eq("id", id);
  if (error) throw new Error(error.message);
}

// ------------------------------------------------------------------ règles du graphiste (Jordan, 11/12/2026)
// Une règle apprise par l'IA est d'abord classée par SON graphiste : « Juste pour moi » (sa préférence, appliquée tout de suite à
// ses dossiers, sans validation), « Pour tout le monde » (partagée → Jordan la valide pour toute l'équipe) ou « Ignorer ».

async function moi(): Promise<string | null> {
  const { data } = await supabase.auth.getUser();
  return data.user?.id ?? null;
}

/** Règles apprises sur MES dossiers, pas encore classées */
export async function mesReglesAClasser(): Promise<PropositionBase[]> {
  const id = await moi();
  if (!id) return [];
  const { data, error } = await supabase.from("batizy_regles").select("*").eq("auteur", id).eq("statut", "proposee")
    .eq("partagee", false).like("origine", `${PREFIXE_ORIGINE}%`).order("created_at");
  if (error) throw new Error(error.message);
  return (data ?? []) as PropositionBase[];
}

export async function classerRegle(id: string, choix: "moi" | "tous" | "ignorer", texte?: string): Promise<void> {
  const maj = choix === "moi" ? { niveau: "perso", statut: "validee", partagee: false, validee_le: new Date().toISOString() }
    : choix === "tous" ? { partagee: true } : { statut: "refusee" };
  const { error } = await supabase.from("batizy_regles").update(texte?.trim() ? { ...maj, texte: texte.trim() } : maj).eq("id", id);
  if (error) throw new Error(error.message);
  if (choix === "moi") await exporterPreferences();
}

/** Mes préférences (règles « juste pour moi ») */
export async function mesPreferences(): Promise<PropositionBase[]> {
  const id = await moi();
  if (!id) return [];
  const { data, error } = await supabase.from("batizy_regles").select("*").eq("auteur", id).eq("niveau", "perso")
    .eq("statut", "validee").like("origine", `${PREFIXE_ORIGINE}%`).order("created_at");
  if (error) throw new Error(error.message);
  return (data ?? []) as PropositionBase[];
}

export async function ajouterPreference(texte: string): Promise<void> {
  const { error } = await supabase.from("batizy_regles").insert({
    texte: texte.trim(), niveau: "perso", statut: "validee", partagee: false, validee_le: new Date().toISOString(),
    origine: `${PREFIXE_ORIGINE}préférence | saisie dans Réglages`,
  });
  if (error) throw new Error(error.message);
  await exporterPreferences();
}

export async function supprimerPreference(id: string): Promise<void> {
  const { error } = await supabase.from("batizy_regles").delete().eq("id", id);
  if (error) throw new Error(error.message);
  await exporterPreferences();
}

/** Copie locale de mes préférences, lue par l'IA (en complément des consignes de l'équipe) */
export async function exporterPreferences(): Promise<number> {
  const prefs = await mesPreferences();
  const texte = prefs.length ? [
    "# Mes préférences (habitudes personnelles du graphiste de ce poste)",
    "",
    "À appliquer sur MES dossiers, en complément des consignes de l'équipe. En cas de contradiction, la consigne de l'équipe l'emporte.",
    "",
    ...prefs.map((p) => `- ${p.texte.replace(/\s*\n\s*/g, " ")}`),
    "",
  ].join("\n") : "";
  await invoke("atelier_preferences_ecrire", { texte });
  return prefs.length;
}

/** Pastille du bouton Réglages : mes règles à classer (+ celles à valider pour Jordan) */
export async function compteAClasser(admin: boolean): Promise<number> {
  const [a, b] = await Promise.all([mesReglesAClasser().catch(() => []), admin ? propositionsEnAttente().catch(() => []) : Promise.resolve([])]);
  return a.length + b.length;
}

/** Laissez-passer du relais Street View : la session du compte connecté (1 h, renouvelée chaque minute) — l'IA s'en sert
 *  sans que le graphiste ait rien à faire ; la clé Google reste sur le serveur */
export async function ecrireLaissezPasser(): Promise<void> {
  const { data } = await supabase.auth.getSession();
  const s = data.session;
  if (!s) return;
  await invoke("atelier_session_ecrire", { contenu: { url: supabaseUrl, anon: supabaseAnonKey, jeton: s.access_token, expire: s.expires_at ?? 0 } });
}
