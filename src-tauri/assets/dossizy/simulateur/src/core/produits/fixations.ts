// ============================================================
// Fixations des lettres découpées : la quincaillerie derrière les lettres
// ============================================================
// Cinq poses, celles de l'atelier (savoir-faire repris de GraphiDesk) :
//   - à plat contre le mur : aucune pièce ;
//   - sur entretoises : cylindres Ø 9 mm, du mur au dos des lettres ;
//   - sur lisses (30 × 30) : barres PEINTES plaquées au mur, les lettres collées dessus ;
//   - entretoises sur lisses : les lettres ne touchent plus les lisses, des
//     entretoises partent de la face avant de la lisse jusqu'au dos des lettres,
//     seulement là où une lisse croise la matière d'une lettre ;
//   - sur tiges filetées : comme les entretoises, mais une simple tige Ø 3 mm.
//
// Règles de l'atelier :
//   - entretoises et tiges : au cœur de la matière, aucun point de lettre à plus
//     de 150 mm d'une fixation, 2 mm de garde au bord ;
//   - lisses : une structure PAR MOT (deux mots = deux châssis, jamais une barre
//     géante), une lisse haute et une lisse basse en retrait de 18 %, toujours
//     droites, peintes ; entretoises et tiges restent en métal ;
//   - déport : sur lisses, le dos des lettres est à la section de la lisse ;
//     avec des entretoises sur lisses, à la section + 30 mm au moins
//     (réglages de GraphiDesk).
//
// Ce que ce module fait de plus que GraphiDesk (qui laisse le graphiste
// redessiner ses lisses à la main quand le calcul ne convient pas) :
//   - les mots sont reconnus LIGNE PAR LIGNE (un texte sur deux lignes ne
//     partage pas ses lisses), points et accents rattachés à leur lettre ;
//   - les lisses passent dans le CORPS des lettres (là où sont la plupart des
//     fûts) et non dans la boîte du mot : sur « Boulangerie », 18 % de la boîte
//     tombait au-dessus des minuscules et sous la ligne de base ;
//   - une lisse s'arrête DERRIÈRE la première et la dernière lettre qu'elle
//     porte : vue de face, elle ne se voit qu'entre deux lettres.
//
// Repère : celui de l'enseigne, en mm — mur en z = 0, lettres vers +z.
import { EndType, JoinType, inflatePathsD, ramerDouglasPeuckerPathsD } from 'clipper2-ts';
import * as THREE from 'three';
import { type Anneau, type Boite, type Pt, type Region, aire, boiteDe, rectangle, soustraire, unir, unirBoites, versChemins } from '../geometrie/polygones';
import { extruder } from '../geometrie/volumes';
import { matAluLaque, matInox } from '../matieres';

export type Fixation = 'aplat' | 'entretoises' | 'lisses' | 'entretoisesSurLisses' | 'tiges';

export interface OptionsFixation {
  type: Fixation;
  /** distance entre le mur et le DOS des lettres, en mm (0 à plat) */
  deportMm: number;
  /** lisses : section carrée, en mm */
  sectionLisseMm: number;
  /** lisses : nombre par mot (2 = une haute, une basse) */
  nbLisses: number;
  /** lisses : retrait depuis le haut et le bas des lettres, en % de leur hauteur */
  retraitLissePct: number;
  /** peinture des lisses */
  couleurLisse: string;
  /** tiges filetées : diamètre, en mm */
  tigeDiamMm: number;
  /**
   * lisses : une île qu'aucune lisse ne croise (point d'un i, accent) est reprise
   * au mur par une entretoise au lieu de rester en l'air — vrai par défaut.
   * Elle reste listée dans `nonTenues`. (Reprise à confirmer par l'atelier.)
   */
  reprendreAuMur?: boolean;
}

export const FIXATION_DEFAUT: OptionsFixation = {
  type: 'aplat',
  deportMm: 30,
  sectionLisseMm: 30,
  nbLisses: 2,
  retraitLissePct: 18,
  couleurLisse: '#9aa0a6',
  tigeDiamMm: 3,
  reprendreAuMur: true,
};

/** Libellés de l'atelier (ceux de GraphiDesk) */
export const LIBELLES_FIXATION: Record<Fixation, string> = {
  aplat: 'À plat contre le mur',
  entretoises: 'Sur entretoises',
  lisses: 'Sur lisses',
  entretoisesSurLisses: 'Sur lisses, lettres sur entretoises',
  tiges: 'Sur tiges filetées',
};

/** Un « mot » : des lettres proches, portées par leur propre structure de lisses */
export interface Mot {
  /** indices des îles du mot (lettres, points et accents rattachés) */
  indices: number[];
  boite: Boite;
  /** bande du CORPS des lettres, là où passent la plupart des fûts : [y bas, y haut] */
  corps: [number, number];
  /** rang de sa ligne (0 = la plus haute) */
  ligne: number;
}

