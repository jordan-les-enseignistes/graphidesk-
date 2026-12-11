// ============================================================
// Effacer une zone de la photo (ancienne enseigne, plaque, panneau)
// ============================================================
// Tout se passe dans le navigateur : ni serveur, ni modèle à télécharger.
// La zone masquée est remplie avec des morceaux du mur pris AUTOUR d'elle —
// jamais une couleur moyenne ni un flou : un mur a un grain (crépi, pierre,
// joints, bardage) et un éclairage en dégradé.
//
// LE MUR D'ABORD. Une enseigne est presque toujours bordée par autre chose que
// du mur (vitrine dessous, balcon ou corniche dessus). Ce qu'on veut retrouver
// à sa place, c'est le mur — pas le prolongement de ces objets. Avant tout
// remplissage, on reconnaît donc le mur dans une couronne autour de la zone
// (voir `reconnaitreMur`) : la matière qui passe derrière elle, ou à défaut la
// surface la plus calme. Ensuite :
//  - la matière n'est puisée QUE dans le mur ; un balcon, une vitrine, un ciel
//    ne sont jamais recopiés ;
//  - le long d'un objet, le remplissage s'arrête net (l'objet est masqué au
//    calcul : il n'impose rien à la zone) ;
//  - une ligne fine qui traverse la zone (rainure, joint) reste du mur et se
//    prolonge ;
//  - si le mur ne borde qu'une petite part de la zone, son dégradé d'éclairage
//    est interpolé d'un bord à l'autre et les motifs n'apportent que le grain ;
//  - s'il n'y a presque pas de mur autour : teinte interpolée + grain, jamais
//    de patchwork d'objets (remplissage de secours).
//
// Méthode : remplissage par correspondance de motifs, du grossier au fin
// (Criminisi 2004, Wexler 2007, « PatchMatch » de Barnes 2009).
//  1. On travaille dans un cadre autour de la zone, réduit par moitiés
//     successives jusqu'à ce que le trou ne fasse plus qu'une trentaine de pixels.
//  2. À l'échelle la plus réduite, le trou est rempli par motifs entiers, en
//     commençant là où une ligne arrive à son bord (joint, rainure, arête,
//     bord de bandeau) : elle est prolongée avant que le mur uni ne la recouvre.
//  3. À chaque échelle, chaque motif de 7 × 7 pixels qui touche le trou cherche
//     son meilleur sosie hors du trou, puis chaque pixel du trou prend la
//     moyenne de ce que proposent les motifs qui le couvrent ; on recommence,
//     puis on passe à l'échelle deux fois plus fine en gardant les sosies.
//  4. À la fin, chaque pixel est COPIÉ d'un seul sosie (le meilleur) : le
//     grain reste celui du mur, sans voile flou.
//  5. Raccord : les marches de teinte entre morceaux copiés d'endroits
//     différents, et avec le bord de la zone, sont étalées en pente douce
//     (collage de Poisson) ; puis le résultat est fondu dans la photo sur
//     quelques pixels autour du masque.
// Trois garde-fous dans le choix d'un sosie, sans lesquels le résultat déraille :
//  - le grain (force des variations locales) est comparé comme les couleurs :
//    sinon la recherche préfère les endroits lisses et rend un aplat ;
//  - à ressemblance égale, la matière la plus proche l'emporte ;
//  - ce qui ne ressemble à rien de ce qui touche la zone (ciel, fenêtre,
//    projecteur, autre enseigne) coûte cher : sinon un objet voisin est
//    recopié au milieu du mur.
//
// Limites : le mur caché n'est pas retrouvé, il est IMAGINÉ à partir de ce qui
// l'entoure. Les sosies sont de simples copies déplacées (ni tournées, ni
// agrandies) : sur un mur en forte perspective, ou si la zone cache un objet
// entier (fenêtre, porte), le résultat reste approximatif.

export interface OptionsEffacement {
  /** marge d'adoucissement autour du masque, en px */
  fondu?: number;
  /** plafond de calcul : grand côté de travail, en px */
  coteMax?: number;
}

/** Réglages internes (le banc d'essai peut les modifier pour comparer des variantes) */
export const REGLAGES = {
  /** poids du grain dans la comparaison des motifs (0 = couleurs seules) */
  poidsGrain: 50,
  /** sélectivité de la moyenne des propositions : plus petit = le meilleur motif domine */
  nettete: 0.5,
  /** nombre de passes par échelle, de la plus fine vers les plus réduites */
  passes: [2, 3, 4, 5],
  /** nombre de passes à l'échelle la plus réduite (là où la structure se décide) */
  passesDepart: 8,
  /** raccorder la teinte : fondre les marches entre morceaux copiés d'endroits différents, et avec le bord */
  coutures: true,
  /** saut (sur 255) au-delà duquel une marche est une vraie limite entre deux matières : on n'y touche pas */
  sautMax: 20,
  /** largeur visée du trou, en px, à l'échelle la plus réduite */
  trouDepart: 32,
  /** préférence pour la matière proche : l'écart d'un motif situé à une longueur de zone est grossi de 1 + ce poids */
  poidsDistance: 1,
  /** différence par pixel (sur 255) tenue pour du bruit : en dessous, deux motifs se valent et le plus proche l'emporte */
  bruit: 3,
  /** au premier remplissage, poids de ce qu'on devine du motif (estimation lisse) par rapport à ce qu'on en connaît */
  poidsDevine: 0.25,
  /** poids du surcoût des motifs étrangers au pourtour de la zone (0 = tout motif se vaut) : écarte ciel, fenêtres, objets */
  poidsEtranger: 1,
  /** un motif est « étranger » au-delà de ce multiple de l'écart ordinaire entre le mur voisin et le pourtour */
  seuilEtranger: 2,
  /** « le mur d'abord » : ne puiser la matière que dans le mur reconnu autour de la zone (false = tout ce qui entoure) */
  murDabord: true,
  /** écart de teinte toléré pour qu'un pixel soit du mur : au moins, au plus (sur 255) */
  toleranceMur: [14, 28] as [number, number],
  /** une seconde matière est gardée si elle occupe au moins cette part de deux côtés opposés de la zone */
  partTraversee: 0.3,
  /** une matière étrangère au mur est une LIGNE qui traverse si elle occupe au plus cette part de deux côtés opposés, face à face */
  largeurLigne: 0.25,
  /** si le mur occupe au moins cette part du pourtour de la zone, les objets qui la bordent ne sont pas masqués au calcul */
  partMurNet: 0.9,
  /** si le mur occupe moins que cette part du pourtour de la zone, son dégradé d'éclairage est imposé par interpolation */
  partMurSure: 0.5,
  /** en dessous de ce nombre de motifs de mur disponibles : remplissage de secours (teinte du mur + grain) */
  sourcesMin: 40,
  /** remplissage de secours : amplitude maximale du grain (sur 255) */
  grainSecours: 6,
  /** graine du hasard : même photo + même masque = même résultat */
  graine: 20261112,
};

/** Ce que le dernier calcul a fait (pour le banc d'essai) */
export const journal: {
  chantiers: {
    cadre: [number, number, number, number];
    pixels: number;
    epaisseur: number;
    facteur: number;
    echelles: number;
    coteTravail: [number, number];
    /** matières retenues comme mur : rouge, vert, bleu, tolérance, grain */
    matieres: number[][];
    /**
     * matières candidates de la couronne : rouge, vert, bleu, tolérance, grain, part de la couronne (%),
     * présence à gauche, à droite, en haut, en bas (%), part du cadre de travail (%), note (× 100)
     */
    candidates: number[][];
    /** lignes traversantes reconnues (rainure, joint, descente d'eau) et gardées comme faisant partie du mur */
    lignes: number;
    /** part de la couronne reconnue comme du mur */
    partMur: number;
    /** nombre de motifs de mur disponibles */
    sources: number;
    /** vrai si le remplissage de secours a servi (trop peu de mur autour) */
    secours: boolean;
    /** vrai si le dégradé d'éclairage a été imposé (mur sur moins de la moitié du pourtour) */
    degradeImpose: boolean;
  }[];
} = { chantiers: [] };

/** Images intermédiaires du dernier calcul, gardées seulement si `temoins.actif` (mise au point, banc d'essai) */
export const temoins: { actif: boolean; images: { nom: string; l: number; h: number; rvb: Uint8ClampedArray }[] } = { actif: false, images: [] };

function temoigner(nom: string, niv: Niveau): void {
  if (!temoins.actif) return;
  const rvb = new Uint8ClampedArray(niv.l * niv.h * 4);
  for (let i = 0; i < niv.l * niv.h; i++) {
    rvb[i * 4] = niv.img[i * C];
    rvb[i * 4 + 1] = niv.img[i * C + 1];
    rvb[i * 4 + 2] = niv.img[i * C + 2];
    rvb[i * 4 + 3] = 255;
  }
  temoins.images.push({ nom, l: niv.l, h: niv.h, rvb });
}

const FONDU_DEFAUT = 4;
const COTE_MAX_DEFAUT = 720;

const R = 3; // demi-côté d'un motif
const T = 2 * R + 1; // côté d'un motif : 7 px
const C = 5; // valeurs comparées par pixel : rouge, vert, bleu, grain horizontal, grain vertical
const TC = T * C;

// ---------- Fonctions publiques ----------

/**
 * Remplit la zone masquée d'une photo avec la matière qui l'entoure.
 * `masque` : même taille que `photo`, 1 = à effacer. Renvoie un NOUVEAU canvas de la taille de la photo.
 */
export function effacerZone(photo: HTMLCanvasElement, masque: Uint8Array, options: OptionsEffacement = {}): HTMLCanvasElement {
  const etapes = derouler(photo, masque, options);
  for (;;) {
    const e = etapes.next();
    if (e.done) return e.value;
  }
}

/**
 * Même calcul, par étapes : la page reste vivante pendant une grande zone.
 * `progression` reçoit l'avancement, de 0 à 1.
 */
export async function effacerZoneAsync(photo: HTMLCanvasElement, masque: Uint8Array, options: OptionsEffacement = {}, progression?: (part: number) => void): Promise<HTMLCanvasElement> {
  const etapes = derouler(photo, masque, options);
  let reprise = performance.now();
  for (;;) {
    const e = etapes.next();
    if (e.done) {
      progression?.(1);
      return e.value;
    }
    if (performance.now() - reprise > 24) {
      progression?.(e.value);
      await new Promise<void>((suite) => setTimeout(suite));
      reprise = performance.now();
    }
  }
}

