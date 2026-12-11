// ============================================================
// Éclairage extérieur : rampe et spots
// ============================================================
// Le matériel est posé au-dessus de l'enseigne, en avant du mur, et l'éclaire
// de haut en bas. Ce sont de VRAIES sources : la lumière décroît avec la
// distance, rase le relief et porte des ombres.
//
// Cotes reprises du savoir-faire de l'atelier (simulation 3D interne) :
// rampe = profilé Ø 44 mm avec son tube lumineux dessous, bras 18 × 18 mm ;
// spot = corps conique de 110 mm, bras 16 × 16 mm ; le matériel se place à
// au moins 140 mm au-dessus de l'enseigne et 220 mm en avant.
import * as THREE from 'three';
import type { Emission } from '../scene/eblouissement';
import { type Enseigne, type Projecteur, marquerEmission } from './types';

export interface OptionsAppoint {
  type: 'rampe' | 'spots';
  /** couleur de la lumière émise */
  couleurLumiere: string;
  /** peinture du matériel */
  couleurCorps: string;
  /** 0,2 à 2 */
  intensite: number;
  nbSpots: number;
  /** rampe : longueur en % de la largeur de l'enseigne */
  longueurPct: number;
}

export const APPOINT_DEFAUT: OptionsAppoint = {
  type: 'rampe',
  couleurLumiere: '#fff1dc',
  couleurCorps: '#2f3338',
  intensite: 1,
  nbSpots: 3,
  longueurPct: 100,
};

/** Luminance visée sur un mur blanc, au cœur du faisceau (1 = blanc de l'écran) */
const CIBLE = 0.92;

/**
 * Règle l'intensité d'un groupe de sources pour que le point `p` du mur
 * reçoive, toutes sources confondues, la luminance voulue.
 */
function doser(sources: Projecteur[], p: THREE.Vector3, luminance: number): void {
  let somme = 0;
  for (const s of sources) {
    const vers = p.clone().sub(new THREE.Vector3(...s.position));
    const d2 = vers.lengthSq();
    somme += Math.abs(vers.z) / Math.sqrt(d2) / d2;
  }
  const candela = somme > 0 ? (luminance * Math.PI) / somme : 0;
  for (const s of sources) s.candela = candela;
}

