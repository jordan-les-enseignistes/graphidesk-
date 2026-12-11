// ============================================================
// Mise au propre d'un contour relevé point par point
// ============================================================
// Un contour suivi sur une image arrive comme une longue file de points, un
// par pixel traversé. On en fait ce qu'un dessinateur aurait tracé :
//   - les COINS sont retrouvés et restent vifs, à la rencontre exacte de
//     leurs deux côtés (l'image les arrondit toujours un peu) ;
//   - un côté DROIT est rendu par ses deux bouts, quelle que soit sa longueur ;
//   - une COURBE est ajustée par des courbes de Bézier, puis redonnée en
//     points assez serrés pour rester lisse de très près.
// Les réglages sont en pixels de l'image (de l'image d'origine si elle a été
// agrandie avant l'analyse : voir `unite`). Aucune dépendance : ce fichier ne
// connaît que des points.
//
// Déroulement de `mettreAuPropre` :
//   1. coins : là où le contour tourne net, et plus qu'alentour ;
//   2. entre deux coins, le relevé est découpé en cordes ; une corde bien plus
//      longue que ses voisines et sans ventre est une partie droite, le reste
//      est courbe ;
//   3. chaque jonction est placée : rencontre de deux droites (coin vif),
//      projection sur la droite (raccord tangent), bout carré d'un trait fin ;
//   4. les courbes sont ajustées entre leurs jonctions, tangentes aux droites
//      qu'elles prolongent, puis rendues en points régulièrement espacés.
import type { Pt } from './polygones';

/** Bruit d'un relevé net (image lissée, bords francs) : un dixième de pixel */
export const GRAIN_NET = 0.1;
/** Les courbes peuvent suivre un relevé très propre de plus près encore */
const GRAIN_FIN = 0.08;
/** Écart toléré entre une courbe et les segments qui la rendent, en pixels */
const FLECHE = 0.03;

interface Reglages {
  /** écart toléré entre les points relevés et une droite */
  tolDroite: number;
  /** écart toléré entre les points relevés et une courbe ajustée */
  tolCourbe: number;
  /** autour d'un coin, l'image arrondit : les points à moins de `garde` ne comptent pas */
  garde: number;
  /** la direction de chaque côté d'un point se lit entre d0 et d1 pixels de lui */
  d0: number;
  d1: number;
  /** virage minimal pour un coin, et part de ce virage qui doit être concentrée au coin */
  angleCoin: number;
  angleExces: number;
  /** longueur minimale d'une partie droite prise dans une courbe, et son rapport aux cordes voisines */
  longueurDroite: number;
  rapport: number;
  /** passes d'adoucissement préalable (image sans lissage : contour en marches) */
  lissage: number;
  /** près d'un coin, un bout de relevé plus court que cela et resté proche de la droite voisine lui est rendu (bavure d'un JPG) */
  bavure: number;
}

function reglages(grain: number): Reglages {
  const g = Math.max(GRAIN_NET, Math.min(0.6, grain));
  const plus = g - GRAIN_NET;
  const d0 = 0.75 + plus * 2;
  return {
    tolDroite: g,
    tolCourbe: Math.max(GRAIN_FIN, Math.min(0.6, grain)),
    garde: Math.min(2.5, 1.5 + plus * 2),
    d0,
    d1: d0 + 2.25 + plus * 5,
    angleCoin: (22 * Math.PI) / 180,
    angleExces: (18 * Math.PI) / 180,
    longueurDroite: 6 + plus * 20,
    rapport: 3,
    lissage: g > 0.3 ? 2 : 0,
    bavure: 12 + plus * 150,
  };
}

// ------------------------------------------------------------
// Outils
// ------------------------------------------------------------

const dist = (a: Pt, b: Pt) => Math.hypot(b.x - a.x, b.y - a.y);
const unite = (x: number, y: number): Pt => {
  const n = Math.hypot(x, y) || 1;
  return { x: x / n, y: y / n };
};
/** angle signé pour passer de la direction u à la direction v */
const virage = (ux: number, uy: number, vx: number, vy: number) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);

interface Droite {
  /** un point de la droite et sa direction (unitaire, dans le sens du parcours) */
  o: Pt;
  d: Pt;
}

/** Droite des moindres carrés des points i0..i1 */
function droiteAjustee(p: Pt[], i0: number, i1: number): Droite {
  let mx = 0;
  let my = 0;
  const n = i1 - i0 + 1;
  for (let i = i0; i <= i1; i++) {
    mx += p[i].x;
    my += p[i].y;
  }
  mx /= n;
  my /= n;
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (let i = i0; i <= i1; i++) {
    const dx = p[i].x - mx;
    const dy = p[i].y - my;
    sxx += dx * dx;
    sxy += dx * dy;
    syy += dy * dy;
  }
  const a = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  let dx = Math.cos(a);
  let dy = Math.sin(a);
  if (dx * (p[i1].x - p[i0].x) + dy * (p[i1].y - p[i0].y) < 0) {
    dx = -dx;
    dy = -dy;
  }
  return { o: { x: mx, y: my }, d: { x: dx, y: dy } };
}

const ecartDroite = (l: Droite, q: Pt) => Math.abs((q.x - l.o.x) * l.d.y - (q.y - l.o.y) * l.d.x);
const projeter = (l: Droite, q: Pt): Pt => {
  const t = (q.x - l.o.x) * l.d.x + (q.y - l.o.y) * l.d.y;
  return { x: l.o.x + t * l.d.x, y: l.o.y + t * l.d.y };
};
function croiser(a: Droite, b: Droite): Pt | null {
  const det = a.d.x * b.d.y - a.d.y * b.d.x;
  if (Math.abs(det) < 0.05) return null;
  const t = ((b.o.x - a.o.x) * b.d.y - (b.o.y - a.o.y) * b.d.x) / det;
  return { x: a.o.x + t * a.d.x, y: a.o.y + t * a.d.y };
}

