// ============================================================
// Import PDF / Illustrator (.ai) → Dessin, en lecture VECTORIELLE
// ============================================================
// Les tracés sont lus tels qu'ils sont dans le fichier : un objet rempli = une
// pièce, dans l'ordre du fichier (une pièce plus loin dans la liste est
// AU-DESSUS). Les angles restent ceux du fichier, les courbes sont découpées
// finement, et rien n'est pris pour un « fond » : une forme blanche est une
// pièce comme une autre.
//
// Le lecteur (pdf.js) décode le fichier et fournit, page par page, une liste
// d'opérateurs. Format vérifié en l'exécutant sur pdfjs-dist 6.5.438 :
//   - un tracé arrive tout fait dans « constructPath » : [opérateur de peinture
//     (fill, eoFill, stroke, endPath…), [Float32Array | null], boîte]. Le tableau
//     enchaîne des commandes : 0 aller à (x, y) · 1 ligne (x, y) · 2 courbe
//     (x1, y1, x2, y2, x, y) · 3 courbe quadratique (x1, y1, x, y) · 4 fermer ;
//   - « clip » / « eoClip » PRÉCÈDENT le tracé qui sert de découpe ;
//   - les couleurs sont déjà converties (gris, RVB, CMJN, tons directs) :
//     setFillRGBColor / setStrokeRGBColor reçoivent « #rrggbb » ;
//   - setGState reçoit des paires [clé, valeur] (ca, CA, BM, SMask, LW, D…) ;
//   - les calques masqués passent par beginMarkedContentProps('OC', …).
//
// Un DÉGRADÉ garde sa forme exacte ; son image est découpée dans le rendu de la
// page par le lecteur (même principe que pour un SVG).
// Ce que cette lecture ne sait pas rendre fidèlement (image incorporée, motif
// répété, texte non vectorisé, transparence, masque) : la page entière est alors
// lue comme une image — jamais un résultat à moitié juste.
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import { type Dessin, type Motif, type PieceBrute, creerDessin } from '../dessin';
import { type Anneau, type Boite, type Pt, type Region, boiteDe, intersecter, nettoyer, tracerTrait, unir, versChemins } from '../geometrie/polygones';
import type { ModeImage } from './fichier';
import { imageVersDessin } from './image';

type Pdfjs = typeof import('pdfjs-dist');
/** [a, b, c, d, e, f] : x' = a·x + c·y + e ; y' = b·x + d·y + f */
type Matrice = [number, number, number, number, number, number];

export interface PagePdf {
  numero: number;
  vignette: HTMLCanvasElement;
}

/** Une page lue en tracés, dans SON repère (avant le recentrage du Dessin) */
export interface LecturePdf {
  /** nombre de pages du fichier, et page lue */
  pages: number;
  page: number;
  /** taille de la page, en unités du fichier */
  largeur: number;
  hauteur: number;
  /** pièces dans le repère de la page : x de 0 à largeur, y de −hauteur à 0 (y vers le haut) */
  pieces: PieceBrute[];
  /** largeur du trait le plus fin converti en surface (0 = aucun trait) */
  traitMin: number;
  /** si la page ne peut pas être lue en tracés : la remarque à montrer (elle est alors lue comme une image) */
  repli?: string;
}

/** Écart maximal entre une courbe et ses segments, en part de la diagonale de la page (0,002 %) */
const FINESSE = 2e-5;
/** Côté du rendu quand la page est lue comme une image */
const COTE_IMAGE = 2400;
/** Côté du rendu qui sert d'image aux pièces en dégradé */
const COTE_MOTIF = 2048;

const SUITE = ' : le fichier a été lu comme une image.';
const IMAGE = 'Ce fichier contient une image incorporée' + SUITE;
const DEGRADE = 'Ce fichier contient un dégradé' + SUITE;
const MOTIF = 'Ce fichier contient un motif de remplissage' + SUITE;
const TEXTE = 'Ce fichier contient du texte non vectorisé' + SUITE;
const TRANSPARENCE = 'Ce fichier contient des transparences' + SUITE;
const MASQUE = 'Ce fichier contient un masque de transparence' + SUITE;
const AUTRE = "Ce fichier contient un élément qui n'a pas pu être lu en tracés" + SUITE;
const VIDE = "Aucun tracé n'a été trouvé" + SUITE;

/** Levée dès qu'un objet VISIBLE ne peut pas être rendu fidèlement en tracés */
class Repli extends Error {}

// ------------------------------------------------------------
// Ouverture du fichier
// ------------------------------------------------------------
// Le lecteur n'est chargé que si un PDF est déposé. Le dernier fichier ouvert
// reste ouvert : choisir un autre plan de travail ne relit pas tout le fichier.

interface Ouvert {
  fichier: Blob;
  doc: Promise<PDFDocumentProxy>;
  usages: number;
  remplace: boolean;
}
let lecteur: Promise<Pdfjs> | null = null;
let ouvert: Ouvert | null = null;

function chargerLecteur(): Promise<Pdfjs> {
  lecteur ??= (async () => {
    const pdfjs = await import('pdfjs-dist');
    const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
    return pdfjs;
  })();
  return lecteur;
}

function fermer(o: Ouvert): void {
  // (dans cette version du lecteur, c'est la tâche de chargement qui libère le document)
  void o.doc.then((d) => d.loadingTask.destroy()).catch(() => undefined);
}