/** Une lisse posée : barre horizontale plaquée au mur, d'axe y, de x0 à x1 */
export interface Lisse {
  mot: number;
  x0: number;
  x1: number;
  y: number;
  sectionMm: number;
}

/** Une entretoise ou une tige posée, de z0 à z1 */
export interface PointFixe {
  x: number;
  y: number;
  diamMm: number;
  /** île tenue */
  ile: number;
  z0: number;
  z1: number;
  piece: 'entretoise' | 'tige';
  /** d'où elle part : du mur, ou de la face avant d'une lisse */
  sur: 'mur' | 'lisse';
}

export interface PoseFixations {
  /** déport RÉEL du dos des lettres (z de leur face arrière), en mm */
  dosMm: number;
  /** de quoi faire le récapitulatif */
  infos: Record<string, number | string>;
  /**
   * indices des îles que la structure ne tient pas : aucune lisse ne les croise
   * (point d'un i, accent, apostrophe), ou trop fines pour une entretoise
   */
  nonTenues: number[];
  /** parmi elles, celles qui restent sans AUCUNE fixation (ni lisse, ni reprise au mur) */
  enLAir: number[];
  mots: Mot[];
  lisses: Lisse[];
  points: PointFixe[];
}

export const DIAM_ENTRETOISE = 9;
const COUVERTURE = 150;
const GARDE = 2;
/** déport standard des entretoises ; aussi leur longueur mini sur une lisse (GraphiDesk : section + 30) */
const DEPORT_STANDARD = 30;
/** blanc qui sépare deux mots, en part de la hauteur des lettres */
const SEUIL_MOT = 0.3;
/** arête adoucie des lisses, pour le rendu seulement : une arête vive n'accroche pas la lumière */
const CHANFREIN_LISSE = 1;

// ---------- petits outils : cordes d'une forme sur une horizontale ----------

/** Intervalles [début, fin, début, fin…] triés */
type Intervalles = number[];

/** Matière rencontrée par l'horizontale y : les intervalles de x qui sont DANS les régions */
function cordes(regions: Region[], y: number): Intervalles {
  const xs: number[] = [];
  const balayer = (a: Anneau) => {
    for (let i = 0, j = a.length - 1; i < a.length; j = i++) {
      const A = a[i];
      const B = a[j];
      if (A.y > y !== B.y > y) xs.push(((B.x - A.x) * (y - A.y)) / (B.y - A.y) + A.x);
    }
  };
  for (const r of regions) {
    balayer(r.ext);
    for (const t of r.trous) balayer(t);
  }
  return xs.sort((p, q) => p - q);
}

const longueurDe = (v: Intervalles) => {
  let s = 0;
  for (let i = 0; i + 1 < v.length; i += 2) s += v[i + 1] - v[i];
  return s;
};

function croiser(a: Intervalles, b: Intervalles): Intervalles {
  const s: number[] = [];
  let i = 0;
  let j = 0;
  while (i + 1 < a.length && j + 1 < b.length) {
    const debut = Math.max(a[i], b[j]);
    const fin = Math.min(a[i + 1], b[j + 1]);
    if (fin > debut) s.push(debut, fin);
    if (a[i + 1] < b[j + 1]) i += 2;
    else j += 2;
  }
  return s;
}

const recouvrement = (a0: number, a1: number, b0: number, b1: number) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));

// ---------- entretoises et tiges : au cœur de la matière ----------

/** écart toléré en allégeant un contour avant de le rétrécir, en mm (rattrapé : on rétrécit d'autant en plus) */
const ALLEGEMENT = 0.1;

/**
 * La matière en retrait de `retrait` mm de son bord (comme `decaler` avec un nombre négatif).
 * Le contour est d'abord allégé : une scripte fine compte près de 9 000 points pour
 * un mot, et le décalage y passait 130 ms (mesuré le 12/11/2026 sur Sacramento) —
 * 10 ms une fois allégé. L'écart de l'allègement est repris en retrait : le
 * résultat n'est jamais plus large que le retrait exact.
 */
function retrecir(regions: Region[], retrait: number): Region[] {
  const legers = ramerDouglasPeuckerPathsD(versChemins(regions), ALLEGEMENT).filter((c) => c.length >= 3);
  if (legers.length === 0) return [];
  const chemins = inflatePathsD(legers, -(retrait + ALLEGEMENT), JoinType.Round, EndType.Polygon, 2, 3);
  if (chemins.length === 0) return [];
  return unir(chemins.map((c) => ({ ext: c, trous: [] })));
}

