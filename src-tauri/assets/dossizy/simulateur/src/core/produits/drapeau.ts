// ============================================================
// Recette : enseigne drapeau
// ============================================================
// Un caisson DOUBLE FACE, perpendiculaire à la façade, tenu par une potence :
// on le lit en marchant le long de la rue.
//
// Repère (celui de toutes les recettes) : le mur est le plan z = 0. Le caisson
// s'en éloigne vers +z, sa largeur file DANS la rue ; ses deux faces regardent
// +x et -x ; son épaisseur est centrée sur x = 0.
//
// Cotes reprises du savoir-faire de l'atelier (simulation 3D interne) : écart
// au mur 100 mm ; potence deux tubes 30 × 30, posés à 3 mm du haut et du bas du
// caisson ; monopotence 30 × 30 à mi-hauteur ; platine de 8 mm vissée au mur,
// qui déborde de 40 mm autour de son tube ; caisson de 45 mm (non lumineux) ou
// 70 mm (lumineux).
// À confirmer par l'atelier : la platine de 8 mm et le retrait de 3 mm (cotes
// fixes de cet outil, pas des réglages) ; la monopotence de 30 × 30 quel que
// soit le format du caisson ; le format de départ de 600 × 600.
//
// Construction : DEUX DEMI-CAISSONS DOS À DOS. Chaque face est un vrai caisson
// (la recette `caisson`, épaisseur divisée par deux), tourné d'un quart de tour
// vers sa rue. Tout ce que sait faire le caisson vaut donc pour le drapeau :
// non lumineux, face plexi diffusant et son profilé, ajourage à plat, ajourage
// relief, couleur, côtés, zones choisies par le client.
// ⚠ Chaque face est TOURNÉE, jamais retournée en miroir : le visuel se lit à
// l'endroit des deux côtés (un double face s'imprime deux fois). Dans l'outil
// de l'atelier, le corps unique portait le dessin à l'envers sur une face :
// invisible sur un visuel symétrique, faux partout ailleurs.
// Seul le CONTOUR d'un caisson découpé à la forme du logo est retourné au dos :
// il n'y a qu'un corps, et vu de l'autre côté sa silhouette est inversée.
//
// Variante BÂCHE (fiche produit « Enseigne drapeau bâche double face ») : une
// bâche imprimée recto-verso, opaque (blockout), tendue entre deux tubes ronds
// de Ø 30 mm en haut et en bas, fixés au mur par une base ronde ; potence noire
// ou blanche ; de 40 à 75 cm de large, de 40 à 150 cm de haut ; jamais lumineuse.
// À confirmer par l'atelier : le diamètre de la base ronde (ici celui du tube
// + 2 × 40 mm de débord, comme les platines) et le dépassement des tubes au bout
// de la bâche (10 mm).
//
// Lumière : les faces sont PERPENDICULAIRES au mur, alors que le moteur
// attend des sources parallèles à lui. La lumière que chaque face envoie sur
// la façade est donc calculée ici (voir `nappe`), puis remise au moteur sous
// la forme qu'il connaît.
import * as THREE from 'three';
import type { Dessin } from '../dessin';
import { type Anneau, type Boite, type Region, aire, boiteDe, intersecter, rectangle } from '../geometrie/polygones';
import { matAluLaque } from '../matieres';
import { CAISSON_DEFAUT, EPAISSEUR_CAISSON, type OptionsCaisson, caisson, fondDuDessin, largeurConseillee } from './caisson';
import type { Enseigne, Occulteur, SourceLumiere } from './types';