/** Ajoute à une enseigne son éclairage extérieur : le matériel visible et ses sources. */
export function poserAppoint(enseigne: Enseigne, o: OptionsAppoint): void {
  const b = enseigne.boite;
  const W = b.maxX - b.minX;
  const H = b.maxY - b.minY;
  const cx = (b.minX + b.maxX) / 2;
  const cy = (b.minY + b.maxY) / 2;
  const yHaut = b.maxY + Math.max(140, H * 0.28);
  const zAvant = enseigne.profondeurMm + Math.max(220, W * 0.1);
  const jetables = enseigne.jetables;
  const groupe = enseigne.groupe;
  const matCorps = new THREE.MeshStandardMaterial({ color: new THREE.Color(o.couleurCorps), roughness: 0.42, metalness: 0.75 });
  const lumiere = new THREE.Color(o.couleurLumiere);
  const matVerre = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: lumiere, emissiveIntensity: 2.2 * o.intensite, roughness: 0.4 });
  const emission: Emission = { couleur: lumiere.clone(), intensite: 2.2 * o.intensite };
  jetables.push(matCorps, matVerre);
  const ajouter = (geo: THREE.BufferGeometry, mat: THREE.Material) => {
    jetables.push(geo);
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = mat === matCorps;
    m.receiveShadow = mat === matCorps;
    groupe.add(m);
    return m;
  };
  const bras = (x: number, y: number, section: number) => {
    const m = ajouter(new THREE.BoxGeometry(section, section, zAvant), matCorps);
    m.position.set(x, y, zAvant / 2);
  };
  const luminance = CIBLE * o.intensite;
  const viseY = cy - H * 0.1;
  const centre = new THREE.Vector3(cx, viseY, 0);

  if (o.type === 'rampe') {
    const longueur = Math.max(120, (W * o.longueurPct) / 100);
    const barre = ajouter(new THREE.CylinderGeometry(22, 22, longueur, 24).rotateZ(Math.PI / 2), matCorps);
    barre.position.set(cx, yHaut, zAvant);
    const tube = ajouter(new THREE.CylinderGeometry(13, 13, longueur * 0.96, 18).rotateZ(Math.PI / 2), matVerre);
    tube.position.set(cx, yHaut - 16, zAvant - 6);
    marquerEmission(tube, emission);
    for (const k of [-0.4, 0.4]) bras(cx + longueur * k, yHaut, 18);

    // Une rampe éclaire en CONTINU : une rangée serrée de sources larges pour
    // la nappe (elle décroît vers le bas), et une source lointaine, aux
    // rayons presque parallèles, qui porte l'ombre droit sous chaque lettre.
    // ⚠ Une rampe a un capot : elle n'éclaire RIEN au-dessus d'elle (vu le 12/11/2026 :
    // la façade s'allumait au-dessus de la barre). Le faisceau de la nappe
    // s'arrête à l'horizontale, et la source lointaine porte un coupe-flux.
    const n = Math.max(5, Math.min(11, Math.round(longueur / 260)));
    const plongee = Math.atan2(yHaut - 16 - viseY, zAvant);
    const nappe: Projecteur[] = [];
    for (let i = 0; i < n; i++) {
      const x = cx - longueur / 2 + (longueur * (i + 0.5)) / n;
      nappe.push({ position: [x, yHaut - 16, zAvant], cible: [x, viseY, 0], couleur: o.couleurLumiere, candela: 0, angle: Math.min(1.12, plongee), penombre: 1, ombre: false });
    }
    doser(nappe, centre, luminance * 0.55);
    const axe = new THREE.Vector3(0, yHaut - viseY, zAvant);
    const origine = centre.clone().add(axe.clone().multiplyScalar(14));
    const rayon = Math.hypot(W, H) * 0.75 + 200;
    const portee: Projecteur = {
      position: [origine.x, origine.y, origine.z],
      cible: [cx, viseY, 0],
      couleur: o.couleurLumiere,
      candela: 0,
      angle: Math.atan(rayon / origine.distanceTo(centre)),
      penombre: 0.55,
      ombre: true,
      // hauteur de la barre, vue dans le faisceau (le mur est incliné par rapport à lui)
      coupeHaut: ((yHaut - 16 - viseY) * (zAvant / axe.length())) / rayon,
    };
    doser([portee], centre, luminance * 0.45);
    enseigne.projecteurs.push(...nappe, portee);
  } else {
    const n = Math.max(1, Math.min(8, Math.round(o.nbSpots)));
    const LONG = 110;
    const geoCorps = new THREE.CylinderGeometry(34, 44, LONG, 24).rotateX(-Math.PI / 2);
    const geoLentille = new THREE.CircleGeometry(33, 24);
    jetables.push(geoCorps, geoLentille);
    const spots: Projecteur[] = [];
    for (let i = 0; i < n; i++) {
      const t = n === 1 ? 0.5 : i / (n - 1);
      const x = b.minX + W * (n === 1 ? 0.5 : 0.12 + 0.76 * t);
      const origine = new THREE.Vector3(x, yHaut, zAvant);
      const cible = new THREE.Vector3(x, viseY, 0);
      // corps et lentille assemblés, puis orientés d'un bloc vers l'enseigne
      const spot = new THREE.Group();
      const corps = new THREE.Mesh(geoCorps, matCorps);
      corps.castShadow = true;
      spot.add(corps);
      const verre = new THREE.Mesh(geoLentille, matVerre);
      verre.position.z = LONG / 2 + 0.5;
      marquerEmission(verre, emission);
      spot.add(verre);
      spot.position.copy(origine);
      spot.lookAt(cible);
      groupe.add(spot);
      bras(x, yHaut + 38, 16);
      // faisceau : assez large pour que deux spots voisins se rejoignent sur l'enseigne
      const portee = origine.distanceTo(cible);
      const ecart = n === 1 ? W * 0.6 : (W * 0.76) / (n - 1);
      const angle = Math.max(0.36, Math.min(0.9, Math.atan((ecart * 0.85 + H * 0.2) / portee)));
      spots.push({ position: [origine.x, origine.y, origine.z], cible: [cible.x, cible.y, cible.z], couleur: o.couleurLumiere, candela: 0, angle, penombre: 0.6, ombre: n <= 4 || i % 2 === 0 });
    }
    // chaque spot est dosé seul, sur son propre point de visée
    for (const s of spots) doser([s], new THREE.Vector3(...s.cible), luminance);
    enseigne.projecteurs.push(...spots);
  }
  enseigne.profondeurMm = Math.max(enseigne.profondeurMm, zAvant + 44);
  enseigne.infos.eclairageExterieur = o.type;
}
