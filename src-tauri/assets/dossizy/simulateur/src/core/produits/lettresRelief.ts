// ============================================================
// Recette : lettres et logos découpés, en relief
// ============================================================
// Standards maison : PVC 3 / 5 / 10 / 19 / 30 mm ; entretoises Ø 9 mm,
// déport 30 mm ; aucun point de lettre à plus de 150 mm d'une entretoise,
// 2 mm de garde au bord. Rétroéclairé : lettres creusées à l'arrière pour
// les LED, la lumière sort entre la lettre et le mur. Lumineux en façade :
// lettres boîtiers — SEULE LA FACE (plexi diffusant) s'allume, les côtés
// sont opaques ; tranche de 60 mm par défaut (40 / 60 / 80 / 100, ou sur mesure).
//
// UNE SEULE construction, quel que soit le dessin (texte, logo, pièces qui
// se touchent ou non) : chaque « île » de matière est un bloc découpé à sa
// forme, dont SEULE LA FACE porte la couleur (peinte, ou visuel en adhésif
// quand l'île a plusieurs couleurs). Les côtés sont ceux de la matière —
// blancs par défaut — et se règlent à part, dans les finitions.
// ⚠ Avant le 12/11/2026 il y avait deux constructions (lettres séparées :
// côtés de la couleur de la face ; lettres qui se touchent : côtés blancs) :
// le même produit changeait d'aspect selon la police choisie.
import * as THREE from 'three';
import type { Dessin, Motif } from '../dessin';
import { type Boite, type Region, aire, boiteDe, decaler, intersecter, rectangle, soustraire, transformer, unir } from '../geometrie/polygones';
import { aplat, extruder } from '../geometrie/volumes';
import { type Finition, matAdhesif, matAluLaque, matLumineux, matPvc, textureMotif } from '../matieres';
import type { Emission } from '../scene/eblouissement';
import { FIXATION_DEFAUT, type Fixation, type OptionsFixation, poserFixations } from './fixations';
import { type Enseigne, marquerEmission } from './types';

export interface OptionsLettres {
  /** hauteur de lettre (texte) ou hauteur de l'enseigne (logo), en mm */
  hauteurMm: number;
  epaisseurMm: number;
  /** à plat, sur entretoises, sur lisses, lisses + entretoises, tiges filetées (module `fixations`) */
  fixation: Fixation;
  /** réglages des lisses (couleur, nombre…) ; le reste vient de FIXATION_DEFAUT */
  lisses?: Partial<OptionsFixation>;
  deportMm: number;
  /**
   * Construction : 'decoupe' = lettre découpée (PVC) ; 'boitier' = lettre boîtier, profonde, à côtés en
   * aluminium laqué et face en plexi ; 'bloc' = lettre taillée dans un bloc de plexi diffusant de 30 mm.
   */
  genre: 'decoupe' | 'boitier' | 'bloc';
  /**
   * aucun ; 'retro' = halo au mur ; 'face' = la face s'allume, côtés opaques ; 'faceRetro' = les deux ;
   * 'bloc' = face ET côtés lumineux (bloc LED).
   */
  eclairage: 'aucun' | 'retro' | 'face' | 'faceRetro' | 'bloc';
  /** épaisseur des lettres lumineuses en façade (lettres boîtiers), en mm */
  epaisseurFaceMm: number;
  couleurHalo: string;
  /** 0 à 2 */
  intensite: number;
  /** couleur des côtés : celle de la matière (blanc par défaut), ou 'face' = comme la face */
  tranche: 'face' | string;
  /** impose une couleur à toutes les lettres (sinon : couleurs du dessin) */
  couleur?: string;
  finition: Finition;
}

export const PVC_BLANC = '#f3f2ee';
/** Tranches standard des lettres lumineuses en façade (lettres boîtiers), en mm */
export const TRANCHES_BOITIER = [40, 60, 80, 100];
/** Épaisseur du bloc de plexi diffusant d'une lettre bloc LED (process de l'atelier), en mm */
export const EPAISSEUR_BLOC_LED = 30;
const PLEXI_LAITEUX = '#f4f4f1';

export const LETTRES_DEFAUT: OptionsLettres = {
  hauteurMm: 300,
  epaisseurMm: 19,
  fixation: 'aplat',
  deportMm: 30,
  genre: 'decoupe',
  eclairage: 'aucun',
  epaisseurFaceMm: 60,
  couleurHalo: '#ffffff',
  intensite: 1,
  tranche: PVC_BLANC,
  finition: 'mat',
};

const CHANFREIN = 0.5;

const seCroisent = (a: Boite, b: Boite) => a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;