export interface OptionsDrapeau {
  /**
   * le caisson lui-même : dimensions, mode lumineux, couleurs, zones ajourées (mêmes réglages que le caisson).
   * Son épaisseur est `epaisseurMm` (sinon le standard : 45 mm non lumineux, 70 mm lumineux), partagée
   * entre les deux faces ; `profondeurMm`, `panneau` et `pose` ne servent pas ici.
   */
  caisson: OptionsCaisson;
  /** un caisson double face (rigide, peut s'éclairer), ou une bâche tendue entre deux tubes */
  support: 'caisson' | 'bache';
  /** écart entre le mur et le début du caisson, en mm */
  ecartMurMm: number;
  potence: 'deuxTubes' | 'monopotence';
  /** section des tubes de potence, en mm */
  sectionTubeMm: number;
  /** peinture de la potence ; null = comme le caisson */
  couleurPotence: string | null;
  /** monopotence : épaisseur et hauteur VISIBLES du bras (celles de son cache quand il en porte un), en mm */
  epaisseurPotenceMm: number;
  hauteurPotenceMm: number;
  /** débord de la platine autour de son tube, de chaque côté, en mm */
  debordPlatineMm: number;
}

export const DRAPEAU_DEFAUT: OptionsDrapeau = {
  // 600 × 600 au départ (format à confirmer par l'atelier) ; non lumineux, comme dans l'outil de l'atelier
  caisson: { ...CAISSON_DEFAUT, hauteurMm: 600, largeurMm: 600, mode: 'nonLumineux' },
  support: 'caisson',
  ecartMurMm: 100,
  potence: 'deuxTubes',
  sectionTubeMm: 30,
  couleurPotence: null,
  epaisseurPotenceMm: 30,
  hauteurPotenceMm: 30,
  debordPlatineMm: 40,
};

/** La bâche, d'après sa fiche produit : formats (zone visible), tubes, potence */
export const BACHE = {
  largeurMin: 400,
  largeurMax: 750,
  hauteurMin: 400,
  hauteurMax: 1500,
  /** format de départ, pris dans la liste de la fiche (50 × 70 cm) */
  largeurDefaut: 500,
  hauteurDefaut: 700,
  tubeMm: 30,
  /** les tubes dépassent un peu au bout de la bâche */
  depassementMm: 10,
  noire: '#1d1d1b',
  blanche: '#f4f4f2',
};

/** Les réglages du « caisson » d'une bâche : une toile rectangulaire, dans les formats de la fiche */
export function reglagesBache(dessin: Dessin, c: OptionsCaisson): OptionsCaisson {
  const borne = (v: number, a: number, b: number) => Math.max(a, Math.min(b, Math.round(v)));
  const hauteurMm = borne(c.hauteurMm, BACHE.hauteurMin, BACHE.hauteurMax);
  const largeurMm = borne(c.largeurMm ?? largeurConseillee(dessin, hauteurMm, c.partVisuel), BACHE.largeurMin, BACHE.largeurMax);
  return { ...c, hauteurMm, largeurMm, mode: 'nonLumineux', panneau: true, toile: true, rectangle: true, pose: 'aplat', couleurChant: null };
}

/** Épaisseur de la platine vissée au mur, en mm */
const PLATINE = 8;
/** Potence deux tubes : les tubes sont à 3 mm du haut et du bas du caisson (c'est là qu'on visse) */
const BORD_TUBE = 3;
/** Le tube entre de quelques millimètres dans le caisson, où il est pris : aucun jour à la jonction */
const PRISE = 6;
/** En dessous, deux faces de 3 mm ne tiennent plus dos à dos */
const EPAISSEUR_MINI = 12;

/** Luminance d'une face allumée (1 = blanc de l'écran) : celle que la recette du caisson donne à un plexi diffusant */
const LUMINANCE_FACE = 1.08;
/** Nombre de paliers de la nappe de lumière */
const PALIERS = 6;
/**
 * Portée de la carte de lumière du moteur autour de l'emprise, en part de sa
 * taille, et nombre de « distances » qu'il lui faut pour l'accorder (voir
 * `calculerCarte` dans Moteur.ts). Au-delà, plus rien n'est éclairé : la nappe
 * doit s'éteindre avant.
 */
