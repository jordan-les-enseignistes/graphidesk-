// ============================================================
// Image (PNG, JPG, page de PDF rendue) → Dessin
// ============================================================
// Deux lectures, au choix du client :
//   - « volume »  : l'image est décomposée en aplats de couleur, chacun devient
//                   une pièce tracée (on peut alors la découper, l'allumer…) ;
//   - « imprime » : l'image entière est imprimée sur une seule pièce détourée.
// Dans les deux cas le fond uni (ou transparent) de l'image est retiré : un
// logo JPG sur fond blanc ne garde pas son rectangle blanc.
//
// Le tracé, en quatre temps :
//   1. chaque pixel reçoit sa couleur (ou « fond »). Un pixel de bord est un
//      MÉLANGE de ses deux voisines : il va à celle qui l'emporte, jamais à
//      une troisième couleur qui lui ressemblerait (liseré fantôme) ;
//   2. les frontières sont suivies UNE fois, entre deux couleurs : les deux
//      pièces voisines reçoivent exactement la même ligne — ni lamelle, ni
//      recouvrement ;
//   3. chaque point de frontière est placé au sous-pixel, d'après la part de
//      chaque couleur dans les pixels de bord (le lissage de l'image dit où
//      passe le vrai contour) ;
//   4. la ligne est mise au propre : coins vifs, côtés droits rendus par leurs
//      deux bouts, courbes lissées (`geometrie/traceur.ts`).
import { type Dessin, type PieceBrute, creerDessin } from '../dessin';
import { type Anneau, type Pt, type Region, aire, nettoyer } from '../geometrie/polygones';
import { estimerGrain, mettreAuPropre } from '../geometrie/traceur';

export interface OptionsImage {
  mode: 'volume' | 'imprime';
  nom?: string;
  /** garder le fond de l'image au lieu de le retirer */
  garderFond?: boolean;
  /** garder les zones FERMÉES de la couleur du fond (un disque blanc dans un logo sur fond blanc) */
  interieurPlein?: boolean;
  remarques?: string[];
}

/** Tracé d'une image, dans le repère de l'image analysée (pixels, origine en bas à gauche, y vers le haut) */
export interface TraceImage {
  pieces: PieceBrute[];
  /** taille de l'image analysée */
  largeur: number;
  hauteur: number;
  /** pixels analysés par pixel de l'image d'origine */
  echelle: number;
  fondParCouleur: boolean;
  remarques: string[];
  /** bruit mesuré sur les contours (0,1 = image nette) et durée de chaque étape, en ms */
  grain: number;
  temps: Record<string, number>;
  /** points relevés avant la mise au propre (pixels de l'image analysée, y vers le bas) : pour le banc de mesure */
  releves: Pt[][];
}

/** L'image est analysée telle quelle jusqu'à ce nombre de pixels (2000 × 2000), réduite au-delà */
const PIXELS_ANALYSE = 4_000_000;
const COTE_MAX = 8000;
/** Une image à réduire est lue en entier jusqu'à ce nombre de pixels (au-delà, le navigateur la réduit d'abord) */
const PIXELS_LUS = 24_000_000;
/** Une image plus petite est agrandie avant l'analyse (au plus 4 fois) : les détails fins gardent quelques pixels */
const COTE_PETITE = 1000;
const AGRANDISSEMENT_MAX = 4;
const COTE_MOTIF = 2048;

/** Étiquette du fond, et de tout ce qui est hors de l'image */
const FOND = 255;
const AUCUNE = 254;
/** Écart (somme des trois canaux) en deçà duquel deux pixels voisins sont du même aplat */
const ECART_APLAT = 24;
/** Écart toléré entre un pixel d'aplat et la couleur de sa pièce */
const ECART_COULEUR = 40;
/** Écart toléré entre un pixel de bord et le mélange de ses deux voisines */
const ECART_MELANGE = 60;
/** Un pixel est « plein » d'une couleur au-delà de 96 %, vide en deçà de 4 % */
const PLEIN = 0.96;

function echelleAnalyse(l: number, h: number): number {
  const grand = Math.max(l, h);
  if (grand < COTE_PETITE) return Math.min(AGRANDISSEMENT_MAX, Math.ceil(COTE_PETITE / grand));
  return Math.min(1, Math.sqrt(PIXELS_ANALYSE / (l * h)), COTE_MAX / grand);
}

function versCanvas(source: CanvasImageSource, l: number, h: number, k: number): HTMLCanvasElement {
  const L = Math.max(2, Math.round(l * k));
  const H = Math.max(2, Math.round(h * k));
  const toile = (cl: number, ch: number, de: CanvasImageSource) => {
    const c = document.createElement('canvas');
    c.width = cl;
    c.height = ch;
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(de, 0, 0, cl, ch);
    return c;
  };
  // forte réduction : par moitiés successives (chaque passe moyenne quatre pixels,
  // aucun n'est sauté quel que soit le navigateur)
  let courant = source;
  let cl = l;
  let ch = h;
  while (cl > 2 * L && ch > 2 * H) {
    cl = Math.ceil(cl / 2);
    ch = Math.ceil(ch / 2);
    courant = toile(cl, ch, courant);
  }
  return toile(L, H, courant);
}

/**
 * Réduction exacte d'une image : chaque pixel d'arrivée est la moyenne des
 * pixels de départ qu'il recouvre, pesés par la surface recouverte (et les
 * couleurs par l'opacité). La part d'une couleur dans un pixel de bord reste
 * ainsi la surface qu'elle y occupe : c'est ce que le tracé lit pour placer le
 * contour. ⚠ La réduction du navigateur ne le garantit pas (mesuré : contours
 * décalés de 0,1 px en moyenne, 0,4 px par endroits, côtés droits ondulés).
 */
