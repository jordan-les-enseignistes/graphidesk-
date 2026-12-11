// ============================================================
// Recette : néon LED flexible
// ============================================================
// Un tube lumineux souple suit le dessin, posé sur une plaque de plexi (ou
// fixé au mur). Savoir-faire repris de l'atelier (maquette « Néon Flex ») :
//   - tracé « contour » : le tube longe le contour de chaque forme (double
//     trait) ; tracé « simple » : un seul tube au cœur de chaque trait ;
//   - tube Ø 10,6 mm, cœur presque blanc, gaine de la teinte, lueur autour ;
//   - plaque de plexi : rectangulaire ou découpée à la forme, avec un débord
//     de 12 % de la hauteur du tracé ; entretoises Ø 9 mm, déport 30 mm ;
//   - deux couleurs : chaque couleur a son tube et sa lueur, sur UNE plaque.
//
// Le tracé « contour » :
//   le tube est rentré d'un demi-diamètre dans la forme. Là où le trait est
//   trop étroit pour deux tubes côte à côte (moins de 2 diamètres), ils sont
//   remplacés par UN tube au milieu du trait : deux tubes ne se chevauchent
//   donc jamais.
// Le tracé « simple » :
//   l'axe de chaque trait (squelette). Une forme PLEINE et large (un disque,
//   un losange, le point d'un i) n'a pas d'axe qui la représente : elle est
//   suivie par son contour.
//
// La lumière : le tube émet (cœur blanc de face, gaine teintée sur ses bords),
// il éblouit (lueur autour de lui), et sa silhouette éclaire VRAIMENT le mur et
// la plaque par la carte de lumière — de près (lueur de contact) et de loin
// (nappe). Deux couleurs voisines se mélangent là où leurs lueurs se rejoignent.
import * as THREE from 'three';
import type { Dessin } from '../dessin';
import { type Boite, type Pt, type Region, aire, aireAnneau, boiteDe, contient, decaler, intersecter, rectangle, soustraire, tracerTrait, transformer, unir, unirBoites } from '../geometrie/polygones';
import { type Squelette, alleger, lisser, longueurChemin, reechantillonner, squelette } from '../geometrie/squelette';
import { aplat, extruder } from '../geometrie/volumes';
import { couleurMoyenne, matInox, matLumineux } from '../matieres';
import type { Emission } from '../scene/eblouissement';
import { fondDuDessin } from './caisson';
import { type Enseigne, type SourceLumiere, marquerEmission } from './types';

export interface OptionsNeon {
  /** hauteur de lettre (texte) ou hauteur de l'enseigne (logo), en mm */
  hauteurMm: number;
  /** 'contour' : le tube suit le CONTOUR de chaque forme ; 'simple' : un seul tube au cœur de chaque trait (lettre « bâton ») */
  trace: 'contour' | 'simple';
  /** diamètre du tube, en mm */
  diametreMm: number;
  /** couleur de la lumière */
  couleur: string;
  /** seconde couleur (néon bicolore) et rangs des pièces du dessin qui la portent */
  couleur2: string | null;
  zones2: number[];
  allume: boolean;
  /** 0,2 à 2 */
  intensite: number;
  /** 'plaque' : plaque rectangulaire (marge de 12 % autour du tracé) ; 'forme' : plaque découpée en suivant le tracé ; 'aucun' : tubes fixés au mur */
  support: 'plaque' | 'forme' | 'aucun';
  /** 'transparent' (plexi incolore) ou une couleur « #rrggbb » (plexi noir, blanc…) */
  couleurPlaque: string;
  /** plaque décollée du mur par des entretoises (sinon plaquée) */
  entretoises: boolean;
  /**
   * plaque suspendue par deux filins d'acier (vitrine) : elle pend devant le mur,
   * sans entretoises ; l'emporte sur `entretoises`. Sans plaque, ignoré (les tubes restent au mur).
   */
  filins: boolean;
  /** épaisseur de la plaque de plexi, en mm (3, 5 ou 8) */
  epaisseurPlaqueMm: number;
  /** débord de la plaque autour du tracé, en % de la hauteur du tracé */
  margePct: number;
}

/** Teintes classiques d'un néon (nuancier de l'atelier) */
export const TEINTES_NEON: { nom: string; couleur: string }[] = [
  { nom: 'Rose', couleur: '#ff3eb5' },
  { nom: 'Rouge', couleur: '#ff3c3c' },
  { nom: 'Orange', couleur: '#ff8c28' },
  { nom: 'Jaune', couleur: '#ffc93c' },
  { nom: 'Vert', couleur: '#3cff96' },
  { nom: 'Bleu', couleur: '#3cb4ff' },
  { nom: 'Violet', couleur: '#b26bff' },
  { nom: 'Blanc chaud', couleur: '#ffdca0' },
  { nom: 'Blanc froid', couleur: '#e6f0ff' },
];

/** Épaisseurs de plexi transparent de l'atelier, en mm */
export const EPAISSEURS_PLAQUE = [3, 5, 8];

export const NEON_DEFAUT: OptionsNeon = {
  hauteurMm: 300,
  trace: 'contour',
  diametreMm: 10.6,
  couleur: '#ff3eb5',
  couleur2: null,
  zones2: [],
  allume: true,
  intensite: 1,
  support: 'plaque',
  couleurPlaque: 'transparent',
  entretoises: true,
  filins: false,
  epaisseurPlaqueMm: 5,
  margePct: 12,
};

/** Entretoises : mêmes cotes que pour les lettres découpées */
const DIAM_ENTRETOISE = 9;
const DEPORT = 30;
/** Tête de l'entretoise, devant la plaque (Ø de la maquette de l'atelier) ; son épaisseur reste à confirmer */
const DIAM_TETE = 15;
const EPAISSEUR_TETE = 3;
/** Suspendu (vitrine) : écart entre le mur et le dos de la plaque — à confirmer par l'atelier */
const ECART_SUSPENDU = 150;
/** Filin d'acier Ø 1,5 mm, visible sur 1,2 m au-dessus de la plaque (il vient du plafond) — à confirmer */
const DIAM_FILIN = 1.5;
const HAUTEUR_FILIN = 1200;
/** Serre-câble sur la plaque : Ø 8 × 14 mm — à confirmer */
const DIAM_SERRE = 8;
const LONG_SERRE = 14;

