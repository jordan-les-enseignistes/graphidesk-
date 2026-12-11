// ============================================================
// Banc de mesure — lecture vectorielle des PDF / AI
// ============================================================
// ?fichier=/refs/….ai&page=1   importe la page et la compare au rendu du lecteur de PDF
// ?essai=formes|traits|…       à la place de `fichier` : un petit PDF d'essai fabriqué ici
// &loupe=fx,fy,k               gros plan centré sur (fx, fy) (parts de la page depuis le coin
//                              haut-gauche), grossi k fois
// &vignettes=1                 montre aussi les vignettes de toutes les pages
// &nom=pdf_xxx                 nom du fichier de mesures (banc/mesures/<nom>.json)
//
// Trois images à la même échelle : la page telle que pdf.js la dessine, sur
// fond gris moyen (pour que le blanc se voie) ; le Dessin obtenu, pièces
// peintes dans l'ordre sur le même fond ; l'écart (en rouge, les pixels qui
// diffèrent de plus de 24/255).
// Deux contrôles chiffrés de plus, faits sur les tracés du fichier relus ici à
// part : chaque point d'ancrage doit se retrouver tel quel parmi les sommets
// de sa pièce, et chaque courbe doit rester tout près du contour de sa pièce.
import type { PDFPageProxy } from 'pdfjs-dist';
import type { Dessin } from '../core/dessin';
import { type Boite, type Pt, type Region, boiteDe, unirBoites } from '../core/geometrie/polygones';
import { importerFichier } from '../core/import/fichier';
import { type LecturePdf, lireTracesPdf, listerPagesPdf } from '../core/import/pdf';

type Pdfjs = typeof import('pdfjs-dist');
type Page = PDFPageProxy;
type Matrice = [number, number, number, number, number, number];

const q = new URLSearchParams(location.search);
const SEUIL = 24;
const FOND = '#808080';
/** Grand côté des images comparées ; relevé si un trait fin l'exige, sans dépasser COTE_MAX */
const COTE = 1600;
const COTE_MAX = 8192;

const el = (id: string) => document.getElementById(id) as HTMLElement;

// ------------------------------------------------------------
// PDF d'essai fabriqués ici (chaque cas isole une règle de lecture)
// ------------------------------------------------------------

interface Essai {
  contenu: string;
  boite?: number[];
  rotation?: number;
  ressources?: string;
  catalogue?: string;
  /** objets supplémentaires, numérotés à partir de 5 */
  objets?: string[];
}

const flux = (dictionnaire: string, contenu: string) => `<< ${dictionnaire} /Length ${contenu.length} >>\nstream\n${contenu}\nendstream`;

function fabriquerPdf(e: Essai): Blob {
  const objets = [
    `<< /Type /Catalog /Pages 2 0 R ${e.catalogue ?? ''} >>`,
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [${(e.boite ?? [0, 0, 400, 300]).join(' ')}] ${e.rotation ? '/Rotate ' + e.rotation : ''} /Resources << ${e.ressources ?? ''} >> /Contents 4 0 R >>`,
    flux('', e.contenu),
    ...(e.objets ?? []),
  ];
  let pdf = '%PDF-1.5\n';
  const positions: number[] = [];
  objets.forEach((corps, i) => {
    positions.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${corps}\nendobj\n`;
  });
  const table = pdf.length;
  pdf += `xref\n0 ${objets.length + 1}\n0000000000 65535 f \n`;
  for (const p of positions) pdf += String(p).padStart(10, '0') + ' 00000 n \n';
  pdf += `trailer\n<< /Size ${objets.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`;
  return new Blob([pdf], { type: 'application/pdf' });
}

const K = 0.5522847498;
const f3 = (v: number) => +v.toFixed(3);
/** Cercle en quatre courbes de Bézier */
const cercle = (x: number, y: number, r: number) =>
  `${x + r} ${y} m ${x + r} ${f3(y + K * r)} ${f3(x + K * r)} ${y + r} ${x} ${y + r} c ${f3(x - K * r)} ${y + r} ${x - r} ${f3(y + K * r)} ${x - r} ${y} c ` +
  `${x - r} ${f3(y - K * r)} ${f3(x - K * r)} ${y - r} ${x} ${y - r} c ${f3(x + K * r)} ${y - r} ${x + r} ${f3(y - K * r)} ${x + r} ${y} c h`;