/** Un relevé et ses abscisses curvilignes */
class Releve {
  readonly n: number;
  readonly s: Float64Array;
  readonly longueur: number;
  constructor(readonly p: Pt[], readonly ferme: boolean) {
    this.n = p.length;
    this.s = new Float64Array(this.n);
    for (let i = 1; i < this.n; i++) this.s[i] = this.s[i - 1] + dist(p[i - 1], p[i]);
    this.longueur = this.s[this.n - 1] + (ferme ? dist(p[this.n - 1], p[0]) : 0);
  }
  /** indice du dernier point d'abscisse ≤ a (a déjà ramenée dans le relevé) */
  private avant(a: number): number {
    let lo = 0;
    let hi = this.n - 1;
    while (lo < hi) {
      const m = (lo + hi + 1) >> 1;
      if (this.s[m] <= a) lo = m;
      else hi = m - 1;
    }
    return lo;
  }
  /** point à l'abscisse a : repliée sur un contour fermé, bornée sur un contour ouvert */
  a(a: number): Pt {
    if (this.ferme) a = ((a % this.longueur) + this.longueur) % this.longueur;
    else a = Math.max(0, Math.min(this.longueur, a));
    const i = this.avant(a);
    const j = i + 1 < this.n ? i + 1 : this.ferme ? 0 : i;
    const l = (j === 0 ? this.longueur : this.s[j]) - this.s[i];
    const t = l > 1e-9 ? (a - this.s[i]) / l : 0;
    return { x: this.p[i].x + (this.p[j].x - this.p[i].x) * t, y: this.p[i].y + (this.p[j].y - this.p[i].y) * t };
  }
  /** indice du point le plus proche de l'abscisse a, ou -1 hors d'un contour ouvert */
  proche(a: number): number {
    if (this.ferme) a = ((a % this.longueur) + this.longueur) % this.longueur;
    else if (a < 0 || a > this.longueur) return -1;
    const i = this.avant(a);
    const j = i + 1 < this.n ? i + 1 : this.ferme ? 0 : i;
    const sj = j === 0 ? this.longueur : this.s[j];
    return a - this.s[i] <= sj - a ? i : j;
  }
}

function sansDoublons(p: Pt[], ferme: boolean, ecart = 1e-4): Pt[] {
  const q: Pt[] = [];
  for (const pt of p) if (q.length === 0 || dist(q[q.length - 1], pt) > ecart) q.push(pt);
  if (ferme && q.length > 1 && dist(q[0], q[q.length - 1]) <= ecart) q.pop();
  return q;
}

/**
 * Retire les points isolés qui sortent du rang : le contour part d'un côté et
 * revient aussitôt (un pixel mal lissé par le logiciel qui a fait l'image, le
 * grain d'un JPG). Un coin, lui, tourne toujours dans le même sens.
 */
