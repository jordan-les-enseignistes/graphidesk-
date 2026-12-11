// ============================================================
// Éblouissement SÉLECTIF
// ============================================================
// Le léger débord lumineux autour d'une surface qui émet. Il ne s'applique
// QU'AUX surfaces marquées `userData.emission` : la scène est rendue une
// seconde fois avec tout le reste en noir (ce qui conserve l'occultation :
// une lettre devant un néon le cache). Un mur, même blanc, ne peut donc
// jamais « prendre feu ». Aucun seuil de luminosité.
import * as THREE from 'three';
import { VERTEX_PLEIN_ECRAN, cibleHdr, passe } from './passes';

export interface Emission {
  /** couleur linéaire de la lumière émise */
  couleur: THREE.Color;
  /** luminance : 1 = blanc de l'écran, au-delà = « plus que blanc » */
  intensite: number;
  /** motif de la surface (dégradé, visuel imprimé) : la lumière émise le reprend */
  carte?: THREE.Texture;
}

export class Eblouissement {
  private emission: THREE.WebGLRenderTarget;
  private bas: THREE.WebGLRenderTarget[] = [];
  private haut: THREE.WebGLRenderTarget[] = [];
  private noir = new THREE.MeshBasicMaterial({ color: 0x000000 });
  private mats = new WeakMap<THREE.Material, THREE.MeshBasicMaterial>();