/** Masque d'un polygone (points en pixels de la photo), dilaté de `marge` px */
export function masquePolygone(largeur: number, hauteur: number, points: { x: number; y: number }[], marge = 0): Uint8Array {
  const masque = new Uint8Array(largeur * hauteur);
  if (points.length < 3) return masque;
  const m = Math.max(0, marge);
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of points) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  x0 = Math.max(0, Math.floor(x0 - m - 1));
  y0 = Math.max(0, Math.floor(y0 - m - 1));
  x1 = Math.min(largeur, Math.ceil(x1 + m + 1));
  y1 = Math.min(hauteur, Math.ceil(y1 + m + 1));
  if (x1 <= x0 || y1 <= y0) return masque;
  // Le polygone est peint sur une petite toile (son cadre seulement) ; un trait
  // épais à bouts ronds par-dessus l'élargit de `marge` pixels dans tous les sens.
  const toile = document.createElement('canvas');
  toile.width = x1 - x0;
  toile.height = y1 - y0;
  const ctx = toile.getContext('2d', { willReadFrequently: true })!;
  ctx.translate(-x0, -y0);
  ctx.beginPath();
  points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.closePath();
  ctx.fillStyle = '#fff';
  ctx.fill();
  if (m > 0) {
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2 * m;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
  const px = ctx.getImageData(0, 0, toile.width, toile.height).data;
  for (let y = 0; y < toile.height; y++) {
    for (let x = 0; x < toile.width; x++) {
      if (px[(y * toile.width + x) * 4 + 3] >= 128) masque[(y0 + y) * largeur + x0 + x] = 1;
    }
  }
  return masque;
}

// ---------- Déroulé général ----------

/** Une zone à remplir (ou plusieurs zones voisines traitées ensemble) : son cadre dans la photo */
interface Chantier {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  aire: number;
  /** largeur de mur prise autour de la zone pour y chercher la matière */
  marge: number;
}

function* derouler(photo: HTMLCanvasElement, masque: Uint8Array, options: OptionsEffacement): Generator<number, HTMLCanvasElement, void> {
  const L = photo.width;
  const H = photo.height;
  if (masque.length !== L * H) throw new Error('Le masque doit avoir exactement la taille de la photo.');
  const fondu = Math.max(0, Math.round(options.fondu ?? FONDU_DEFAUT));
  const coteMax = Math.max(96, options.coteMax ?? COTE_MAX_DEFAUT);
  const sortie = document.createElement('canvas');
  sortie.width = L;
  sortie.height = H;
  const ctx = sortie.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(photo, 0, 0);
  journal.chantiers = [];
  const chantiers = decouper(masque, L, H, fondu);
  const total = chantiers.reduce((s, c) => s + c.aire, 0);
  const alea = hasard(REGLAGES.graine);
  let fait = 0;
  for (const c of chantiers) {
    const part = c.aire / total;
    for (const avance of remplir(ctx, masque, L, H, c, fondu, coteMax, alea)) yield fait + avance * part;
    fait += part;
  }
  return sortie;
}

function margeDe(c: Chantier): number {
  const petitCote = Math.min(c.x1 - c.x0, c.y1 - c.y0) + 1;
  return Math.round(Math.min(480, Math.max(48, 0.75 * Math.sqrt(c.aire), 1.5 * petitCote)));
}

/** Sépare le masque en zones d'un seul tenant, puis regroupe celles dont les cadres de travail se chevauchent. */
function decouper(masque: Uint8Array, L: number, H: number, fondu: number): Chantier[] {
  const vu = new Uint8Array(L * H);
  const pile: number[] = [];
  let liste: Chantier[] = [];
  for (let i = 0; i < masque.length; i++) {
    if (!masque[i] || vu[i]) continue;
    const c: Chantier = { x0: L, y0: H, x1: -1, y1: -1, aire: 0, marge: 0 };
    pile.push(i);
    vu[i] = 1;
    while (pile.length > 0) {
      const p = pile.pop()!;
      const x = p % L;
      const y = (p / L) | 0;
      c.aire++;
      if (x < c.x0) c.x0 = x;
      if (x > c.x1) c.x1 = x;
      if (y < c.y0) c.y0 = y;
      if (y > c.y1) c.y1 = y;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= H) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= L) continue;
          const q = yy * L + xx;
          if (masque[q] && !vu[q]) {
            vu[q] = 1;
            pile.push(q);
          }
        }
      }
    }
    c.marge = margeDe(c);
    liste.push(c);
  }
  // Deux zones proches se gêneraient (l'une servirait de matière à l'autre) : on les traite ensemble.
  for (let fusion = true; fusion; ) {
    fusion = false;
    for (let a = 0; a < liste.length && !fusion; a++) {
      for (let b = a + 1; b < liste.length && !fusion; b++) {
        const A = liste[a];
        const B = liste[b];
        const m = Math.max(A.marge, B.marge) + 2 * fondu + 2;
        if (A.x0 - m <= B.x1 && B.x0 - m <= A.x1 && A.y0 - m <= B.y1 && B.y0 - m <= A.y1) {
          const U: Chantier = { x0: Math.min(A.x0, B.x0), y0: Math.min(A.y0, B.y0), x1: Math.max(A.x1, B.x1), y1: Math.max(A.y1, B.y1), aire: A.aire + B.aire, marge: 0 };
          U.marge = Math.max(A.marge, B.marge);
          liste = liste.filter((_, i) => i !== a && i !== b);
          liste.push(U);
          fusion = true;
        }
      }
    }
  }
  return liste;
}

// ---------- Une échelle de travail ----------

interface Niveau {
  l: number;
  h: number;
  /** C valeurs par pixel : rouge, vert, bleu (0 à 255), grain horizontal, grain vertical (déjà pondérés) */
  img: Float32Array;
  /** 1 = pixel à remplir */
  trou: Uint8Array;
  /** 1 = pixel connu qui n'est PAS du mur (balcon, vitrine, ciel…) : jamais recopié */
  interdit: Uint8Array;
  /** les pixels à remplir */
  aRemplir: Int32Array;
  /** centres des motifs qui touchent le trou, dans l'ordre de lecture */
  cibles: Int32Array;
  /** 1 = centre d'un motif entièrement fait de mur, hors du trou (matière disponible) */
  estSource: Uint8Array;
  sources: Int32Array;
  /** pour chaque cible : centre de son sosie (−1 partout ailleurs) */
  corr: Int32Array;
  /** écart entre chaque cible et son sosie */
  ecart: Float32Array;
  /** surcoût des motifs rares (objets isolés), ajouté à l'écart ; absent = aucun */
  penalite: Float32Array | null;
  /** grossissement de l'écart avec la distance : poids ÷ (longueur de la zone)², voir `eloignement` */
  loin: number;
}

function creerNiveau(l: number, h: number, img: Float32Array, trou: Uint8Array, interdit: Uint8Array): Niveau {
  const n = l * h;
  // Un motif « touche » le trou (ou ce qui n'est pas du mur) si l'un de ses 49 pixels en fait partie :
  // trou élargi en carré. Bit 1 = trou, bit 2 = pas du mur.
  const enLigne = new Uint8Array(n);
  const touche = new Uint8Array(n);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < l; x++) {
      let t = 0;
      for (let k = Math.max(0, x - R); k <= Math.min(l - 1, x + R); k++) t |= trou[y * l + k] | (interdit[y * l + k] << 1);
      enLigne[y * l + x] = t;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < l; x++) {
      let t = 0;
      for (let k = Math.max(0, y - R); k <= Math.min(h - 1, y + R); k++) t |= enLigne[k * l + x];
      touche[y * l + x] = t;
    }
  }
  const estSource = new Uint8Array(n);
  const cibles: number[] = [];
  const sources: number[] = [];
  const aRemplir: number[] = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < l; x++) {
      const i = y * l + x;
      if (trou[i]) aRemplir.push(i);
      if (x < R || y < R || x >= l - R || y >= h - R) continue; // le motif doit tenir dans l'image
      if (touche[i] & 1) cibles.push(i);
      else if (touche[i] === 0) {
        estSource[i] = 1;
        sources.push(i);
      }
    }
  }
  return { l, h, img, trou, interdit, aRemplir: Int32Array.from(aRemplir), cibles: Int32Array.from(cibles), estSource, sources: Int32Array.from(sources), corr: new Int32Array(n).fill(-1), ecart: new Float32Array(n), penalite: null, loin: 0 };
}

/** Échelle deux fois plus petite. Un pixel réduit est « à remplir » dès que l'un de ses 4 pixels l'est. */
function moitie(niv: Niveau): Niveau {
  const { l, h, img, trou, interdit } = niv;
  const lc = (l + 1) >> 1;
  const hc = (h + 1) >> 1;
  const imgC = new Float32Array(lc * hc * C);
  const trouC = new Uint8Array(lc * hc);
  const interditC = new Uint8Array(lc * hc);
  for (let y = 0; y < hc; y++) {
    const ya = 2 * y;
    const yb = Math.min(h - 1, ya + 1);
    for (let x = 0; x < lc; x++) {
      const xa = 2 * x;
      const xb = Math.min(l - 1, xa + 1);
      const a = ya * l + xa;
      const b = ya * l + xb;
      const c = yb * l + xa;
      const d = yb * l + xb;
      const i = y * lc + x;
      if (trou[a] | trou[b] | trou[c] | trou[d]) {
        trouC[i] = 1;
        continue;
      }
      interditC[i] = interdit[a] | interdit[b] | interdit[c] | interdit[d];
      for (let k = 0; k < 3; k++) imgC[i * C + k] = (img[a * C + k] + img[b * C + k] + img[c * C + k] + img[d * C + k]) / 4;
      // le grain n'est pas moyenné (il s'effacerait) : on garde celui d'un des 4 pixels
      imgC[i * C + 3] = img[a * C + 3];
      imgC[i * C + 4] = img[a * C + 4];
    }
  }
  return creerNiveau(lc, hc, imgC, trouC, interditC);
}

// ---------- Le mur d'abord ----------
// Une enseigne est presque toujours bordée par autre chose que du mur : vitrine
// dessous, balcon ou corniche dessus. Ce qu'on veut retrouver à sa place, c'est
// LE MUR — pas le prolongement de ces objets. Avant tout remplissage on cherche
// donc, dans une couronne autour de la zone, la matière du mur ; tout le reste
// est écarté : jamais recopié, et remplacé (pour le calcul seulement) par la
// teinte du mur, de sorte que le remplissage s'arrête net contre l'objet.

/** Une matière : sa couleur moyenne (et sa luminosité), l'écart toléré, la force de son grain */
interface Matiere {
  r: number;
  v: number;
  b: number;
  norme: number;
  tolerance: number;
  grain: number;
}

function matiere(r: number, v: number, b: number): Matiere {
  return { r, v, b, norme: Math.hypot(r, v, b), tolerance: 0, grain: 0 };
}

/**
 * Écart de teinte entre une couleur et une matière : la teinte est comparée à
 * LUMINOSITÉ ÉGALE et compte une fois et demie (un mur ocre à l'ombre garde sa
 * teinte ocre ; une ferronnerie sombre ou une menuiserie verte, non) ; la
 * différence de luminosité ne compte que pour un cinquième (un mur à l'ombre
 * du balcon et le même mur au soleil sont une seule matière).
 */
