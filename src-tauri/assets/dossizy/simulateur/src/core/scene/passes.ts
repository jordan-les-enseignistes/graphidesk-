// Passes plein écran : un seul triangle, partagé par tous les traitements d'image.
import * as THREE from 'three';

const geometrie = new THREE.BufferGeometry();
geometrie.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
geometrie.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const maille = new THREE.Mesh(geometrie);
maille.frustumCulled = false;

export const geometriePleinEcran = geometrie;

export const VERTEX_PLEIN_ECRAN = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

/** Dessine `materiau` sur toute la cible. `effacer = false` pour additionner à ce qui s'y trouve. */
export function passe(
  renderer: THREE.WebGLRenderer,
  materiau: THREE.Material,
  cible: THREE.WebGLRenderTarget | null,
  effacer = true
): void {
  const auto = renderer.autoClear;
  renderer.autoClear = effacer;
  maille.material = materiau;
  renderer.setRenderTarget(cible);
  renderer.render(maille, camera);
  renderer.autoClear = auto;
}

export function cibleHdr(l: number, h: number, options: Partial<THREE.RenderTargetOptions> = {}): THREE.WebGLRenderTarget {
  return new THREE.WebGLRenderTarget(Math.max(2, l), Math.max(2, h), {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    wrapS: THREE.ClampToEdgeWrapping,
    wrapT: THREE.ClampToEdgeWrapping,
    depthBuffer: false,
    ...options,
  });
}
