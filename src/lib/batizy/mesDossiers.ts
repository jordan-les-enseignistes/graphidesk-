/**
 * BATizy Atelier ↔ « Mes Dossiers » (table Supabase `dossiers`, vue par toute l'équipe).
 * L'IA PROPOSE (outil MCP batizy_maj_dossier → ligne « maj_dossier » du journal) ; l'interface ÉCRIT, avec la session de l'utilisateur :
 *   - commentaire : ajouté automatiquement (format de BatCell : « [jj/mm/aaaa] … ») ;
 *   - statut, BAT envoyé : sur clic (carte Appliquer / Ignorer).
 * Garde-fou (choix de Jordan, 25/11/2026) : n'écrire QUE sur un dossier dont l'utilisateur est le graphiste.
 */
import { supabase } from "@/lib/supabase";
import { lireSession, suiviLire, suiviNoter } from "@/lib/batizy/atelier";

export interface DossierLie { id: string; nom: string; statut: string; graphiste_id: string | null; is_archived: boolean }

const aujourdHui = () => new Date().toLocaleDateString("fr-FR");

export async function lireDossier(id: string): Promise<DossierLie | null> {
  const { data, error } = await supabase.from("dossiers").select("id, nom, statut, graphiste_id, is_archived").eq("id", id).maybeSingle();
  if (error) throw error;
  return (data as DossierLie | null) ?? null;
}

/** Refuse d'écrire sur un dossier qui n'est pas celui de l'utilisateur */
async function verifierMien(id: string, moi: string): Promise<DossierLie> {
  const d = await lireDossier(id);
  if (!d) throw new Error("Dossier introuvable dans Mes Dossiers");
  if (d.graphiste_id !== moi) throw new Error(`« ${d.nom} » n'est pas un de tes dossiers : l'IA n'y écrit pas`);
  return d;
}

/** Ajoute une ligne aux commentaires (relus en base juste avant, pour ne rien écraser) */
export async function ajouterCommentaire(id: string, moi: string, texte: string) {
  await verifierMien(id, moi);
  const { data, error } = await supabase.from("dossiers").select("commentaires").eq("id", id).single();
  if (error) throw error;
  const ligne = `[${aujourdHui()}] ${texte.trim()}`;
  const existants = (data?.commentaires as string | null) ?? "";
  const { error: e2 } = await supabase.from("dossiers").update({ commentaires: existants ? `${existants}\n${ligne}` : ligne, updated_by: moi }).eq("id", id);
  if (e2) throw e2;
}

export async function changerStatut(id: string, moi: string, statut: string) {
  await verifierMien(id, moi);
  const { error } = await supabase.from("dossiers").update({ statut, updated_by: moi }).eq("id", id);
  if (error) throw error;
}

/** Un BAT part au client : il est compté (dossier_bats) et noté « BAT Vn envoyé » comme le bouton de Mes Dossiers */
export async function batEnvoye(id: string, moi: string) {
  await verifierMien(id, moi);
  const { count, error } = await supabase.from("dossier_bats").select("id", { count: "exact", head: true }).eq("dossier_id", id);
  if (error) throw error;
  const { error: e2 } = await supabase.from("dossier_bats").insert({ dossier_id: id, date_envoi: new Date().toISOString(), created_by: moi });
  if (e2) throw e2;
  await ajouterCommentaire(id, moi, `BAT V${(count ?? 0) + 1} envoyé`);
}

export async function renommerDossier(id: string, moi: string, nom: string) {
  await verifierMien(id, moi);
  const { error } = await supabase.from("dossiers").update({ nom, updated_by: moi }).eq("id", id);
  if (error) throw error;
}

/** Crée le dossier dans Mes Dossiers (graphiste = l'utilisateur), statut « En cours » */
export async function creerDossier(nom: string, moi: string): Promise<string> {
  const { data, error } = await supabase.from("dossiers")
    .insert({ nom, statut: "En cours", graphiste_id: moi, created_by: moi, updated_by: moi })
    .select("id").single();
  if (error) throw error;
  return (data as { id: string }).id;
}

const STATUTS_ACTIFS = ["! Urgent !", "A faire", "En cours"];

/**
 * Message FreshProcess validé = le BAT est parti au client (Jordan, 26/11/2026) : au passage en « Attente retour client »
 * (et à l'archivage), les propositions de l'IA restées en suspens (BAT envoyé, statut) sont appliquées, et le dossier lié
 * quitte « En cours » pour « Attente R. » (« Mairie » si c'est le BAT mairie qui est parti). Rien si le dossier n'a pas de message validé, n'est pas lié, ou n'est pas le mien.
 * Renvoie le nouveau statut (ou null si rien n'a changé).
 */
export async function envoiAvantArchive(id: string, moi: string | null): Promise<string | null> {
  if (!moi) return null;
  const e = await lireSession(id);
  const did = e.demande.dossier.id, mails = e.session?.etapes.find((x) => x.id === "mails");
  if (!did || !mails?.active || mails.statut !== "valide") return null;
  const d = await lireDossier(did);
  if (!d || d.graphiste_id !== moi || d.is_archived) return null;
  const suivi = await suiviLire(id);
  const enSuspens = (e.session?.journal ?? []).filter((j) => j.type === "maj_dossier" && (j.statut || j.bat_envoye) && !suivi[`${j.t}|proposition`]);
  if (enSuspens.some((j) => j.bat_envoye)) await batEnvoye(did, moi);
  let statut = [...enSuspens].reverse().find((j) => j.statut)?.statut ?? null;
  // BAT mairie parti : le dossier attend la MAIRIE, pas le client → « Mairie » plutôt que « Attente R. » (Jordan, 07/12/2026)
  const mairie = !!e.envoi_mairie;
  if (!statut || STATUTS_ACTIFS.includes(statut) || (mairie && statut === "Attente R.")) {
    const modifiable = STATUTS_ACTIFS.includes(d.statut) || (mairie && d.statut === "Attente R.");
    statut = modifiable ? (mairie ? "Mairie" : "Attente R.") : null;
  }
  if (statut && statut !== d.statut) await changerStatut(did, moi, statut);
  for (const j of enSuspens) await suiviNoter(id, `${j.t}|proposition`, "applique");
  return statut && statut !== d.statut ? statut : null;
}

/** Mes dossiers en cours (pour lier un dossier de l'Atelier) */
export async function mesDossiers(moi: string): Promise<DossierLie[]> {
  const { data, error } = await supabase.from("dossiers").select("id, nom, statut, graphiste_id, is_archived")
    .eq("graphiste_id", moi).eq("is_archived", false).order("date_creation", { ascending: false });
  if (error) throw error;
  return (data as DossierLie[]) ?? [];
}

/** Le dossier de « Mes Dossiers » qui ressemble le plus au dossier client (nom du dossier serveur, ville, n° de CO) */
export function meilleurCandidat(liste: DossierLie[], chemin: string): DossierLie | null {
  const norm = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
  const morceaux = norm(chemin).split(/[\\/]/).filter((m) => m.length > 2 && !/^[A-Z]:$/.test(m));
  const co = /CO\d{4}-\d{3,6}/.exec(norm(chemin))?.[0];
  let best: { d: DossierLie; score: number } | null = null;
  for (const d of liste) {
    const n = norm(d.nom);
    const score = (co && n.includes(co) ? 10 : 0) + morceaux.filter((m) => n.includes(m)).length * 2 + (morceaux.length && n.includes(morceaux[morceaux.length - 1]) ? 3 : 0);
    if (score > 0 && (!best || score > best.score)) best = { d, score };
  }
  return best && best.score >= 3 ? best.d : null;
}