function reduire(src: Uint8ClampedArray, l: number, h: number, L: number, H: number): Uint8ClampedArray {
  const sortie = new Uint8ClampedArray(L * H * 4);
  const kx = L / l;
  const ky = H / h;
  // colonne d'arrivée de chaque colonne de départ, et part de celle-ci qui déborde sur la colonne suivante
  const colonne = new Int32Array(l);
  const deborde = new Float32Array(l);
  for (let x = 0; x < l; x++) {
    const c = Math.min(L - 1, Math.floor(x * kx));
    colonne[x] = c * 4;
    deborde[x] = c + 1 < L && (x + 1) * kx > c + 1 ? ((x + 1) * kx - (c + 1)) / kx : 0;
  }
  const ligne = new Float32Array(L * 4); // une ligne de départ, réduite en largeur
  const cumul = new Float32Array(L * 4); // la ligne d'arrivée en cours
  let Y = 0;
  const vider = () => {
    for (let c = 0, o = Y * L * 4; c < L * 4; c += 4, o += 4) {
      const a = cumul[c + 3];
      if (a <= 0) continue;
      sortie[o] = cumul[c] / a;
      sortie[o + 1] = cumul[c + 1] / a;
      sortie[o + 2] = cumul[c + 2] / a;
      sortie[o + 3] = a * kx * ky;
    }
    cumul.fill(0);
  };
  for (let y = 0; y < h; y++) {
    ligne.fill(0);
    for (let x = 0, o = y * l * 4; x < l; x++, o += 4) {
      const a = src[o + 3];
      if (a === 0) continue;
      const r = src[o] * a;
      const g = src[o + 1] * a;
      const b = src[o + 2] * a;
      const c = colonne[x];
      const q = deborde[x];
      if (q > 0) {
        const p = 1 - q;
        ligne[c] += r * p;
        ligne[c + 1] += g * p;
        ligne[c + 2] += b * p;
        ligne[c + 3] += a * p;
        ligne[c + 4] += r * q;
        ligne[c + 5] += g * q;
        ligne[c + 6] += b * q;
        ligne[c + 7] += a * q;
      } else {
        ligne[c] += r;
        ligne[c + 1] += g;
        ligne[c + 2] += b;
        ligne[c + 3] += a;
      }
    }
    const R = Math.min(H - 1, Math.floor(y * ky));
    const q = R + 1 < H && (y + 1) * ky > R + 1 ? ((y + 1) * ky - (R + 1)) / ky : 0;
    if (R !== Y) {
      vider();
      Y = R;
    }
    for (let c = 0; c < L * 4; c++) cumul[c] += ligne[c] * (1 - q);
    if (q > 0) {
      vider();
      Y = R + 1;
      for (let c = 0; c < L * 4; c++) cumul[c] = ligne[c] * q;
    }
  }
  vider();
  return sortie;
}

/** Les pixels de l'image, à l'échelle d'analyse k */
function lirePixels(source: CanvasImageSource, l: number, h: number, k: number): { px: Uint8ClampedArray; L: number; H: number } {
  const lire = (c: HTMLCanvasElement) => c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height).data;
  if (k >= 1) {
    const c = versCanvas(source, l, h, k);
    return { px: lire(c), L: c.width, H: c.height };
  }
  const entiere = versCanvas(source, l, h, Math.min(1, Math.sqrt(PIXELS_LUS / (l * h))));
  const L = Math.max(2, Math.round(l * k));
  const H = Math.max(2, Math.round(h * k));
  return { px: reduire(lire(entiere), entiere.width, entiere.height, L, H), L, H };
}

interface Fond {
  /** 1 = fond */
  masque: Uint8Array;
  trouve: boolean;
  parCouleur: boolean;
  /** couleur du fond uni (null : fond transparent, ou pas de fond) */
  couleur: [number, number, number] | null;
  /** écart à la couleur du fond en deçà duquel un pixel est du fond */
  seuil: number;
}

/** Fond de l'image : transparent, ou couleur unie touchant les bords. */
function detecterFond(px: Uint8ClampedArray, L: number, H: number, interieurPlein: boolean): Fond {
  const N = L * H;
  const masque = new Uint8Array(N);
  let transparents = 0;
  for (let i = 0; i < N; i++) if (px[i * 4 + 3] < 128) transparents++;
  if (transparents > N * 0.02) {
    for (let i = 0; i < N; i++) masque[i] = px[i * 4 + 3] < 128 ? 1 : 0;
    return { masque, trouve: true, parCouleur: false, couleur: null, seuil: 0 };
  }
  // couleur médiane des bords
  const bords: number[] = [];
  for (let x = 0; x < L; x++) bords.push(x, (H - 1) * L + x);
  for (let y = 0; y < H; y++) bords.push(y * L, y * L + L - 1);
  const mediane = (canal: number) => {
    const v = bords.map((i) => px[i * 4 + canal]).sort((a, b) => a - b);
    return v[v.length >> 1];
  };
  const fr = mediane(0);
  const fg = mediane(1);
  const fb = mediane(2);
  const ecart = (i: number) => Math.abs(px[i * 4] - fr) + Math.abs(px[i * 4 + 1] - fg) + Math.abs(px[i * 4 + 2] - fb);
  const part = bords.filter((i) => ecart(i) <= 45).length / bords.length;
  if (part < 0.6) return { masque, trouve: false, parCouleur: false, couleur: null, seuil: 0 };
  if (!interieurPlein) {
    // la couleur du fond est retirée partout : l'intérieur d'un O n'est pas une pièce blanche
    for (let i = 0; i < N; i++) if (ecart(i) <= 52) masque[i] = 1;
    return { masque, trouve: true, parCouleur: true, couleur: [fr, fg, fb], seuil: 52 };
  }
  // remplissage depuis les bords : seul le fond RELIÉ aux bords est retiré
  // (le blanc à l'intérieur d'un logo reste, s'il est fermé)
  const pile = new Int32Array(N);
  let haut = 0;
  const prendre = (i: number) => {
    if (!masque[i] && ecart(i) <= 60) {
      masque[i] = 1;
      pile[haut++] = i;
    }
  };
  for (const i of bords) prendre(i);
  while (haut > 0) {
    const i = pile[--haut];
    const x = i % L;
    if (x > 0) prendre(i - 1);
    if (x < L - 1) prendre(i + 1);
    if (i >= L) prendre(i - L);
    if (i < N - L) prendre(i + L);
  }
  return { masque, trouve: true, parCouleur: true, couleur: [fr, fg, fb], seuil: 60 };
}

const hex = (r: number, g: number, b: number) => '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');

/** 1 = pixel « à plat » : ses quatre voisins ont sa couleur (ce n'est pas un pixel de bord) */
function aplats(px: Uint8ClampedArray, L: number, H: number, avecOpacite: boolean): Uint8Array {
  const plat = new Uint8Array(L * H).fill(1);
  const pasY = L * 4;
  for (let y = 0; y < H; y++) {
    let i = y * L;
    for (let x = 0; x < L; x++, i++) {
      const o = i * 4;
      if (x + 1 < L) {
        const d = Math.abs(px[o] - px[o + 4]) + Math.abs(px[o + 1] - px[o + 5]) + Math.abs(px[o + 2] - px[o + 6]) + (avecOpacite ? Math.abs(px[o + 3] - px[o + 7]) : 0);
        if (d >= ECART_APLAT) plat[i] = plat[i + 1] = 0;
      }
      if (y + 1 < H) {
        const q = o + pasY;
        const d = Math.abs(px[o] - px[q]) + Math.abs(px[o + 1] - px[q + 1]) + Math.abs(px[o + 2] - px[q + 2]) + (avecOpacite ? Math.abs(px[o + 3] - px[q + 3]) : 0);
        if (d >= ECART_APLAT) plat[i] = plat[i + L] = 0;
      }
    }
  }
  return plat;
}

