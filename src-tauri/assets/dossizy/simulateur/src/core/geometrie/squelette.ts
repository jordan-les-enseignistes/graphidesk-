// ============================================================
// Squelette : l'axe de chaque trait d'une forme pleine
// ============================================================
// Sert au néon : une lettre bâton devient UN tube, au milieu de son trait.
// Méthode : la forme est tramée (grille de pixels), amincie jusqu'à son axe,
// l'axe est lu comme un réseau de branches et de carrefours, puis nettoyé avec
// la demi-largeur du trait (distance au contour) :
//   - les barbes qui filent vers un angle de la forme sont retirées ;
//   - deux carrefours voisins n'en font qu'un (croisement d'un X) ;
//   - à un carrefour, l'axe « creuse » vers le coin : les branches y sont
//     redressées et se rejoignent là où leurs droites se croisent ;
//   - un bout de trait est prolongé jusqu'à `garde` du contour ;
//   - les branches sont lissées : un tube souple ne fait pas d'angle vif.
// Tout est dans l'unité de la région (mm, ou unités du dessin).
import type { Pt, Region } from './polygones';

export interface Branche {
  points: Pt[];
  /** demi-largeur du trait en chaque point (distance au contour) */
  rayons: number[];
  ferme: boolean;
  /** vrai si ce bout est une fin de trait, faux s'il arrive sur un carrefour */
  libreDebut: boolean;
  libreFin: boolean;
}

export interface Squelette {
  branches: Branche[];
  /** plus grande demi-largeur rencontrée sur l'axe */
  rayonMax: number;
  /** longueur totale de l'axe */
  longueur: number;
  /** vrai si la forme dépasse `rayonLimite` : aucune branche n'est rendue */
  tropLarge: boolean;
}

export interface OptionsSquelette {
  /** taille d'un pixel de la trame */
  pas: number;
  /** un bout de trait s'arrête à cette distance du contour */
  garde: number;
  /** rayon du lissage (écart type) */
  lissage: number;
  /** au-delà de cette demi-largeur la forme n'est pas un trait : son axe n'est pas cherché (`tropLarge`) */
  rayonLimite?: number;
}

// ------------------------------------------------------------
// Chemins : longueur, échantillonnage régulier, lissage, allègement
// ------------------------------------------------------------

export function longueurChemin(points: Pt[], ferme: boolean): number {
  let s = 0;
  for (let i = 1; i < points.length; i++) s += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  if (ferme && points.length > 1) s += Math.hypot(points[0].x - points[points.length - 1].x, points[0].y - points[points.length - 1].y);
  return s;
}

/** Points régulièrement espacés le long du chemin (les deux bouts d'un chemin ouvert sont conservés) */
export function reechantillonner(points: Pt[], ferme: boolean, pas: number): Pt[] {
  const total = longueurChemin(points, ferme);
  if (points.length < 2 || total < 1e-9) return points.slice(0, 1);
  const n = Math.max(ferme ? 3 : 1, Math.round(total / pas));
  const ecart = total / n;
  const source = ferme ? [...points, points[0]] : points;
  const sortie: Pt[] = [];
  let i = 0;
  let debut = 0;
  let segment = Math.hypot(source[1].x - source[0].x, source[1].y - source[0].y);
  const nb = ferme ? n : n + 1;
  for (let k = 0; k < nb; k++) {
    const s = Math.min(total, k * ecart);
    while (i < source.length - 2 && debut + segment < s) {
      debut += segment;
      i++;
      segment = Math.hypot(source[i + 1].x - source[i].x, source[i + 1].y - source[i].y);
    }
    const t = segment > 1e-12 ? Math.min(1, Math.max(0, (s - debut) / segment)) : 0;
    sortie.push({ x: source[i].x + (source[i + 1].x - source[i].x) * t, y: source[i].y + (source[i + 1].y - source[i].y) * t });
  }
  return sortie;
}

/**
 * Lissage gaussien le long d'un chemin échantillonné régulièrement (`sigma` en
 * nombre de points). Les deux bouts d'un chemin ouvert ne bougent pas.
 */
export function lisser(points: Pt[], ferme: boolean, sigma: number): Pt[] {
  const n = points.length;
  if (n < 3 || sigma < 0.2) return points.map((p) => ({ ...p }));
  const portee = Math.min(Math.ceil(sigma * 3), ferme ? Math.floor((n - 1) / 2) : n - 1);
  const poids: number[] = [];
  for (let k = -portee; k <= portee; k++) poids.push(Math.exp((-k * k) / (2 * sigma * sigma)));
  const sortie: Pt[] = [];
  for (let i = 0; i < n; i++) {
    let x = 0;
    let y = 0;
    let total = 0;
    for (let k = -portee; k <= portee; k++) {
      let j = i + k;
      let px: number;
      let py: number;
      if (ferme) {
        j = ((j % n) + n) % n;
        px = points[j].x;
        py = points[j].y;
      } else if (j < 0) {
        // au-delà d'un bout : le chemin est prolongé par symétrie, le bout reste donc en place
        px = 2 * points[0].x - points[Math.min(n - 1, -j)].x;
        py = 2 * points[0].y - points[Math.min(n - 1, -j)].y;
      } else if (j > n - 1) {
        const m = Math.max(0, 2 * (n - 1) - j);
        px = 2 * points[n - 1].x - points[m].x;
        py = 2 * points[n - 1].y - points[m].y;
      } else {
        px = points[j].x;
        py = points[j].y;
      }
      const w = poids[k + portee];
      x += px * w;
      y += py * w;
      total += w;
    }
    sortie.push({ x: x / total, y: y / total });
  }
  return sortie;
}