/** Une forme plus large que cette part de la hauteur n'est pas un trait : elle est suivie par son contour */
const PART_LARGE = 0.34;
/** Côtés de la section du tube */
const COTES = 10;

// --- lumière (1 = blanc de l'écran) ---
/** émission du tube lui-même */
const FORCE_TUBE = 2.1;
/** émission comptée pour l'éblouissement */
const FORCE_ECLAT = 3.8;
/** luminance prêtée au tube quand il éclaire un plan : de tout près, à quelques diamètres, en nappe */
const LUEUR_CONTACT = 2.8;
const LUEUR_PROCHE = 2.0;
const LUEUR_NAPPE = 1.1;

interface Chemin {
  points: Pt[];
  ferme: boolean;
}

export interface TrajetNeon extends Chemin {
  /** 0 = couleur principale, 1 = seconde couleur */
  teinte: 0 | 1;
}

export interface TraceNeon {
  /** axes des tubes, en mm, dessin centré sur l'origine */
  trajets: TrajetNeon[];
  /** toutes les formes suivies, réunies */
  pleins: Region[];
  /** nombre de formes pleines suivies par leur contour alors que le tracé demandé était « simple » */
  replis: number;
  /** vrai si le dessin avait un fond (grande forme derrière tout le reste), laissé de côté */
  fondIgnore: boolean;
}

// ------------------------------------------------------------
// Tracé : des formes du dessin aux axes des tubes
// ------------------------------------------------------------

const seCroisent = (a: Boite, b: Boite, marge = 0) => a.minX <= b.maxX + marge && a.maxX >= b.minX - marge && a.minY <= b.maxY + marge && a.maxY >= b.minY - marge;

/** Largeur moyenne du trait d'une forme : 2 × aire / périmètre */
function largeurDeTrait(regions: Region[]): number {
  let perimetre = 0;
  for (const r of regions) {
    perimetre += longueurChemin(r.ext, true);
    for (const t of r.trous) perimetre += longueurChemin(t, true);
  }
  return (2 * aire(regions)) / Math.max(perimetre, 1e-6);
}

/**
 * Contours allégés (écart maxi `tolerance`). Les lettres d'une police arrivent
 * découpées très fin ; les décalages de Clipper coûtent alors dix fois plus
 * cher, pour un tube qui n'en est pas plus juste.
 */
function simplifier(regions: Region[], tolerance: number): Region[] {
  return regions.map((r) => ({ ext: alleger(r.ext, true, tolerance), trous: r.trous.map((t) => alleger(t, true, tolerance)).filter((t) => t.length >= 3) })).filter((r) => r.ext.length >= 3);
}

/**
 * Deux pièces qui ne font que se frôler (le pied d'un L sous celui d'un A)
 * restent deux pièces : celle du dessous est rognée d'un cheveu. Deux lettres
 * d'une écriture liée, elles, se recouvrent d'une vraie largeur de trait et
 * ne font qu'un tracé.
 */
function separerLesFrolements(pieces: Region[][], d: number): Region[][] {
  const boites = pieces.map((p) => boiteDe(p));
  const largeurs = pieces.map((p) => largeurDeTrait(p));
  const sortie = pieces.slice();
  for (let i = 0; i < sortie.length; i++) {
    for (let j = i + 1; j < sortie.length; j++) {
      if (!seCroisent(boites[i], boites[j], 0.5)) continue;
      const voisine = decaler(sortie[j], 0.4);
      const commun = intersecter(sortie[i], voisine);
      if (commun.length === 0) continue;
      if (largeurDeTrait(commun) < 0.35 * Math.min(largeurs[i], largeurs[j])) sortie[i] = soustraire(sortie[i], decaler(sortie[j], Math.max(0.8, 0.15 * d)));
    }
  }
  return sortie;
}

/** L'axe d'une île ; au-delà de `limite` de demi-largeur, la forme n'est pas un trait et son axe n'est pas cherché */
function axeDe(ile: Region, d: number, hauteur: number, limite?: number): Squelette {
  // la largeur moyenne du trait fixe la finesse de la trame
  const largeur = largeurDeTrait([ile]);
  const b = boiteDe([ile]);
  let pas = Math.min(Math.max(largeur / 14, hauteur / 400), hauteur / 110);
  pas = Math.max(pas, Math.sqrt(((b.maxX - b.minX) * (b.maxY - b.minY)) / 700000));
  return squelette(ile, { pas, garde: d / 2, lissage: 0.6 * d, rayonLimite: limite });
}

/** Portion d'un chemin ouvert, entre deux abscisses */
function portion(points: Pt[], debut: number, fin: number): Pt[] {
  const sortie: Pt[] = [];
  let s = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const l = Math.hypot(b.x - a.x, b.y - a.y);
    if (l <= 0) continue;
    const s0 = s;
    const s1 = s + l;
    if (s1 >= debut && s0 <= fin) {
      const t0 = Math.max(0, (debut - s0) / l);
      const t1 = Math.min(1, (fin - s0) / l);
      if (sortie.length === 0) sortie.push({ x: a.x + (b.x - a.x) * t0, y: a.y + (b.y - a.y) * t0 });
      sortie.push({ x: a.x + (b.x - a.x) * t1, y: a.y + (b.y - a.y) * t1 });
    }
    s = s1;
  }
  return sortie;
}

/**
 * Les parties d'un axe où le trait est trop étroit pour deux tubes côte à côte
 * (demi-largeur < 1 diamètre) : elles reçoivent UN tube. Du côté où le trait
 * s'élargit, le tube s'arrête sur la boucle de la partie large.
 */