async function avecDocument<T>(fichier: Blob, action: (pdfjs: Pdfjs, doc: PDFDocumentProxy) => Promise<T>): Promise<T> {
  const pdfjs = await chargerLecteur();
  if (ouvert?.fichier !== fichier) {
    // un seul fichier ouvert à la fois ; le précédent est refermé dès qu'il ne sert plus
    if (ouvert) {
      ouvert.remplace = true;
      if (ouvert.usages === 0) fermer(ouvert);
    }
    const doc = fichier.arrayBuffer().then((donnees) => pdfjs.getDocument({ data: new Uint8Array(donnees) }).promise);
    ouvert = { fichier, doc, usages: 0, remplace: false };
  }
  const o = ouvert;
  o.usages++;
  try {
    let doc: PDFDocumentProxy;
    try {
      doc = await o.doc;
    } catch {
      if (ouvert === o) ouvert = null;
      throw new Error("Ce fichier n'est pas lisible comme un PDF (un .ai doit être enregistré avec l'option « compatible PDF »).");
    }
    return await action(pdfjs, doc);
  } finally {
    o.usages--;
    if (o.remplace && o.usages === 0) fermer(o);
  }
}

/** La page telle que le lecteur la dessine, grand côté = `cote` pixels */
async function rendrePage(pdfjs: Pdfjs, page: PDFPageProxy, cote: number, fond: string): Promise<HTMLCanvasElement> {
  const base = page.getViewport({ scale: 1 });
  const vue = page.getViewport({ scale: cote / Math.max(base.width, base.height) });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(vue.width));
  canvas.height = Math.max(1, Math.round(vue.height));
  // le contexte est fourni : sans lui, le lecteur en ouvre un SANS transparence
  const ctx = canvas.getContext('2d')!;
  await page.render({ canvas, canvasContext: ctx, viewport: vue, background: fond, annotationMode: pdfjs.AnnotationMode.DISABLE }).promise;
  return canvas;
}

/** Pixels de débord : la couleur du dégradé est prolongée d'autant autour de la pièce */
const DEBORD = 4;

/**
 * L'image d'une pièce en dégradé, découpée dans le rendu de la page. Seuls les
 * pixels ENTIÈREMENT dans la pièce — et que rien ne recouvre — sont repris ;
 * leur couleur est ensuite prolongée de quelques pixels autour, pour que le
 * bord de la pièce (qui, lui, reste un tracé net) ne tire jamais sur le voisin,
 * sur le vide ou sur un objet posé dessus.
 * Renvoie aussi la couleur moyenne, et la part de la pièce que le rendu laisse vide.
 */
function lireDegrade(rendu: HTMLCanvasElement, regions: Region[], dessus: Region[][], L: number, H: number): { couleur: string; vide: number; motif?: Motif } {
  // pixels du rendu par unité de la page (le grand côté du rendu est entier, l'autre est arrondi)
  const k = Math.max(rendu.width, rendu.height) / Math.max(L, H);
  const b = boiteDe(regions);
  const x0 = Math.max(0, Math.floor(b.minX * k) - DEBORD);
  const y0 = Math.max(0, Math.floor(-b.maxY * k) - DEBORD);
  const x1 = Math.min(rendu.width, Math.ceil(b.maxX * k) + DEBORD);
  const y1 = Math.min(rendu.height, Math.ceil(-b.minY * k) + DEBORD);
  const l = Math.max(1, x1 - x0);
  const h = Math.max(1, y1 - y0);
  const c = document.createElement('canvas');
  c.width = l;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  const tracer = (formes: Region[]): Path2D => {
    const chemin = new Path2D();
    for (const r of formes) {
      for (const anneau of [r.ext, ...r.trous]) {
        anneau.forEach((p, i) => (i ? chemin.lineTo(p.x * k - x0, -p.y * k - y0) : chemin.moveTo(p.x * k - x0, -p.y * k - y0)));
        chemin.closePath();
      }
    }
    return chemin;
  };
  // 1. la pièce, peinte en plein : là où elle est opaque, le pixel est entièrement dedans ;
  //    on en retire ce que les pièces posées dessus recouvrent (un pixel de plus que leur bord)
  ctx.fill(tracer(regions), 'evenodd');
  ctx.globalCompositeOperation = 'destination-out';
  ctx.lineWidth = 2;
  for (const formes of dessus) {
    const d = boiteDe(formes);
    if (d.maxX < b.minX || d.minX > b.maxX || d.maxY < b.minY || d.minY > b.maxY) continue;
    const chemin = tracer(formes);
    ctx.fill(chemin, 'evenodd');
    ctx.stroke(chemin);
  }
  ctx.globalCompositeOperation = 'source-over';
  const masque = ctx.getImageData(0, 0, l, h).data;
  // 2. la même zone du rendu de la page
  ctx.clearRect(0, 0, l, h);
  ctx.drawImage(rendu, -x0, -y0);
  const image = ctx.getImageData(0, 0, l, h);
  const px = image.data;
  const sur = new Uint8Array(l * h);
  let r = 0;
  let g = 0;
  let bl = 0;
  let surs = 0;
  let dedans = 0;
  let vides = 0;
  for (let i = 0; i < l * h; i++) {
    if (masque[i * 4 + 3] < 250) continue;
    dedans++;
    if (px[i * 4 + 3] < 128) vides++;
    else if (px[i * 4 + 3] >= 250) {
      sur[i] = 1;
      surs++;
      r += px[i * 4];
      g += px[i * 4 + 1];
      bl += px[i * 4 + 2];
    }
  }
  const vide = dedans ? vides / dedans : 0;
  if (surs === 0) {
    // pièce plus fine qu'un pixel du rendu : pas d'image, la couleur moyenne de ce qu'elle touche suffit
    let poids = 0;
    for (let i = 0; i < l * h; i++) {
      const p = masque[i * 4 + 3] * px[i * 4 + 3];
      r += px[i * 4] * p;
      g += px[i * 4 + 1] * p;
      bl += px[i * 4 + 2] * p;
      poids += p;
    }
    const moyenne = (v: number) => Math.round(v / poids).toString(16).padStart(2, '0');
    return { couleur: poids ? '#' + moyenne(r) + moyenne(g) + moyenne(bl) : GRIS, vide };
  }
  const hex = (v: number) => Math.round(v / surs).toString(16).padStart(2, '0');
  // 3. débord : chaque tour, les pixels voisins d'un pixel sûr prennent la moyenne de leurs voisins sûrs
  for (let i = 0; i < l * h; i++) if (!sur[i]) px[i * 4 + 3] = 0;
  for (let tour = 0; tour <= DEBORD; tour++) {
    const ajouts: number[] = [];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < l; x++) {
        const i = y * l + x;
        if (sur[i]) continue;
        let n = 0;
        let sr = 0;
        let sg = 0;
        let sb = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy;
          if (yy < 0 || yy >= h) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx;
            if (xx < 0 || xx >= l) continue;
            const j = yy * l + xx;
            if (!sur[j]) continue;
            n++;
            sr += px[j * 4];
            sg += px[j * 4 + 1];
            sb += px[j * 4 + 2];
          }
        }
        if (n) ajouts.push(i, sr / n, sg / n, sb / n);
      }
    }
    if (ajouts.length === 0) break;
    for (let a = 0; a < ajouts.length; a += 4) {
      const i = ajouts[a];
      px[i * 4] = ajouts[a + 1];
      px[i * 4 + 1] = ajouts[a + 2];
      px[i * 4 + 2] = ajouts[a + 3];
      px[i * 4 + 3] = 255;
      sur[i] = 1;
    }
  }
  ctx.putImageData(image, 0, 0);
  return { couleur: '#' + hex(r) + hex(g) + hex(bl), vide, motif: { image: c, boite: { minX: x0 / k, minY: -y1 / k, maxX: x1 / k, maxY: -y0 / k } } };
}

