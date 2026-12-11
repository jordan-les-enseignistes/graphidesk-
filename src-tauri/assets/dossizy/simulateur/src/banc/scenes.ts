// Scènes de référence du banc. Données volontairement ASYMÉTRIQUES (logo
// décentré, zone dans un coin) : une donnée symétrique ne voit pas les miroirs.
import { type Dessin, creerDessin } from '../core/dessin';
import { type Region, decaler, rectangle, soustraire, transformer } from '../core/geometrie/polygones';
import { importerSvg } from '../core/import/svg';
import { chargerPolice, texteVersDessin } from '../core/import/texte';

export const urlPolice = (id: string, graisse = 400) => `/polices/${id}/${id}-latin-${graisse}-normal.woff`;

export async function dessinTexte(texte: string, police: string, graisse: number, couleur: string): Promise<Dessin> {
  return texteVersDessin(await chargerPolice(urlPolice(police, graisse)), texte, { couleur });
}

export async function dessinSvg(url: string): Promise<Dessin> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Fichier introuvable : ${url}`);
  return importerSvg(await r.text(), url.split('/').pop() ?? 'logo');
}

function disque(cx: number, cy: number, rayon: number, n = 72): Region[] {
  const ext = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    ext.push({ x: cx + rayon * Math.cos(a), y: cy + rayon * Math.sin(a) });
  }
  return [{ ext, trous: [] }];
}

/**
 * Enseigne de caisson pour les essais : fond bleu nuit aux coins arrondis,
 * emblème (anneau + croix) décentré à gauche, nom en deux lignes, filet.
 * Rangs : 0 fond, 1 anneau, 2 croix, 3… lettres du nom, puis filet, puis sous-titre.
 */
export async function dessinCaisson(): Promise<{ dessin: Dessin; zones: number[] }> {
  const brut: { regions: Region[]; couleur: string }[] = [];
  brut.push({ regions: rectangle({ minX: 0, minY: 0, maxX: 2400, maxY: 600 }, 60), couleur: '#1f2a44' });
  const anneau = soustraire(disque(330, 310, 190), disque(330, 310, 150));
  brut.push({ regions: anneau, couleur: '#ffffff' });
  const croix = [
    ...rectangle({ minX: 290, minY: 210, maxX: 370, maxY: 410 }),
    ...rectangle({ minX: 230, minY: 270, maxX: 430, maxY: 350 }),
  ];
  brut.push({ regions: decaler(croix, 0.01), couleur: '#3fbf7a' });
  const zones = [1, 2];
  const nom = texteVersDessin(await chargerPolice(urlPolice('montserrat', 700)), 'PHARMACIE', { couleur: '#ffffff' });
  const kNom = 190 / nom.hauteurRef;
  const lNom = (nom.boite.maxX - nom.boite.minX) * kNom;
  for (const p of nom.pieces) {
    zones.push(brut.length);
    brut.push({ regions: transformer(p.regions, kNom, 640 + lNom / 2, 365), couleur: '#ffffff' });
  }
  brut.push({ regions: rectangle({ minX: 640, minY: 222, maxX: 640 + lNom, maxY: 234 }), couleur: '#3fbf7a' });
  const sous = texteVersDessin(await chargerPolice(urlPolice('montserrat', 400)), 'du Marché', { couleur: '#c9d2e6' });
  const kSous = 82 / sous.hauteurRef;
  const lSous = (sous.boite.maxX - sous.boite.minX) * kSous;
  for (const p of sous.pieces) brut.push({ regions: transformer(p.regions, kSous, 640 + lSous / 2, 140), couleur: '#c9d2e6' });
  return { dessin: creerDessin('Pharmacie du Marché', brut), zones };
}

/** Pastilles de couleur pour mesurer la fidélité des teintes (une pièce par couleur) */
export function dessinNuancier(couleurs: string[]): Dessin {
  const brut = couleurs.map((couleur, i) => ({ regions: rectangle({ minX: i * 130, minY: 0, maxX: i * 130 + 100, maxY: 100 }), couleur }));
  return creerDessin('nuancier', brut);
}
