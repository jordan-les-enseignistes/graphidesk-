/**
 * VérifIzy — lecture des QR codes d'une page (30/12/2026).
 *
 * Un QR code ne se lit pas à l'œil : deux codes différents se ressemblent. On le DÉCODE
 * ici et on transmet des faits (contenu exact, place, taille) ; c'est l'IA qui juge.
 * Rien n'est deviné et l'adresse lue n'est jamais appelée.
 *
 * Quatre états, toujours écrits, pour ne jamais confondre « pas de QR code » et « pas lu » :
 *   lu / aucun / illisible (repéré, pas décodé) / non_recherche (fichier trop lourd, échec).
 *
 * Le module ne dépend pas du navigateur : le décodeur et le rendu de page sont fournis.
 */

/** Zone en % de la page, origine en haut à gauche (même repère que voir_page) */
export interface ZoneQr { gauche: number; haut: number; largeur: number; hauteur: number }

export interface Pixels { largeur: number; hauteur: number; donnees: Uint8ClampedArray }

/** Résultat brut du décodeur : `contenu` null = motif repéré mais pas décodé ; coins en pixels */
export interface CodeBrut { contenu: string | null; coins: { x: number; y: number }[] }
export type Decodeur = (image: Pixels) => Promise<CodeBrut[]>;

type Point = { x: number; y: number };
interface LectureZxing { isValid: boolean; text: string; position: { topLeft: Point; topRight: Point; bottomRight: Point; bottomLeft: Point } }

/** Décodeur à partir de la fonction `readBarcodes` de zxing-wasm (application et connecteur DossIzy) */
export function decodeurZxing(lire: (image: Pixels, options: {
  formats: ["QRCode"]; tryHarder: true; tryInvert: true; tryRotate: true; tryDownscale: true; textMode: "Plain"; returnErrors: true;
}) => Promise<LectureZxing[]>): Decodeur {
  return async (image) => {
    // returnErrors : les motifs repérés mais pas décodés reviennent aussi (contenu inconnu)
    const trouves = await lire(image, { formats: ["QRCode"], tryHarder: true, tryInvert: true, tryRotate: true, tryDownscale: true, textMode: "Plain", returnErrors: true });
    return trouves.map((t) => ({
      contenu: t.isValid ? t.text : null,
      coins: [t.position.topLeft, t.position.topRight, t.position.bottomRight, t.position.bottomLeft],
    }));
  };
}

export interface QrLu {
  contenu: string;
  /** défaut du contenu constaté par le code (adresse encodée, espace…) */
  anomalie?: string;
  /** côté du QR code, à l'échelle du fichier, sans la marge blanche (absent pour une photo) */
  coteMm?: number;
  zonePct: ZoneQr;
}

export interface RechercheQr {
  etat: "lu" | "aucun" | "illisible" | "non_recherche";
  codes?: QrLu[];
  /** QR codes repérés mais pas décodés : à ne jamais déclarer conformes */
  illisibles?: ZoneQr[];
  note?: string;
}

const r1 = (v: number) => Math.round(v * 10) / 10;

/** Ce qui empêche un téléphone d'ouvrir l'adresse, ou la rend douteuse (constat, pas jugement) */
export function anomalieContenu(contenu: string): string | undefined {
  if (contenu !== contenu.trim()) return "espace ou retour à la ligne au début ou à la fin du contenu";
  if (/^https?%3A/i.test(contenu))
    return "adresse mal encodée (« %3A%2F%2F » à la place de « :// ») : un téléphone affiche du texte au lieu d'ouvrir la page";
  if (/^https?:/i.test(contenu)) {
    try { new URL(contenu); } catch { return "adresse internet incorrecte"; }
    if (/\s/.test(contenu)) return "espace dans l'adresse internet";
    return undefined;
  }
  if (/^(www\.|[a-z0-9-]+(\.[a-z0-9-]+)*\.(fr|com|net|org|eu|io)(\/|$))/i.test(contenu))
    return "adresse sans « https:// » : certains téléphones affichent du texte au lieu d'ouvrir la page";
  return undefined;
}