function ecartADroite(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  if (l2 < 1e-18) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

function allegerOuvert(points: Pt[], tolerance: number): Pt[] {
  const n = points.length;
  if (n < 3) return points.slice();
  const garde = new Uint8Array(n);
  garde[0] = garde[n - 1] = 1;
  const pile: [number, number][] = [[0, n - 1]];
  while (pile.length) {
    const [a, b] = pile.pop()!;
    let iMax = -1;
    let dMax = tolerance;
    for (let i = a + 1; i < b; i++) {
      const d = ecartADroite(points[i], points[a], points[b]);
      if (d > dMax) {
        dMax = d;
        iMax = i;
      }
    }
    if (iMax > 0) {
      garde[iMax] = 1;
      pile.push([a, iMax], [iMax, b]);
    }
  }
  return points.filter((_, i) => garde[i]);
}

/**
 * Retire les points inutiles (l'écart au chemin d'origine reste sous `tolerance`).
 * ⚠ Un contour fermé est coupé en deux avant d'être allégé : d'un seul bloc, ses
 * deux bouts sont le même point et il se réduirait à ce point.
 */
export function alleger(points: Pt[], ferme: boolean, tolerance: number): Pt[] {
  if (!ferme) return allegerOuvert(points, tolerance);
  const n = points.length;
  if (n < 5) return points.slice();
  // on coupe au point le plus éloigné du premier
  let loin = 1;
  let dLoin = 0;
  for (let i = 1; i < n; i++) {
    const d = Math.hypot(points[i].x - points[0].x, points[i].y - points[0].y);
    if (d > dLoin) {
      dLoin = d;
      loin = i;
    }
  }
  const a = allegerOuvert(points.slice(0, loin + 1), tolerance);
  const b = allegerOuvert([...points.slice(loin), points[0]], tolerance);
  return [...a.slice(0, -1), ...b.slice(0, -1)];
}

// ------------------------------------------------------------
// Trame, distances, amincissement
// ------------------------------------------------------------

interface Trame {
  l: number;
  h: number;
  x0: number;
  y0: number;
  pas: number;
  /** 1 = dans la forme */
  plein: Uint8Array;
}

function tramer(region: Region, pas: number): Trame {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of region.ext) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const MARGE = 2;
  const l = Math.ceil((maxX - minX) / pas) + 2 * MARGE + 1;
  const h = Math.ceil((maxY - minY) / pas) + 2 * MARGE + 1;
  const x0 = minX - MARGE * pas;
  const y0 = minY - MARGE * pas;
  const plein = new Uint8Array(l * h);
  // remplissage par lignes : chaque arête note où elle croise le milieu des rangées
  const croisements: number[][] = Array.from({ length: h }, () => []);
  for (const anneau of [region.ext, ...region.trous]) {
    for (let i = 0, j = anneau.length - 1; i < anneau.length; j = i++) {
      const a = anneau[j];
      const b = anneau[i];
      if (a.y === b.y) continue;
      const bas = Math.min(a.y, b.y);
      const haut = Math.max(a.y, b.y);
      const jMin = Math.max(0, Math.ceil((bas - y0) / pas - 0.5));
      const jMax = Math.min(h - 1, Math.floor((haut - y0) / pas - 0.5));
      for (let r = jMin; r <= jMax; r++) {
        const y = y0 + (r + 0.5) * pas;
        if (y < bas || y >= haut) continue;
        croisements[r].push(a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x));
      }
    }
  }
  for (let r = 0; r < h; r++) {
    const c = croisements[r].sort((u, v) => u - v);
    for (let k = 0; k + 1 < c.length; k += 2) {
      const iMin = Math.max(0, Math.ceil((c[k] - x0) / pas - 0.5));
      const iMax = Math.min(l - 1, Math.floor((c[k + 1] - x0) / pas - 0.5));
      for (let i = iMin; i <= iMax; i++) plein[r * l + i] = 1;
    }
  }
  return { l, h, x0, y0, pas, plein };
}

/**
 * Bouche les poches de la trame plus petites que `tailleMax` pixels. Un creux
 * très étroit (entre le fût et l'arche d'un n) se referme par endroits quand
 * on le trame : il reste un pixel vide entouré de matière, dont l'axe ferait
 * le tour par une boucle minuscule.
 */
function boucherLesPoches(t: Trame, tailleMax: number): void {
  const { l, h, plein } = t;
  const vu = new Uint8Array(l * h);
  // le dehors : tout le vide relié au bord de la trame (la marge le garantit d'un seul tenant)
  const pile = [0];
  vu[0] = 1;
  while (pile.length) {
    const i = pile.pop()!;
    const x = i % l;
    const y = (i - x) / l;
    for (const v of [x > 0 ? i - 1 : -1, x < l - 1 ? i + 1 : -1, y > 0 ? i - l : -1, y < h - 1 ? i + l : -1]) {
      if (v >= 0 && !vu[v] && !plein[v]) {
        vu[v] = 1;
        pile.push(v);
      }
    }
  }
  for (let i = 0; i < l * h; i++) {
    if (plein[i] || vu[i]) continue;
    const poche = [i];
    vu[i] = 1;
    for (let k = 0; k < poche.length; k++) {
      const c = poche[k];
      for (const v of [c - 1, c + 1, c - l, c + l]) {
        if (!vu[v] && !plein[v]) {
          vu[v] = 1;
          poche.push(v);
        }
      }
    }
    if (poche.length < tailleMax) for (const c of poche) plein[c] = 1;
  }
}