/**
 * Les couleurs de l'image : apprises sur les pixels « à plat » seulement — les
 * bords adoucis ne doivent pas devenir une couleur à part (liseré parasite).
 */
function apprendreCouleurs(px: Uint8ClampedArray, N: number, fond: Uint8Array, plat: Uint8Array, opaque: boolean): [number, number, number][] {
  const CASES = 4096;
  const n = new Float64Array(CASES);
  const sr = new Float64Array(CASES);
  const sg = new Float64Array(CASES);
  const sb = new Float64Array(CASES);
  let total = 0;
  const compter = (aPlat: boolean) => {
    for (let i = 0; i < N; i++) {
      if (fond[i] || (aPlat && !plat[i])) continue;
      const o = i * 4;
      if (!opaque && px[o + 3] < (aPlat ? 250 : 128)) continue;
      const c = ((px[o] >> 4) << 8) | ((px[o + 1] >> 4) << 4) | (px[o + 2] >> 4);
      n[c]++;
      sr[c] += px[o];
      sg[c] += px[o + 1];
      sb[c] += px[o + 2];
      total++;
    }
  };
  compter(true);
  // image sans aplat (traits fins, photo) : toutes ses couleurs comptent
  if (total < 50) compter(false);
  const cases: number[] = [];
  for (let c = 0; c < CASES; c++) if (n[c] > 0) cases.push(c);
  cases.sort((a, b) => n[b] - n[a]);
  let centres: [number, number, number][] = [];
  for (const c of cases) {
    if (n[c] < total * 0.004 || centres.length >= 8) break;
    const m: [number, number, number] = [sr[c] / n[c], sg[c] / n[c], sb[c] / n[c]];
    if (centres.every((k) => Math.abs(k[0] - m[0]) + Math.abs(k[1] - m[1]) + Math.abs(k[2] - m[2]) > 70)) centres.push(m);
  }
  if (centres.length === 0) return [[128, 128, 128]];
  // affinage : chaque case de couleur rejoint le centre le plus proche
  for (let tour = 0; tour < 5; tour++) {
    const somme = centres.map(() => [0, 0, 0, 0]);
    for (const c of cases) {
      const r = sr[c] / n[c];
      const g = sg[c] / n[c];
      const b = sb[c] / n[c];
      let meilleur = 0;
      let dMin = Infinity;
      for (let k = 0; k < centres.length; k++) {
        const d = (centres[k][0] - r) ** 2 + (centres[k][1] - g) ** 2 + (centres[k][2] - b) ** 2;
        if (d < dMin) {
          dMin = d;
          meilleur = k;
        }
      }
      const s = somme[meilleur];
      s[0] += sr[c];
      s[1] += sg[c];
      s[2] += sb[c];
      s[3] += n[c];
    }
    centres = centres.map((c, k) => (somme[k][3] ? [somme[k][0] / somme[k][3], somme[k][1] / somme[k][3], somme[k][2] / somme[k][3]] : c));
  }
  return centres;
}

/** Ce qu'il faut pour dire, d'un pixel, la part qu'y tient une couleur face à une autre */
interface Nuancier {
  px: Uint8ClampedArray;
  /** fond transparent : les couleurs sont pesées par l'opacité */
  transparent: boolean;
  /** 4 valeurs par classe (rouge, vert, bleu, opacité) ; la dernière classe est le fond */
  classes: Float64Array;
  nb: number;
}

/**
 * Part de la classe A dans le pixel i, s'il est un mélange de A et de B :
 * sa position entre les deux couleurs (0 = tout B, 1 = tout A). `ecart` reçoit
 * la distance du pixel à ce mélange. Renvoie -1 si A et B sont indiscernables.
 */
function partDe(nu: Nuancier, i: number, A: number, B: number, ecart?: { d2: number }): number {
  const o = i * 4;
  const c = nu.classes;
  const a = (A === FOND ? nu.nb : A) * 4;
  const b = (B === FOND ? nu.nb : B) * 4;
  let r = nu.px[o];
  let g = nu.px[o + 1];
  let bl = nu.px[o + 2];
  let al = 255;
  if (nu.transparent) {
    al = nu.px[o + 3];
    const k = al / 255;
    r *= k;
    g *= k;
    bl *= k;
  }
  const ux = c[a] - c[b];
  const uy = c[a + 1] - c[b + 1];
  const uz = c[a + 2] - c[b + 2];
  const uw = c[a + 3] - c[b + 3];
  const n2 = ux * ux + uy * uy + uz * uz + uw * uw;
  if (n2 < 900) return -1;
  const vx = r - c[b];
  const vy = g - c[b + 1];
  const vz = bl - c[b + 2];
  const vw = al - c[b + 3];
  const t = Math.max(0, Math.min(1, (vx * ux + vy * uy + vz * uz + vw * uw) / n2));
  if (ecart) ecart.d2 = (vx - t * ux) ** 2 + (vy - t * uy) ** 2 + (vz - t * uz) ** 2 + (vw - t * uw) ** 2;
  return t;
}

/**
 * Étiquette de chaque pixel : sa couleur (rang dans `centres`) ou FOND.
 * Un pixel d'aplat prend la couleur la plus proche. Un pixel de bord est
 * expliqué par les aplats de son voisinage : mélange de deux d'entre eux, il
 * va à celui qui l'emporte.
 */
