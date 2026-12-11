// ============================================================
// Banc de mesure — vectorisation des images (PNG / JPG)
// ============================================================
// ?fichier=/refs/….png        l'image à tracer
// ?mire=losange|cercle|lettres|jointives|blanc|trait|jpg|petit|binaire
//                             à la place de `fichier` : une mire dessinée ici, dont la
//                             géométrie exacte est connue (on mesure l'écart au contour vrai)
// &mode=volume|imprime  &plein=1 (zones fermées pleines)
// &zd=fx,fy &zc=fx,fy         centres des deux agrandissements ×6 (parts de l'image) ;
//                             sinon choisis d'office (un bord diagonal, un coin)
// &nom=xxx                    nom de la mesure : banc/mesures/trace_xxx.json
// &rendu=canvas              mire dessinée par le navigateur (par défaut : image exacte, calculée ici)
// &taille=3                   mire agrandie d'autant (3 → 3600 × 2400 px : au-delà de ce que le lecteur analyse tel quel)
// &lecteur=ancien             trace avec l'ancien lecteur (gardé en fin de fichier) : la mesure « avant »
// &pixels=x,y                 ajoute aux mesures les pixels de l'image autour de ce point
// &liste=1                    ajoute aux mesures les sommets et les points relevés du second agrandissement
// &releve=n                   ajoute aux mesures le relevé n en entier (pour rejouer sa mise au propre à part)
// &anneaux=1                  ajoute aux mesures tous les contours du tracé (pixels de l'image analysée)
//
// La page montre l'image d'origine, le tracé obtenu (pièces peintes dans
// l'ordre, sommets en points), et deux agrandissements ×6 où le contour tracé
// est posé sur les pixels de l'image. Mesures : pixels qui diffèrent entre
// l'image et le tracé repeint, pièces, sommets, lamelles entre couleurs
// voisines, temps de calcul ; sur les mires : écart au contour vrai, position
// des coins, sommets en trop sur les côtés droits.
import { type Dessin, type PieceBrute, creerDessin } from '../core/dessin';
import { type Pt, type Region, aire, contient, nettoyer, unir } from '../core/geometrie/polygones';
import * as lecteur from '../core/import/image';

const q = new URLSearchParams(location.search);
const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const mode = (q.get('mode') ?? 'volume') as lecteur.OptionsImage['mode'];
const ANCIEN = q.get('lecteur') === 'ancien';
const GRIS = '#5b5b5b';
/** écart de couleur (somme des 4 canaux, 0..1020) au-delà duquel un pixel « diffère » */
const SEUIL_PIXEL = 96;
const GROSSI = 6;

// ------------------------------------------------------------
// Mires : formes dont on connaît la géométrie exacte
// ------------------------------------------------------------

interface Verite {
  /** côtés droits, d'un coin vrai à l'autre */
  segments: [Pt, Pt][];
  cercles: { c: Pt; r: number }[];
  /** courbes sans formule simple, données point par point (pas de 0,25 px) */
  courbes: Pt[][];
  coins: Pt[];
  /** nombre de couleurs et de formes d'un seul tenant attendues */
  pieces: number;
  regions: number;
}

/** Une forme pleine d'une mire : on sait dire d'un point s'il est dedans, et à quelle distance (au moins) est son bord */
interface Forme {
  couleur: string;
  dedans(x: number, y: number): boolean;
  bord(x: number, y: number): number;
  /** la même forme, dessinée par le navigateur (&rendu=canvas) */
  peindre(ctx: CanvasRenderingContext2D): void;
}

interface Mire {
  largeur: number;
  hauteur: number;
  verite: Verite;
  /** du dessous au dessus */
  formes: Forme[];
  /** qualité JPEG : la mire est compressée puis relue */
  jpg?: number;
  /** bords en tout ou rien (image sans lissage) */
  sansLissage?: boolean;
  zd: [number, number];
  zc: [number, number];
  /** le seul contour extérieur : ce que la lecture « imprimée » doit trouver (si différent de `verite`) */
  detourage?: Verite;
}

const BLEU = '#0c6fb7';
const JAUNE = '#f2a900';
const ROUGE = '#c8102e';
const NOIR = '#1d1d1b';
const BLANC = '#ffffff';

const veriteVide = (pieces: number, regions: number): Verite => ({ segments: [], cercles: [], courbes: [], coins: [], pieces, regions });

function distSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const n = dx * dx + dy * dy;
  const t = n > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / n)) : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

function polygone(couleur: string, pts: Pt[]): Forme {
  const minX = Math.min(...pts.map((p) => p.x)) - 1;
  const maxX = Math.max(...pts.map((p) => p.x)) + 1;
  const minY = Math.min(...pts.map((p) => p.y)) - 1;
  const maxY = Math.max(...pts.map((p) => p.y)) + 1;
  return {
    couleur,
    dedans(x, y) {
      let d = false;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const A = pts[i];
        const B = pts[j];
        if (A.y > y !== B.y > y && x < ((B.x - A.x) * (y - A.y)) / (B.y - A.y) + A.x) d = !d;
      }
      return d;
    },
    bord(x, y) {
      if (x < minX || x > maxX || y < minY || y > maxY) return 9;
      let d = Infinity;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) d = Math.min(d, distSegment({ x, y }, pts[j], pts[i]));
      return d;
    },
    peindre(ctx) {
      ctx.fillStyle = couleur;
      ctx.beginPath();
      pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
      ctx.fill();
    },
  };
}

function disque(couleur: string, c: Pt, r: number, trou = 0): Forme {
  return {
    couleur,
    dedans: (x, y) => {
      const d = Math.hypot(x - c.x, y - c.y);
      return d < r && d >= trou;
    },
    bord: (x, y) => {
      const d = Math.hypot(x - c.x, y - c.y);
      return Math.min(Math.abs(d - r), trou > 0 ? Math.abs(d - trou) : Infinity);
    },
    peindre(ctx) {
      ctx.fillStyle = couleur;
      ctx.beginPath();
      ctx.arc(c.x, c.y, r, 0, Math.PI * 2);
      if (trou > 0) {
        ctx.moveTo(c.x + trou, c.y);
        ctx.arc(c.x, c.y, trou, 0, Math.PI * 2);
      }
      ctx.fill('evenodd');
    },
  };
}

function ovale(couleur: string, c: Pt, rx: number, ry: number, degres: number): Forme & { contour: Pt[] } {
  const a = (degres * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const rayon = (x: number, y: number) => Math.hypot(((x - c.x) * cos + (y - c.y) * sin) / rx, (-(x - c.x) * sin + (y - c.y) * cos) / ry);
  const contour: Pt[] = [];
  const n = Math.ceil((Math.PI * 2 * Math.max(rx, ry)) / 0.25);
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    contour.push({ x: c.x + rx * Math.cos(t) * cos - ry * Math.sin(t) * sin, y: c.y + rx * Math.cos(t) * sin + ry * Math.sin(t) * cos });
  }
  return {
    couleur,
    contour,
    dedans: (x, y) => rayon(x, y) < 1,
    // minorant de la distance au bord (le long du rayon, elle est toujours plus grande)
    bord: (x, y) => Math.abs(rayon(x, y) - 1) * Math.min(rx, ry) * 0.6,
    peindre(ctx) {
      ctx.fillStyle = couleur;
      ctx.beginPath();
      ctx.ellipse(c.x, c.y, rx, ry, a, 0, Math.PI * 2);
      ctx.fill();
    },
  };
}

const fond = (couleur: string, l: number, h: number): Forme => ({
  couleur,
  dedans: () => true,
  bord: () => 9,
  peindre(ctx) {
    ctx.fillStyle = couleur;
    ctx.fillRect(0, 0, l, h);
  },
});

/**
 * Image exacte d'une mire : chaque pixel de bord est sondé en 16 × 16 points,
 * chacun prenant la couleur de la forme du dessus — la part de chaque couleur
 * dans le pixel est donc sa vraie surface, à 1/256 près.
 * ⚠ Le dessin du navigateur ne peut pas servir de référence : il remplace un
 * cercle par des courbes approchées (mesuré : 0,28 px d'écart au cercle vrai)
 * et laisse des pixels parasites aux sommets d'un polygone très découpé.
 */
