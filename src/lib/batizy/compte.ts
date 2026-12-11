/**
 * DossIzy — compte Claude du graphiste, sur le profil RÉSERVÉ à DossIzy (lot 3). Voir src-tauri/src/atelier_compte.rs.
 */
import { invoke } from "@tauri-apps/api/core";

export interface EtatCompte {
  claude_present: boolean; connecte: boolean; version?: string;
  compte?: string | null; methode?: string | null; echeance?: string | null; profil?: string;
  /** connexion d'un an (jeton officiel chiffré par Windows) */
  jeton?: { cree: string; expire: string } | null;
}

export const etatCompte = () => invoke<EtatCompte>("atelier_compte_etat");
export const connecterCompte = () => invoke<void>("atelier_compte_connecter");
export const deconnecterCompte = () => invoke<EtatCompte>("atelier_compte_deconnecter");

/** Ouvre la connexion puis attend qu'elle aboutisse (au plus 5 min) ; renvoie l'état final */
export async function connecterEtAttendre(arret: () => boolean): Promise<EtatCompte> {
  await connecterCompte();
  const fin = Date.now() + 5 * 60_000;
  while (Date.now() < fin && !arret()) {
    await new Promise((r) => setTimeout(r, 3000));
    const e = await etatCompte().catch(() => null);
    if (e?.connecte) return e;
  }
  return etatCompte();
}

export const ouvrirCreationJeton = () => invoke<void>("atelier_compte_jeton_ouvrir");
export const enregistrerJeton = (jeton: string) => invoke<EtatCompte>("atelier_compte_jeton_enregistrer", { jeton });