/**
 * Points de fixation d'une matière : au cœur (rayon + 2 mm de garde au bord),
 * répartis jusqu'à ce qu'aucun point ne soit à plus de 150 mm d'une fixation.
 * (Règle reprise de `lettresRelief.ts` ; seule la recherche des points
 * possibles change : contour allégé et cordes, bien plus rapide que point par point.)
 * Une tige, plus fine, se pose là où se poserait une entretoise tant que la
 * lettre est assez épaisse pour cela : percée à 3,5 mm du bord, elle ne tiendrait pas.
 */
function placerPoints(matiere: Region[], diam: number): Pt[] {
  let coeur = retrecir(matiere, diam / 2 + GARDE);
  if (diam < DIAM_ENTRETOISE && coeur.length) {
    const large = retrecir(matiere, DIAM_ENTRETOISE / 2 + GARDE);
    if (aire(large) >= 0.5 * aire(coeur)) coeur = large;
  }
  if (coeur.length === 0) coeur = retrecir(matiere, diam / 2);
  if (coeur.length === 0) return [];
  const b = boiteDe(coeur);
  const pas = Math.max(6, Math.min(14, Math.max(b.maxX - b.minX, b.maxY - b.minY) / 40));
  const candidats: Pt[] = [];
  for (let y = b.minY; y <= b.maxY; y += pas) {
    const c = cordes(coeur, y);
    for (let i = 0; i + 1 < c.length; i += 2) {
      for (let x = b.minX + Math.ceil((c[i] - b.minX) / pas) * pas; x <= c[i + 1]; x += pas) candidats.push({ x, y });
    }
  }
  if (candidats.length === 0) {
    // cœur plus petit que la grille (point d'un i, accent) : le milieu de sa plus longue corde
    const y = (b.minY + b.maxY) / 2;
    const c = cordes(coeur, y);
    let meilleur = -1;
    for (let i = 0; i + 1 < c.length; i += 2) if (meilleur < 0 || c[i + 1] - c[i] > c[meilleur + 1] - c[meilleur]) meilleur = i;
    if (meilleur < 0) return [];
    candidats.push({ x: (c[meilleur] + c[meilleur + 1]) / 2, y });
  }
  // premier point : le plus haut à gauche (une lettre se tient par le haut)
  let premier = candidats[0];
  for (const c of candidats) if (c.y - c.x * 0.2 > premier.y - premier.x * 0.2) premier = c;
  const choisis: Pt[] = [premier];
  const dist = candidats.map((c) => Math.hypot(c.x - premier.x, c.y - premier.y));
  const diagonale = Math.hypot(b.maxX - b.minX, b.maxY - b.minY);
  const minimum = diagonale > 60 ? 2 : 1;
  for (let garde = 0; garde < 200; garde++) {
    let iMax = 0;
    for (let i = 1; i < dist.length; i++) if (dist[i] > dist[iMax]) iMax = i;
    if (dist[iMax] < COUVERTURE && choisis.length >= minimum) break;
    if (dist[iMax] < diam * 2) break;
    const p = candidats[iMax];
    choisis.push(p);
    for (let i = 0; i < dist.length; i++) dist[i] = Math.min(dist[i], Math.hypot(candidats[i].x - p.x, candidats[i].y - p.y));
  }
  return choisis;
}

/** Entretoises Ø 9 d'une île posée directement au mur */
export function placerEntretoises(region: Region): Pt[] {
  return placerPoints([region], DIAM_ENTRETOISE);
}

// ---------- regroupement par mot ----------

interface Rangement {
  /** cœur de chaque ligne (bande commune à ses lettres) et étendue (hampes et jambages compris) */
  lignes: { coeur: [number, number]; etendue: [number, number] }[];
  ligneDe: number[];
  /** île dont celle-ci est le satellite (point d'un i, accent), ou -1 */
  hoteDe: number[];
}

/**
 * Regroupe les îles en MOTS, chacun avec la bande où poser ses lisses.
 *   1. LIGNES : une île rejoint la ligne dont elle partage le corps ; les points
 *      et accents (petits, juste au-dessus d'une lettre) suivent leur lettre.
 *      Le cœur d'une ligne est la bande commune à la plupart de ses lettres :
 *      un jambage (p, g) ne l'étend pas, il n'attrape donc pas l'accent de la
 *      ligne du dessous.
 *   2. MOTS : dans une ligne, on coupe là où le blanc dépasse 30 % de la hauteur
 *      des lettres, 20 mm au moins (GraphiDesk : 35 % de la hauteur de tout le
 *      visuel). Mesuré le 12/11/2026 sur les polices du projet : le blanc entre
 *      deux lettres ne dépasse pas 26 % ; celui entre deux mots vaut 32 à 66 %
 *      en capitales, mais descend à 24-26 % sur trois polices étroites (Bebas
 *      Neue, Staatliches, Monoton) et à 8-21 % sur des scriptes liées (Pacifico,
 *      Yellowtail) : ces mots-là, trop proches, partagent leurs lisses.
 *   3. CORPS d'un mot : la bande où l'on croise le plus de fûts. Capitales : toute
 *      la hauteur. Minuscules : de la ligne de base à la hauteur d'x. Scripte : la
 *      bande des boucles, pas celle des hampes.
 */
