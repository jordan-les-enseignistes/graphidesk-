import type { Demande, EtapeSession, Session } from "./atelier";

/** Dossier qui contient un fichier */
export const dossierDe = (chemin: string) => chemin.replace(/[\\/][^\\/]*$/, "");
const surServeur = (chemin: string) => /^z:[\\/]/i.test(chemin);
const dates = (e: EtapeSession) => e.fichiers.map((f) => Date.parse(f.t ?? "")).filter((n) => !Number.isNaN(n));
const dansDossier = (fichier: string, dossier: string) => !!dossier && fichier.toLowerCase().startsWith(dossier.replace(/[\\/]+$/, "").toLowerCase() + "\\");

/** « Consulter le dossier » d'un livrable (Jordan, 30/12/2026) : le dossier client sur le serveur quand CETTE version y est rangée,
 *  sinon le dossier de travail. Après une correction, la nouvelle version n'est que dans le dossier de travail jusqu'au prochain
 *  rangement : ouvrir le serveur montrerait l'ancien BAT. `archive` : dossier terminé, ses fichiers de travail sont supprimés. */
export function dossierLivrable(etape: EtapeSession, session: Session | null | undefined, demande: Demande, archive = false): { chemin: string; serveur: boolean } | null {
  if (!etape.fichiers.length) return null;
  const travail = dossierDe(etape.fichiers[0].chemin);
  if (surServeur(travail)) return { chemin: travail, serveur: true };
  const provisoire = { chemin: travail, serveur: false };
  // livrable figé par une refabrication (« bat@0 ») : le rangement de SON cycle
  const fige = etape.id.match(/@(\d+)$/), cycle = fige ? Number(fige[1]) : (session?.historique?.length ?? 0);
  const rangement = (fige ? session?.historique?.[cycle]?.etapes : session?.etapes)?.find((e) => e.id === "rangement");
  if (etape.statut !== "valide" || rangement?.statut !== "valide") return provisoire;
  const range = dates(rangement), fait = dates(etape);
  if (!archive && (!range.length || !fait.length || Math.max(...fait) > Math.max(...range))) return provisoire;
  const ranges = rangement.fichiers.map((f) => f.chemin).filter(surServeur);
  if (!ranges.length) return provisoire;
  // dossier client (ou REFAB_CO… pour la refabrication en cours) ; changé depuis le rangement : là où les fichiers sont vraiment
  const voulu = [cycle > 0 && !fige ? demande.refab?.chemin : "", demande.dossier.chemin].find((d) => d && ranges.some((r) => dansDossier(r, d)));
  return { chemin: voulu || dossierDe(ranges[0]), serveur: true };
}