function ecartTeinte(r: number, v: number, b: number, m: Matiere, poidsLuminosite = 0.2): number {
  const norme = Math.hypot(r, v, b);
  // une couleur presque noire n'a pas de teinte fiable : on ne lui en prête pas
  const k = m.norme / Math.max(20, norme);
  const dr = r * k - m.r;
  const dv = v * k - m.v;
  const db = b * k - m.b;
  const lum = poidsLuminosite * (norme - m.norme);
  return Math.sqrt(2.25 * (dr * dr + dv * dv + db * db) + lum * lum);
}

/** Table de sommes : la somme de `valeur` sur n'importe quel rectangle se lit ensuite en 4 accès (`sommeAutour`) */
function tableDeSommes(l: number, h: number, valeur: (i: number) => number): Float64Array {
  const L1 = l + 1;
  const t = new Float64Array(L1 * (h + 1));
  for (let y = 0; y < h; y++) {
    let ligne = 0;
    for (let x = 0; x < l; x++) {
      ligne += valeur(y * l + x);
      t[(y + 1) * L1 + x + 1] = t[y * L1 + x + 1] + ligne;
    }
  }
  return t;
}

/** Somme sur le carré de demi-côté `r` centré en (x, y), coupé aux bords de l'image */
function sommeAutour(t: Float64Array, l: number, h: number, x: number, y: number, r: number): number {
  const L1 = l + 1;
  const xa = Math.max(0, x - r);
  const xb = Math.min(l - 1, x + r) + 1;
  const ya = Math.max(0, y - r);
  const yb = Math.min(h - 1, y + r) + 1;
  return t[yb * L1 + xb] - t[ya * L1 + xb] - t[yb * L1 + xa] + t[ya * L1 + xa];
}

/**
 * Teinte du mur DANS la zone, tendue comme une membrane : chaque pixel prend la
 * moyenne de ses voisins, les pixels de mur du bord restant fixes. Le long d'un
 * objet (balcon, vitrine) rien n'est imposé : la teinte y arrive librement et
 * s'arrête net. Part de l'estimation de `teinteDuMur`, dont elle efface les
 * marches. Résultat dans `teinte` (rouge, vert, bleu).
 */
function tendreTeinte(teinte: Float32Array, doux: Float32Array, trou: Uint8Array, interdit: Uint8Array, aRemplir: Int32Array, l: number, h: number, epaisseur: number): void {
  const n = aRemplir.length;
  // voisins de chaque pixel de la zone : ≥ 0 = autre pixel de la zone, −2 − i = pixel de mur fixe, −1 = rien (objet, bord de photo)
  const voisins = new Int32Array(n * 4).fill(-1);
  const DX = [1, -1, 0, 0];
  const DY = [0, 0, 1, -1];
  for (let i = 0; i < n; i++) {
    const p = aRemplir[i];
    const px = p % l;
    const py = (p / l) | 0;
    for (let d = 0; d < 4; d++) {
      const x = px + DX[d];
      const y = py + DY[d];
      if (x < 0 || y < 0 || x >= l || y >= h) continue;
      const q = y * l + x;
      if (trou[q]) voisins[i * 4 + d] = q;
      else if (!interdit[q]) voisins[i * 4 + d] = -2 - q;
    }
  }
  const elan = 2 / (1 + Math.sin(Math.PI / (epaisseur + 2)));
  const passes = Math.round(Math.max(40, Math.min(240, 3 * epaisseur, 6e7 / (12 * n))));
  for (let passe = 0; passe < passes; passe++) {
    for (let k = 0; k < n; k++) {
      const i = passe % 2 === 0 ? k : n - 1 - k;
      const p = aRemplir[i] * C;
      for (let c = 0; c < 3; c++) {
        let somme = 0;
        let nb = 0;
        for (let d = 0; d < 4; d++) {
          const v = voisins[i * 4 + d];
          if (v === -1) continue;
          somme += v >= 0 ? teinte[v * C + c] : doux[(-2 - v) * 3 + c];
          nb++;
        }
        if (nb > 0) teinte[p + c] += elan * (somme / nb - teinte[p + c]);
      }
    }
  }
}

interface Mur {
  /** 1 = pixel connu qui n'est pas du mur */
  interdit: Uint8Array;
  /** les matières retenues : le mur, et ce qui traverse la zone de part en part */
  matieres: Matiere[];
  /** couleur de chaque pixel connu, moyennée sur un motif (3 valeurs par pixel) */
  doux: Float32Array;
  /** part de la couronne reconnue comme du mur */
  part: number;
  /** les matières candidates, pour le journal (voir `journal.chantiers[].candidates`) */
  releve: number[][];
  /** nombre de lignes traversantes reconnues (rainure, joint, descente d'eau) */
  lignes: number;
}

/**
 * Reconnaît le mur autour de la zone.
 * 1. Chaque pixel est jugé sur sa couleur moyennée à la taille d'un motif : un
 *    joint, une rainure ou une nervure font partie de leur mur.
 * 2. Dans la couronne, on relève les matières les plus répandues (couleurs voisines).
 * 3. Le mur est celle qui borde le plus la zone si elle passe derrière elle
 *    (présente sur deux côtés opposés) ; sinon la plus calme (voir plus bas).
 * 4. Une autre matière n'est gardée que si elle est aussi calme que le mur et
 *    qu'elle traverse la zone (pilastre, bandeau) ou a la même teinte sous un
 *    autre éclairage (le même mur à l'ombre).
 */
