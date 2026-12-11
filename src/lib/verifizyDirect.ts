/**
 * VérifIzy piloté depuis DossIzy (Alpha seulement, voir lib/alpha) — Jordan, 30/11/2026 : « que tout se passe directement
 * dans DossIzy ».
 *
 * Le moteur de VérifIzy reste dans sa page (pages/VerifFab, toujours montée une fois ouverte). En alpha, la page :
 *  - publie ici l'état de la vérification affichée (progression, « déjà repéré », questions, rapport) ;
 *  - y inscrit ses commandes (lancer sur un dossier, répondre aux questions, choisir les fichiers).
 * DossIzy lit cet état et appelle ces commandes : il affiche les MÊMES écrans (EcranAnalyse) sans changer d'onglet.
 * Une seule vérification à la fois (un seul moteur) : si VérifIzy est occupé, le lancement est refusé avec la raison.
 */
import { create } from "zustand";
import type { Attente, Rapport } from "@/lib/verifFab/conversation";
import type { Progression } from "@/components/verifizy/EcranAnalyse";

export interface BilanVerif { erreurs: string[]; alertes: string[]; remarques: string[]; conforme: string }

export interface EtatVerifDirect {
  conversationId: string;
  dossierId: string | null;
  chemin: string | null;
  titre: string;
  occupe: boolean;
  attente: Attente | null;
  bilan: BilanVerif | null;
  progression: Progression;
  rapport: Rapport | null;
}

export type ResultatLancement =
  | { ok: true }
  | { ok: false; raison: "occupe" | "trop_gros" | "sans_devis" | "indisponible" | "erreur"; message: string };

/** Points d'une vérification partis en correction dans DossIzy : VérifIzy attend la FAB corrigée pour reprendre, avec les
 *  réponses que Jordan avait choisies (Jordan, 30/11/2026). Gardé sur ce PC (alpha : un seul poste). */
export interface AttenteDossizy { conversationId: string; sessionId: string; reponses: string[]; precision: string; depuis: string }

export interface MoteurVerif {
  lancer: (cible: { chemin: string; dossierId: string | null; nom: string; sansDevis?: boolean }) => Promise<ResultatLancement>;
  /** reprend une vérification qui attendait des réponses (celles de Jordan + le retour de DossIzy), même si elle n'est plus affichée */
  reprendre: (conversationId: string, reponses: string[], precision: string) => Promise<ResultatLancement>;
  repondre: (reponses: string[], precision: string) => void;
  cibler: (choisis: string[]) => void;
}

export const useVerifizyDirect = create<{
  /** vérification affichée par VérifIzy (null : aucune) */
  etat: EtatVerifDirect | null;
  /** commandes du moteur, inscrites par la page VérifIzy une fois montée */
  moteur: MoteurVerif | null;
  /** DossIzy demande que la page VérifIzy soit montée (cachée) pour pouvoir lancer une vérification */
  monter: boolean;
  /** vérifications en attente de la correction de DossIzy, par conversation */
  attentesDossizy: Record<string, AttenteDossizy>;
}>(() => ({ etat: null, moteur: null, monter: false, attentesDossizy: lireAttentes() }));

const CLE_ATTENTES = "dossizy_verif_attentes";
function lireAttentes(): Record<string, AttenteDossizy> {
  try { return JSON.parse(localStorage.getItem(CLE_ATTENTES) || "{}") as Record<string, AttenteDossizy>; } catch { return {}; }
}
function ecrireAttentes(m: Record<string, AttenteDossizy>) {
  try { localStorage.setItem(CLE_ATTENTES, JSON.stringify(m)); } catch { /* sans stockage : gardé jusqu'à la fermeture */ }
  useVerifizyDirect.setState({ attentesDossizy: m });
}
export function ajouterAttenteDossizy(a: AttenteDossizy) { ecrireAttentes({ ...useVerifizyDirect.getState().attentesDossizy, [a.conversationId]: a }); }
export function retirerAttenteDossizy(conversationId: string) {
  const m = { ...useVerifizyDirect.getState().attentesDossizy };
  delete m[conversationId];
  ecrireAttentes(m);
}

/** Le moteur de VérifIzy, en le faisant monter si besoin (quelques secondes au plus) */
export async function moteurVerifizy(): Promise<MoteurVerif | null> {
  const st = useVerifizyDirect.getState();
  if (st.moteur) return st.moteur;
  if (!st.monter) useVerifizyDirect.setState({ monter: true });
  return new Promise((resolve) => {
    const fin = setTimeout(() => { arret(); resolve(useVerifizyDirect.getState().moteur); }, 8000);
    const arret = useVerifizyDirect.subscribe((s) => { if (s.moteur) { clearTimeout(fin); arret(); resolve(s.moteur); } });
  });
}