function rendreExact(m: Mire): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = m.largeur;
  c.height = m.hauteur;
  const ctx = c.getContext('2d')!;
  const image = ctx.createImageData(m.largeur, m.hauteur);
  const teintes = m.formes.map((f) => [1, 3, 5].map((i) => parseInt(f.couleur.slice(i, i + 2), 16)));
  const dessus = (x: number, y: number): number => {
    for (let k = m.formes.length - 1; k >= 0; k--) if (m.formes[k].dedans(x, y)) return k;
    return -1;
  };
  const S = 16;
  for (let y = 0; y < m.hauteur; y++) {
    for (let x = 0; x < m.largeur; x++) {
      const o = (y * m.largeur + x) * 4;
      let uni = true;
      for (const f of m.formes) {
        if (f.bord(x + 0.5, y + 0.5) < 0.75) {
          uni = false;
          break;
        }
      }
      if (uni) {
        const k = dessus(x + 0.5, y + 0.5);
        if (k >= 0) image.data.set([...teintes[k], 255], o);
        continue;
      }
      let r = 0;
      let g = 0;
      let b = 0;
      let n = 0;
      for (let j = 0; j < S; j++) {
        for (let i = 0; i < S; i++) {
          const k = dessus(x + (i + 0.5) / S, y + (j + 0.5) / S);
          if (k < 0) continue;
          r += teintes[k][0];
          g += teintes[k][1];
          b += teintes[k][2];
          n++;
        }
      }
      if (n) image.data.set([Math.round(r / n), Math.round(g / n), Math.round(b / n), Math.round((n / (S * S)) * 255)], o);
    }
  }
  ctx.putImageData(image, 0, 0);
  return c;
}

function cotes(v: Verite, pts: Pt[]): void {
  pts.forEach((p, i) => {
    v.segments.push([p, pts[(i + 1) % pts.length]]);
    v.coins.push(p);
  });
}
const P = (x: number, y: number): Pt => ({ x, y });
const tourner = (pts: Pt[], c: Pt, degres: number): Pt[] => {
  const a = (degres * Math.PI) / 180;
  return pts.map((p) => ({ x: c.x + (p.x - c.x) * Math.cos(a) - (p.y - c.y) * Math.sin(a), y: c.y + (p.x - c.x) * Math.sin(a) + (p.y - c.y) * Math.cos(a) }));
};
const rect = (x0: number, y0: number, x1: number, y1: number): Pt[] => [P(x0, y0), P(x1, y0), P(x1, y1), P(x0, y1)];
const echelle = (pts: Pt[], k: number): Pt[] => pts.map((p) => ({ x: p.x * k, y: p.y * k }));

const LETTRE_L = [P(100.3, 150.2), P(180.3, 150.2), P(180.3, 560.7), P(380.6, 560.7), P(380.6, 640.7), P(100.3, 640.7)];
const LETTRE_E = [P(450.4, 150.2), P(730.4, 150.2), P(730.4, 230.2), P(530.4, 230.2), P(530.4, 355.5), P(690.7, 355.5), P(690.7, 435.5), P(530.4, 435.5), P(530.4, 560.7), P(730.4, 560.7), P(730.4, 640.7), P(450.4, 640.7)];
const LETTRE_N = [P(800.2, 640.7), P(800.2, 150.2), P(880.2, 150.2), P(1020.5, 500.3), P(1020.5, 150.2), P(1100.5, 150.2), P(1100.5, 640.7), P(1020.5, 640.7), P(880.2, 290.6), P(880.2, 640.7)];
const POINTE = [P(150.5, 690.3), P(350.5, 770.3), P(150.5, 770.3)];

const MIRES: Record<string, () => Mire> = {
  losange() {
    const c = P(300.3, 400.6);
    const a = 250.4;
    const losange = [P(c.x, c.y - a), P(c.x + a, c.y), P(c.x, c.y + a), P(c.x - a, c.y)];
    const incline = tourner(rect(650.2, 275.4, 1050.2, 525.4), P(850.2, 400.4), 17);
    const v = veriteVide(1, 2);
    cotes(v, losange);
    cotes(v, incline);
    return { largeur: 1200, hauteur: 800, verite: v, formes: [polygone(BLEU, losange), polygone(BLEU, incline)], zd: [(c.x + a / 2) / 1200, (c.y - a / 2) / 800], zc: [(c.x + a) / 1200, c.y / 800] };
  },
  cercle() {
    const v = veriteVide(1, 4);
    const anneau = { c: P(320.4, 400.2), r: 250.3 };
    const petit = { c: P(700.5, 150.5), r: 14.2 };
    const moyen = { c: P(800.3, 560.6), r: 60.25 };
    const oval = ovale(BLEU, P(950, 280), 180, 70, 25);
    v.cercles.push(anneau, { c: anneau.c, r: 120.6 }, petit, moyen);
    v.courbes.push([...oval.contour, oval.contour[0]]);
    return {
      largeur: 1200,
      hauteur: 800,
      verite: v,
      formes: [disque(BLEU, anneau.c, anneau.r, 120.6), disque(BLEU, petit.c, petit.r), disque(BLEU, moyen.c, moyen.r), oval],
      zd: [(anneau.c.x + anneau.r * 0.7071) / 1200, (anneau.c.y - anneau.r * 0.7071) / 800],
      zc: [petit.c.x / 1200, petit.c.y / 800],
    };
  },
  lettres() {
    const v = veriteVide(1, 4);
    for (const l of [LETTRE_L, LETTRE_E, LETTRE_N, POINTE]) cotes(v, l);
    return { largeur: 1200, hauteur: 800, verite: v, formes: [LETTRE_L, LETTRE_E, LETTRE_N, POINTE].map((l) => polygone(NOIR, l)), zd: [950 / 1200, 395 / 800], zc: [880.2 / 1200, 150.2 / 800] };
  },
  jointives: () => jointives(false),
  blanc: () => jointives(true),
  jpg: () => ({ ...jointives(true), jpg: 0.55 }),
  trait() {
    const v = veriteVide(1, 4);
    const barre = rect(100.5, 100.2, 700.5, 103.2);
    const montant = rect(800.4, 100.5, 802.4, 500.5);
    const d = { x: 500, y: -450 };
    const n = Math.hypot(d.x, d.y);
    const nx = (-d.y / n) * 2;
    const ny = (d.x / n) * 2;
    const biais = [P(150 + nx, 700 + ny), P(650 + nx, 250 + ny), P(650 - nx, 250 - ny), P(150 - nx, 700 - ny)];
    const c = P(1000.3, 600.4);
    cotes(v, barre);
    cotes(v, montant);
    cotes(v, biais);
    v.cercles.push({ c, r: 150.2 }, { c, r: 147.2 });
    return { largeur: 1200, hauteur: 800, verite: v, formes: [polygone(NOIR, barre), polygone(NOIR, montant), polygone(NOIR, biais), disque(NOIR, c, 150.2, 147.2)], zd: [400 / 1200, 475 / 800], zc: [700.5 / 1200, 101.7 / 800] };
  },
  petit() {
    const k = 0.25;
    const v = veriteVide(1, 3);
    const l = echelle(LETTRE_L, k);
    const e = echelle(LETTRE_E, k);
    const c = P(240.3, 100.4);
    cotes(v, l);
    cotes(v, e);
    v.cercles.push({ c, r: 40.2 });
    return { largeur: 300, hauteur: 200, verite: v, formes: [polygone(NOIR, l), polygone(NOIR, e), disque(NOIR, c, 40.2)], zd: [(c.x + 28.4) / 300, (c.y - 28.4) / 200], zc: [45.1 / 300, 37.6 / 200] };
  },
  binaire() {
    const v = veriteVide(1, 2);
    const c = P(350.4, 400.2);
    cotes(v, LETTRE_N);
    v.cercles.push({ c, r: 200.3 });
    return { largeur: 1200, hauteur: 800, verite: v, sansLissage: true, formes: [polygone(NOIR, LETTRE_N), disque(NOIR, c, 200.3)], zd: [950 / 1200, 395 / 800], zc: [880.2 / 1200, 150.2 / 800] };
  },
};

/** Deux aplats jointifs, un disque blanc posé sur le bleu, un triangle rouge posé sur le jaune */
function jointives(fondBlanc: boolean): Mire {
  const x0 = 100.3;
  const xm = 600.7;
  const x1 = 1000.5;
  const y0 = 150.4;
  const y1 = 650.2;
  const c = P(350.2, 400.6);
  const triangle = [P(700.4, 600.3), P(950.6, 600.3), P(950.6, 250.8)];
  // sur fond blanc, le disque blanc est du fond (un trou) : 3 couleurs ; sinon 4
  const v = veriteVide(fondBlanc ? 3 : 4, fondBlanc ? 3 : 4);
  v.segments.push([P(x0, y0), P(xm, y0)], [P(xm, y0), P(x1, y0)], [P(x1, y0), P(x1, y1)], [P(x1, y1), P(xm, y1)], [P(xm, y1), P(x0, y1)], [P(x0, y1), P(x0, y0)], [P(xm, y0), P(xm, y1)]);
  v.coins.push(P(x0, y0), P(xm, y0), P(x1, y0), P(x1, y1), P(xm, y1), P(x0, y1));
  cotes(v, triangle);
  v.cercles.push({ c, r: 120.5 });
  const formes = [polygone(BLEU, rect(x0, y0, x1, y1)), polygone(JAUNE, rect(xm, y0, x1, y1)), disque(BLANC, c, 120.5), polygone(ROUGE, triangle)];
  const tour = veriteVide(1, 1);
  cotes(tour, rect(x0, y0, x1, y1));
  if (fondBlanc) tour.cercles.push({ c, r: 120.5 });
  return { largeur: 1200, hauteur: 800, verite: v, detourage: tour, formes: fondBlanc ? [fond(BLANC, 1200, 800), ...formes] : formes, zd: [825 / 1200, 425.5 / 800], zc: [xm / 1200, y0 / 800] };
}