const ESSAIS: Record<string, Essai> = {
  // règles de remplissage, matrices, couleurs, découpes, objets invisibles, calque masqué
  formes: {
    contenu: [
      '0.1 0.2 0.8 rg 20 20 100 100 re 45 45 50 50 re f',
      '0.8 0.2 0.1 rg 140 20 100 100 re 165 45 50 50 re f*',
      '0 0.5 0.2 rg 310 115 m 339 25 l 263 81 l 357 81 l 281 25 l h f',
      '0.5 0.5 0 rg 310 225 m 339 135 l 263 191 l 357 191 l 281 135 l h f*',
      'q 0.866 0.5 -0.5 0.866 60 150 cm 1 0.6 0 rg 0 0 60 30 re f q 1 0 0.5 1 0 40 cm 0.5 0 0.5 rg 0 0 40 20 re f Q Q',
      `1 1 1 rg ${cercle(200, 200, 40)} f`,
      '0 1 1 0 k 20 250 40 30 re f',
      '0.5 g 70 250 40 30 re f',
      `q ${cercle(300, 262, 25)} W n 0 0 1 rg 290 230 60 60 re f Q`,
      'q 150 250 60 40 re 165 260 30 20 re W* n 0.9 0.1 0.6 rg 140 240 90 60 re f Q',
      'q 0 0 400 300 re W n 0.2 0.2 0.2 rg 370 270 60 80 re f Q',
      'q /GS0 gs 1 0 0 rg 0 0 400 300 re f Q',
      '1 0 0 rg 500 500 50 50 re f',
      'q 1 0 0 1 120 140 cm /Fm1 Do Q',
      '/OC /MC1 BDC 1 0 0 rg 0 0 400 300 re f q 50 0 0 50 10 10 cm BI /W 1 /H 1 /CS /G /BPC 8 /F /AHx ID 00> EI Q EMC',
      '/OC /MC0 BDC 0.3 0.3 0.3 rg 10 290 30 6 re f EMC',
    ].join('\n'),
    ressources: '/ExtGState << /GS0 << /ca 0 /CA 0 >> >> /XObject << /Fm1 5 0 R >> /Properties << /MC0 6 0 R /MC1 7 0 R >>',
    catalogue: '/OCProperties << /OCGs [6 0 R 7 0 R] /D << /Order [6 0 R 7 0 R] /OFF [7 0 R] >> >>',
    objets: [
      flux('/Type /XObject /Subtype /Form /BBox [0 0 50 40] /Matrix [1 0 0 1 0 0] /Resources << >>', '0.3 0.7 0.9 rg 0 0 80 80 re f'),
      '<< /Type /OCG /Name (Visible) >>',
      '<< /Type /OCG /Name (Masque) >>',
    ],
  },
  // traits : largeurs, jointures, bouts, onglet, tirets, matrice déformée, largeur nulle
  traits: {
    contenu: [
      '0 0 0 RG 4 w 0 J 0 j 20 20 m 60 80 l 100 20 l S',
      '0.8 0 0 RG 8 w 1 j 120 20 m 160 80 l 200 20 l S',
      '0 0.5 0 RG 8 w 2 j 220 20 m 260 80 l 300 20 l S',
      '0 0 0.8 RG 6 w 0 j 2 M 320 20 m 340 90 l 360 20 l S',
      '10 M 0.2 0.2 0.2 RG 10 w 0 J 20 110 m 100 110 l S 1 J 20 130 m 100 130 l S 2 J 20 150 m 100 150 l S',
      '0 J 0.6 0 0.6 RG 3 w 130 105 70 50 re S',
      `0 0.6 0.6 RG 5 w ${cercle(250, 130, 25)} S`,
      '0.9 0.9 0.2 rg 0 0 0.6 RG 3 w 300 105 60 50 re B',
      '0.1 0.1 0.1 RG 2 w [8 4] 0 d 20 190 m 380 190 l S',
      '1 J 4 w [0 8] 0 d 20 205 m 380 205 l S',
      '0 J 2 w [12 3 3 3] 5 d 20 220 m 380 220 l S',
      '3 w [10 5] 0 d 20 235 60 40 re S',
      '[] 0 d',
      `q 3 0 0 1 0 0 cm 0.9 0.4 0 RG 2 w ${cercle(40, 255, 12)} S Q`,
      '0 0 0 RG 0 w 250 240 m 380 290 l S',
      '1 w 0.5 0.5 0.5 RG 220 240 m 220 240 l S',
      '1 J 6 w 235 250 m 235 250 l S',
    ].join('\n'),
  },
  // page tournée dont la boîte ne part pas de zéro
  rotation: {
    boite: [100, 50, 500, 250],
    rotation: 90,
    contenu: ['0.1 0.3 0.7 rg 120 70 100 60 re f', `1 1 1 rg ${cercle(350, 150, 40)} f`, '0.8 0.1 0.1 RG 5 w 130 200 m 300 230 l 460 80 l S', '0 0 0 rg 480 60 m 500 60 l 500 50 l h f'].join('\n'),
  },
  // ce que la lecture vectorielle ne rend pas : la page doit retomber sur la lecture en image
  texte: {
    contenu: '0 0 1 rg 20 20 100 50 re f BT /F1 40 Tf 50 150 Td (Bonjour) Tj ET',
    ressources: '/Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >>',
  },
  // dégradés : la forme reste en tracés, l'image vient du rendu de la page
  degrade: {
    contenu: [
      `q ${cercle(120, 150, 80)} W n /Sh1 sh Q`,
      '1 0 0 rg 10 10 30 30 re f',
      '/Pattern cs /P1 scn 230 60 m 380 60 l 305 250 l h f',
      '1 1 1 rg 290 100 30 30 re f',
    ].join('\n'),
    ressources:
      '/Shading << /Sh1 << /ShadingType 2 /ColorSpace /DeviceRGB /Coords [40 0 200 0] /Function 5 0 R /Extend [true true] >> >> ' +
      '/Pattern << /P1 << /PatternType 2 /Shading << /ShadingType 2 /ColorSpace /DeviceRGB /Coords [0 60 0 250] /Function 5 0 R /Extend [true true] >> >> >>',
    objets: ['<< /FunctionType 2 /Domain [0 1] /C0 [1 0.8 0] /C1 [0 0.2 0.8] /N 1 >>'],
  },
  // dégradé qui ne couvre pas toute sa forme : il laisserait un vide, la page est donc lue comme une image
  degrade_partiel: {
    contenu: 'q 50 50 300 200 re W n /Sh1 sh Q 1 0 0 rg 10 10 30 30 re f',
    ressources: '/Shading << /Sh1 << /ShadingType 2 /ColorSpace /DeviceRGB /Coords [150 0 250 0] /Function << /FunctionType 2 /Domain [0 1] /C0 [1 0 0] /C1 [0 0 1] /N 1 >> /Extend [false false] >> >>',
  },
  image: {
    contenu: '1 0 0 rg 10 10 30 30 re f q 100 0 0 100 150 100 cm BI /W 2 /H 2 /CS /G /BPC 8 /F /AHx ID 00FFFF00> EI Q',
  },
  transparence: {
    contenu: '0 0 1 rg 50 50 200 150 re f /GS1 gs 1 0 0 rg 150 100 200 150 re f',
    ressources: '/ExtGState << /GS1 << /ca 0.5 >> >>',
  },
  motif: {
    contenu: '0 0.6 0 rg 10 10 30 30 re f /Pattern cs /P1 scn 50 50 300 200 re f',
    ressources: '/Pattern << /P1 5 0 R >>',
    objets: [flux('/Type /Pattern /PatternType 1 /PaintType 1 /TilingType 1 /BBox [0 0 20 20] /XStep 20 /YStep 20 /Resources << >>', '1 0 0 rg 0 0 10 10 re f')],
  },
  masque: {
    contenu: '/GS2 gs 0 0 1 rg 50 50 300 200 re f',
    ressources: '/ExtGState << /GS2 << /SMask << /Type /Mask /S /Luminosity /G 5 0 R >> >> >>',
    objets: [flux('/Type /XObject /Subtype /Form /BBox [0 0 400 300] /Group << /S /Transparency /CS /DeviceGray >> /Resources << >>', '1 g 100 100 200 100 re f')],
  },
  // groupe de transparence opaque (Illustrator en pose autour des objets groupés) : il se lit en tracés
  groupe: {
    contenu: '0.2 0.2 0.2 rg 20 20 360 60 re f q 1 0 0 1 60 100 cm /Fm1 Do Q /GS0 gs q 0.5 0 0 0.5 250 180 cm /Fm1 Do Q',
    ressources: '/XObject << /Fm1 5 0 R >> /ExtGState << /GS0 << /ca 1 /CA 1 /BM /Normal >> >>',
    objets: [
      flux(
        '/Type /XObject /Subtype /Form /BBox [0 0 120 100] /Group << /S /Transparency /I true /K false >> /Resources << >>',
        `0.9 0.3 0.1 rg 0 0 120 100 re f 1 1 1 rg ${cercle(60, 50, 30)} f 0 0.4 0.8 rg 40 30 100 40 re f`
      ),
    ],
  },
  // le même groupe posé à moitié transparent : lecture en image
  groupe_voile: {
    contenu: '0.2 0.2 0.2 rg 20 20 360 60 re f /GS1 gs q 1 0 0 1 60 60 cm /Fm1 Do Q',
    ressources: '/XObject << /Fm1 5 0 R >> /ExtGState << /GS1 << /ca 0.5 >> >>',
    objets: [flux('/Type /XObject /Subtype /Form /BBox [0 0 120 100] /Group << /S /Transparency /I true /K false >> /Resources << >>', '0.9 0.3 0.1 rg 0 0 120 100 re f')],
  },
};

