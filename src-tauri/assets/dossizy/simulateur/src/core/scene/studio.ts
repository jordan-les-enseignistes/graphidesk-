// ============================================================
// Studio : l'ambiance lumineuse, générée par le moteur
// ============================================================
// Pas de fichier à télécharger : un ciel en dégradé (zénith, horizon, sol) et,
// de jour, une grande boîte à lumière pour les reflets des matières
// brillantes. Trois ambiances : jour, soir, nuit — la nuit reste une couleur,
// jamais un noir.
//
// ⚠ Exposition FIXE d'une ambiance à l'autre : c'est l'ambiance qui s'assombrit,
// pas l'appareil photo qui compense. Relever l'exposition la nuit surexposait
// les faces lumineuses : un rouge allumé virait au rose (mesuré le 10/11/2026).
import * as THREE from 'three';

export type Ambiance = 'jour' | 'nuit';

type Rvb = [number, number, number];

const CIELS: Record<Ambiance, { zenith: Rvb; horizon: Rvb; sol: Rvb; boite: number }> = {
  jour: { zenith: [0.95, 1.0, 1.1], horizon: [1.05, 1.03, 1.0], sol: [0.36, 0.34, 0.32], boite: 4 },
  nuit: { zenith: [0.045, 0.062, 0.14], horizon: [0.11, 0.108, 0.145], sol: [0.03, 0.031, 0.045], boite: 0 },
};

export function creerEnvironnement(renderer: THREE.WebGLRenderer, ambiance: Ambiance): THREE.WebGLRenderTarget {
  const c = CIELS[ambiance];
  const scene = new THREE.Scene();
  const geoCiel = new THREE.SphereGeometry(60, 48, 24);
  const matCiel = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uZenith: { value: new THREE.Vector3(...c.zenith) },
      uHorizon: { value: new THREE.Vector3(...c.horizon) },
      uSol: { value: new THREE.Vector3(...c.sol) },
    },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uSol; varying vec3 vDir;
      void main() {
        float h = normalize(vDir).y;
        vec3 c = h > 0.0 ? mix(uHorizon, uZenith, pow(h, 0.6)) : mix(uHorizon, uSol, pow(-h, 0.4));
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  scene.add(new THREE.Mesh(geoCiel, matCiel));
  const jetables: { dispose(): void }[] = [geoCiel, matCiel];
  if (c.boite > 0) {
    // boîte à lumière en haut à gauche, du côté de la caméra (l'enseigne regarde +z)
    const geo = new THREE.PlaneGeometry(34, 26);
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(c.boite, c.boite * 0.98, c.boite * 0.94), side: THREE.DoubleSide });
    const boite = new THREE.Mesh(geo, mat);
    boite.position.set(-26, 34, 30);
    boite.lookAt(0, 0, 0);
    scene.add(boite);
    jetables.push(geo, mat);
  }
  const pmrem = new THREE.PMREMGenerator(renderer);
  const cible = pmrem.fromScene(scene, 0, 0.1, 200);
  pmrem.dispose();
  for (const j of jetables) j.dispose();
  return cible;
}

/** Direction de la lumière principale, DEPUIS le mur VERS la lampe (repère du mur) */
export const DIRECTION_CLE = new THREE.Vector3(-0.45, 0.8, 0.55).normalize();

export const REGLAGES: Record<
  Ambiance,
  { cle: number; couleurCle: number; eblouissement: number; fond: number; reflet: number; voile: Rvb; vignette: number; ombrePhoto: number; /** luminance du mur blanc sous le réverbère de nuit (vue neutre) */ reverbere: number }
> = {
  jour: { cle: 1, couleurCle: 0xfff6ea, eblouissement: 0.5, fond: 0xb9bcc0, reflet: 1, voile: [0, 0, 0], vignette: 0, ombrePhoto: 0.42, reverbere: 0 },
  nuit: { cle: 0.014, couleurCle: 0xa9c1ff, eblouissement: 0.5, fond: 0x10131c, reflet: 0.15, voile: [0.012, 0.014, 0.024], vignette: 0.3, ombrePhoto: 0.08, reverbere: 0.1 },
};