function sansPointes(p: Pt[], ferme: boolean, seuil: number): Pt[] {
  const n = p.length;
  if (n < 8) return p;
  const tour = (i: number): number => {
    const a = p[(i - 1 + n) % n];
    const b = p[i % n];
    const c = p[(i + 1) % n];
    return (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
  };
  const garder = new Uint8Array(n).fill(1);
  for (let i = ferme ? 0 : 2; i < (ferme ? n : n - 2); i++) {
    const a = p[(i - 1 + n) % n];
    const c = p[(i + 1) % n];
    const l = dist(a, c);
    if (l < 1e-6 || Math.abs((p[i].x - a.x) * (c.y - a.y) - (p[i].y - a.y) * (c.x - a.x)) / l < seuil) continue;
    const t = tour(i);
    if (t * tour(i - 1 + n) < 0 && t * tour(i + 1) < 0) garder[i] = 0;
  }
  return p.filter((_, i) => garder[i]);
}

/**
 * Moyenne glissante (1 2 1) : efface les petites marches d'un contour relevé
 * sur une image sans lissage ou sur un JPG. Un point dont un voisin est à plus
 * de 3 px reste en place : entre des points espacés, la moyenne raboterait la
 * courbe elle-même.
 */
function adoucir(p: Pt[], ferme: boolean, passes: number): Pt[] {
  let q = p;
  for (let k = 0; k < passes; k++) {
    const n = q.length;
    const r: Pt[] = new Array(n);
    for (let i = 0; i < n; i++) {
      const a = q[(i + n - 1) % n];
      const b = q[(i + 1) % n];
      if ((!ferme && (i === 0 || i === n - 1)) || dist(a, q[i]) > 3 || dist(q[i], b) > 3) r[i] = q[i];
      else r[i] = { x: (a.x + 2 * q[i].x + b.x) / 4, y: (a.y + 2 * q[i].y + b.y) / 4 };
    }
    q = r;
  }
  return q;
}

/**
 * Bruit d'un ensemble de relevés. En chaque point, la flèche sur la corde de
 * ses voisins dit la courbure du contour ; ce qui, dans cette flèche, ne suit
 * pas celle des points d'à côté est du bruit : marches d'une image sans
 * lissage, paliers d'un lissage grossier (4 niveaux de gris seulement), grain
 * d'un JPG. Une courbe régulière donne zéro ; les coins, peu nombreux, ne
 * comptent pas. `ondulations` : mesurer aussi les ondulations longues de 3 à 6
 * points d'un JPG (à ne demander que pour une image aux bords étalés : sur une
 * image nette, une courbe qui se resserre y ressemblerait). Renvoie le grain à
 * passer à `mettreAuPropre`.
 */
export function estimerGrain(releves: Pt[][], unite = 1, ondulations = false): number {
  const heurts: number[] = [];
  const ondes: number[][] = ondulations ? [[], []] : [];
  for (const p of releves) {
    const n = p.length;
    if (n < 16) continue;
    // les voisins sont pris à 2,5 px environ (3 points sur un relevé ordinaire, davantage sur
    // celui d'une image agrandie, dont les points sont plus serrés)
    let longueur = 0;
    for (let i = 1; i < n; i++) longueur += dist(p[i - 1], p[i]);
    const v = Math.max(3, Math.min(24, Math.round((2.55 * unite * (n - 1)) / Math.max(1e-6, longueur))));
    const w = Math.max(2, Math.round((v * 2) / 3));
    if (n < 2 * (v + w) + 6) continue;
    // flèche ramenée à celle du milieu d'une corde de 5 px : sur un cercle elle ne dépend plus de
    // l'écartement des points (la flèche vaut le produit des distances aux deux bouts, sur le diamètre)
    const d = new Float64Array(n);
    for (let i = v; i + v < n; i++) {
      const a = p[i - v];
      const b = p[i + v];
      const l = dist(a, b) / unite;
      const produit = (dist(a, p[i]) * dist(p[i], b)) / (unite * unite);
      d[i] = l > 0.5 && produit > 0.1 ? (((p[i].x - a.x) * (b.y - a.y) - (p[i].y - a.y) * (b.x - a.x)) / (l * unite * unite)) * Math.min(4, 6.25 / produit) : 0;
    }
    // (près d'un coin ou dans une courbe très serrée, la flèche est grande et change vite : ce n'est pas du bruit)
    for (let i = v + w; i + v + w < n; i++) {
      if (Math.abs(d[i]) < 0.35 && Math.abs(d[i - w]) < 0.35 && Math.abs(d[i + w]) < 0.35) heurts.push(Math.abs(d[i] - (d[i - w] + d[i + w]) / 2));
    }
    ondes.forEach((o, k) => {
      for (let i = v; i + v + v * (k + 1) < n; i++) o.push(Math.abs(d[i] - d[i + v * (k + 1)]));
    });
  }
  if (heurts.length < 6) return GRAIN_NET;
  heurts.sort((a, b) => a - b);
  let fort = heurts[Math.floor(heurts.length * 0.8)];
  for (const o of ondes) {
    o.sort((a, b) => a - b);
    if (o.length) fort = Math.max(fort, o[Math.floor(o.length * 0.75)] * 0.85);
  }
  return Math.min(0.5, 0.04 + fort * 1.8);
}

// ------------------------------------------------------------
// Coins
// ------------------------------------------------------------

/**
 * Un coin : un virage net, concentré en un point. La direction se lit de
 * chaque côté sur quelques pixels (en sautant l'arrondi de l'image) ; le
 * virage doit dépasser celui des alentours, sinon c'est une courbe serrée.
 */
function chercherCoins(R: Releve, r: Reglages): number[] {
  const n = R.n;
  if (R.longueur < 2 * (r.d1 + r.d0) + 2) return [];
  const alpha = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const s = R.s[i];
    if (!R.ferme && (s < r.d1 || s > R.longueur - r.d1)) continue;
    const b2 = R.a(s - r.d1);
    const b1 = R.a(s - r.d0);
    const f1 = R.a(s + r.d0);
    const f2 = R.a(s + r.d1);
    alpha[i] = virage(b1.x - b2.x, b1.y - b2.y, f2.x - f1.x, f2.y - f1.y);
  }
  const ecart = (i: number, j: number) => {
    const d = Math.abs(R.s[i] - R.s[j]);
    return R.ferme ? Math.min(d, R.longueur - d) : d;
  };
  const delta = r.d0 + r.d1;
  const coins: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = Math.abs(alpha[i]);
    if (a < r.angleCoin) continue;
    // le plus fort virage à d1 pixels à la ronde
    let sommet = true;
    for (let k = 1; k < n && sommet; k++) {
      const j = R.ferme ? (i - k + n) % n : i - k;
      if (j < 0 || ecart(i, j) > r.d1) break;
      if (Math.abs(alpha[j]) >= a) sommet = false;
    }
    for (let k = 1; k < n && sommet; k++) {
      const j = R.ferme ? (i + k) % n : i + k;
      if (j >= n || ecart(i, j) > r.d1) break;
      if (Math.abs(alpha[j]) > a) sommet = false;
    }
    if (!sommet) continue;
    // virage des alentours, dans le même sens : une courbe qui continue tourne autant des DEUX côtés
    // (un seul côté qui tourne, c'est un autre coin tout proche : le bout carré d'un trait)
    const signe = Math.sign(alpha[i]);
    const ia = R.proche(R.s[i] - delta);
    const ib = R.proche(R.s[i] + delta);
    const ailleurs = Math.max(0, Math.min(ia >= 0 ? signe * alpha[ia] : 0, ib >= 0 ? signe * alpha[ib] : 0));
    if (a - ailleurs < r.angleExces) continue;
    coins.push(i);
  }
  return coins;
}

// ------------------------------------------------------------
// Découpage d'un tronçon (d'un coin au suivant) en droites et en courbes
// ------------------------------------------------------------

type Jonction = 'coin' | 'noeud' | 'lisse';

interface Element {
  genre: 'droite' | 'corde' | 'courbe';
  /** points relevés, de la jonction de départ à celle d'arrivée (bornes comprises) */
  pts: Pt[];
  /** droite ajustée (genre « droite ») */
  ligne?: Droite;
  /** nature de la jonction au départ de l'élément */
  debut: Jonction;
}

/** Sommets de la ligne brisée qui suit p[i0..i1] à `tol` près (Ramer-Douglas-Peucker) */
function briser(p: Pt[], i0: number, i1: number, tol: number): number[] {
  const garde = new Uint8Array(i1 - i0 + 1);
  garde[0] = garde[i1 - i0] = 1;
  const pile: number[] = [i0, i1];
  while (pile.length) {
    const b = pile.pop()!;
    const a = pile.pop()!;
    if (b - a < 2) continue;
    const ax = p[a].x;
    const ay = p[a].y;
    const dx = p[b].x - ax;
    const dy = p[b].y - ay;
    const l = Math.hypot(dx, dy);
    let max = 0;
    let idx = -1;
    for (let i = a + 1; i < b; i++) {
      const d = l > 1e-6 ? Math.abs((p[i].x - ax) * dy - (p[i].y - ay) * dx) / l : Math.hypot(p[i].x - ax, p[i].y - ay);
      if (d > max) {
        max = d;
        idx = i;
      }
    }
    if (max > tol && idx > 0) {
      garde[idx - i0] = 1;
      pile.push(a, idx, idx, b);
    }
  }
  const sommets: number[] = [];
  for (let i = i0; i <= i1; i++) if (garde[i - i0]) sommets.push(i);
  // un sommet posé par une coupe plus haute peut être devenu inutile
  for (let change = true; change && sommets.length > 2; ) {
    change = false;
    for (let j = 1; j + 1 < sommets.length; j++) {
      const a = sommets[j - 1];
      const b = sommets[j + 1];
      const dx = p[b].x - p[a].x;
      const dy = p[b].y - p[a].y;
      const l = Math.hypot(dx, dy);
      if (l < 1e-6) continue;
      let dedans = true;
      for (let i = a + 1; i < b && dedans; i++) if (Math.abs((p[i].x - p[a].x) * dy - (p[i].y - p[a].y) * dx) / l > tol) dedans = false;
      if (dedans) {
        sommets.splice(j, 1);
        change = true;
        j--;
      }
    }
  }
  return sommets;
}