// ------------------------------------------------------------
// Géométrie
// ------------------------------------------------------------

/** `n` est appliquée d'abord, puis `m` */
function composer(m: Matrice, n: ArrayLike<number>): Matrice {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

interface SousTrace {
  pts: Anneau;
  ferme: boolean;
}

const memePoint = (a: Pt, b: Pt) => a.x === b.x && a.y === b.y;

function distanceALaCorde(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const n = Math.hypot(dx, dy);
  return n === 0 ? Math.hypot(p.x - a.x, p.y - a.y) : Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx) / n;
}

/**
 * Tracé du fichier → sous-tracés en segments, dans le repère de la page.
 * Les points d'ancrage sont repris tels quels ; seules les courbes sont
 * découpées, en autant de segments qu'il faut pour rester à moins de `tol`.
 */
function lireChemin(d: ArrayLike<number> | null, m: Matrice, tol: number): SousTrace[] {
  const sortie: SousTrace[] = [];
  if (!d) return sortie;
  let courant: SousTrace | null = null;
  let depart: Pt | null = null;
  const point = (i: number): Pt => ({ x: m[0] * d[i] + m[2] * d[i + 1] + m[4], y: m[1] * d[i] + m[3] * d[i + 1] + m[5] });
  const ouvrir = (p: Pt): SousTrace => {
    const s: SousTrace = { pts: [p], ferme: false };
    sortie.push(s);
    depart = p;
    return s;
  };
  const ajouter = (s: SousTrace, p: Pt) => {
    if (!memePoint(s.pts[s.pts.length - 1], p)) s.pts.push(p);
  };
  for (let i = 0; i < d.length; ) {
    const commande = d[i++];
    if (commande === 0) {
      courant = ouvrir(point(i));
      i += 2;
    } else if (commande === 1) {
      const p = point(i);
      i += 2;
      // après « fermer », le tracé repart du point de départ du sous-tracé fermé
      courant ??= ouvrir(depart ?? p);
      ajouter(courant, p);
    } else if (commande === 2 || commande === 3) {
      const cubique = commande === 2;
      const p1 = point(i);
      const p2 = point(i + 2);
      const p3 = cubique ? point(i + 4) : p2;
      i += cubique ? 6 : 4;
      courant ??= ouvrir(depart ?? p1);
      const p0 = courant.pts[courant.pts.length - 1];
      // nombre de segments : l'écart à la courbe est borné par les différences secondes
      // (3·M / 4n² pour une cubique, M / 4n² pour une quadratique)
      let n = 1;
      if (cubique) {
        if (0.75 * Math.max(distanceALaCorde(p1, p0, p3), distanceALaCorde(p2, p0, p3)) > tol) {
          const M = Math.max(Math.hypot(p0.x - 2 * p1.x + p2.x, p0.y - 2 * p1.y + p2.y), Math.hypot(p1.x - 2 * p2.x + p3.x, p1.y - 2 * p2.y + p3.y));
          n = Math.ceil(Math.sqrt((0.75 * M) / tol));
        }
      } else if (0.5 * distanceALaCorde(p1, p0, p3) > tol) {
        n = Math.ceil(Math.sqrt(Math.hypot(p0.x - 2 * p1.x + p3.x, p0.y - 2 * p1.y + p3.y) / (4 * tol)));
      }
      n = Math.min(Math.max(n, 1), 2000);
      for (let k = 1; k < n; k++) {
        const t = k / n;
        const u = 1 - t;
        if (cubique) {
          const c0 = u * u * u;
          const c1 = 3 * u * u * t;
          const c2 = 3 * u * t * t;
          const c3 = t * t * t;
          ajouter(courant, { x: c0 * p0.x + c1 * p1.x + c2 * p2.x + c3 * p3.x, y: c0 * p0.y + c1 * p1.y + c2 * p2.y + c3 * p3.y });
        } else {
          ajouter(courant, { x: u * u * p0.x + 2 * u * t * p1.x + t * t * p3.x, y: u * u * p0.y + 2 * u * t * p1.y + t * t * p3.y });
        }
      }
      ajouter(courant, p3);
    } else if (commande === 4) {
      if (courant) courant.ferme = true;
      courant = null;
    } else {
      throw new Repli(AUTRE);
    }
  }
  return sortie;
}