function reconnaitreMur(img: Float32Array, trou: Uint8Array, l: number, h: number, couronne: number): Mur {
  const n = l * h;
  // 1. couleur moyennée sur un motif, d'après les seuls pixels connus
  const connus = tableDeSommes(l, h, (i) => 1 - trou[i]);
  const doux = new Float32Array(n * 3);
  for (let c = 0; c < 3; c++) {
    const t = tableDeSommes(l, h, (i) => (trou[i] ? 0 : img[i * C + c]));
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < l; x++) {
        const k = sommeAutour(connus, l, h, x, y, R);
        if (k > 0) doux[(y * l + x) * 3 + c] = sommeAutour(t, l, h, x, y, R) / k;
      }
    }
  }
  // 2. la couronne, et de quel côté de la zone se trouve chacun de ses pixels (−1 : dans un coin)
  const loin = distances(trou, l, h);
  let x0 = l;
  let y0 = h;
  let x1 = -1;
  let y1 = -1;
  for (let i = 0; i < n; i++) {
    if (!trou[i]) continue;
    const x = i % l;
    const y = (i / l) | 0;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  let autour: number[] = [];
  for (let i = 0; i < n; i++) if (!trou[i] && loin[i] <= 3 * couronne) autour.push(i);
  const pas = Math.ceil(autour.length / 6000);
  if (pas > 1) autour = autour.filter((_, k) => k % pas === 0);
  const ns = autour.length;
  const cote = new Int8Array(ns);
  const parCote = [0, 0, 0, 0];
  for (let k = 0; k < ns; k++) {
    const x = autour[k] % l;
    const y = (autour[k] / l) | 0;
    const dedansX = x >= x0 && x <= x1;
    const dedansY = y >= y0 && y <= y1;
    cote[k] = dedansY && x < x0 ? 0 : dedansY && x > x1 ? 1 : dedansX && y < y0 ? 2 : dedansX && y > y1 ? 3 : -1;
    if (cote[k] >= 0) parCote[cote[k]]++;
  }
  // 3. les matières les plus répandues de la couronne, de la plus fréquente à la moins fréquente
  const candidates: { m: Matiere; total: number; cotes: number[] }[] = [];
  const libre = new Uint8Array(ns).fill(1);
  let restent = ns;
  for (let essai = 0; essai < 6 && restent > 0.04 * ns; essai++) {
    // point de départ : la case de couleur la plus peuplée parmi ce qui n'est pas encore rangé
    const cases = new Int32Array(4096);
    let pleine = 0;
    for (let k = 0; k < ns; k++) {
      if (!libre[k]) continue;
      const p = autour[k] * 3;
      const cle = ((doux[p] >> 4) << 8) | ((doux[p + 1] >> 4) << 4) | (doux[p + 2] >> 4);
      if (++cases[cle] > cases[pleine]) pleine = cle;
    }
    let m = matiere(((pleine >> 8) << 4) + 8, (((pleine >> 4) & 15) << 4) + 8, ((pleine & 15) << 4) + 8);
    // la couleur se recentre sur ses voisines, plusieurs fois de suite
    let etalement = 0;
    for (let tour = 0; tour < 5; tour++) {
      let sr = 0;
      let sv = 0;
      let sb = 0;
      let s2 = 0;
      let nb = 0;
      for (let k = 0; k < ns; k++) {
        if (!libre[k]) continue; // sinon elle retomberait sur une matière déjà relevée
        const p = autour[k] * 3;
        const e = ecartTeinte(doux[p], doux[p + 1], doux[p + 2], m);
        if (e > 20) continue;
        sr += doux[p];
        sv += doux[p + 1];
        sb += doux[p + 2];
        s2 += e * e;
        nb++;
      }
      if (nb === 0) break;
      m = matiere(sr / nb, sv / nb, sb / nb);
      etalement = Math.sqrt(s2 / nb);
    }
    // tolérance : trois fois l'étalement de la matière (un mur uni est strict, une brique à joints plus large)
    m.tolerance = Math.min(REGLAGES.toleranceMur[1], Math.max(REGLAGES.toleranceMur[0], 3 * etalement));
    const c = { m, total: 0, cotes: [0, 0, 0, 0] };
    const grains: number[] = [];
    for (let k = 0; k < ns; k++) {
      const p = autour[k] * 3;
      if (ecartTeinte(doux[p], doux[p + 1], doux[p + 2], m) > m.tolerance) continue;
      c.total++;
      grains.push(img[autour[k] * C + 3] + img[autour[k] * C + 4]);
      if (cote[k] >= 0) c.cotes[cote[k]]++;
      if (libre[k]) {
        libre[k] = 0;
        restent--;
      }
    }
    if (c.total === 0) break;
    m.grain = grains.sort((a, b) => a - b)[grains.length >> 1];
    candidates.push(c);
  }
  // 4. le mur. Chaque matière reçoit une note d'étendue : sa présence sur chacun des 4 côtés de la zone
  //    (comptée jusqu'à la moitié du côté) et sa part de la couronne.
  //    - Si la mieux notée se retrouve sur deux côtés OPPOSÉS (elle passe derrière l'enseigne), c'est
  //      le mur : une brique à joints très chargée reste le mur, même bordée de cadres de fenêtre lisses.
  //    - Sinon l'enseigne est cernée par un fouillis (ombres, ferronnerie, vitrine) : le mur est alors
  //      la surface la plus CALME, même visible d'un seul côté — la note est multipliée jusqu'à 4
  //      pour une matière 8 fois plus calme que la mieux notée.
  const presence = (c: { cotes: number[] }, k: number): number => (parCote[k] >= 12 ? c.cotes[k] / parCote[k] : 0);
  let principal = -1;
  let meilleure = -1;
  const releve: number[][] = [];
  const notes: number[] = [];
  candidates.forEach((c) => {
    // part de tout le cadre de travail (un pixel sur 9) faite de cette matière
    let vus = 0;
    let pareils = 0;
    for (let y = 1; y < h; y += 3) {
      for (let x = 1; x < l; x += 3) {
        const p = y * l + x;
        if (trou[p]) continue;
        vus++;
        if (ecartTeinte(doux[p * 3], doux[p * 3 + 1], doux[p * 3 + 2], c.m) <= c.m.tolerance) pareils++;
      }
    }
    const etendue = Math.min(0.5, presence(c, 0)) + Math.min(0.5, presence(c, 1)) + Math.min(0.5, presence(c, 2)) + Math.min(0.5, presence(c, 3)) + (0.5 * c.total) / ns;
    const note = etendue;
    releve.push([c.m.r, c.m.v, c.m.b, c.m.tolerance, c.m.grain, (100 * c.total) / ns, 100 * presence(c, 0), 100 * presence(c, 1), 100 * presence(c, 2), 100 * presence(c, 3), (100 * pareils) / Math.max(1, vus), 100 * note].map(Math.round));
    notes.push(note);
    if (note > meilleure) meilleure = note;
  });
  const opposes = (c: { cotes: number[] }): number => Math.max(Math.min(presence(c, 0), presence(c, 1)), Math.min(presence(c, 2), presence(c, 3)));
  const premiere = notes.indexOf(meilleure);
  principal = premiere;
  if (premiere >= 0 && opposes(candidates[premiere]) < 0.6) {
    let record = 0;
    candidates.forEach((c, i) => {
      const calme = Math.min(3, Math.max(0, Math.log2((candidates[premiere].m.grain + 1) / (c.m.grain + 1))));
      if (notes[i] * (1 + calme) > record) {
        record = notes[i] * (1 + calme);
        principal = i;
      }
    });
  }
  // Matières associées au mur, à condition d'être à peu près aussi calmes que lui :
  //  - celle qui se retrouve sur deux côtés opposés (pilastre, bandeau, descente d'eau passant derrière) ;
  //  - celle qui a la même teinte sous un autre éclairage (le même mur, à l'ombre ou au soleil),
  //    si le mur est coloré.
  const associee = (c: { m: Matiere; cotes: number[] }): boolean => {
    const mur = candidates[principal].m;
    if (c.m.grain > 2 * mur.grain + 20) return false;
    // un mur gris n'a pas de teinte propre : noir, gris et blanc auraient tous « la même »
    const colore = 1 - Math.min(mur.r, mur.v, mur.b) / Math.max(1, mur.r, mur.v, mur.b) >= 0.25;
    return opposes(c) >= REGLAGES.partTraversee || (colore && ecartTeinte(c.m.r, c.m.v, c.m.b, mur, 0) <= REGLAGES.toleranceMur[1]);
  };
  const matieres = candidates.filter((c, i) => i === principal || (principal >= 0 && associee(c))).map((c) => c.m);
  // 5. tout pixel connu dont la couleur moyennée n'est d'aucune de ces matières n'est pas du mur
  const estMur = (p: number): boolean => {
    for (const m of matieres) if (ecartTeinte(doux[p * 3], doux[p * 3 + 1], doux[p * 3 + 2], m) <= m.tolerance) return true;
    return false;
  };
  const interdit = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (!trou[i] && !estMur(i)) interdit[i] = 1;
  // 6. Les lignes qui traversent. Une rainure, un joint, une descente d'eau ne sont pas de la couleur
  //    du mur, mais ils en font partie : on les reconnaît à ce qu'ils arrivent sur deux côtés opposés
  //    de la zone, en face l'un de l'autre, sur une faible largeur. Les pixels de cette matière situés
  //    dans la bande ainsi repérée redeviennent du mur (et seront donc prolongés à travers la zone).
  let lignes = 0;
  const PAS = 3;
  candidates.forEach((c, i) => {
    if (i === principal || matieres.includes(c.m)) return;
    const estDeLaMatiere = (p: number): boolean => ecartTeinte(doux[p * 3], doux[p * 3 + 1], doux[p * 3 + 2], c.m) <= c.m.tolerance;
    for (let axe = 0; axe < 2; axe++) {
      // axe 0 : la ligne va de gauche à droite (repérée par sa hauteur y) ; axe 1 : de haut en bas (repérée par x)
      const coteA = axe === 0 ? 0 : 2;
      const pa = presence(c, coteA);
      const pb = presence(c, coteA + 1);
      if (pa <= 0 || pb <= 0 || pa > REGLAGES.largeurLigne || pb > REGLAGES.largeurLigne) continue;
      const taille = axe === 0 ? h : l;
      const a = new Int32Array(Math.ceil(taille / PAS));
      const b = new Int32Array(Math.ceil(taille / PAS));
      for (let k = 0; k < ns; k++) {
        if ((cote[k] !== coteA && cote[k] !== coteA + 1) || !estDeLaMatiere(autour[k])) continue;
        const ou = axe === 0 ? (autour[k] / l) | 0 : autour[k] % l;
        (cote[k] === coteA ? a : b)[(ou / PAS) | 0]++;
      }
      // une ligne penchée par la perspective n'arrive pas à la même hauteur des deux côtés : tolérance de 10 % de la zone
      const jeu = Math.max(1, Math.round((0.1 * (axe === 0 ? x1 - x0 + 1 : y1 - y0 + 1)) / PAS));
      const bande = new Uint8Array(taille);
      let trouvee = false;
      for (let u = 0; u < a.length; u++) {
        if (a[u] < 2) continue;
        let w = -1;
        for (let d = 0; d <= jeu && w < 0; d++) {
          if (u - d >= 0 && b[u - d] >= 2) w = u - d;
          else if (u + d < b.length && b[u + d] >= 2) w = u + d;
        }
        if (w < 0) continue;
        trouvee = true;
        for (let k = (Math.min(u, w) - 1) * PAS; k < (Math.max(u, w) + 2) * PAS; k++) if (k >= 0 && k < taille) bande[k] = 1;
      }
      if (!trouvee) continue;
      lignes++;
      for (let p = 0; p < n; p++) if (interdit[p] && bande[axe === 0 ? (p / l) | 0 : p % l] && estDeLaMatiere(p)) interdit[p] = 0;
    }
  });
  let murs = 0;
  for (let k = 0; k < ns; k++) murs += 1 - interdit[autour[k]];
  // 7. Si le mur entoure presque toute la zone, il n'y a pas d'objet à ne pas prolonger : on n'écarte
  //    plus que les matières franchement étrangères (deux fois la tolérance). Le même mur un peu plus
  //    sombre près d'une fenêtre, une descente d'eau de sa couleur restent de la matière disponible.
  if (ns > 0 && murs / ns >= REGLAGES.partMurNet) {
    for (let p = 0; p < n; p++) {
      if (!interdit[p]) continue;
      for (const m of matieres) {
        if (ecartTeinte(doux[p * 3], doux[p * 3 + 1], doux[p * 3 + 2], m) <= 2 * m.tolerance) {
          interdit[p] = 0;
          break;
        }
      }
    }
  }
  if (temoins.actif) {
    // témoin : le mur en clair, ce qui est écarté en rose, la zone en noir
    const rvb = new Uint8ClampedArray(n * 4);
    for (let i = 0; i < n; i++) {
      const k = interdit[i] ? 0.35 : 1;
      rvb[i * 4] = trou[i] ? 0 : img[i * C] * k + (interdit[i] ? 165 : 0);
      rvb[i * 4 + 1] = trou[i] ? 0 : img[i * C + 1] * k;
      rvb[i * 4 + 2] = trou[i] ? 0 : img[i * C + 2] * k + (interdit[i] ? 120 : 0);
      rvb[i * 4 + 3] = 255;
    }
    temoins.images.push({ nom: `mur reconnu (${matieres.length} matière(s), ${lignes} ligne(s))`, l, h, rvb });
  }
  return { interdit, matieres, doux, part: ns > 0 ? murs / ns : 0, releve, lignes };
}

/**
 * Teinte du mur là où il n'y en a pas (derrière un objet, ou dans la zone) :
 * moyenne des pixels de mur alentour, les plus proches comptant le plus
 * (carrés de plus en plus grands, pesés en 1 / côté⁴). Elle suit le dégradé
 * d'éclairage du mur d'un bord à l'autre. Calculée seulement là où `ou` vaut 1.
 */
function teinteDuMur(img: Float32Array, trou: Uint8Array, interdit: Uint8Array, l: number, h: number, ou: Uint8Array): Float32Array {
  const n = l * h;
  const estMur = (i: number): number => 1 - (trou[i] | interdit[i]);
  const compte = tableDeSommes(l, h, estMur);
  const tables: Float64Array[] = [];
  for (let c = 0; c < C; c++) tables.push(tableDeSommes(l, h, (i) => (estMur(i) ? img[i * C + c] : 0)));
  const rayons = [4, 16, 64, 256].filter((r, k) => k === 0 || r < 2 * Math.max(l, h));
  const total = compte[compte.length - 1];
  const teinte = new Float32Array(n * C);
  const somme = new Float64Array(C);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < l; x++) {
      const i = y * l + x;
      if (!ou[i]) continue;
      let poids = 0;
      somme.fill(0);
      for (const r of rayons) {
        const k = sommeAutour(compte, l, h, x, y, r);
        if (k === 0) continue;
        const a = 1 / (r * r * r * r);
        poids += a * k;
        for (let c = 0; c < C; c++) somme[c] += a * sommeAutour(tables[c], l, h, x, y, r);
      }
      if (poids > 0) for (let c = 0; c < C; c++) teinte[i * C + c] = somme[c] / poids;
      else if (total > 0) for (let c = 0; c < C; c++) teinte[i * C + c] = tables[c][tables[c].length - 1] / total;
    }
  }
  return teinte;
}

/**
 * Grain : force moyenne des variations de luminosité autour de chaque pixel
 * (horizontales et verticales), mesurée hors du trou seulement.
 */