export function lettresRelief(dessin: Dessin, o: OptionsLettres): Enseigne {
  const k = o.hauteurMm / dessin.hauteurRef;
  const groupe = new THREE.Group();
  const jetables: { dispose(): void }[] = [];
  const garder = <T extends { dispose(): void }>(x: T): T => {
    jetables.push(x);
    return x;
  };
  const allume = o.intensite > 0;
  const bloc = o.genre === 'bloc' || o.eclairage === 'bloc';
  // une lettre dont la face s'allume est un boîtier, même partie d'une lettre découpée
  const boitier = !bloc && (o.genre === 'boitier' || o.eclairage === 'face' || o.eclairage === 'faceRetro');
  const enFacade = allume && (o.eclairage === 'face' || o.eclairage === 'faceRetro' || o.eclairage === 'bloc');
  const coteLumineux = allume && o.eclairage === 'bloc';
  const epaisseur = bloc ? EPAISSEUR_BLOC_LED : boitier ? o.epaisseurFaceMm : o.epaisseurMm;
  const veutRetro = o.eclairage === 'retro' || o.eclairage === 'faceRetro';

  const pieces = dessin.pieces.map((p) => ({ couleur: o.couleur ?? p.couleur, motif: o.couleur ? undefined : p.motif, regions: transformer(p.regions, k) }));
  const textures = new Map<Motif, THREE.Texture>();
  const texture = (m?: Motif) => {
    if (!m) return undefined;
    let t = textures.get(m);
    if (!t) {
      t = garder(textureMotif(m, k));
      textures.set(m, t);
    }
    return t;
  };
  // partie VISIBLE de chaque pièce : une pièce plus loin dans le fichier cache celles du dessous
  const visibles: Region[][] = [];
  let dessus: Region[] = [];
  for (let i = pieces.length - 1; i >= 0; i--) {
    visibles[i] = soustraire(pieces[i].regions, dessus);
    dessus = unir(dessus, pieces[i].regions);
  }
  const ensemble = dessus;
  // Fixations (module `fixations`) : entretoises, lisses, tiges… Une lettre rétroéclairée
  // n'est jamais collée au mur : la lumière doit passer derrière.
  const jetablesPose: { dispose(): void }[] = [];
  const pose = poserFixations(groupe, ensemble, { ...FIXATION_DEFAUT, ...o.lisses, deportMm: o.deportMm, type: o.fixation === 'aplat' && veutRetro ? 'entretoises' : o.fixation }, jetablesPose);
  jetables.push(...jetablesPose);
  const dos = pose.dosMm;
  const retro = veutRetro && dos > 0 && allume;
  const boites = visibles.map((v) => (v.length ? boiteDe(v) : null));

  const enseigne: Enseigne = {
    groupe,
    boite: boiteDe(ensemble),
    profondeurMm: dos + epaisseur,
    lumieresMur: [],
    occulteursMur: [],
    recepteurs: [],
    projecteurs: [],
    jetables,
    infos: {},
  };

  // --- matières ---
  const puissanceFace = 1.5 * o.intensite;
  const cache = new Map<string, { materiau: THREE.MeshStandardMaterial; emission: Emission | null }>();
  /** matière d'une FACE : peinte / adhésif, ou traversée par la lumière en « lumineux en façade » */
  const matFace = (couleur: string, motif: Motif | undefined, adhesif: boolean) => {
    const cle = (adhesif ? 'a' : 'f') + couleur;
    let m = motif ? undefined : cache.get(cle);
    if (!m) {
      const t = texture(motif);
      if (enFacade) {
        const lum = matLumineux(couleur, puissanceFace * 0.72, o.couleurHalo, t);
        m = { materiau: garder(lum.materiau), emission: lum.emission };
      } else m = { materiau: garder(adhesif ? matAdhesif(couleur, o.finition, t) : matPvc(couleur, o.finition, t)), emission: null };
      if (adhesif) {
        m.materiau.polygonOffset = true;
        m.materiau.polygonOffsetFactor = -2;
        m.materiau.polygonOffsetUnits = -2;
      }
      if (!motif) cache.set(cle, m);
    }
    return m;
  };
  /** matière des CÔTÉS */
  const matCote = (couleur: string) => {
    const cle = 'c' + couleur;
    let m = cache.get(cle);
    if (!m) {
      if (coteLumineux) {
        // bloc LED : le plexi diffusant s'allume dans toute son épaisseur
        const lum = matLumineux('#ffffff', 1.05 * o.intensite, o.couleurHalo);
        m = { materiau: garder(lum.materiau), emission: lum.emission };
      } else {
        // ⚠ en « lumineux en façade », les côtés sont OPAQUES : seule la face s'allume.
        // Boîtier : chant en aluminium laqué ; lettre découpée : la matière.
        const materiau = garder(boitier ? matAluLaque(couleur, o.finition) : matPvc(couleur, bloc ? 'brillant' : o.finition));
        if (retro) {
          // les côtés reçoivent la lumière qui sort derrière la lettre : un côté clair la renvoie, un côté sombre l'absorbe
          materiau.emissive = new THREE.Color(couleur).multiply(new THREE.Color(o.couleurHalo));
          materiau.emissiveIntensity = 0.16 * o.intensite;
        }
        m = { materiau, emission: null };
      }
      cache.set(cle, m);
    }
    return m;
  };

  // le dos d'une lettre reste brut : c'est la matière, pas la peinture de la face
  const matDos = garder(matPvc(PVC_BLANC, 'mat'));
  let nbIlesComposees = 0;

  for (const ile of ensemble) {
    const boiteIle = boiteDe([ile]);
    // ce que la face de cette île montre
    const parts: { i: number; regions: Region[]; aire: number }[] = [];
    for (let i = 0; i < pieces.length; i++) {
      const b = boites[i];
      if (!b || !seCroisent(b, boiteIle)) continue;
      const regions = intersecter(visibles[i], [ile]);
      const a = aire(regions);
      if (a > 0.01) parts.push({ i, regions, aire: a });
    }
    if (parts.length === 0) continue;
    const dominante = parts.reduce((m, p) => (p.aire > m.aire ? p : m));
    const teintes = new Set(parts.map((p) => (pieces[p.i].motif ? 'motif' + p.i : pieces[p.i].couleur)));
    const cote = matCote(bloc ? PLEXI_LAITEUX : o.tranche === 'face' ? pieces[dominante.i].couleur : o.tranche);

    const geo = garder(extruder([ile], dos, epaisseur, CHANFREIN, true));
    let maille: THREE.Mesh;
    if (teintes.size === 1) {
      // une seule teinte : la face du bloc est peinte
      const face = matFace(pieces[dominante.i].couleur, pieces[dominante.i].motif, false);
      maille = new THREE.Mesh(geo, [face.materiau, cote.materiau, matDos]);
      if (face.emission || cote.emission) marquerEmission(maille, [face.emission, cote.emission, null]);
    } else {
      // plusieurs teintes : le visuel est posé sur la face, chaque couleur à sa place
      nbIlesComposees++;
      const dessous = matFace(PVC_BLANC, undefined, false);
      maille = new THREE.Mesh(geo, [dessous.materiau, cote.materiau, matDos]);
      if (dessous.emission || cote.emission) marquerEmission(maille, [dessous.emission, cote.emission, null]);
      const utile = decaler([ile], -CHANFREIN);
      for (const p of parts) {
        const visible = intersecter(p.regions, utile);
        if (visible.length === 0) continue;
        const face = matFace(pieces[p.i].couleur, pieces[p.i].motif, true);
        const pose = new THREE.Mesh(garder(aplat(visible, dos + epaisseur + 0.1)), face.materiau);
        pose.receiveShadow = true;
        if (face.emission) marquerEmission(pose, face.emission);
        groupe.add(pose);
      }
    }
    maille.castShadow = true;
    maille.receiveShadow = true;
    groupe.add(maille);
    enseigne.occulteursMur.push({ regions: [ile], distanceMm: dos });

    if (retro) {
      // l'ouverture par laquelle la lumière sort : la pièce, moins ses parois
      let ouverture = decaler([ile], -Math.min(8, o.hauteurMm * 0.02));
      if (ouverture.length === 0) ouverture = [ile];
      enseigne.lumieresMur.push({ regions: ouverture, couleur: o.couleurHalo, puissance: 7.6 * o.intensite, distanceMm: dos });
    }
    if (coteLumineux) {
      // la tranche allumée éclaire le mur au ras de la lettre, puis en nappe plus large
      enseigne.lumieresMur.push({ regions: [ile], couleur: o.couleurHalo, puissance: 0.85 * o.intensite, distanceMm: dos + epaisseur * 0.6 });
      enseigne.lumieresMur.push({ regions: [ile], couleur: o.couleurHalo, puissance: 0.22 * o.intensite, distanceMm: Math.max(60, o.hauteurMm * 0.3) });
    }
  }

  enseigne.infos.construction = nbIlesComposees ? 'bloc + visuel sur la face' : 'pièces peintes';
  enseigne.infos.genre = bloc ? 'bloc LED' : boitier ? 'boîtier' : 'découpe';
  enseigne.infos.epaisseur = epaisseur;
  Object.assign(enseigne.infos, pose.infos);
  // rétroéclairé sur lisses : les barres coupent le halo derrière les lettres
  for (const L of pose.lisses) enseigne.occulteursMur.push({ regions: rectangle({ minX: L.x0, minY: L.y - L.sectionMm / 2, maxX: L.x1, maxY: L.y + L.sectionMm / 2 }), distanceMm: L.sectionMm });
  return enseigne;
}
