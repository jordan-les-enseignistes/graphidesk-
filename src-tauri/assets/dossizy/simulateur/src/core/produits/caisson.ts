// ============================================================
// Recette : caisson
// ============================================================
// Standards maison : caisson lumineux 70 mm, non lumineux 45 mm ; face en
// composite alu 3 mm ou en plexi diffusant 3 mm.
//   - nonLumineux : tôle + visuel en adhésif ;
//   - lumineux    : face en plexi diffusant, TOUT le visuel s'allume ;
//   - aplat       : tôle percée, plexi logé en retrait derrière les découpes ;
//   - relief      : le plexi ressort de la tôle et diffuse sur son pourtour.
// Ce qu'on voit allumé = la couleur de l'adhésif × la couleur des LED : un
// blanc reste blanc et s'éclaire, un rouge reste rouge, un adhésif sombre
// retient la lumière.
//
// La plus grande forme du dessin est le fond du caisson ; en ajouré, les
// pièces dont le rang figure dans `zones` sont découpées et lumineuses.
import * as THREE from 'three';
import { type Dessin, type Piece, clarte } from '../dessin';
import { type Region, aire, boiteDe, contient, decaler, intersecter, rectangle, soustraire, transformer, unir } from '../geometrie/polygones';
import { aplat, extruder } from '../geometrie/volumes';
import { type Finition, couleurMoyenne, matAdhesif, matAluLaque, matLumineux, matPvc, textureMotif } from '../matieres';
import type { Emission } from '../scene/eblouissement';
import { type Enseigne, marquerEmission } from './types';

export type ModeCaisson = 'nonLumineux' | 'lumineux' | 'aplat' | 'relief';

export interface OptionsCaisson {
  /** hauteur du caisson, en mm */
  hauteurMm: number;
  /** largeur du caisson, en mm ; null = conseillée d'après le visuel */
  largeurMm: number | null;
  /** épaisseur choisie par le client ; null = standard (45 mm non lumineux, 70 mm lumineux) */
  epaisseurMm: number | null;
  /** épaisseur effective, en mm */
  profondeurMm: number;
  /** panneau : une simple plaque de composite aluminium (pas de boîtier derrière la face) */
  panneau: boolean;
  /** panneau en TOILE souple (bâche d'une enseigne drapeau) : 1 mm, tranche de la couleur de la face */
  toile?: boolean;
  /** panneau : 'aplat' contre le mur, ou 'entretoises' (décollé de 30 mm) */
  pose: 'aplat' | 'entretoises';
  /** entretoises du panneau : null = chromées, sinon peintes de cette couleur (RAL) */
  couleurEntretoises: string | null;
  /** part de la hauteur du support que le visuel occupe (0,2 à 0,95) : le support peut être bien plus grand que le visuel */
  partVisuel: number;
  /** support RECTANGULAIRE même si le logo a son propre fond (sinon le support prend la forme de ce fond) */
  rectangle: boolean;
  mode: ModeCaisson;
  saillieMm: number;
  /** couleur du caisson (face et côtés) ; null = celle du fond du logo, sinon blanc */
  couleur: string | null;
  /** couleur des côtés si elle diffère de la face (finitions) ; null = comme la face */
  couleurChant: string | null;
  /** profilé du plexi diffusant : aluminium anodisé (naturel) ou laqué de la couleur des côtés */
  profileLaque?: boolean;
  /** non lumineux : rangs des pièces posées EN RELIEF sur la face (PVC découpé) ; les autres restent en adhésif */
  reliefs?: number[];
  /** épaisseur des pièces en relief, en mm */
  epaisseurReliefMm?: number;
  /** rangs des pièces découpées et lumineuses (modes ajourés) ; null = choix automatique */
  zones: number[] | null;
  /** 0 à 2 */
  intensite: number;
  /** couleur des LED */
  couleurLumiere: string;
  finition: Finition;
}

