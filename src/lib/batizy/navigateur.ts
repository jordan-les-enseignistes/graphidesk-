/**
 * DossIzy — navigateur dédié : comptes de navigateur du graphiste (un compte = ses connexions à un site). Voir
 * src-tauri/src/atelier_navigateur.rs et tools/batizy-mcp/navigateur-moteur.mjs.
 */
import { invoke } from "@tauri-apps/api/core";

export interface CompteNavigateur {
  id: string; nom: string; modele: string; depart: string; sites: string[]; note?: string;
  cree: string; ouvert: string | null; fenetre_ouverte?: boolean;
}
export interface ModeleNavigateur { modele: string; nom: string; depart: string; sites: string[] }

const nav = <T,>(action: string, arg?: unknown) =>
  invoke<T>("atelier_navigateur", { action, arg: arg === undefined ? null : typeof arg === "string" ? arg : JSON.stringify(arg) });

/** Comptes + état « ouvert » (fenêtre Chrome OU vue intégrée à GraphiDesk) */
export async function listerComptes() {
  const r = await nav<{ dossier: string; comptes: CompteNavigateur[] }>("lister");
  const vues = await invoke<Array<{ compte: string }>>("atelier_navigateur_vues").catch(() => []);
  return { ...r, comptes: r.comptes.map((c) => ({ ...c, fenetre_ouverte: c.fenetre_ouverte || vues.some((v) => v.compte === c.id) })) };
}
export const modelesComptes = () => nav<{ modeles: ModeleNavigateur[] }>("modeles");
export const ajouterCompte = (c: { nom: string; modele: string; depart: string; sites: string[]; note?: string }) => nav<CompteNavigateur>("ajouter", c);
export const modifierCompte = (c: { id: string; nom?: string; depart?: string; sites?: string[]; note?: string }) => nav<CompteNavigateur>("modifier", c);
export const supprimerCompte = (id: string) => nav<{ supprime: string; profil_efface: boolean }>("supprimer", id);
export const ouvrirCompte = (id: string) => nav<{ ouvert: boolean; lance: boolean }>("ouvrir", id);
export const fermerCompte = (id: string) => nav<{ ferme: boolean }>("fermer", id);

/** « pixartprinting.fr, www.x.com » → ["pixartprinting.fr", "www.x.com"] (le moteur les nettoie) */
export const lireSites = (s: string) => s.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);

// ------------------------------------------------------------------ FreshProcess lu par GraphiDesk (Jordan, 16/12/2026)
/** Une de MES tâches FreshProcess (page Tâches, bloc à mon nom) */
export interface TacheFp { ref: string; client: string; projet: string; tache: string; titre: string; statut: string; dates: string }
export interface ReponseFp { erreur_compte?: string; connexion?: boolean; compte?: string }
export const fpTaches = () => nav<ReponseFp & { moi?: string; trouve?: boolean; groupes?: string[]; taches?: TacheFp[] }>("fp_taches");
export interface CollecteFp { tache: string; notes: string; fichiers: Array<{ nom: string; base64: string }>; erreur?: string }
export const fpProjet = (ref: string) => nav<ReponseFp & { ref?: string; entete?: string; bon?: string; collecte?: CollecteFp; taches?: Array<{ nom: string; statut: string; dates: string }> }>("fp_projet", ref);
/** Pièces jointes de la première tâche (« Collecte d'informations ») en fichiers, jointes au dossier comme des pièces déposées */
export function piecesCollecteFp(c?: CollecteFp): File[] {
  return (c?.fichiers ?? []).map((f) => {
    const bin = atob(f.base64); const o = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) o[i] = bin.charCodeAt(i);
    const ext = f.nom.split(".").pop()?.toLowerCase() ?? "";
    const type = ext === "pdf" ? "application/pdf" : /^(jpe?g)$/.test(ext) ? "image/jpeg" : ext === "png" ? "image/png" : "";
    return new File([o], f.nom, type ? { type } : undefined);
  });
}
/** Fiche du projet en texte : jointe au nouveau dossier comme une pièce (lue par l'analyse, puis par DossIzy) */
export function ficheProjetFp(t: TacheFp, p: { entete?: string; bon?: string; collecte?: CollecteFp; taches?: Array<{ nom: string; statut: string; dates: string }> }): File {
  const lignes = [
    `Projet FreshProcess ${t.ref} — lu dans FreshProcess par GraphiDesk le ${new Date().toLocaleString("fr-FR")}`,
    `Référence de commande : ${t.ref}`,
    `Client : ${t.client}`,
    `Projet : ${t.projet}`,
    `Tâche qui m'est attribuée : ${t.tache} (${t.statut}${t.dates ? ", " + t.dates : ""})`,
    p.entete ? `En-tête du projet : ${p.entete}` : "",
    "",
    "Tâches du projet (statut) :",
    ...(p.taches ?? []).map((x) => `- ${x.nom} : ${x.statut}${x.dates ? " (" + x.dates + ")" : ""}`),
    "",
    ...(p.collecte?.notes ? [`Collecte d'informations — notes du commercial (tâche « ${p.collecte.tache} ») :`, p.collecte.notes, ""] : []),
    ...(p.collecte?.fichiers?.length ? [`Pièces jointes de cette tâche (jointes au dossier) : ${p.collecte.fichiers.map((f) => f.nom).join(", ")}`, ""] : []),
    ...(p.bon ? ["Bon de projet (note publique du commercial, produits du devis, adresse de livraison) :", p.bon, ""] : []),
    "Les notes, pièces jointes et mails du projet sont dans FreshProcess : DossIzy les lit avec le navigateur (compte FreshProcess du graphiste).",
  ].filter((l, i, a) => l !== "" || a[i - 1] !== "");
  return new File([lignes.join("\n")], `FreshProcess_${t.ref}.txt`, { type: "text/plain" });
}