const PORTEE_CARTE = 1.2;
const DISTANCES_CARTE = 9;
/** La nappe s'éteint en douceur à cette part de la portée */
const PART_NAPPE = 0.78;
/** Part de l'ombre de contact calculée que l'on garde (le caisson renvoie lui-même de la lumière vers le mur) */
const FORCE_CONTACT = 0.6;
/**
 * Ce que la carte de lumière du moteur rend au cœur d'une bande fine : 0,49 ×
 * (largeur de la bande / sa distance au mur) — somme de ses trois flous, voir
 * carteLumiere.ts. Sert à donner à une bande opaque la part de ciel voulue.
 */
const CRETE_NOYAU = 0.49;

/** Retourne des régions autour de l'axe x = 0 (le sens de parcours des contours est conservé) */
function retourner(regions: Region[]): Region[] {
  const f = (a: Anneau) => a.map((p) => ({ x: -p.x, y: p.y })).reverse();
  return regions.map((r) => ({ ext: f(r.ext), trous: r.trous.map(f) }));
}

/**
 * Le dessin vu de l'autre face. Le visuel est le même (il se lit à l'endroit
 * des deux côtés) ; seul le fond, s'il donne sa FORME au caisson, est
 * retourné : les deux faces habillent le même corps.
 */
function pourLeDos(dessin: Dessin): Dessin {
  const fond = fondDuDessin(dessin);
  if (!fond) return dessin;
  const regions = retourner(fond.regions);
  return { ...dessin, pieces: dessin.pieces.map((p) => (p === fond ? { ...p, regions, boite: boiteDe(regions) } : p)) };
}

/** Une face lumineuse, vue du mur : elle s'étend de z0 à z1 en avant du mur, et de y0 à y1 en hauteur */
interface FaceVueDuMur {
  z0: number;
  z1: number;
  y0: number;
  y1: number;
  /** part de ce rectangle réellement lumineuse (zones ajourées) */
  part: number;
  /** côté du mur qu'elle éclaire : +1 vers +x, -1 vers -x */
  sens: 1 | -1;
}

/**
 * Part de la lumière d'une face PERPENDICULAIRE au mur qui arrive en un point
 * du mur situé à la distance `u` du plan de la face (facteur de forme, calcul
 * exact pour une face rectangulaire). Nulle au pied de la face — elle n'envoie
 * rien dans son propre plan —, elle culmine à une distance de l'ordre de
 * l'écart au mur, puis décroît lentement. C'est aussi la part du ciel que la
 * face cache à ce point du mur.
 */
function partRecue(u: number, y: number, f: FaceVueDuMur): number {
  if (u <= 0) return 0;
  const g = (z: number) => {
    const b = Math.hypot(u, z);
    return (Math.atan((f.y1 - y) / b) + Math.atan((y - f.y0) / b)) / b;
  };
  return (u / (2 * Math.PI)) * (g(f.z0) - g(f.z1));
}

/**
 * La lumière que les faces envoient sur la façade, sous la forme que le moteur
 * connaît : des surfaces lumineuses parallèles au mur.
 * L'éclairement exact est calculé en chaque point du mur, puis PEINT par
 * paliers : chaque palier est la zone du mur qui reçoit au moins tel niveau
 * (deux lobes, un de chaque côté du caisson), posée tout près du mur pour que
 * la diffusion du moteur n'ait plus qu'à fondre les paliers entre eux.
 * `demi` = distance entre l'axe du caisson et le plan d'une face ; `rayon` =
 * distance à laquelle la nappe doit s'être éteinte.
 */
