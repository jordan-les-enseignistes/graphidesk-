// ============================================================
// Import SVG → Dessin
// ============================================================
// Lecture vectorielle : formes pleines (trous et recouvrements remis au propre
// par Clipper), TRAITS convertis en surfaces, DÉGRADÉS repris tels que le
// navigateur les dessine (le fichier est rendu une fois en image, qui sert de
// motif aux pièces en dégradé).
// Ce que la lecture vectorielle ne sait pas faire (texte non vectorisé, image
// incorporée, masques, filtres, motifs) : le fichier est alors lu comme une
// image haute définition — il y a toujours un résultat.
import { SVGLoader } from 'three/examples/jsm/loaders/SVGLoader.js';
import { type Dessin, type Motif, type PieceBrute, creerDessin } from '../dessin';
import { type Anneau, nettoyer, tracerTrait } from '../geometrie/polygones';
import { type OptionsImage, imageVersDessin } from './image';

/** Points par segment courbe : assez pour un bord lisse en gros plan */
const DIVISIONS = 24;
const NON_LU = /<(text|image|clipPath|mask|filter|pattern|foreignObject)[\s>]/i;

interface Style {
  fill?: string;
  fillRule?: string;
  fillOpacity?: number;
  opacity?: number;
  stroke?: string;
  strokeWidth?: number;
  strokeOpacity?: number;
  strokeLineJoin?: string;
  strokeLineCap?: string;
  strokeMiterLimit?: number;
}

/** Zone du fichier (viewBox, sinon largeur × hauteur) */
function zoneDuFichier(texte: string): { x: number; y: number; l: number; h: number } | null {
  const doc = new DOMParser().parseFromString(texte, 'image/svg+xml').documentElement;
  const vb = (doc.getAttribute('viewBox') ?? '').split(/[\s,]+/).map(Number).filter((n) => isFinite(n));
  if (vb.length === 4 && vb[2] > 0 && vb[3] > 0) return { x: vb[0], y: vb[1], l: vb[2], h: vb[3] };
  const l = parseFloat(doc.getAttribute('width') ?? '');
  const h = parseFloat(doc.getAttribute('height') ?? '');
  return l > 0 && h > 0 ? { x: 0, y: 0, l, h } : null;
}

/** Le fichier tel que le navigateur le dessine (dégradés, texte, effets compris) */
async function rendre(texte: string, zone: { l: number; h: number }, cote: number): Promise<HTMLCanvasElement> {
  const k = cote / Math.max(zone.l, zone.h);
  const L = Math.max(2, Math.round(zone.l * k));
  const H = Math.max(2, Math.round(zone.h * k));
  // taille explicite : sans elle, un SVG sans dimensions se dessine en 300 × 150
  const doc = new DOMParser().parseFromString(texte, 'image/svg+xml');
  doc.documentElement.setAttribute('width', String(L));
  doc.documentElement.setAttribute('height', String(H));
  if (!doc.documentElement.getAttribute('viewBox')) doc.documentElement.setAttribute('viewBox', `0 0 ${zone.l} ${zone.h}`);
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(doc)], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = L;
    c.height = H;
    c.getContext('2d')!.drawImage(img, 0, 0, L, H);
    return c;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function couleurAu(canvas: HTMLCanvasElement, fx: number, fy: number): string {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const x = Math.max(0, Math.min(canvas.width - 1, Math.round(fx * canvas.width)));
  const y = Math.max(0, Math.min(canvas.height - 1, Math.round(fy * canvas.height)));
  const d = ctx.getImageData(x, y, 1, 1).data;
  return '#' + [d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, '0')).join('');
}