export function grouperMots(iles: Region[]): Mot[] {
  const n = iles.length;
  if (n === 0) return [];
  const b = iles.map((r) => boiteDe([r]));
  const h = b.map((x) => x.maxY - x.minY);
  const l = b.map((x) => x.maxX - x.minX);
  const ordre = iles.map((_, i) => i).sort((p, q) => h[q] - h[p] || p - q);

  /** Nombre d'îles pas encore rangées qui s'alignent côte à côte avec i (i comprise ; on s'arrête à 3) */
  const enRang = (i: number, ligneDe: number[]): number => {
    const vues = new Set<number>([i]);
    const pile = [i];
    while (pile.length && vues.size < 3) {
      const a = pile.pop()!;
      for (let j = 0; j < n && vues.size < 3; j++) {
        if (vues.has(j) || ligneDe[j] >= 0) continue;
        if (recouvrement(b[a].minY, b[a].maxY, b[j].minY, b[j].maxY) < 0.5 * Math.min(h[a], h[j])) continue;
        if (Math.max(0, b[a].minX - b[j].maxX, b[j].minX - b[a].maxX) > 0.8 * Math.max(h[a], h[j])) continue;
        vues.add(j);
        pile.push(j);
      }
    }
    return vues.size;
  };

  const ranger = (coeurs: [number, number][]): Rangement => {
    const lignes = coeurs.map((c) => ({ coeur: c, etendue: [c[0], c[1]] as [number, number] }));
    const ligneDe = new Array<number>(n).fill(-1);
    const hoteDe = new Array<number>(n).fill(-1);
    for (const i of ordre) {
      const y0 = b[i].minY;
      const y1 = b[i].maxY;
      // a) membre d'une ligne : elle en partage le corps, ou elle est dans ses hampes (apostrophe, point d'un i)
      let choix = -1;
      let note = 0;
      lignes.forEach((L, k) => {
        const hc = L.coeur[1] - L.coeur[0];
        const rc = recouvrement(y0, y1, L.coeur[0], L.coeur[1]);
        let s = 0;
        if (rc >= 0.3 * Math.min(h[i], hc) && rc > 0) s = 1 + rc / Math.max(h[i], 1e-6);
        else if ((y0 + y1) / 2 > (L.coeur[0] + L.coeur[1]) / 2) {
          const re = recouvrement(y0, y1, L.etendue[0], L.etendue[1]);
          if (re >= 0.5 * h[i] && re > 0) s = re / Math.max(h[i], 1e-6);
        }
        if (s > note) {
          note = s;
          choix = k;
        }
      });
      if (choix >= 0) {
        ligneDe[i] = choix;
        const e = lignes[choix].etendue;
        e[0] = Math.min(e[0], y0);
        e[1] = Math.max(e[1], y1);
        continue;
      }
      // b) satellite d'une lettre déjà rangée : petit, et juste au-dessus d'elle (point, accent) ;
      //    en dessous, seulement s'il la touche presque (cédille détachée).
      //    Sauf s'il fait partie d'un RANG (trois îles côte à côte) : c'est une petite ligne de texte.
      let hote = -1;
      let cout = Infinity;
      const isole = enRang(i, ligneDe) < 3;
      for (let j = 0; isole && j < n; j++) {
        if (ligneDe[j] < 0 || hoteDe[j] >= 0 || h[i] > 0.6 * h[j]) continue;
        const ecartX = Math.max(0, b[i].minX - b[j].maxX, b[j].minX - b[i].maxX);
        if (ecartX > 0.1 * h[j]) continue;
        let c: number;
        if (y0 + y1 > b[j].minY + b[j].maxY) {
          const g = Math.max(0, y0 - b[j].maxY);
          if (g > 0.3 * h[j]) continue;
          c = g + ecartX;
        } else {
          const g = Math.max(0, b[j].minY - y1);
          if (g > 0.08 * h[j] || h[i] > 0.25 * h[j]) continue;
          c = g * 8 + ecartX;
        }
        if (c < cout) {
          cout = c;
          hote = j;
        }
      }
      if (hote >= 0) {
        ligneDe[i] = ligneDe[hote];
        hoteDe[i] = hote;
        continue;
      }
      // c) une nouvelle ligne
      ligneDe[i] = lignes.length;
      lignes.push({ coeur: [y0, y1], etendue: [y0, y1] });
    }
    return { lignes, ligneDe, hoteDe };
  };

  // premier rangement (le cœur d'une ligne = sa plus grande île), puis cœurs affinés : la bande
  // que couvre la moitié au moins de la largeur des LETTRES (ni points, ni accents, ni ponctuation) ;
  // une « ligne » à deux bandes en devient deux
  let r = ranger([]);
  const coeurs: [number, number][] = [];
  r.lignes.forEach((L, k) => {
    const tous = ordre.filter((i) => r.ligneDe[i] === k && r.hoteDe[i] < 0);
    if (tous.length === 0) return;
    const hLettres = h[tous[Math.floor((tous.length - 1) * 0.25)]];
    const membres = tous.filter((i) => h[i] >= 0.4 * hLettres);
    const N = 64;
    const dy = (L.etendue[1] - L.etendue[0]) / N;
    if (!(dy > 0)) {
      coeurs.push([L.etendue[0], L.etendue[1]]);
      return;
    }
    const profil = new Float64Array(N);
    let max = 0;
    for (let q = 0; q < N; q++) {
      const y = L.etendue[0] + (q + 0.5) * dy;
      for (const i of membres) if (b[i].minY <= y && y <= b[i].maxY) profil[q] += Math.max(l[i], 1e-6);
      max = Math.max(max, profil[q]);
    }
    const bandes: [number, number][] = [];
    let debut = -1;
    for (let q = 0; q <= N; q++) {
      const dedans = q < N && profil[q] >= 0.5 * max;
      if (dedans && debut < 0) debut = q;
      if (!dedans && debut >= 0) {
        bandes.push([L.etendue[0] + debut * dy, L.etendue[0] + q * dy]);
        debut = -1;
      }
    }
    // une bande bien plus mince que la principale n'est pas une ligne (haut de deux capitales, par exemple)
    const principale = Math.max(...bandes.map((x) => x[1] - x[0]));
    for (const x of bandes) if (x[1] - x[0] >= 0.35 * principale) coeurs.push(x);
  });
  r = ranger(coeurs);

  // mots de chaque ligne, de haut en bas et de gauche à droite
  const motDe = new Array<number>(n).fill(-1);
  const groupes: { indices: number[]; ligne: number }[] = [];
  const rangLignes = r.lignes.map((_, k) => k).sort((p, q) => r.lignes[q].coeur[0] + r.lignes[q].coeur[1] - (r.lignes[p].coeur[0] + r.lignes[p].coeur[1]));
  let rang = 0;
  for (const k of rangLignes) {
    const directs = ordre.filter((i) => r.ligneDe[i] === k && r.hoteDe[i] < 0).sort((p, q) => b[p].minX - b[q].minX);
    if (directs.length === 0) continue;
    const hauteurs = directs.map((i) => h[i]).sort((p, q) => p - q);
    const hLigne = hauteurs[Math.min(hauteurs.length - 1, Math.floor(hauteurs.length * 0.75))];
    const blancs: number[] = [];
    let bord = b[directs[0]].maxX;
    for (const i of directs.slice(1)) {
      if (b[i].minX > bord) blancs.push(b[i].minX - bord);
      bord = Math.max(bord, b[i].maxX);
    }
    // un blanc supérieur à 30 % de la hauteur des lettres = séparation de mots
    let seuil = Math.max(20, hLigne * SEUIL_MOT);
    if (blancs.length >= 4) {
      // lettres très espacées : un blanc de mot est nettement plus grand que le blanc habituel
      const tries = [...blancs].sort((p, q) => p - q);
      const median = tries[Math.floor(tries.length / 2)];
      if (median < 0.9 * hLigne) seuil = Math.max(seuil, 1.4 * median);
    }
    let courant: number[] = [];
    bord = -Infinity;
    for (const i of directs) {
      if (courant.length && b[i].minX - bord > seuil) {
        groupes.push({ indices: courant, ligne: rang });
        courant = [];
      }
      courant.push(i);
      motDe[i] = groupes.length;
      bord = Math.max(bord, b[i].maxX);
    }
    groupes.push({ indices: courant, ligne: rang });
    rang++;
  }
  // points et accents : dans le mot de leur lettre
  for (let i = 0; i < n; i++) {
    const hote = r.hoteDe[i];
    if (hote >= 0 && motDe[hote] >= 0) {
      motDe[i] = motDe[hote];
      groupes[motDe[hote]].indices.push(i);
    }
  }

  return groupes.map((g) => {
    let boite = b[g.indices[0]];
    for (const i of g.indices) boite = unirBoites(boite, b[i]);
    // le corps se lit sur les LETTRES du mot : ni les points, ni les accents, ni la ponctuation
    const directs = g.indices.filter((i) => r.hoteDe[i] < 0);
    const hauteurs = directs.map((i) => h[i]).sort((p, q) => p - q);
    const hMot = hauteurs[Math.min(hauteurs.length - 1, Math.floor(hauteurs.length * 0.75))];
    const grandes = directs.filter((i) => h[i] >= 0.4 * hMot);
    return { indices: [...g.indices].sort((p, q) => p - q), boite, corps: corpsDe(grandes.map((i) => iles[i])), ligne: g.ligne };
  });
}