// ------------------------------------------------------------
// Rendus et comparaison
// ------------------------------------------------------------

function toile(l: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = l;
  c.height = h;
  return c;
}

async function rendreReference(pdfjs: Pdfjs, page: Page, l: number, h: number, echelle: number, fond: string, dx = 0, dy = 0): Promise<HTMLCanvasElement> {
  const c = toile(l, h);
  const vue = page.getViewport({ scale: echelle, offsetX: dx, offsetY: dy });
  await page.render({ canvas: c, canvasContext: c.getContext('2d')!, viewport: vue, background: fond, annotationMode: pdfjs.AnnotationMode.DISABLE }).promise;
  return c;
}

/** Peint les pièces du Dessin dans l'ordre ; (a, d, e, f) : x' = a·x + e, y' = d·y + f */
function rendreDessin(dessin: Dessin, l: number, h: number, a: number, d: number, e: number, f: number): HTMLCanvasElement {
  const c = toile(l, h);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = FOND;
  ctx.fillRect(0, 0, l, h);
  for (const piece of dessin.pieces) {
    const chemin = new Path2D();
    for (const r of piece.regions) {
      for (const anneau of [r.ext, ...r.trous]) {
        anneau.forEach((p, i) => (i ? chemin.lineTo(a * p.x + e, d * p.y + f) : chemin.moveTo(a * p.x + e, d * p.y + f)));
        chemin.closePath();
      }
    }
    if (piece.motif) {
      // pièce en dégradé : son image, posée sur sa boîte et limitée à la forme de la pièce
      const b = piece.motif.boite;
      ctx.save();
      ctx.clip(chemin, 'evenodd');
      ctx.drawImage(piece.motif.image, a * b.minX + e, d * b.maxY + f, a * (b.maxX - b.minX), -d * (b.maxY - b.minY));
      ctx.restore();
    } else {
      ctx.fillStyle = piece.couleur;
      ctx.fill(chemin, 'evenodd');
    }
  }
  return c;
}

