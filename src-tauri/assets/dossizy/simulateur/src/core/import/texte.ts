// ============================================================
// Texte + police → Dessin
// ============================================================
// Les contours des lettres sont lus dans le fichier de police lui-même
// (opentype.js), avec le crénage. Une pièce par lettre.
//
// ⚠ Le texte est composé ICI, lettre après lettre (glyphe + crénage). On ne passe
// plus par la composition d'opentype.js (`getPaths`, `getAdvanceWidth`) : elle
// applique les fonctions typographiques de la police et PLANTE sur celles
// qu'elle ne connaît pas (« lookupType: 6 … not yet supported ») — Roboto,
// Merriweather, Roboto Slab, Great Vibes, Black Ops One… Le clic sur ces polices
// restait sans effet, sans message (retour de Jordan du 12/11/2026).
import { parse } from 'opentype.js';
import { type Dessin, creerDessin } from '../dessin';
import { type Anneau, type Region, nettoyer } from '../geometrie/polygones';

type Police = ReturnType<typeof parse>;
const cache = new Map<string, Promise<Police>>();

export function chargerPolice(url: string): Promise<Police> {
  let p = cache.get(url);
  if (!p) {
    p = fetch(url)
      .then((r) => {
        if (!r.ok) throw new Error(`Police introuvable : ${url}`);
        return r.arrayBuffer();
      })
      .then((tampon) => parse(tampon));
    cache.set(url, p);
  }
  return p;
}

interface Commande {
  type: string;
  x?: number;
  y?: number;
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
}

const PAS = 14;

/** Commandes de tracé d'un glyphe → contours en points (y vers le haut) */
function versAnneaux(commandes: Commande[]): Anneau[] {
  const anneaux: Anneau[] = [];
  let courant: Anneau = [];
  let px = 0;
  let py = 0;
  const pousser = (x: number, y: number) => {
    courant.push({ x, y: -y });
    px = x;
    py = y;
  };
  for (const c of commandes) {
    if (c.type === 'M') {
      if (courant.length >= 3) anneaux.push(courant);
      courant = [];
      pousser(c.x!, c.y!);
    } else if (c.type === 'L') {
      pousser(c.x!, c.y!);
    } else if (c.type === 'Q') {
      const x0 = px;
      const y0 = py;
      for (let i = 1; i <= PAS; i++) {
        const t = i / PAS;
        const u = 1 - t;
        pousser(u * u * x0 + 2 * u * t * c.x1! + t * t * c.x!, u * u * y0 + 2 * u * t * c.y1! + t * t * c.y!);
      }
    } else if (c.type === 'C') {
      const x0 = px;
      const y0 = py;
      for (let i = 1; i <= PAS; i++) {
        const t = i / PAS;
        const u = 1 - t;
        pousser(
          u * u * u * x0 + 3 * u * u * t * c.x1! + 3 * u * t * t * c.x2! + t * t * t * c.x!,
          u * u * u * y0 + 3 * u * u * t * c.y1! + 3 * u * t * t * c.y2! + t * t * t * c.y!
        );
      }
    } else if (c.type === 'Z') {
      if (courant.length >= 3) anneaux.push(courant);
      courant = [];
    }
  }
  if (courant.length >= 3) anneaux.push(courant);
  return anneaux;
}

export interface OptionsTexte {
  couleur?: string;
  /** espacement supplémentaire entre lettres, en millièmes de cadratin */
  approche?: number;
  alignement?: 'gauche' | 'centre' | 'droite';
  interligne?: number;
}

export function texteVersDessin(police: Police, texte: string, options: OptionsTexte = {}): Dessin {
  const corps = 1000;
  const couleur = options.couleur ?? '#1d1d1b';
  const interligne = (options.interligne ?? 1.2) * corps;
  const approche = ((options.approche ?? 0) / 1000) * corps;
  const echelle = corps / police.unitsPerEm;
  // chaque ligne : ses glyphes et leur position, crénage compris
  const lignes = texte.split('\n').map((ligne) => {
    const glyphes: { glyphe: ReturnType<Police['charToGlyph']>; x: number }[] = [];
    let x = 0;
    let precedent: ReturnType<Police['charToGlyph']> | null = null;
    for (const caractere of Array.from(ligne)) {
      const glyphe = police.charToGlyph(caractere);
      if (precedent) {
        let crenage = 0;
        try {
          crenage = police.getKerningValue(precedent, glyphe) || 0;
        } catch {
          crenage = 0; // table de crénage illisible : on s'en passe
        }
        x += crenage * echelle;
      }
      glyphes.push({ glyphe, x });
      x += (glyphe.advanceWidth ?? 0) * echelle + approche;
      precedent = glyphe;
    }
    return { glyphes, largeur: Math.max(0, x - approche) };
  });
  const brut: { regions: Region[]; couleur: string }[] = [];
  const largeurMax = Math.max(...lignes.map((l) => l.largeur));
  lignes.forEach((ligne, n) => {
    const decal = options.alignement === 'gauche' ? 0 : options.alignement === 'droite' ? largeurMax - ligne.largeur : (largeurMax - ligne.largeur) / 2;
    for (const { glyphe, x } of ligne.glyphes) {
      const trace = glyphe.getPath(decal + x, n * interligne, corps);
      const regions = nettoyer(versAnneaux(trace.commands as Commande[]), 'nonzero');
      if (regions.length) brut.push({ regions, couleur });
    }
  });
  // « Hauteur de lettre » = hauteur des capitales
  const os2 = (police.tables as { os2?: { sCapHeight?: number } }).os2;
  let capitale = os2?.sCapHeight ? (os2.sCapHeight / police.unitsPerEm) * corps : 0;
  if (!capitale) {
    const h = police.getPath('H', 0, 0, corps).getBoundingBox();
    capitale = h.y2 - h.y1;
  }
  return creerDessin(texte.replace(/\n/g, ' '), brut, capitale, true);
}
