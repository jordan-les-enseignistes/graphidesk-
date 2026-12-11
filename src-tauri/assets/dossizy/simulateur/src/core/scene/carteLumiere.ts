// ============================================================
// Carte de lumière d'un plan récepteur (mur, face de caisson)
// ============================================================
// Ce que le plan REÇOIT de l'enseigne, calculé depuis sa forme réelle :
//   - rouge/vert/bleu : lumière émise vers le plan (halo de rétroéclairage,
//     lueur d'un tube…), avec la couleur de chaque émetteur ;
//   - alpha : part du ciel masquée par l'enseigne (ombre de contact).
//
// Physique : une surface lumineuse placée à la distance d d'un plan l'éclaire
// selon le noyau K(r) = d² / π (r² + d²)². La lumière reçue vaut donc la
// silhouette de l'émetteur « étalée » par ce noyau. Le même noyau donne la
// part de ciel cachée par un objet opaque. On l'approche par trois flous
// gaussiens (0,5 d, 1,2 d et 3 d), calculés par la carte graphique.
//
// Aucun seuil : la carte ÉCLAIRE la matière du récepteur (voir recepteur.ts),
// elle ne s'ajoute pas par-dessus l'image.
import * as THREE from 'three';
import type { Boite } from '../geometrie/polygones';
import { VERTEX_PLEIN_ECRAN, cibleHdr, passe } from './passes';

export interface SourceCarte {
  /** objets plats, placés dans le repère du plan récepteur */
  objets: THREE.Object3D[];
  /** distance entre ces objets et le plan (même unité que le plan) */
  distance: number;
}

const ADDITION = {
  depthTest: false,
  depthWrite: false,
  side: THREE.DoubleSide,
  blending: THREE.CustomBlending,
  blendEquation: THREE.AddEquation,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneFactor,
  blendSrcAlpha: THREE.OneFactor,
  blendDstAlpha: THREE.OneFactor,
} as const;

/** Matériau d'un émetteur dans la carte : sa luminance, en couleur */
export function matEmetteur(couleur: THREE.Color, puissance: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    ...ADDITION,
    uniforms: { uCouleur: { value: couleur.clone().multiplyScalar(puissance) } },
    vertexShader: 'void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform vec3 uCouleur; void main(){ gl_FragColor = vec4(uCouleur, 0.0); }',
  });
}

/** Matériau d'un objet opaque dans la carte : il masque le ciel */
export function matOcculteur(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    ...ADDITION,
    vertexShader: 'void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'void main(){ gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); }',
  });
}

const SIGMAS = [0.5, 1.2, 3.0];
const POIDS = [0.42, 0.4, 0.18];

export class CarteLumiere {
  readonly uTexture: { value: THREE.Texture | null } = { value: null };
  readonly uOrigine = { value: new THREE.Vector2() };
  readonly uTaille = { value: new THREE.Vector2(1, 1) };

  private cible: THREE.WebGLRenderTarget | null = null;
  private masque: THREE.WebGLRenderTarget | null = null;
  private niveaux: { a: THREE.WebGLRenderTarget; b: THREE.WebGLRenderTarget }[] = [];
  private camera = new THREE.OrthographicCamera();
  private scene = new THREE.Scene();