function comparer(A: HTMLCanvasElement, B: HTMLCanvasElement): { part: number; moyen: number; max: number; carte: HTMLCanvasElement } {
  const l = A.width;
  const h = A.height;
  const carte = toile(l, h);
  const ca = A.getContext('2d', { willReadFrequently: true })!;
  const cb = B.getContext('2d', { willReadFrequently: true })!;
  const cc = carte.getContext('2d')!;
  let differents = 0;
  let somme = 0;
  let max = 0;
  // par bandes : les grandes images ne tiennent pas d'un bloc en mémoire
  for (let y = 0; y < h; y += 256) {
    const n = Math.min(256, h - y);
    const a = ca.getImageData(0, y, l, n).data;
    const b = cb.getImageData(0, y, l, n).data;
    const sortie = cc.createImageData(l, n);
    const s = sortie.data;
    for (let i = 0; i < a.length; i += 4) {
      const dr = Math.abs(a[i] - b[i]);
      const dg = Math.abs(a[i + 1] - b[i + 1]);
      const db = Math.abs(a[i + 2] - b[i + 2]);
      const d = Math.max(dr, dg, db);
      somme += dr + dg + db;
      if (d > max) max = d;
      if (d > SEUIL) {
        differents++;
        s[i] = 255;
        s[i + 1] = 40;
        s[i + 2] = 40;
      } else {
        const gris = 30 + 0.3 * (0.3 * a[i] + 0.6 * a[i + 1] + 0.1 * a[i + 2]);
        s[i] = s[i + 1] = s[i + 2] = gris;
      }
      s[i + 3] = 255;
    }
    cc.putImageData(sortie, 0, y);
  }
  return { part: differents / (l * h), moyen: somme / (l * h * 3), max, carte };
}

/** Boîte (en pixels) de ce qui n'est pas blanc dans une image */
function boiteEncre(c: HTMLCanvasElement): Boite | null {
  const d = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height).data;
  const b: Boite = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (let y = 0; y < c.height; y++) {
    for (let x = 0; x < c.width; x++) {
      const i = (y * c.width + x) * 4;
      if (765 - d[i] - d[i + 1] - d[i + 2] <= 52) continue;
      if (x < b.minX) b.minX = x;
      if (x > b.maxX) b.maxX = x;
      if (y < b.minY) b.minY = y;
      if (y > b.maxY) b.maxY = y;
    }
  }
  return isFinite(b.minX) ? { minX: b.minX, minY: b.minY, maxX: b.maxX + 1, maxY: b.maxY + 1 } : null;
}