/** La même mire, k fois plus grande */
function agrandirMire(m: Mire, k: number): Mire {
  const K = (p: Pt): Pt => ({ x: p.x * k, y: p.y * k });
  const grandir = (v: Verite): Verite => ({
    ...v,
    segments: v.segments.map(([a, b]) => [K(a), K(b)] as [Pt, Pt]),
    cercles: v.cercles.map((c) => ({ c: K(c.c), r: c.r * k })),
    courbes: v.courbes.map((c) => c.map(K)),
    coins: v.coins.map(K),
  });
  return {
    ...m,
    largeur: Math.round(m.largeur * k),
    hauteur: Math.round(m.hauteur * k),
    verite: grandir(m.verite),
    detourage: m.detourage && grandir(m.detourage),
    formes: m.formes.map((f) => ({
      couleur: f.couleur,
      dedans: (x: number, y: number) => f.dedans(x / k, y / k),
      bord: (x: number, y: number) => f.bord(x / k, y / k) * k,
      peindre(ctx: CanvasRenderingContext2D) {
        ctx.save();
        ctx.scale(k, k);
        f.peindre(ctx);
        ctx.restore();
      },
    })),
  };
}

// ------------------------------------------------------------
// Chargement de la source
// ------------------------------------------------------------

interface Source {
  nom: string;
  image: HTMLImageElement | HTMLCanvasElement;
  largeur: number;
  hauteur: number;
  mire: Mire | null;
}

async function imageDepuis(blob: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(blob);
  const img = new Image();
  img.src = url;
  await img.decode();
  return img;
}

async function charger(): Promise<Source> {
  const nomMire = q.get('mire');
  if (nomMire) {
    const fabrique = MIRES[nomMire];
    if (!fabrique) throw new Error('mire inconnue : ' + nomMire);
    const mire = q.has('taille') ? agrandirMire(fabrique(), Number(q.get('taille'))) : fabrique();
    let c: HTMLCanvasElement;
    if (q.get('rendu') === 'canvas') {
      c = document.createElement('canvas');
      c.width = mire.largeur;
      c.height = mire.hauteur;
      for (const f of mire.formes) f.peindre(c.getContext('2d')!);
    } else c = rendreExact(mire);
    if (mire.sansLissage) {
      const ctx = c.getContext('2d')!;
      const d = ctx.getImageData(0, 0, c.width, c.height);
      for (let i = 3; i < d.data.length; i += 4) d.data[i] = d.data[i] >= 128 ? 255 : 0;
      ctx.putImageData(d, 0, 0);
    }
    if (mire.jpg) {
      const blob = await new Promise<Blob>((ok, ko) => c.toBlob((b) => (b ? ok(b) : ko(new Error('JPEG impossible'))), 'image/jpeg', mire.jpg));
      const img = await imageDepuis(blob);
      return { nom: 'mire_' + nomMire, image: img, largeur: img.naturalWidth, hauteur: img.naturalHeight, mire };
    }
    return { nom: 'mire_' + nomMire, image: c, largeur: c.width, hauteur: c.height, mire };
  }
  const fichier = q.get('fichier');
  if (!fichier) throw new Error('paramètre attendu : ?fichier=… ou ?mire=…');
  const img = await imageDepuis(await (await fetch(fichier)).blob());
  return { nom: (fichier.split('/').pop() ?? 'image').replace(/\W+/g, '_'), image: img, largeur: img.naturalWidth, hauteur: img.naturalHeight, mire: null };
}

// ------------------------------------------------------------
// Repère : du Dessin (centré, y vers le haut, pixels de l'image analysée)
// aux pixels de l'image d'origine
// ------------------------------------------------------------

interface Repere {
  /** pixels analysés par pixel d'image */
  k: number;
  L: number;
  H: number;
  /** centre du dessin dans l'image analysée (y vers le haut) */
  cx: number;
  cy: number;
  exact: boolean;
  /**
   * La taille analysée est arrondie au pixel en largeur et en hauteur : les deux échelles diffèrent
   * d'un rien (un tiers de pixel sur 2 400). `aplomb` ramène les hauteurs à l'échelle des largeurs.
   */
  aplomb: number;
  /** bruit mesuré, durée des étapes et points relevés avant mise au propre (nouveau lecteur seulement) */
  grain?: number;
  temps?: Record<string, number>;
  releves?: Pt[][];
}

function repere(s: Source, options: lecteur.OptionsImage): Repere {
  if (!ANCIEN) {
    const t = lecteur.tracerImage(s.image, s.largeur, s.hauteur, { ...options });
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of t.pieces) {
      for (const r of p.regions) {
        for (const pt of r.ext) {
          minX = Math.min(minX, pt.x);
          maxX = Math.max(maxX, pt.x);
          minY = Math.min(minY, pt.y);
          maxY = Math.max(maxY, pt.y);
        }
      }
    }
    const aplomb = t.largeur / s.largeur / (t.hauteur / s.hauteur);
    const releves = t.releves.map((a) => a.map((p) => ({ x: p.x, y: p.y * aplomb })));
    return { k: t.largeur / s.largeur, L: t.largeur, H: t.hauteur, cx: (minX + maxX) / 2, cy: (minY + maxY) / 2, exact: true, aplomb, grain: t.grain, temps: t.temps, releves };
  }
  // Ancien lecteur : le rendu « imprimé » pose l'image entière sur sa pièce, sa
  // boîte donne donc le repère (exact tant que les deux lectures ont la même emprise).
  const d = ancienImageVersDessin(s.image, s.largeur, s.hauteur, { ...options, mode: 'imprime' });
  const b = d.pieces[0].motif!.boite;
  const k = (b.maxX - b.minX) / s.largeur;
  return { k, L: b.maxX - b.minX, H: b.maxY - b.minY, cx: -b.minX, cy: -b.minY, exact: false, aplomb: k / ((b.maxY - b.minY) / s.hauteur) };
}

// ------------------------------------------------------------
// Recherche du plus proche : grille de segments
// ------------------------------------------------------------


class Grille {
  private cases = new Map<number, number[]>();
  private segs: [Pt, Pt][] = [];
  constructor(private pas = 8) {}
  private cle(x: number, y: number): number {
    return (Math.floor(y / this.pas) + 4096) * 16384 + Math.floor(x / this.pas) + 4096;
  }
  ajouter(a: Pt, b: Pt): void {
    const i = this.segs.push([a, b]) - 1;
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / (this.pas / 2)));
    let derniere = -1;
    for (let j = 0; j <= n; j++) {
      const c = this.cle(a.x + ((b.x - a.x) * j) / n, a.y + ((b.y - a.y) * j) / n);
      if (c === derniere) continue;
      derniere = c;
      const liste = this.cases.get(c) ?? this.cases.set(c, []).get(c)!;
      if (liste[liste.length - 1] !== i) liste.push(i);
    }
  }
  /** distance au segment le plus proche (Infinity au-delà d'un pas de grille) */
  distance(p: Pt): number {
    let d = Infinity;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const liste = this.cases.get(this.cle(p.x + dx * this.pas, p.y + dy * this.pas));
        if (!liste) continue;
        for (const i of liste) d = Math.min(d, distSegment(p, this.segs[i][0], this.segs[i][1]));
      }
    }
    return d;
  }
}

// ------------------------------------------------------------
// Mesures
// ------------------------------------------------------------

type Anneaux = Pt[][];

/** Tous les contours du dessin, dans le repère de l'image analysée (y vers le bas) */
function contours(dessin: Dessin, r: Repere): { parPiece: Anneaux[]; tous: Anneaux } {
  const parPiece = dessin.pieces.map((p) => p.regions.flatMap((reg) => [reg.ext, ...reg.trous].map((a) => a.map((pt) => ({ x: pt.x + r.cx, y: (r.H - (pt.y + r.cy)) * r.aplomb })))));
  return { parPiece, tous: parPiece.flat() };
}

const aireSignee = (a: Pt[]): number => {
  let s = 0;
  for (let i = 0, j = a.length - 1; i < a.length; j = i++) s += a[j].x * a[i].y - a[i].x * a[j].y;
  return s / 2;
};