export const CAISSON_DEFAUT: OptionsCaisson = {
  hauteurMm: 600,
  largeurMm: null,
  epaisseurMm: null,
  profondeurMm: 70,
  panneau: false,
  pose: 'aplat',
  couleurEntretoises: null,
  partVisuel: 0.62,
  rectangle: false,
  mode: 'lumineux',
  saillieMm: 10,
  couleur: null,
  couleurChant: null,
  zones: null,
  intensite: 1,
  couleurLumiere: '#ffffff',
  finition: 'mat',
};

const FACE = 3;
/** Épaisseur d'une toile (bâche), en mm */
const TOILE = 1;
/** Retour du profilé qui tient la face en plexi : il borde tout le caisson (25 mm, donné par Jordan le 12/11/2026) */
const PROFILE = 25;

/**
 * Place les joints le long d'un axe, de `debut` à `fin`, pour `parts` plaques
 * d'au plus `max` de large. Un joint ne coupe PAS une lettre s'il peut l'éviter
 * (demande de Jordan, 12/11/2026) : il se loge dans un VIDE du visuel (entre deux
 * lettres, entre le logo et le texte), au plus près d'un partage en parts égales.
 * `pleins` = les intervalles occupés par le visuel sur cet axe. Renvoie null si
 * aucun placement « propre » n'existe avec ce nombre de plaques.
 */
function jointsDansLesVides(debut: number, fin: number, parts: number, max: number, pleins: [number, number][], garde: number): number[] | null {
  if (parts <= 1) return [];
  const longueur = fin - debut;
  const ideal = longueur / parts;
  // les vides : ce qui reste entre les pleins (fusionnés), marges du support comprises
  const tries = [...pleins].sort((a, b) => a[0] - b[0]);
  const fusion: [number, number][] = [];
  for (const [a, b] of tries) {
    const dernier = fusion[fusion.length - 1];
    if (dernier && a <= dernier[1] + 0.01) dernier[1] = Math.max(dernier[1], b);
    else fusion.push([a, b]);
  }
  const vides: [number, number][] = [];
  let curseur = debut;
  for (const [a, b] of fusion) {
    if (a - garde > curseur + garde) vides.push([curseur + garde, a - garde]);
    curseur = Math.max(curseur, b);
  }
  if (fin - garde > curseur + garde) vides.push([curseur + garde, fin - garde]);
  // candidats : dans chaque vide, son milieu et le point le plus proche de chaque joint idéal
  const candidats = new Set<number>();
  for (const [a, b] of vides) {
    candidats.add((a + b) / 2);
    for (let i = 1; i < parts; i++) candidats.add(Math.max(a, Math.min(b, debut + i * ideal)));
  }
  const points = [...candidats].filter((x) => x > debut + 1 && x < fin - 1).sort((a, b) => a - b);
  if (points.length < parts - 1) return null;
  // meilleur enchaînement de `parts - 1` joints : plaques ≤ max, les plus égales possible
  const INF = 1e18;
  const etroit = Math.min(ideal * 0.25, 200);
  let cout = points.map((x) => (x - debut <= max + 0.5 && x - debut >= etroit ? (x - debut - ideal) ** 2 : INF));
  const origine: number[][] = [points.map(() => -1)];
  for (let j = 1; j < parts - 1; j++) {
    const suivant = points.map(() => INF);
    const depuis = points.map(() => -1);
    for (let i = 0; i < points.length; i++) {
      for (let q = 0; q < i; q++) {
        const l = points[i] - points[q];
        if (cout[q] >= INF || l > max + 0.5 || l < etroit) continue;
        const c = cout[q] + (l - ideal) ** 2;
        if (c < suivant[i]) {
          suivant[i] = c;
          depuis[i] = q;
        }
      }
    }
    cout = suivant;
    origine.push(depuis);
  }
  let fin2 = -1;
  let meilleur = INF;
  for (let i = 0; i < points.length; i++) {
    const l = fin - points[i];
    if (cout[i] >= INF || l > max + 0.5 || l < etroit) continue;
    const c = cout[i] + (l - ideal) ** 2;
    if (c < meilleur) {
      meilleur = c;
      fin2 = i;
    }
  }
  if (fin2 < 0) return null;
  const joints: number[] = [];
  for (let j = parts - 2, i = fin2; j >= 0; j--) {
    joints.unshift(points[i]);
    i = origine[j][i];
  }
  return joints;
}

