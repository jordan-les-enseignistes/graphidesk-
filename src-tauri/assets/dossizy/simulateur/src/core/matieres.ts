// Bibliothèque de matières. Finition MATE par défaut (règle maison), brillant en option.
import * as THREE from 'three';
import type { Motif } from './dessin';
import type { Emission } from './scene/eblouissement';

export type Finition = 'mat' | 'brillant';

/**
 * Texture d'un motif (dégradé, visuel imprimé), calée sur les coordonnées de
 * la pièce : les faces ont pour coordonnées de texture leurs x / y en mm.
 * `k` = échelle du dessin vers les millimètres.
 */
export function textureMotif(motif: Motif, k: number): THREE.Texture {
  const t = new THREE.Texture(motif.image);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  t.anisotropy = 8;
  const l = (motif.boite.maxX - motif.boite.minX) * k;
  const h = (motif.boite.maxY - motif.boite.minY) * k;
  t.repeat.set(1 / l, 1 / h);
  t.offset.set((-motif.boite.minX * k) / l, (-motif.boite.minY * k) / h);
  t.needsUpdate = true;
  return t;
}

export function matPvc(couleur: string, finition: Finition = 'mat', texture?: THREE.Texture): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color: new THREE.Color(texture ? '#ffffff' : couleur), map: texture ?? null, roughness: finition === 'mat' ? 0.62 : 0.22, metalness: 0 });
}

/** Aluminium laqué (chant de caisson, potence) */
export function matAluLaque(couleur: string, finition: Finition = 'mat'): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color: new THREE.Color(couleur), roughness: finition === 'mat' ? 0.48 : 0.2, metalness: 0 });
}

/** Adhésif imprimé ou teinté masse, posé sur une tôle */
export function matAdhesif(couleur: string, finition: Finition = 'mat', texture?: THREE.Texture): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color: new THREE.Color(texture ? '#ffffff' : couleur), map: texture ?? null, roughness: finition === 'mat' ? 0.7 : 0.25, metalness: 0 });
}

/** Inox / alu brut des entretoises */
export function matInox(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color: new THREE.Color('#c9cccf'), roughness: 0.34, metalness: 1 });
}

/** Chant d'un panneau composite : âme sombre entre deux peaux d'aluminium */
export function matChantComposite(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color: new THREE.Color('#2c2d30'), roughness: 0.6, metalness: 0.1 });
}

/**
 * Surface traversée par la lumière (adhésif sur plexi diffusant, tranche d'un
 * plexi). Ce qu'on voit = la couleur de l'adhésif × la couleur des LED : un
 * adhésif rouge reste rouge sous des LED blanches, un blanc prend la teinte
 * des LED. Renvoie le matériau et l'émission à déclarer sur la maille.
 */
export function matLumineux(couleur: string, intensite: number, led = '#ffffff', texture?: THREE.Texture): { materiau: THREE.MeshStandardMaterial; emission: Emission } {
  const base = new THREE.Color(texture ? '#ffffff' : couleur);
  const emise = base.clone().multiply(new THREE.Color(led));
  const materiau = new THREE.MeshStandardMaterial({
    color: base,
    map: texture ?? null,
    roughness: 0.45,
    metalness: 0,
    emissive: emise,
    emissiveMap: texture ?? null,
    emissiveIntensity: intensite,
  });
  return { materiau, emission: { couleur: emise.clone(), intensite, carte: texture } };
}

/** Moyenne de couleurs pondérée (lumière qu'un ensemble de pièces renvoie autour de lui) */
export function couleurMoyenne(parts: { couleur: string; poids: number }[]): string {
  const c = new THREE.Color(0, 0, 0);
  let total = 0;
  for (const p of parts) {
    const k = new THREE.Color(p.couleur);
    c.r += k.r * p.poids;
    c.g += k.g * p.poids;
    c.b += k.b * p.poids;
    total += p.poids;
  }
  if (total <= 0) return '#ffffff';
  c.multiplyScalar(1 / total);
  return '#' + c.getHexString();
}