/**
 * Lamelles : depuis chaque bord de pièce, on avance vers l'extérieur ; si une
 * AUTRE pièce commence à moins de 2 px sans toucher, l'intervalle est une
 * lamelle (zone non couverte entre deux couleurs voisines). Unités : pixels de
 * l'image analysée.
 */
function lamelles(dessin: Dessin): { surface: number; largeurMax: number; longueurJointive: number } {
  const PAS = [0.12, 0.25, 0.4, 0.6, 0.8, 1, 1.25, 1.5, 2];
  const boites = dessin.pieces.map((p) =>
    p.regions.map((reg) => {
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const pt of reg.ext) {
        minX = Math.min(minX, pt.x);
        maxX = Math.max(maxX, pt.x);
        minY = Math.min(minY, pt.y);
        maxY = Math.max(maxY, pt.y);
      }
      return { minX, minY, maxX, maxY };
    })
  );
  const dans = (i: number, p: Pt): boolean => {
    const piece = dessin.pieces[i];
    for (let j = 0; j < piece.regions.length; j++) {
      const b = boites[i][j];
      if (p.x < b.minX || p.x > b.maxX || p.y < b.minY || p.y > b.maxY) continue;
      if (contient([piece.regions[j]], p)) return true;
    }
    return false;
  };
  let surface = 0;
  let largeurMax = 0;
  let jointive = 0;
  dessin.pieces.forEach((piece, i) => {
    for (const reg of piece.regions) {
      [reg.ext, ...reg.trous].forEach((anneau, rang) => {
        // la matière est à gauche du sens de parcours quand l'extérieur tourne dans le sens positif
        const s = aireSignee(anneau);
        const sens = (rang === 0 ? s > 0 : s < 0) ? 1 : -1;
        for (let a = 0; a < anneau.length; a++) {
          const A = anneau[a];
          const B = anneau[(a + 1) % anneau.length];
          const l = Math.hypot(B.x - A.x, B.y - A.y);
          if (l < 1e-6) continue;
          const nx = ((B.y - A.y) / l) * sens;
          const ny = (-(B.x - A.x) / l) * sens;
          const n = Math.max(1, Math.round(l));
          const ds = l / n;
          for (let j = 0; j < n; j++) {
            const t = (j + 0.5) / n;
            const x = A.x + (B.x - A.x) * t;
            const y = A.y + (B.y - A.y) * t;
            let avant = 0;
            for (const pas of PAS) {
              const p = { x: x + nx * pas, y: y + ny * pas };
              if (dans(i, p)) break;
              let voisine = false;
              for (let o = 0; o < dessin.pieces.length && !voisine; o++) if (o !== i && dans(o, p)) voisine = true;
              if (voisine) {
                jointive += ds;
                if (pas > PAS[0]) {
                  const largeur = (avant + pas) / 2;
                  surface += (largeur * ds) / 2;
                  largeurMax = Math.max(largeurMax, largeur);
                }
                break;
              }
              avant = pas;
            }
          }
        }
      });
    }
  });
  return { surface, largeurMax, longueurJointive: jointive / 2 };
}

interface MesuresMire {
  /** plus grand écart du tracé au contour vrai, et du contour vrai au tracé (px analysés) */
  ecartTraceMax: number;
  ecartVeriteMax: number;
  ecartMoyen: number;
  /** plus grande distance d'un coin vrai au sommet le plus proche */
  coinMax: number;
  /** sommets posés au milieu d'un côté droit (un côté droit = 2 sommets : 0 attendu) */
  sommetsEnTrop: number;
  cotesDroits: number;
  /** plus grand changement de direction entre deux segments, sur les courbes (degrés) */
  angleMaxCourbes: number;
  /** où le tracé s'écarte le plus du vrai, et où une courbe fait son plus grand angle (pixels de l'image d'origine) */
  pire: Pt;
  pireAngle: Pt;
  /** écart des points RELEVÉS (avant mise au propre) au contour vrai, hors des coins */
  brutMax: number;
  brutMoyen: number;
  /** les points relevés les plus écartés (pixels analysés) : pour comprendre d'où vient un écart */
  brutPires: { x: number; y: number; d: number }[];
}

function mesurerMire(v: Verite, anneaux: Anneaux, k: number, releves: Pt[][] | undefined): MesuresMire {
  const K = (p: Pt): Pt => ({ x: p.x * k, y: p.y * k });
  const segments = v.segments.map(([a, b]) => [K(a), K(b)] as [Pt, Pt]);
  const cercles = v.cercles.map((c) => ({ c: K(c.c), r: c.r * k }));
  const grilleCourbes = new Grille();
  for (const c of v.courbes) for (let i = 0; i + 1 < c.length; i++) grilleCourbes.ajouter(K(c[i]), K(c[i + 1]));
  const distCourbe = (p: Pt): number => {
    let d = grilleCourbes.distance(p);
    for (const c of cercles) d = Math.min(d, Math.abs(Math.hypot(p.x - c.c.x, p.y - c.c.y) - c.r));
    return d;
  };
  const distDroite = (p: Pt): number => {
    let d = Infinity;
    for (const [a, b] of segments) d = Math.min(d, distSegment(p, a, b));
    return d;
  };
  // tracé → vrai
  let traceMax = 0;
  let somme = 0;
  let nb = 0;
  let pire: Pt = { x: 0, y: 0 };
  const grilleTrace = new Grille();
  for (const a of anneaux) {
    for (let i = 0; i < a.length; i++) {
      const A = a[i];
      const B = a[(i + 1) % a.length];
      grilleTrace.ajouter(A, B);
      const n = Math.max(1, Math.ceil(Math.hypot(B.x - A.x, B.y - A.y) / 0.25));
      for (let j = 0; j < n; j++) {
        const p = { x: A.x + ((B.x - A.x) * j) / n, y: A.y + ((B.y - A.y) * j) / n };
        const d = Math.min(distDroite(p), distCourbe(p));
        if (d > traceMax) {
          traceMax = d;
          pire = { x: p.x / k, y: p.y / k };
        }
        somme += d;
        nb++;
      }
    }
  }
  // vrai → tracé
  let veriteMax = 0;
  const voir = (p: Pt) => (veriteMax = Math.max(veriteMax, Math.min(16, grilleTrace.distance(p))));
  for (const [a, b] of segments) {
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.5));
    for (let j = 0; j <= n; j++) voir({ x: a.x + ((b.x - a.x) * j) / n, y: a.y + ((b.y - a.y) * j) / n });
  }
  for (const c of cercles) {
    const n = Math.ceil((Math.PI * 2 * c.r) / 0.5);
    for (let j = 0; j < n; j++) voir({ x: c.c.x + c.r * Math.cos((j / n) * Math.PI * 2), y: c.c.y + c.r * Math.sin((j / n) * Math.PI * 2) });
  }
  for (const c of v.courbes) for (let i = 0; i < c.length; i += 2) voir(K(c[i]));
  // coins et côtés droits
  const sommets = anneaux.flat();
  let coinMax = 0;
  for (const c of v.coins.map(K)) {
    let d = Infinity;
    for (const s of sommets) d = Math.min(d, Math.hypot(s.x - c.x, s.y - c.y));
    coinMax = Math.max(coinMax, d);
  }
  let enTrop = 0;
  let cotesDroits = 0;
  for (const [a, b] of segments) {
    if (Math.hypot(b.x - a.x, b.y - a.y) < 8) continue;
    cotesDroits++;
    for (const s of sommets) if (distSegment(s, a, b) <= 0.6 && Math.hypot(s.x - a.x, s.y - a.y) > 2 && Math.hypot(s.x - b.x, s.y - b.y) > 2) enTrop++;
  }
  // facettes sur les courbes
  let angleMax = 0;
  let pireAngle: Pt = { x: 0, y: 0 };
  for (const a of anneaux) {
    for (let i = 0; i < a.length; i++) {
      const p = a[i];
      if (distCourbe(p) > 1 || distDroite(p) < 2) continue;
      const o = a[(i + a.length - 1) % a.length];
      const s = a[(i + 1) % a.length];
      const t = (Math.abs(Math.atan2((p.x - o.x) * (s.y - p.y) - (p.y - o.y) * (s.x - p.x), (p.x - o.x) * (s.x - p.x) + (p.y - o.y) * (s.y - p.y))) * 180) / Math.PI;
      if (t > angleMax) {
        angleMax = t;
        pireAngle = { x: p.x / k, y: p.y / k };
      }
    }
  }
  // les points relevés, avant mise au propre (à plus de 2,5 px des coins, que l'image arrondit)
  let brutMax = 0;
  let brutSomme = 0;
  let brutNb = 0;
  const brutPires: { x: number; y: number; d: number }[] = [];
  const coins = v.coins.map(K);
  for (const releve of releves ?? []) {
    for (const p of releve) {
      if (coins.some((c) => Math.hypot(p.x - c.x, p.y - c.y) < 2.5 * Math.max(1, k))) continue;
      const d = Math.min(distDroite(p), distCourbe(p));
      brutMax = Math.max(brutMax, d);
      brutSomme += d;
      brutNb++;
      if (d > 0.15) brutPires.push({ x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100, d: Math.round(d * 1000) / 1000 });
    }
  }
  brutPires.sort((a, b) => b.d - a.d);
  return { ecartTraceMax: traceMax, ecartVeriteMax: veriteMax, ecartMoyen: nb ? somme / nb : 0, coinMax, sommetsEnTrop: enTrop, cotesDroits, angleMaxCourbes: angleMax, pire, pireAngle, brutMax, brutMoyen: brutNb ? brutSomme / brutNb : 0, brutPires: brutPires.slice(0, 30) };
}