function partiesFines(sk: Squelette, d: number): Chemin[] {
  const sortie: Chemin[] = [];
  for (const b of sk.branches) {
    const n = b.points.length;
    if (n < 2) continue;
    const fin = b.rayons.map((r) => r < d);
    if (fin.every((f) => f)) {
      if (longueurChemin(b.points, b.ferme) >= 2 * d) sortie.push({ points: b.points, ferme: b.ferme });
      continue;
    }
    // une boucle est lue à partir d'un point large : ses parties fines sont alors d'un seul tenant
    let points = b.points;
    let fins = fin;
    if (b.ferme) {
      const depart = fin.findIndex((f) => !f);
      points = [...b.points.slice(depart), ...b.points.slice(0, depart), b.points[depart]];
      fins = [...fin.slice(depart), ...fin.slice(0, depart), false];
    }
    let i = 0;
    while (i < points.length) {
      if (!fins[i]) {
        i++;
        continue;
      }
      let j = i;
      while (j + 1 < points.length && fins[j + 1]) j++;
      const morceau = points.slice(Math.max(0, i - 1), Math.min(points.length, j + 2));
      const longueur = longueurChemin(morceau, false);
      if (longueur >= 2 * d) {
        // côté coupé : le tube rejoint l'axe de la boucle voisine, un demi-diamètre plus loin
        const coupeDebut = i > 0 ? d / 2 : 0;
        const coupeFin = j < points.length - 1 ? d / 2 : 0;
        const p = portion(morceau, coupeDebut, longueur - coupeFin);
        if (p.length >= 2) sortie.push({ points: p, ferme: false });
      }
      i = j + 1;
    }
  }
  return sortie;
}

/** Le tube qui longe le contour d'une île, et ce qu'il laisse de côté */
function cheminsContour(ile: Region, d: number, hauteur: number): Chemin[] {
  // cœur : là où deux tubes tiennent côte à côte ; l'axe du tube est à un demi-diamètre du bord
  const coeur = simplifier(decaler([ile], -d), 0.025 * d);
  const lit = decaler(coeur, d / 2);
  const sortie: Chemin[] = [];
  for (const r of lit) {
    for (const anneau of [r.ext, ...r.trous]) {
      // coins adoucis : un tube souple ne se plie pas à angle vif
      const points = lisser(reechantillonner(anneau, true, d / 4), true, 2.2);
      if (points.length >= 3) sortie.push({ points, ferme: true });
    }
  }
  // parties trop étroites pour deux tubes : un seul, au milieu (cherchées sur l'axe de la forme)
  sortie.push(...partiesFines(axeDe(ile, d, hauteur, 25 * d), d));
  if (sortie.length === 0) {
    // forme trop petite pour une boucle : un point lumineux
    const b = boiteDe([ile]);
    sortie.push({ points: [{ x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 }], ferme: false });
  }
  return sortie;
}

/** Le tube au cœur du trait ; une forme pleine et large est suivie par son contour */
function cheminsSimple(ile: Region, d: number, hauteur: number, compteur: { replis: number }): Chemin[] {
  const sk = axeDe(ile, d, hauteur, (PART_LARGE / 2) * hauteur);
  // un trait : pas trop large, et au moins 1,8 fois plus long que large
  if (!sk.tropLarge && sk.branches.length > 0 && sk.longueur + 2 * sk.rayonMax >= 1.8 * 2 * sk.rayonMax) return sk.branches.map((b) => ({ points: b.points, ferme: b.ferme }));
  compteur.replis++;
  return cheminsContour(ile, d, hauteur);
}

/** Retire d'un chemin (échantillonné serré) ce qui passe dans la zone interdite */
function hors(c: Chemin, interdit: Region[], d: number): Chemin[] {
  const dedans = c.points.map((p) => contient(interdit, p));
  if (!dedans.some((x) => x)) return [c];
  let points = c.points;
  let masque = dedans;
  if (c.ferme) {
    const depart = dedans.findIndex((x) => x);
    points = [...c.points.slice(depart), ...c.points.slice(0, depart)];
    masque = [...dedans.slice(depart), ...dedans.slice(0, depart)];
  }
  const sortie: Chemin[] = [];
  let courant: Pt[] = [];
  for (let i = 0; i <= points.length; i++) {
    if (i < points.length && !masque[i]) {
      courant.push(points[i]);
      continue;
    }
    if (courant.length >= 2 && longueurChemin(courant, false) >= d) sortie.push({ points: courant, ferme: false });
    courant = [];
  }
  return sortie;
}

/**
 * Un trou plus petit qu'un tube n'est pas un trou pour le néon. Deux lettres
 * liées laissent parfois entre elles une poche de quelques millimètres : le
 * tracé en ferait le tour par une boucle minuscule.
 */
function sansPetitsTrous(regions: Region[], d: number): Region[] {
  return regions.map((r) => ({ ext: r.ext, trous: r.trous.filter((t) => aireAnneau(t) >= d * d) }));
}

const traces = new WeakMap<Dessin, Map<string, TraceNeon>>();

/**
 * Les axes des tubes d'un dessin. Le résultat est gardé en mémoire : changer la
 * couleur, l'allumage ou la plaque ne recalcule pas le tracé.
 */