function mesurerGrain(img: Float32Array, trou: Uint8Array, l: number, h: number, demi: number, poids: number): void {
  const n = l * h;
  const lum = new Float32Array(n);
  for (let i = 0; i < n; i++) lum[i] = 0.299 * img[i * C] + 0.587 * img[i * C + 1] + 0.114 * img[i * C + 2];
  // tables de sommes : variations horizontales, verticales, et nombre de mesures valables
  const L1 = l + 1;
  const sx = new Float64Array(L1 * (h + 1));
  const nx = new Float64Array(L1 * (h + 1));
  const sy = new Float64Array(L1 * (h + 1));
  const ny = new Float64Array(L1 * (h + 1));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < l; x++) {
      const i = y * l + x;
      let gx = 0;
      let vx = 0;
      let gy = 0;
      let vy = 0;
      if (!trou[i]) {
        if (x + 1 < l && !trou[i + 1]) {
          gx = Math.abs(lum[i + 1] - lum[i]);
          vx = 1;
        }
        if (y + 1 < h && !trou[i + l]) {
          gy = Math.abs(lum[i + l] - lum[i]);
          vy = 1;
        }
      }
      const j = (y + 1) * L1 + x + 1;
      sx[j] = gx + sx[j - 1] + sx[j - L1] - sx[j - L1 - 1];
      nx[j] = vx + nx[j - 1] + nx[j - L1] - nx[j - L1 - 1];
      sy[j] = gy + sy[j - 1] + sy[j - L1] - sy[j - L1 - 1];
      ny[j] = vy + ny[j - 1] + ny[j - L1] - ny[j - L1 - 1];
    }
  }
  const rac = Math.sqrt(poids);
  for (let y = 0; y < h; y++) {
    const ya = Math.max(0, y - demi);
    const yb = Math.min(h - 1, y + demi) + 1;
    for (let x = 0; x < l; x++) {
      const i = y * l + x;
      if (trou[i]) continue;
      const xa = Math.max(0, x - demi);
      const xb = Math.min(l - 1, x + demi) + 1;
      const a = ya * L1 + xa;
      const b = ya * L1 + xb;
      const c = yb * L1 + xa;
      const d = yb * L1 + xb;
      const cx = nx[d] - nx[b] - nx[c] + nx[a];
      const cy = ny[d] - ny[b] - ny[c] + ny[a];
      img[i * C + 3] = cx > 0 ? (rac * (sx[d] - sx[b] - sx[c] + sx[a])) / cx : 0;
      img[i * C + 4] = cy > 0 ? (rac * (sy[d] - sy[b] - sy[c] + sy[a])) / cy : 0;
    }
  }
}

// ---------- Correspondance de motifs ----------

/** Écart entre le motif centré en `p` et celui centré en `s` ; on abandonne dès que `plafond` est dépassé. */
function ecartMotif(img: Float32Array, l: number, p: number, s: number, plafond: number): number {
  let ip = (p - R * l - R) * C;
  let is = (s - R * l - R) * C;
  const saut = (l - T) * C;
  let somme = 0;
  for (let y = 0; y < T; y++) {
    for (let k = 0; k < TC; k++) {
      const d = img[ip++] - img[is++];
      somme += d * d;
    }
    if (somme >= plafond) return somme;
    ip += saut;
    is += saut;
  }
  return somme;
}

/**
 * À ressemblance égale, la matière se prend au plus près (même éclairage, même
 * échelle, même mur) : l'écart d'un motif est grossi selon sa distance à
 * l'endroit à remplir. Un morceau lointain (ciel, fenêtre, autre façade) doit
 * ressembler nettement mieux pour être retenu.
 */
function eloignement(l: number, p: number, s: number, k: number): number {
  const dx = (s % l) - (p % l);
  const dy = ((s / l) | 0) - ((p / l) | 0);
  return 1 + k * (dx * dx + dy * dy);
}

/**
 * Écart en dessous duquel deux motifs sont tenus pour pareils (quelques niveaux
 * par pixel : le bruit de la photo). Ajouté à tout écart avant de le grossir
 * par l'éloignement : entre deux motifs qui conviennent aussi bien l'un que
 * l'autre, c'est alors le plus proche qui l'emporte, pas le hasard.
 */
function ecartNeutre(): number {
  return T * T * 3 * REGLAGES.bruit ** 2;
}

/**
 * Surcoût des motifs étrangers. Le mur caché ressemble à ce qui TOUCHE la zone
 * (le mur, et les lignes qui arrivent à son bord) ; il ne ressemble ni au ciel,
 * ni à une fenêtre voisine, ni à un projecteur. On mesure donc, pour chaque
 * motif disponible, son écart avec le plus ressemblant des motifs du pourtour
 * immédiat du trou ; ce qui dépasse nettement l'écart ordinaire du mur voisin
 * devient un surcoût. Les motifs du pourtour eux-mêmes ne coûtent rien.
 */
function penaliserEtrangers(niv: Niveau, epaisseur: number, alea: () => number): void {
  const { l, h, img, trou, sources } = niv;
  const n = sources.length;
  const loinDuTrou = distances(trou, l, h);
  // le pourtour : motifs dont le centre est au plus près du trou (2 px de large)
  const estPourtour = new Uint8Array(l * h);
  const pourtour: number[] = [];
  for (let i = 0; i < n; i++) {
    const s = sources[i];
    if (loinDuTrou[s] <= 3 * (R + 3)) {
      estPourtour[s] = 1;
      pourtour.push(s);
    }
  }
  if (pourtour.length === 0) return;
  const pas = Math.max(1, Math.floor(pourtour.length / 96));
  const ecartAuPourtour = new Float32Array(l * h);
  for (let i = 0; i < n; i++) {
    const s = sources[i];
    if (estPourtour[s]) continue;
    // tour d'horizon régulier du pourtour, puis affinage autour du meilleur
    let meilleur = -1;
    let dMin = Infinity;
    for (let k = (alea() * pas) | 0; k < pourtour.length; k += pas) {
      const d = ecartMotif(img, l, s, pourtour[k], dMin);
      if (d < dMin) {
        dMin = d;
        meilleur = pourtour[k];
      }
    }
    const bx = meilleur % l;
    const by = (meilleur / l) | 0;
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const x = bx + dx;
        const y = by + dy;
        if (x < 0 || y < 0 || x >= l || y >= h || !estPourtour[y * l + x]) continue;
        const d = ecartMotif(img, l, s, y * l + x, dMin);
        if (d < dMin) dMin = d;
      }
    }
    ecartAuPourtour[s] = dMin;
  }
  // écart ordinaire : la médiane des motifs proches du trou (le mur qui entoure la zone)
  const portee = 3 * (R + 1 + Math.max(6, epaisseur / 2));
  let proches: number[] = [];
  for (let i = 0; i < n; i++) if (!estPourtour[sources[i]] && loinDuTrou[sources[i]] <= portee) proches.push(ecartAuPourtour[sources[i]]);
  if (proches.length < 20) proches = Array.from(sources, (s) => ecartAuPourtour[s]);
  proches.sort((a, b) => a - b);
  const ordinaire = Math.max(ecartNeutre(), proches[proches.length >> 1]);
  const penalite = new Float32Array(l * h);
  for (let i = 0; i < n; i++) {
    const s = sources[i];
    penalite[s] = REGLAGES.poidsEtranger * Math.max(0, ecartAuPourtour[s] - REGLAGES.seuilEtranger * ordinaire);
  }
  niv.penalite = penalite;
}

/**
 * Estimation lisse du trou : chaque pixel prend la moyenne de ses voisins, de
 * proche en proche depuis le bord, puis l'ensemble est adouci. Ce n'est PAS le
 * remplissage (ce serait un aplat flou) : seulement ce qu'on peut deviner de
 * plus prudent — « le mur continue » — pour départager les candidats.
 */
function deviner(niv: Niveau): void {
  const { l, h, img, trou, aRemplir } = niv;
  const reste = Uint8Array.from(trou);
  const somme = new Float64Array(C);
  for (let aFaire = aRemplir.length; aFaire > 0; ) {
    const couche: number[] = [];
    for (let i = 0; i < aRemplir.length; i++) {
      const p = aRemplir[i];
      if (!reste[p]) continue;
      const px = p % l;
      const py = (p / l) | 0;
      let nb = 0;
      somme.fill(0);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const x = px + dx;
          const y = py + dy;
          if (x < 0 || y < 0 || x >= l || y >= h || reste[y * l + x]) continue;
          for (let c = 0; c < C; c++) somme[c] += img[(y * l + x) * C + c];
          nb++;
        }
      }
      if (nb === 0) continue;
      for (let c = 0; c < C; c++) img[p * C + c] = somme[c] / nb;
      couche.push(p);
    }
    if (couche.length === 0) break;
    for (const p of couche) reste[p] = 0;
    aFaire -= couche.length;
  }
  for (let passe = 0; passe < 40; passe++) {
    for (let k = 0; k < aRemplir.length; k++) {
      const p = aRemplir[passe % 2 === 0 ? k : aRemplir.length - 1 - k];
      const px = p % l;
      const py = (p / l) | 0;
      let nb = 0;
      somme.fill(0);
      if (px > 0) {
        for (let c = 0; c < C; c++) somme[c] += img[(p - 1) * C + c];
        nb++;
      }
      if (px < l - 1) {
        for (let c = 0; c < C; c++) somme[c] += img[(p + 1) * C + c];
        nb++;
      }
      if (py > 0) {
        for (let c = 0; c < C; c++) somme[c] += img[(p - l) * C + c];
        nb++;
      }
      if (py < h - 1) {
        for (let c = 0; c < C; c++) somme[c] += img[(p + l) * C + c];
        nb++;
      }
      for (let c = 0; c < C; c++) img[p * C + c] = somme[c] / nb;
    }
  }
}

/**
 * Premier remplissage, à l'échelle la plus réduite, « les lignes d'abord »
 * (Criminisi 2004) : on remplit toujours en premier l'endroit du bord où une
 * ligne nette arrive de face (joint, rainure, arête, bord de bandeau), par
 * motifs entiers. Une ligne est ainsi prolongée d'un bout à l'autre de la zone
 * avant que le mur uni ne la recouvre. (Avancer couche par couche depuis le
 * bord, plus simple, a été essayé : les lignes se perdaient et des objets
 * voisins étaient recopiés au milieu de la zone.)
 */