/**
 * Plis : sommets où le contour tourne de 9° à 25° entre deux segments courts
 * (moins de 6 px). Une courbe bien rendue tourne de moins de 8° par segment,
 * un vrai coin de bien plus de 25° : entre les deux, c'est une cassure ou une
 * micro-ondulation, qui accrocherait la lumière sur la tranche en 3D.
 */
function plis(anneaux: Anneaux, k: number): { nombre: number; angleMax: number; ou: Pt } {
  const court = 6 * Math.max(1, k);
  let nombre = 0;
  let angleMax = 0;
  let ou: Pt = { x: 0, y: 0 };
  for (const a of anneaux) {
    const n = a.length;
    if (n < 4) continue;
    for (let i = 0; i < n; i++) {
      const o = a[(i + n - 1) % n];
      const p = a[i];
      const s = a[(i + 1) % n];
      if (Math.hypot(p.x - o.x, p.y - o.y) > court || Math.hypot(s.x - p.x, s.y - p.y) > court) continue;
      const t = (Math.abs(Math.atan2((p.x - o.x) * (s.y - p.y) - (p.y - o.y) * (s.x - p.x), (p.x - o.x) * (s.x - p.x) + (p.y - o.y) * (s.y - p.y))) * 180) / Math.PI;
      if (t < 9 || t > 25) continue;
      nombre++;
      if (t > angleMax) {
        angleMax = t;
        ou = { x: p.x / k, y: p.y / k };
      }
    }
  }
  return { nombre, angleMax, ou };
}

// ------------------------------------------------------------
// Dessin des vues
// ------------------------------------------------------------

function chemin(ctx: CanvasRenderingContext2D, anneaux: Anneaux, f: (p: Pt) => Pt): void {
  ctx.beginPath();
  for (const a of anneaux) {
    a.forEach((p, i) => {
      const m = f(p);
      if (i) ctx.lineTo(m.x, m.y);
      else ctx.moveTo(m.x, m.y);
    });
    ctx.closePath();
  }
}

/** Le tracé repeint à la taille (l × h) : pièces dans l'ordre, les motifs repris de l'image */
function repeindre(ctx: CanvasRenderingContext2D, dessin: Dessin, parPiece: Anneaux[], s: Source, echelleVue: number, k: number): void {
  dessin.pieces.forEach((piece, i) => {
    chemin(ctx, parPiece[i], (p) => ({ x: (p.x / k) * echelleVue, y: (p.y / k) * echelleVue }));
    if (piece.motif) {
      ctx.save();
      ctx.clip('evenodd');
      ctx.drawImage(s.image, 0, 0, s.largeur * echelleVue, s.hauteur * echelleVue);
      ctx.restore();
    } else {
      ctx.fillStyle = piece.couleur;
      ctx.fill('evenodd');
    }
  });
}

function partDifferente(dessin: Dessin, parPiece: Anneaux[], s: Source, k: number): { part: number; moyen: number } {
  const e = Math.min(1, Math.sqrt(4_000_000 / (s.largeur * s.hauteur)));
  const l = Math.round(s.largeur * e);
  const h = Math.round(s.hauteur * e);
  const toile = () => {
    const c = document.createElement('canvas');
    c.width = l;
    c.height = h;
    return c.getContext('2d', { willReadFrequently: true })!;
  };
  const a = toile();
  a.drawImage(s.image, 0, 0, l, h);
  const pa = a.getImageData(0, 0, l, h).data;
  const b = toile();
  // image opaque : son fond uni (retiré du tracé) est remis pour comparer
  if (pa[3] >= 250) {
    b.fillStyle = `rgb(${pa[0]},${pa[1]},${pa[2]})`;
    b.fillRect(0, 0, l, h);
  }
  // Pièce imprimée sur fond transparent : seul le détourage est comparé (l'image
  // découpée par un contour lissé serait lissée deux fois sur ses bords).
  const detourage = pa[3] < 250 && dessin.pieces.some((p) => p.motif);
  if (detourage) {
    b.fillStyle = '#fff';
    for (const anneaux of parPiece) {
      chemin(b, anneaux, (p) => ({ x: (p.x / k) * e, y: (p.y / k) * e }));
      b.fill('evenodd');
    }
  } else repeindre(b, dessin, parPiece, s, e, k);
  const pb = b.getImageData(0, 0, l, h).data;
  let n = 0;
  let somme = 0;
  for (let i = 0; i < pa.length; i += 4) {
    const aa = pa[i + 3] / 255;
    const ab = pb[i + 3] / 255;
    // à contraste égal : un bord déplacé de 0,2 px « diffère », en couleurs comme en opacité seule
    const d = detourage
      ? Math.abs(pa[i + 3] - pb[i + 3]) * 2
      : Math.abs(pa[i] * aa - pb[i] * ab) + Math.abs(pa[i + 1] * aa - pb[i + 1] * ab) + Math.abs(pa[i + 2] * aa - pb[i + 2] * ab) + Math.abs(pa[i + 3] - pb[i + 3]);
    somme += d;
    if (d > SEUIL_PIXEL) n++;
  }
  return { part: n / (l * h), moyen: somme / (l * h) };
}

/** Où regarder de près, si l'URL ne le dit pas : le bord le plus en biais, le coin le plus net */
function choisirZooms(anneaux: Anneaux, k: number, s: Source): { zd: [number, number]; zc: [number, number] } {
  let zd: Pt | null = null;
  let zc: Pt | null = null;
  let noteD = 0;
  let noteC = 0;
  for (const a of anneaux) {
    // contour repris tous les pixels d'image
    const pts: Pt[] = [];
    for (let i = 0; i < a.length; i++) {
      const A = a[i];
      const B = a[(i + 1) % a.length];
      const n = Math.max(1, Math.round(Math.hypot(B.x - A.x, B.y - A.y) / k));
      for (let j = 0; j < n; j++) pts.push({ x: (A.x + ((B.x - A.x) * j) / n) / k, y: (A.y + ((B.y - A.y) * j) / n) / k });
    }
    const n = pts.length;
    if (n < 80) continue;
    for (let i = 0; i < n; i += 3) {
      const p = pts[i];
      if (p.x < 50 || p.y < 40 || p.x > s.largeur - 50 || p.y > s.hauteur - 40) continue;
      const o = pts[(i - 30 + n) % n];
      const f = pts[(i + 30) % n];
      const corde = Math.hypot(f.x - o.x, f.y - o.y);
      const biais = Math.abs(Math.sin(2 * Math.atan2(f.y - o.y, f.x - o.x)));
      const d = biais * Math.pow(corde / 60, 4);
      if (d > noteD) {
        noteD = d;
        zd = p;
      }
      const o2 = pts[(i - 4 + n) % n];
      const f2 = pts[(i + 4) % n];
      const o1 = pts[(i - 24 + n) % n];
      const f1 = pts[(i + 24) % n];
      const virage = Math.abs(Math.atan2((o2.x - o1.x) * (f1.y - f2.y) - (o2.y - o1.y) * (f1.x - f2.x), (o2.x - o1.x) * (f1.x - f2.x) + (o2.y - o1.y) * (f1.y - f2.y)));
      const droit = (Math.hypot(o2.x - o1.x, o2.y - o1.y) / 20) * (Math.hypot(f1.x - f2.x, f1.y - f2.y) / 20);
      const c = Math.min(virage, Math.PI - virage + 0.6) * droit * droit;
      if (c > noteC) {
        noteC = c;
        zc = p;
      }
    }
  }
  const part = (p: Pt | null): [number, number] => (p ? [p.x / s.largeur, p.y / s.hauteur] : [0.5, 0.5]);
  return { zd: part(zd), zc: part(zc) };
}