export function tracerNeon(dessin: Dessin, o: Pick<OptionsNeon, 'hauteurMm' | 'trace' | 'diametreMm' | 'couleur2' | 'zones2'>): TraceNeon {
  const bicolore = !!o.couleur2 && o.zones2.length > 0;
  const cle = [o.hauteurMm, o.trace, o.diametreMm, bicolore ? [...o.zones2].sort((a, b) => a - b).join(',') : ''].join('|');
  let parDessin = traces.get(dessin);
  if (!parDessin) traces.set(dessin, (parDessin = new Map()));
  const connu = parDessin.get(cle);
  if (connu) return connu;

  const k = o.hauteurMm / dessin.hauteurRef;
  const d = o.diametreMm;
  // le fond d'un logo (grande forme derrière tout le reste) n'est pas un trait à suivre
  const fond = fondDuDessin(dessin);
  /** écart toléré entre un axe de tube et sa version allégée ; les formes, elles, le sont un peu plus (le tube est lissé ensuite) */
  const tolerance = Math.max(0.05, d * 0.012);
  const toleranceForme = Math.max(0.1, d * 0.025);
  // une FORME = tout ce qui a la même couleur dans le dessin (des lettres qui se touchent ne font qu'un tracé)
  const groupes = new Map<string, { teinte: 0 | 1; rang: number; regions: Region[][] }>();
  for (const p of dessin.pieces) {
    if (p === fond) continue;
    const teinte = bicolore && o.zones2.includes(p.rang) ? 1 : 0;
    const nom = teinte + p.couleur;
    let g = groupes.get(nom);
    if (!g) groupes.set(nom, (g = { teinte, rang: p.rang, regions: [] }));
    g.rang = Math.max(g.rang, p.rang);
    g.regions.push(unir(simplifier(transformer(p.regions, k), toleranceForme)));
  }
  const formes = [...groupes.values()]
    .sort((a, b) => a.rang - b.rang)
    .map((g) => {
      const plein = sansPetitsTrous(unir(...separerLesFrolements(g.regions, d)), d);
      return { teinte: g.teinte, plein, boite: boiteDe(plein) };
    })
    .filter((f) => f.plein.length > 0);

  const trajets: TrajetNeon[] = [];
  const compteur = { replis: 0 };
  formes.forEach((forme, i) => {
    // ce qui est posé PAR-DESSUS cette forme la cache : son tube s'y arrête, et la limite commune n'est suivie qu'une fois
    const dessus = formes.slice(i + 1).filter((f) => seCroisent(f.boite, forme.boite, d));
    const couvert = dessus.length ? unir(...dessus.map((f) => f.plein)) : [];
    const interdit = couvert.length ? decaler(couvert, d / 2) : [];
    let chemins: Chemin[] = [];
    if (o.trace === 'contour') {
      const iles = couvert.length ? sansPetitsTrous(unir(forme.plein, couvert), d) : forme.plein;
      for (const ile of iles) chemins.push(...cheminsContour(ile, d, o.hauteurMm));
    } else {
      for (const ile of forme.plein) chemins.push(...cheminsSimple(ile, d, o.hauteurMm, compteur));
    }
    if (interdit.length) chemins = chemins.flatMap((c) => hors(c, interdit, d));
    for (const c of chemins) trajets.push({ points: alleger(c.points, c.ferme, tolerance), ferme: c.ferme && c.points.length >= 3, teinte: forme.teinte });
  });

  const trace: TraceNeon = { trajets, pleins: unir(...formes.map((f) => f.plein)), replis: compteur.replis, fondIgnore: !!fond };
  // on ne garde que les derniers réglages essayés (un curseur de hauteur en fait défiler beaucoup)
  if (parDessin.size >= 8) parDessin.delete(parDessin.keys().next().value as string);
  parDessin.set(cle, trace);
  return trace;
}

// ------------------------------------------------------------
// Tubes : une section ronde balayée le long de chaque axe
// ------------------------------------------------------------

/**
 * Volume des tubes : section ronde, anneaux posés sur la bissectrice de
 * chaque pli (le tube garde son diamètre dans les courbes), bouts fermés par
 * une calotte. L'axe est à la cote `z`.
 */
function geometrieTubes(chemins: Chemin[], rayon: number, z: number): THREE.BufferGeometry {
  const positions: number[] = [];
  const normales: number[] = [];
  const indices: number[] = [];
  const cos: number[] = [];
  const sin: number[] = [];
  for (let j = 0; j < COTES; j++) {
    cos.push(Math.cos((j / COTES) * Math.PI * 2));
    sin.push(Math.sin((j / COTES) * Math.PI * 2));
  }
  /** un anneau autour de (cx, cy), dans le plan de normale t ; `axial` incline sa normale le long du tube (calottes) */
  const anneau = (cx: number, cy: number, tx: number, ty: number, rho: number, onglet: number, axial: number): number => {
    const premier = positions.length / 3;
    const radial = Math.sqrt(Math.max(0, 1 - axial * axial));
    for (let j = 0; j < COTES; j++) {
      // repère de la section : N = t tourné d'un quart de tour, Z = vers l'avant
      const nx = -ty * cos[j];
      const ny = tx * cos[j];
      positions.push(cx + nx * rho * onglet, cy + ny * rho * onglet, z + sin[j] * rho);
      normales.push(nx * radial + tx * axial, ny * radial + ty * axial, sin[j] * radial);
    }
    return premier;
  };
  const relier = (a: number, b: number): void => {
    for (let j = 0; j < COTES; j++) {
      const j1 = (j + 1) % COTES;
      indices.push(a + j, a + j1, b + j, a + j1, b + j1, b + j);
    }
  };
  const pole = (x: number, y: number, tx: number, ty: number, sens: number): number => {
    positions.push(x, y, z);
    normales.push(tx * sens, ty * sens, 0);
    return positions.length / 3 - 1;
  };

  for (const chemin of chemins) {
    // points confondus retirés ; un point seul devient une perle
    let pts = chemin.points.filter((p, i, t) => i === 0 || Math.hypot(p.x - t[i - 1].x, p.y - t[i - 1].y) > 1e-4);
    let ferme = chemin.ferme && pts.length >= 3;
    if (ferme && Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y) < 1e-4) pts = pts.slice(0, -1);
    if (pts.length === 1) pts = [{ x: pts[0].x - 0.01, y: pts[0].y }, { x: pts[0].x + 0.01, y: pts[0].y }];
    if (pts.length < 2) continue;
    if (pts.length < 3) ferme = false;
    const n = pts.length;
    const direction = (a: Pt, b: Pt): [number, number] => {
      const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      return [(b.x - a.x) / l, (b.y - a.y) / l];
    };
    const anneaux: number[] = [];
    let t0: [number, number] = [1, 0];
    let tn: [number, number] = [1, 0];
    for (let i = 0; i < n; i++) {
      const avant = ferme || i > 0 ? direction(pts[(i - 1 + n) % n], pts[i]) : null;
      const apres = ferme || i < n - 1 ? direction(pts[i], pts[(i + 1) % n]) : null;
      let tx = (avant?.[0] ?? 0) + (apres?.[0] ?? 0);
      let ty = (avant?.[1] ?? 0) + (apres?.[1] ?? 0);
      const l = Math.hypot(tx, ty);
      let onglet = 1;
      if (l < 1e-6) {
        // demi-tour sur place : on garde la direction d'arrivée
        [tx, ty] = (avant ?? apres) as [number, number];
      } else {
        tx /= l;
        ty /= l;
        // l'anneau est sur la bissectrice du pli : il est étiré pour que le tube garde son diamètre
        if (avant && apres) onglet = Math.min(1.5, 1 / Math.max(0.05, tx * apres[0] + ty * apres[1]));
      }
      if (i === 0) t0 = [tx, ty];
      if (i === n - 1) tn = [tx, ty];
      anneaux.push(anneau(pts[i].x, pts[i].y, tx, ty, rayon, onglet, 0));
    }
    for (let i = 0; i + 1 < n; i++) relier(anneaux[i], anneaux[i + 1]);
    if (ferme) {
      relier(anneaux[n - 1], anneaux[0]);
      continue;
    }
    // calottes : deux anneaux puis le pôle, à chaque bout
    const CALOTTE = [Math.PI / 6, Math.PI / 3];
    let precedent = anneaux[0];
    for (const phi of CALOTTE) {
      const a = anneau(pts[0].x - t0[0] * rayon * Math.sin(phi), pts[0].y - t0[1] * rayon * Math.sin(phi), t0[0], t0[1], rayon * Math.cos(phi), 1, -Math.sin(phi));
      relier(a, precedent);
      precedent = a;
    }
    const debut = pole(pts[0].x - t0[0] * rayon, pts[0].y - t0[1] * rayon, t0[0], t0[1], -1);
    for (let j = 0; j < COTES; j++) indices.push(debut, precedent + ((j + 1) % COTES), precedent + j);
    precedent = anneaux[n - 1];
    for (const phi of CALOTTE) {
      const a = anneau(pts[n - 1].x + tn[0] * rayon * Math.sin(phi), pts[n - 1].y + tn[1] * rayon * Math.sin(phi), tn[0], tn[1], rayon * Math.cos(phi), 1, Math.sin(phi));
      relier(precedent, a);
      precedent = a;
    }
    const bout = pole(pts[n - 1].x + tn[0] * rayon, pts[n - 1].y + tn[1] * rayon, tn[0], tn[1], 1);
    for (let j = 0; j < COTES; j++) indices.push(precedent + j, precedent + ((j + 1) % COTES), bout);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normales, 3));
  geo.setIndex(indices);
  return geo;
}