function etiqueter(px: Uint8ClampedArray, L: number, H: number, fond: Fond, plat: Uint8Array, centres: [number, number, number][], nu: Nuancier, rayon: number): { etiq: Uint8Array; melanges: number } {
  const N = L * H;
  const nb = centres.length;
  const transparent = nu.transparent;
  // couleur la plus proche, par cases de 8 niveaux
  const proche = new Uint8Array(32768);
  const juste = new Uint8Array(32768);
  for (let c = 0; c < 32768; c++) {
    const r = ((c >> 10) << 3) + 4;
    const g = (((c >> 5) & 31) << 3) + 4;
    const b = ((c & 31) << 3) + 4;
    let dMin = Infinity;
    for (let k = 0; k < nb; k++) {
      const d = Math.abs(centres[k][0] - r) + Math.abs(centres[k][1] - g) + Math.abs(centres[k][2] - b);
      if (d < dMin) {
        dMin = d;
        proche[c] = k;
      }
    }
    juste[c] = dMin <= ECART_COULEUR ? 1 : 0;
  }
  const caseDe = (o: number) => ((px[o] >> 3) << 10) | ((px[o + 1] >> 3) << 5) | (px[o + 2] >> 3);
  const cf = fond.couleur;
  // 1. les pixels sûrs : aplats d'une couleur, fond franc
  const sur = new Uint8Array(N).fill(AUCUNE);
  for (let i = 0; i < N; i++) {
    const o = i * 4;
    if (fond.masque[i]) {
      if (transparent ? px[o + 3] <= 8 : cf !== null && Math.abs(px[o] - cf[0]) + Math.abs(px[o + 1] - cf[1]) + Math.abs(px[o + 2] - cf[2]) <= 30) sur[i] = FOND;
      continue;
    }
    if (!plat[i] || (transparent && px[o + 3] < 247)) continue;
    const c = caseDe(o);
    if (juste[c]) sur[i] = proche[c];
  }
  // 2. les autres : mélange de deux classes sûres du voisinage
  const etiq = new Uint8Array(N);
  const ecart = { d2: 0 };
  let melanges = 0;
  const avecFond = fond.trouve;
  const nbClasses = nb + (avecFond ? 1 : 0);
  const classe = (k: number) => (k === nb ? FOND : k);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < L; x++) {
      const i = y * L + x;
      if (sur[i] !== AUCUNE) {
        etiq[i] = sur[i];
        continue;
      }
      melanges++;
      let presentes = 0;
      let combien = 0;
      const y0 = Math.max(0, y - rayon);
      const y1 = Math.min(H - 1, y + rayon);
      const x0 = Math.max(0, x - rayon);
      const x1 = Math.min(L - 1, x + rayon);
      for (let v = y0; v <= y1; v++) {
        for (let j = v * L + x0, fin = v * L + x1; j <= fin; j++) {
          const s = sur[j];
          if (s === AUCUNE) continue;
          const bit = 1 << (s === FOND ? nb : s);
          if (!(presentes & bit)) {
            presentes |= bit;
            combien++;
          }
        }
      }
      let choix = -1;
      let dMin = ECART_MELANGE * ECART_MELANGE;
      if (combien >= 1) {
        for (let a = 0; a < nbClasses; a++) {
          if (!(presentes & (1 << a))) continue;
          // deux classes présentes ; à défaut, la seule présente face à n'importe quelle autre
          for (let b = combien >= 2 ? a + 1 : 0; b < nbClasses; b++) {
            if (b === a || (combien >= 2 && !(presentes & (1 << b)))) continue;
            const t = partDe(nu, i, classe(a), classe(b), ecart);
            if (t < 0 || ecart.d2 >= dMin) continue;
            dMin = ecart.d2;
            choix = t >= 0.5 ? classe(a) : classe(b);
          }
        }
      }
      // inexpliqué (trait fin d'une autre couleur, photo) : la couleur la plus proche
      etiq[i] = choix >= 0 ? choix : fond.masque[i] ? FOND : proche[caseDe(i * 4)];
    }
  }
  return { etiq, melanges };
}

/**
 * Les confettis (taches de quelques pixels : grain d'un JPG, poussières) sont
 * rendus à la couleur qui les entoure, trous d'épingle compris. Fait sur les
 * étiquettes, avant le tracé : il ne reste aucun vide à leur place.
 */
function retirerConfettis(etiq: Uint8Array, L: number, H: number, minimum: number): void {
  const N = L * H;
  const vu = new Uint8Array(N);
  const file = new Int32Array(N);
  const voisines = new Int32Array(256);
  for (let depart = 0; depart < N; depart++) {
    if (vu[depart]) continue;
    const e = etiq[depart];
    let tete = 0;
    let queue = 0;
    file[queue++] = depart;
    vu[depart] = 1;
    while (tete < queue) {
      const i = file[tete++];
      const x = i % L;
      if (x > 0 && !vu[i - 1] && etiq[i - 1] === e) {
        vu[i - 1] = 1;
        file[queue++] = i - 1;
      }
      if (x < L - 1 && !vu[i + 1] && etiq[i + 1] === e) {
        vu[i + 1] = 1;
        file[queue++] = i + 1;
      }
      if (i >= L && !vu[i - L] && etiq[i - L] === e) {
        vu[i - L] = 1;
        file[queue++] = i - L;
      }
      if (i < N - L && !vu[i + L] && etiq[i + L] === e) {
        vu[i + L] = 1;
        file[queue++] = i + L;
      }
    }
    if (queue >= minimum) continue;
    voisines.fill(0);
    for (let k = 0; k < queue; k++) {
      const i = file[k];
      const x = i % L;
      voisines[x > 0 ? etiq[i - 1] : FOND]++;
      voisines[x < L - 1 ? etiq[i + 1] : FOND]++;
      voisines[i >= L ? etiq[i - L] : FOND]++;
      voisines[i < N - L ? etiq[i + L] : FOND]++;
    }
    voisines[e] = 0;
    let autour = e;
    let max = 0;
    for (let k = 0; k < 256; k++) {
      if (voisines[k] > max) {
        max = voisines[k];
        autour = k;
      }
    }
    for (let k = 0; k < queue; k++) etiq[file[k]] = autour;
  }
}

// ------------------------------------------------------------
// Frontières : suivies une fois, entre deux étiquettes
// ------------------------------------------------------------

/** Un arc de frontière : d'un nœud (rencontre de trois couleurs ou plus) au suivant, ou une boucle */
interface Arc {
  ferme: boolean;
  /** sommets de la grille au départ et à l'arrivée, et direction prise à chacun (0 nord, 1 est, 2 sud, 3 ouest) */
  depart: number;
  sortie: number;
  arrivee: number;
  entree: number;
  /** étiquettes à gauche et à droite du sens de parcours */
  gauche: number;
  droite: number;
  /** points relevés au sous-pixel, puis mis au propre */
  brut: Pt[];
  propre: Pt[];
  /** contour en marches d'escalier : cette partie de l'image n'a pas de lissage */
  marches: boolean;
}

/** Bruit d'un relevé en marches d'escalier, une fois chaque marche ramenée à son milieu */
const GRAIN_MARCHES = 0.45;