// ------------------------------------------------------------
// Contrôles sur les tracés du fichier (relus ici, à part de l'import)
// ------------------------------------------------------------

const composer = (m: Matrice, n: ArrayLike<number>): Matrice => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

interface Peint {
  rempli: boolean;
  ancres: Pt[];
  courbes: [Pt, Pt, Pt, Pt][];
}

function distanceAuSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const n2 = dx * dx + dy * dy;
  const t = n2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / n2));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

async function controler(pdfjs: Pdfjs, page: Page, lecture: LecturePdf): Promise<Record<string, unknown>> {
  const OPS = pdfjs.OPS;
  const t = page.getViewport({ scale: 1 }).transform as number[];
  let m: Matrice = [t[0], -t[1], t[2], -t[3], t[4], -t[5]];
  const pile: Matrice[] = [];
  const liste = await page.getOperatorList({ annotationMode: pdfjs.AnnotationMode.DISABLE });
  const peints: Peint[] = [];
  const REMPLIS = new Set<number>([OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
  const TRACES = new Set<number>([OPS.stroke, OPS.closeStroke, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
  for (let i = 0; i < liste.fnArray.length; i++) {
    const fn = liste.fnArray[i];
    const a = liste.argsArray[i];
    if (fn === OPS.save || fn === OPS.beginGroup) pile.push(m);
    else if (fn === OPS.restore || fn === OPS.endGroup || fn === OPS.paintFormXObjectEnd) m = pile.pop() ?? m;
    else if (fn === OPS.transform) m = composer(m, a);
    else if (fn === OPS.paintFormXObjectBegin) {
      pile.push(m);
      if (a[0]) m = composer(m, a[0]);
    } else if (fn === OPS.constructPath) {
      const d = a[1]?.[0] as Float32Array | null;
      const point = (k: number): Pt => ({ x: m[0] * d![k] + m[2] * d![k + 1] + m[4], y: m[1] * d![k] + m[3] * d![k + 1] + m[5] });
      const ancres: Pt[] = [];
      const courbes: [Pt, Pt, Pt, Pt][] = [];
      if (d) {
        for (let k = 0; k < d.length; ) {
          const c = d[k++];
          if (c === 0 || c === 1) {
            ancres.push(point(k));
            k += 2;
          } else if (c === 2) {
            courbes.push([ancres[ancres.length - 1], point(k), point(k + 2), point(k + 4)]);
            ancres.push(point(k + 4));
            k += 6;
          } else if (c === 3) {
            const p1 = point(k);
            const p0 = ancres[ancres.length - 1];
            const p3 = point(k + 2);
            // quadratique → cubique équivalente
            courbes.push([p0, { x: p0.x + (2 / 3) * (p1.x - p0.x), y: p0.y + (2 / 3) * (p1.y - p0.y) }, { x: p3.x + (2 / 3) * (p1.x - p3.x), y: p3.y + (2 / 3) * (p1.y - p3.y) }, p3]);
            ancres.push(p3);
            k += 4;
          }
        }
      }
      if (REMPLIS.has(a[0])) peints.push({ rempli: true, ancres, courbes });
      if (TRACES.has(a[0])) peints.push({ rempli: false, ancres: [], courbes: [] });
    } else if (fn === OPS.shadingFill) {
      // un dégradé posé tel quel : une pièce, sans tracé à lui (il remplit la découpe)
      peints.push({ rempli: false, ancres: [], courbes: [] });
    }
  }
  if (peints.length !== lecture.pieces.length) {
    return { verifie: false, raison: `${peints.length} objets peints dans le fichier pour ${lecture.pieces.length} pièces : correspondance un pour un impossible` };
  }
  const diagonale = Math.hypot(lecture.largeur, lecture.hauteur);
  let ancres = 0;
  let retrouvees = 0;
  let ecartAncre = 0;
  const manquantes: Pt[] = [];
  let courbes = 0;
  let echantillons = 0;
  let ecartCourbe = 0;
  peints.forEach((objet, rang) => {
    if (!objet.rempli) return;
    const anneaux = lecture.pieces[rang].regions.flatMap((r) => [r.ext, ...r.trous]);
    for (const p of objet.ancres) {
      ancres++;
      let dMin = Infinity;
      for (const anneau of anneaux) for (const s of anneau) dMin = Math.min(dMin, Math.hypot(s.x - p.x, s.y - p.y));
      // la grille de calcul est au millième : un sommet repris tel quel est à moins de 0,0008
      if (dMin <= 0.0015) {
        retrouvees++;
        ecartAncre = Math.max(ecartAncre, dMin);
      } else if (manquantes.length < 8) manquantes.push({ x: f3(p.x), y: f3(p.y) });
    }
    for (const [p0, p1, p2, p3] of objet.courbes) {
      courbes++;
      for (let j = 0; j < 12; j++) {
        const u = (j + 0.5) / 12;
        const v = 1 - u;
        const p: Pt = {
          x: v * v * v * p0.x + 3 * v * v * u * p1.x + 3 * v * u * u * p2.x + u * u * u * p3.x,
          y: v * v * v * p0.y + 3 * v * v * u * p1.y + 3 * v * u * u * p2.y + u * u * u * p3.y,
        };
        let dMin = Infinity;
        for (const anneau of anneaux) for (let k = 0; k < anneau.length; k++) dMin = Math.min(dMin, distanceAuSegment(p, anneau[k], anneau[(k + 1) % anneau.length]));
        echantillons++;
        ecartCourbe = Math.max(ecartCourbe, dMin);
      }
    }
  });
  return {
    verifie: true,
    ancres: { total: ancres, retrouvees, ecartMax: ecartAncre, manquantes },
    courbes: { nombre: courbes, echantillons, ecartMax: ecartCourbe, ecartMaxPartDiagonale: ecartCourbe / diagonale, critere: 0.0002 },
  };
}

// ------------------------------------------------------------
// Page
// ------------------------------------------------------------

function figure(titre: string, c: HTMLCanvasElement, l: number, h: number, pleineLargeur: boolean): HTMLElement {
  const f = document.createElement('figure');
  const legende = document.createElement('figcaption');
  legende.textContent = titre;
  c.style.width = l + 'px';
  c.style.height = h + 'px';
  if (pleineLargeur) f.style.flexBasis = '100%';
  f.append(legende, c);
  return f;
}

/**
 * Essai « enchainement » : plusieurs fichiers lus à la suite et en même temps (le lecteur ne garde
 * qu'un fichier ouvert), puis un fichier qui n'est pas un PDF (le message d'erreur attendu).
 */
async function enchainer(): Promise<void> {
  const A = fabriquerPdf(ESSAIS.formes);
  const B = fabriquerPdf(ESSAIS.traits);
  const lire = async (f: Blob, nom: string) => (await importerFichier(f, nom, 'volume', false)).pieces.length;
  const [a1, vignettes] = await Promise.all([lire(A, 'a.pdf'), listerPagesPdf(A, 60)]);
  const b1 = await lire(B, 'b.pdf');
  const a2 = await lire(A, 'a.pdf');
  const [b2, a3] = await Promise.all([lire(B, 'b.pdf'), lire(A, 'a.pdf')]);
  let erreur = '';
  try {
    await lire(new Blob(['ceci n’est pas un PDF']), 'faux.pdf');
  } catch (e) {
    erreur = e instanceof Error ? e.message : String(e);
  }
  const a4 = await lire(A, 'a.pdf');
  const horsBornes = await importerFichier(A, 'a.pdf', 'volume', false, 99);
  const mesure = { pieces: { a1, b1, a2, b2, a3, a4 }, vignettes: vignettes.length, erreurFauxPdf: erreur, pageDemandee99: { page: horsBornes.page, pages: horsBornes.pages } };
  const bon = a1 === a2 && a2 === a3 && a3 === a4 && b1 === b2 && a1 > 0 && b1 > 0 && erreur.includes('lisible comme un PDF') && horsBornes.page === 1;
  el('titre').textContent = 'Enchaînement de fichiers';
  for (const v of vignettes) el('vignettes').append(figure(`vignette de la page ${v.numero}`, v.vignette, v.vignette.width * 4, v.vignette.height * 4, false));
  el('resume').innerHTML = `<b class="${bon ? 'bon' : 'mauvais'}">${bon ? 'conforme' : 'NON CONFORME'}</b> · ${JSON.stringify(mesure)}`;
  await fetch('/__mesure?nom=pdf_essai_enchainement', { method: 'POST', body: JSON.stringify({ conforme: bon, ...mesure }, null, 1) });
}

async function principal(): Promise<void> {
  const essai = q.get('essai');
  const chemin = q.get('fichier') ?? '';
  const numero = Number(q.get('page') ?? 1);
  let blob: Blob;
  let nomFichier: string;
  if (essai === 'enchainement') return enchainer();
  if (essai) {
    if (!ESSAIS[essai]) throw new Error(`Essai inconnu : ${essai}`);
    blob = fabriquerPdf(ESSAIS[essai]);
    nomFichier = `essai_${essai}.pdf`;
  } else {
    const reponse = await fetch(chemin);
    if (!reponse.ok) throw new Error(`Fichier introuvable : ${chemin}`);
    blob = await reponse.blob();
    nomFichier = chemin.split('/').pop() ?? 'fichier.pdf';
  }
  const nomMesure = q.get('nom') ?? `pdf_${nomFichier.replace(/\.[^.]+$/, '')}_p${numero}`;
  el('titre').textContent = `${nomFichier} — page ${numero}`;

  // 1. l'import, par l'entrée que l'application utilise
  const debut = performance.now();
  const dessin = await importerFichier(blob, nomFichier, 'volume', false, numero);
  const duree = performance.now() - debut;
  const lecture = await lireTracesPdf(blob, numero);

  // 2. la référence : la même page dessinée par pdf.js
  const pdfjs = await import('pdfjs-dist');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;
  const page = await doc.getPage(lecture.page);
  const grand = Math.max(lecture.largeur, lecture.hauteur);
  let echelle = COTE / grand;
  // pdf.js épaissit à 1 pixel tout trait plus fin : on compare à une échelle où le trait le plus fin fait 2 pixels
  if (lecture.traitMin > 0) echelle = Math.max(echelle, 2 / lecture.traitMin);
  echelle = Math.min(echelle, COTE_MAX / grand);
  const L = Math.round(lecture.largeur * echelle);
  const H = Math.round(lecture.hauteur * echelle);
  const reference = await rendreReference(pdfjs, page, L, H, echelle, FOND);

  // 3. le Dessin, replacé dans la page (il est centré sur ses pièces)
  let placer: { a: number; d: number; e: number; f: number };
  let alignement = 'exact';
  if (lecture.repli === undefined) {
    let boite = boiteDe(lecture.pieces[0].regions);
    for (const p of lecture.pieces) boite = unirBoites(boite, boiteDe(p.regions));
    const cx = (boite.minX + boite.maxX) / 2;
    const cy = (boite.minY + boite.maxY) / 2;
    placer = { a: echelle, d: -echelle, e: cx * echelle, f: -cy * echelle };
  } else {
    // lecture en image : le Dessin est en pixels d'analyse ; on le recale sur ce qui n'est pas blanc dans la page
    const encre = boiteEncre(await rendreReference(pdfjs, page, L, H, echelle, '#ffffff')) ?? { minX: 0, minY: 0, maxX: L, maxY: H };
    const k = Math.max(encre.maxX - encre.minX, encre.maxY - encre.minY) / Math.max(dessin.boite.maxX - dessin.boite.minX, dessin.boite.maxY - dessin.boite.minY);
    placer = { a: k, d: -k, e: (encre.minX + encre.maxX) / 2, f: (encre.minY + encre.maxY) / 2 };
    alignement = 'approché (lecture en image, recalée sur la boîte de ce qui n’est pas blanc)';
  }
  const rendu = rendreDessin(dessin, L, H, placer.a, placer.d, placer.e, placer.f);
  const ecart = comparer(reference, rendu);

  // 4. affichage : la disposition (en colonnes ou en lignes) qui donne les plus grandes images
  const aspect = L / H;
  const loupe = (q.get('loupe') ?? '').split(',').map(Number);
  const avecLoupe = loupe.length === 3 && loupe.every((v) => isFinite(v));
  const dispoL = 1572;
  const dispoH = avecLoupe ? 470 : 690;
  const enLignes = Math.min(dispoL, (dispoH / 3 - 20) * aspect);
  const enColonnes = Math.min((dispoL - 16) / 3, (dispoH - 20) * aspect);
  const largeurVue = Math.floor(Math.max(enLignes, enColonnes));
  const hauteurVue = Math.round(largeurVue / aspect);
  const lignes = enLignes > enColonnes;
  el('images').append(
    figure('Référence — rendu de pdf.js', reference, largeurVue, hauteurVue, lignes),
    figure(lecture.repli === undefined ? 'Dessin obtenu — lecture vectorielle' : 'Dessin obtenu — lecture en image (repli)', rendu, largeurVue, hauteurVue, lignes),
    figure(`Écart — en rouge : plus de ${SEUIL}/255`, ecart.carte, largeurVue, hauteurVue, lignes)
  );
  if (avecLoupe) {
    const [fx, fy, k] = loupe;
    const l = 778;
    const h = 250;
    const E = (COTE / grand) * k;
    const dx = l / 2 - fx * lecture.largeur * E;
    const dy = h / 2 - fy * lecture.hauteur * E;
    const r = E / echelle;
    el('loupe').append(
      figure(`Référence — gros plan × ${k}`, await rendreReference(pdfjs, page, l, h, E, FOND, dx, dy), l, h, false),
      figure(`Dessin obtenu — gros plan × ${k}`, rendreDessin(dessin, l, h, placer.a * r, placer.d * r, placer.e * r + dx, placer.f * r + dy), l, h, false)
    );
  }

  // 5. les pièces
  const pieces = dessin.pieces.map((p) => ({
    rang: p.rang,
    couleur: p.couleur,
    degrade: !!p.motif,
    regions: p.regions.length,
    sommets: p.regions.reduce((s: number, r: Region) => s + r.ext.length + r.trous.reduce((n, t) => n + t.length, 0), 0),
  }));
  const blanc = pieces.some((p) => p.couleur === '#ffffff');
  for (const p of pieces) {
    const s = document.createElement('span');
    const pastille = document.createElement('i');
    pastille.style.background = p.couleur;
    s.append(pastille, `${p.rang} · ${p.couleur}${p.degrade ? ' (dégradé)' : ''} · ${p.regions} rég. · ${p.sommets} som.`);
    el('pieces').append(s);
  }

  // 6. vignettes de toutes les pages (fond transparent : le damier doit se voir)
  let vignettes: unknown;
  if (q.get('vignettes')) {
    const liste = await listerPagesPdf(blob, 110);
    vignettes = liste.map((v) => {
      const d = v.vignette.getContext('2d')!.getImageData(0, 0, v.vignette.width, v.vignette.height).data;
      let transparents = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i] === 0) transparents++;
      el('vignettes').append(figure(`page ${v.numero}`, v.vignette, v.vignette.width, v.vignette.height, false));
      return { numero: v.numero, taille: [v.vignette.width, v.vignette.height], partTransparente: +(transparents / (d.length / 4)).toFixed(4) };
    });
  }

  const controle = lecture.repli === undefined ? await controler(pdfjs, page, lecture) : { verifie: false, raison: 'lecture en image' };
  const mesure = {
    fichier: essai ? `essai:${essai}` : chemin,
    page: dessin.page,
    pages: dessin.pages,
    lecture: lecture.repli === undefined ? 'vectorielle' : 'image',
    repli: lecture.repli ?? null,
    remarques: dessin.remarques,
    pagePt: [f3(lecture.largeur), f3(lecture.hauteur)],
    image: [L, H],
    pixelsParUnite: +echelle.toFixed(4),
    alignement,
    ecart: { partPixels: +ecart.part.toFixed(6), pourcent: +(ecart.part * 100).toFixed(4), moyen: +ecart.moyen.toFixed(4), max: ecart.max, seuil: SEUIL },
    nbPieces: pieces.length,
    sommets: pieces.reduce((s, p) => s + p.sommets, 0),
    blanc,
    degrades: pieces.filter((p) => p.degrade).length,
    traitMin: +lecture.traitMin.toFixed(4),
    controle,
    vignettes,
    dureeImportMs: Math.round(duree),
    pieces,
  };
  const bon = ecart.part < 0.005;
  el('resume').innerHTML =
    `lecture <b>${mesure.lecture}</b> · page ${mesure.page} / ${mesure.pages} · ${L} × ${H} px · ` +
    `pixels différents : <b class="${bon ? 'bon' : 'mauvais'}">${mesure.ecart.pourcent} %</b> · écart moyen ${mesure.ecart.moyen}/255 · ` +
    `<b>${pieces.length}</b> pièces, ${mesure.sommets} sommets · blanc : <b>${blanc ? 'oui' : 'non'}</b> · import ${mesure.dureeImportMs} ms` +
    (mesure.repli ? `<br>${mesure.repli}` : '') +
    (controle.verifie
      ? `<br>ancres retrouvées : ${(controle.ancres as { retrouvees: number }).retrouvees} / ${(controle.ancres as { total: number }).total} · ` +
        `courbes : écart maxi ${((controle.courbes as { ecartMaxPartDiagonale: number }).ecartMaxPartDiagonale * 100).toFixed(5)} % de la diagonale`
      : '');
  await fetch(`/__mesure?nom=${encodeURIComponent(nomMesure)}`, { method: 'POST', body: JSON.stringify(mesure, null, 1) });
}

principal()
  .catch(async (erreur: unknown) => {
    const message = erreur instanceof Error ? `${erreur.message}\n${erreur.stack ?? ''}` : String(erreur);
    el('erreur').textContent = message;
    el('resume').textContent = 'ÉCHEC';
    console.error(message);
    const nom = q.get('nom') ?? `pdf_echec_${(q.get('essai') ?? q.get('fichier') ?? '').replace(/[^\w]+/g, '_')}_p${q.get('page') ?? 1}`;
    await fetch(`/__mesure?nom=${encodeURIComponent(nom)}`, { method: 'POST', body: JSON.stringify({ erreur: message }) }).catch(() => undefined);
  })
  .finally(() => {
    document.body.dataset.pret = '1';
  });