/**
 * Bande du corps d'un groupe de lettres : les hauteurs où une horizontale
 * croise au moins la moitié du nombre maximal de fûts. On compte les fûts
 * (les traversées de matière), pas la largeur d'encre : la barre d'un E ne
 * pèse pas plus que son fût, alors que dans une scripte la bande des boucles
 * compte dix fois plus de traits que celle des hampes.
 */
function corpsDe(regions: Region[]): [number, number] {
  const boite = boiteDe(regions);
  const N = 96;
  const dy = (boite.maxY - boite.minY) / N;
  if (!(dy > 0)) return [boite.minY, boite.maxY];
  // rang(y) = nombre d'horizontales sous y ; une arête croise celles comprises entre ses deux bouts
  const bascule = new Int32Array(N + 1);
  const rang = (y: number) => Math.max(0, Math.min(N, Math.ceil((y - boite.minY) / dy - 0.5)));
  const compter = (a: Anneau) => {
    for (let i = 0, j = a.length - 1; i < a.length; j = i++) {
      const p = rang(a[i].y);
      const q = rang(a[j].y);
      if (p === q) continue;
      bascule[Math.min(p, q)]++;
      bascule[Math.max(p, q)]--;
    }
  };
  for (const r of regions) {
    compter(r.ext);
    for (const t of r.trous) compter(t);
  }
  const futs = new Int32Array(N);
  let cumul = 0;
  let max = 0;
  for (let q = 0; q < N; q++) {
    cumul += bascule[q];
    futs[q] = cumul;
    max = Math.max(max, cumul);
  }
  let bas = 0;
  while (bas < N - 1 && futs[bas] < 0.5 * max) bas++;
  let haut = N - 1;
  while (haut > bas && futs[haut] < 0.5 * max) haut--;
  return [boite.minY + bas * dy, boite.minY + (haut + 1) * dy];
}