  private matCopie = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: { tSource: { value: null } },
    vertexShader: VERTEX_PLEIN_ECRAN,
    fragmentShader: 'uniform sampler2D tSource; varying vec2 vUv; void main(){ gl_FragColor = texture2D(tSource, vUv); }',
  });
  private matFlou = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: { tSource: { value: null }, uPas: { value: new THREE.Vector2() }, uSigma: { value: 1 } },
    vertexShader: VERTEX_PLEIN_ECRAN,
    fragmentShader: /* glsl */ `
      uniform sampler2D tSource; uniform vec2 uPas; uniform float uSigma; varying vec2 vUv;
      void main() {
        vec4 somme = vec4(0.0); float total = 0.0;
        for (int i = -8; i <= 8; i++) {
          float x = float(i);
          float p = exp(-x * x / (2.0 * uSigma * uSigma));
          somme += texture2D(tSource, vUv + uPas * x) * p; total += p;
        }
        gl_FragColor = somme / total;
      }`,
  });
  private matAjout = new THREE.ShaderMaterial({
    ...ADDITION,
    uniforms: { tSource: { value: null }, uPoids: { value: 1 } },
    vertexShader: VERTEX_PLEIN_ECRAN,
    fragmentShader: 'uniform sampler2D tSource; uniform float uPoids; varying vec2 vUv; void main(){ gl_FragColor = texture2D(tSource, vUv) * uPoids; }',
  });

  constructor(
    private renderer: THREE.WebGLRenderer,
    /** pixels sur le grand côté : 1024 sur ordinateur, moins sur téléphone */
    public resolution = 1024
  ) {}

  private preparer(l: number, h: number): void {
    if (this.cible && this.cible.width === l && this.cible.height === h) return;
    this.liberer();
    this.cible = cibleHdr(l, h);
    this.masque = cibleHdr(l, h, { samples: 4 });
    let nl = l;
    let nh = h;
    for (let k = 0; k < 7; k++) {
      this.niveaux.push({ a: cibleHdr(nl, nh), b: cibleHdr(nl, nh) });
      nl = Math.max(2, nl >> 1);
      nh = Math.max(2, nh >> 1);
    }
  }

  /** Recalcule la carte. À n'appeler que lorsque l'enseigne change (pas quand la caméra bouge). */
  calculer(boite: Boite, sources: SourceCarte[]): void {
    const r = this.renderer;
    const l = boite.maxX - boite.minX;
    const h = boite.maxY - boite.minY;
    const pxParUnite = this.resolution / Math.max(l, h);
    this.preparer(Math.max(8, Math.round(l * pxParUnite)), Math.max(8, Math.round(h * pxParUnite)));
    this.uOrigine.value.set(boite.minX, boite.minY);
    this.uTaille.value.set(l, h);

    const cam = this.camera;
    cam.left = boite.minX;
    cam.right = boite.maxX;
    cam.bottom = boite.minY;
    cam.top = boite.maxY;
    cam.near = 1;
    cam.far = 2e6;
    cam.position.set(0, 0, 1e6);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();

    const couleurFond = r.getClearColor(new THREE.Color());
    const alphaFond = r.getClearAlpha();
    r.setClearColor(0x000000, 0);
    r.setRenderTarget(this.cible);
    r.clear();

    for (const source of sources) {
      // 1. silhouettes de la source
      this.scene.clear();
      for (const o of source.objets) this.scene.add(o);
      r.setRenderTarget(this.masque);
      r.clear();
      r.render(this.scene, cam);
      // 2. trois flous, additionnés dans la carte
      for (let i = 0; i < SIGMAS.length; i++) this.flouAjoute(SIGMAS[i] * source.distance * pxParUnite, POIDS[i]);
    }
    this.scene.clear();
    r.setRenderTarget(null);
    r.setClearColor(couleurFond, alphaFond);
    this.uTexture.value = this.cible!.texture;
  }

  private flouAjoute(sigmaPx: number, poids: number): void {
    const r = this.renderer;
    let source: THREE.Texture = this.masque!.texture;
    if (sigmaPx > 0.3) {
      // plus le flou est large, plus on le calcule sur une image réduite
      let k = 0;
      let s = sigmaPx;
      while (s > 3 && k < this.niveaux.length - 1) {
        s /= 2;
        k++;
      }
      for (let i = 1; i <= k; i++) {
        this.matCopie.uniforms.tSource.value = source;
        passe(r, this.matCopie, this.niveaux[i].a);
        source = this.niveaux[i].a.texture;
      }
      const n = this.niveaux[k];
      this.matFlou.uniforms.uSigma.value = Math.max(0.3, s);
      this.matFlou.uniforms.tSource.value = source;
      this.matFlou.uniforms.uPas.value.set(1 / n.a.width, 0);
      passe(r, this.matFlou, n.b);
      this.matFlou.uniforms.tSource.value = n.b.texture;
      this.matFlou.uniforms.uPas.value.set(0, 1 / n.a.height);
      passe(r, this.matFlou, n.a);
      source = n.a.texture;
    }
    this.matAjout.uniforms.tSource.value = source;
    this.matAjout.uniforms.uPoids.value = poids;
    passe(r, this.matAjout, this.cible, false);
  }

  private liberer(): void {
    this.cible?.dispose();
    this.masque?.dispose();
    for (const n of this.niveaux) {
      n.a.dispose();
      n.b.dispose();
    }
    this.niveaux = [];
    this.cible = null;
    this.masque = null;
  }

  dispose(): void {
    this.liberer();
    this.matCopie.dispose();
    this.matFlou.dispose();
    this.matAjout.dispose();
  }
}

/**
 * Fait d'un matériau standard un RÉCEPTEUR : il est éclairé par la carte et
 * assombri par l'ombre de contact. Le plan doit être en z = 0 de son repère,
 * et la carte exprimée dans ses coordonnées locales (x, y).
 */
export type PriseCarte = Pick<CarteLumiere, 'uTexture' | 'uOrigine' | 'uTaille'>;

export function rendreRecepteur(materiau: THREE.MeshStandardMaterial, carte: PriseCarte, forceOmbre = 0.9): void {
  materiau.onBeforeCompile = (shader) => {
    shader.uniforms.uCarte = carte.uTexture;
    shader.uniforms.uCarteOrigine = carte.uOrigine;
    shader.uniforms.uCarteTaille = carte.uTaille;
    shader.uniforms.uCarteOmbre = { value: forceOmbre };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vCarteUv;\nuniform vec2 uCarteOrigine;\nuniform vec2 uCarteTaille;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCarteUv = (position.xy - uCarteOrigine) / uCarteTaille;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vCarteUv;\nuniform sampler2D uCarte;\nuniform float uCarteOmbre;')
      .replace(
        '#include <aomap_fragment>',
        /* glsl */ `#include <aomap_fragment>
        {
          vec2 dedans = step(vec2(0.0), vCarteUv) * step(vCarteUv, vec2(1.0));
          vec4 carte = texture2D(uCarte, vCarteUv) * dedans.x * dedans.y;
          float cache = clamp(carte.a * uCarteOmbre, 0.0, 1.0);
          reflectedLight.indirectDiffuse *= 1.0 - cache;
          reflectedLight.indirectSpecular *= 1.0 - cache;
          // Une peinture, même sombre, renvoie une part de la lumière qu'elle reçoit
          // sans la teinter : sur un mur foncé, le halo restait presque invisible.
          totalEmissiveRadiance += mix(diffuseColor.rgb, vec3(1.0), 0.2) * carte.rgb;
        }`
      );
  };
  materiau.customProgramCacheKey = () => 'recepteur-carte';
  materiau.needsUpdate = true;
}
