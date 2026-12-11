// ============================================================
// Polygones : découpes, unions et décalages (Clipper2)
// ============================================================
// Toute la géométrie des enseignes passe par ici : une tôle percée est une
// VRAIE soustraction, pas un masque en image. Les bords restent nets à
// toute taille et à l'export.
//
// Convention : y vers le HAUT, contours extérieurs dans le sens positif,
// trous dans le sens négatif (c'est ce que renvoie Clipper).
import {
  ClipType,
  EndType,
  FillRule,
  JoinType,
  PolyTreeD,
  booleanOpDWithPolyTree,
  inflatePathsD,
  type PathsD,
} from 'clipper2-ts';
import * as THREE from 'three';

export interface Pt {
  x: number;
  y: number;
}
export type Anneau = Pt[];
/** Région pleine : un contour extérieur et ses trous */
export interface Region {
  ext: Anneau;
  trous: Anneau[];
}
export interface Boite {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Décimales conservées par Clipper : 0,001 unité */
const PRECISION = 3;

interface Noeud {
  count: number;
  poly: Anneau | null;
  child(i: number): Noeud;
}

function arbreVersRegions(arbre: Noeud, sortie: Region[]): void {
  for (let i = 0; i < arbre.count; i++) {
    const ext = arbre.child(i);
    const region: Region = { ext: ext.poly ?? [], trous: [] };
    for (let j = 0; j < ext.count; j++) {
      const trou = ext.child(j);
      if (trou.poly && trou.poly.length >= 3) region.trous.push(trou.poly);
      // une île posée dans un trou est une région à part entière
      arbreVersRegions(trou, sortie);
    }
    if (region.ext.length >= 3) sortie.push(region);
  }
}

function operation(type: ClipType, sujet: PathsD, clip: PathsD | null, regle: FillRule): Region[] {
  const arbre = new PolyTreeD();
  booleanOpDWithPolyTree(type, sujet, clip, arbre, regle, PRECISION);
  const sortie: Region[] = [];
  arbreVersRegions(arbre as unknown as Noeud, sortie);
  return sortie;
}

export const versChemins = (regions: Region[]): PathsD => regions.flatMap((r) => [r.ext, ...r.trous]);

/** Contours bruts (fichier, police) → régions propres, selon la règle de remplissage du fichier */
export function nettoyer(anneaux: Anneau[], regle: 'nonzero' | 'evenodd' = 'nonzero'): Region[] {
  const utiles = anneaux.filter((a) => a.length >= 3);
  if (utiles.length === 0) return [];
  return operation(ClipType.Union, utiles, null, regle === 'evenodd' ? FillRule.EvenOdd : FillRule.NonZero);
}

export function unir(...groupes: Region[][]): Region[] {
  const tous = groupes.flatMap(versChemins);
  if (tous.length === 0) return [];
  // Chaque groupe est déjà propre (extérieurs positifs, trous négatifs) : on
  // réunit donc tout ce qui a un enroulement positif.
  return operation(ClipType.Union, tous, null, FillRule.Positive);
}

export function soustraire(a: Region[], b: Region[]): Region[] {
  if (a.length === 0) return [];
  if (b.length === 0) return a;
  return operation(ClipType.Difference, versChemins(a), versChemins(b), FillRule.Positive);
}

export function intersecter(a: Region[], b: Region[]): Region[] {
  if (a.length === 0 || b.length === 0) return [];
  return operation(ClipType.Intersection, versChemins(a), versChemins(b), FillRule.Positive);
}

/** Décalage : positif = grossir, négatif = rétrécir (coins arrondis) */
export function decaler(regions: Region[], delta: number): Region[] {
  if (regions.length === 0 || delta === 0) return regions;
  const chemins = inflatePathsD(versChemins(regions), delta, JoinType.Round, EndType.Polygon, 2, PRECISION);
  if (chemins.length === 0) return [];
  return operation(ClipType.Union, chemins, null, FillRule.Positive);
}

export function aireAnneau(a: Anneau): number {
  let s = 0;
  for (let i = 0, j = a.length - 1; i < a.length; j = i++) s += (a[j].x + a[i].x) * (a[j].y - a[i].y);
  return Math.abs(s) / 2;
}

export function aire(regions: Region[]): number {
  let s = 0;
  for (const r of regions) {
    s += aireAnneau(r.ext);
    for (const t of r.trous) s -= aireAnneau(t);
  }
  return s;
}

export function boiteDe(regions: Region[]): Boite {
  const b: Boite = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const r of regions) {
    for (const p of r.ext) {
      if (p.x < b.minX) b.minX = p.x;
      if (p.x > b.maxX) b.maxX = p.x;
      if (p.y < b.minY) b.minY = p.y;
      if (p.y > b.maxY) b.maxY = p.y;
    }
  }
  return b;
}