function nappe(faces: FaceVueDuMur[], demi: number, rayon: number, couleur: string, luminance: number): SourceLumiere[] {
  if (faces.length === 0 || rayon <= 1 || luminance <= 0) return [];
  const LIGNES = 72;
  const COLONNES = 48;
  // échantillons serrés près du caisson, là où la lumière monte vite
  const uDe = (k: number) => rayon * Math.pow(k / COLONNES, 2);
  const champs = faces.map((f) => {
    const milieu = (f.y0 + f.y1) / 2;
    const demiH = (f.y1 - f.y0) / 2;
    const valeur = (u: number, y: number) => {
      // fenêtre : la nappe s'éteint en douceur à `rayon` de la face
      const d = Math.hypot(u, Math.max(0, Math.abs(y - milieu) - demiH));
      return d >= rayon ? 0 : f.part * partRecue(u, y, f) * (1 - (d / rayon) * (d / rayon));
    };
    const ys: number[] = [];
    for (let i = 0; i < LIGNES; i++) ys.push(f.y0 - rayon + ((f.y1 - f.y0 + 2 * rayon) * (i + 0.5)) / LIGNES);
    const table = ys.map((y) => {
      const ligne: number[] = [];
      for (let k = 0; k <= COLONNES; k++) ligne.push(valeur(uDe(k), y));
      return ligne;
    });
    return { face: f, valeur, ys, table, milieu };
  });
  let pic = 0;
  for (const c of champs) for (const ligne of c.table) for (const v of ligne) pic = Math.max(pic, v);
  if (pic <= 0) return [];

  /** Entre quelles distances `u` une ligne du mur reçoit-elle au moins `niveau` ? */
  const intervalle = (c: (typeof champs)[number], i: number, niveau: number): [number, number] | null => {
    const ligne = c.table[i];
    let kMax = 0;
    for (let k = 1; k <= COLONNES; k++) if (ligne[k] > ligne[kMax]) kMax = k;
    if (ligne[kMax] < niveau) return null;
    const racine = (dedans: number, dehors: number) => {
      for (let n = 0; n < 18; n++) {
        const m = (dedans + dehors) / 2;
        if (c.valeur(m, c.ys[i]) >= niveau) dedans = m;
        else dehors = m;
      }
      return (dedans + dehors) / 2;
    };
    let kDebut = kMax;
    while (kDebut > 0 && ligne[kDebut - 1] >= niveau) kDebut--;
    let kFin = kMax;
    while (kFin < COLONNES && ligne[kFin + 1] >= niveau) kFin++;
    return [racine(uDe(kDebut), uDe(Math.max(0, kDebut - 1))), racine(uDe(kFin), uDe(Math.min(COLONNES, kFin + 1)))];
  };

  const paliers: { regions: Region[]; dehors: number }[] = [];
  let uPic = 0;
  for (let j = 0; j < PALIERS; j++) {
    const niveau = (pic * (j + 0.5)) / PALIERS;
    const regions: Region[] = [];
    let dehors = 0;
    for (const c of champs) {
      const bordInterieur: { x: number; y: number }[] = [];
      const bordExterieur: { x: number; y: number }[] = [];
      for (let i = 0; i < LIGNES; i++) {
        const iv = intervalle(c, i, niveau);
        if (!iv) continue;
        bordInterieur.push({ x: c.face.sens * (demi + iv[0]), y: c.ys[i] });
        bordExterieur.push({ x: c.face.sens * (demi + iv[1]), y: c.ys[i] });
        if (Math.abs(c.ys[i] - c.milieu) <= (c.ys[1] - c.ys[0]) * 0.6) {
          dehors = Math.max(dehors, iv[1]);
          if (j === PALIERS - 1) uPic = Math.max(uPic, (iv[0] + iv[1]) / 2);
        }
      }
      if (bordExterieur.length < 2) continue;
      // contour : on monte le long du bord extérieur, on redescend le long du bord intérieur
      const ext = [...bordExterieur, ...bordInterieur.reverse()];
      regions.push({ ext: c.face.sens > 0 ? ext : ext.reverse(), trous: [] });
    }
    paliers.push({ regions, dehors });
  }
  const sources: SourceLumiere[] = [];
  paliers.forEach((p, j) => {
    if (p.regions.length === 0) return;
    // diffusion : la moitié de l'écart moyen entre ce palier et ses voisins, pour qu'aucune marche ne se voie
    const avant = j === 0 ? rayon : paliers[j - 1].dehors;
    const apres = j === PALIERS - 1 ? uPic : paliers[j + 1].dehors || uPic;
    sources.push({ regions: p.regions, couleur, puissance: (pic / PALIERS) * luminance, distanceMm: Math.max(4, (avant - apres) / 4) });
  });
  return sources;
}