/**
 * Image sans lissage : le contour relevé suit des marches d'escalier, mais le
 * vrai contour passe au MILIEU de chaque marche (à un sixième de pixel près
 * pour une marche de trois pixels, bien moins pour une longue). Chaque marche
 * — une suite de points alignés sur la grille, entre deux contremarches d'un
 * seul pixel, de longueur comparable à ses voisines — est remplacée par son
 * milieu. Un vrai côté droit (bien plus long que les marches voisines, ou
 * bordé d'un autre côté) garde tous ses points.
 */
function milieuxDesMarches(points: Pt[], ferme: boolean): Pt[] {
  if (points.length < 8) return points;
  // 0 : point d'une arête horizontale (y entier) ; 1 : d'une arête verticale ; 2 : point placé au sous-pixel
  const entier = (v: number) => Math.abs(v - Math.round(v)) < 1e-6;
  const genre = (q: Pt) => (entier(q.y) ? 0 : entier(q.x) ? 1 : 2);
  const suite = (a: Pt, b: Pt) => {
    const g = genre(a);
    return g !== 2 && g === genre(b) && Math.abs(g === 0 ? a.y - b.y : a.x - b.x) < 1e-6;
  };
  // un contour fermé commence au début d'une marche
  let p = points;
  if (ferme) {
    let d = 0;
    while (d < p.length - 1 && suite(p[(d + p.length - 1) % p.length], p[d])) d++;
    p = [...p.slice(d), ...p.slice(0, d)];
  }
  const debuts: number[] = [0];
  for (let i = 1; i < p.length; i++) if (!suite(p[i - 1], p[i])) debuts.push(i);
  const N = debuts.length;
  const longueur = (k: number): number => {
    if (ferme) k = ((k % N) + N) % N;
    else if (k < 0 || k >= N) return 0;
    return (k + 1 < N ? debuts[k + 1] : p.length) - debuts[k];
  };
  const sortie: Pt[] = [];
  for (let k = 0; k < N; k++) {
    const d = debuts[k];
    const n = longueur(k);
    const marche = n >= 2 && genre(p[d]) !== 2 && longueur(k - 1) === 1 && longueur(k + 1) === 1 && n <= 3 * Math.max(longueur(k - 2), longueur(k + 2)) + 2;
    if (marche) sortie.push({ x: (p[d].x + p[d + n - 1].x) / 2, y: (p[d].y + p[d + n - 1].y) / 2 });
    else for (let i = d; i < d + n; i++) sortie.push(p[i]);
  }
  return sortie;
}

const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];

/**
 * Trace toutes les frontières d'une image étiquetée et rend, pour chaque
 * étiquette, ses contours fermés (pixels de l'image, y vers le bas).
 * `part(i, A, B)` : part de A dans le pixel i face à B (-1 si inconnue).
 */