/** Épaisseurs standard d'un caisson, en mm */
export const EPAISSEUR_CAISSON = { nonLumineux: 45, lumineux: 70 };

/** Marges conseillées autour du visuel, en part de la hauteur du support */
const MARGE_CONSEILLEE = 0.32;
const MARGE_MINI = 0.1;

/** Largeur conseillée d'un support rectangulaire pour un visuel, une hauteur et une taille de visuel donnés */
export function largeurConseillee(dessin: Dessin, hauteurMm: number, partVisuel = 0.62): number {
  const l = dessin.boite.maxX - dessin.boite.minX;
  const h = dessin.boite.maxY - dessin.boite.minY;
  return Math.round((l * (hauteurMm * partVisuel)) / h + 2 * hauteurMm * MARGE_CONSEILLEE);
}

/** Plus grande plaque que l'atelier sait fournir, en mm (elle se pose en long ou en hauteur) */
export const PLAQUE_MAX = { long: 3050, large: 1500 };

/**
 * Un support plus grand qu'une plaque se fabrique en PLUSIEURS plaques égales,
 * posées bord à bord : le moins de plaques possible, chacune tenant dans
 * 3050 × 1500 mm (dans un sens ou dans l'autre).
 */
export function decoupeEnPlaques(largeurMm: number, hauteurMm: number): { colonnes: number; rangees: number } {
  const tient = (l: number, h: number) => (l <= PLAQUE_MAX.long + 0.5 && h <= PLAQUE_MAX.large + 0.5) || (l <= PLAQUE_MAX.large + 0.5 && h <= PLAQUE_MAX.long + 0.5);
  let meilleur: { colonnes: number; rangees: number } | null = null;
  for (let rangees = 1; rangees <= 20; rangees++) {
    for (let colonnes = 1; colonnes <= 60; colonnes++) {
      if (!tient(largeurMm / colonnes, hauteurMm / rangees)) continue;
      if (!meilleur || colonnes * rangees < meilleur.colonnes * meilleur.rangees) meilleur = { colonnes, rangees };
      break;
    }
  }
  return meilleur ?? { colonnes: 1, rangees: 1 };
}

/**
 * La pièce qui sert de fond au caisson, si le dessin en a une : UNE forme d'un
 * seul tenant, compacte, qui couvre tout le dessin (le carré blanc d'un logo).
 * ⚠ Une couleur qui s'étend partout sans être un fond (un anneau bleu à gauche
 * et des lettres bleues à droite) n'en est pas un : la prendre pour fond
 * bouchait les lettres et supprimait tout ce qui en dépassait.
 */
export function fondDuDessin(dessin: Dessin): Piece | null {
  if (dessin.pieces.length < 2) return null;
  const l = dessin.boite.maxX - dessin.boite.minX;
  const h = dessin.boite.maxY - dessin.boite.minY;
  for (const p of dessin.pieces) {
    if (p.regions.length !== 1) continue;
    const pl = p.boite.maxX - p.boite.minX;
    const ph = p.boite.maxY - p.boite.minY;
    if (pl < l * 0.95 || ph < h * 0.95) continue;
    // compacte : le contour extérieur remplit l'essentiel de sa boîte
    if (aire([{ ext: p.regions[0].ext, trous: [] }]) < pl * ph * 0.6) continue;
    return p;
  }
  return null;
}

/**
 * Zones proposées d'office quand le client choisit « certaines parties ».
 * Fond clair (le blanc d'un logo) : tout est allumé, fond compris — le client
 * éteint ce qu'il veut. Fond sombre : seules les pièces plus claires que lui.
 */
