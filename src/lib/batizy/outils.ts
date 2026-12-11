/**
 * DossIzy — pack d'outils (Python et modules, Node.js, connecteur, simulateur 3D, Blender) installé par GraphiDesk dans
 * `%USERPROFILE%\DossIzy-Outils` depuis les sites officiels (empreintes vérifiées). Voir src-tauri/src/atelier_outils.rs.
 */
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

export type StatutOutil = "ok" | "absent" | "a_mettre_a_jour" | "indisponible";
export interface Outil { id: string; nom: string; version: string; installee: string | null; statut: StatutOutil; taille: string; poste: string | null;
  /** d'où vient l'outil quand il est « à jour » : le pack, le poste (version exacte de l'équipe), ou inutile ici */
  source: "pack" | "poste" | "inutile" }
export interface EtatOutils { racine: string; composants: Outil[]; complet: boolean; en_cours: boolean }
export interface Progression { id: string; etape: string; pct: number | null }

export const etatOutils = () => invoke<EtatOutils>("atelier_outils_etat");
export const installerOutils = (ids?: string[]) => invoke<{ installes: string[] }>("atelier_outils_installer", { ids: ids ?? null });
export interface ResultatTest { id: string; ok: boolean; detail: string; ms: number; image: string | null }
export const testerOutil = (id: string) => invoke<ResultatTest>("atelier_outils_tester", { id });
export const suivreInstallation = (f: (p: Progression) => void): Promise<UnlistenFn> =>
  listen<Progression>("dossizy-outils", (e) => f(e.payload));

export const LIBELLE_STATUT: Record<StatutOutil, string> = {
  ok: "À jour", absent: "Pas installé", a_mettre_a_jour: "Mise à jour disponible", indisponible: "Non livré avec cette version",
};

/** Ce qu'il manque, en une phrase (fenêtre d'alerte) */
export function resumeManques(e: EtatOutils): string {
  const manquants = e.composants.filter((c) => c.statut === "absent").map((c) => c.nom);
  const anciens = e.composants.filter((c) => c.statut === "a_mettre_a_jour").map((c) => c.nom);
  const morceaux = [];
  if (manquants.length) morceaux.push(`à installer : ${manquants.join(", ")}`);
  if (anciens.length) morceaux.push(`à mettre à jour : ${anciens.join(", ")}`);
  return morceaux.join(" ; ");
}