/**
 * Un tronçon sans coin devient une suite de droites et de courbes. Une corde
 * est une vraie partie droite si elle est nettement plus longue que ses
 * voisines : sur une courbe régulière, les cordes ont toutes à peu près la
 * même longueur ; un côté droit raccordé à un arrondi les dépasse de loin.
 */
function decouper(p: Pt[], debut: Jonction, fin: Jonction, r: Reglages, boucle = false): Element[] {
  const n = p.length;
  const s = new Float64Array(n);
  for (let i = 1; i < n; i++) s[i] = s[i - 1] + dist(p[i - 1], p[i]);
  const total = s[n - 1];
  // points fiables : hors de l'arrondi des coins
  let i0 = 0;
  let i1 = n - 1;
  if (debut !== 'lisse') while (i0 < n - 1 && s[i0] < r.garde) i0++;
  if (fin !== 'lisse') while (i1 > 0 && total - s[i1] < r.garde) i1--;
  if (i1 - i0 < 2 || s[i1] - s[i0] < 1.5) return [{ genre: 'corde', pts: p, debut }];
  const sommets = briser(p, i0, i1, r.tolDroite);
  let m = sommets.length - 1;
  if (m === 1 && !boucle) return [{ genre: 'droite', pts: p, ligne: droiteAjustee(p, i0, i1), debut }];
  const longueur = (j: number) => s[sommets[j + 1]] - s[sommets[j]];
  // ventre d'une corde : ses points du milieu sont-ils décalés par rapport à ceux des bouts ?
  // (une droite, même bruitée : non ; une corde tendue sur une courbe : oui, d'un tiers de sa flèche)
  const ventre = (j: number): number => {
    const a = sommets[j];
    const b = sommets[j + 1];
    if (b - a < 6) return 0;
    const ligne = droiteAjustee(p, a, b);
    const l = s[b] - s[a];
    let milieu = 0;
    let nm = 0;
    let bouts = 0;
    let nb = 0;
    for (let i = a; i <= b; i++) {
      const t = (s[i] - s[a]) / l;
      if (t < 0.05 || t > 0.95) continue;
      const e = (p[i].x - ligne.o.x) * ligne.d.y - (p[i].y - ligne.o.y) * ligne.d.x;
      if (t > 1 / 3 && t < 2 / 3) {
        milieu += e;
        nm++;
      } else {
        bouts += e;
        nb++;
      }
    }
    return nm && nb ? Math.abs(milieu / nm - bouts / nb) : 0;
  };
  const droite: boolean[] = [];
  for (let j = 0; j < m; j++) {
    const l = longueur(j);
    const avant = j > 0 ? longueur(j - 1) : boucle ? longueur(m - 1) : 0;
    const apres = j < m - 1 ? longueur(j + 1) : boucle ? longueur(0) : 0;
    droite.push(l >= r.longueurDroite && l >= r.rapport * avant && l >= r.rapport * apres && ventre(j) <= r.tolDroite * 0.2);
  }
  // Deux parties droites dans le prolongement l'une de l'autre, séparées par un petit écart du
  // relevé (un pixel mal lissé par le logiciel qui a fait l'image) : c'est la même droite.
  for (let j = 0; j < m; j++) {
    if (!droite[j]) continue;
    for (;;) {
      let k = j + 1;
      while (k < m && !droite[k]) k++;
      if (k >= m || s[sommets[k]] - s[sommets[j + 1]] > Math.max(8, r.bavure)) break;
      const ligne = droiteAjustee(p, sommets[j], sommets[k + 1]);
      let alignees = true;
      for (let i = sommets[j]; i <= sommets[k + 1] && alignees; i++) {
        const dansLEcart = i > sommets[j + 1] && i < sommets[k];
        if (ecartDroite(ligne, p[i]) > (dansLEcart ? Math.max(0.3, r.tolDroite * 3) : r.tolDroite * 1.2)) alignees = false;
      }
      if (!alignees) break;
      sommets.splice(j + 1, k - j);
      droite.splice(j + 1, k - j);
      m -= k - j;
    }
  }
  if (m === 1 && !boucle) return [{ genre: 'droite', pts: p, ligne: droiteAjustee(p, i0, i1), debut }];
  const elements: Element[] = [];
  let depart = 0; // indice où commence l'élément en cours
  let nature: Jonction = debut;
  for (let j = 0; j < m; j++) {
    if (!droite[j]) continue;
    const l = longueur(j);
    let a = sommets[j];
    let b = sommets[j + 1];
    // un petit bout entre la droite et le coin, resté tout près de la droite : c'est encore
    // l'arrondi du coin (ou la bavure d'un JPG), pas une courbe
    const coeur = droiteAjustee(p, a, b);
    const pres = (de: number, vers: number): boolean => {
      if (Math.abs(s[vers] - s[de]) >= Math.min(r.bavure, l * 0.25)) return false;
      for (let i = Math.min(de, vers); i <= Math.max(de, vers); i++) if (ecartDroite(coeur, p[i]) > Math.max(0.3, r.tolDroite * 3)) return false;
      return true;
    };
    const courbeAvant = boucle || (j > 0 && !pres(i0, a));
    const courbeApres = boucle || (j < m - 1 && !pres(b, i1));
    // Du côté d'une courbe, la corde déborde sur elle (la courbe s'écarte d'abord insensiblement) :
    // la droite est ajustée sur son cœur, puis ne garde que les points qui la suivent vraiment.
    // (il faut assez de points pour le dire : une droite relevée en trois points est gardée telle quelle)
    let ca = a;
    let cb = b;
    while (ca < b && s[ca] - s[a] < l * 0.2) ca++;
    while (cb > ca + 2 && s[b] - s[cb] < l * 0.2) cb--;
    if ((courbeAvant || courbeApres) && cb - ca >= 2) {
      const milieu = droiteAjustee(p, ca, cb);
      const fin = r.tolDroite * 0.4;
      // (un point isolé un peu à l'écart n'arrête pas la droite : il en faut trois de suite, ou un franchement loin)
      const etendre = (de: number, jusque: number, pas: number): number => {
        let bon = de;
        for (let i = de + pas; pas > 0 ? i <= jusque : i >= jusque; i += pas) {
          const e = ecartDroite(milieu, p[i]);
          if (e <= fin) bon = i;
          else if (e > fin * 2.5 || Math.abs(i - bon) >= 3) break;
        }
        return bon;
      };
      if (courbeAvant) a = etendre(ca, a, -1);
      if (courbeApres) b = etendre(cb, b, 1);
    }
    const ligne = droiteAjustee(p, a, b);
    const premier = courbeAvant ? a : 0;
    const dernier = courbeApres ? b : n - 1;
    if (premier > depart) {
      elements.push({ genre: 'courbe', pts: p.slice(depart, premier + 1), debut: nature });
      nature = 'lisse';
    }
    elements.push({ genre: 'droite', pts: p.slice(premier, dernier + 1), ligne, debut: nature });
    nature = 'lisse';
    depart = dernier;
  }
  if (depart < n - 1) elements.push({ genre: 'courbe', pts: p.slice(depart), debut: nature });
  return elements;
}