export function zonesParDefaut(dessin: Dessin): number[] {
  const fond = fondDuDessin(dessin);
  const autres = dessin.pieces.filter((p) => p !== fond);
  if (!fond) return autres.map((p) => p.rang);
  if (clarte(fond.couleur) > 0.55) return dessin.pieces.map((p) => p.rang);
  const claires = autres.filter((p) => clarte(p.couleur) > clarte(fond.couleur) + 0.02);
  return (claires.length ? claires : autres).map((p) => p.rang);
}

export function caisson(dessin: Dessin, o: OptionsCaisson): Enseigne {
  // le fond du logo donne sa forme au support, sauf si le client veut un support rectangulaire à ses dimensions
  const fond = o.rectangle ? null : fondDuDessin(dessin);
  const partVisuel = Math.max(0.2, Math.min(0.95, o.partVisuel || 0.62));
  const hDessin = dessin.boite.maxY - dessin.boite.minY;
  let k: number;
  let contour: Region[];
  let couleurFond = '#f2f1ec';
  let decor: Piece[];
  if (fond) {
    k = o.hauteurMm / hDessin;
    contour = transformer(fond.regions, k).map((r) => ({ ext: r.ext, trous: [] }));
    couleurFond = fond.couleur;
    decor = dessin.pieces.filter((p) => p !== fond);
  } else {
    // Pas de fond dans le fichier : caisson rectangulaire aux dimensions données
    // (largeur conseillée d'après le visuel si le client n'en a pas saisi). Le
    // visuel occupe la part de la hauteur choisie (62 % d'office), moins s'il faut
    // pour tenir dans la largeur : le support peut être bien plus grand que lui.
    const lDessin = dessin.boite.maxX - dessin.boite.minX;
    const largeur = o.largeurMm ?? largeurConseillee(dessin, o.hauteurMm, partVisuel);
    k = Math.max(1e-4, Math.min((o.hauteurMm * partVisuel) / hDessin, (largeur - 2 * Math.min(o.hauteurMm, largeur) * MARGE_MINI) / lDessin));
    const demiH = o.hauteurMm / 2;
    const demiL = largeur / 2;
    // angles DROITS : un caisson se plie et se soude à angle vif, jamais arrondi
    contour = rectangle({ minX: -demiL, minY: -demiH, maxX: demiL, maxY: demiH });
    decor = dessin.pieces;
  }
  if (o.couleur) couleurFond = o.couleur;

  // un panneau n'est que la plaque de face ; un caisson a son boîtier derrière
  const P = o.panneau ? (o.toile ? TOILE : FACE) : o.profondeurMm;
  const ajoure = o.mode === 'aplat' || o.mode === 'relief';
  const zones = new Set(ajoure ? (o.zones ?? zonesParDefaut(dessin)) : []);
  const groupe = new THREE.Group();
  const jetables: { dispose(): void }[] = [];
  const garder = <T extends { dispose(): void }>(x: T): T => {
    jetables.push(x);
    return x;
  };
  const ajouter = (geo: THREE.BufferGeometry, mat: THREE.Material | THREE.Material[], ombre = true) => {
    jetables.push(geo);
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = ombre;
    m.receiveShadow = true;
    groupe.add(m);
    return m;
  };
  const surFace = (m: THREE.MeshStandardMaterial) => {
    m.polygonOffset = true;
    m.polygonOffsetFactor = -2;
    m.polygonOffsetUnits = -2;
    return m;
  };
  const texture = (p: Piece | null) => (p?.motif && !(p === fond && o.couleur) ? garder(textureMotif(p.motif, k)) : undefined);

  // pièces à l'échelle, limitées au contour ; une pièce du dessus cache celles du dessous
  const pieces = decor.map((p) => ({ piece: p, regions: intersecter(transformer(p.regions, k), contour), zone: zones.has(p.rang) }));
  let dessus: Region[] = [];
  const visibles = new Map<Piece, Region[]>();
  for (let i = pieces.length - 1; i >= 0; i--) {
    visibles.set(pieces[i].piece, soustraire(pieces[i].regions, dessus));
    dessus = unir(dessus, pieces[i].regions);
  }
  // la découpe : RÉUNION des pièces lumineuses (deux formes jointives = un seul trou)
  const decoupe = ajoure ? unir(...pieces.filter((p) => p.zone).map((p) => p.regions)) : [];
  // le fond lui-même peut être allumé : la face est alors un plexi, et les parties éteintes un adhésif opaque
  const fondAllume = ajoure && !!fond && zones.has(fond.rang);

  const enseigne: Enseigne = {
    groupe,
    boite: boiteDe(contour),
    profondeurMm: P + (o.mode === 'relief' ? o.saillieMm : 0),
    lumieresMur: [],
    occulteursMur: [],
    recepteurs: [],
    projecteurs: [],
    jetables,
    infos: { decoupes: decoupe.length, fond: fond ? 'du dessin' : 'ajouté', couleur: couleurFond, epaisseur: P, plaque: o.panneau ? 'oui' : 'non' },
  };

  // corps du caisson, en aluminium laqué : de la couleur de la face, sauf choix contraire dans les finitions
  const chant = garder(matAluLaque(o.couleurChant ?? couleurFond, o.finition));
  if (P - FACE > 0.01) ajouter(extruder(contour, 0, P - FACE, 0), chant);

  const puissance = 1.5 * o.intensite;
  const eclaire: { couleur: string; poids: number }[] = [];
  let zoneEclairee: Region[] = [];

  if (o.mode === 'lumineux' || fondAllume) {
    // face en plexi diffusant : le visuel est traversé par la lumière (sauf les parties que le client a éteintes)
    const lumFond = matLumineux(couleurFond, puissance * 0.72, o.couleurLumiere, texture(fond));
    garder(lumFond.materiau);
    const plaque = ajouter(extruder(contour, P - FACE, FACE, 0.3), [lumFond.materiau, chant]);
    marquerEmission(plaque, [lumFond.emission, null] as (Emission | null)[]);
    // Face plexi diffusant : le PROFILÉ borde tout le caisson et tient la plaque.
    // La face n'est donc jamais lumineuse jusqu'au bord.
    const profile = soustraire(contour, decaler(contour, -PROFILE));
    // Profilé en aluminium anodisé (naturel), comme sur les caissons de l'atelier ; laqué sur demande
    const matProfile = o.profileLaque ? chant : garder(new THREE.MeshStandardMaterial({ color: new THREE.Color('#c4c7cb'), roughness: 0.42, metalness: 0.85 }));
    if (profile.length) ajouter(extruder(profile, P - FACE, FACE + 1, 0.4), matProfile);
    eclaire.push({ couleur: couleurFond, poids: Math.max(1, aire(contour) - aire(dessus)) });
    const enRelief = fondAllume && o.mode === 'relief' && decoupe.length > 0;
    if (enRelief) {
      const tranche = matLumineux('#ffffff', 1.25 * o.intensite, o.couleurLumiere);
      garder(tranche.materiau);
      const dessusBloc = garder(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 }));
      const bloc = ajouter(extruder(decoupe, P, o.saillieMm, 0.4), [dessusBloc, tranche.materiau]);
      marquerEmission(bloc, [null, tranche.emission] as (Emission | null)[]);
    }
    for (const p of pieces) {
      const regions = visibles.get(p.piece) ?? [];
      if (regions.length === 0) continue;
      if (fondAllume && !p.zone) {
        // partie éteinte : adhésif opaque posé sur le plexi
        ajouter(aplat(regions, P + 0.12), garder(surFace(matAdhesif(p.piece.couleur, o.finition, texture(p.piece)))), false);
        continue;
      }
      const lum = matLumineux(p.piece.couleur, puissance * 0.72, o.couleurLumiere, texture(p.piece));
      garder(surFace(lum.materiau));
      marquerEmission(ajouter(aplat(regions, (enRelief ? P + o.saillieMm : P) + 0.12), lum.materiau, false), lum.emission);
      eclaire.push({ couleur: p.piece.couleur, poids: aire(regions) });
    }
    zoneEclairee = contour;
  } else {
    // face en tôle composite de 3 mm, réellement percée en ajouré
    const matFace = garder(matAdhesif(couleurFond, o.finition, texture(fond)));
    const epFace = Math.min(FACE, P);
    // La face d'un caisson est pliée et laquée avec lui : sa tranche est de la couleur des côtés,
    // jamais l'âme sombre du composite (Jordan : « les traits ne sont pas bons »). Une toile : sa couleur.
    ajouter(extruder(soustraire(contour, decoupe), P - epFace, epFace, o.toile ? 0 : 0.3), [matFace, o.toile ? matFace : chant]);
    const adhesifs: THREE.MeshStandardMaterial[] = [];
    // pièces en relief (PVC découpé collé sur la face), les autres en adhésif
    const reliefs = new Set(!ajoure && !o.toile ? (o.reliefs ?? []) : []);
    const epRelief = Math.max(1, o.epaisseurReliefMm ?? 10);
    const cotesRelief = reliefs.size ? garder(matPvc('#f3f2ee', 'mat')) : null;
    for (const p of pieces) {
      if (p.zone) continue;
      const regions = soustraire(visibles.get(p.piece) ?? [], decoupe);
      if (regions.length === 0) continue;
      if (cotesRelief && reliefs.has(p.piece.rang)) {
        const face = garder(matPvc(p.piece.couleur, o.finition, texture(p.piece)));
        const m = ajouter(extruder(regions, P, epRelief, 0.4), [face, cotesRelief]);
        m.castShadow = true;
        continue;
      }
      const m = garder(surFace(matAdhesif(p.piece.couleur, o.finition, texture(p.piece))));
      adhesifs.push(m);
      ajouter(aplat(regions, P + 0.12), m, false);
    }
    if (ajoure && decoupe.length > 0) {
      const face = o.mode === 'relief' ? P + o.saillieMm : P - FACE;
      if (o.mode === 'relief') {
        // le bloc de plexi traverse la tôle et ressort : sa tranche diffuse
        const tranche = matLumineux('#ffffff', 1.25 * o.intensite, o.couleurLumiere);
        garder(tranche.materiau);
        const dessusBloc = garder(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 }));
        const bloc = ajouter(extruder(decoupe, P - FACE, FACE + o.saillieMm, 0.4), [dessusBloc, tranche.materiau]);
        marquerEmission(bloc, [null, tranche.emission] as (Emission | null)[]);
        // la tôle et les adhésifs autour reçoivent la lumière de la tranche
        enseigne.recepteurs.push({
          materiaux: [matFace, ...adhesifs],
          boite: boiteDe(contour),
          sources: [{ regions: decoupe, couleur: o.couleurLumiere, puissance: 1.35 * o.intensite, distanceMm: Math.max(2, o.saillieMm * 0.55) }],
        });
      } else {
        // fond de plexi derrière la découpe (visible seulement entre deux pièces)
        const plexi = matLumineux('#ffffff', puissance, o.couleurLumiere);
        garder(plexi.materiau);
        marquerEmission(ajouter(aplat(decoupe, face), plexi.materiau, false), plexi.emission);
      }
      // face de chaque pièce lumineuse : sa couleur, traversée par la lumière
      for (const p of pieces) {
        if (!p.zone) continue;
        const regions = visibles.get(p.piece) ?? [];
        if (regions.length === 0) continue;
        const lum = matLumineux(p.piece.couleur, puissance, o.couleurLumiere, texture(p.piece));
        garder(surFace(lum.materiau));
        marquerEmission(ajouter(aplat(regions, face + 0.12), lum.materiau, false), lum.emission);
        eclaire.push({ couleur: p.piece.couleur, poids: aire(regions) });
      }
      zoneEclairee = decoupe;
    }
  }

  if (!ajoure && !o.toile && (o.reliefs ?? []).length) {
    enseigne.profondeurMm = P + Math.max(1, o.epaisseurReliefMm ?? 10);
    enseigne.infos.reliefs = (o.reliefs ?? []).length;
  }
  enseigne.occulteursMur.push({ regions: contour, distanceMm: 0 });

  // Au-delà d'une plaque (3050 × 1500 mm), le support est fait de plusieurs plaques
  // posées bord à bord : on DESSINE leurs joints, sur la face et sur les côtés.
  // Les joints passent entre les lettres quand c'est possible, quitte à faire des
  // plaques inégales ou une plaque de plus ; sinon, parts égales.
  const bSupport = boiteDe(contour);
  const lSupport = bSupport.maxX - bSupport.minX;
  const hSupport = bSupport.maxY - bSupport.minY;
  const egal = decoupeEnPlaques(lSupport, hSupport);
  // un joint réel fait 1 à 2 mm : il est un peu grossi sur les très grandes enseignes pour rester visible à l'écran
  const joint = Math.max(2, Math.min(6, Math.max(lSupport, hSupport) * 0.0006));
  const pleinsX: [number, number][] = [];
  const pleinsY: [number, number][] = [];
  for (const p of pieces) {
    for (const r of p.regions) {
      const b = boiteDe([r]);
      pleinsX.push([b.minX, b.maxX]);
      pleinsY.push([b.minY, b.maxY]);
    }
  }
  const partage = (debut: number, fin: number, parts: number, autre: number, pleins: [number, number][]) => {
    if (parts <= 1) return { joints: [] as number[], propre: true };
    // la plaque se pose en long ou en hauteur : sa largeur maxi dépend de l'autre dimension
    const max = autre <= PLAQUE_MAX.large + 0.5 ? PLAQUE_MAX.long : PLAQUE_MAX.large;
    for (const n of [parts, parts + 1]) {
      const propres = jointsDansLesVides(debut, fin, n, max, pleins, joint / 2 + 3);
      if (propres) return { joints: propres, propre: true };
    }
    return { joints: Array.from({ length: parts - 1 }, (_, n) => debut + ((fin - debut) * (n + 1)) / parts), propre: false };
  };
  const enX = partage(bSupport.minX, bSupport.maxX, egal.colonnes, hSupport / egal.rangees, pleinsX);
  const enY = partage(bSupport.minY, bSupport.maxY, egal.rangees, lSupport / egal.colonnes, pleinsY);
  const xs = [bSupport.minX, ...enX.joints, bSupport.maxX];
  const ys = [bSupport.minY, ...enY.joints, bSupport.maxY];
  const plaques: { minX: number; minY: number; maxX: number; maxY: number }[] = [];
  for (let c = 0; c + 1 < xs.length; c++) for (let r = 0; r + 1 < ys.length; r++) plaques.push({ minX: xs[c], maxX: xs[c + 1], minY: ys[r], maxY: ys[r + 1] });
  enseigne.infos.plaques = plaques.length;
  enseigne.infos.plaqueL = Math.round(Math.max(...plaques.map((b) => b.maxX - b.minX)));
  enseigne.infos.plaqueH = Math.round(Math.max(...plaques.map((b) => b.maxY - b.minY)));
  enseigne.infos.jointsPropres = enX.propre && enY.propre ? 'oui' : 'non';
  if (plaques.length > 1) {
    const bandes: Region[] = [];
    for (const x of enX.joints) bandes.push(...rectangle({ minX: x - joint / 2, maxX: x + joint / 2, minY: bSupport.minY - 2, maxY: bSupport.maxY + 2 }));
    for (const y of enY.joints) bandes.push(...rectangle({ minX: bSupport.minX - 2, maxX: bSupport.maxX + 2, minY: y - joint / 2, maxY: y + joint / 2 }));
    const trace = intersecter(unir(bandes), decaler(contour, 0.5));
    // un joint réel est une fine rainure : le ton de la face, assombri (jamais un trait noir)
    const teinteJoint = new THREE.Color(couleurFond).multiplyScalar(0.62);
    if (trace.length) ajouter(extruder(trace, 0, P + 0.25, 0), garder(new THREE.MeshStandardMaterial({ color: teinteJoint, roughness: 0.8, metalness: 0 })), false);
  }

  if (o.panneau && o.pose === 'entretoises') {
    // Panneau décollé du mur : tout avance du déport, et des entretoises le tiennent — quatre par plaque.
    // Cotes de l'atelier (Jordan, 12/11/2026) : entretoises RONDES de Ø 12 mm, à 25 mm
    // des bords, chromées ou peintes (RAL).
    const DEPORT = 30;
    const DIAMETRE = 12;
    const RETRAIT = 25;
    const corps = new THREE.Group();
    for (const enfant of [...groupe.children]) corps.add(enfant);
    corps.position.z = DEPORT;
    groupe.add(corps);
    const metal = garder(
      o.couleurEntretoises
        ? matAluLaque(o.couleurEntretoises, o.finition)
        : new THREE.MeshStandardMaterial({ color: new THREE.Color('#dfe2e5'), roughness: 0.12, metalness: 1 })
    );
    // le fût traverse la plaque et se termine par une tête, visible sur la face
    const TETE = 5;
    const geo = garder(new THREE.CylinderGeometry(DIAMETRE / 2, DIAMETRE / 2, DEPORT + P + TETE, 28).rotateX(Math.PI / 2));
    let nb = 0;
    for (const b of plaques) {
      const cx = (b.minX + b.maxX) / 2;
      const cy = (b.minY + b.maxY) / 2;
      for (const [x0, y0] of [[b.minX + RETRAIT, b.minY + RETRAIT], [b.maxX - RETRAIT, b.minY + RETRAIT], [b.maxX - RETRAIT, b.maxY - RETRAIT], [b.minX + RETRAIT, b.maxY - RETRAIT]]) {
        // sur un panneau à la forme d'un logo, l'entretoise rentre vers le centre de sa plaque jusqu'à trouver la matière
        let x = x0;
        let y = y0;
        for (let pas = 0; pas < 20 && !contient(contour, { x, y }); pas++) {
          x += (cx - x) * 0.12;
          y += (cy - y) * 0.12;
        }
        if (!contient(contour, { x, y })) continue;
        const e = new THREE.Mesh(geo, metal);
        e.position.set(x, y, (DEPORT + P + TETE) / 2);
        e.castShadow = true;
        e.receiveShadow = true;
        groupe.add(e);
        nb++;
      }
    }
    enseigne.infos.entretoises = nb;
    for (const o2 of enseigne.occulteursMur) o2.distanceMm += DEPORT;
    for (const l of enseigne.lumieresMur) l.distanceMm += DEPORT;
    enseigne.profondeurMm += DEPORT + TETE;
    enseigne.infos.pose = 'entretoises';
  }

  if (zoneEclairee.length > 0 && o.intensite > 0) {
    // l'enseigne éclaire la façade autour d'elle : un peu au ras du caisson, davantage en nappe large
    const teinte = '#' + new THREE.Color(couleurMoyenne(eclaire)).multiply(new THREE.Color(o.couleurLumiere)).getHexString();
    const part = Math.min(1, aire(zoneEclairee) / Math.max(1, aire(contour)) + 0.25);
    enseigne.lumieresMur.push({ regions: zoneEclairee, couleur: teinte, puissance: 0.5 * o.intensite * part, distanceMm: P + 20 });
    enseigne.lumieresMur.push({ regions: zoneEclairee, couleur: teinte, puissance: 0.3 * o.intensite * part, distanceMm: o.hauteurMm * 0.3 });
  }
  return enseigne;
}