function agrandir(toile: HTMLCanvasElement, s: Source, anneaux: Anneaux, k: number, centre: [number, number], releves?: Pt[][]): void {
  const ctx = toile.getContext('2d')!;
  const l = toile.width / GROSSI;
  const h = toile.height / GROSSI;
  const x0 = Math.max(0, Math.min(s.largeur - l, centre[0] * s.largeur - l / 2));
  const y0 = Math.max(0, Math.min(s.hauteur - h, centre[1] * s.hauteur - h / 2));
  ctx.fillStyle = GRIS;
  ctx.fillRect(0, 0, toile.width, toile.height);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(s.image, x0, y0, l, h, 0, 0, toile.width, toile.height);
  const f = (p: Pt): Pt => ({ x: (p.x / k - x0) * GROSSI, y: (p.y / k - y0) * GROSSI });
  chemin(ctx, anneaux, f);
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = '#ff2bd6';
  ctx.stroke();
  // points relevés avant mise au propre (petits points clairs)
  ctx.fillStyle = '#7df9ff';
  for (const releve of releves ?? []) {
    for (const p of releve) {
      const m = f(p);
      if (m.x >= 0 && m.y >= 0 && m.x <= toile.width && m.y <= toile.height) ctx.fillRect(m.x - 1, m.y - 1, 2, 2);
    }
  }
  ctx.fillStyle = '#ffe14a';
  ctx.strokeStyle = '#000';
  ctx.lineWidth = 0.8;
  for (const a of anneaux) {
    for (const p of a) {
      const m = f(p);
      if (m.x < -4 || m.y < -4 || m.x > toile.width + 4 || m.y > toile.height + 4) continue;
      ctx.beginPath();
      ctx.arc(m.x, m.y, 2.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }
}

// ------------------------------------------------------------
// Déroulement
// ------------------------------------------------------------

const nombre = (v: number, d = 2) => (Number.isFinite(v) ? v.toFixed(d).replace('.', ',') : '—');

async function demarrer(): Promise<void> {
  const s = await charger();
  const options: lecteur.OptionsImage = { mode, nom: s.nom, interieurPlein: q.has('plein') };
  const temps: number[] = [];
  let dessin!: Dessin;
  for (let i = 0; i < 3; i++) {
    const t = performance.now();
    dessin = (ANCIEN ? ancienImageVersDessin : lecteur.imageVersDessin)(s.image, s.largeur, s.hauteur, { ...options });
    temps.push(performance.now() - t);
  }
  const r = repere(s, options);
  const { parPiece, tous } = contours(dessin, r);

  // vues d'ensemble
  const empile = s.largeur / s.hauteur >= 3;
  el('haut').classList.toggle('empile', empile);
  const e = empile ? Math.min(1580 / s.largeur, 196 / s.hauteur) : Math.min(786 / s.largeur, 420 / s.hauteur);
  const l = Math.round(s.largeur * e);
  const h = Math.round(s.hauteur * e);
  const vueImage = el<HTMLCanvasElement>('vue-image');
  const vueTrace = el<HTMLCanvasElement>('vue-trace');
  for (const c of [vueImage, vueTrace]) {
    c.width = l;
    c.height = h;
  }
  vueImage.getContext('2d')!.drawImage(s.image, 0, 0, l, h);
  const ct = vueTrace.getContext('2d')!;
  repeindre(ct, dessin, parPiece, s, e, r.k);
  ct.fillStyle = '#ff2bd6';
  for (const a of tous) for (const p of a) ct.fillRect((p.x / r.k) * e - 1, (p.y / r.k) * e - 1, 2, 2);

  // agrandissements
  // (« zd=pire » sur une mire : là où le tracé s'écarte le plus du contour vrai ; « zc=pli » : au pli le plus marqué)
  const pli = plis(tous, r.k);
  const verite = s.mire ? ((mode === 'imprime' && s.mire.detourage) || s.mire.verite) : null;
  const mire = verite ? mesurerMire(verite, tous, r.k, r.releves) : null;
  const lire = (cle: string): [number, number] | null => {
    if (q.get(cle) === 'pire' && mire) return [mire.pire.x / s.largeur, mire.pire.y / s.hauteur];
    if (q.get(cle) === 'angle' && mire) return [mire.pireAngle.x / s.largeur, mire.pireAngle.y / s.hauteur];
    if (q.get(cle) === 'pli') return [pli.ou.x / s.largeur, pli.ou.y / s.hauteur];
    return q.has(cle) ? (q.get(cle)!.split(',').map(Number) as [number, number]) : null;
  };
  const auto = choisirZooms(tous, r.k, s);
  const zd = lire('zd') ?? s.mire?.zd ?? auto.zd;
  const zc = lire('zc') ?? s.mire?.zc ?? auto.zc;
  agrandir(el<HTMLCanvasElement>('zoom-diagonale'), s, tous, r.k, zd, r.releves);
  agrandir(el<HTMLCanvasElement>('zoom-coin'), s, tous, r.k, zc, r.releves);
  let liste: unknown = null;
  if (q.has('liste')) {
    const c = { x: zc[0] * s.largeur * r.k, y: zc[1] * s.hauteur * r.k };
    const pres = (p: Pt) => Math.hypot(p.x - c.x, p.y - c.y) < 8 * Math.max(1, r.k);
    const arrondi = (v: number) => Math.round(v * 1000) / 1000;
    liste = {
      centre: c,
      sommets: tous.flatMap((a, n) => a.map((p, i) => ({ n, i, x: arrondi(p.x), y: arrondi(p.y) })).filter(pres)),
      releves: (r.releves ?? []).flatMap((a, n) => a.map((p, i) => ({ n, i, x: arrondi(p.x), y: arrondi(p.y) })).filter(pres)),
    };
  }

  // mesures
  const diff = partDifferente(dessin, parPiece, s, r.k);
  const lam = lamelles(dessin);
  const regions = dessin.pieces.reduce((n, p) => n + p.regions.length, 0);
  const sommets = tous.reduce((n, a) => n + a.length, 0);
  const recouvrement = dessin.pieces.reduce((n, p) => n + aire(p.regions), 0) - aire(unir(...dessin.pieces.map((p) => p.regions as Region[])));
  const mesures = {
    nom: q.get('nom') ?? s.nom,
    source: q.get('fichier') ?? 'mire ' + q.get('mire'),
    mode,
    image: { largeur: s.largeur, hauteur: s.hauteur },
    analyse: { largeur: r.L, hauteur: r.H, echelle: r.k, repereExact: r.exact },
    pieces: dessin.pieces.length,
    regions,
    sommets,
    couleurs: dessin.pieces.map((p) => p.couleur),
    regionsParPiece: dessin.pieces.map((p) => p.regions.length),
    partPixelsDifferents: diff.part,
    ecartMoyenPixels: diff.moyen,
    lamellesPx2: lam.surface,
    lamelleLargeurMax: lam.largeurMax,
    longueurJointivePx: lam.longueurJointive,
    recouvrementPx2: recouvrement,
    plis: pli.nombre,
    pliMax: pli.angleMax,
    tempsMs: { premier: temps[0], meilleur: Math.min(...temps) },
    grain: r.grain ?? null,
    etapesMs: r.temps ?? null,
    mire: mire && verite ? { ...mire, piecesAttendues: verite.pieces, regionsAttendues: verite.regions } : null,
    fondParCouleur: !!dessin.fondParCouleur,
    remarques: dessin.remarques,
    liste,
    releve: q.has('releve') ? (r.releves?.[Number(q.get('releve'))] ?? null) : null,
    anneaux: q.has('anneaux') ? tous.map((a) => a.map((p) => [Math.round(p.x * 100) / 100, Math.round(p.y * 100) / 100])) : null,
  };

  const ok = (b: boolean, t: string) => `<span class="${b ? 'ok' : 'ko'}">${t}</span>`;
  const lignes = [
    `<b>${mesures.nom}</b> — ${mesures.source} — lecture « ${mode} »` + (ANCIEN ? ' — ANCIEN LECTEUR' : ''),
    `image ${s.largeur} × ${s.hauteur} px, analysée à ${Math.round(r.L)} × ${Math.round(r.H)} px (× ${nombre(r.k, 3)})`,
    `pièces : <b>${mesures.pieces}</b> (${mesures.couleurs.join(' ')}) · formes : <b>${regions}</b> · sommets : <b>${sommets}</b>`,
    `pixels différents (écart > ${SEUIL_PIXEL}) : <b>${nombre(diff.part * 100, 3)} %</b> · écart moyen ${nombre(diff.moyen, 2)}`,
    `lamelles entre couleurs voisines : ${ok(lam.surface < 0.5, nombre(lam.surface, 1) + ' px²')} (largeur max ${nombre(lam.largeurMax)} px, sur ${nombre(lam.longueurJointive, 0)} px de bord commun) · recouvrement ${nombre(recouvrement, 1)} px²`,
    `plis (virage de 9° à 25° entre deux segments courts) : ${ok(pli.nombre === 0, String(pli.nombre))}` + (pli.nombre ? ` — le plus marqué : ${nombre(pli.angleMax, 1)}° en (${nombre(pli.ou.x, 0)} ; ${nombre(pli.ou.y, 0)})` : ''),
    `temps : premier passage <b>${nombre(temps[0], 0)} ms</b>, meilleur ${nombre(Math.min(...temps), 0)} ms` + (r.grain ? ` · grain ${nombre(r.grain, 2)}` : ''),
  ];
  if (r.temps) lignes.push('étapes : ' + Object.entries(r.temps).map(([n, t]) => `${n} ${nombre(t, t < 10 ? 2 : 0)}`).join(' · '));
  if (mire && s.mire) {
    const v = verite!;
    // Critères : 0,35 px d'écart, 0,5 px aux coins — en pixels de l'image d'origine quand elle a été
    // agrandie avant l'analyse (un pixel analysé n'en est alors qu'une fraction) ; 0,5 px pour un JPG.
    const u = Math.max(1, r.k);
    const seuil = (s.mire?.jpg ? 0.5 : 0.35) * u;
    lignes.push(
      '',
      `<b>Contre le contour vrai</b> (pixels de l'image analysée` + (u > 1 ? ` : ${nombre(u, 0)} par pixel de l'image d'origine)` : ')'),
      `écart max tracé → vrai : ${ok(mire.ecartTraceMax <= seuil, nombre(mire.ecartTraceMax, 3))} · vrai → tracé : ${ok(mire.ecartVeriteMax <= seuil, nombre(mire.ecartVeriteMax, 3))} · moyen ${nombre(mire.ecartMoyen, 3)}` + (u > 1 ? ` (soit ${nombre(Math.max(mire.ecartTraceMax, mire.ecartVeriteMax) / u, 3)} px d'origine)` : ''),
      `coins : écart max ${ok(mire.coinMax <= 0.5 * u, nombre(mire.coinMax, 3))} px · sommets en trop sur ${mire.cotesDroits} côtés droits : ${ok(mire.sommetsEnTrop === 0, String(mire.sommetsEnTrop))}`,
      `plus grand angle entre deux segments d'une courbe : ${nombre(mire.angleMaxCourbes, 1)}°` + (r.releves ? ` · points relevés : écart max ${nombre(mire.brutMax, 3)}, moyen ${nombre(mire.brutMoyen, 3)}` : ''),
      `pire écart en (${nombre(mire.pire.x, 1)} ; ${nombre(mire.pire.y, 1)}) px de l'image`,
      `couleurs : ${ok(mesures.pieces === v.pieces, mesures.pieces + ' / ' + v.pieces)} · formes : ${ok(regions === v.regions, regions + ' / ' + v.regions)}`
    );
  }
  if (dessin.remarques.length) lignes.push('', ...dessin.remarques);
  // « &pixels=x,y » : opacité et couleur des pixels autour d'un point de l'image (pour comprendre un écart)
  if (q.has('pixels')) {
    const [px0, py0] = q.get('pixels')!.split(',').map(Number);
    const c = document.createElement('canvas');
    c.width = s.largeur;
    c.height = s.hauteur;
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(s.image, 0, 0);
    const d = ctx.getImageData(Math.round(px0) - 4, Math.round(py0) - 4, 9, 9).data;
    const grille: string[] = [];
    for (let y = 0; y < 9; y++) grille.push(Array.from({ length: 9 }, (_, x) => `${d[(y * 9 + x) * 4]},${d[(y * 9 + x) * 4 + 1]},${d[(y * 9 + x) * 4 + 2]},${d[(y * 9 + x) * 4 + 3]}`).join(' | '));
    (mesures as Record<string, unknown>).pixels = { origine: [Math.round(px0) - 4, Math.round(py0) - 4], lignes: grille };
  }
  el('mesures').innerHTML = lignes.join('\n');
  el('titre-image').textContent = `Image d'origine — ${s.largeur} × ${s.hauteur} px`;

  await fetch('/__mesure?nom=trace_' + encodeURIComponent(mesures.nom), { method: 'POST', body: JSON.stringify(mesures, null, 1) });
  document.body.dataset.pret = '1';
}

demarrer().catch(async (err) => {
  console.error('BANC TRACE', err);
  el('mesures').textContent = 'Erreur : ' + (err instanceof Error ? err.message + '\n' + err.stack : String(err));
  await fetch('/__mesure?nom=trace_' + encodeURIComponent(q.get('nom') ?? 'erreur'), { method: 'POST', body: JSON.stringify({ erreur: String(err) }) }).catch(() => undefined);
  document.body.dataset.pret = 'erreur';
});

// ------------------------------------------------------------
// L'ancien lecteur d'images (celui d'avant le 12/11/2026), gardé ici tel quel
// pour pouvoir toujours mesurer « avant » avec les mêmes mires : &lecteur=ancien
// (masque en tout ou rien adouci 3×3, carrés mobiles, simplification à 0,4 px,
// chaque couleur tracée à part).
// ------------------------------------------------------------

function ancienCanvas(source: CanvasImageSource, l: number, h: number, cote: number): HTMLCanvasElement {
  const k = Math.min(1, cote / Math.max(l, h));
  const c = document.createElement('canvas');
  c.width = Math.max(2, Math.round(l * k));
  c.height = Math.max(2, Math.round(h * k));
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, c.width, c.height);
  return c;
}

function ancienFond(px: Uint8ClampedArray, L: number, H: number, interieurPlein: boolean): { masque: Uint8Array; trouve: boolean; parCouleur: boolean } {
  const masque = new Uint8Array(L * H);
  let transparents = 0;
  for (let i = 0; i < L * H; i++) if (px[i * 4 + 3] < 128) transparents++;
  if (transparents > L * H * 0.02) {
    for (let i = 0; i < L * H; i++) masque[i] = px[i * 4 + 3] < 128 ? 1 : 0;
    return { masque, trouve: true, parCouleur: false };
  }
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
  const proche = (i: number, tol: number) => Math.abs(px[i * 4] - fr) + Math.abs(px[i * 4 + 1] - fg) + Math.abs(px[i * 4 + 2] - fb) <= tol;
  const part = bords.filter((i) => proche(i, 45)).length / bords.length;
  if (part < 0.6) return { masque, trouve: false, parCouleur: false };
  if (!interieurPlein) {
    for (let i = 0; i < L * H; i++) if (proche(i, 52)) masque[i] = 1;
    return { masque, trouve: true, parCouleur: true };
  }
  const pile: number[] = [];
  for (const i of bords) {
    if (!masque[i] && proche(i, 60)) {
      masque[i] = 1;
      pile.push(i);
    }
  }
  while (pile.length) {
    const i = pile.pop()!;
    const x = i % L;
    const y = (i - x) / L;
    const voisins = [x > 0 ? i - 1 : -1, x < L - 1 ? i + 1 : -1, y > 0 ? i - L : -1, y < H - 1 ? i + L : -1];
    for (const v of voisins) {
      if (v >= 0 && !masque[v] && proche(v, 60)) {
        masque[v] = 1;
        pile.push(v);
      }
    }
  }
  return { masque, trouve: true, parCouleur: true };
}

function ancienSimplifier(pts: Pt[], eps: number): Pt[] {
  if (pts.length < 8) return pts;
  const garde = new Uint8Array(pts.length);
  garde[0] = garde[pts.length - 1] = 1;
  const pile: [number, number][] = [[0, pts.length - 1]];
  while (pile.length) {
    const [a, b] = pile.pop()!;
    let max = 0;
    let idx = -1;
    const ax = pts[a].x;
    const ay = pts[a].y;
    const dx = pts[b].x - ax;
    const dy = pts[b].y - ay;
    const n = Math.hypot(dx, dy) || 1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((pts[i].x - ax) * dy - (pts[i].y - ay) * dx) / n;
      if (d > max) {
        max = d;
        idx = i;
      }
    }
    if (max > eps && idx > 0) {
      garde[idx] = 1;
      pile.push([a, idx], [idx, b]);
    }
  }
  return pts.filter((_, i) => garde[i]);
}