function amorcer(niv: Niveau, alea: () => number): void {
  const { l, h, img, trou, aRemplir, cibles, sources, estSource, corr, ecart, penalite, loin } = niv;
  const n = l * h;
  const neutre = ecartNeutre();
  deviner(niv);
  const reste = Uint8Array.from(trou);
  const confiance = new Float32Array(n);
  const lum = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    confiance[i] = trou[i] ? 0 : 1;
    lum[i] = 0.299 * img[i * C] + 0.587 * img[i * C + 1] + 0.114 * img[i * C + 2];
  }
  const priorite = new Float32Array(n).fill(-1); // −1 : pas sur le bord du trou restant
  const assurance = new Float32Array(n); // part de connu autour de chaque pixel du bord
  const provenance = new Int32Array(n).fill(-1); // d'où vient chaque pixel rempli
  const evaluer = (p: number): void => {
    priorite[p] = -1;
    if (!reste[p]) return;
    const px = p % l;
    const py = (p / l) | 0;
    if (!((px > 0 && !reste[p - 1]) || (px < l - 1 && !reste[p + 1]) || (py > 0 && !reste[p - l]) || (py < h - 1 && !reste[p + l]))) return;
    // part de connu dans le motif, et plus forte variation de luminosité parmi ses pixels connus
    let connu = 0;
    let gMax = 0;
    let gx = 0;
    let gy = 0;
    for (let dy = -R; dy <= R; dy++) {
      const y = py + dy;
      if (y < 0 || y >= h) continue;
      for (let dx = -R; dx <= R; dx++) {
        const x = px + dx;
        if (x < 0 || x >= l) continue;
        const q = y * l + x;
        if (reste[q]) continue;
        connu += confiance[q];
        if (x === 0 || y === 0 || x === l - 1 || y === h - 1 || reste[q - 1] || reste[q + 1] || reste[q - l] || reste[q + l]) continue;
        const ax = (lum[q + 1] - lum[q - 1]) / 2;
        const ay = (lum[q + l] - lum[q - l]) / 2;
        const m = ax * ax + ay * ay;
        if (m > gMax) {
          gMax = m;
          gx = ax;
          gy = ay;
        }
      }
    }
    // direction dans laquelle le trou s'enfonce (pente du masque autour du pixel)
    let nx = 0;
    let ny = 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const x = px + dx;
        const y = py + dy;
        const inconnu = x < 0 || y < 0 || x >= l || y >= h ? 1 : reste[y * l + x];
        nx += dx * inconnu;
        ny += dy * inconnu;
      }
    }
    const norme = Math.hypot(nx, ny);
    // une ligne compte si elle arrive DE FACE : sa direction (perpendiculaire à la variation) suit celle du trou
    const deFace = norme > 0 ? Math.abs(-gy * nx + gx * ny) / norme / 255 : 0;
    assurance[p] = connu / (T * T);
    priorite[p] = assurance[p] * (deFace + 0.001);
  };
  for (let i = 0; i < aRemplir.length; i++) evaluer(aRemplir[i]);

  const connus = new Int32Array(T * T); // pixels connus du motif en cours (décalages d'indice)
  const devines = new Int32Array(T * T); // pixels encore inconnus, dont on n'a que l'estimation lisse
  const poidsDevine = REGLAGES.poidsDevine;
  const pas = Math.max(1, Math.floor(sources.length / 1200));
  let aFaire = aRemplir.length;
  while (aFaire > 0) {
    // l'endroit du bord le plus prioritaire
    let p = -1;
    let pMax = -1;
    for (let i = 0; i < aRemplir.length; i++) {
      const q = aRemplir[i];
      if (priorite[q] > pMax) {
        pMax = priorite[q];
        p = q;
      }
    }
    if (p < 0) break;
    const px = p % l;
    const py = (p / l) | 0;
    let nb = 0;
    let nd = 0;
    for (let dy = -R; dy <= R; dy++) {
      const y = py + dy;
      if (y < 0 || y >= h) continue;
      for (let dx = -R; dx <= R; dx++) {
        const x = px + dx;
        if (x < 0 || x >= l) continue;
        if (reste[y * l + x]) devines[nd++] = dy * l + dx;
        else connus[nb++] = dy * l + dx;
      }
    }
    // Un candidat est jugé sur ce qu'on connaît du motif et, pour une petite part, sur ce qu'on en
    // devine (l'estimation lisse) : entre deux candidats qui conviennent aussi bien au connu, celui
    // qui apporterait une ligne ou un objet que rien n'annonce est écarté.
    const total = nb + poidsDevine * nd;
    let meilleur = -1;
    let dMin = Infinity;
    const essayer = (s: number): void => {
      const f = eloignement(l, p, s, loin);
      const surcout = neutre + (penalite ? penalite[s] : 0);
      const plafond = ((dMin / f - surcout) * total) / (T * T);
      let somme = 0;
      for (let k = 0; k < nb && somme < plafond; k++) {
        let a = (p + connus[k]) * C;
        let b = (s + connus[k]) * C;
        for (let c = 0; c < C; c++) {
          const d = img[a++] - img[b++];
          somme += d * d;
        }
      }
      for (let k = 0; k < nd && somme < plafond; k++) {
        let a = (p + devines[k]) * C;
        let b = (s + devines[k]) * C;
        for (let c = 0; c < C; c++) {
          const d = img[a++] - img[b++];
          somme += poidsDevine * d * d;
        }
      }
      if (somme < plafond) {
        dMin = f * ((somme * T * T) / total + surcout);
        meilleur = s;
      }
    };
    // 1. ce qui a déjà été rempli dans le motif propose de continuer au même endroit de la matière
    let dernier = -1;
    for (let k = 0; k < nb; k++) {
      const q = p + connus[k];
      if (provenance[q] < 0) continue;
      const sx = (provenance[q] % l) - ((q % l) - px);
      const sy = ((provenance[q] / l) | 0) - (((q / l) | 0) - py);
      if (sx < R || sy < R || sx >= l - R || sy >= h - R) continue;
      const s = sy * l + sx;
      if (s === dernier || !estSource[s]) continue;
      dernier = s;
      essayer(s);
    }
    // 2. tour d'horizon régulier de la matière disponible, 3. affinage autour du meilleur
    for (let i = (alea() * pas) | 0; i < sources.length; i += pas) essayer(sources[i]);
    if (pas > 1) {
      const bx = meilleur % l;
      const by = (meilleur / l) | 0;
      for (let dy = -3; dy <= 3; dy++) {
        for (let dx = -3; dx <= 3; dx++) {
          const sx = bx + dx;
          const sy = by + dy;
          if (sx >= R && sy >= R && sx < l - R && sy < h - R && estSource[sy * l + sx]) essayer(sy * l + sx);
        }
      }
    }
    // copie de la partie inconnue du motif
    const sur = assurance[p];
    for (let dy = -R; dy <= R; dy++) {
      const y = py + dy;
      if (y < 0 || y >= h) continue;
      for (let dx = -R; dx <= R; dx++) {
        const x = px + dx;
        if (x < 0 || x >= l) continue;
        const q = y * l + x;
        if (!reste[q]) continue;
        const s = meilleur + dy * l + dx;
        for (let c = 0; c < C; c++) img[q * C + c] = img[s * C + c];
        lum[q] = lum[s];
        confiance[q] = sur;
        provenance[q] = s;
        reste[q] = 0;
        aFaire--;
      }
    }
    // les priorités changent autour de ce qui vient d'être rempli
    for (let dy = -T; dy <= T; dy++) {
      const y = py + dy;
      if (y < 0 || y >= h) continue;
      for (let dx = -T; dx <= T; dx++) {
        const x = px + dx;
        if (x >= 0 && x < l && trou[y * l + x]) evaluer(y * l + x);
      }
    }
  }
  // sosie de départ de chaque motif : là d'où vient son centre, ou au hasard
  for (let i = 0; i < cibles.length; i++) {
    const p = cibles[i];
    const s = provenance[p];
    corr[p] = s >= 0 && estSource[s] ? s : sources[(alea() * sources.length) | 0];
    ecart[p] = 1e9;
  }
}

/** Une passe de recherche : chaque motif garde le meilleur entre son sosie actuel, ceux de ses voisins et quelques essais au hasard. */
function balayer(niv: Niveau, sens: 1 | -1, rayonMax: number, alea: () => number): void {
  const { l, h, img, cibles, estSource, corr, ecart, penalite, loin } = niv;
  const n = cibles.length;
  // coût d'un sosie : (écart des couleurs et du grain + surcoût de rareté) × éloignement ; abandon dès que `plafond` est dépassé
  const neutre = ecartNeutre();
  const cout = (p: number, s: number, plafond: number): number => {
    const f = eloignement(l, p, s, loin);
    const surcout = neutre + (penalite ? penalite[s] : 0);
    return f * (surcout + ecartMotif(img, l, p, s, plafond / f - surcout));
  };
  for (let i = sens > 0 ? 0 : n - 1; i >= 0 && i < n; i += sens) {
    const p = cibles[i];
    let meilleur = corr[p];
    let dMin = cout(p, meilleur, Infinity); // recalculé : l'image a changé depuis la dernière passe
    // le voisin déjà traité propose son propre sosie, décalé d'un pixel
    let v = corr[p - sens];
    if (v >= 0) {
      v += sens;
      if (v !== meilleur && estSource[v]) {
        const d = cout(p, v, dMin);
        if (d < dMin) {
          dMin = d;
          meilleur = v;
        }
      }
    }
    v = corr[p - sens * l];
    if (v >= 0) {
      v += sens * l;
      if (v !== meilleur && estSource[v]) {
        const d = cout(p, v, dMin);
        if (d < dMin) {
          dMin = d;
          meilleur = v;
        }
      }
    }
    // essais au hasard, de plus en plus près du meilleur trouvé
    for (let rayon = rayonMax; rayon >= 1; rayon >>= 1) {
      const x = (meilleur % l) + Math.round((alea() * 2 - 1) * rayon);
      const y = ((meilleur / l) | 0) + Math.round((alea() * 2 - 1) * rayon);
      if (x < R || y < R || x >= l - R || y >= h - R) continue;
      const s = y * l + x;
      if (!estSource[s] || s === meilleur) continue;
      const d = cout(p, s, dMin);
      if (d < dMin) {
        dMin = d;
        meilleur = s;
      }
    }
    corr[p] = meilleur;
    ecart[p] = dMin;
  }
}

/**
 * Chaque pixel du trou reçoit ce que proposent les motifs qui le couvrent :
 * leur moyenne (les meilleurs comptant le plus), ou — si `origine` est fourni —
 * la copie du seul meilleur, dont on note la provenance.
 */
function reconstruire(niv: Niveau, origine: Int32Array | null): void {
  const { l, h, img, aRemplir, corr, ecart } = niv;
  const d0 = new Int32Array(T * T);
  const e0 = new Float64Array(T * T);
  const somme = new Float64Array(C);
  for (let i = 0; i < aRemplir.length; i++) {
    const p = aRemplir[i];
    const px = p % l;
    const py = (p / l) | 0;
    let nb = 0;
    let eMin = Infinity;
    let eSomme = 0;
    let kMin = 0;
    for (let dy = -R; dy <= R; dy++) {
      const qy = py - dy;
      if (qy < 0 || qy >= h) continue;
      for (let dx = -R; dx <= R; dx++) {
        const qx = px - dx;
        if (qx < 0 || qx >= l) continue;
        const q = qy * l + qx;
        const s = corr[q];
        if (s < 0) continue;
        const e = ecart[q];
        d0[nb] = s + dy * l + dx;
        e0[nb] = e;
        eSomme += e;
        if (e < eMin) {
          eMin = e;
          kMin = nb;
        }
        nb++;
      }
    }
    if (nb === 0) continue;
    if (origine) {
      const s = d0[kMin];
      origine[p] = s;
      for (let c = 0; c < C; c++) img[p * C + c] = img[s * C + c];
      continue;
    }
    const etendue = REGLAGES.nettete * (eSomme / nb - eMin) + 1e-3;
    let poids = 0;
    somme.fill(0);
    for (let k = 0; k < nb; k++) {
      const w = Math.exp(-(e0[k] - eMin) / etendue);
      const s = d0[k] * C;
      for (let c = 0; c < C; c++) somme[c] += w * img[s + c];
      poids += w;
    }
    for (let c = 0; c < C; c++) img[p * C + c] = somme[c] / poids;
  }
}