/** La boîte d'une découpe si c'est un simple rectangle droit, sinon null */
function rectangleDroit(regions: Region[]): Boite | null {
  if (regions.length !== 1 || regions[0].trous.length > 0 || regions[0].ext.length !== 4) return null;
  const p = regions[0].ext;
  for (let i = 0; i < 4; i++) {
    const s = p[(i + 1) % 4];
    if (p[i].x !== s.x && p[i].y !== s.y) return null;
  }
  return boiteDe(regions);
}

interface Morceau extends SousTrace {
  /** tiret de longueur nulle : un point (rond ou carré selon le bout du trait) */
  point?: boolean;
}

/** Demi-longueur donnée à un tiret de longueur nulle (deux fois le pas de la grille de calcul) */
const POINT = 0.002;

/** Découpe un tracé en tirets (longueurs pleines et vides alternées, décalage de départ) */
function enTirets(pts: Anneau, ferme: boolean, motif: number[], decalage: number): Morceau[] {
  // un nombre impair de longueurs se lit deux fois de suite (plein et vide s'échangent)
  const tirets = motif.length % 2 ? [...motif, ...motif] : motif;
  const total = tirets.reduce((s, t) => s + t, 0);
  let k = 0;
  let phase = ((decalage % total) + total) % total;
  while (phase > tirets[k] || (phase === tirets[k] && tirets[k] > 0)) {
    phase -= tirets[k];
    k = (k + 1) % tirets.length;
  }
  let reste = tirets[k] - phase;
  const debutPlein = k % 2 === 0 && reste > 0;
  const morceaux: Morceau[] = [];
  let courant: Anneau | null = debutPlein ? [pts[0]] : null;
  const pointEn = (p: Pt, ux: number, uy: number): Morceau => ({
    pts: [
      { x: p.x - ux * POINT, y: p.y - uy * POINT },
      { x: p.x + ux * POINT, y: p.y + uy * POINT },
    ],
    ferme: false,
    point: true,
  });
  // fin d'un tiret ou d'un vide : on passe à la longueur suivante (en sautant les longueurs nulles)
  const basculer = (p: Pt, ux: number, uy: number) => {
    do {
      if (courant) morceaux.push({ pts: courant, ferme: false });
      courant = null;
      k = (k + 1) % tirets.length;
      reste = tirets[k];
      if (k % 2 === 0) {
        if (reste > 0) courant = [p];
        else morceaux.push(pointEn(p, ux, uy));
      }
    } while (reste === 0);
  };
  const segments = ferme ? pts.length : pts.length - 1;
  let entame = false;
  for (let i = 0; i < segments; i++) {
    const A = pts[i];
    const B = pts[(i + 1) % pts.length];
    const longueur = Math.hypot(B.x - A.x, B.y - A.y);
    if (longueur === 0) continue;
    const ux = (B.x - A.x) / longueur;
    const uy = (B.y - A.y) / longueur;
    if (!entame && reste === 0) {
      // le tracé commence sur un tiret de longueur nulle
      if (k % 2 === 0) morceaux.push(pointEn(A, ux, uy));
      basculer(A, ux, uy);
    }
    entame = true;
    let pos = 0;
    while (pos < longueur) {
      const pas = Math.min(reste, longueur - pos);
      pos += pas;
      reste -= pas;
      const p = pos >= longueur ? B : { x: A.x + ux * pos, y: A.y + uy * pos };
      if (courant) courant.push(p);
      // (au bout du tracé, rien ne commence : pas de point posé sur la toute fin)
      if (reste <= 0 && !(i === segments - 1 && pos >= longueur)) basculer(p, ux, uy);
    }
  }
  const dernier: Anneau | null = courant;
  if (dernier) {
    if (ferme && debutPlein && morceaux.length === 0) return [{ pts, ferme: true }];
    // tracé fermé : le dernier tiret se prolonge dans le premier
    if (ferme && debutPlein) morceaux[0] = { pts: [...dernier, ...morceaux[0].pts.slice(1)], ferme: false };
    else morceaux.push({ pts: dernier, ferme: false });
  }
  return morceaux;
}

/**
 * Un trait → une surface, avec la règle du PDF pour les angles aigus : au-delà de
 * la limite d'onglet, l'angle est coupé en biseau AU RAS du sommet. Clipper, lui,
 * le coupe « au carré », une demi-largeur plus loin (la pointe dépasse). Quand un
 * angle du tracé dépasse la limite, on trace donc tout en biseau, puis on rajoute
 * la pointe des angles qui restent sous la limite.
 */