export function unirBoites(a: Boite, b: Boite): Boite {
  return {
    minX: Math.min(a.minX, b.minX),
    minY: Math.min(a.minY, b.minY),
    maxX: Math.max(a.maxX, b.maxX),
    maxY: Math.max(a.maxY, b.maxY),
  };
}

export function transformer(regions: Region[], echelle: number, dx = 0, dy = 0): Region[] {
  const f = (a: Anneau) => a.map((p) => ({ x: p.x * echelle + dx, y: p.y * echelle + dy }));
  return regions.map((r) => ({ ext: f(r.ext), trous: r.trous.map(f) }));
}

function dansAnneau(p: Pt, a: Anneau): boolean {
  let dedans = false;
  for (let i = 0, j = a.length - 1; i < a.length; j = i++) {
    const A = a[i];
    const B = a[j];
    if (A.y > p.y !== B.y > p.y && p.x < ((B.x - A.x) * (p.y - A.y)) / (B.y - A.y) + A.x) dedans = !dedans;
  }
  return dedans;
}

export function contient(regions: Region[], p: Pt): boolean {
  return regions.some((r) => dansAnneau(p, r.ext) && !r.trous.some((t) => dansAnneau(p, t)));
}

export function rectangle(b: Boite, rayon = 0, segments = 12): Region[] {
  const r = Math.max(0, Math.min(rayon, (b.maxX - b.minX) / 2, (b.maxY - b.minY) / 2));
  if (r === 0) {
    return [
      {
        ext: [
          { x: b.minX, y: b.minY },
          { x: b.maxX, y: b.minY },
          { x: b.maxX, y: b.maxY },
          { x: b.minX, y: b.maxY },
        ],
        trous: [],
      },
    ];
  }
  const ext: Anneau = [];
  const coins: [number, number, number][] = [
    [b.maxX - r, b.minY + r, -Math.PI / 2],
    [b.maxX - r, b.maxY - r, 0],
    [b.minX + r, b.maxY - r, Math.PI / 2],
    [b.minX + r, b.minY + r, Math.PI],
  ];
  for (const [cx, cy, a0] of coins) {
    for (let i = 0; i <= segments; i++) {
      const a = a0 + (i / segments) * (Math.PI / 2);
      ext.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
    }
  }
  return [{ ext, trous: [] }];
}

/** Régions → formes Three.js (pour extruder ou remplir) */
export function versFormes(regions: Region[]): THREE.Shape[] {
  return regions.map((r) => {
    const forme = new THREE.Shape(r.ext.map((p) => new THREE.Vector2(p.x, p.y)));
    for (const t of r.trous) forme.holes.push(new THREE.Path(t.map((p) => new THREE.Vector2(p.x, p.y))));
    return forme;
  });
}

/** Un trait (contour sans remplissage) devient une surface : largeur, jointures et bouts respectés */
export function tracerTrait(
  points: Anneau,
  largeur: number,
  ferme: boolean,
  jointure: 'miter' | 'round' | 'bevel' = 'miter',
  bout: 'butt' | 'round' | 'square' = 'butt',
  limiteOnglet = 4
): Region[] {
  if (points.length < 2 || largeur <= 0) return [];
  const j = jointure === 'round' ? JoinType.Round : jointure === 'bevel' ? JoinType.Bevel : JoinType.Miter;
  const b = ferme ? EndType.Joined : bout === 'round' ? EndType.Round : bout === 'square' ? EndType.Square : EndType.Butt;
  const chemins = inflatePathsD([points], largeur / 2, j, b, limiteOnglet, PRECISION);
  if (chemins.length === 0) return [];
  return operation(ClipType.Union, chemins, null, FillRule.NonZero);
}
