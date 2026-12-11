// Ce qu'une recette de produit rend au moteur. Tout est en millimètres :
// le mur est le plan z = 0, l'enseigne s'en éloigne vers +z, centrée en x/y.
import * as THREE from 'three';
import type { Boite, Region } from '../geometrie/polygones';
import type { Emission } from '../scene/eblouissement';

/** Lumière envoyée vers un plan (le mur, ou une face de l'enseigne) */
export interface SourceLumiere {
  regions: Region[];
  couleur: string;
  /** luminance de la source (1 = blanc de l'écran) */
  puissance: number;
  /** distance entre la source et le plan qui la reçoit */
  distanceMm: number;
}

export interface Occulteur {
  regions: Region[];
  distanceMm: number;
}

/** Une face de l'enseigne qui reçoit elle-même de la lumière (ex. tôle d'un caisson ajouré relief) */
export interface Recepteur {
  /** matériaux éclairés par ces sources (tôle + adhésifs posés dessus) */
  materiaux: THREE.MeshStandardMaterial[];
  boite: Boite;
  sources: SourceLumiere[];
}

/**
 * Projecteur réel (spot, rampe) : une source orientée, posée dans le repère de
 * l'enseigne (mm). Le moteur en fait une vraie lumière : elle éclaire le mur et
 * l'enseigne, décroît avec la distance et porte des ombres.
 */
export interface Projecteur {
  position: [number, number, number];
  cible: [number, number, number];
  couleur: string;
  /** intensité de la source, en unités du moteur (calculée pour l'éclairement voulu sur le mur) */
  candela: number;
  /** demi-angle du faisceau, en radians */
  angle: number;
  /** part du faisceau en dégradé (0 = bord net, 1 = tout en douceur) */
  penombre: number;
  ombre: boolean;
  /**
   * Coupe-flux : rien n'est éclairé au-dessus de cette hauteur du faisceau
   * (-1 = bas du cône, 0 = son axe, 1 = haut). Une rampe a un capot : elle
   * n'éclaire pas le mur au-dessus d'elle.
   */
  coupeHaut?: number;
}

export interface Enseigne {
  groupe: THREE.Group;
  /** emprise sur le mur */
  boite: Boite;
  profondeurMm: number;
  lumieresMur: SourceLumiere[];
  occulteursMur: Occulteur[];
  recepteurs: Recepteur[];
  /** éclairage extérieur (rampe, spots) */
  projecteurs: Projecteur[];
  jetables: { dispose(): void }[];
  /** informations pour le récapitulatif (nombre d'entretoises…) */
  infos: Record<string, number | string>;
}

export function marquerEmission(maille: THREE.Mesh, emission: Emission | (Emission | null)[]): void {
  maille.userData.emission = emission;
}