// ------------------------------------------------------------
// Courbes de Bézier (ajustement de Schneider, Graphics Gems)
// ------------------------------------------------------------

type Bezier = [Pt, Pt, Pt, Pt];

const bez = (b: Bezier, t: number): Pt => {
  const u = 1 - t;
  const a = u * u * u;
  const c = 3 * u * u * t;
  const d = 3 * u * t * t;
  const e = t * t * t;
  return { x: a * b[0].x + c * b[1].x + d * b[2].x + e * b[3].x, y: a * b[0].y + c * b[1].y + d * b[2].y + e * b[3].y };
};

function bezierPar(d: Pt[], u: number[], t1: Pt, t2: Pt): Bezier {
  const n = d.length;
  const premier = d[0];
  const dernier = d[n - 1];
  let c00 = 0;
  let c01 = 0;
  let c11 = 0;
  let x0 = 0;
  let x1 = 0;
  for (let i = 0; i < n; i++) {
    const t = u[i];
    const v = 1 - t;
    const b1 = 3 * v * v * t;
    const b2 = 3 * v * t * t;
    const b03 = v * v * v + b1;
    const b23 = t * t * t + b2;
    const a1x = t1.x * b1;
    const a1y = t1.y * b1;
    const a2x = t2.x * b2;
    const a2y = t2.y * b2;
    c00 += a1x * a1x + a1y * a1y;
    c01 += a1x * a2x + a1y * a2y;
    c11 += a2x * a2x + a2y * a2y;
    const rx = d[i].x - (premier.x * b03 + dernier.x * b23);
    const ry = d[i].y - (premier.y * b03 + dernier.y * b23);
    x0 += a1x * rx + a1y * ry;
    x1 += a2x * rx + a2y * ry;
  }
  const det = c00 * c11 - c01 * c01;
  const corde = dist(premier, dernier);
  let al = Math.abs(det) > 1e-9 ? (x0 * c11 - x1 * c01) / det : 0;
  let ar = Math.abs(det) > 1e-9 ? (c00 * x1 - c01 * x0) / det : 0;
  // solution dégénérée : poignées au tiers de la corde
  if (al < corde * 1e-3 || ar < corde * 1e-3 || al > corde * 3 || ar > corde * 3) al = ar = corde / 3;
  return [premier, { x: premier.x + t1.x * al, y: premier.y + t1.y * al }, { x: dernier.x + t2.x * ar, y: dernier.y + t2.y * ar }, dernier];
}

function reparametrer(d: Pt[], u: number[], b: Bezier): number[] {
  // un pas de Newton vers le point de la courbe le plus proche de chaque relevé
  const q1: Pt[] = [0, 1, 2].map((i) => ({ x: (b[i + 1].x - b[i].x) * 3, y: (b[i + 1].y - b[i].y) * 3 }));
  const q2: Pt[] = [0, 1].map((i) => ({ x: (q1[i + 1].x - q1[i].x) * 2, y: (q1[i + 1].y - q1[i].y) * 2 }));
  return u.map((t, i) => {
    const v = 1 - t;
    const q = bez(b, t);
    const d1x = v * v * q1[0].x + 2 * v * t * q1[1].x + t * t * q1[2].x;
    const d1y = v * v * q1[0].y + 2 * v * t * q1[1].y + t * t * q1[2].y;
    const d2x = v * q2[0].x + t * q2[1].x;
    const d2y = v * q2[0].y + t * q2[1].y;
    const num = (q.x - d[i].x) * d1x + (q.y - d[i].y) * d1y;
    const den = d1x * d1x + d1y * d1y + (q.x - d[i].x) * d2x + (q.y - d[i].y) * d2y;
    return Math.abs(den) < 1e-12 ? t : Math.max(0, Math.min(1, t - num / den));
  });
}

