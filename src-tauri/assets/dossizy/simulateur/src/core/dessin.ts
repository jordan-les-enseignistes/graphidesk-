// ============================================================
// Le « Dessin » : modèle commun à toutes les entrées
// ============================================================
// Un logo SVG, un PDF, un texte tapé ou une image aboutissent tous à la même
// chose : une liste de PIÈCES (régions pleines + couleur ou motif), dans
// l'ordre du fichier. Tout le reste du moteur ne connaît que ce modèle.
//
// Repère : y vers le haut, dessin centré sur l'origine, unités du fichier.
// La mise à l'échelle réelle se fait dans les recettes de produit, à partir
// de `hauteurRef` (hauteur de lettre pour un texte, hauteur totale sinon).
import { type Boite, type Region, aire, boiteDe, transformer, unirBoites } from './geometrie/polygones';

/** Image posée sur une pièce (dégradé, visuel imprimé) : elle couvre exactement `boite` */
export interface Motif {
  image: HTMLCanvasElement | HTMLImageElement;
  boite: Boite;
}

export interface Piece {
  /** rang dans le fichier : l'ordre d'empilement est conservé */
  rang: number;
  regions: Region[];
  /** couleur « #rrggbb » (couleur moyenne si la pièce porte un motif) */
  couleur: string;
  motif?: Motif;
  aire: number;
  boite: Boite;
}

export interface Dessin {
  nom: string;
  pieces: Piece[];
  boite: Boite;
  /** hauteur qui correspond au réglage « Hauteur de lettre / de l'enseigne » */
  hauteurRef: number;
  /** vrai si hauteurRef est une hauteur de capitale (texte), faux si c'est la hauteur totale */
  estTexte: boolean;
  /** image dont le fond a été reconnu à sa couleur (le client peut choisir de garder les zones fermées) */
  fondParCouleur?: boolean;
  /** remarques à montrer au client (« dégradé simplifié », « fichier lu comme une image »…) */
  remarques: string[];
  /** PDF / AI : nombre de pages (plans de travail) du fichier */
  pages?: number;
  /** PDF / AI : page lue */
  page?: number;
}

export interface PieceBrute {
  regions: Region[];
  couleur: string;
  motif?: Motif;
}

export function creerDessin(nom: string, brut: PieceBrute[], hauteurRef?: number, estTexte = false, remarques: string[] = []): Dessin {
  const utiles = brut.filter((b) => b.regions.length > 0);
  if (utiles.length === 0) throw new Error('Aucune forme pleine trouvée dans ce fichier.');
  let boite = boiteDe(utiles[0].regions);
  for (const b of utiles) boite = unirBoites(boite, boiteDe(b.regions));
  const cx = (boite.minX + boite.maxX) / 2;
  const cy = (boite.minY + boite.maxY) / 2;
  const pieces: Piece[] = utiles.map((b, rang) => {
    const regions = transformer(b.regions, 1, -cx, -cy);
    const motif = b.motif
      ? { image: b.motif.image, boite: { minX: b.motif.boite.minX - cx, minY: b.motif.boite.minY - cy, maxX: b.motif.boite.maxX - cx, maxY: b.motif.boite.maxY - cy } }
      : undefined;
    return { rang, regions, couleur: b.couleur, motif, aire: aire(regions), boite: boiteDe(regions) };
  });
  const centree: Boite = { minX: boite.minX - cx, minY: boite.minY - cy, maxX: boite.maxX - cx, maxY: boite.maxY - cy };
  return { nom, pieces, boite: centree, hauteurRef: hauteurRef ?? centree.maxY - centree.minY, estTexte, remarques };
}

export const largeur = (d: Dessin) => d.boite.maxX - d.boite.minX;
export const hauteur = (d: Dessin) => d.boite.maxY - d.boite.minY;

/** Clarté perçue d'une couleur « #rrggbb », de 0 (noir) à 1 (blanc) */
export function clarte(couleur: string): number {
  const v = (i: number) => {
    const c = parseInt(couleur.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * v(1) + 0.7152 * v(3) + 0.0722 * v(5);
}