/** Distance (en pixels) de chaque pixel plein au pixel vide le plus proche — transformée exacte, en deux passes */
function distances(t: Trame): Float32Array {
  const { l, h, plein } = t;
  const INFINI = 1e20;
  const n = Math.max(l, h);
  const f = new Float64Array(n);
  const d = new Float64Array(n);
  const v = new Int32Array(n);
  const z = new Float64Array(n + 1);
  const carre = new Float64Array(l * h);
  for (let i = 0; i < l * h; i++) carre[i] = plein[i] ? INFINI : 0;
  const passe = (longueur: number) => {
    let k = 0;
    v[0] = 0;
    z[0] = -INFINI;
    z[1] = INFINI;
    for (let q = 1; q < longueur; q++) {
      let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (s <= z[k]) {
        k--;
        s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      }
      k++;
      v[k] = q;
      z[k] = s;
      z[k + 1] = INFINI;
    }
    k = 0;
    for (let q = 0; q < longueur; q++) {
      while (z[k + 1] < q) k++;
      d[q] = (q - v[k]) * (q - v[k]) + f[v[k]];
    }
  };
  for (let x = 0; x < l; x++) {
    for (let y = 0; y < h; y++) f[y] = carre[y * l + x];
    passe(h);
    for (let y = 0; y < h; y++) carre[y * l + x] = d[y];
  }
  const sortie = new Float32Array(l * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < l; x++) f[x] = carre[y * l + x];
    passe(l);
    for (let x = 0; x < l; x++) sortie[y * l + x] = Math.sqrt(d[x]);
  }
  return sortie;
}

/**
 * Amincissement de Zhang-Suen : la forme est rongée par ses bords jusqu'à ne
 * laisser que son axe. Seuls les pixels du BORD sont examinés à chaque passe
 * (un pixel entouré de matière ne peut pas partir) : le temps dépend du
 * pourtour de la forme, pas de sa surface.
 */
function amincir(t: Trame): Uint8Array {
  const { l } = t;
  const px = t.plein.slice();
  const auBord = new Uint8Array(px.length);
  let bord: number[] = [];
  const autour = [-l - 1, -l, -l + 1, -1, 1, l - 1, l, l + 1];
  for (let i = 0; i < px.length; i++) {
    if (!px[i]) continue;
    if (px[i - l] && px[i + l] && px[i - 1] && px[i + 1] && px[i - l - 1] && px[i - l + 1] && px[i + l - 1] && px[i + l + 1]) continue;
    auBord[i] = 1;
    bord.push(i);
  }
  const retires: number[] = [];
  let change = true;
  while (change) {
    change = false;
    for (let passe = 0; passe < 2; passe++) {
      retires.length = 0;
      for (const i of bord) {
        if (!px[i]) continue;
        const p2 = px[i - l];
        const p3 = px[i - l + 1];
        const p4 = px[i + 1];
        const p5 = px[i + l + 1];
        const p6 = px[i + l];
        const p7 = px[i + l - 1];
        const p8 = px[i - 1];
        const p9 = px[i - l - 1];
        const voisins = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
        if (voisins < 2 || voisins > 6) continue;
        const passages =
          (p2 === 0 && p3 === 1 ? 1 : 0) +
          (p3 === 0 && p4 === 1 ? 1 : 0) +
          (p4 === 0 && p5 === 1 ? 1 : 0) +
          (p5 === 0 && p6 === 1 ? 1 : 0) +
          (p6 === 0 && p7 === 1 ? 1 : 0) +
          (p7 === 0 && p8 === 1 ? 1 : 0) +
          (p8 === 0 && p9 === 1 ? 1 : 0) +
          (p9 === 0 && p2 === 1 ? 1 : 0);
        if (passages !== 1) continue;
        if (passe === 0 ? p2 * p4 * p6 === 0 && p4 * p6 * p8 === 0 : p2 * p4 * p8 === 0 && p2 * p6 * p8 === 0) retires.push(i);
      }
      if (retires.length === 0) continue;
      change = true;
      for (const i of retires) px[i] = 0;
      // les voisins d'un pixel parti sont maintenant au bord
      for (const i of retires) {
        for (const d of autour) {
          const v = i + d;
          if (px[v] && !auBord[v]) {
            auBord[v] = 1;
            bord.push(v);
          }
        }
      }
    }
    if (change) bord = bord.filter((i) => px[i]);
  }
  return px;
}

// ------------------------------------------------------------
// Réseau de branches
// ------------------------------------------------------------

interface Noeud {
  x: number;
  y: number;
  /** demi-largeur du trait au nœud */
  r: number;
}

interface Arc {
  a: number;
  b: number;
  /** du nœud a au nœud b, centres des nœuds compris */
  pts: Pt[];
  ferme: boolean;
  mort: boolean;
}

const dist = (p: Pt, q: Pt) => Math.hypot(p.x - q.x, p.y - q.y);

/** Point à l'abscisse `s` d'un chemin ouvert */
function pointA(pts: Pt[], s: number): Pt {
  let reste = s;
  for (let i = 1; i < pts.length; i++) {
    const d = dist(pts[i], pts[i - 1]);
    if (reste <= d && d > 0) {
      const t = reste / d;
      return { x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t, y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * t };
    }
    reste -= d;
  }
  return { ...pts[pts.length - 1] };
}

/** Le chemin privé de son début, sur la longueur `s` (il repart du point exact à cette abscisse) */
function apres(pts: Pt[], s: number): Pt[] {
  let reste = s;
  for (let i = 1; i < pts.length; i++) {
    const d = dist(pts[i], pts[i - 1]);
    if (reste < d) {
      const t = reste / d;
      return [{ x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t, y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * t }, ...pts.slice(i)];
    }
    reste -= d;
  }
  return [{ ...pts[pts.length - 1] }];
}