function tracerSelonOnglet(pts: Anneau, largeur: number, ferme: boolean, jointure: (typeof JOINTURES)[number], bout: (typeof BOUTS)[number], onglet: number): Region[] {
  if (jointure !== 'miter' || pts.length < 3) return tracerTrait(pts, largeur, ferme, jointure, bout, onglet);
  const h = largeur / 2;
  const n = pts.length;
  const pointes: Region[] = [];
  let depasse = false;
  for (let i = ferme ? 0 : 1; i < (ferme ? n : n - 1); i++) {
    const A = pts[(i - 1 + n) % n];
    const V = pts[i];
    const B = pts[(i + 1) % n];
    const lu = Math.hypot(V.x - A.x, V.y - A.y);
    const lv = Math.hypot(B.x - V.x, B.y - V.y);
    if (lu === 0 || lv === 0) continue;
    const ux = (V.x - A.x) / lu;
    const uy = (V.y - A.y) / lu;
    const vx = (B.x - V.x) / lv;
    const vy = (B.y - V.y) / lv;
    // longueur de l'onglet / largeur du trait = 1 / cos(demi-angle dont le tracé tourne)
    const cosDemi = Math.sqrt(Math.max(0, (1 + ux * vx + uy * vy) / 2));
    if (cosDemi * onglet < 1) {
      depasse = true;
      continue;
    }
    const croix = ux * vy - uy * vx;
    // sur un angle presque plat, la pointe est plus petite que la grille de calcul
    if (croix === 0 || h * (1 / cosDemi - 1) < POINT) continue;
    // côté extérieur du virage : à droite quand le tracé tourne à gauche
    const s = croix > 0 ? 1 : -1;
    const k = h / (1 + ux * vx + uy * vy);
    const a = { x: V.x + s * uy * h, y: V.y - s * ux * h };
    const b = { x: V.x + s * vy * h, y: V.y - s * vx * h };
    const pointe = { x: V.x + s * (uy + vy) * k, y: V.y - s * (ux + vx) * k };
    // sens positif (attendu par l'union) : on tourne à gauche de a vers b quand s vaut 1
    pointes.push({ ext: s > 0 ? [V, a, pointe, b] : [V, b, pointe, a], trous: [] });
  }
  if (!depasse) return tracerTrait(pts, largeur, ferme, 'miter', bout, onglet);
  return unir(tracerTrait(pts, largeur, ferme, 'bevel', bout), pointes);
}

// ------------------------------------------------------------
// Lecture de la liste d'opérateurs
// ------------------------------------------------------------

interface Etat {
  m: Matrice;
  /** peinture : couleur « #rrggbb », EN_DEGRADE, EN_MOTIF, ou null = rien à peindre */
  fond: string | null;
  trait: string | null;
  alphaFond: number;
  alphaTrait: number;
  /** mode de fusion autre que « normal » */
  fusion: boolean;
  /** opacité et fusion héritées des groupes qui contiennent l'objet */
  alphaGroupe: number;
  fusionGroupe: boolean;
  largeur: number;
  bout: number;
  jointure: number;
  onglet: number;
  tirets: number[];
  phase: number;
  /** découpe en cours (null = aucune) et sa boîte si c'est un rectangle droit */
  decoupe: Region[] | null;
  cadre: Boite | null;
  modeTexte: number;
}

/** Opérateurs sans effet sur les tracés (réglages de texte, repères, espaces de couleur déjà convertis) */
const SANS_EFFET = new Set([
  'dependency', 'setRenderingIntent', 'setFlatness', 'markPoint', 'markPointProps', 'beginCompat', 'endCompat',
  'setStrokeColorSpace', 'setFillColorSpace', 'beginText', 'endText', 'setCharSpacing', 'setWordSpacing', 'setHScale',
  'setLeading', 'setFont', 'setTextRise', 'moveText', 'setLeadingMoveText', 'setTextMatrix', 'nextLine',
  'setCharWidth', 'setCharWidthAndBounds',
]);
const IMAGES = new Set([
  'paintImageXObject', 'paintInlineImageXObject', 'paintInlineImageXObjectGroup', 'paintImageXObjectRepeat',
  'paintImageMaskXObject', 'paintImageMaskXObjectGroup', 'paintImageMaskXObjectRepeat', 'paintSolidColorImageMask',
]);
const TEXTES = new Set(['showText', 'showSpacedText', 'nextLineShowText', 'nextLineSetSpacingShowText']);
const BOUTS = ['butt', 'round', 'square'] as const;
const JOINTURES = ['miter', 'round', 'bevel'] as const;
/** Peintures qui ne sont pas une couleur unie */
const EN_DEGRADE = 'degrade';
const EN_MOTIF = 'motif';
/** Couleur d'attente d'une pièce en dégradé (remplacée par la couleur moyenne du dégradé) */
const GRIS = '#9a9a9a';

/** Pièce lue ; un dégradé reçoit son image après coup, d'après le rendu de la page */
interface PieceLue extends PieceBrute {
  degrade?: boolean;
}