function ancienTracer(masque: Uint8Array, L: number, H: number): Region[] {
  const W2 = L + 2;
  const H2 = H + 2;
  const brut = new Float32Array(W2 * H2);
  for (let y = 0; y < H; y++) for (let x = 0; x < L; x++) brut[(y + 1) * W2 + x + 1] = masque[y * L + x];
  const champ = new Float32Array(W2 * H2);
  for (let y = 1; y < H2 - 1; y++) {
    for (let x = 1; x < W2 - 1; x++) {
      const i = y * W2 + x;
      champ[i] = (brut[i] * 4 + (brut[i - 1] + brut[i + 1] + brut[i - W2] + brut[i + W2]) * 2 + brut[i - W2 - 1] + brut[i - W2 + 1] + brut[i + W2 - 1] + brut[i + W2 + 1]) / 16;
    }
  }
  const S = 0.5;
  const suivant = new Map<number, number[]>();
  const lier = (a: number, b: number) => {
    (suivant.get(a) ?? suivant.set(a, []).get(a)!).push(b);
    (suivant.get(b) ?? suivant.set(b, []).get(b)!).push(a);
  };
  for (let y = 0; y < H2 - 1; y++) {
    for (let x = 0; x < W2 - 1; x++) {
      const i = y * W2 + x;
      const hg = champ[i] > S ? 1 : 0;
      const hd = champ[i + 1] > S ? 1 : 0;
      const bd = champ[i + W2 + 1] > S ? 1 : 0;
      const bg = champ[i + W2] > S ? 1 : 0;
      const cas = hg * 8 + hd * 4 + bd * 2 + bg;
      if (cas === 0 || cas === 15) continue;
      const haut = 2 * i;
      const bas = 2 * (i + W2);
      const gauche = 2 * i + 1;
      const droite = 2 * (i + 1) + 1;
      switch (cas) {
        case 1: case 14: lier(gauche, bas); break;
        case 2: case 13: lier(bas, droite); break;
        case 3: case 12: lier(gauche, droite); break;
        case 4: case 11: lier(haut, droite); break;
        case 6: case 9: lier(haut, bas); break;
        case 7: case 8: lier(haut, gauche); break;
        case 5: lier(haut, gauche); lier(bas, droite); break;
        case 10: lier(haut, droite); lier(gauche, bas); break;
      }
    }
  }
  const point = (arete: number) => {
    const i = arete >> 1;
    const x = i % W2;
    const y = (i - x) / W2;
    if (arete & 1) {
      const a = champ[i];
      const b = champ[i + W2];
      return { x: x - 1, y: y - 1 + (S - a) / (b - a || 1e-6) };
    }
    const a = champ[i];
    const b = champ[i + 1];
    return { x: x - 1 + (S - a) / (b - a || 1e-6), y: y - 1 };
  };
  const vus = new Set<number>();
  const anneaux: Pt[][] = [];
  for (const depart of suivant.keys()) {
    if (vus.has(depart)) continue;
    const anneau: Pt[] = [];
    let courant = depart;
    let precedent = -1;
    for (let garde = 0; garde < 4_000_000; garde++) {
      vus.add(courant);
      const p = point(courant);
      anneau.push({ x: p.x + 0.5, y: H - (p.y + 0.5) });
      const voisins = suivant.get(courant)!;
      const prochain = voisins.find((v) => v !== precedent && !vus.has(v)) ?? voisins.find((v) => v !== precedent);
      if (prochain === undefined || prochain === depart || vus.has(prochain)) break;
      precedent = courant;
      courant = prochain;
    }
    if (anneau.length >= 6) {
      let loin = 0;
      let dMax = -1;
      for (let i = 1; i < anneau.length; i++) {
        const d = (anneau[i].x - anneau[0].x) ** 2 + (anneau[i].y - anneau[0].y) ** 2;
        if (d > dMax) {
          dMax = d;
          loin = i;
        }
      }
      const moitie1 = ancienSimplifier(anneau.slice(0, loin + 1), 0.4);
      const moitie2 = ancienSimplifier([...anneau.slice(loin), anneau[0]], 0.4);
      anneaux.push([...moitie1.slice(0, -1), ...moitie2.slice(0, -1)]);
    }
  }
  return nettoyer(anneaux, 'evenodd').filter((r) => aire([r]) > 14);
}

