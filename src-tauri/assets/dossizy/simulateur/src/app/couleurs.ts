// ============================================================
// Couleurs, dans le vocabulaire du métier
// ============================================================
// En enseigne on ne parle pas en RVB : une teinte se donne par sa référence
// RAL, par ses valeurs CMJN ou par son code hexadécimal. Le moteur, lui, ne
// connaît que « #rrggbb » : ce module fait le lien, et retient sous quelle
// RÉFÉRENCE le client a choisi sa couleur — c'est elle qui part au devis.
import { RAL } from './ral';

const references = new Map<string, string>();

/** « #abc », « abc », « #aabbcc », « AABBCC » → « #aabbcc » ; null si ce n'est pas un code valide */
export function lireHex(saisie: string): string | null {
  const s = saisie.trim().replace(/^#/, '').toLowerCase();
  if (/^[0-9a-f]{3}$/.test(s)) return '#' + [...s].map((c) => c + c).join('');
  return /^[0-9a-f]{6}$/.test(s) ? '#' + s : null;
}

/**
 * CMJN (0 à 100) → couleur d'écran. Conversion directe, sans profil
 * d'impression : l'aperçu est APPROXIMATIF (un écran ne montre pas une encre),
 * la référence CMJN saisie reste celle qui est transmise.
 */
export function cmjnVersHex(c: number, m: number, j: number, n: number): string {
  const v = (x: number) => Math.max(0, Math.min(100, x || 0)) / 100;
  const k = 1 - v(n);
  return '#' + [c, m, j].map((x) => Math.round(255 * (1 - v(x)) * k).toString(16).padStart(2, '0')).join('');
}

export function hexVersCmjn(hex: string): [number, number, number, number] {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  const k = 1 - Math.max(r, g, b);
  if (k >= 1) return [0, 0, 0, 100];
  return [(1 - r - k) / (1 - k), (1 - g - k) / (1 - k), (1 - b - k) / (1 - k), k].map((x) => Math.round(x * 100)) as [number, number, number, number];
}

/** Retient la référence sous laquelle une couleur a été choisie (« RAL 7016 Gris anthracite », « CMJN 100 / 60 / 0 / 20 ») */
export function retenirReference(hex: string, reference: string | null): void {
  if (reference) references.set(hex.toLowerCase(), reference);
  else references.delete(hex.toLowerCase());
}

export function referenceDe(hex: string): string | null {
  return references.get(hex.toLowerCase()) ?? null;
}

/** Une couleur telle qu'on l'écrit dans le récapitulatif */
export function nomCouleur(hex: string): string {
  const ref = referenceDe(hex);
  return ref ? `${ref} (${hex.toUpperCase()})` : hex.toUpperCase();
}

export interface TeinteRal {
  numero: string;
  nom: string;
  hex: string;
}

/** Recherche dans le nuancier RAL : par numéro (« 7016 », « 70 ») ou par nom (« anthracite ») */
export function chercherRal(recherche: string): TeinteRal[] {
  const q = recherche
    .trim()
    .toLowerCase()
    .replace(/^ral\s*/, '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
  const tout = RAL.map(([numero, nom, hex]) => ({ numero, nom, hex }));
  if (!q) return tout;
  const sansAccent = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  return tout.filter((t) => t.numero.startsWith(q) || sansAccent(t.nom).includes(q));
}

export function ralDe(hex: string): TeinteRal | null {
  const ref = referenceDe(hex);
  const m = ref?.match(/^RAL (\d{4})/);
  if (!m) return null;
  const t = RAL.find(([numero]) => numero === m[1]);
  return t ? { numero: t[0], nom: t[1], hex: t[2] } : null;
}