function boite(coins: { x: number; y: number }[]) {
  const xs = coins.map((c) => c.x), ys = coins.map((c) => c.y);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

/** Boîte dans l'image d'une zone → zone de la page (%) */
function versPage(b: ReturnType<typeof boite>, image: Pixels, zone: ZoneQr): ZoneQr {
  return {
    gauche: zone.gauche + (b.x0 / image.largeur) * zone.largeur,
    haut: zone.haut + (b.y0 / image.hauteur) * zone.hauteur,
    largeur: ((b.x1 - b.x0) / image.largeur) * zone.largeur,
    hauteur: ((b.y1 - b.y0) / image.hauteur) * zone.hauteur,
  };
}

/** Deux zones désignent le même QR code si le centre de l'une tombe dans l'autre */
function memePlace(a: ZoneQr, b: ZoneQr): boolean {
  const dedans = (p: ZoneQr, q: ZoneQr) => {
    const x = p.gauche + p.largeur / 2, y = p.haut + p.hauteur / 2;
    return x >= q.gauche && x <= q.gauche + q.largeur && y >= q.haut && y <= q.haut + q.hauteur;
  };
  return dedans(a, b) || dedans(b, a);
}

const ENTIERE: ZoneQr = { gauche: 0, haut: 0, largeur: 100, hauteur: 100 };
const arrondie = (z: ZoneQr): ZoneQr => ({ gauche: r1(z.gauche), haut: r1(z.haut), largeur: r1(z.largeur), hauteur: r1(z.hauteur) });

/** Un QR code est carré : un motif très allongé est autre chose (texte, filet) */
const presqueCarre = (z: ZoneQr, page: { largeur: number; hauteur: number }) => {
  const l = z.largeur * page.largeur, h = z.hauteur * page.hauteur;
  return Math.min(l, h) > 0 && Math.max(l, h) / Math.min(l, h) < 1.6;
};

/**
 * Le motif est-il quadrillé comme un QR code ? 21 carrés de côté au moins : une ligne y change
 * une dizaine de fois de couleur, une lettre de découpe deux à six fois. Et il est noir pour
 * moitié environ, quand un texte au contour ne l'est presque pas. Évite les fausses alertes
 * « QR code illisible » sur du texte ou un logo.
 */
export function quadrille(image: Pixels): boolean {
  const { largeur: l, hauteur: h, donnees: d } = image;
  const gris = new Uint8Array(l * h);
  let min = 255, max = 0;
  for (let i = 0; i < gris.length; i++) {
    const v = (gris[i] = (d[i * 4] * 3 + d[i * 4 + 1] * 6 + d[i * 4 + 2]) / 10);
    if (v < min) min = v;
    if (v > max) max = v;
  }
  if (max - min < 60) return false;
  const seuil = (min + max) / 2;
  let noirs = 0;
  for (const v of gris) if (v < seuil) noirs++;
  if (noirs < gris.length * 0.3 || noirs > gris.length * 0.7) return false;
  // moyenne des changements de couleur, sur les lignes du milieu (les bords peuvent être du fond)
  const moyenne = (nb: number, long: number, px: (a: number, b: number) => number) => {
    let total = 0, lignes = 0;
    for (let a = Math.floor(nb * 0.2); a < nb * 0.8; a += 2, lignes++)
      for (let b = 1; b < long; b++) if (px(a, b) < seuil !== px(a, b - 1) < seuil) total++;
    return total / Math.max(1, lignes);
  };
  return moyenne(h, l, (y, x) => gris[y * l + x]) >= 7 && moyenne(l, h, (x, y) => gris[y * l + x]) >= 7;
}

/** Morceau uni (fond seul) : inutile de l'agrandir. Coordonnées en fraction de l'image. */
function uni(image: Pixels, x0: number, y0: number, x1: number, y1: number): boolean {
  let min = 255, max = 0;
  for (let y = Math.floor(y0 * image.hauteur); y < Math.min(image.hauteur, y1 * image.hauteur); y += 2)
    for (let x = Math.floor(x0 * image.largeur); x < Math.min(image.largeur, x1 * image.largeur); x += 2) {
      const i = (y * image.largeur + x) * 4;
      const l = (image.donnees[i] * 3 + image.donnees[i + 1] * 6 + image.donnees[i + 2]) / 10;
      if (l < min) min = l;
      if (l > max) max = l;
      if (max - min > 60) return false;
    }
  return true;
}

// un QR code de façade ne fait que 1 à 3 mm sur une page de BAT : la page est relue en
// 3 x 3 morceaux agrandis (avec recouvrement, pour ne pas couper un code en deux)
const MORCEAUX = 3;
const RECOUVREMENT = 3;
const COTE_PAGE = 4000;
// 45 pixels par mm sur un BAT A4 : à 34, un QR code de 1,3 mm dans une photo n'était pas vu (30/12/2026)
const COTE_MORCEAU = 4800;
/** sous cette taille, la page entière est déjà assez agrandie */
const PETITE_PAGE_MM = 130;

/**
 * Cherche les QR codes d'une page (ou d'une zone de page).
 * `rendre` donne les pixels d'une zone, `cote` = grand côté de l'image voulue. On lit la page
 * TELLE QU'ELLE S'IMPRIME, jamais les images du fichier : un ancien QR code peut être resté
 * caché sous le nouveau (vu sur une refabrication, 30/12/2026).
 */
export async function chercherQr(
  rendre: (zone: ZoneQr, cote: number) => Promise<Pixels>,
  decoder: Decodeur,
  pageMm: { largeur: number; hauteur: number },
  zone: ZoneQr = ENTIERE
): Promise<RechercheQr> {
  const lus: { contenu: string; zone: ZoneQr; cote: number }[] = [];
  const doutes: ZoneQr[] = [];
  const lire = async (z: ZoneQr, cote: number) => {
    const image = await rendre(z, cote);
    for (const c of await decoder(image)) {
      const place = versPage(boite(c.coins), image, z);
      if (c.contenu === null) { if (presqueCarre(place, pageMm)) doutes.push(place); continue; }
      if (lus.some((l) => l.contenu === c.contenu && memePlace(l.zone, place))) continue;
      // côté mesuré le long du bord : juste aussi pour un QR code tourné
      const p = c.coins.map((q) => ({
        x: (q.x / image.largeur) * (z.largeur / 100) * pageMm.largeur,
        y: (q.y / image.hauteur) * (z.hauteur / 100) * pageMm.hauteur,
      }));
      const cotes = p.map((a, i) => Math.hypot(a.x - p[(i + 1) % p.length].x, a.y - p[(i + 1) % p.length].y));
      lus.push({ contenu: c.contenu, zone: place, cote: cotes.reduce((t, v) => t + v, 0) / cotes.length });
    }
    return image;
  };

  const entiere = await lire(zone, COTE_PAGE);
  if (Math.max((zone.largeur / 100) * pageMm.largeur, (zone.hauteur / 100) * pageMm.hauteur) > PETITE_PAGE_MM) {
    for (let i = 0; i < MORCEAUX; i++) for (let j = 0; j < MORCEAUX; j++) {
      const x0 = Math.max(0, (i * 100) / MORCEAUX - RECOUVREMENT), x1 = Math.min(100, ((i + 1) * 100) / MORCEAUX + RECOUVREMENT);
      const y0 = Math.max(0, (j * 100) / MORCEAUX - RECOUVREMENT), y1 = Math.min(100, ((j + 1) * 100) / MORCEAUX + RECOUVREMENT);
      if (uni(entiere, x0 / 100, y0 / 100, x1 / 100, y1 / 100)) continue;
      await lire({
        gauche: zone.gauche + (x0 / 100) * zone.largeur, haut: zone.haut + (y0 / 100) * zone.hauteur,
        largeur: ((x1 - x0) / 100) * zone.largeur, hauteur: ((y1 - y0) / 100) * zone.hauteur,
      }, COTE_MORCEAU);
    }
  }

  // motif repéré, pas décodé : repris seul, à plusieurs agrandissements
  const illisibles: ZoneQr[] = [];
  const connu = (d: ZoneQr) => lus.some((l) => memePlace(l.zone, d)) || illisibles.some((i) => memePlace(i, d));
  for (const d of doutes.splice(0)) {
    if (connu(d) || illisibles.length >= 6) continue;
    const g = Math.max(0, d.gauche - d.largeur / 2), h = Math.max(0, d.haut - d.hauteur / 2);
    const gros: ZoneQr = { gauche: g, haut: h, largeur: Math.min(100 - g, d.largeur * 2), hauteur: Math.min(100 - h, d.hauteur * 2) };
    for (const cote of [160, 220, 300, 420, 600, 1000]) {
      await lire(gros, cote);
      if (lus.some((l) => memePlace(l.zone, d))) break;
    }
    if (!connu(d) && quadrille(await rendre(d, 240))) illisibles.push(d);
  }

  return {
    etat: illisibles.length ? "illisible" : lus.length ? "lu" : "aucun",
    ...(lus.length ? {
      codes: lus.map((l) => {
        const anomalie = anomalieContenu(l.contenu);
        return { contenu: l.contenu, ...(anomalie ? { anomalie } : {}), coteMm: r1(l.cote), zonePct: arrondie(l.zone) };
      }),
    } : {}),
    ...(illisibles.length ? { illisibles: illisibles.map(arrondie), note: "QR code repéré mais pas décodé : contenu INCONNU, à scanner au téléphone." } : {}),
    ...(!lus.length && !illisibles.length ? { note: "Aucun QR code décodé. Si tu en vois un à l'image, il est illisible (trop petit, dégradé, déformé) : contenu INCONNU, pas conforme." } : {}),
  };
}