/** Chant d'une plaque : une bande entre deux cotes, le long de chaque contour */
function geometrieChant(regions: Region[], z0: number, z1: number): THREE.BufferGeometry {
  const positions: number[] = [];
  const normales: number[] = [];
  for (const r of regions) {
    for (const a of [r.ext, ...r.trous]) {
      for (let i = 0, j = a.length - 1; i < a.length; j = i++) {
        const p = a[j];
        const q = a[i];
        const l = Math.hypot(q.x - p.x, q.y - p.y) || 1;
        // contour extérieur dans le sens positif : la matière est à gauche, l'extérieur à droite
        const nx = (q.y - p.y) / l;
        const ny = -(q.x - p.x) / l;
        positions.push(p.x, p.y, z0, q.x, q.y, z0, q.x, q.y, z1, p.x, p.y, z0, q.x, q.y, z1, p.x, p.y, z1);
        for (let s = 0; s < 6; s++) normales.push(nx, ny, 0);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normales, 3));
  return geo;
}

// ------------------------------------------------------------
// Matières
// ------------------------------------------------------------

/**
 * Tube allumé. De face on regarde le cœur du tube : presque blanc. Sur ses
 * bords on ne voit que la gaine : la teinte franche. Le dosage suit donc
 * l'angle sous lequel chaque point du tube est vu, d'où qu'on regarde.
 */
function matTubeAllume(teinte: string, intensite: number): { materiau: THREE.MeshStandardMaterial; emission: Emission } {
  const { materiau, emission } = matLumineux(teinte, FORCE_TUBE * intensite);
  materiau.roughness = 0.4;
  materiau.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      /* glsl */ `#include <emissivemap_fragment>
      {
        float face = saturate(dot(normalize(normal), normalize(vViewPosition)));
        float blanc = max(totalEmissiveRadiance.r, max(totalEmissiveRadiance.g, totalEmissiveRadiance.b));
        vec3 gaine = totalEmissiveRadiance * mix(0.7, 1.0, smoothstep(0.0, 0.45, face));
        vec3 pastel = mix(gaine, vec3(blanc), 0.14 * smoothstep(0.4, 0.85, face));
        totalEmissiveRadiance = mix(pastel, vec3(blanc) * 1.25, 0.86 * smoothstep(0.85, 0.975, face));
      }`
    );
  };
  materiau.customProgramCacheKey = () => 'neon-tube';
  return { materiau, emission: { couleur: emission.couleur, intensite: FORCE_ECLAT * intensite } };
}

/** Tube éteint : gaine de silicone, blanc laiteux */
function matTubeEteint(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color: new THREE.Color('#f1f0ea'), roughness: 0.36, metalness: 0 });
}

/**
 * ⚠ Contournement. Pour l'éblouissement, la scène est redessinée avec tout ce
 * qui n'émet pas en NOIR OPAQUE : vu de dos, un plexi transparent y cacherait
 * les tubes qu'on voit pourtant à travers lui. Cette maille n'est donc pas
 * dessinée quand le moteur lui prête une autre matière que les siennes.
 * (La bonne place de cette règle est dans `Eblouissement.capturer` : voir le compte rendu.)
 */
function laisserPasserLaLueur(maille: THREE.Mesh): void {
  const siennes = new Set(Array.isArray(maille.material) ? maille.material : [maille.material]);
  maille.onBeforeRender = (_r, _s, _c, geometrie, materiau) => {
    geometrie.setDrawRange(0, siennes.has(materiau) ? Infinity : 0);
  };
  maille.onAfterRender = (_r, _s, _c, geometrie) => {
    geometrie.setDrawRange(0, Infinity);
  };
}