function tracerFrontieres(
  etiq: Uint8Array,
  L: number,
  H: number,
  unite: number,
  part: (i: number, A: number, B: number) => number,
  grainDe?: (releves: Pt[][]) => number
): { anneaux: Map<number, Pt[][]>; grain: number; releves: Pt[][] } {
  const W1 = L + 1;
  // arêtes de la grille qui séparent deux étiquettes : 2·sommet = vers l'est, 2·sommet + 1 = vers le sud
  const arete = new Uint8Array(2 * W1 * (H + 1));
  const liste: number[] = [];
  for (let y = 0; y <= H; y++) {
    for (let x = 0; x <= L; x++) {
      const ici = x < L && y < H ? etiq[y * L + x] : FOND;
      if (y < H && (x > 0 ? etiq[y * L + x - 1] : FOND) !== ici) {
        const e = 2 * (y * W1 + x) + 1;
        arete[e] = 1;
        liste.push(e);
      }
      if (x < L && (y > 0 ? etiq[(y - 1) * L + x] : FOND) !== ici) {
        const e = 2 * (y * W1 + x);
        arete[e] = 1;
        liste.push(e);
      }
    }
  }
  const areteDe = (x: number, y: number, d: number): number => {
    if (d === 0) return y > 0 ? 2 * ((y - 1) * W1 + x) + 1 : -1;
    if (d === 1) return x < L ? 2 * (y * W1 + x) : -1;
    if (d === 2) return y < H ? 2 * (y * W1 + x) + 1 : -1;
    return x > 0 ? 2 * (y * W1 + x - 1) : -1;
  };
  const degre = (x: number, y: number): number => {
    let n = 0;
    for (let d = 0; d < 4; d++) {
      const e = areteDe(x, y, d);
      if (e >= 0 && arete[e]) n++;
    }
    return n;
  };
  const etiquette = (x: number, y: number) => (x >= 0 && y >= 0 && x < L && y < H ? etiq[y * L + x] : FOND);

  /**
   * Où passe la frontière entre le pixel a (xa, ya) et son voisin b, de 0
   * (centre de a) à 1 (centre de b). Bord net : la somme des parts de chaque
   * côté donne la position exacte du contour, quelle que soit sa pente. Bord
   * étalé ou bruité : interpolation entre les deux pixels.
   */
  let franc = true; // le dernier point relevé séparait deux pixels pleins (aucun lissage à cet endroit)
  const position = (xa: number, ya: number, dx: number, dy: number): number => {
    const ia = ya * L + xa;
    const ib = ia + dy * L + dx;
    const A = etiq[ia];
    const B = etiq[ib];
    const u = part(ia, A, B);
    const v = part(ib, A, B);
    franc = u < 0 || v < 0 || (u >= PLEIN && v <= 1 - PLEIN);
    if (u < 0 || v < 0) return 0.5;
    // côté A : ce qui manque à A, en s'éloignant de la frontière jusqu'à un pixel plein
    let manque = 1 - u;
    let net = u >= PLEIN;
    for (let k = 1, avant = u; !net && k <= 2; k++) {
      const x = xa - k * dx;
      const y = ya - k * dy;
      if (x < 0 || y < 0 || x >= L || y >= H) {
        net = A === FOND;
        break;
      }
      const w = part(y * L + x, A, B);
      if (w < avant - 0.02) break;
      manque += 1 - w;
      avant = w;
      net = w >= PLEIN;
    }
    // côté B : ce que A y déborde
    let deborde = v;
    let net2 = v <= 1 - PLEIN;
    for (let k = 1, avant = v; net && !net2 && k <= 2; k++) {
      const x = xa + dx + k * dx;
      const y = ya + dy + k * dy;
      if (x < 0 || y < 0 || x >= L || y >= H) {
        net2 = B === FOND;
        break;
      }
      const w = part(y * L + x, A, B);
      if (w > avant + 0.02) break;
      deborde += w;
      avant = w;
      net2 = w <= 1 - PLEIN;
    }
    if (net && net2) return Math.max(0.02, Math.min(0.98, 0.5 + deborde - manque));
    const d = u - v;
    return d < 0.05 ? 0.5 : Math.max(0, Math.min(1, (u - 0.5) / d));
  };
  const pointDe = (e: number): Pt => {
    const s = e >> 1;
    const x = s % W1;
    const y = (s - x) / W1;
    franc = true;
    if (e & 1) {
      // arête verticale, entre les pixels (x-1, y) et (x, y)
      if (x === 0 || x === L) return { x, y: y + 0.5 };
      return { x: x - 0.5 + position(x - 1, y, 1, 0), y: y + 0.5 };
    }
    if (y === 0 || y === H) return { x: x + 0.5, y };
    return { x: x + 0.5, y: y - 0.5 + position(x, y - 1, 0, 1) };
  };
  // Virages de la grille suivis, et marches d'un pixel prises entre pixels pleins : un contour
  // sans lissage en est fait (une vraie forme à angles droits n'a pas de côtés d'un seul pixel).
  let virages = 0;
  let marches = 0;

  // nœuds : sommets où se rejoignent plus de deux arêtes
  const noeuds = new Map<number, { arcs: number[]; bouts: number[]; p: Pt }>();
  for (const e of liste) {
    const s = e >> 1;
    for (const sommet of e & 1 ? [s, s + W1] : [s, s + 1]) {
      if (noeuds.has(sommet)) continue;
      const x = sommet % W1;
      const y = (sommet - x) / W1;
      if (degre(x, y) !== 2) noeuds.set(sommet, { arcs: [-1, -1, -1, -1], bouts: [0, 0, 0, 0], p: { x, y } });
    }
  }
  const arcs: Arc[] = [];
  const suivre = (x0: number, y0: number, d0: number, ferme: boolean): void => {
    let x = x0;
    let y = y0;
    let d = d0;
    const brut: Pt[] = [];
    // à gauche et à droite en partant (vers le nord : ouest à gauche ; vers l'est : nord à gauche…)
    const gauche = d === 0 ? etiquette(x - 1, y - 1) : d === 1 ? etiquette(x, y - 1) : d === 2 ? etiquette(x, y) : etiquette(x - 1, y);
    const droite = d === 0 ? etiquette(x, y - 1) : d === 1 ? etiquette(x, y) : d === 2 ? etiquette(x - 1, y) : etiquette(x - 1, y - 1);
    let avant = d0;
    let francAvant = true;
    let course = 0; // arêtes parcourues depuis le dernier virage
    let viragesArc = 0;
    let marchesArc = 0;
    const escalier = () => {
      virages += viragesArc;
      marches += marchesArc;
      return marchesArc >= 5 && marchesArc >= viragesArc * 0.3;
    };
    for (;;) {
      const e = areteDe(x, y, d);
      arete[e] = 2;
      brut.push(pointDe(e));
      if (d !== avant) {
        viragesArc++;
        if (course === 1 && franc && francAvant) marchesArc++;
        course = 0;
      }
      course++;
      avant = d;
      francAvant = franc;
      x += DX[d];
      y += DY[d];
      const retour = (d + 2) & 3;
      const sommet = y * W1 + x;
      if (!ferme && noeuds.has(sommet)) {
        const a = arcs.push({ ferme: false, depart: y0 * W1 + x0, sortie: d0, arrivee: sommet, entree: retour, gauche, droite, brut, propre: [], marches: escalier() }) - 1;
        const n0 = noeuds.get(y0 * W1 + x0)!;
        n0.arcs[d0] = a;
        n0.bouts[d0] = 0;
        const n1 = noeuds.get(sommet)!;
        n1.arcs[retour] = a;
        n1.bouts[retour] = 1;
        return;
      }
      let suite = -1;
      for (let k = 0; k < 4; k++) {
        if (k === retour) continue;
        const e2 = areteDe(x, y, k);
        if (e2 >= 0 && arete[e2]) suite = k;
      }
      if (suite < 0 || arete[areteDe(x, y, suite)] === 2) {
        // boucle refermée
        arcs.push({ ferme: true, depart: -1, sortie: 0, arrivee: -1, entree: 0, gauche, droite, brut, propre: [], marches: escalier() });
        return;
      }
      d = suite;
    }
  };
  for (const [sommet] of noeuds) {
    const x = sommet % W1;
    const y = (sommet - x) / W1;
    for (let d = 0; d < 4; d++) {
      const e = areteDe(x, y, d);
      if (e >= 0 && arete[e] === 1) suivre(x, y, d, false);
    }
  }
  for (const e of liste) {
    if (arete[e] !== 1) continue;
    const s = e >> 1;
    const x = s % W1;
    suivre(x, (s - x) / W1, e & 1 ? 2 : 1, true);
  }

  // bruit des relevés : mesuré sur chaque arc assez long pour le dire (une image peut mêler un texte
  // bien lissé et des formes en marches d'escalier), sur toute l'image pour les autres
  const sansLissage = marches > 20 && marches >= virages * 0.42;
  const plancher = grainDe ? grainDe(arcs.map((a) => a.brut)) : 0;
  for (const a of arcs) if (sansLissage || a.marches) a.brut = milieuxDesMarches(a.brut, a.ferme);
  const grain = sansLissage ? GRAIN_MARCHES : Math.max(plancher, estimerGrain(arcs.map((a) => a.brut), unite));
  const grainArc = (a: Arc) => (sansLissage || a.marches ? GRAIN_MARCHES : a.brut.length < 60 ? grain : Math.max(plancher, estimerGrain([a.brut], unite, plancher > 0)));

  // place exacte de chaque nœud : la rencontre des frontières qui y arrivent
  for (const [, n] of noeuds) {
    let sxx = 0;
    let sxy = 0;
    let syy = 0;
    let bx = 0;
    let by = 0;
    let poids = 0;
    for (let d = 0; d < 4; d++) {
      if (n.arcs[d] < 0) continue;
      const brut = arcs[n.arcs[d]].brut;
      // points de cette frontière en s'éloignant du nœud, le premier écarté (une troisième couleur s'y mêle)
      const pts: Pt[] = [];
      for (let k = 1; k < brut.length && pts.length < 9; k++) {
        const q = n.bouts[d] === 0 ? brut[k] : brut[brut.length - 1 - k];
        if (Math.hypot(q.x - n.p.x, q.y - n.p.y) > 7) break;
        pts.push(q);
      }
      if (pts.length < 3) continue;
      let mx = 0;
      let my = 0;
      for (const q of pts) {
        mx += q.x;
        my += q.y;
      }
      mx /= pts.length;
      my /= pts.length;
      let cxx = 0;
      let cxy = 0;
      let cyy = 0;
      for (const q of pts) {
        cxx += (q.x - mx) ** 2;
        cxy += (q.x - mx) * (q.y - my);
        cyy += (q.y - my) ** 2;
      }
      const a = 0.5 * Math.atan2(2 * cxy, cxx - cyy);
      const nx = -Math.sin(a);
      const ny = Math.cos(a);
      const w = pts.length;
      const c = nx * mx + ny * my;
      sxx += w * nx * nx;
      sxy += w * nx * ny;
      syy += w * ny * ny;
      bx += w * nx * c;
      by += w * ny * c;
      poids += w;
    }
    if (poids === 0) continue;
    // un rien de rappel vers le sommet de grille : le calcul reste posé quand les frontières sont parallèles
    const rappel = 0.01 * poids;
    sxx += rappel;
    syy += rappel;
    bx += rappel * n.p.x;
    by += rappel * n.p.y;
    const det = sxx * syy - sxy * sxy;
    if (Math.abs(det) < 1e-9) continue;
    const px = (bx * syy - by * sxy) / det;
    const py = (sxx * by - sxy * bx) / det;
    const ecart = Math.hypot(px - n.p.x, py - n.p.y);
    const k = ecart > 1.5 ? 1.5 / ecart : 1;
    n.p = { x: n.p.x + (px - n.p.x) * k, y: n.p.y + (py - n.p.y) * k };
  }

  // mise au propre de chaque arc (les nœuds sont des points imposés)
  for (const a of arcs) {
    if (a.ferme) a.propre = mettreAuPropre(a.brut, true, grainArc(a), unite);
    else {
      const p0 = noeuds.get(a.depart)!.p;
      const p1 = noeuds.get(a.arrivee)!.p;
      a.propre = a.brut.length <= 2 ? [p0, p1] : mettreAuPropre([p0, ...a.brut, p1], false, grainArc(a), unite);
    }
  }

  // contours de chaque étiquette : on enchaîne les arcs qui l'ont à gauche
  const anneaux = new Map<number, Pt[][]>();
  const pris = new Uint8Array(arcs.length * 2);
  for (let a0 = 0; a0 < arcs.length; a0++) {
    for (let s0 = 0; s0 < 2; s0++) {
      const e = s0 === 0 ? arcs[a0].gauche : arcs[a0].droite;
      if (e === FOND || pris[a0 * 2 + s0]) continue;
      const anneau: Pt[] = [];
      let a = a0;
      let s = s0;
      for (let garde = 0; garde <= arcs.length * 2; garde++) {
        pris[a * 2 + s] = 1;
        const arc = arcs[a];
        const p = arc.propre;
        if (arc.ferme) {
          anneau.push(...p);
          break;
        }
        if (s === 0) for (let k = 0; k < p.length - 1; k++) anneau.push(p[k]);
        else for (let k = p.length - 1; k > 0; k--) anneau.push(p[k]);
        // au nœud d'arrivée, la même étiquette continue par la première frontière en tournant vers la droite
        const n = noeuds.get(s === 0 ? arc.arrivee : arc.depart)!;
        let d = s === 0 ? arc.entree : arc.sortie;
        do d = (d + 1) & 3;
        while (n.arcs[d] < 0);
        a = n.arcs[d];
        s = n.bouts[d];
        if (a === a0 && s === s0) break;
      }
      if (anneau.length >= 3) (anneaux.get(e) ?? anneaux.set(e, []).get(e)!).push(anneau);
    }
  }
  return { anneaux, grain, releves: arcs.map((a) => a.brut) };
}