// ---------- entretoises le long d'une lisse ----------

/**
 * Où visser des entretoises sur une lisse, pour UNE île : là où la lisse
 * passe au cœur de sa matière (`tenables`), une par fût croisé, sans jamais
 * dépasser 150 mm entre deux quand la matière le permet, ni en serrer deux à
 * moins de 75 mm.
 */
function repartirSurLisse(tenables: Intervalles): number[] {
  const candidats: number[] = [];
  for (let i = 0; i + 1 < tenables.length; i += 2) {
    const a = tenables[i];
    const z = tenables[i + 1];
    if (z - a <= COUVERTURE) candidats.push((a + z) / 2);
    else {
      const nb = Math.ceil((z - a) / COUVERTURE) + 1;
      const marge = Math.min((z - a) / 6, DIAM_ENTRETOISE * 2);
      for (let k = 0; k < nb; k++) candidats.push(a + marge + (k * (z - a - 2 * marge)) / (nb - 1));
    }
  }
  if (candidats.length === 0) return [];
  const choisis = [candidats[0]];
  let i = 0;
  for (;;) {
    let suivant = -1;
    for (let j = i + 1; j < candidats.length; j++) {
      const d = candidats[j] - candidats[i];
      if (d < COUVERTURE / 2) continue;
      if (suivant < 0 || d <= COUVERTURE) suivant = j;
      if (d > COUVERTURE) break;
    }
    if (suivant < 0) break;
    choisis.push(candidats[suivant]);
    i = suivant;
  }
  return choisis;
}

// ---------- la pose ----------

/**
 * Pose la quincaillerie derrière des « îles » de matière (chaque île = une lettre ou un bloc de logo,
 * régions du repère de l'enseigne en mm, mur en z = 0, lettres vers +z).
 * Ajoute les maillages à `groupe`, pousse ce qu'il faudra libérer dans `jetables`.
 * Renvoie le déport réel du dos des lettres (z de leur face arrière) et de quoi faire le récapitulatif.
 *
 * Chaque maillage porte `userData.piece` : 'lisse', 'entretoise' ou 'tige'.
 */