function ajusterBezier(d: Pt[], t1: Pt, t2: Pt, tol: number, sortie: Bezier[]): void {
  const n = d.length;
  if (n === 2) {
    const l = dist(d[0], d[1]) / 3;
    sortie.push([d[0], { x: d[0].x + t1.x * l, y: d[0].y + t1.y * l }, { x: d[1].x + t2.x * l, y: d[1].y + t2.y * l }, d[1]]);
    return;
  }
  let u: number[] = [0];
  for (let i = 1; i < n; i++) u.push(u[i - 1] + dist(d[i - 1], d[i]));
  const total = u[n - 1] || 1;
  u = u.map((v) => v / total);
  let coupe = n >> 1;
  for (let essai = 0; essai < 5; essai++) {
    const b = bezierPar(d, u, t1, t2);
    // trois ou quatre points, ou moins de 3 px : on ne coupe plus (des miettes de courbe feraient des angles)
    if (n <= 4 || total < 3) {
      sortie.push(b);
      return;
    }
    let max = 0;
    let somme = 0;
    for (let i = 1; i < n - 1; i++) {
      const q = bez(b, u[i]);
      const e = (q.x - d[i].x) ** 2 + (q.y - d[i].y) ** 2;
      somme += e;
      if (e > max) {
        max = e;
        coupe = i;
      }
    }
    // la courbe suit l'ensemble des points de près ; un point isolé peut s'en écarter un peu plus
    // (la courbe ne doit pas se tordre pour le rattraper)
    if (max <= 3 * tol * tol && somme / (n - 2) <= 0.36 * tol * tol) {
      sortie.push(b);
      return;
    }
    if (max > 36 * tol * tol) break;
    u = reparametrer(d, u, b);
  }
  // trop loin : on coupe au point le plus éloigné, la tangente y reste commune
  coupe = Math.max(1, Math.min(n - 2, coupe));
  const k = Math.min(2, coupe, n - 1 - coupe);
  const tc = unite(d[coupe - k].x - d[coupe + k].x, d[coupe - k].y - d[coupe + k].y);
  ajusterBezier(d.slice(0, coupe + 1), t1, tc, tol, sortie);
  ajusterBezier(d.slice(coupe), { x: -tc.x, y: -tc.y }, t2, tol, sortie);
}

/**
 * Points d'une suite de Béziers, sans le dernier (c'est le départ de l'élément
 * suivant). Chaque courbe est rendue par des points RÉGULIÈREMENT espacés le
 * long de son tracé (et non de son paramètre, qui les entasse là où la courbe
 * « ralentit »), assez serrés pour que la corde ne s'écarte pas de la courbe
 * de plus de FLECHE et que deux segments ne fassent jamais plus de 8°.
 */
function echantillonner(courbes: Bezier[], sortie: Pt[]): void {
  const FIN = 48;
  const x = new Float64Array(FIN + 1);
  const y = new Float64Array(FIN + 1);
  const s = new Float64Array(FIN + 1);
  for (const b of courbes) {
    for (let i = 0; i <= FIN; i++) {
      const q = bez(b, i / FIN);
      x[i] = q.x;
      y[i] = q.y;
      s[i] = i ? s[i - 1] + Math.hypot(q.x - x[i - 1], q.y - y[i - 1]) : 0;
    }
    const L = s[FIN];
    sortie.push(b[0]);
    if (L < 0.05) continue;
    // courbure la plus forte et virage total de la courbe
    let courbure = 0;
    let tour = 0;
    for (let i = 1; i < FIN; i++) {
      const l = (s[i + 1] - s[i - 1]) / 2;
      if (s[i] - s[i - 1] < L * 1e-4 || s[i + 1] - s[i] < L * 1e-4) continue;
      const a = Math.abs(virage(x[i] - x[i - 1], y[i] - y[i - 1], x[i + 1] - x[i], y[i + 1] - y[i]));
      tour += a;
      courbure = Math.max(courbure, a / l);
    }
    const n = Math.min(Math.ceil(L / 0.25), Math.max(1, Math.ceil(L * Math.sqrt(courbure / (8 * FLECHE))), Math.ceil(tour / 0.14)));
    for (let k = 1, j = 1; k < n; k++) {
      const cible = (L * k) / n;
      while (j < FIN && s[j] < cible) j++;
      const t = (j - 1 + (cible - s[j - 1]) / (s[j] - s[j - 1] || 1)) / FIN;
      sortie.push(bez(b, t));
    }
  }
}

// ------------------------------------------------------------
// Assemblage
// ------------------------------------------------------------

/** Direction d'une courbe près d'un de ses bouts, hors de l'arrondi du coin */
function tangenteLocale(pts: Pt[], auDebut: boolean, garde: number): Droite | null {
  const p = auDebut ? pts : [...pts].reverse();
  let a = 0;
  let s = 0;
  while (a < p.length - 1 && s < garde) {
    s += dist(p[a], p[a + 1]);
    a++;
  }
  let b = a;
  let l = 0;
  while (b < p.length - 1 && l < 3) {
    l += dist(p[b], p[b + 1]);
    b++;
  }
  if (b - a < 2 || l < 1.5) return null;
  return droiteAjustee(p, a, b);
}

/** Jusqu'où le vrai coin peut se trouver du point relevé, selon l'angle du virage */
const porteeCoin = (angle: number) => Math.min(6, 0.6 / Math.max(0.1, Math.cos(Math.abs(angle) / 2)) + 0.6);

/**
 * Point(s) où deux éléments se rejoignent. Un seul point, sauf au bout d'un
 * trait fin : ses deux bords font demi-tour sans se croiser, le bout est alors
 * coupé d'équerre (deux points).
 */