function versHex(a: unknown[]): string {
  const v = a[0];
  if (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)) return v.toLowerCase();
  if (a.length >= 3 && a.slice(0, 3).every((n) => typeof n === 'number')) {
    return '#' + (a.slice(0, 3) as number[]).map((n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0')).join('');
  }
  throw new Repli(AUTRE);
}

/** Un texte qui affiche au moins un caractère (les espaces seuls ne dessinent rien) */
function afficheDesCaracteres(a: unknown[]): boolean {
  const listes = a.filter((x) => Array.isArray(x)) as unknown[][];
  return listes.length === 0 || listes.some((l) => l.some((g) => typeof g === 'object' && g !== null && !(g as { isSpace?: boolean }).isSpace));
}

function lireOperateurs(
  OPS: Record<string, number>,
  liste: { fnArray: number[]; argsArray: unknown[] },
  base: Matrice,
  L: number,
  H: number,
  calqueVisible: (proprietes: unknown) => boolean
): { pieces: PieceLue[]; traitMin: number } {
  const noms = new Map<number, string>(Object.entries(OPS).map(([nom, code]) => [code, nom]));
  const diagonale = Math.hypot(L, H);
  const tol = diagonale * FINESSE;
  const tolPage = diagonale * 1e-4;
  // un trait de largeur nulle se dessine « le plus fin possible » : un pixel du rendu en image
  const filet = Math.max(L, H) / COTE_IMAGE;

  const pieces: PieceLue[] = [];
  const page: Region[] = [{ ext: [{ x: 0, y: -H }, { x: L, y: -H }, { x: L, y: 0 }, { x: 0, y: 0 }], trous: [] }];
  let traitMin = Infinity;
  let e: Etat = {
    m: base,
    fond: '#000000',
    trait: '#000000',
    alphaFond: 1,
    alphaTrait: 1,
    fusion: false,
    alphaGroupe: 1,
    fusionGroupe: false,
    largeur: 1,
    bout: 0,
    jointure: 0,
    onglet: 10,
    tirets: [],
    phase: 0,
    decoupe: null,
    cadre: null,
    modeTexte: 0,
  };
  const pile: Etat[] = [];
  const calques: boolean[] = [];
  let visible = true;
  let decoupeEnAttente: 'nonzero' | 'evenodd' | null = null;

  const decouper = (regions: Region[]): Region[] => {
    if (!e.decoupe) return regions;
    if (e.cadre) {
      const b = boiteDe(regions);
      if (b.minX >= e.cadre.minX && b.maxX <= e.cadre.maxX && b.minY >= e.cadre.minY && b.maxY <= e.cadre.maxY) return regions;
    }
    return intersecter(regions, e.decoupe);
  };
  const reduireDecoupe = (regions: Region[]) => {
    const cadre = rectangleDroit(regions);
    // une découpe droite égale à la page (ou plus grande) ne cache rien : on l'ignore,
    // ce qui garde entiers les objets qui dépassent de la page
    if (cadre && cadre.minX <= tolPage && cadre.maxX >= L - tolPage && cadre.minY <= -H + tolPage && cadre.maxY >= -tolPage) return;
    e.decoupe = e.decoupe ? intersecter(e.decoupe, regions) : regions;
    e.cadre = rectangleDroit(e.decoupe);
  };
  const rectangle = (b: ArrayLike<number>, m: Matrice): Region[] => {
    const coin = (x: number, y: number): Pt => ({ x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] });
    return nettoyer([[coin(b[0], b[1]), coin(b[2], b[1]), coin(b[2], b[3]), coin(b[0], b[3])]]);
  };
  /** Ajoute une pièce si l'objet se voit ; renvoie vrai si elle a été ajoutée */
  const peindre = (regions: Region[], peinture: string | null, alpha: number, dejaDecoupe = false): boolean => {
    if (!visible || regions.length === 0) return false;
    let vues = dejaDecoupe ? regions : decouper(regions);
    if (vues.length === 0) return false;
    const b = boiteDe(vues);
    if (b.maxX < 0 || b.minX > L || b.maxY < -H || b.minY > 0) return false; // entièrement hors de la page
    const opacite = alpha * e.alphaGroupe;
    if (opacite <= 0 || peinture === null) return false; // invisible
    if (peinture === EN_MOTIF) throw new Repli(MOTIF);
    if (opacite < 0.999 || e.fusion || e.fusionGroupe) throw new Repli(TRANSPARENCE);
    if (peinture === EN_DEGRADE) {
      // l'image d'un dégradé vient du rendu de la page : la pièce s'arrête donc au bord de la page
      vues = intersecter(vues, page);
      if (vues.length === 0) return false;
      pieces.push({ regions: vues, couleur: GRIS, degrade: true });
    } else {
      pieces.push({ regions: vues, couleur: peinture });
    }
    return true;
  };
  const anneaux = (st: SousTrace[]): Anneau[] => st.map((s) => s.pts).filter((a) => a.length >= 3);
  /** Faux si rien ne se verra (calque masqué, peinture absente, opacité nulle) : inutile de calculer la forme */
  const seVoit = (peinture: string | null, alpha: number) => visible && peinture !== null && alpha * e.alphaGroupe > 0;
  const remplir = (st: SousTrace[], regle: 'nonzero' | 'evenodd') => {
    if (seVoit(e.fond, e.alphaFond)) peindre(nettoyer(anneaux(st), regle), e.fond, e.alphaFond);
  };
  const tracer = (st: SousTrace[]) => {
    if (!seVoit(e.trait, e.alphaTrait)) return;
    const [a, b, c, d] = e.m;
    const det = a * d - b * c;
    const s = Math.sqrt(Math.abs(det));
    if (!(s > 0)) return;
    const largeur = e.largeur > 0 ? e.largeur * s : filet;
    // Matrice sans déformation (échelle uniforme, rotation, miroir) : le trait se calcule
    // directement dans la page. Sinon la plume est déformée avec le tracé : on calcule
    // dans le repère de la plume, puis on revient dans la page.
    const droit = Math.abs(a * c + b * d) < 1e-5 * s * s && Math.abs(a * a + b * b - c * c - d * d) < 1e-5 * s * s;
    const versPlume = (p: Pt): Pt => ({ x: (s * (d * p.x - c * p.y)) / det, y: (s * (a * p.y - b * p.x)) / det });
    const versPage = (p: Pt): Pt => ({ x: (a * p.x + c * p.y) / s, y: (b * p.x + d * p.y) / s });
    const tirets = e.tirets.map((t) => Math.abs(t) * s);
    const pointille = tirets.some((t) => t > 0);
    const bout = BOUTS[e.bout] ?? 'butt';
    const jointure = JOINTURES[e.jointure] ?? 'miter';
    const groupes: Region[][] = [];
    for (const sous of st) {
      let pts = droit ? sous.pts : sous.pts.map(versPlume);
      if (sous.ferme && pts.length > 1 && memePoint(pts[0], pts[pts.length - 1])) pts = pts.slice(0, -1);
      let morceaux: Morceau[];
      if (pts.length < 2) {
        // un point seul ne se voit qu'avec un bout rond
        morceaux = bout === 'round' ? [{ pts: [{ x: pts[0].x - POINT, y: pts[0].y }, { x: pts[0].x + POINT, y: pts[0].y }], ferme: false }] : [];
      } else {
        morceaux = pointille ? enTirets(pts, sous.ferme, tirets, e.phase * s) : [{ pts, ferme: sous.ferme }];
      }
      for (const mo of morceaux) {
        if (mo.point && bout === 'butt') continue;
        groupes.push(tracerSelonOnglet(mo.pts, largeur, mo.ferme, jointure, bout, Math.max(1, e.onglet)));
      }
    }
    let regions = unir(...groupes);
    if (!droit) regions = nettoyer(versChemins(regions).map((anneau) => anneau.map(versPage)));
    if (peindre(regions, e.trait, e.alphaTrait)) traitMin = Math.min(traitMin, largeur);
  };

  for (let i = 0; i < liste.fnArray.length; i++) {
    const nom = noms.get(liste.fnArray[i]) ?? '';
    const a = (liste.argsArray[i] ?? []) as any[];
    switch (nom) {
      case 'save':
        pile.push({ ...e });
        break;
      case 'restore':
        if (pile.length) e = pile.pop()!;
        decoupeEnAttente = null;
        break;
      case 'transform':
        e.m = composer(e.m, a);
        break;
      case 'setLineWidth':
        e.largeur = Math.abs(a[0]);
        break;
      case 'setLineCap':
        e.bout = a[0];
        break;
      case 'setLineJoin':
        e.jointure = a[0];
        break;
      case 'setMiterLimit':
        e.onglet = a[0];
        break;
      case 'setDash':
        e.tirets = Array.from(a[0] as ArrayLike<number>);
        e.phase = a[1];
        break;
      case 'setTextRenderingMode':
        e.modeTexte = a[0];
        break;
      case 'setGState':
        for (const [cle, valeur] of a[0] as [string, any][]) {
          if (cle === 'LW') e.largeur = Math.abs(valeur);
          else if (cle === 'LC') e.bout = valeur;
          else if (cle === 'LJ') e.jointure = valeur;
          else if (cle === 'ML') e.onglet = valeur;
          else if (cle === 'D') {
            e.tirets = Array.from(valeur[0] as ArrayLike<number>);
            e.phase = valeur[1];
          } else if (cle === 'ca') e.alphaFond = valeur;
          else if (cle === 'CA') e.alphaTrait = valeur;
          else if (cle === 'BM') e.fusion = valeur !== 'source-over';
          else if (cle === 'SMask' && valeur && visible) throw new Repli(MASQUE);
          else if (cle === 'TR' && valeur && visible) throw new Repli(AUTRE);
        }
        break;
      case 'setFillRGBColor':
        e.fond = versHex(a);
        break;
      case 'setStrokeRGBColor':
        e.trait = versHex(a);
        break;
      case 'setFillTransparent':
        e.fond = null;
        break;
      case 'setStrokeTransparent':
        e.trait = null;
        break;
      case 'setFillColorN':
        e.fond = a[0] === 'Shading' ? EN_DEGRADE : EN_MOTIF;
        break;
      case 'setStrokeColorN':
        e.trait = a[0] === 'Shading' ? EN_DEGRADE : EN_MOTIF;
        break;
      case 'clip':
        decoupeEnAttente = 'nonzero';
        break;
      case 'eoClip':
        decoupeEnAttente = 'evenodd';
        break;
      case 'constructPath': {
        const st = lireChemin((a[1]?.[0] ?? null) as ArrayLike<number> | null, e.m, tol);
        const peinture = noms.get(a[0]) ?? '';
        if (peinture === 'fill' || peinture === 'rawFillPath') remplir(st, 'nonzero');
        else if (peinture === 'eoFill') remplir(st, 'evenodd');
        else if (peinture === 'stroke' || peinture === 'closeStroke') tracer(st);
        else if (peinture === 'fillStroke' || peinture === 'closeFillStroke') {
          remplir(st, 'nonzero');
          tracer(st);
        } else if (peinture === 'eoFillStroke' || peinture === 'closeEOFillStroke') {
          remplir(st, 'evenodd');
          tracer(st);
        } else if (peinture !== 'endPath') throw new Repli(AUTRE);
        // la découpe ne vaut que pour les objets SUIVANTS
        if (decoupeEnAttente) reduireDecoupe(nettoyer(anneaux(st), decoupeEnAttente));
        decoupeEnAttente = null;
        break;
      }
      case 'beginMarkedContent':
        calques.push(true);
        break;
      case 'beginMarkedContentProps':
        calques.push(a[0] === 'OC' ? !!calqueVisible(a[1]) : true);
        visible = calques.every(Boolean);
        break;
      case 'endMarkedContent':
        calques.pop();
        visible = calques.every(Boolean);
        break;
      case 'paintFormXObjectBegin':
        if (!visible) break;
        pile.push({ ...e });
        if (a[0]) e.m = composer(e.m, a[0]);
        if (a[1]) reduireDecoupe(rectangle(a[1], e.m));
        break;
      case 'beginGroup': {
        if (!visible) break;
        const groupe = (a[0] ?? {}) as { smask?: unknown; bbox?: ArrayLike<number> | null; matrix?: ArrayLike<number> | null };
        if (groupe.smask) throw new Repli(MASQUE);
        pile.push({ ...e });
        // le groupe est posé d'un bloc avec l'opacité et la fusion en cours ; dedans, tout repart à neuf
        e.alphaGroupe *= e.alphaFond;
        e.fusionGroupe ||= e.fusion;
        e.alphaFond = e.alphaTrait = 1;
        e.fusion = false;
        if (groupe.bbox) reduireDecoupe(rectangle(groupe.bbox, groupe.matrix ? composer(e.m, groupe.matrix) : e.m));
        break;
      }
      case 'paintFormXObjectEnd':
      case 'endGroup':
        if (visible && pile.length) e = pile.pop()!;
        break;
      case 'shadingFill':
        // un dégradé posé tel quel remplit toute la découpe en cours
        if (seVoit(EN_DEGRADE, e.alphaFond)) peindre(e.decoupe ?? page, EN_DEGRADE, e.alphaFond, true);
        break;
      default:
        if (IMAGES.has(nom)) {
          if (visible) throw new Repli(IMAGE);
        } else if (TEXTES.has(nom)) {
          if (visible && e.modeTexte !== 3 && afficheDesCaracteres(a)) throw new Repli(TEXTE);
        } else if (!SANS_EFFET.has(nom)) throw new Repli(AUTRE);
    }
  }
  return { pieces, traitMin: isFinite(traitMin) ? traitMin : 0 };
}