export function poserFixations(groupe: THREE.Group, iles: Region[], o: OptionsFixation, jetables: { dispose(): void }[]): PoseFixations {
  const pose: PoseFixations = { dosMm: 0, infos: { fixation: LIBELLES_FIXATION[o.type] }, nonTenues: [], enLAir: [], mots: [], lisses: [], points: [] };
  if (o.type === 'aplat' || iles.length === 0) return pose;
  const deport = o.deportMm > 0 ? o.deportMm : DEPORT_STANDARD;

  if (o.type === 'entretoises' || o.type === 'tiges') {
    const tige = o.type === 'tiges';
    const diam = tige ? Math.max(1, o.tigeDiamMm) : DIAM_ENTRETOISE;
    pose.dosMm = deport;
    iles.forEach((ile, i) => {
      const pts = placerPoints([ile], diam);
      if (pts.length === 0) pose.nonTenues.push(i);
      for (const p of pts) pose.points.push({ x: p.x, y: p.y, diamMm: diam, ile: i, z0: 0, z1: deport, piece: tige ? 'tige' : 'entretoise', sur: 'mur' });
    });
    pose.enLAir = [...pose.nonTenues];
  } else {
    poserSurLisses(pose, iles, o, deport);
  }

  // --- maillages ---
  if (pose.lisses.length) {
    // les lisses sont PEINTES (couleur de façade)
    const peinture = matAluLaque(o.couleurLisse);
    jetables.push(peinture);
    for (const L of pose.lisses) {
      const s = L.sectionMm;
      const geo = extruder(rectangle({ minX: L.x0, minY: L.y - s / 2, maxX: L.x1, maxY: L.y + s / 2 }), 0, s, CHANFREIN_LISSE);
      jetables.push(geo);
      const barre = new THREE.Mesh(geo, peinture);
      barre.castShadow = true;
      barre.receiveShadow = true;
      barre.userData.piece = 'lisse';
      groupe.add(barre);
    }
  }
  if (pose.points.length) {
    // entretoises et tiges restent des pièces de métal
    const metal = matInox();
    jetables.push(metal);
    const cylindres = new Map<string, THREE.BufferGeometry>();
    for (const p of pose.points) {
      const longueur = Math.max(1, p.z1 - p.z0);
      const cle = `${p.diamMm}/${longueur}`;
      let geo = cylindres.get(cle);
      if (!geo) {
        // le cylindre naît selon y : on le couche selon z (mur → lettres)
        geo = new THREE.CylinderGeometry(p.diamMm / 2, p.diamMm / 2, longueur, p.diamMm > 5 ? 20 : 12).rotateX(Math.PI / 2);
        cylindres.set(cle, geo);
        jetables.push(geo);
      }
      const pied = new THREE.Mesh(geo, metal);
      pied.position.set(p.x, p.y, (p.z0 + p.z1) / 2);
      pied.castShadow = true;
      pied.receiveShadow = true;
      pied.userData.piece = p.piece;
      groupe.add(pied);
    }
  }

  // --- récapitulatif ---
  const nb = (piece: PointFixe['piece']) => pose.points.filter((p) => p.piece === piece).length;
  pose.infos.deport = pose.dosMm;
  if (nb('entretoise')) pose.infos.entretoises = nb('entretoise');
  if (nb('tige')) pose.infos.tiges = nb('tige');
  if (pose.lisses.length) {
    pose.infos.lisses = pose.lisses.length;
    pose.infos.mots = pose.mots.length;
    pose.infos.longueurLisses = Math.round(pose.lisses.reduce((s, L) => s + L.x1 - L.x0, 0));
  }
  if (pose.nonTenues.length) pose.infos.nonTenues = pose.nonTenues.length;
  if (pose.enLAir.length) pose.infos.sansFixation = pose.enLAir.length;
  return pose;
}