// ------------------------------------------------------------
// La recette
// ------------------------------------------------------------

export function neon(dessin: Dessin, o: OptionsNeon): Enseigne {
  const d = o.diametreMm;
  const r = d / 2;
  const trace = tracerNeon(dessin, o);
  const bicolore = !!o.couleur2 && o.zones2.length > 0;
  const teintes = [o.couleur, bicolore ? (o.couleur2 as string) : o.couleur];
  const allume = o.allume && o.intensite > 0;

  const groupe = new THREE.Group();
  const jetables: { dispose(): void }[] = [];
  const garder = <T extends { dispose(): void }>(x: T): T => {
    jetables.push(x);
    return x;
  };

  // --- silhouette des tubes (pour l'emprise et pour la lumière) ---
  const parTeinte = [0, 1].map((t) => trace.trajets.filter((x) => x.teinte === t));
  const rubans = parTeinte.map((liste) =>
    unir(
      ...liste.map((c) => {
        if (c.points.length < 2) {
          const p = c.points[0];
          return rectangle({ minX: p.x - r, minY: p.y - r, maxX: p.x + r, maxY: p.y + r }, r, 4);
        }
        // la lumière n'a pas besoin de la finesse du tube : silhouette allégée
        return tracerTrait(alleger(c.points, c.ferme, 0.06 * d), d, c.ferme, 'bevel', 'round');
      })
    )
  );
  const tousRubans = rubans[1].length ? unir(rubans[0], rubans[1]) : rubans[0];
  const boiteTubes = tousRubans.length ? boiteDe(tousRubans) : { minX: -r, minY: -r, maxX: r, maxY: r };

  // --- support ---
  const transparent = o.couleurPlaque === 'transparent';
  const avecPlaque = o.support !== 'aucun';
  const suspendu = avecPlaque && o.filins;
  const dos = suspendu ? ECART_SUSPENDU : avecPlaque && o.entretoises ? DEPORT : 0;
  const epaisseur = avecPlaque ? o.epaisseurPlaqueMm : 0;
  const zAxe = dos + epaisseur + r;
  const boiteFormes = trace.pleins.length ? unirBoites(boiteDe(trace.pleins), boiteTubes) : boiteTubes;
  const marge = (o.margePct / 100) * (boiteFormes.maxY - boiteFormes.minY);
  let plaque: Region[] = [];
  if (o.support === 'forme') {
    // la plaque suit le tracé, d'UNE seule pièce et sans poche : le creux entre deux lettres est comblé
    // (les formes sont allégées avant d'être grossies : à cette échelle leurs détails ne comptent plus,
    // et le décalage coûte plusieurs fois moins cher)
    const depart = Math.max(marge, d);
    const base = simplifier(
      trace.pleins.map((x) => ({ ext: x.ext, trous: [] })),
      Math.max(0.3, depart * 0.03)
    );
    for (let comble = depart; plaque.length !== 1 && comble <= depart * 8; comble *= 2) {
      const grossie = simplifier(decaler(base, marge + comble), Math.max(0.2, depart * 0.01));
      plaque = unir(decaler(grossie, -comble).map((x) => ({ ext: alleger(x.ext, true, 0.25), trous: [] })));
    }
  }
  if (o.support === 'plaque' || (o.support === 'forme' && plaque.length !== 1)) {
    plaque = rectangle({ minX: boiteFormes.minX - marge, minY: boiteFormes.minY - marge, maxX: boiteFormes.maxX + marge, maxY: boiteFormes.maxY + marge });
  }
  const boite = avecPlaque ? boiteDe(plaque) : boiteTubes;

  const enseigne: Enseigne = {
    groupe,
    boite,
    profondeurMm: Math.round((zAxe + r) * 10) / 10,
    lumieresMur: [],
    occulteursMur: [],
    recepteurs: [],
    projecteurs: [],
    jetables,
    infos: {},
  };

  // --- tubes ---
  const longueurs = parTeinte.map((liste) => liste.reduce((s, c) => s + longueurChemin(c.points, c.ferme), 0));
  const eteint = garder(matTubeEteint());
  parTeinte.forEach((liste, t) => {
    if (liste.length === 0) return;
    const geo = garder(geometrieTubes(liste, r, zAxe));
    let maille: THREE.Mesh;
    if (allume) {
      const lum = matTubeAllume(teintes[t], o.intensite);
      maille = new THREE.Mesh(geo, garder(lum.materiau));
      marquerEmission(maille, lum.emission);
    } else {
      maille = new THREE.Mesh(geo, eteint);
      maille.receiveShadow = true;
    }
    maille.castShadow = true;
    groupe.add(maille);
  });
  // les tubes masquent un peu de ciel au mur (sauf derrière une plaque opaque, qui le fait déjà)
  if (tousRubans.length && (!avecPlaque || transparent)) enseigne.occulteursMur.push({ regions: tousRubans, distanceMm: Math.max(1, zAxe - r * 0.5) });

  // lumière moyenne de l'enseigne (chant du plexi, nappe derrière une plaque opaque)
  const teinteMoyenne = couleurMoyenne([
    { couleur: teintes[0], poids: Math.max(1e-3, longueurs[0]) },
    { couleur: teintes[1], poids: longueurs[1] },
  ]);

  // --- plaque ---
  let nbEntretoises = 0;
  let nbFilins = 0;
  let facePlaque: THREE.MeshStandardMaterial | null = null;
  if (avecPlaque) {
    if (transparent) {
      // plexi incolore : on voit le mur à travers ; il se devine à sa tranche, à un léger voile et à ses reflets
      const corps = garder(new THREE.MeshStandardMaterial({ color: new THREE.Color('#f1f6f5'), roughness: 0.25, metalness: 0, transparent: true, opacity: 0.045, depthWrite: false, side: THREE.DoubleSide }));
      const chant = garder(new THREE.MeshStandardMaterial({ color: new THREE.Color('#dfeae7'), roughness: 0.32, metalness: 0, transparent: true, opacity: 0.62, side: THREE.DoubleSide }));
      const geoPlan = garder(aplat(plaque, 0));
      for (const [z, ordre] of [[dos, 1], [dos + epaisseur, 3]] as const) {
        const face = new THREE.Mesh(geoPlan, corps);
        face.position.z = z;
        face.renderOrder = ordre;
        laisserPasserLaLueur(face);
        groupe.add(face);
      }
      const tranche = new THREE.Mesh(garder(geometrieChant(plaque, dos, dos + epaisseur)), chant);
      tranche.renderOrder = 2;
      if (allume) {
        // la lumière des tubes court dans l'épaisseur du plexi et ressort par sa tranche
        const c = new THREE.Color(teinteMoyenne);
        chant.emissive = c;
        chant.emissiveIntensity = 0.5 * o.intensite;
        marquerEmission(tranche, { couleur: c.clone(), intensite: 0.5 * o.intensite });
      }
      groupe.add(tranche);
      // reflets de la face (ciel, lumière du jour) et lueur des tubes : ajoutés à l'image, sans rien cacher
      const film = garder(
        new THREE.MeshStandardMaterial({
          color: 0x000000,
          roughness: 0.14,
          metalness: 0,
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          blending: THREE.CustomBlending,
          blendEquation: THREE.AddEquation,
          blendSrc: THREE.OneFactor,
          blendDst: THREE.OneFactor,
          blendSrcAlpha: THREE.ZeroFactor,
          blendDstAlpha: THREE.OneFactor,
        })
      );
      const reflets = new THREE.Mesh(geoPlan, film);
      reflets.position.z = dos + epaisseur + 0.05;
      reflets.renderOrder = 4;
      laisserPasserLaLueur(reflets);
      groupe.add(reflets);
      facePlaque = film;
    } else {
      // plexi teinté dans la masse : opaque et brillant
      const face = garder(new THREE.MeshStandardMaterial({ color: new THREE.Color(o.couleurPlaque), roughness: 0.2, metalness: 0 }));
      const chant = garder(new THREE.MeshStandardMaterial({ color: new THREE.Color(o.couleurPlaque), roughness: 0.35, metalness: 0 }));
      const corps = new THREE.Mesh(garder(extruder(plaque, dos, epaisseur, 0.4, true)), [face, chant, chant]);
      corps.castShadow = true;
      corps.receiveShadow = true;
      groupe.add(corps);
      facePlaque = face;
      if (dos > 0) enseigne.occulteursMur.push({ regions: plaque, distanceMm: dos });
    }

    if (suspendu) {
      // deux filins verticaux, accrochés en haut de la plaque par un serre-câble, qui montent vers le plafond.
      // ⚠ Ils ne comptent pas dans `boite` : le cadrage reste sur l'enseigne, les filins sortent du champ par le haut.
      const inox = garder(matInox());
      const geoFilin = garder(new THREE.CylinderGeometry(DIAM_FILIN / 2, DIAM_FILIN / 2, HAUTEUR_FILIN, 8));
      const geoSerre = garder(new THREE.CylinderGeometry(DIAM_SERRE / 2, DIAM_SERRE / 2, LONG_SERRE, 16));
      const pb = boiteDe(plaque);
      const L = pb.maxX - pb.minX;
      const interieur = decaler(plaque, -Math.max(6, DIAM_SERRE));
      const z = dos + epaisseur / 2;
      for (const fx of [0.15, 0.85]) {
        const x = pb.minX + L * fx;
        // point le plus haut de la plaque à cette abscisse, un peu en retrait du bord
        let y = pb.maxY;
        while (y > pb.minY && !contient(interieur, { x, y })) y -= 2;
        const serre = new THREE.Mesh(geoSerre, inox);
        serre.position.set(x, y + LONG_SERRE / 2 - 4, z);
        serre.castShadow = true;
        const filin = new THREE.Mesh(geoFilin, inox);
        filin.position.set(x, y + HAUTEUR_FILIN / 2, z);
        filin.castShadow = true;
        groupe.add(serre, filin);
        nbFilins++;
      }
    } else if (dos > 0) {
      // entretoises : aux coins de la plaque (et au milieu d'une plaque très allongée)
      const inox = garder(matInox());
      const geoFut = garder(new THREE.CylinderGeometry(DIAM_ENTRETOISE / 2, DIAM_ENTRETOISE / 2, dos + epaisseur, 20).rotateX(Math.PI / 2));
      const geoTete = garder(new THREE.CylinderGeometry(DIAM_TETE / 2, DIAM_TETE / 2, EPAISSEUR_TETE, 28).rotateX(Math.PI / 2));
      for (const p of placerEntretoises(plaque, boiteFormes, trace.trajets, marge, o.support === 'forme')) {
        const fut = new THREE.Mesh(geoFut, inox);
        fut.position.set(p.x, p.y, (dos + epaisseur) / 2);
        fut.castShadow = true;
        const tete = new THREE.Mesh(geoTete, inox);
        tete.position.set(p.x, p.y, dos + epaisseur + EPAISSEUR_TETE / 2);
        tete.castShadow = true;
        groupe.add(fut, tete);
        nbEntretoises++;
      }
    }
  }

  // --- lumière : la silhouette des tubes éclaire le mur et la plaque ---
  if (allume) {
    const I = o.intensite;
    const sources = (contact: number, proche: number, distanceContact: number, distanceProche: number): SourceLumiere[] => {
      const liste: SourceLumiere[] = [];
      rubans.forEach((regions, t) => {
        if (regions.length === 0) return;
        if (contact > 0) liste.push({ regions, couleur: teintes[t], puissance: contact * I, distanceMm: distanceContact });
        if (proche > 0) liste.push({ regions, couleur: teintes[t], puissance: proche * I, distanceMm: distanceProche });
      });
      return liste;
    };
    const nappe = (puissance: number): SourceLumiere[] => rubans.flatMap((regions, t) => (regions.length ? [{ regions, couleur: teintes[t], puissance: puissance * I, distanceMm: Math.max(zAxe * 2, 0.28 * o.hauteurMm) }] : []));
    if (facePlaque) {
      // la plaque, juste sous les tubes : une lueur serrée le long de chacun, et une plus large
      // (un plexi incolore n'en retient qu'un reflet : l'essentiel le traverse)
      const part = transparent ? 0.6 : 1;
      enseigne.recepteurs.push({ materiaux: [facePlaque], boite, sources: sources(LUEUR_CONTACT * part, LUEUR_PROCHE * part, r * 1.4, r * 1.4 + 3.5 * d) });
    }
    if (!avecPlaque) {
      // tubes sur le mur : même lueur, directement sur la façade
      enseigne.lumieresMur.push(...sources(LUEUR_CONTACT, LUEUR_PROCHE, r * 1.4, r * 1.4 + 3.5 * d), ...nappe(LUEUR_NAPPE));
    } else if (transparent) {
      // le plexi incolore laisse passer la lumière : le mur, plus loin derrière, reçoit un halo plus doux
      enseigne.lumieresMur.push(...sources(0, LUEUR_PROCHE * 0.92, 0, zAxe * 1.2), ...nappe(LUEUR_NAPPE * 0.92));
    } else {
      // plaque opaque : le mur ne reçoit que ce qui déborde, en nappe
      enseigne.lumieresMur.push(...nappe(LUEUR_NAPPE * 0.6));
    }
  }

  // --- récapitulatif ---
  const mm = (v: number) => Math.round(v);
  enseigne.infos.trace = o.trace === 'contour' ? 'contour des formes' : trace.replis ? `tracé simple (${trace.replis} forme${trace.replis > 1 ? 's' : ''} pleine${trace.replis > 1 ? 's' : ''} suivie${trace.replis > 1 ? 's' : ''} par le contour)` : 'tracé simple';
  enseigne.infos.tubes = trace.trajets.length;
  enseigne.infos.longueurTubeMm = mm(longueurs[0] + longueurs[1]);
  if (bicolore) {
    enseigne.infos.longueurTube1Mm = mm(longueurs[0]);
    enseigne.infos.longueurTube2Mm = mm(longueurs[1]);
  }
  enseigne.infos.diametreTubeMm = d;
  enseigne.infos.support = o.support === 'plaque' ? 'plaque rectangulaire' : o.support === 'forme' ? 'plaque découpée à la forme' : 'sans plaque (tubes fixés au mur)';
  if (avecPlaque) {
    enseigne.infos.plexi = transparent ? 'transparent' : o.couleurPlaque;
    enseigne.infos.epaisseurPlaqueMm = epaisseur;
    enseigne.infos.pose = suspendu ? 'suspendu par filins' : dos > 0 ? 'sur entretoises' : 'plaquée au mur';
    if (suspendu) {
      enseigne.infos.filins = nbFilins;
      enseigne.infos.longueurFilinMm = HAUTEUR_FILIN;
      enseigne.infos.ecartMurMm = dos;
    } else enseigne.infos.entretoises = nbEntretoises;
  }
  enseigne.infos.largeurMm = mm(boite.maxX - boite.minX);
  enseigne.infos.hauteurMm = mm(boite.maxY - boite.minY);
  // sans plaque, rien à quoi accrocher des filins : les tubes restent fixés au mur
  if (!avecPlaque && o.filins) enseigne.infos.pose = 'au mur (suspension impossible sans plaque)';
  if (trace.fondIgnore) enseigne.infos.fond = 'fond du logo non suivi';
  return enseigne;
}