/**
 * Contours (y vers le bas) → régions pleines (y vers le haut) ; un contour dans un autre est un trou.
 * Les confettis ont déjà été retirés des étiquettes : on n'écarte ici que les miettes sans surface
 * (écarter une vraie région laisserait un vide entre ses voisines).
 */
function versRegions(anneaux: Pt[][] | undefined, H: number): Region[] {
  if (!anneaux) return [];
  const retournes: Anneau[] = anneaux.map((a) => a.map((p) => ({ x: p.x, y: H - p.y })));
  return nettoyer(retournes, 'evenodd').filter((r) => aire([r]) > 0.5);
}

export function tracerImage(source: CanvasImageSource, largeur: number, hauteur: number, o: OptionsImage): TraceImage {
  const temps: Record<string, number> = {};
  let t0 = performance.now();
  const etape = (nom: string) => {
    const t = performance.now();
    temps[nom] = t - t0;
    t0 = t;
  };
  const k = echelleAnalyse(largeur, hauteur);
  const { px, L, H } = lirePixels(source, largeur, hauteur, k);
  const N = L * H;
  etape('image');
  const fond: Fond = o.garderFond ? { masque: new Uint8Array(N), trouve: false, parCouleur: false, couleur: null, seuil: 0 } : detecterFond(px, L, H, !!o.interieurPlein);
  const transparent = fond.trouve && !fond.parCouleur;
  etape('fond');
  const remarques = [...(o.remarques ?? [])];
  const pieces: PieceBrute[] = [];
  // taches plus petites que 12 pixels de l'image d'origine : du bruit
  const confetti = Math.round(12 * Math.max(1, k * k));
  let grain = 0;
  let releves: Pt[][] = [];
  // image agrandie : la mise au propre raisonne en pixels de l'image d'origine
  const unite = Math.max(1, k);
  // Bords étalés (JPG, image floue) : les pixels « mélangés » forment une bande large le long des
  // frontières — 1,3 à 2,2 pixels sur une image nette, 3,5 à 5,5 sur un JPG. Le tracé se fie alors
  // moins au détail des points relevés, et mesure aussi leurs ondulations.
  let melanges = 0;
  const bavure = (brut: Pt[][]): number => {
    const etalement = melanges / Math.max(1, brut.reduce((n, r) => n + r.length, 0)) / unite;
    temps.etalement = etalement;
    return etalement > 2.6 ? Math.min(0.45, Math.max(0.1 + 0.09 * (etalement - 2), estimerGrain(brut, unite, true))) : 0;
  };

  if (o.mode === 'imprime') {
    const etiq = new Uint8Array(N);
    let r = 0;
    let g = 0;
    let b = 0;
    let n = 0;
    for (let i = 0; i < N; i++) {
      if (fond.masque[i]) {
        etiq[i] = FOND;
        continue;
      }
      r += px[i * 4];
      g += px[i * 4 + 1];
      b += px[i * 4 + 2];
      n++;
    }
    // Part de « dedans » dans un pixel : son opacité ; ou, sur fond de couleur, sa position entre la
    // couleur du fond et celle de l'image à cet endroit (le plus fort écart au fond à 2 pixels à
    // la ronde, calculé à la demande : seuls les pixels de bord sont interrogés).
    const cf = fond.couleur;
    const ecartFond = (i: number) => (cf ? Math.abs(px[i * 4] - cf[0]) + Math.abs(px[i * 4 + 1] - cf[1]) + Math.abs(px[i * 4 + 2] - cf[2]) : 0);
    const contraste = new Float32Array(cf ? N : 0);
    const dedans = (i: number): number => {
      if (transparent) return px[i * 4 + 3] / 255;
      if (!cf) return 1;
      let c = contraste[i];
      if (c === 0) {
        const x = i % L;
        const y = (i - x) / L;
        c = 2 * fond.seuil;
        for (let v = Math.max(0, y - 2); v <= Math.min(H - 1, y + 2); v++) {
          for (let u = Math.max(0, x - 2); u <= Math.min(L - 1, x + 2); u++) c = Math.max(c, ecartFond(v * L + u));
        }
        contraste[i] = c;
      }
      return Math.min(1, ecartFond(i) / c);
    };
    // pixels ni tout à fait dedans, ni tout à fait dehors : leur nombre dit si les bords sont étalés
    if (fond.trouve) {
      for (let i = 0; i < N; i++) {
        const d = transparent ? px[i * 4 + 3] / 255 : ecartFond(i) / (2 * fond.seuil);
        if (d > 1 - PLEIN && d < PLEIN) melanges++;
      }
    }
    // Sur fond de couleur, le masque du fond s'arrête au premier pixel teinté. Le détourage, lui,
    // passe là où l'image l'emporte sur le fond : les pixels de bord où le fond domine lui sont rendus.
    for (let passe = 0; cf && passe < 3; passe++) {
      const rendus: number[] = [];
      for (let y = 0, i = 0; y < H; y++) {
        for (let x = 0; x < L; x++, i++) {
          if (etiq[i] === FOND) continue;
          const auBord = (x > 0 && etiq[i - 1] === FOND) || (x < L - 1 && etiq[i + 1] === FOND) || (y > 0 && etiq[i - L] === FOND) || (y < H - 1 && etiq[i + L] === FOND);
          if (auBord && dedans(i) < 0.5) rendus.push(i);
        }
      }
      if (rendus.length === 0) break;
      for (const i of rendus) etiq[i] = FOND;
    }
    retirerConfettis(etiq, L, H, confetti);
    etape('etiquettes');
    const trace = tracerFrontieres(etiq, L, H, unite, (i, A) => (A === FOND ? 1 - dedans(i) : dedans(i)), bavure);
    grain = trace.grain;
    releves = trace.releves;
    const regions = versRegions(trace.anneaux.get(0), H);
    etape('trace');
    // le visuel imprimé : l'image d'origine, en bonne définition
    const motif = versCanvas(source, largeur, hauteur, Math.min(1, COTE_MOTIF / Math.max(largeur, hauteur)));
    pieces.push({ regions, couleur: n ? hex(r / n, g / n, b / n) : '#888888', motif: { image: motif, boite: { minX: 0, minY: 0, maxX: L, maxY: H } } });
    etape('motif');
  } else {
    const plat = aplats(px, L, H, transparent);
    const couleurs = apprendreCouleurs(px, N, fond.masque, plat, !transparent);
    etape('couleurs');
    const classes = new Float64Array((couleurs.length + 1) * 4);
    couleurs.forEach((c, i) => classes.set([c[0], c[1], c[2], 255], i * 4));
    classes.set(fond.couleur ? [...fond.couleur, 255] : [0, 0, 0, 0], couleurs.length * 4);
    const nu: Nuancier = { px, transparent, classes, nb: couleurs.length };
    // une image agrandie a des bords étalés : les aplats voisins se cherchent plus loin
    const lu = etiqueter(px, L, H, fond, plat, couleurs, nu, k > 1 ? Math.min(5, 2 + Math.ceil(k / 2)) : 2);
    const etiq = lu.etiq;
    melanges = lu.melanges;
    retirerConfettis(etiq, L, H, confetti);
    etape('etiquettes');
    const trace = tracerFrontieres(etiq, L, H, unite, (i, A, B) => partDe(nu, i, A, B), bavure);
    grain = trace.grain;
    releves = trace.releves;
    // du plus étendu au plus petit : les grands aplats dessous, les détails dessus
    const tailles = couleurs.map(() => 0);
    for (let i = 0; i < N; i++) if (etiq[i] !== FOND) tailles[etiq[i]]++;
    const ordre = couleurs.map((_, i) => i).sort((a, b) => tailles[b] - tailles[a]);
    for (const c of ordre) {
      if (tailles[c] < 20) continue;
      const regions = versRegions(trace.anneaux.get(c), H);
      if (regions.length) pieces.push({ regions, couleur: hex(...couleurs[c]) });
    }
    etape('trace');
    if (couleurs.length >= 7) remarques.push('Cette image a beaucoup de couleurs : le rendu « Imprimé » lui conviendra peut-être mieux.');
  }
  return { pieces, largeur: L, hauteur: H, echelle: k, fondParCouleur: fond.parCouleur, remarques, grain, temps, releves };
}

export function imageVersDessin(source: CanvasImageSource, largeur: number, hauteur: number, o: OptionsImage): Dessin {
  const trace = tracerImage(source, largeur, hauteur, o);
  if (trace.pieces.length === 0 || trace.pieces.every((b) => b.regions.length === 0)) throw new Error("Aucune forme n'a été trouvée dans cette image.");
  const dessin = creerDessin(o.nom ?? 'image', trace.pieces, undefined, false, trace.remarques);
  dessin.fondParCouleur = trace.fondParCouleur;
  return dessin;
}

/** Charge un fichier image et le lit */
export async function importerImage(fichier: Blob, o: OptionsImage): Promise<Dessin> {
  const url = URL.createObjectURL(fichier);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return imageVersDessin(img, img.naturalWidth, img.naturalHeight, o);
  } finally {
    URL.revokeObjectURL(url);
  }
}