export async function importerSvg(texte: string, nom = 'logo', options: Partial<OptionsImage> = {}): Promise<Dessin> {
  if (!/<svg/i.test(texte)) throw new Error("Ce fichier n'est pas un SVG valide.");
  const zone = zoneDuFichier(texte);
  const lireCommeImage = async (raison: string) => {
    if (!zone) throw new Error('Ce SVG ne donne pas ses dimensions : impossible de le lire.');
    const image = await rendre(texte, zone, 1600);
    return imageVersDessin(image, image.width, image.height, { mode: options.mode ?? 'volume', nom, remarques: [raison], interieurPlein: options.interieurPlein });
  };
  if (NON_LU.test(texte)) return lireCommeImage('Ce fichier contient du texte non vectorisé ou des effets : il a été lu comme une image.');

  const donnees = new SVGLoader().parse(texte);
  const brut: PieceBrute[] = [];
  let rendu: HTMLCanvasElement | null = null;
  const remarques: string[] = [];
  for (const chemin of donnees.paths) {
    const style = (chemin.userData?.style ?? {}) as Style;
    if (style.opacity !== undefined && style.opacity <= 0) continue;
    // y vers le haut AVANT le nettoyage : le sens des contours en dépend
    const sousTraces = chemin.subPaths.map((sp) => ({ pts: sp.getPoints(DIVISIONS).map((p) => ({ x: p.x, y: -p.y })) as Anneau, ferme: sp.autoClose }));

    if (style.fill && style.fill !== 'none' && (style.fillOpacity ?? 1) > 0) {
      const regions = nettoyer(sousTraces.map((s) => s.pts).filter((a) => a.length >= 3), style.fillRule === 'evenodd' ? 'evenodd' : 'nonzero');
      if (regions.length) {
        if (style.fill.startsWith('url(')) {
          // dégradé : repris du rendu du navigateur, exactement là où il est dans le fichier
          let motif: Motif | undefined;
          let couleur = '#9a9a9a';
          if (zone) {
            rendu ??= await rendre(texte, zone, 2048);
            motif = { image: rendu, boite: { minX: zone.x, minY: -(zone.y + zone.h), maxX: zone.x + zone.l, maxY: -zone.y } };
            const ext = regions[0].ext;
            const cx = ext.reduce((s, p) => s + p.x, 0) / ext.length;
            const cy = ext.reduce((s, p) => s + p.y, 0) / ext.length;
            couleur = couleurAu(rendu, (cx - zone.x) / zone.l, (-cy - zone.y) / zone.h);
          } else if (!remarques.length) remarques.push('Un dégradé de ce fichier a été remplacé par un gris.');
          brut.push({ regions, couleur, motif });
        } else {
          brut.push({ regions, couleur: '#' + chemin.color.getHexString() });
        }
      }
    }

    const largeur = style.strokeWidth ?? 1;
    if (style.stroke && style.stroke !== 'none' && largeur > 0 && (style.strokeOpacity ?? 1) > 0) {
      const couleur = style.stroke.startsWith('url(') ? '#9a9a9a' : style.stroke;
      const jointure = style.strokeLineJoin === 'round' ? 'round' : style.strokeLineJoin === 'bevel' ? 'bevel' : 'miter';
      const bout = style.strokeLineCap === 'round' ? 'round' : style.strokeLineCap === 'square' ? 'square' : 'butt';
      const regions = nettoyer(
        sousTraces.flatMap((s) => {
          const ferme = s.ferme || (s.pts.length > 2 && Math.hypot(s.pts[0].x - s.pts[s.pts.length - 1].x, s.pts[0].y - s.pts[s.pts.length - 1].y) < 1e-6);
          return tracerTrait(s.pts, largeur, ferme, jointure, bout, style.strokeMiterLimit ?? 4).flatMap((r) => [r.ext, ...r.trous]);
        }),
        'nonzero'
      );
      if (regions.length) brut.push({ regions, couleur: normaliser(couleur) });
    }
  }
  if (brut.length === 0) return lireCommeImage("Aucune forme n'a été lue directement : le fichier a été lu comme une image.");
  return creerDessin(nom, brut, undefined, false, remarques);
}

/** « rgb(…) », « #abc », nom de couleur → « #rrggbb » */
function normaliser(couleur: string): string {
  const c = document.createElement('canvas').getContext('2d')!;
  c.fillStyle = '#000000';
  c.fillStyle = couleur;
  const v = c.fillStyle;
  if (/^#[0-9a-f]{6}$/i.test(v)) return v;
  const m = v.match(/(\d+)[,\s]+(\d+)[,\s]+(\d+)/);
  return m ? '#' + [m[1], m[2], m[3]].map((x) => Number(x).toString(16).padStart(2, '0')).join('') : '#000000';
}
