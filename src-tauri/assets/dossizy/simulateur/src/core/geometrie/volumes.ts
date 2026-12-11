// Régions planes → volumes Three.js.
import * as THREE from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { type Region, decaler, versFormes } from './polygones';

/**
 * Extrusion le long de z, de `z0` à `z0 + epaisseur`.
 * Groupe de matériaux 0 = faces avant/arrière, 1 = tranche (chanfrein compris).
 * Avec `dosSepare`, le dos devient le groupe 2 (0 = face avant seule) : on peut
 * alors lui donner sa propre matière — le dos d'une lettre n'est pas peint.
 * Le chanfrein rentre vers l'intérieur : la silhouette reste celle du tracé.
 * Une arête vive n'accroche pas la lumière ; un demi-millimètre suffit à
 * donner le fil de lumière d'une vraie pièce découpée.
 */
export function extruder(regions: Region[], z0: number, epaisseur: number, chanfrein = 0, dosSepare = false): THREE.BufferGeometry {
  const b = Math.max(0, Math.min(chanfrein, epaisseur * 0.2));
  const brut = new THREE.ExtrudeGeometry(
    versFormes(regions),
    b > 0
      ? { depth: epaisseur - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 1, curveSegments: 1 }
      : { depth: epaisseur, bevelEnabled: false, curveSegments: 1 }
  );
  brut.translate(0, 0, z0 + b);
  // tranches courbes lissées, arêtes franches conservées
  const geo = toCreasedNormals(brut, Math.PI / 5);
  if (geo !== brut) brut.dispose();
  if (dosSepare) separerDos(geo, z0 + epaisseur / 2);
  return geo;
}

/** Range les triangles des faces en deux groupes : avant (0) puis dos (2), d'après leur position en z. */
function separerDos(geo: THREE.BufferGeometry, zMilieu: number): void {
  const faces = geo.groups.find((g) => g.materialIndex === 0);
  if (!faces || geo.index) return;
  const noms = Object.keys(geo.attributes);
  const debut = faces.start;
  const nb = faces.count / 3;
  const position = geo.attributes.position;
  const avant: number[] = [];
  const dos: number[] = [];
  for (let t = 0; t < nb; t++) {
    const i = debut + t * 3;
    (position.getZ(i) + position.getZ(i + 1) + position.getZ(i + 2) > zMilieu * 3 ? avant : dos).push(t);
  }
  const ordre = [...avant, ...dos];
  for (const nom of noms) {
    const a = geo.attributes[nom] as THREE.BufferAttribute;
    const taille = a.itemSize;
    const source = (a.array as Float32Array).slice(debut * taille, (debut + faces.count) * taille);
    const cible = a.array as Float32Array;
    ordre.forEach((t, n) => {
      cible.set(source.subarray(t * 3 * taille, (t + 1) * 3 * taille), (debut + n * 3) * taille);
    });
    a.needsUpdate = true;
  }
  const autres = geo.groups.filter((g) => g !== faces);
  geo.clearGroups();
  geo.addGroup(debut, avant.length * 3, 0);
  geo.addGroup(debut + avant.length * 3, dos.length * 3, 2);
  for (const g of autres) geo.addGroup(g.start, g.count, g.materialIndex);
}

/** Surface plane à la cote z (adhésif, face de plexi) */
export function aplat(regions: Region[], z: number): THREE.BufferGeometry {
  // ⚠ Une région « pincée » (deux de ses coins se touchent : le E du logo posé sur son
  // losange) se découpe mal en triangles et déborde sur sa voisine, à la même
  // profondeur. Rentrée de 2 centièmes de millimètre, elle se sépare en morceaux propres.
  const rentrees = decaler(regions, -0.02);
  const geo = new THREE.ShapeGeometry(versFormes(rentrees.length ? rentrees : regions), 1);
  geo.translate(0, 0, z);
  return geo;
}