  private matBas = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: { tSource: { value: null }, uDemi: { value: new THREE.Vector2() } },
    vertexShader: VERTEX_PLEIN_ECRAN,
    fragmentShader: /* glsl */ `
      uniform sampler2D tSource; uniform vec2 uDemi; varying vec2 vUv;
      void main() {
        vec3 s = texture2D(tSource, vUv).rgb * 4.0;
        s += texture2D(tSource, vUv + vec2(-uDemi.x, -uDemi.y)).rgb;
        s += texture2D(tSource, vUv + vec2( uDemi.x, -uDemi.y)).rgb;
        s += texture2D(tSource, vUv + vec2(-uDemi.x,  uDemi.y)).rgb;
        s += texture2D(tSource, vUv + vec2( uDemi.x,  uDemi.y)).rgb;
        gl_FragColor = vec4(s / 8.0, 1.0);
      }`,
  });
  private matHaut = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: { tSource: { value: null }, tBase: { value: null }, uDemi: { value: new THREE.Vector2() }, uBase: { value: 1 } },
    vertexShader: VERTEX_PLEIN_ECRAN,
    fragmentShader: /* glsl */ `
      uniform sampler2D tSource; uniform sampler2D tBase; uniform vec2 uDemi; uniform float uBase; varying vec2 vUv;
      void main() {
        vec3 s = texture2D(tSource, vUv + vec2(-2.0 * uDemi.x, 0.0)).rgb;
        s += texture2D(tSource, vUv + vec2(-uDemi.x,  uDemi.y)).rgb * 2.0;
        s += texture2D(tSource, vUv + vec2(0.0,  2.0 * uDemi.y)).rgb;
        s += texture2D(tSource, vUv + vec2( uDemi.x,  uDemi.y)).rgb * 2.0;
        s += texture2D(tSource, vUv + vec2( 2.0 * uDemi.x, 0.0)).rgb;
        s += texture2D(tSource, vUv + vec2( uDemi.x, -uDemi.y)).rgb * 2.0;
        s += texture2D(tSource, vUv + vec2(0.0, -2.0 * uDemi.y)).rgb;
        s += texture2D(tSource, vUv + vec2(-uDemi.x, -uDemi.y)).rgb * 2.0;
        gl_FragColor = vec4(s / 12.0 + texture2D(tBase, vUv).rgb * uBase, 1.0);
      }`,
  });

  constructor(
    private renderer: THREE.WebGLRenderer,
    /** nombre de paliers de diffusion : 6 sur ordinateur, 4 sur téléphone */
    private niveaux = 6
  ) {
    this.emission = cibleHdr(2, 2, { depthBuffer: true });
  }

  redimensionner(largeur: number, hauteur: number): void {
    let l = Math.max(2, largeur >> 1);
    let h = Math.max(2, hauteur >> 1);
    this.emission.setSize(l, h);
    for (const c of [...this.bas, ...this.haut]) c.dispose();
    this.bas = [];
    this.haut = [];
    for (let i = 0; i < this.niveaux; i++) {
      l = Math.max(2, l >> 1);
      h = Math.max(2, h >> 1);
      this.bas.push(cibleHdr(l, h));
      this.haut.push(cibleHdr(l, h));
    }
  }

  private matEmission(source: THREE.Material, e: Emission): THREE.MeshBasicMaterial {
    let m = this.mats.get(source);
    if (!m) {
      m = new THREE.MeshBasicMaterial({ side: source.side });
      this.mats.set(source, m);
    }
    m.color.copy(e.couleur).multiplyScalar(e.intensite);
    if (m.map !== (e.carte ?? null)) {
      m.map = e.carte ?? null;
      m.needsUpdate = true;
    }
    return m;
  }

  /** Rend la lumière émise seule, la diffuse, et renvoie l'image à additionner. */
  rendre(scene: THREE.Scene, camera: THREE.Camera): THREE.Texture {
    this.capturer(scene, camera, true);
    return this.diffuser();
  }

  /**
   * Ajoute à l'image de lumière ce que la scène émet. `effacer = false` pour
   * cumuler plusieurs prises (en mode photo, chaque mur est rendu à son tour).
   */
  capturer(scene: THREE.Scene, camera: THREE.Camera, effacer: boolean): void {
    const r = this.renderer;
    const sauvegarde: [THREE.Mesh, THREE.Material | THREE.Material[]][] = [];
    const masques: THREE.Object3D[] = [];
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) {
        // lignes d'aide, repères : jamais dans l'image de lumière
        if ((o as THREE.Line).isLine && o.visible) {
          o.visible = false;
          masques.push(o);
        }
        return;
      }
      sauvegarde.push([m, m.material]);
      const e = m.userData.emission as Emission | (Emission | null)[] | undefined;
      if (Array.isArray(m.material)) {
        m.material = m.material.map((mat, i) => {
          const ei = Array.isArray(e) ? e[i] : e;
          return ei ? this.matEmission(mat, ei) : this.noir;
        });
      } else {
        const ei = Array.isArray(e) ? e[0] : e;
        m.material = ei ? this.matEmission(m.material, ei) : this.noir;
      }
    });
    const fond = scene.background;
    scene.background = null;
    const couleurFond = r.getClearColor(new THREE.Color());
    const alphaFond = r.getClearAlpha();
    const auto = r.autoClear;
    r.setClearColor(0x000000, 1);
    r.setRenderTarget(this.emission);
    r.autoClear = false;
    if (effacer) r.clear();
    r.render(scene, camera);
    r.autoClear = auto;
    r.setClearColor(couleurFond, alphaFond);
    scene.background = fond;
    for (const [m, mat] of sauvegarde) m.material = mat;
    for (const o of masques) o.visible = true;
  }

  /** Diffuse l'image de lumière et renvoie l'image à additionner. */
  diffuser(): THREE.Texture {
    const r = this.renderer;
    // descente : image de plus en plus petite et diffuse
    let source: THREE.WebGLRenderTarget = this.emission;
    for (const cible of this.bas) {
      this.matBas.uniforms.tSource.value = source.texture;
      this.matBas.uniforms.uDemi.value.set(0.5 / source.width, 0.5 / source.height);
      passe(r, this.matBas, cible);
      source = cible;
    }
    // remontée : chaque palier ajoute sa part, du plus large au plus serré
    let cumul = this.bas[this.bas.length - 1];
    for (let i = this.bas.length - 2; i >= 0; i--) {
      this.matHaut.uniforms.tSource.value = cumul.texture;
      this.matHaut.uniforms.tBase.value = this.bas[i].texture;
      this.matHaut.uniforms.uDemi.value.set(0.5 / cumul.width, 0.5 / cumul.height);
      passe(r, this.matHaut, this.haut[i]);
      cumul = this.haut[i];
    }
    r.setRenderTarget(null);
    return cumul.texture;
  }

  get paliers(): number {
    return this.niveaux;
  }

  dispose(): void {
    this.emission.dispose();
    for (const c of [...this.bas, ...this.haut]) c.dispose();
    this.noir.dispose();
    this.matBas.dispose();
    this.matHaut.dispose();
  }
}