async function lireTraces(pdfjs: Pdfjs, doc: PDFDocumentProxy, page: PDFPageProxy): Promise<Pick<LecturePdf, 'largeur' | 'hauteur' | 'pieces' | 'traitMin' | 'repli'>> {
  const vue = page.getViewport({ scale: 1 });
  const t = vue.transform as number[];
  // y vers le HAUT : on retourne le repère de la vue (qui tient déjà compte de la rotation de la page)
  const base: Matrice = [t[0], -t[1], t[2], -t[3], t[4], -t[5]];
  const liste = await page.getOperatorList({ annotationMode: pdfjs.AnnotationMode.DISABLE });
  const calques = await doc.getOptionalContentConfig();
  const taille = { largeur: vue.width, hauteur: vue.height };
  try {
    const lu = lireOperateurs(pdfjs.OPS as unknown as Record<string, number>, liste, base, vue.width, vue.height, (p) => calques.isVisible(p));
    let rendu: HTMLCanvasElement | null = null;
    const pieces: PieceBrute[] = [];
    for (let rang = 0; rang < lu.pieces.length; rang++) {
      const { degrade, ...piece } = lu.pieces[rang];
      if (degrade) {
        // dégradé : repris tel que le lecteur le dessine, exactement là où il est dans la page (comme pour un SVG)
        rendu ??= await rendrePage(pdfjs, page, COTE_MOTIF, 'rgba(0,0,0,0)');
        const dessus = lu.pieces.slice(rang + 1).map((p) => p.regions);
        const image = lireDegrade(rendu, piece.regions, dessus, vue.width, vue.height);
        // un dégradé qui ne couvre pas toute sa forme laisserait un vide dans la pièce
        if (image.vide > 0.02) throw new Repli(DEGRADE);
        pieces.push({ ...piece, couleur: image.couleur, motif: image.motif });
      } else pieces.push(piece);
    }
    return { ...taille, pieces, traitMin: lu.traitMin, repli: pieces.length ? undefined : VIDE };
  } catch (erreur) {
    if (erreur instanceof Repli) return { ...taille, pieces: [], traitMin: 0, repli: erreur.message };
    throw erreur;
  }
}