/** Passage à l'échelle deux fois plus fine : chaque motif hérite du sosie de son parent, deux fois plus loin. */
function affiner(grossier: Niveau, fin: Niveau, alea: () => number): void {
  const gl = grossier.l;
  const gh = grossier.h;
  const { l, h, cibles, sources, estSource, corr, ecart } = fin;
  for (let i = 0; i < cibles.length; i++) {
    const p = cibles[i];
    const x = p % l;
    const y = (p / l) | 0;
    const X = Math.min(gl - 1 - R, Math.max(R, x >> 1));
    const Y = Math.min(gh - 1 - R, Math.max(R, y >> 1));
    const P = Y * gl + X;
    const S = grossier.corr[P];
    let s = -1;
    if (S >= 0) {
      const sx = x + 2 * ((S % gl) - X);
      const sy = y + 2 * (((S / gl) | 0) - Y);
      if (sx >= R && sy >= R && sx < l - R && sy < h - R && estSource[sy * l + sx]) s = sy * l + sx;
    }
    if (s < 0) {
      corr[p] = sources[(alea() * sources.length) | 0];
      ecart[p] = 1e9;
    } else {
      corr[p] = s;
      ecart[p] = grossier.ecart[P];
    }
  }
  reconstruire(fin, null);
}

// ---------- Raccord de teinte et coutures ----------

/**
 * Fond les coutures. Deux morceaux voisins copiés d'endroits différents n'ont
 * pas tout à fait la même teinte : à leur jonction il y a une marche. On
 * recalcule donc les couleurs du trou à partir des DIFFÉRENCES entre pixels
 * voisins, lues là où la matière a été prise (où il n'y avait pas de marche),
 * en partant des pixels connus du bord : le grain est conservé tel quel, les
 * marches sont étalées en pente douce (principe du « collage de Poisson »).
 * Comme le calcul part des vrais pixels du bord, il rattrape du même coup
 * l'écart d'éclairage entre l'endroit copié et la zone. Résultat dans `ajout` :
 * ce qu'il faut ajouter à la matière copiée (3 valeurs par pixel).
 */
function fondreCoutures(niv: Niveau, origine: Int32Array, epaisseur: number, ajout: Float32Array): void {
  const { l, h, img, trou, aRemplir } = niv;
  const n = aRemplir.length;
  const DX = [1, -1, 0, 0];
  const DY = [0, 0, 1, -1];
  const seuil = REGLAGES.sautMax;
  const voisins = new Int32Array(n * 4).fill(-1);
  const nbVoisins = new Uint8Array(n);
  const voulu = new Float32Array(n * 3); // somme, sur les voisins, de la différence voulue (voisin − pixel)
  const g = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    const p = aRemplir[i];
    const px = p % l;
    const py = (p / l) | 0;
    const sp = origine[p];
    const spx = sp % l;
    const spy = (sp / l) | 0;
    for (let d = 0; d < 4; d++) {
      const qx = px + DX[d];
      const qy = py + DY[d];
      if (qx < 0 || qy < 0 || qx >= l || qy >= h) continue;
      const q = qy * l + qx;
      voisins[i * 4 + d] = q;
      nbVoisins[i]++;
      // la différence voulue : celle qu'il y avait autour du modèle de p, et autour du modèle de q
      let nb = 0;
      g[0] = g[1] = g[2] = 0;
      let tx = spx + DX[d];
      let ty = spy + DY[d];
      if (tx >= 0 && ty >= 0 && tx < l && ty < h && !trou[ty * l + tx]) {
        const t = ty * l + tx;
        for (let c = 0; c < 3; c++) g[c] += img[t * C + c] - img[sp * C + c];
        nb++;
      }
      if (trou[q]) {
        const sq = origine[q];
        tx = (sq % l) - DX[d];
        ty = ((sq / l) | 0) - DY[d];
        if (tx >= 0 && ty >= 0 && tx < l && ty < h && !trou[ty * l + tx]) {
          const t = ty * l + tx;
          for (let c = 0; c < 3; c++) g[c] += img[sq * C + c] - img[t * C + c];
          nb++;
        }
      }
      // un saut trop fort n'est pas un écart d'éclairage mais une limite entre deux matières : on le garde
      let garder = nb === 0;
      for (let c = 0; c < 3 && !garder; c++) if (Math.abs(img[q * C + c] - img[p * C + c] - g[c] / nb) > seuil) garder = true;
      for (let c = 0; c < 3; c++) voulu[i * 3 + c] += garder ? img[q * C + c] - img[p * C + c] : g[c] / nb;
    }
  }
  // l'image de départ : la photo hors du trou, la matière copiée dedans
  const u = new Float32Array(l * h * 3);
  for (let i = 0; i < l * h; i++) for (let c = 0; c < 3; c++) u[i * 3 + c] = img[i * C + c];
  // résolution par passes successives (sur-relaxation), dans un sens puis dans l'autre
  const elan = 2 / (1 + Math.sin(Math.PI / (epaisseur + 2)));
  const passes = Math.round(Math.max(30, Math.min(160, 2 * epaisseur, 4e7 / (3 * n))));
  for (let passe = 0; passe < passes; passe++) {
    for (let k = 0; k < n; k++) {
      const i = passe % 2 === 0 ? k : n - 1 - k;
      const p = aRemplir[i] * 3;
      const a = voisins[i * 4] * 3;
      const b = voisins[i * 4 + 1] * 3;
      const c = voisins[i * 4 + 2] * 3;
      const d = voisins[i * 4 + 3] * 3;
      const nb = nbVoisins[i];
      for (let canal = 0; canal < 3; canal++) {
        const somme = (a >= 0 ? u[a + canal] : 0) + (b >= 0 ? u[b + canal] : 0) + (c >= 0 ? u[c + canal] : 0) + (d >= 0 ? u[d + canal] : 0);
        u[p + canal] += elan * ((somme - voulu[i * 3 + canal]) / nb - u[p + canal]);
      }
    }
  }
  for (let i = 0; i < n; i++) {
    const p = aRemplir[i];
    for (let c = 0; c < 3; c++) ajout[p * 3 + c] = u[p * 3 + c] - img[p * C + c];
  }
}

// ---------- Un chantier, du cadre de travail à l'écriture dans la photo ----------

/** Distance de chaque pixel au plus proche pixel « graine » (3 = un pixel de côté, 4 = un pixel en diagonale) */
function distances(graine: Uint8Array, l: number, h: number): Int32Array {
  const LOIN = 1 << 29;
  const d = new Int32Array(l * h);
  for (let i = 0; i < d.length; i++) d[i] = graine[i] ? 0 : LOIN;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < l; x++) {
      const i = y * l + x;
      let v = d[i];
      if (v === 0) continue;
      if (x > 0 && d[i - 1] + 3 < v) v = d[i - 1] + 3;
      if (y > 0) {
        if (d[i - l] + 3 < v) v = d[i - l] + 3;
        if (x > 0 && d[i - l - 1] + 4 < v) v = d[i - l - 1] + 4;
        if (x < l - 1 && d[i - l + 1] + 4 < v) v = d[i - l + 1] + 4;
      }
      d[i] = v;
    }
  }
  for (let y = h - 1; y >= 0; y--) {
    for (let x = l - 1; x >= 0; x--) {
      const i = y * l + x;
      let v = d[i];
      if (v === 0) continue;
      if (x < l - 1 && d[i + 1] + 3 < v) v = d[i + 1] + 3;
      if (y < h - 1) {
        if (d[i + l] + 3 < v) v = d[i + l] + 3;
        if (x < l - 1 && d[i + l + 1] + 4 < v) v = d[i + l + 1] + 4;
        if (x > 0 && d[i + l - 1] + 4 < v) v = d[i + l - 1] + 4;
      }
      d[i] = v;
    }
  }
  return d;
}