export function squelette(region: Region, o: OptionsSquelette): Squelette {
  const trame = tramer(region, o.pas);
  const { l, h, x0, y0, pas } = trame;
  // une poche plus petite que la section d'un tube n'est pas un trou
  boucherLesPoches(trame, Math.max(4, 0.8 * ((2 * o.garde) / pas) ** 2));
  const eloignement = distances(trame);
  if (o.rayonLimite !== undefined) {
    let maxi = 0;
    for (let i = 0; i < eloignement.length; i++) if (eloignement[i] > maxi) maxi = eloignement[i];
    const rayon = Math.max(0, maxi - 0.5) * pas;
    if (rayon > o.rayonLimite) return { branches: [], rayonMax: rayon, longueur: 0, tropLarge: true };
  }
  const axe = amincir(trame);

  /** demi-largeur du trait en un point (distance au contour) */
  const rayonEn = (x: number, y: number): number => {
    const fx = Math.max(0, Math.min(l - 1.001, (x - x0) / pas - 0.5));
    const fy = Math.max(0, Math.min(h - 1.001, (y - y0) / pas - 0.5));
    const i = Math.floor(fx);
    const j = Math.floor(fy);
    const u = fx - i;
    const v = fy - j;
    const k = j * l + i;
    const d = eloignement[k] * (1 - u) * (1 - v) + eloignement[k + 1] * u * (1 - v) + eloignement[k + l] * (1 - u) * v + eloignement[k + l + 1] * u * v;
    return Math.max(0, d - 0.5) * pas;
  };
  const centre = (k: number): Pt => ({ x: x0 + ((k % l) + 0.5) * pas, y: y0 + (Math.floor(k / l) + 0.5) * pas });

  // --- voisinage : deux pixels en diagonale ne sont voisins que s'ils ne le sont pas déjà par un côté ---
  const pixels: number[] = [];
  for (let k = 0; k < axe.length; k++) if (axe[k]) pixels.push(k);
  const voisins = new Map<number, number[]>();
  for (const k of pixels) {
    const v: number[] = [];
    if (axe[k - 1]) v.push(k - 1);
    if (axe[k + 1]) v.push(k + 1);
    if (axe[k - l]) v.push(k - l);
    if (axe[k + l]) v.push(k + l);
    for (const dy of [-l, l]) for (const dx of [-1, 1]) if (axe[k + dy + dx] && !axe[k + dy] && !axe[k + dx]) v.push(k + dy + dx);
    voisins.set(k, v);
  }

  // --- nœuds : bouts (1 voisin) et carrefours (3 voisins ou plus, les pixels jointifs n'en font qu'un) ---
  const noeuds: Noeud[] = [];
  const noeudDe = new Map<number, number>();
  const isoles: Pt[] = [];
  for (const k of pixels) {
    const degre = voisins.get(k)!.length;
    if (degre === 0) isoles.push(centre(k));
    if (degre === 1) {
      const c = centre(k);
      noeudDe.set(k, noeuds.length);
      noeuds.push({ x: c.x, y: c.y, r: rayonEn(c.x, c.y) });
    }
  }
  for (const k of pixels) {
    if (voisins.get(k)!.length < 3 || noeudDe.has(k)) continue;
    const id = noeuds.length;
    const amas: number[] = [];
    const pile = [k];
    noeudDe.set(k, id);
    while (pile.length) {
      const c = pile.pop()!;
      amas.push(c);
      for (const v of voisins.get(c)!) {
        if (voisins.get(v)!.length >= 3 && !noeudDe.has(v)) {
          noeudDe.set(v, id);
          pile.push(v);
        }
      }
    }
    let sx = 0;
    let sy = 0;
    for (const c of amas) {
      const p = centre(c);
      sx += p.x;
      sy += p.y;
    }
    noeuds.push({ x: sx / amas.length, y: sy / amas.length, r: rayonEn(sx / amas.length, sy / amas.length) });
  }

  // --- arcs : d'un nœud à l'autre, le long des pixels à deux voisins ---
  let arcs: Arc[] = [];
  const vus = new Set<number>();
  const liens = new Set<string>();
  for (const [k, id] of noeudDe) {
    for (const q of voisins.get(k)!) {
      const autre = noeudDe.get(q);
      if (autre === id) continue;
      if (autre !== undefined) {
        const cle = Math.min(k, q) + '/' + Math.max(k, q);
        if (liens.has(cle)) continue;
        liens.add(cle);
        arcs.push({ a: id, b: autre, pts: [{ x: noeuds[id].x, y: noeuds[id].y }, { x: noeuds[autre].x, y: noeuds[autre].y }], ferme: false, mort: false });
        continue;
      }
      if (vus.has(q)) continue;
      const pts: Pt[] = [{ x: noeuds[id].x, y: noeuds[id].y }];
      let avant = k;
      let courant = q;
      while (!noeudDe.has(courant)) {
        vus.add(courant);
        pts.push(centre(courant));
        const suite: number | undefined = voisins.get(courant)!.find((v) => v !== avant);
        if (suite === undefined) break;
        avant = courant;
        courant = suite;
      }
      const fin = noeudDe.get(courant);
      if (fin === undefined) continue;
      pts.push({ x: noeuds[fin].x, y: noeuds[fin].y });
      arcs.push({ a: id, b: fin, pts, ferme: false, mort: false });
    }
  }
  // boucles sans aucun nœud (l'axe d'un O)
  for (const k of pixels) {
    if (vus.has(k) || noeudDe.has(k) || voisins.get(k)!.length !== 2) continue;
    const pts: Pt[] = [];
    let avant = -1;
    let courant = k;
    while (!vus.has(courant)) {
      vus.add(courant);
      pts.push(centre(courant));
      const suite: number | undefined = voisins.get(courant)!.find((v) => v !== avant && !vus.has(v));
      if (suite === undefined) break;
      avant = courant;
      courant = suite;
    }
    if (pts.length >= 3) arcs.push({ a: -1, b: -1, pts, ferme: true, mort: false });
  }

  const degres = (): Int32Array => {
    const d = new Int32Array(noeuds.length);
    for (const arc of arcs) {
      if (arc.mort || arc.ferme) continue;
      d[arc.a]++;
      d[arc.b]++;
    }
    return d;
  };

  /** Un nœud qui n'a plus que deux branches n'est plus un carrefour : elles n'en font qu'une */
  const fusionner = (): void => {
    for (let garde = 0; garde < 1000; garde++) {
      const d = degres();
      let fait = false;
      for (let n = 0; n < noeuds.length && !fait; n++) {
        if (d[n] !== 2) continue;
        const lies = arcs.filter((x) => !x.mort && !x.ferme && (x.a === n || x.b === n));
        if (lies.length === 1) {
          // une boucle qui part du nœud et y revient
          lies[0].ferme = true;
          lies[0].pts = lies[0].pts.slice(0, -1);
          lies[0].a = lies[0].b = -1;
          fait = true;
        } else if (lies.length === 2) {
          const [u, v] = lies;
          const pu = u.b === n ? u.pts : u.pts.slice().reverse();
          const pv = v.a === n ? v.pts : v.pts.slice().reverse();
          const debut = u.b === n ? u.a : u.b;
          const fin = v.a === n ? v.b : v.a;
          u.mort = v.mort = true;
          arcs.push({ a: debut, b: fin, pts: [...pu, ...pv.slice(1)], ferme: false, mort: false });
          fait = true;
        }
      }
      if (!fait) break;
    }
    arcs = arcs.filter((x) => !x.mort);
  };

  /** Une boucle minuscule accrochée à un carrefour est un défaut de l'amincissement, pas un trait */
  const retirerBouclesNaines = (): void => {
    arcs = arcs.filter((x) => x.ferme || x.a !== x.b || longueurChemin(x.pts, false) > 3 * Math.max(noeuds[x.a].r, pas));
  };
  retirerBouclesNaines();
  fusionner();

  const dedans = (x: number, y: number): boolean => {
    const i = Math.floor((x - x0) / pas);
    const j = Math.floor((y - y0) / pas);
    return i >= 0 && j >= 0 && i < l && j < h && trame.plein[j * l + i] === 1;
  };
  /** Les branches qui partent d'un nœud, chacune lue à partir de lui */
  const depuis = (n: number): { arc: Arc; debut: boolean; pts: Pt[]; longueur: number; autre: number }[] => {
    const liste: { arc: Arc; debut: boolean; pts: Pt[]; longueur: number; autre: number }[] = [];
    for (const arc of arcs) {
      if (arc.mort || arc.ferme) continue;
      for (const debut of [true, false]) {
        if ((debut ? arc.a : arc.b) !== n) continue;
        const pts = debut ? arc.pts : arc.pts.slice().reverse();
        liste.push({ arc, debut, pts, longueur: longueurChemin(pts, false), autre: debut ? arc.b : arc.a });
      }
    }
    return liste;
  };
  const direction = (a: Pt, b: Pt): Pt | null => {
    const l2 = dist(a, b);
    return l2 < 1e-9 ? null : { x: (b.x - a.x) / l2, y: (b.y - a.y) / l2 };
  };

  // --- barbes ---
  // Une branche qui se termine n'est pas toujours un trait. Elle est retirée si :
  //   - elle ne sort presque pas de l'épaisseur du carrefour ;
  //   - elle s'amincit jusqu'à rien : elle file vers un angle de la forme ;
  //   - son bout est PLUS large qu'un trait : elle s'avance dans l'épaisseur de
  //     deux traits qui se rejoignent (le creux entre le fût et l'arche d'un n) ;
  //   - elles sont deux, courtes, au même carrefour : la fourche d'un bout de trait.
  for (let tour = 0; tour < 12; tour++) {
    const d = degres();
    let retire = false;
    for (let n = 0; n < noeuds.length; n++) {
      if (d[n] < 3) continue;
      const carrefour = noeuds[n];
      const R = Math.max(carrefour.r, pas);
      const branches = depuis(n);
      // largeur d'un trait autour de ce carrefour : celle des branches, prise à distance
      const largeurs = branches.map((b) => {
        const q = pointA(b.pts, Math.min(b.longueur * 0.5, 3 * R));
        return rayonEn(q.x, q.y);
      });
      const saillies = branches.map((b) => (d[b.autre] === 1 && b.autre !== n ? b.longueur + noeuds[b.autre].r - carrefour.r : Infinity));
      // fourche d'un bout de trait : trois branches, dont deux barbes courtes qui s'écartent en V
      // (les deux bras de la barre d'un t, eux, sont dans le prolongement l'un de l'autre)
      const courtes = branches.filter((_, i) => saillies[i] < 1.5 * R);
      let fourche = false;
      if (branches.length === 3 && courtes.length === 2) {
        const u = direction(courtes[0].pts[0], courtes[0].pts[courtes[0].pts.length - 1]);
        const v = direction(courtes[1].pts[0], courtes[1].pts[courtes[1].pts.length - 1]);
        fourche = !!u && !!v && u.x * v.x + u.y * v.y > -0.6;
      }
      for (let i = 0; i < branches.length; i++) {
        const b = branches[i];
        const saillie = saillies[i];
        if (b.arc.mort || saillie === Infinity) continue;
        const bout = noeuds[b.autre];
        const autres = largeurs.filter((_, j) => j !== i).sort((u, v) => u - v);
        const trait = autres[0] ?? R;
        if (saillie < 0.9 * R || (fourche && saillie < 1.5 * R) || (bout.r < 0.55 * carrefour.r && saillie < 2.5 * R) || (bout.r > 1.18 * trait && saillie < 2.2 * R)) {
          b.arc.mort = true;
          retire = true;
        }
      }
    }
    if (!retire) break;
    fusionner();
  }
  fusionner();

  // --- deux carrefours très proches n'en font qu'un ---
  for (let tour = 0; tour < 200; tour++) {
    const d = degres();
    const court = arcs.find((x) => !x.mort && !x.ferme && x.a !== x.b && d[x.a] >= 3 && d[x.b] >= 3 && longueurChemin(x.pts, false) < Math.max(noeuds[x.a].r, noeuds[x.b].r));
    if (!court) break;
    const garde = court.a;
    const absorbe = court.b;
    const mx = (noeuds[garde].x + noeuds[absorbe].x) / 2;
    const my = (noeuds[garde].y + noeuds[absorbe].y) / 2;
    noeuds[garde] = { x: mx, y: my, r: rayonEn(mx, my) };
    court.mort = true;
    for (const arc of arcs) {
      if (arc.mort || arc.ferme) continue;
      if (arc.a === absorbe) arc.a = garde;
      if (arc.b === absorbe) arc.b = garde;
      if (arc.a === garde) arc.pts[0] = { x: mx, y: my };
      if (arc.b === garde) arc.pts[arc.pts.length - 1] = { x: mx, y: my };
    }
    arcs = arcs.filter((x) => !x.mort);
  }
  retirerBouclesNaines();
  fusionner();

  // --- recentrage ---
  // L'amincissement suit la grille : son tracé zigzague d'un pixel et tire vers
  // certaines directions (l'axe d'un O en sort polygonal). Chaque point est donc
  // ramené là où les deux bords du trait sont à égale distance : de part et
  // d'autre de l'axe, la distance au contour baisse d'autant qu'on s'écarte, et
  // la différence entre les deux côtés donne l'écart à corriger.
  for (const arc of arcs) {
    const portee = 1.5 * pas;
    for (let tour = 0; tour < 2; tour++) {
      const n = arc.pts.length;
      const neufs = arc.pts.map((p) => ({ ...p }));
      for (let i = 0; i < n; i++) {
        // les nœuds restent en place
        if (!arc.ferme && (i === 0 || i === n - 1)) continue;
        const p = arc.pts[i];
        const t = direction(arc.pts[(i - 1 + n) % n], arc.pts[(i + 1) % n]);
        if (!t) continue;
        const ecart = (rayonEn(p.x - t.y * portee, p.y + t.x * portee) - rayonEn(p.x + t.y * portee, p.y - t.x * portee)) / 2;
        const s = Math.max(-portee, Math.min(portee, ecart));
        neufs[i] = { x: p.x - t.y * s, y: p.y + t.x * s };
      }
      arc.pts = lisser(neufs, arc.ferme, 1.2);
    }
  }

  // --- sommets en pointe (haut d'un N, d'un A, creux d'un W) ---
  // Deux traits s'y rejoignent en V ; l'axe, lui, les réunit bien avant la pointe
  // et n'y envoie qu'un moignon. On retrouve le sommet là où les droites des deux
  // traits se croisent, et chacun y va tout droit.
  {
    const d = degres();
    for (let n = 0; n < noeuds.length; n++) {
      if (d[n] !== 3) continue;
      const c = noeuds[n];
      const R = Math.max(c.r, pas);
      const branches = depuis(n);
      if (branches.length !== 3) continue;
      const moignons = branches.filter((b) => d[b.autre] === 1 && b.longueur + noeuds[b.autre].r - c.r < 3.2 * R);
      if (moignons.length !== 1) continue;
      const traits = branches.filter((b) => b !== moignons[0]);
      // chaque trait doit être assez long pour donner sa direction loin du carrefour
      if (traits.some((b) => b.longueur < 4.2 * R + (d[b.autre] >= 3 ? Math.max(noeuds[b.autre].r, pas) : 0))) continue;
      const appuis = traits.map((b) => pointA(b.pts, 2.2 * R));
      const sens = traits.map((b, i) => direction(appuis[i], pointA(b.pts, 4 * R)));
      const versMoignon = direction(c, moignons[0].pts[moignons[0].pts.length - 1]);
      if (!sens[0] || !sens[1] || !versMoignon) continue;
      const cosV = sens[0].x * sens[1].x + sens[0].y * sens[1].y;
      // un V : moins de 100° entre les deux traits, mais pas deux traits parallèles
      if (cosV < -0.17 || cosV > 0.985) continue;
      const bis = direction({ x: 0, y: 0 }, { x: sens[0].x + sens[1].x, y: sens[0].y + sens[1].y });
      if (!bis || versMoignon.x * bis.x + versMoignon.y * bis.y > -0.2) continue;
      // croisement des deux droites
      const det = sens[0].x * sens[1].y - sens[0].y * sens[1].x;
      const t = ((appuis[1].x - appuis[0].x) * sens[1].y - (appuis[1].y - appuis[0].y) * sens[1].x) / det;
      let x = appuis[0].x + sens[0].x * t;
      let y = appuis[0].y + sens[0].y * t;
      if (Math.hypot(x - c.x, y - c.y) > 5 * R) continue;
      // le sommet reste dans la forme, à `garde` du contour : sinon il recule le long de la bissectrice
      let recul = 0;
      while (recul < 4 * R && !(dedans(x, y) && rayonEn(x, y) >= o.garde)) {
        x += bis.x * pas * 0.5;
        y += bis.y * pas * 0.5;
        recul += pas * 0.5;
      }
      if (recul >= 4 * R) continue;
      moignons[0].arc.mort = true;
      noeuds[n] = { x, y, r: rayonEn(x, y) };
      for (const b of traits) {
        const neufs = [{ x, y }, ...apres(b.pts, 2.2 * R)];
        b.arc.pts = b.debut ? neufs : neufs.reverse();
      }
    }
    fusionner();
  }

  // --- carrefours redressés ---
  // Autour d'un carrefour l'axe est déformé (il creuse vers les coins) sur un peu
  // plus d'une demi-largeur de trait : chaque branche est reprise au-delà de
  // cette zone et rejoint le carrefour dans la direction qu'elle avait là.
  {
    const ZONE = 1.4;
    const d = degres();
    for (let n = 0; n < noeuds.length; n++) {
      if (d[n] < 3) continue;
      const c = noeuds[n];
      const R = Math.max(c.r, pas);
      const branches = depuis(n);
      const coupes: number[] = [];
      const longues: boolean[] = [];
      let sxx = 0;
      let sxy = 0;
      let syy = 0;
      let bx = 0;
      let by = 0;
      let lignes = 0;
      for (const b of branches) {
        // l'autre bout, s'il est aussi un carrefour, garde sa propre zone
        const reserve = d[b.autre] >= 3 ? Math.max(noeuds[b.autre].r, pas) : 0;
        if (b.longueur <= (ZONE + 1.6) * R + reserve) {
          // branche courte : on ne lui retire que son départ
          coupes.push(Math.min(R, 0.45 * b.longueur));
          longues.push(false);
          continue;
        }
        coupes.push(ZONE * R);
        longues.push(true);
        const p1 = pointA(b.pts, ZONE * R);
        const t = direction(p1, pointA(b.pts, (ZONE + 1.2) * R));
        if (!t) continue;
        // droite passant par p1, de direction t : on cherche le point le plus proche de toutes ces droites
        const axx = 1 - t.x * t.x;
        const axy = -t.x * t.y;
        const ayy = 1 - t.y * t.y;
        sxx += axx;
        sxy += axy;
        syy += ayy;
        bx += axx * p1.x + axy * p1.y;
        by += axy * p1.x + ayy * p1.y;
        lignes++;
      }
      let x = c.x;
      let y = c.y;
      const det = sxx * syy - sxy * sxy;
      if (lignes >= 2 && det > 0.02) {
        const nx = (syy * bx - sxy * by) / det;
        const ny = (sxx * by - sxy * bx) / det;
        if (Math.hypot(nx - c.x, ny - c.y) <= R && rayonEn(nx, ny) > 0.4 * c.r) {
          x = nx;
          y = ny;
        }
      }
      noeuds[n] = { x, y, r: c.r };
      branches.forEach((b, i) => {
        // une boucle accrochée au nœud est modifiée par ses deux bouts : on relit ses points à chaque fois
        const pts = b.debut ? b.arc.pts : b.arc.pts.slice().reverse();
        const suite = apres(pts, coupes[i]);
        const neufs: Pt[] = [{ x, y }];
        // raccord en courbe : la branche arrive au carrefour en gardant sa direction, sans coude
        const versCarrefour = longues[i] && suite.length > 1 ? direction(pointA(suite, R), suite[0]) : null;
        if (versCarrefour) {
          const p1 = suite[0];
          const portee = 0.5 * Math.hypot(p1.x - x, p1.y - y);
          const cx = p1.x + versCarrefour.x * portee;
          const cy = p1.y + versCarrefour.y * portee;
          for (const u of [0.2, 0.4, 0.6, 0.8]) {
            neufs.push({ x: (1 - u) * (1 - u) * x + 2 * (1 - u) * u * cx + u * u * p1.x, y: (1 - u) * (1 - u) * y + 2 * (1 - u) * u * cy + u * u * p1.y });
          }
        }
        neufs.push(...suite);
        b.arc.pts = b.debut ? neufs : neufs.reverse();
      });
    }
  }

  // --- bouts de trait ---
  const libres = degres();
  /**
   * Refait la FIN d'un chemin qui se termine en bout de trait. Près du bout,
   * l'axe dévie vers un coin de la forme (pied d'un A, bout d'un trait en
   * biais) : on recule donc d'une demi-largeur, puis on repart tout droit, dans
   * la direction du trait, jusqu'à `garde` du contour.
   */
  const prolonger = (pts: Pt[]): void => {
    const longueur = longueurChemin(pts, false);
    if (longueur < 2 * pas) return;
    const inverse = pts.slice().reverse();
    // demi-largeur du trait : celle qu'on trouve en reculant, une fois sorti de la zone du bout
    let W = rayonEn(inverse[0].x, inverse[0].y);
    for (let tour = 0; tour < 4; tour++) {
      const q = pointA(inverse, Math.min(longueur, 1.5 * W + pas));
      W = Math.max(W, rayonEn(q.x, q.y));
    }
    if (W <= o.garde) return;
    let recul = 1.1 * W;
    let appui = recul + 1.6 * W;
    // trait trop court pour reculer : il est refait tout droit, de son départ vers son bout
    const court = longueur < appui + 0.5 * W;
    if (court) recul = appui = longueur;
    const depart = pointA(inverse, recul);
    const t = court ? direction(depart, inverse[0]) : direction(pointA(inverse, appui), depart);
    if (!t) return;
    // on avance pas à pas en restant au milieu du trait : un trait courbe (le bout d'un C) reste courbe
    const refait = apres(inverse, recul).reverse();
    const portee = 1.5 * pas;
    const maxi = recul + 3 * W + 2 * pas;
    let p = depart;
    let sens = t;
    let auBout = false;
    for (let avance = 0; avance < maxi; avance += pas) {
      let q = { x: p.x + sens.x * pas, y: p.y + sens.y * pas };
      // dès que le trait se referme (on entre dans son bout), on file droit : l'axe, lui, partirait vers un coin
      if (rayonEn(q.x, q.y) < 0.92 * W) auBout = true;
      if (!auBout) {
        const ecart = (rayonEn(q.x - sens.y * portee, q.y + sens.x * portee) - rayonEn(q.x + sens.y * portee, q.y - sens.x * portee)) / 2;
        const s2 = Math.max(-0.3 * pas, Math.min(0.3 * pas, ecart));
        q = { x: q.x - sens.y * s2, y: q.y + sens.x * s2 };
      }
      if (!dedans(q.x, q.y) || rayonEn(q.x, q.y) <= o.garde) break;
      if (!auBout) sens = direction(p, q) ?? sens;
      refait.push(q);
      p = q;
    }
    pts.length = 0;
    pts.push(...refait);
  };
  for (const arc of arcs) {
    if (arc.ferme) continue;
    if (libres[arc.b] === 1) prolonger(arc.pts);
    if (libres[arc.a] === 1) {
      arc.pts.reverse();
      prolonger(arc.pts);
      arc.pts.reverse();
    }
  }

  // --- traits qui traversent un carrefour ---
  // À un carrefour, deux branches dans le prolongement l'une de l'autre sont UN
  // trait (la barre d'un T, les deux traits d'un X) : elles forment un seul
  // chemin, lissé d'un seul geste. Les autres branches viennent s'y raccorder.
  const suivant = new Int32Array(arcs.length * 2).fill(-1);
  {
    const d = degres();
    const rang = new Map(arcs.map((a, i) => [a, i]));
    for (let n = 0; n < noeuds.length; n++) {
      if (d[n] < 3) continue;
      const R = Math.max(noeuds[n].r, pas);
      const branches = depuis(n);
      const sens = branches.map((b) => direction(b.pts[0], pointA(b.pts, Math.min(b.longueur, 1.5 * R))));
      const paires: { i: number; j: number; cos: number }[] = [];
      for (let i = 0; i < branches.length; i++) {
        for (let j = i + 1; j < branches.length; j++) {
          const u = sens[i];
          const v = sens[j];
          if (!u || !v || branches[i].arc === branches[j].arc) continue;
          const cos = u.x * v.x + u.y * v.y;
          // au moins 150° entre les deux
          if (cos < -0.866) paires.push({ i, j, cos });
        }
      }
      paires.sort((p, q) => p.cos - q.cos);
      const pris = new Set<number>();
      for (const p of paires) {
        if (pris.has(p.i) || pris.has(p.j)) continue;
        pris.add(p.i);
        pris.add(p.j);
        const ei = rang.get(branches[p.i].arc)! * 2 + (branches[p.i].debut ? 0 : 1);
        const ej = rang.get(branches[p.j].arc)! * 2 + (branches[p.j].debut ? 0 : 1);
        suivant[ei] = ej;
        suivant[ej] = ei;
      }
    }
  }
  const chemins: { pts: Pt[]; ferme: boolean; libreDebut: boolean; libreFin: boolean }[] = [];
  {
    const fait = new Uint8Array(arcs.length);
    /** Suit les raccords à partir d'un arc, pris dans un sens : renvoie les arcs traversés */
    const suivre = (premier: number, aLEndroit: boolean): { suite: { arc: number; endroit: boolean }[]; boucle: boolean } => {
      const suite: { arc: number; endroit: boolean }[] = [];
      let arc = premier;
      let endroit = aLEndroit;
      for (;;) {
        suite.push({ arc, endroit });
        fait[arc] = 1;
        const sortie = suivant[arc * 2 + (endroit ? 1 : 0)];
        if (sortie < 0) return { suite, boucle: false };
        arc = sortie >> 1;
        endroit = (sortie & 1) === 0;
        if (arc === premier) return { suite, boucle: true };
        if (fait[arc]) return { suite, boucle: false };
      }
    };
    const assembler = (suite: { arc: number; endroit: boolean }[], boucle: boolean): void => {
      const pts: Pt[] = [];
      for (const s of suite) {
        const p = s.endroit ? arcs[s.arc].pts : arcs[s.arc].pts.slice().reverse();
        pts.push(...(pts.length ? p.slice(1) : p));
      }
      const premier = suite[0];
      const dernier = suite[suite.length - 1];
      const noeudDebut = premier.endroit ? arcs[premier.arc].a : arcs[premier.arc].b;
      const noeudFin = dernier.endroit ? arcs[dernier.arc].b : arcs[dernier.arc].a;
      if (boucle) pts.pop();
      chemins.push({ pts, ferme: boucle, libreDebut: !boucle && libres[noeudDebut] === 1, libreFin: !boucle && libres[noeudFin] === 1 });
    };
    arcs.forEach((arc, i) => {
      if (fait[i]) return;
      if (arc.ferme) {
        fait[i] = 1;
        chemins.push({ pts: arc.pts, ferme: true, libreDebut: false, libreFin: false });
        return;
      }
      // on part d'un bout qui ne se prolonge dans aucune autre branche
      if (suivant[i * 2] < 0) {
        const { suite, boucle } = suivre(i, true);
        assembler(suite, boucle);
      } else if (suivant[i * 2 + 1] < 0) {
        const { suite, boucle } = suivre(i, false);
        assembler(suite, boucle);
      }
    });
    // ce qui reste tourne en rond : des boucles faites de plusieurs branches
    arcs.forEach((_arc, i) => {
      if (fait[i]) return;
      const { suite, boucle } = suivre(i, true);
      assembler(suite, boucle);
    });
  }

  // --- sortie : échantillonnage régulier, lissage, demi-largeurs ---
  const branches: Branche[] = [];
  let rayonMax = 0;
  let longueur = 0;
  for (const chemin of chemins) {
    const reguliers = reechantillonner(chemin.pts, chemin.ferme, pas);
    // un trait large tolère (et demande) un lissage plus ample qu'un trait fin
    const largeurs = reguliers.map((p) => rayonEn(p.x, p.y)).sort((u, v) => u - v);
    const mediane = largeurs[largeurs.length >> 1] ?? 0;
    const sigma = Math.max(1.6, o.lissage / pas, (0.45 * mediane) / pas);
    const points = lisser(reguliers, chemin.ferme, sigma);
    const rayons = points.map((p) => rayonEn(p.x, p.y));
    for (const r of rayons) if (r > rayonMax) rayonMax = r;
    longueur += longueurChemin(points, chemin.ferme);
    branches.push({ points, rayons, ferme: chemin.ferme, libreDebut: chemin.libreDebut, libreFin: chemin.libreFin });
  }
  // une forme trop petite pour avoir un axe : un point en son milieu
  for (const p of isoles) {
    const r = rayonEn(p.x, p.y);
    if (r > rayonMax) rayonMax = r;
    branches.push({ points: [p], rayons: [r], ferme: false, libreDebut: true, libreFin: true });
  }
  return { branches, rayonMax, longueur, tropLarge: false };
}
