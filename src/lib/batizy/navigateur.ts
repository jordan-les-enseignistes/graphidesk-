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