function pointsDeJonction(avant: Element, apres: Element, nature: Jonction, r: Reglages): Pt[] {
  const releve = apres.pts[0];
  if (nature === 'noeud') return [releve];
  if (nature === 'lisse') {
    // deux droites bout à bout (un angle très ouvert, passé sous le seuil des coins) : leur rencontre
    const x = avant.ligne && apres.ligne ? croiser(avant.ligne, apres.ligne) : null;
    if (x && dist(x, releve) <= 1) return [x];
    const ligne = avant.ligne ?? apres.ligne;
    return [ligne ? projeter(ligne, releve) : releve];
  }
  // coin : la rencontre des deux côtés, prolongés par-dessus l'arrondi de l'image
  const la = avant.ligne ?? (avant.genre === 'courbe' ? tangenteLocale(avant.pts, false, r.garde) : null);
  const lb = apres.ligne ?? (apres.genre === 'courbe' ? tangenteLocale(apres.pts, true, r.garde) : null);
  if (la && lb) {
    // la tangente d'une courbe est lue en s'éloignant du coin : on la remet dans le sens du parcours
    const da = avant.ligne ? la.d : { x: -la.d.x, y: -la.d.y };
    const x = croiser(la, lb);
    // (la tangente d'une courbe, lue sur 3 px, est moins sûre qu'une droite : on s'y fie de moins loin)
    const portee = porteeCoin(virage(da.x, da.y, lb.d.x, lb.d.y));
    if (x) {
      // distance de la rencontre au relevé : au point du relevé le plus proche, autour du coin
      let ecart = dist(x, releve);
      for (let k = 2, s = 0; k <= avant.pts.length && s <= r.garde + 1; k++) {
        const q = avant.pts[avant.pts.length - k];
        s += dist(q, avant.pts[avant.pts.length - k + 1]);
        ecart = Math.min(ecart, dist(x, q));
      }
      for (let k = 1, s = 0; k < apres.pts.length && s <= r.garde + 1; k++) {
        s += dist(apres.pts[k], apres.pts[k - 1]);
        ecart = Math.min(ecart, dist(x, apres.pts[k]));
      }
      if (ecart <= (avant.ligne && apres.ligne ? portee : Math.min(0.8, portee))) return [x];
    }
    if (avant.ligne && apres.ligne && da.x * lb.d.x + da.y * lb.d.y >= -0.9) {
      // les deux droites se croisent trop loin du relevé : ce n'est pas un coin vif mais un petit
      // arrondi ; on garde les points relevés entre les deux droites
      const conge: Pt[] = [];
      let k = avant.pts.length - 1;
      for (let s = 0; k > 0 && s < r.garde; k--) s += dist(avant.pts[k], avant.pts[k - 1]);
      conge.push(projeter(la, avant.pts[k]));
      for (k++; k < avant.pts.length; k++) conge.push(avant.pts[k]);
      k = 0;
      for (let s = 0; k < apres.pts.length - 1 && s < r.garde; k++) s += dist(apres.pts[k], apres.pts[k + 1]);
      for (let i = 1; i < k; i++) conge.push(apres.pts[i]);
      conge.push(projeter(lb, apres.pts[k]));
      return conge;
    }
    if (da.x * lb.d.x + da.y * lb.d.y < -0.9) {
      // demi-tour : le point relevé le plus avancé donne la position du bout
      let loin = releve;
      let max = -Infinity;
      const voir = (pts: Pt[], auDebut: boolean) => {
        for (let k = 0, s = 0; k < pts.length && s <= r.garde + 1; k++) {
          const q = auDebut ? pts[k] : pts[pts.length - 1 - k];
          if (k > 0) s += dist(q, auDebut ? pts[k - 1] : pts[pts.length - k]);
          const t = q.x * da.x + q.y * da.y;
          if (t > max) {
            max = t;
            loin = q;
          }
        }
      };
      voir(avant.pts, false);
      voir(apres.pts, true);
      return [projeter(la, loin), projeter(lb, loin)];
    }
  }
  if (avant.ligne && !apres.ligne) return [projeter(avant.ligne, releve)];
  if (apres.ligne && !avant.ligne) return [projeter(apres.ligne, releve)];
  return [releve];
}

/** Direction de départ d'une courbe libre : vers le point situé à 2,5 px du bout */
function directionLibre(d: Pt[], auDebut: boolean): Pt {
  const n = d.length;
  const o = auDebut ? d[0] : d[n - 1];
  for (let k = 1; k < n; k++) {
    const q = auDebut ? d[k] : d[n - 1 - k];
    if (dist(o, q) >= 2.5 || k === n - 1) return unite(q.x - o.x, q.y - o.y);
  }
  return { x: 1, y: 0 };
}

function tracerCourbe(e: Element, a: Pt, b: Pt, natureFin: Jonction, avant: Element | null, apres: Element | null, r: Reglages, sortie: Pt[]): void {
  // points fiables entre les deux jonctions
  const pts = e.pts;
  const n = pts.length;
  let i0 = 1;
  let i1 = n - 2;
  // Près d'un coin, l'image arrondit. Près d'une droite, la courbe la rejoint insensiblement : les
  // derniers points relevés y arrivent par paliers quand l'image est lissée grossièrement — la
  // courbe s'y raccorde d'elle-même, tangente à la droite.
  if (e.debut !== 'lisse' || avant?.ligne) for (let s = dist(pts[0], pts[1]); i0 < n - 1 && s < r.garde; i0++) s += dist(pts[i0], pts[i0 + 1]);
  if (natureFin !== 'lisse' || apres?.ligne) for (let s = dist(pts[n - 1], pts[n - 2]); i1 > 0 && s < r.garde; i1--) s += dist(pts[i1], pts[i1 - 1]);
  const d: Pt[] = [a];
  for (let i = i0; i <= i1; i++) if (dist(pts[i], d[d.length - 1]) > 0.05) d.push(pts[i]);
  while (d.length > 1 && dist(d[d.length - 1], b) <= 0.05) d.pop();
  d.push(b);
  if (d.length < 3) {
    sortie.push(a);
    return;
  }
  const t1 = e.debut === 'lisse' && avant?.ligne ? avant.ligne.d : directionLibre(d, true);
  const t2 = natureFin === 'lisse' && apres?.ligne ? { x: -apres.ligne.d.x, y: -apres.ligne.d.y } : directionLibre(d, false);
  const courbes: Bezier[] = [];
  // une courbe aux points heurtés (lissage grossier de l'image) est suivie de moins près
  ajusterBezier(d, t1, t2, Math.max(r.tolCourbe, estimerGrain([d])), courbes);
  echantillonner(courbes, sortie);
}

/** Boucle sans coin ni partie droite : une seule courbe, refermée sans cassure */
function boucleLisse(p: Pt[], r: Reglages): Pt[] {
  const n = p.length;
  const d = [...p, p[0]];
  const k = Math.min(2, (n - 1) >> 1);
  const t = unite(p[k % n].x - p[(n - k) % n].x, p[k % n].y - p[(n - k) % n].y);
  const courbes: Bezier[] = [];
  ajusterBezier(d, t, { x: -t.x, y: -t.y }, r.tolCourbe, courbes);
  const sortie: Pt[] = [];
  echantillonner(courbes, sortie);
  return sortie;
}