const ancienHex = (r: number, g: number, b: number) => '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');

function ancienRegrouper(px: Uint8ClampedArray, L: number, H: number, fond: Uint8Array): { etiquettes: Int16Array; couleurs: [number, number, number][] } {
  const compte = new Map<number, { n: number; r: number; g: number; b: number }>();
  let total = 0;
  for (let y = 1; y < H - 1; y += 1) {
    for (let x = 1; x < L - 1; x += 1) {
      const i = y * L + x;
      if (fond[i]) continue;
      const r = px[i * 4];
      const g = px[i * 4 + 1];
      const b = px[i * 4 + 2];
      const plat = (j: number) => Math.abs(px[j * 4] - r) + Math.abs(px[j * 4 + 1] - g) + Math.abs(px[j * 4 + 2] - b) < 24;
      if (!plat(i - 1) || !plat(i + 1) || !plat(i - L) || !plat(i + L)) continue;
      const cle = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
      const c = compte.get(cle) ?? compte.set(cle, { n: 0, r: 0, g: 0, b: 0 }).get(cle)!;
      c.n++;
      c.r += r;
      c.g += g;
      c.b += b;
      total++;
    }
  }
  let centres: [number, number, number][] = [];
  const cases = [...compte.values()].sort((a, b) => b.n - a.n);
  for (const c of cases) {
    if (c.n < total * 0.004 || centres.length >= 8) break;
    const m: [number, number, number] = [c.r / c.n, c.g / c.n, c.b / c.n];
    if (centres.every((k) => Math.abs(k[0] - m[0]) + Math.abs(k[1] - m[1]) + Math.abs(k[2] - m[2]) > 70)) centres.push(m);
  }
  if (centres.length === 0) centres = [[128, 128, 128]];
  const etiquettes = new Int16Array(L * H).fill(-1);
  for (let tour = 0; tour < 5; tour++) {
    const somme = centres.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < L * H; i++) {
      if (fond[i]) continue;
      const r = px[i * 4];
      const g = px[i * 4 + 1];
      const b = px[i * 4 + 2];
      let meilleur = 0;
      let dMin = Infinity;
      for (let k = 0; k < centres.length; k++) {
        const d = (centres[k][0] - r) ** 2 + (centres[k][1] - g) ** 2 + (centres[k][2] - b) ** 2;
        if (d < dMin) {
          dMin = d;
          meilleur = k;
        }
      }
      etiquettes[i] = meilleur;
      const s = somme[meilleur];
      s[0] += r;
      s[1] += g;
      s[2] += b;
      s[3]++;
    }
    centres = centres.map((c, k) => (somme[k][3] ? [somme[k][0] / somme[k][3], somme[k][1] / somme[k][3], somme[k][2] / somme[k][3]] : c));
  }
  return { etiquettes, couleurs: centres };
}

function ancienImageVersDessin(source: CanvasImageSource, largeur: number, hauteur: number, o: lecteur.OptionsImage): Dessin {
  const analyse = ancienCanvas(source, largeur, hauteur, 1000);
  const L = analyse.width;
  const H = analyse.height;
  const px = analyse.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, L, H).data;
  const fond = o.garderFond ? { masque: new Uint8Array(L * H), trouve: false, parCouleur: false } : ancienFond(px, L, H, !!o.interieurPlein);
  const remarques = [...(o.remarques ?? [])];
  const brut: PieceBrute[] = [];
  if (o.mode === 'imprime') {
    const dedans = new Uint8Array(L * H);
    let r = 0;
    let g = 0;
    let b = 0;
    let n = 0;
    for (let i = 0; i < L * H; i++) {
      if (fond.masque[i]) continue;
      dedans[i] = 1;
      r += px[i * 4];
      g += px[i * 4 + 1];
      b += px[i * 4 + 2];
      n++;
    }
    const regions = ancienTracer(dedans, L, H);
    const motif = ancienCanvas(source, largeur, hauteur, 2048);
    brut.push({ regions, couleur: n ? ancienHex(r / n, g / n, b / n) : '#888888', motif: { image: motif, boite: { minX: 0, minY: 0, maxX: L, maxY: H } } });
  } else {
    const { etiquettes, couleurs } = ancienRegrouper(px, L, H, fond.masque);
    const ordre = couleurs.map((_, k) => k);
    const tailles = couleurs.map(() => 0);
    for (let i = 0; i < L * H; i++) if (etiquettes[i] >= 0) tailles[etiquettes[i]]++;
    ordre.sort((a, b) => tailles[b] - tailles[a]);
    for (const k of ordre) {
      if (tailles[k] < 20) continue;
      const masque = new Uint8Array(L * H);
      for (let i = 0; i < L * H; i++) if (etiquettes[i] === k) masque[i] = 1;
      const regions = ancienTracer(masque, L, H);
      if (regions.length) brut.push({ regions, couleur: ancienHex(...couleurs[k]) });
    }
  }
  if (brut.length === 0 || brut.every((b) => b.regions.length === 0)) throw new Error("Aucune forme n'a été trouvée dans cette image.");
  const dessin = creerDessin(o.nom ?? 'image', brut, undefined, false, remarques);
  dessin.fondParCouleur = fond.parCouleur;
  return dessin;
}