/** Suite de nombres au hasard entre 0 et 1, reproductible */
function hasard(graine: number): () => number {
  let a = graine >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function* remplir(ctx: CanvasRenderingContext2D, masque: Uint8Array, L: number, H: number, ch: Chantier, fondu: number, coteMax: number, alea: () => number): Generator<number, void, void> {
  // 1. Cadre de travail : la zone et une bande de mur autour
  const m = ch.marge + fondu + 1;
  const cx0 = Math.max(0, ch.x0 - m);
  const cy0 = Math.max(0, ch.y0 - m);
  const l0 = Math.min(L, ch.x1 + 1 + m) - cx0;
  const h0 = Math.min(H, ch.y1 + 1 + m) - cy0;
  const donnees = ctx.getImageData(cx0, cy0, l0, h0);
  const pix = donnees.data;

  // 2. Le trou : le masque, élargi de `fondu` pixels (cette bande sera fondue avec la photo)
  const dansMasque = new Uint8Array(l0 * h0);
  for (let y = 0; y < h0; y++) {
    const ligne = (cy0 + y) * L + cx0;
    for (let x = 0; x < l0; x++) if (masque[ligne + x]) dansMasque[y * l0 + x] = 1;
  }
  const dehors = distances(dansMasque, l0, h0);
  const trou0 = new Uint8Array(l0 * h0);
  const connu0 = new Uint8Array(l0 * h0);
  for (let i = 0; i < trou0.length; i++) {
    trou0[i] = dehors[i] <= 3 * fondu ? 1 : 0;
    connu0[i] = 1 - trou0[i];
  }
  const dedans = distances(connu0, l0, h0);
  let creux = 0;
  for (let i = 0; i < dedans.length; i++) if (trou0[i] && dedans[i] > creux) creux = dedans[i];
  if (creux >= 1 << 29) throw new Error('Zone trop grande : il ne reste pas de mur autour pour la remplir.');
  const epaisseur0 = (2 * creux) / 3; // plus grande largeur du trou, en px de la photo

  // 3. Échelle de travail : au-delà de `coteMax`, on calcule en réduit et on reprojette le détail à la fin
  let f = 1;
  while (Math.max(l0, h0) / f > coteMax) f *= 2;
  const l = Math.ceil(l0 / f);
  const h = Math.ceil(h0 / f);
  const img = new Float32Array(l * h * C);
  const trou = new Uint8Array(l * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < l; x++) {
      let r = 0;
      let v = 0;
      let b = 0;
      let nb = 0;
      let vide = 0;
      for (let yy = y * f; yy < Math.min(h0, (y + 1) * f); yy++) {
        for (let xx = x * f; xx < Math.min(l0, (x + 1) * f); xx++) {
          const i = yy * l0 + xx;
          vide |= trou0[i];
          r += pix[i * 4];
          v += pix[i * 4 + 1];
          b += pix[i * 4 + 2];
          nb++;
        }
      }
      const i = y * l + x;
      if (vide) trou[i] = 1;
      else {
        img[i * C] = r / nb;
        img[i * C + 1] = v / nb;
        img[i * C + 2] = b / nb;
      }
    }
  }

  // 4. Nombre d'échelles : on réduit tant que le trou reste plus large que `trouDepart` pixels
  //    (plus petit, les lignes fines n'existeraient plus au moment de les prolonger)
  //    et qu'il reste assez de mur autour pour y trouver des motifs entiers.
  const epaisseur = epaisseur0 / f;
  let reductions = Math.max(0, Math.min(Math.ceil(Math.log2(epaisseur / REGLAGES.trouDepart)), Math.floor(Math.log2(ch.marge / f / 15))));
  while (reductions > 0 && Math.min(l, h) >> reductions < 18) reductions--;
  mesurerGrain(img, trou, l, h, Math.max(1, 1 << Math.max(0, reductions - 1)), REGLAGES.poidsGrain);
  // 4 bis. Le mur d'abord : ce qui n'est pas du mur ne sera jamais recopié. Et si des objets bordent
  //    une part notable de la zone, ils prennent pour le calcul la teinte du mur (aussi loin du trou
  //    que les motifs des échelles réduites peuvent voir) : le remplissage ne les prolonge pas.
  //    Quand le mur borde presque toute la zone, ses bords sont laissés tels quels : un détail qui la
  //    longe (descente d'eau, arête) reste visible du calcul et se prolonge.
  let mur: Mur | null = null;
  if (REGLAGES.murDabord) {
    mur = reconnaitreMur(img, trou, l, h, Math.min(12, Math.max(4, Math.round(epaisseur / 8))));
    if (mur.part < REGLAGES.partMurNet) {
      const interdit = mur.interdit;
      const loin = distances(trou, l, h);
      const portee = 3 * ((2 * R + 2) << reductions);
      const ou = new Uint8Array(l * h);
      for (let i = 0; i < ou.length; i++) ou[i] = interdit[i] && loin[i] <= portee ? 1 : 0;
      const teinte = teinteDuMur(img, trou, interdit, l, h, ou);
      for (let i = 0; i < ou.length; i++) if (ou[i]) for (let c = 0; c < C; c++) img[i * C + c] = teinte[i * C + c];
    }
  }
  const interdit = mur ? mur.interdit : new Uint8Array(l * h);
  const niveaux: Niveau[] = [creerNiveau(l, h, img, trou, interdit)];
  for (let k = 0; k < reductions; k++) niveaux.push(moitie(niveaux[k]));
  while (niveaux.length > 1 && niveaux[niveaux.length - 1].sources.length < REGLAGES.sourcesMin) niveaux.pop();
  // l'éloignement se compte en longueurs de zone : pour un bandeau, la bonne matière est souvent à ses deux bouts
  const longueur = (Math.max(ch.x1 - ch.x0, ch.y1 - ch.y0) + 1 + 2 * fondu) / f;
  niveaux.forEach((niv, k) => (niv.loin = REGLAGES.poidsDistance / Math.max(8, longueur / 2 ** k) ** 2));
  // trop peu de mur pour y découper des motifs (zone cernée d'objets) : remplissage de secours
  const secours = niveaux[0].sources.length < (mur ? REGLAGES.sourcesMin : 1);
  const murs: number[] = [];
  if (secours) for (let i = 0; i < l * h; i++) if (!trou[i] && !interdit[i]) murs.push(i);
  if (secours && (!mur || murs.length === 0)) throw new Error('Zone trop grande : il ne reste pas assez de mur autour pour la remplir.');
  journal.chantiers.push({
    cadre: [cx0, cy0, l0, h0],
    pixels: ch.aire,
    epaisseur: Math.round(epaisseur0),
    facteur: f,
    echelles: niveaux.length,
    coteTravail: [l, h],
    matieres: mur ? mur.matieres.map((m) => [Math.round(m.r), Math.round(m.v), Math.round(m.b), Math.round(m.tolerance), Math.round(m.grain)]) : [],
    candidates: mur ? mur.releve : [],
    lignes: mur ? mur.lignes : 0,
    partMur: mur ? Math.round(mur.part * 100) / 100 : 1,
    sources: niveaux[0].sources.length,
    secours,
    degradeImpose: !secours && mur !== null && mur.part < REGLAGES.partMurSure,
  });
  yield 0.03;

  // 5. Du grossier au fin
  const dernier = niveaux.length - 1;
  const passesDe = (k: number): number => (k === dernier ? REGLAGES.passesDepart : REGLAGES.passes[Math.min(k, REGLAGES.passes.length - 1)]);
  let travail = 0;
  for (let k = 0; k <= dernier; k++) travail += passesDe(k) * niveaux[k].cibles.length;
  let accompli = 0;
  const origine = new Int32Array(l * h).fill(-1);
  const ajout = new Float32Array(l * h * 3); // ce qui s'ajoute à la matière copiée, par pixel de travail
  if (secours && mur) {
    // Secours : la teinte du mur interpolée d'un bord à l'autre, et pour le grain l'écart d'un pixel
    // de mur pris au hasard à sa propre moyenne, borné à quelques niveaux (un écart fort, repris seul,
    // ferait un mouchetis). Un peu trop lisse, mais jamais un morceau d'objet.
    // `ajout` porte ici la teinte elle-même ; le grain est ajouté à l'écriture.
    const teinte = teinteDuMur(img, trou, interdit, l, h, trou);
    const { aRemplir } = niveaux[0];
    tendreTeinte(teinte, mur.doux, trou, interdit, aRemplir, l, h, epaisseur);
    for (let i = 0; i < aRemplir.length; i++) {
      const p = aRemplir[i];
      const s = murs[(alea() * murs.length) | 0];
      origine[p] = s;
      for (let c = 0; c < 3; c++) ajout[p * 3 + c] = teinte[p * C + c];
    }
  }
  for (let k = secours ? -1 : dernier; k >= 0; k--) {
    const niv = niveaux[k];
    if (k === dernier) {
      if (REGLAGES.poidsEtranger > 0) penaliserEtrangers(niv, epaisseur / 2 ** dernier, alea);
      amorcer(niv, alea);
    } else affiner(niveaux[k + 1], niv, alea);
    temoigner(`échelle ${k} : départ`, niv);
    const cote = Math.max(niv.l, niv.h);
    const rayon = k === dernier ? cote : Math.max(4, cote >> (dernier - k + 2));
    const passes = passesDe(k);
    for (let i = 0; i < passes; i++) {
      balayer(niv, i % 2 === 0 ? 1 : -1, rayon, alea);
      if (k === dernier && i === 0) balayer(niv, -1, rayon, alea);
      reconstruire(niv, k === 0 && i === passes - 1 ? origine : null);
      accompli += niv.cibles.length;
      yield 0.03 + 0.9 * (accompli / travail);
    }
    temoigner(`échelle ${k} : fin`, niv);
  }

  // 6. Raccord (teinte et coutures), puis écriture dans la photo à sa pleine définition
  // Quand le mur ne borde qu'une petite part de la zone (le reste : balcon, vitrine…), les bords ne
  // disent presque rien de son éclairage : des morceaux pris à l'ombre et au soleil se retrouveraient
  // côte à côte, en taches. Le dégradé est alors IMPOSÉ — la teinte du mur interpolée d'un bord à
  // l'autre — et les motifs copiés n'apportent que leur grain (leur écart à leur propre moyenne).
  const degradeImpose = !secours && mur !== null && mur.part < REGLAGES.partMurSure;
  if (degradeImpose && mur) {
    const teinte = teinteDuMur(img, trou, interdit, l, h, trou);
    const { aRemplir } = niveaux[0];
    tendreTeinte(teinte, mur.doux, trou, interdit, aRemplir, l, h, epaisseur);
    for (let i = 0; i < aRemplir.length; i++) {
      const p = aRemplir[i];
      const o = origine[p];
      if (o >= 0) for (let c = 0; c < 3; c++) ajout[p * 3 + c] = teinte[p * C + c] - mur.doux[o * 3 + c];
    }
  } else if (REGLAGES.coutures && !secours) fondreCoutures(niveaux[0], origine, epaisseur, ajout);
  const copie = pix.slice(); // la matière est lue dans la photo d'origine
  // dans la bande de fondu, ce qui n'est pas du mur (bord d'un balcon, d'une vitrine) reste tel quel :
  // le remplissage s'arrête net contre l'objet
  const estDuMur = (r: number, v: number, b: number): boolean => {
    if (!mur) return true;
    for (const m of mur.matieres) if (ecartTeinte(r, v, b, m) <= 1.5 * m.tolerance) return true;
    return false;
  };
  for (let y = 0; y < h0; y++) {
    const Y = (y / f) | 0;
    for (let x = 0; x < l0; x++) {
      const i = y * l0 + x;
      if (!trou0[i]) continue;
      const X = (x / f) | 0;
      const s = origine[Y * l + X];
      if (s < 0) continue;
      // le pixel d'origine, au même endroit de son carré réduit que le pixel à remplir
      const xs = Math.min(l0 - 1, Math.max(0, x + ((s % l) - X) * f));
      const ys = Math.min(h0 - 1, Math.max(0, y + (((s / l) | 0) - Y) * f));
      const j = (ys * l0 + xs) * 4;
      const k = (Y * l + X) * 3;
      let r = copie[j] + ajout[k];
      let v = copie[j + 1] + ajout[k + 1];
      let b = copie[j + 2] + ajout[k + 2];
      if (secours && mur) {
        const g = REGLAGES.grainSecours;
        r = ajout[k] + Math.max(-g, Math.min(g, copie[j] - mur.doux[s * 3]));
        v = ajout[k + 1] + Math.max(-g, Math.min(g, copie[j + 1] - mur.doux[s * 3 + 1]));
        b = ajout[k + 2] + Math.max(-g, Math.min(g, copie[j + 2] - mur.doux[s * 3 + 2]));
      }
      // fondu : plein remplissage dans le masque, puis retour progressif à la photo
      const part = dehors[i] === 0 ? 1 : estDuMur(copie[i * 4], copie[i * 4 + 1], copie[i * 4 + 2]) ? Math.max(0, 1 - dehors[i] / (3 * (fondu + 1))) : 0;
      pix[i * 4] = r * part + copie[i * 4] * (1 - part);
      pix[i * 4 + 1] = v * part + copie[i * 4 + 1] * (1 - part);
      pix[i * 4 + 2] = b * part + copie[i * 4 + 2] * (1 - part);
      pix[i * 4 + 3] = 255;
    }
  }
  ctx.putImageData(donnees, cx0, cy0);
  yield 1;
}