/**
 * Entretoises de la plaque. Plaque rectangulaire : aux quatre coins, au milieu
 * du débord. Plaque à la forme : près des coins du tracé (et en haut et en bas
 * au milieu), poussées vers l'extérieur de 55 % du débord — la règle de la
 * maquette de l'atelier. Une plaque très allongée en reçoit deux de plus, au milieu.
 */
function placerEntretoises(plaque: Region[], boiteFormes: Boite, trajets: TrajetNeon[], marge: number, aLaForme: boolean): Pt[] {
  const b = boiteDe(plaque);
  const cx = (b.minX + b.maxX) / 2;
  const cy = (b.minY + b.maxY) / 2;
  const allongee = b.maxX - b.minX > 3 * (b.maxY - b.minY);
  if (!aLaForme) {
    const retrait = Math.max(marge * 0.5, DIAM_TETE);
    const pts: Pt[] = [];
    for (const x of [b.minX + retrait, b.maxX - retrait]) for (const y of [b.minY + retrait, b.maxY - retrait]) pts.push({ x, y });
    if (allongee) pts.push({ x: cx, y: b.minY + retrait }, { x: cx, y: b.maxY - retrait });
    return pts;
  }
  const utile = decaler(plaque, -(DIAM_TETE / 2 + 3));
  const f = boiteFormes;
  const cibles: Pt[] = [
    { x: f.minX, y: f.maxY },
    { x: f.maxX, y: f.maxY },
    { x: f.minX, y: f.minY },
    { x: f.maxX, y: f.minY },
  ];
  if (allongee) cibles.push({ x: (f.minX + f.maxX) / 2, y: f.maxY }, { x: (f.minX + f.maxX) / 2, y: f.minY });
  const pts: Pt[] = [];
  for (const cible of cibles) {
    // le point du tracé le plus proche de la cible
    let proche: Pt | null = null;
    let dMin = Infinity;
    for (const t of trajets) {
      for (const p of t.points) {
        const dd = (p.x - cible.x) ** 2 + (p.y - cible.y) ** 2;
        if (dd < dMin) {
          dMin = dd;
          proche = p;
        }
      }
    }
    if (!proche) continue;
    const vx = proche.x - cx;
    const vy = proche.y - cy;
    const vn = Math.hypot(vx, vy) || 1;
    // poussée vers l'extérieur ; moins loin si la plaque s'arrête avant
    for (const part of [0.55, 0.4, 0.25]) {
      const p = { x: proche.x + (vx / vn) * marge * part, y: proche.y + (vy / vn) * marge * part };
      if (contient(utile, p) && !pts.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 3 * DIAM_TETE)) {
        pts.push(p);
        break;
      }
    }
  }
  return pts;
}