export function drapeau(dessin: Dessin, o: OptionsDrapeau): Enseigne {
  const bache = o.support === 'bache';
  const c = bache ? reglagesBache(dessin, o.caisson) : o.caisson;
  // deux toiles de 1 mm dos à dos ; un caisson, son épaisseur
  const epaisseur = bache ? 2 : Math.max(EPAISSEUR_MINI, c.epaisseurMm ?? (c.mode === 'nonLumineux' ? EPAISSEUR_CAISSON.nonLumineux : EPAISSEUR_CAISSON.lumineux));
  const ecart = Math.max(0, o.ecartMurMm);

  // ---------- les deux faces : deux demi-caissons dos à dos ----------
  const demiCaisson = (d: Dessin) => caisson(d, { ...c, panneau: false, pose: 'aplat', profondeurMm: epaisseur / 2 });
  const droite = demiCaisson(dessin);
  const gauche = demiCaisson(pourLeDos(dessin));
  const b = droite.boite;
  const largeur = b.maxX - b.minX;
  const hauteur = b.maxY - b.minY;
  // distance entre le mur et l'origine du dessin (le milieu du visuel)
  const axe = ecart + b.maxX;
  // demi-épaisseur hors tout (saillie d'un ajourage relief comprise)
  const demi = droite.profondeurMm;

  const groupe = new THREE.Group();
  const jetables: { dispose(): void }[] = [...droite.jetables, ...gauche.jetables];
  // Un quart de tour autour de la verticale, dans un sens puis dans l'autre : la
  // face droite regarde +x, la gauche -x. Vu de chaque côté, le visuel va de
  // gauche à droite — une rotation ne retourne rien.
  droite.groupe.rotation.y = Math.PI / 2;
  droite.groupe.position.z = axe;
  gauche.groupe.rotation.y = -Math.PI / 2;
  gauche.groupe.position.z = ecart - gauche.boite.minX;
  groupe.add(droite.groupe, gauche.groupe);

  // ---------- potence et platines ----------
  const couleurCaisson = String(droite.infos.couleur ?? '#f2f1ec');
  const couleurPotence = bache ? (o.couleurPotence ?? BACHE.noire) : (o.couleurPotence ?? c.couleurChant ?? couleurCaisson);
  const matPotence = matAluLaque(couleurPotence, c.finition);
  jetables.push(matPotence);
  const pave = (lx: number, ly: number, lz: number, y: number, z: number) => {
    const geo = new THREE.BoxGeometry(lx, ly, lz);
    jetables.push(geo);
    const m = new THREE.Mesh(geo, matPotence);
    m.position.set(0, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    groupe.add(m);
  };
  /** un tube ROND le long de z (bâche) */
  const cylindre = (rayon: number, longueur: number, y: number, z: number) => {
    const geo = new THREE.CylinderGeometry(rayon, rayon, longueur, 28);
    geo.rotateX(Math.PI / 2);
    jetables.push(geo);
    const m = new THREE.Mesh(geo, matPotence);
    m.position.set(0, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    groupe.add(m);
  };
  // la silhouette du caisson, telle que la face droite la déclare (à défaut : son rectangle)
  const silhouette = droite.occulteursMur.length ? droite.occulteursMur.flatMap((x) => x.regions) : rectangle(b);
  /**
   * De combien le bord du caisson recule, à la hauteur d'un tube : sur un
   * caisson rond ou découpé, un tube arrêté au plan de départ resterait
   * suspendu dans le vide. On sonde toute la hauteur du tube.
   */
  const recul = (yBas: number, yHaut: number): number => {
    let r = 0;
    for (let i = 0; i < 5; i++) {
      const y = yBas + ((yHaut - yBas) * (i + 0.5)) / 5;
      const tranche = intersecter(silhouette, rectangle({ minX: b.minX - 1, minY: y - 0.5, maxX: b.maxX + 1, maxY: y + 0.5 }));
      // pas de matière à cette hauteur : on ne sait pas où buter, le tube s'arrête au plan de départ
      if (tranche.length === 0) return 0;
      r = Math.max(r, b.maxX - boiteDe(tranche).maxX);
    }
    return r;
  };
  const debord = Math.max(0, o.debordPlatineMm);
  let emprise: Boite = { minX: -demi, minY: b.minY, maxX: demi, maxY: b.maxY };
  let nbPlatines = 0;
  /** un tube soudé à sa platine ; `ex` suit l'épaisseur du caisson, `ey` sa hauteur */
  const poserTube = (ex: number, ey: number, y: number) => {
    const longueur = ecart + recul(y - ey / 2, y + ey / 2) + PRISE;
    pave(ex, ey, longueur, y, longueur / 2);
    pave(ex + 2 * debord, ey + 2 * debord, PLATINE, y, PLATINE / 2);
    nbPlatines++;
    emprise = {
      minX: Math.min(emprise.minX, -ex / 2 - debord),
      minY: Math.min(emprise.minY, y - ey / 2 - debord),
      maxX: Math.max(emprise.maxX, ex / 2 + debord),
      maxY: Math.max(emprise.maxY, y + ey / 2 + debord),
    };
  };
  let tube: string;
  if (bache) {
    // deux tubes ronds, en haut et en bas : la bâche est tendue entre eux, de la base au bout
    const r = BACHE.tubeMm / 2;
    const longueur = ecart + largeur + BACHE.depassementMm;
    for (const y of [b.maxY + r, b.minY - r]) {
      cylindre(r, longueur, y, longueur / 2);
      cylindre(r + debord, PLATINE, y, PLATINE / 2);
      nbPlatines++;
      emprise = {
        minX: Math.min(emprise.minX, -r - debord),
        minY: Math.min(emprise.minY, y - r - debord),
        maxX: Math.max(emprise.maxX, r + debord),
        maxY: Math.max(emprise.maxY, y + r + debord),
      };
    }
    tube = `Ø ${BACHE.tubeMm}`;
  } else if (o.potence === 'monopotence') {
    // Potence CENTRALE : un bras de 30 mm d'épaisseur, haut d'un quart du caisson (Jordan, 12/11/2026)
    const ex = Math.max(10, o.epaisseurPotenceMm);
    const ey = Math.min(hauteur, Math.max(o.hauteurPotenceMm, hauteur / 4));
    poserTube(ex, ey, (b.minY + b.maxY) / 2);
    tube = `${Math.round(ex)} × ${Math.round(ey)}`;
  } else {
    const s = Math.max(10, Math.min(o.sectionTubeMm, (hauteur - 2 * BORD_TUBE) / 2));
    poserTube(s, s, b.maxY - BORD_TUBE - s / 2);
    poserTube(s, s, b.minY + BORD_TUBE + s / 2);
    tube = `${Math.round(s)} × ${Math.round(s)}`;
  }

  // ---------- ce que le mur reçoit ----------
  const taille = Math.max(emprise.maxX - emprise.minX, emprise.maxY - emprise.minY);
  // jusqu'où la carte de lumière du moteur s'étendra, à partir du plan d'une face
  const portee = emprise.maxX + PORTEE_CARTE * taille - demi;
  const lumieresMur: SourceLumiere[] = [];
  const allume = droite.lumieresMur[0];
  if (allume && c.intensite > 0) {
    // chaque face éclaire son côté de la façade, depuis sa zone lumineuse à elle :
    // un logo placé au bout du caisson n'éclaire pas le mur comme un logo placé contre lui
    const vueDuMur = (zone: Region[], versLeMur: (x: number) => number, sens: 1 | -1): FaceVueDuMur | null => {
      if (zone.length === 0) return null;
      const z = boiteDe(zone);
      const surface = (z.maxX - z.minX) * (z.maxY - z.minY);
      if (surface <= 0) return null;
      const za = versLeMur(z.minX);
      const zb = versLeMur(z.maxX);
      return { z0: Math.max(0, Math.min(za, zb)), z1: Math.max(za, zb), y0: z.minY, y1: z.maxY, part: Math.min(1, aire(zone) / surface), sens };
    };
    const faces = [
      vueDuMur(allume.regions, (x) => axe - x, 1),
      vueDuMur(gauche.lumieresMur[0]?.regions ?? [], (x) => ecart - gauche.boite.minX + x, -1),
    ].filter((f): f is FaceVueDuMur => f !== null);
    lumieresMur.push(...nappe(faces, demi, portee * PART_NAPPE, allume.couleur, LUMINANCE_FACE * c.intensite));
  }
  // Ombre de contact : le caisson cache un peu de ciel à la façade autour de
  // l'attache. La part cachée est CALCULÉE (la plus forte que reçoit un point
  // du mur) ; le moteur ne connaissant que des caches opaques, elle est rendue
  // par une bande fine, diffusée large, derrière l'axe du caisson.
  // (En toute rigueur le mur est le plus assombri à une dizaine de centimètres
  // de part et d'autre, pas au pied : deux bandes écartées se lisaient comme
  // deux traînées grises détachées du drapeau — vu sur les captures de face.)
  // ⚠ C'est aussi cette distance qui fixe la marge de la carte de lumière du
  // moteur (9 fois la plus grande distance, dans la limite de 1,2 fois
  // l'emprise) : plus courte, la nappe de lumière serait coupée net.
  const occulteursMur: Occulteur[] = [];
  const corps: FaceVueDuMur = { z0: ecart, z1: ecart + largeur, y0: b.minY, y1: b.maxY, part: 1, sens: 1 };
  let cache = 0;
  for (let k = 1; k <= 60; k++) cache = Math.max(cache, partRecue((portee * k * k) / 3600, (b.minY + b.maxY) / 2, corps));
  const distanceCache = (PORTEE_CARTE * taille) / DISTANCES_CARTE;
  const bande = (FORCE_CONTACT * cache * distanceCache) / CRETE_NOYAU;
  if (bande > 0.5) occulteursMur.push({ regions: rectangle({ minX: -bande / 2, minY: b.minY, maxX: bande / 2, maxY: b.maxY }), distanceMm: distanceCache });

  return {
    groupe,
    boite: emprise,
    profondeurMm: ecart + largeur,
    lumieresMur,
    occulteursMur,
    // les faces qui reçoivent la lumière de leurs propres découpes (ajourage relief) : inchangées, elles tournent avec leur face
    recepteurs: [...droite.recepteurs, ...gauche.recepteurs],
    projecteurs: [],
    jetables,
    infos: {
      ...droite.infos,
      faces: 2,
      support: bache ? 'bâche' : 'caisson',
      plaque: 'non',
      largeur: Math.round(largeur),
      hauteur: Math.round(hauteur),
      epaisseur,
      ecartMur: ecart,
      saillieSurFacade: Math.round(ecart + largeur),
      potence: bache ? 'deux tubes ronds' : o.potence === 'monopotence' ? 'monopotence' : 'deux tubes',
      tube,
      platines: nbPlatines,
      debordPlatine: debord,
      couleurPotence,
    },
  };
}