/**
 * Met au propre un contour relevé. `ferme` : le dernier point rejoint le
 * premier. Ouvert : les deux bouts sont des points imposés (nœuds où plusieurs
 * contours se rejoignent), rendus tels quels. `grain` : bruit du relevé, en
 * pixels (voir `estimerGrain`).
 */
export function mettreAuPropre(points: Pt[], ferme: boolean, grain = GRAIN_NET, unite = 1): Pt[] {
  if (unite !== 1) {
    // image agrandie avant l'analyse : on raisonne en pixels de l'image d'origine
    // (c'est à cette échelle que les coins sont arrondis et les bords étalés)
    const reduit = points.map((q) => ({ x: q.x / unite, y: q.y / unite }));
    return mettreAuPropre(reduit, ferme, grain, 1).map((q) => ({ x: q.x * unite, y: q.y * unite }));
  }
  const r = reglages(grain);
  let p = sansDoublons(points, ferme);
  if (p.length < (ferme ? 6 : 3)) return p;
  if (r.lissage > 0) p = adoucir(p, ferme, r.lissage);
  else p = sansPointes(p, ferme, 0.08);
  const n = p.length;
  const coins = chercherCoins(new Releve(p, ferme), r);

  let elements: Element[] = [];
  if (ferme && coins.length === 0) {
    // boucle lisse : on la fait partir d'un endroit qui tourne (jamais du milieu d'un côté droit)
    const essai = briser([...p, p[0]], 0, n, r.tolDroite);
    let depart = 0;
    let fort = -1;
    for (let j = 1; j + 1 < essai.length; j++) {
      const a = p[essai[j - 1] % n];
      const b = p[essai[j] % n];
      const c = p[essai[j + 1] % n];
      const v = Math.abs(virage(b.x - a.x, b.y - a.y, c.x - b.x, c.y - b.y));
      if (v > fort) {
        fort = v;
        depart = essai[j];
      }
    }
    const tourne = [...p.slice(depart), ...p.slice(0, depart)];
    elements = decouper([...tourne, tourne[0]], 'lisse', 'lisse', r, true);
    if (!elements.some((e) => e.genre === 'droite')) return boucleLisse(tourne, r);
    // la boucle commence par une courbe et finit par une courbe : c'est la même
    const premier = elements[0];
    const dernier = elements[elements.length - 1];
    if (elements.length > 2 && premier.genre === 'courbe' && dernier.genre === 'courbe') {
      elements.pop();
      elements[0] = { genre: 'courbe', pts: [...dernier.pts, ...premier.pts.slice(1)], debut: 'lisse' };
    }
    elements[0].debut = 'lisse';
  } else {
    let bornes: number[];
    let suite = p;
    if (ferme) {
      const c0 = coins[0];
      suite = [...p.slice(c0), ...p.slice(0, c0), p[c0]];
      bornes = [...coins.map((c) => c - c0), n];
    } else bornes = [0, ...coins.filter((c) => c > 0 && c < n - 1), n - 1];
    for (let j = 0; j + 1 < bornes.length; j++) {
      const debut: Jonction = !ferme && j === 0 ? 'noeud' : 'coin';
      const fin: Jonction = !ferme && j + 2 === bornes.length ? 'noeud' : 'coin';
      elements.push(...decouper(suite.slice(bornes[j], bornes[j + 1] + 1), debut, fin, r));
    }
  }

  // points de jonction, puis tracé de chaque élément (du dernier point de sa jonction de départ au premier de la suivante)
  const E = elements.length;
  // bout carré d'un trait (deux coins trop proches pour que le petit côté soit mesuré) : entre deux
  // bords qui font demi-tour, il est coupé d'équerre, au point relevé le plus avancé
  const bouts = new Map<number, Pt[]>();
  for (let j = 0; j < E; j++) {
    const e = elements[j];
    if (e.genre !== 'corde' || e.debut !== 'coin' || (!ferme && (j === 0 || j === E - 1))) continue;
    const la = elements[(j - 1 + E) % E].ligne;
    const lb = elements[(j + 1) % E].ligne;
    if (!la || !lb || elements[(j + 1) % E].debut !== 'coin' || la.d.x * lb.d.x + la.d.y * lb.d.y > -0.9) continue;
    let loin = e.pts[0];
    for (const q of e.pts) if ((q.x - loin.x) * la.d.x + (q.y - loin.y) * la.d.y > 0) loin = q;
    bouts.set(j, [projeter(la, loin)]);
    bouts.set((j + 1) % E, [projeter(lb, loin)]);
  }
  const jonctions: Pt[][] = [];
  for (let j = 0; j < E; j++) {
    if (j === 0 && !ferme) jonctions.push([elements[0].pts[0]]);
    else jonctions.push(bouts.get(j) ?? pointsDeJonction(elements[(j - 1 + E) % E], elements[j], elements[j].debut, r));
  }
  const fin = ferme ? jonctions[0] : [elements[E - 1].pts[elements[E - 1].pts.length - 1]];
  const sortie: Pt[] = [];
  for (let j = 0; j < E; j++) {
    const e = elements[j];
    const depart = jonctions[j];
    sortie.push(...depart);
    if (e.genre !== 'courbe') continue;
    const a = depart[depart.length - 1];
    const b = (j + 1 < E ? jonctions[j + 1] : fin)[0];
    const natureFin: Jonction = j + 1 < E ? elements[j + 1].debut : ferme ? elements[0].debut : 'noeud';
    tracerCourbe(e, a, b, natureFin, ferme || j > 0 ? elements[(j - 1 + E) % E] : null, ferme || j + 1 < E ? elements[(j + 1) % E] : null, r, sortie);
  }
  if (!ferme) sortie.push(...fin);
  const propre = sansDoublons(sortie, ferme, 0.02);
  // le nœud d'arrivée reste exactement à sa place (d'autres contours y aboutissent)
  if (!ferme) propre[propre.length - 1] = fin[0];
  return propre;
}