/** Lisses par mot ; lettres collées dessus, ou tenues par des entretoises vissées sur les lisses */
function poserSurLisses(pose: PoseFixations, iles: Region[], o: OptionsFixation, deport: number): void {
  const s = Math.max(5, o.sectionLisseMm);
  const surEntretoises = o.type === 'entretoisesSurLisses';
  // collées : le dos des lettres est sur la lisse ; sur entretoises : il faut de la place devant (GraphiDesk : section + 30)
  const dos = surEntretoises ? Math.max(deport, s + DEPORT_STANDARD) : s;
  pose.dosMm = dos;
  pose.mots = grouperMots(iles);
  const boites = iles.map((r) => boiteDe([r]));
  const tenue = new Uint8Array(iles.length);
  const rayon = DIAM_ENTRETOISE / 2;
  // une lettre tient à une lisse si elle la recouvre sur une vraie surface, pas si elle l'effleure
  const contactMini = (s / 3) * (s / 3);
  const coeurs = new Map<number, Region[]>();
  const coeurDe = (i: number): Region[] => {
    let c = coeurs.get(i);
    if (!c) {
      c = retrecir([iles[i]], rayon + GARDE);
      if (c.length === 0) c = retrecir([iles[i]], rayon);
      coeurs.set(i, c);
    }
    return c;
  };

  pose.mots.forEach((mot, m) => {
    const [bas, haut] = mot.corps;
    const hCorps = haut - bas;
    // un mot plus petit que la lisse : elle dépasserait des lettres
    if (hCorps < s) return;
    // pas plus de lisses que le corps n'en loge (25 % de jour entre deux au moins)
    const nb = Math.max(1, Math.min(Math.round(o.nbLisses) || 1, Math.floor(hCorps / (1.25 * s))));
    // la lisse reste derrière le corps (retrait d'une demi-section au moins) et deux lisses ne se touchent pas
    const retrait = Math.min(Math.max((hCorps * o.retraitLissePct) / 100, s / 2), (hCorps - (nb - 1) * 1.25 * s) / 2);
    for (let k = 0; k < nb; k++) {
      // GraphiDesk : première lisse au retrait, dernière au retrait opposé, les autres réparties
      const t = nb === 1 ? 0.5 : k / (nb - 1);
      const y = bas + retrait + t * Math.max(0, hCorps - 2 * retrait);
      const rangs = [-0.48, -0.24, 0, 0.24, 0.48].map((q) => y + q * s);
      // étendue de la lisse : de la première à la dernière lettre portée, bouts cachés derrière leur matière
      let x0 = Infinity;
      let x1 = -Infinity;
      const pieds: PointFixe[] = [];
      const portees: number[] = [];
      for (const i of mot.indices) {
        if (boites[i].maxY <= y - s / 2 || boites[i].minY >= y + s / 2) continue;
        let contact = 0;
        let appui: Intervalles | null = null;
        let gauche = Infinity;
        let droite = -Infinity;
        for (const yr of rangs) {
          const c = cordes([iles[i]], yr);
          contact += longueurDe(c);
          appui = appui ? croiser(appui, c) : c;
          if (c.length) {
            gauche = Math.min(gauche, c[0]);
            droite = Math.max(droite, c[c.length - 1]);
          }
        }
        contact *= s / rangs.length;
        if (contact < contactMini) continue;
        if (surEntretoises) {
          // l'entretoise se visse sur la face avant de la lisse : son axe d'abord, sinon ailleurs sur sa hauteur
          const jeu = s / 2 - rayon - 1;
          let tenables: Intervalles = [];
          let yPied = y;
          for (const dy of jeu > 0 ? [0, jeu / 2, -jeu / 2, jeu, -jeu] : [0]) {
            tenables = cordes(coeurDe(i), y + dy);
            if (tenables.length) {
              yPied = y + dy;
              break;
            }
          }
          const xs = repartirSurLisse(tenables);
          if (xs.length === 0) continue;
          for (const x of xs) pieds.push({ x, y: yPied, diamMm: DIAM_ENTRETOISE, ile: i, z0: s, z1: dos, piece: 'entretoise', sur: 'lisse' });
          // la lisse va au moins sous ses entretoises
          x0 = Math.min(x0, xs[0] - rayon - GARDE);
          x1 = Math.max(x1, xs[xs.length - 1] + rayon + GARDE);
        }
        // là où toute la section de la lisse est derrière la matière : son bout ne se voit pas de face
        const a = appui && appui.length ? appui : null;
        x0 = Math.min(x0, a ? a[0] + GARDE : gauche);
        x1 = Math.max(x1, a ? a[a.length - 1] - GARDE : droite);
        portees.push(i);
      }
      if (portees.length === 0 || !(x1 > x0)) continue;
      pose.lisses.push({ mot: m, x0, x1, y, sectionMm: s });
      pose.points.push(...pieds);
      for (const i of portees) tenue[i] = 1;
    }
  });

  // ce qu'aucune lisse ne croise (point d'un i, accent, apostrophe) : signalé, et repris au mur
  const obstacles = pose.lisses.flatMap((L) => rectangle({ minX: L.x0 - rayon, minY: L.y - s / 2 - rayon, maxX: L.x1 + rayon, maxY: L.y + s / 2 + rayon }));
  iles.forEach((ile, i) => {
    if (tenue[i]) return;
    pose.nonTenues.push(i);
    let pts: Pt[] = [];
    if (o.reprendreAuMur !== false) {
      // une entretoise au mur ne traverse pas une lisse
      const libre = obstacles.length ? soustraire([ile], obstacles) : [ile];
      pts = placerPoints(libre, DIAM_ENTRETOISE);
    }
    if (pts.length === 0) pose.enLAir.push(i);
    for (const p of pts) pose.points.push({ x: p.x, y: p.y, diamMm: DIAM_ENTRETOISE, ile: i, z0: 0, z1: dos, piece: 'entretoise', sur: 'mur' });
  });
  const reprises = pose.nonTenues.length - pose.enLAir.length;
  if (reprises) pose.infos.reprisesAuMur = reprises;
  if (surEntretoises) pose.infos.entretoiseSurLisse = dos - s;
}