const numeroDePage = (doc: PDFDocumentProxy, page = 1) => Math.min(Math.max(1, Math.round(page) || 1), doc.numPages);

// ------------------------------------------------------------
// Entrées publiques
// ------------------------------------------------------------

/** Vignettes des pages (plans de travail d'un .ai), fond TRANSPARENT, grand côté = `cote` px */
export async function listerPagesPdf(fichier: Blob, cote = 160): Promise<PagePdf[]> {
  return avecDocument(fichier, async (pdfjs, doc) => {
    const pages: PagePdf[] = [];
    for (let numero = 1; numero <= doc.numPages; numero++) {
      pages.push({ numero, vignette: await rendrePage(pdfjs, await doc.getPage(numero), cote, 'rgba(0,0,0,0)') });
    }
    return pages;
  });
}

/** Les tracés d'une page dans le repère de la page (sert aussi au banc de mesure) */
export async function lireTracesPdf(fichier: Blob, page = 1): Promise<LecturePdf> {
  return avecDocument(fichier, async (pdfjs, doc) => {
    const numero = numeroDePage(doc, page);
    return { pages: doc.numPages, page: numero, ...(await lireTraces(pdfjs, doc, await doc.getPage(numero))) };
  });
}

export async function importerPdf(fichier: Blob, nom: string, options: { mode: ModeImage; interieurPlein: boolean; page?: number }): Promise<Dessin> {
  return avecDocument(fichier, async (pdfjs, doc) => {
    const numero = numeroDePage(doc, options.page);
    const page = await doc.getPage(numero);
    const lecture = await lireTraces(pdfjs, doc, page);
    let dessin: Dessin;
    if (lecture.repli === undefined) {
      dessin = creerDessin(nom, lecture.pieces, undefined, false, []);
    } else {
      // repli : la page est rendue en haute définition sur fond blanc, puis lue comme une image
      const image = await rendrePage(pdfjs, page, COTE_IMAGE, '#ffffff');
      dessin = imageVersDessin(image, image.width, image.height, { mode: options.mode, nom, remarques: [lecture.repli], interieurPlein: options.interieurPlein });
    }
    dessin.pages = doc.numPages;
    dessin.page = numero;
    return dessin;
  });
}
