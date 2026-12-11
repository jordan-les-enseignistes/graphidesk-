// ============================================================
// Moteur de scène
// ============================================================
// Une scène = un MUR (neutre, ou la photo du client) + des CALQUES (une
// enseigne chacun) + une AMBIANCE (jour, soir, nuit).
//
// Repère du mur : plan z = 0, les enseignes s'en éloignent vers +z, en mm.
// Tout ce qui tient au mur (calques, lumière principale) est rangé dans
// `groupeMur` : en mode photo, c'est ce groupe qu'on oriente pour suivre la
// perspective de la façade ; l'enseigne reste un objet rigide.
//
// Sur une photo, chaque enseigne tient à UN mur, et il peut y en avoir
// plusieurs (la façade, un mur en retour…) : chacun a son orientation, ses 4
// points d'alignement et sa carte de lumière. `groupeMur` porte le mur EN
// COURS (celui de l'enseigne sélectionnée, ou celui qu'on est en train de
// rendre) ; l'image se compose mur après mur, dans la même profondeur.
//
// Chaîne de rendu (uniquement à la demande, jamais en continu) :
//   1. cartes de lumière (seulement si une enseigne a changé)
//   2. scène → image HDR (une passe par mur en mode photo)
//   3. lumière émise seule → éblouissement sélectif
//   4. assemblage : exposition, balance, courbe de tons neutre, sRGB
import * as THREE from 'three';
import { type Boite, type Region, unirBoites, versFormes } from '../geometrie/polygones';
import type { Enseigne, Projecteur } from '../produits/types';
import { CarteLumiere, type PriseCarte, type SourceCarte, matEmetteur, matOcculteur, rendreRecepteur } from './carteLumiere';
import { Eblouissement } from './eblouissement';
import { VERTEX_PLEIN_ECRAN, cibleHdr, geometriePleinEcran, passe } from './passes';
import { type Ambiance, DIRECTION_CLE, REGLAGES, creerEnvironnement } from './studio';
import { GLSL_TONS } from './tons';

export type { Ambiance } from './studio';

export interface Placement {
  /** position du centre sur le mur, en mm */
  x: number;
  y: number;
  /** agrandissement homothétique */
  echelle: number;
  /** rotation à plat sur le mur, en radians */
  rotation: number;
}

export interface Calque {
  id: number;
  nom: string;
  enseigne: Enseigne;
  placement: Placement;
  visible: boolean;
  /** mode photo : le mur qui porte l'enseigne */
  mur?: number;
}

/** Un mur de la photo */
export interface MurPhoto {
  id: number;
  position: THREE.Vector3;
  /** lacet, tangage, roulis (radians) */
  orientation: { lacet: number; tangage: number; roulis: number };
  /** les 4 points posés par le client sur un rectangle de sa façade (fractions de l'image), null s'il n'a pas aligné */
  points: { x: number; y: number }[] | null;
}

interface MurInterne extends MurPhoto {
  carte: CarteLumiere;
  sale: boolean;
  geometrie: THREE.BufferGeometry | null;
  cleGeometrie: string;
}

/** Ce qu'il faut pour retrouver la vue sur photo (annuler / rétablir) */
export interface EtatVue {
  photo: { image: TexImageSource; largeur: number; hauteur: number } | null;
  champ: number;
  murs: { id: number; position: [number, number, number]; orientation: { lacet: number; tangage: number; roulis: number }; points: { x: number; y: number }[] | null }[];
  murActif: number;
}

export type Vue = 'face' | 'gauche' | 'droite' | 'plongee' | 'contre' | 'rasant' | 'dos';

const ANGLES: Record<Vue, [number, number]> = {
  face: [0, 0],
  gauche: [-32, 9],
  droite: [32, 9],
  plongee: [-18, 30],
  contre: [-18, -24],
  rasant: [-74, 5],
  dos: [-152, 12],
};

export interface Qualite {
  ratioPixelsMax: number;
  /** pixels de la carte de lumière sur son grand côté */
  carte: number;
  /** paliers de diffusion de l'éblouissement */
  paliers: number;
  ombres: number;
  anticrenelage: number;
}
export const QUALITE_ORDINATEUR: Qualite = { ratioPixelsMax: 2, carte: 1024, paliers: 6, ombres: 2048, anticrenelage: 4 };
/** Téléphone : mêmes calculs, définitions réduites (à indiquer au client) */
export const QUALITE_MOBILE: Qualite = { ratioPixelsMax: 1.5, carte: 512, paliers: 4, ombres: 1024, anticrenelage: 2 };

interface Interne {
  calque: Calque;
  noeud: THREE.Group;
  sources: { noeud: THREE.Group; distanceMm: number }[];
  cartes: CarteLumiere[];
  /** projecteurs réels (rampe, spots) */
  lumieres: { lampe: THREE.SpotLight; projecteur: Projecteur }[];
  jetables: { dispose(): void }[];
}

/** De jour, un projecteur ne pèse presque rien face au soleil (l'appareil photo est réglé sur le jour). */
const APPOINT_DE_JOUR = 0.14;
const DE_FACE = { lacet: 0, tangage: 0, roulis: 0 };

const PART_ENV = 0.45;
const PART_CLE = 0.55;

// La photo du client NE PASSE PAS par la courbe de tons (qui ternirait ses
// couleurs vives) : la scène écrit, dans le canal alpha de l'image HDR, la
// part de photo à faire réapparaître (alpha = 1 - part), et l'assemblage final
// recompose la photo telle qu'elle est entrée. Une enseigne opaque écrit
// alpha = 1 : elle cache la photo. Le mur écrit la lumière qu'il REÇOIT en
// plus (halo) et l'ombre qui l'assombrit.
const GLSL_PHOTO = /* glsl */ `
uniform sampler2D uPhoto;
uniform vec2 uResolution;
vec3 photoBase() { return texture2D(uPhoto, gl_FragCoord.xy / uResolution).rgb; }
`;

/**
 * Où est le ciel sur une photo de façade ? De jour il est la zone la plus
 * claire ; de nuit il doit être la plus sombre. On le repère une fois, au
 * chargement : ce qui est RELIÉ AU HAUT de l'image, lisse, et soit bleu, soit
 * blanc de nuage. Un mur clair mais teinté (beige, crème) n'est pas pris ; si
 * le « ciel » couvre l'essentiel de l'image, c'est un mur : on n'en tient pas
 * compte. Renvoie une petite carte adoucie (1 = ciel).
 */
function carteDuCiel(image: TexImageSource, largeur: number, hauteur: number): THREE.DataTexture {
  const L = 192;
  const H = Math.max(2, Math.round((L * hauteur) / largeur));
  const toile = document.createElement('canvas');
  toile.width = L;
  toile.height = H;
  const ctx = toile.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(image as CanvasImageSource, 0, 0, L, H);
  const px = ctx.getImageData(0, 0, L, H).data;
  const clarte = new Float32Array(L * H);
  const candidat = new Uint8Array(L * H);
  for (let i = 0; i < L * H; i++) {
    const r = px[i * 4];
    const g = px[i * 4 + 1];
    const b = px[i * 4 + 2];
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const maxi = Math.max(r, g, b);
    const saturation = (maxi - Math.min(r, g, b)) / Math.max(maxi, 1);
    clarte[i] = l;
    const bleu = b > r * 1.1 && b >= g * 0.97 && l > 85;
    const nuage = l > 200 && saturation < 0.13;
    candidat[i] = bleu || nuage ? 1 : 0;
  }
  const ciel = new Uint8Array(L * H);
  const pile: number[] = [];
  for (let x = 0; x < L; x++) {
    if (candidat[x]) {
      ciel[x] = 1;
      pile.push(x);
    }
  }
  const limite = Math.floor(H * 0.8);
  let aire = 0;
  while (pile.length) {
    const i = pile.pop()!;
    aire++;
    const x = i % L;
    const y = (i - x) / L;
    for (const v of [x > 0 ? i - 1 : -1, x < L - 1 ? i + 1 : -1, y > 0 ? i - L : -1, y < limite ? i + L : -1]) {
      // le ciel est lisse : on ne franchit pas un bord franc (toit, enseigne, câble épais)
      if (v >= 0 && !ciel[v] && candidat[v] && Math.abs(clarte[v] - clarte[i]) < 16) {
        ciel[v] = 1;
        pile.push(v);
      }
    }
  }
  const donnees = new Uint8Array(L * H);
  if (aire < L * H * 0.62) {
    // adouci sur 2 pixels, et retourné : la texture a son origine en bas
    const flou = new Float32Array(L * H);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < L; x++) {
        let s = 0;
        let n = 0;
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            const xx = x + dx;
            const yy = y + dy;
            if (xx < 0 || yy < 0 || xx >= L || yy >= H) continue;
            s += ciel[yy * L + xx];
            n++;
          }
        }
        flou[y * L + x] = s / n;
      }
    }
    for (let y = 0; y < H; y++) for (let x = 0; x < L; x++) donnees[(H - 1 - y) * L + x] = Math.round(flou[y * L + x] * 255);
  }
  const texture = new THREE.DataTexture(donnees, L, H, THREE.RedFormat, THREE.UnsignedByteType);
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

export class Moteur {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(28, 1, 10, 1e6);
  readonly groupeMur = new THREE.Group();
  vue: Vue = 'gauche';
  /** vrai dès que le client a tourné librement : aucun des angles proposés n'est plus le bon */
  vueLibre = false;
  /** rotation libre autour de l'enseigne (vue neutre) : angles en radians, zoom 1 = cadrage normal */
  readonly orbite = { lacet: (-32 * Math.PI) / 180, tangage: (9 * Math.PI) / 180, zoom: 1 };
  private grille: THREE.LineSegments | null = null;
  /** part de l image ou l enseigne doit tenir (-1 a 1) : le bas est reserve a la barre de reglages */
  readonly marges = { haut: 0.74, bas: -0.5, cote: 0.8 };
  ambiance: Ambiance = 'jour';
  /** murs de la photo (vide en vue neutre) */
  private murs: MurInterne[] = [];
  murActif = 0;
  private prochainMur = 1;

  private mur: THREE.Mesh;
  private matMur = new THREE.MeshStandardMaterial({ color: 0xe9e6df, roughness: 0.93, metalness: 0 });
  private matMurPhoto: THREE.MeshLambertMaterial;
  private fondPhoto: THREE.Mesh;
  private cle = new THREE.DirectionalLight(0xffffff, 1);
  /** la nuit, en vue neutre : un réverbère hors champ, seule source du décor */
  private reverbere = new THREE.SpotLight(0xffe2c4, 0, 0, 0.7, 1, 2);
  private carteNeutre: CarteLumiere;
  private geoNeutre: THREE.BufferGeometry;
  /** la carte du mur en cours de rendu : les matières du mur lisent ces prises */
  private uCarte: PriseCarte = { uTexture: { value: null }, uOrigine: { value: new THREE.Vector2() }, uTaille: { value: new THREE.Vector2(1, 1) } };
  private grilleVisible = false;
  /** vrai pendant qu'on retouche la photo (effacer une ancienne enseigne) : on ne voit qu'elle */
  enseignesCachees = false;
  private eblouissement: Eblouissement;
  private cibleScene: THREE.WebGLRenderTarget;
  private envs: Record<Ambiance, THREE.WebGLRenderTarget>;
  private internes: Interne[] = [];
  private carteSale = true;
  private intensiteEnv = 1;
  private intensiteCle = 1;
  private balance = new THREE.Vector3(1, 1, 1);
  /** reflet d'une matière mate vue de face, mesuré de jour */
  private refletJour = 0.04;
  private uReflet = { value: 0.04 };
  private photo: { texture: THREE.Texture; ciel: THREE.DataTexture; aspect: number; image: TexImageSource; largeur: number; hauteur: number } | null = null;
  private uPhoto = {
    uPhoto: { value: null as THREE.Texture | null },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uForceOmbre: { value: 0.5 },
    uTonsReflet: this.uReflet,
  };
  private matAssemblage: THREE.ShaderMaterial;

  constructor(
    readonly canvas: HTMLCanvasElement,
    readonly qualite: Qualite = QUALITE_ORDINATEUR
  ) {
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' }));
    r.toneMapping = THREE.NoToneMapping;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.shadowMap.autoUpdate = false;

    this.envs = { jour: creerEnvironnement(r, 'jour'), nuit: creerEnvironnement(r, 'nuit') };
    this.calibrer();

    this.carteNeutre = new CarteLumiere(r, qualite.carte);
    rendreRecepteur(this.matMur, this.uCarte);
    this.geoNeutre = new THREE.PlaneGeometry(1, 1);
    this.mur = new THREE.Mesh(this.geoNeutre, this.matMur);
    this.mur.receiveShadow = true;
    this.cle.castShadow = true;
    this.cle.shadow.mapSize.set(qualite.ombres, qualite.ombres);
    this.cle.shadow.bias = -0.0004;
    this.cle.shadow.normalBias = 0.6;
    this.cle.shadow.radius = 3;
    this.reverbere.castShadow = true;
    this.reverbere.shadow.mapSize.set(qualite.ombres, qualite.ombres);
    this.reverbere.shadow.bias = -0.0004;
    this.reverbere.shadow.normalBias = 0.6;
    this.reverbere.shadow.radius = 5;
    this.reverbere.visible = false;
    this.groupeMur.add(this.mur, this.cle, this.cle.target, this.reverbere, this.reverbere.target);
    this.scene.add(this.groupeMur);

    // --- mode photo : le mur prend la photo du client pour matière ---
    // ⚠ Le mur d'une photo n'est pas une surface opaque : il AJOUTE à l'image la
    // lumière qu'il reçoit et y laisse l'ombre la plus forte, sans écrire dans la
    // profondeur. Opaque, le plan d'un mur coupait l'enseigne d'un autre mur dès
    // qu'il passait devant elle (vu le 12/11/2026 avec deux murs d'angles opposés).
    this.matMurPhoto = new THREE.MeshLambertMaterial({
      color: 0xffffff,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      blendEquationAlpha: THREE.MaxEquation,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneFactor,
    });
    this.matMurPhoto.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uPhoto, {
        uCarte: this.uCarte.uTexture,
        uCarteOrigine: this.uCarte.uOrigine,
        uCarteTaille: this.uCarte.uTaille,
      });
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vCarteUv;\nuniform vec2 uCarteOrigine;\nuniform vec2 uCarteTaille;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCarteUv = (position.xy - uCarteOrigine) / uCarteTaille;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vCarteUv;\nuniform sampler2D uCarte;\nuniform float uForceOmbre;\n' + GLSL_PHOTO)
        .replace(
          '#include <dithering_fragment>',
          /* glsl */ `#include <dithering_fragment>
          {
            vec2 dedans = step(vec2(0.0), vCarteUv) * step(vCarteUv, vec2(1.0));
            vec4 carte = texture2D(uCarte, vCarteUv) * dedans.x * dedans.y;
            // La photo porte déjà la lumière du jour : de la lumière principale on ne
            // garde que l'OMBRE de l'enseigne. Les projecteurs (rampe, spots), eux,
            // éclairent vraiment la façade : c'est ce qui reste de la lumière directe
            // une fois la lumière principale retirée.
            float ombreCle = 1.0;
            #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
              ombreCle = receiveShadow ? getShadow( directionalShadowMap[ 0 ], directionalLightShadows[ 0 ].shadowMapSize, directionalLightShadows[ 0 ].shadowIntensity, directionalLightShadows[ 0 ].shadowBias, directionalLightShadows[ 0 ].shadowRadius, vDirectionalShadowCoord[ 0 ] ) : 1.0;
            #endif
            vec3 partCle = vec3(0.0);
            #if NUM_DIR_LIGHTS > 0
              partCle = saturate(dot(normal, directionalLights[ 0 ].direction)) * directionalLights[ 0 ].color * ombreCle * RECIPROCAL_PI;
            #endif
            vec3 appoint = max(reflectedLight.directDiffuse - partCle, vec3(0.0));
            float ombre = mix(1.0 - uForceOmbre, 1.0, ombreCle);
            float contact = 1.0 - clamp(carte.a, 0.0, 1.0) * uForceOmbre * 1.2;
            // la photo sert de matière : une façade sombre renvoie moins de lumière
            gl_FragColor = vec4(max(photoBase(), vec3(0.1)) * (carte.rgb + appoint), 1.0 - ombre * contact);
          }`
        );
    };
    this.matMurPhoto.customProgramCacheKey = () => 'mur-photo';
    this.fondPhoto = new THREE.Mesh(
      geometriePleinEcran,
      new THREE.ShaderMaterial({
        depthTest: false,
        depthWrite: false,
        uniforms: this.uPhoto,
        vertexShader: VERTEX_PLEIN_ECRAN,
        fragmentShader: 'void main(){ gl_FragColor = vec4(0.0, 0.0, 0.0, 0.0); }',
      })
    );
    this.fondPhoto.frustumCulled = false;
    this.fondPhoto.renderOrder = -1000;
    this.fondPhoto.visible = false;
    this.scene.add(this.fondPhoto);

    this.eblouissement = new Eblouissement(r, qualite.paliers);
    this.cibleScene = cibleHdr(2, 2, { depthBuffer: true, samples: qualite.anticrenelage });
    this.matAssemblage = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tScene: { value: null },
        tEblouissement: { value: null },
        uEblouissement: { value: 0.5 },
        uExposition: { value: 1 },
        uBalance: { value: this.balance },
        uTonsReflet: this.uReflet,
        uVoile: { value: new THREE.Vector3() },
        uPhoto: this.uPhoto.uPhoto,
        uModePhoto: { value: 0 },
        uNuit: { value: 0 },
        uVignette: { value: 0 },
        uCiel: { value: null },
      },
      vertexShader: VERTEX_PLEIN_ECRAN,
      fragmentShader: /* glsl */ `
        uniform vec3 uVoile; uniform sampler2D uPhoto; uniform sampler2D uCiel; uniform float uModePhoto; uniform float uNuit; uniform float uVignette;
        uniform sampler2D tScene; uniform sampler2D tEblouissement;
        uniform float uEblouissement; uniform float uExposition; uniform vec3 uBalance;
        varying vec2 vUv;
        ${GLSL_TONS}
        float alea(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        // Nuit construite à partir d'une photo de jour. Ce n'est PAS un voile :
        //  - l'appareil est réglé pour la nuit : tout descend, les ombres plus
        //    que les clairs, le relief de la façade reste lisible ;
        //  - le ciel, la zone la plus claire de jour, devient la plus sombre ;
        //  - la rue n'est jamais éclairée partout pareil : une lumière de
        //    réverbère, chaude, tombe d'en haut à gauche et décroît ;
        //  - les couleurs se retirent un peu, la teinte reste celle d'une nuit
        //    de ville (froide, pas bleue).
        // (Avant le 12/11/2026 : hautes lumières écrasées + teinte bleue uniforme —
        // l'image restait plate, « on voyait le filtre ».)
        vec3 nuitDepuisJour(vec3 c, vec2 uv) {
          float ciel = texture2D(uCiel, uv).r;
          float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
          float l2 = pow(l, 1.3) * 0.085;
          vec3 t = mix(vec3(l), c, 0.6) * (l2 / max(l, 1e-4)) * vec3(0.82, 0.92, 1.14);
          vec2 q = (uv - vec2(0.14, 0.9)) * vec2(1.0, 1.15);
          float reverbere = exp(-dot(q, q) * 2.4) * (1.0 - ciel);
          t *= 1.0 + 2.6 * reverbere;
          t = mix(t, t * vec3(1.22, 1.0, 0.74), reverbere * 0.75);
          vec3 cielNuit = vec3(0.010, 0.014, 0.027) * (0.75 + 0.5 * uv.y);
          return mix(t, cielNuit, ciel * 0.94);
        }
        void main() {
          vec4 scene = texture2D(tScene, vUv);
          vec3 c = scene.rgb + uEblouissement * texture2D(tEblouissement, vUv).rgb;
          c = tonsNeutre(c * uExposition * uBalance);
          // la nuit est une couleur : les noirs sont relevés vers un bleu (jamais de noir pur)
          c = c + uVoile * (1.0 - c);
          if (uModePhoto > 0.5) {
            // la photo réapparaît là où rien ne la cache ; la lumière reçue s'y ajoute sans jamais saturer d'un coup
            vec3 photo = texture2D(uPhoto, vUv).rgb;
            photo = mix(photo, nuitDepuisJour(photo, vUv), uNuit) * (1.0 - scene.a);
            c = 1.0 - (1.0 - photo) * (1.0 - clamp(c, 0.0, 1.0));
          }
          // la nuit, les bords de l'image s'assombrissent : le regard va vers l'enseigne
          vec2 q = (vUv - 0.5) * vec2(1.0, 0.92);
          c *= 1.0 - uVignette * smoothstep(0.32, 0.82, length(q));
          c = versSrgb(c);
          // tramage : un halo dans le noir ne doit pas faire de marches d'escalier
          c += (alea(gl_FragCoord.xy) - 0.5) / 255.0;
          gl_FragColor = vec4(c, 1.0);
        }`,
    });
    this.appliquerAmbiance();
  }

  // ---------- calibrage de la lumière ----------

  /** Couleur rendue d'une plaque mate tournée vers la caméra, de jour */
  private mesurerPlaque(couleur: number, rugosite: number, avecCle: boolean): THREE.Vector3 {
    const r = this.renderer;
    const sc = new THREE.Scene();
    sc.environment = this.envs.jour.texture;
    sc.environmentIntensity = this.intensiteEnv;
    const geo = new THREE.PlaneGeometry(2, 2);
    const mat = new THREE.MeshStandardMaterial({ color: couleur, roughness: rugosite, metalness: 0 });
    sc.add(new THREE.Mesh(geo, mat));
    if (avecCle) {
      const l = new THREE.DirectionalLight(REGLAGES.jour.couleurCle, this.intensiteCle);
      l.position.copy(DIRECTION_CLE);
      sc.add(l);
    }
    const cam = new THREE.OrthographicCamera(-0.5, 0.5, 0.5, -0.5, 0.1, 10);
    cam.position.z = 5;
    const cible = new THREE.WebGLRenderTarget(4, 4, { type: THREE.FloatType });
    r.setRenderTarget(cible);
    r.render(sc, cam);
    const px = new Float32Array(4);
    r.readRenderTargetPixels(cible, 1, 1, 1, 1, px);
    r.setRenderTarget(null);
    cible.dispose();
    geo.dispose();
    mat.dispose();
    return new THREE.Vector3(px[0], px[1], px[2]);
  }

  /**
   * Règle la lumière pour qu'une face vue de face ressorte de SA couleur :
   * 45 % d'ambiance, 55 % de lumière principale, balance des blancs, et le
   * reflet de la matière (mesuré sur une plaque noire) retiré par la courbe
   * de tons. Mesuré, pas estimé — et indépendant de la taille de l'enseigne.
   */
  private calibrer(): void {
    this.intensiteEnv = 1;
    const env = this.mesurerPlaque(0xffffff, 1, false);
    const lum = (env.x + env.y + env.z) / 3;
    if (lum > 1e-4) this.intensiteEnv = PART_ENV / lum;
    this.intensiteCle = (Math.PI * PART_CLE) / DIRECTION_CLE.z;
    const blanc = this.mesurerPlaque(0xffffff, 0.62, true);
    const noir = this.mesurerPlaque(0x000000, 0.62, true);
    const d = blanc.clone().sub(noir);
    if (d.x > 1e-4 && d.y > 1e-4 && d.z > 1e-4) {
      this.balance.set(1 / d.x, 1 / d.y, 1 / d.z);
      this.refletJour = (noir.x * this.balance.x + noir.y * this.balance.y + noir.z * this.balance.z) / 3;
    }
  }

  // ---------- ambiance ----------

  definirAmbiance(a: Ambiance): void {
    this.ambiance = a;
    this.appliquerAmbiance();
  }

  private appliquerAmbiance(): void {
    const reg = REGLAGES[this.ambiance];
    this.scene.environment = this.envs[this.ambiance].texture;
    this.scene.environmentIntensity = this.intensiteEnv;
    this.cle.color.set(reg.couleurCle);
    this.cle.intensity = this.intensiteCle * reg.cle;
    this.majFond();
    this.uReflet.value = this.refletJour * reg.reflet;
    const u = this.matAssemblage.uniforms;
    u.uExposition.value = 1;
    u.uVoile.value.set(...reg.voile);
    u.uEblouissement.value = reg.eblouissement / this.eblouissement.paliers;
    u.uModePhoto.value = this.photo ? 1 : 0;
    u.uNuit.value = this.ambiance === 'nuit' ? 1 : 0;
    u.uVignette.value = reg.vignette;
    this.uPhoto.uForceOmbre.value = reg.ombrePhoto;
    this.doserProjecteurs();
    this.cadrerOmbres();
  }

  /** Vrai quand la caméra est passée derrière le mur (vue neutre) */
  get deDos(): boolean {
    return !this.photo && Math.cos(this.orbite.lacet) < 0;
  }

  private majFond(): void {
    if (this.photo) {
      this.scene.background = null;
      this.scene.fog = null;
      return;
    }
    // de dos, le mur est retiré pour montrer l'arrière de l'enseigne : fond de studio neutre
    const fond = this.deDos
      ? new THREE.Color(this.ambiance === 'jour' ? 0x9a9ea5 : 0x0c0e13)
      : // de face, le fond prend la teinte du mur : aucune ligne d'horizon ne se voit
        this.matMur.color.clone().multiplyScalar(this.ambiance === 'jour' ? 0.92 : 0.05);
    this.scene.background = fond;
    // vu de côté, le mur file vers l'horizon : il se fond dans le lointain au lieu de s'arrêter net
    const e = this.emprise();
    const taille = Math.max(e.maxX - e.minX, e.maxY - e.minY);
    const d = this.camera.position.distanceTo(new THREE.Vector3((e.minX + e.maxX) / 2, (e.minY + e.maxY) / 2, 0));
    this.scene.fog = this.deDos ? null : new THREE.Fog(fond, d + taille * 1.5, d + taille * 9);
  }

  /** Intensité des projecteurs : selon la taille donnée à l'enseigne, et l'heure */
  private doserProjecteurs(): void {
    const k = this.ambiance === 'jour' ? APPOINT_DE_JOUR : 1;
    for (const i of this.internes) {
      const e = i.calque.placement.echelle;
      for (const { lampe, projecteur } of i.lumieres) {
        lampe.intensity = projecteur.candela * e * e * k;
        // le « haut » du faisceau est celui de l'enseigne (mur incliné, enseigne tournée)
        i.noeud.updateMatrixWorld(true);
        lampe.shadow.camera.up.set(0, 1, 0).transformDirection(i.noeud.matrixWorld);
        if (lampe.castShadow) {
          const portee = new THREE.Vector3(...projecteur.position).distanceTo(new THREE.Vector3(...projecteur.cible)) * e;
          lampe.shadow.camera.near = Math.max(1, portee * 0.25);
          lampe.shadow.camera.far = portee * 4;
          lampe.shadow.camera.updateProjectionMatrix();
        }
      }
    }
  }

  // ---------- mur ----------

  definirCouleurMur(couleur: string): void {
    this.matMur.color.set(couleur);
    this.appliquerAmbiance();
  }

  /** Passe en mode photo (ou revient au mur neutre avec `null`). */
  definirPhoto(image: TexImageSource | null, largeur = 1, hauteur = 1): void {
    this.photo?.texture.dispose();
    this.photo?.ciel.dispose();
    for (const m of this.murs) this.libererMur(m);
    this.murs = [];
    if (!image) {
      this.photo = null;
      this.murActif = 0;
      this.mur.material = this.matMur;
      this.mur.geometry = this.geoNeutre;
      this.fondPhoto.visible = false;
      this.chargerMur(null);
      this.camera.fov = 28;
    } else {
      const texture = new THREE.Texture(image as HTMLImageElement);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.minFilter = THREE.LinearFilter;
      texture.generateMipmaps = false;
      texture.needsUpdate = true;
      const ciel = carteDuCiel(image, largeur, hauteur);
      this.photo = { texture, ciel, aspect: largeur / hauteur, image, largeur, hauteur };
      this.uPhoto.uPhoto.value = texture;
      this.matAssemblage.uniforms.uCiel.value = ciel;
      this.mur.material = this.matMurPhoto;
      this.fondPhoto.visible = true;
      // objectif de téléphone ordinaire : 75° de champ sur la diagonale
      const demiDiag = Math.tan((75 * Math.PI) / 360);
      this.camera.fov = (2 * Math.atan(demiDiag / Math.hypot(1, this.photo.aspect)) * 180) / Math.PI;
      this.camera.position.set(0, 0, 0);
      this.camera.rotation.set(0, 0, 0);
      const e = this.emprise();
      const demiL = Math.tan((this.camera.fov * Math.PI) / 360) * this.photo.aspect;
      const distance = Math.max(e.maxX - e.minX, e.maxY - e.minY, this.profondeurMax()) / 0.42 / (2 * demiL);
      const mur = this.creerMur(new THREE.Vector3(0, distance * 0.12, -distance), DE_FACE);
      this.murActif = mur.id;
      for (const i of this.internes) i.calque.mur = mur.id;
      this.chargerMur(mur);
    }
    this.vueLibre = false;
    this.appliquerAmbiance();
    this.carteSale = true;
    this.cadrer();
  }

  get enModePhoto(): boolean {
    return this.photo !== null;
  }
  get aspectPhoto(): number | null {
    return this.photo?.aspect ?? null;
  }

  // ---------- les murs de la photo ----------

  private creerMur(position: THREE.Vector3, orientation: { lacet: number; tangage: number; roulis: number }, id = this.prochainMur): MurInterne {
    this.prochainMur = Math.max(this.prochainMur, id + 1);
    const m: MurInterne = {
      id,
      position: position.clone(),
      orientation: { ...orientation },
      points: null,
      carte: new CarteLumiere(this.renderer, this.qualite.carte),
      sale: true,
      geometrie: null,
      cleGeometrie: '',
    };
    this.murs.push(m);
    return m;
  }

  private libererMur(m: MurInterne): void {
    m.carte.dispose();
    m.geometrie?.dispose();
  }

  private murCourant(): MurInterne | null {
    return this.murs.find((m) => m.id === this.murActif) ?? this.murs[0] ?? null;
  }

  /** Place `groupeMur` sur un mur (ou à plat, en vue neutre) */
  private chargerMur(m: MurInterne | null): void {
    const g = this.groupeMur;
    if (!m) {
      g.position.set(0, 0, 0);
      g.rotation.set(0, 0, 0);
    } else {
      g.position.copy(m.position);
      g.rotation.set(m.orientation.tangage, m.orientation.lacet, m.orientation.roulis, 'YXZ');
    }
    g.updateMatrixWorld(true);
  }

  /** Les murs de la photo (lecture seule) */
  get mursPhoto(): readonly MurPhoto[] {
    return this.murs;
  }

  /** Le mur d'un calque (le premier mur si le sien n'existe plus) */
  murDe(c: Calque): number {
    return this.murs.some((m) => m.id === c.mur) ? (c.mur as number) : (this.murs[0]?.id ?? 0);
  }

  /** Le mur sur lequel portent les gestes, la grille et l'alignement */
  activerMur(id: number): void {
    if (!this.photo || id === this.murActif || !this.murs.some((m) => m.id === id)) return;
    this.murActif = id;
    this.chargerMur(this.murCourant());
    if (this.grilleVisible) this.afficherGrille(true);
  }

  /** Un mur de plus (autre pan de façade) : il part de l'orientation du mur en cours. Renvoie son identifiant. */
  ajouterMur(): number {
    const base = this.murCourant();
    if (!base) return 0;
    const m = this.creerMur(base.position, base.orientation);
    return m.id;
  }

  /** Orientation du mur en cours (mode photo) */
  get orientation(): { lacet: number; tangage: number; roulis: number } {
    return this.murCourant()?.orientation ?? DE_FACE;
  }

  /** Le mur en cours a-t-il été aligné par 4 points ? */
  get murAligne(): boolean {
    return !!this.murCourant()?.points;
  }

  /** Les 4 points d'alignement du mur en cours, en pixels de l'image affichée (null s'il n'y en a pas) */
  pointsAlignement(): { x: number; y: number }[] | null {
    const p = this.murCourant()?.points;
    if (!p) return null;
    const r = this.canvas.getBoundingClientRect();
    return p.map((q) => ({ x: q.x * r.width, y: q.y * r.height }));
  }

  /** Oriente le mur en cours (mode photo). Le point `pivot` (repère du mur) reste à sa place à l'écran. */
  orienter(lacet: number, tangage: number, roulis: number, pivot?: { x: number; y: number }, garderPoints = false): void {
    const m = this.murCourant();
    if (!m) return;
    const g = this.groupeMur;
    const local = new THREE.Vector3(pivot?.x ?? 0, pivot?.y ?? 0, 0);
    g.updateMatrixWorld(true);
    const avant = local.clone().applyMatrix4(g.matrixWorld);
    m.orientation.lacet = THREE.MathUtils.clamp(lacet, -1.25, 1.25);
    m.orientation.tangage = THREE.MathUtils.clamp(tangage, -0.9, 0.9);
    m.orientation.roulis = roulis;
    g.rotation.set(m.orientation.tangage, m.orientation.lacet, m.orientation.roulis, 'YXZ');
    g.updateMatrixWorld(true);
    const apres = local.clone().applyMatrix4(g.matrixWorld);
    g.position.add(avant.sub(apres));
    g.updateMatrixWorld(true);
    m.position.copy(g.position);
    // une orientation réglée à la main n'est plus celle des 4 points
    if (!garderPoints) m.points = null;
    m.sale = true;
  }

  /** Remet le mur en cours de face (annule l'alignement) */
  remettreDeFace(pivot?: { x: number; y: number }): void {
    this.orienter(0, 0, 0, pivot);
  }

  /**
   * « Aligner sur ma façade » : le client pose 4 points sur un rectangle de sa
   * façade (vitrine, bandeau, porte) — haut-gauche, haut-droit, bas-droit,
   * bas-gauche, en pixels de l'écran. Les côtés opposés d'un rectangle sont
   * parallèles en vrai : leurs fuyantes donnent l'orientation exacte du mur.
   * Renvoie false si les points ne décrivent pas un rectangle vu par devant.
   */
  orienterDepuisRectangle(points: { x: number; y: number }[], pivot?: { x: number; y: number }): boolean {
    const m = this.murCourant();
    if (points.length !== 4 || !this.photo || !m) return false;
    const rect = this.canvas.getBoundingClientRect();
    const aspect = this.camera.aspect;
    // coordonnées normalisées : x de -aspect à +aspect, y de -1 (bas) à +1 (haut)
    const norme = points.map((q) => ({ x: ((q.x / rect.width) * 2 - 1) * aspect, y: 1 - (q.y / rect.height) * 2 }));
    const [hg, hd, bd, bg] = norme;
    // point de fuite de deux droites de l'image (coordonnées homogènes)
    const fuite = (a1: typeof hg, a2: typeof hg, b1: typeof hg, b2: typeof hg) => {
      const la = new THREE.Vector3(a1.x, a1.y, 1).cross(new THREE.Vector3(a2.x, a2.y, 1));
      const lb = new THREE.Vector3(b1.x, b1.y, 1).cross(new THREE.Vector3(b2.x, b2.y, 1));
      return la.cross(lb);
    };
    const fx = fuite(hg, hd, bg, bd);
    const fy = fuite(bg, hg, bd, hd);
    const g = this.groupeMur;
    g.updateMatrixWorld(true);
    const local = new THREE.Vector3(pivot?.x ?? 0, pivot?.y ?? 0, 0);
    const appui = local.clone().applyMatrix4(g.matrixWorld);
    // Deux directions perpendiculaires du mur → la focale de la photo, quand les
    // deux fuyantes existent (sinon on garde l'objectif de téléphone supposé).
    // Une photo n'a qu'une focale : c'est le PREMIER mur aligné qui la donne.
    const autreAligne = this.murs.some((x) => x !== m && x.points);
    if (!autreAligne && Math.abs(fx.z) > 1e-6 && Math.abs(fy.z) > 1e-6) {
      const produit = (fx.x / fx.z) * (fy.x / fy.z) + (fx.y / fx.z) * (fy.y / fy.z);
      if (produit < 0) {
        const champ = (2 * Math.atan(Math.sqrt(-1 / produit)) * 180) / Math.PI;
        if (champ > 18 && champ < 105 && Math.abs(champ - this.camera.fov) > 1e-3) {
          // changer de focale sans que rien ne bouge ni ne change de taille à l'image :
          // tout s'éloigne (ou se rapproche) dans l'axe de la caméra
          const rapport = Math.tan((this.camera.fov * Math.PI) / 360) / Math.tan((champ * Math.PI) / 360);
          this.camera.fov = champ;
          appui.z *= rapport;
          for (const x of this.murs) {
            if (x === m) continue;
            x.position.z *= rapport;
            x.sale = true;
          }
        }
      }
    }
    this.camera.updateProjectionMatrix();
    const demi = Math.tan((this.camera.fov * Math.PI) / 360);
    const sens = (f: THREE.Vector3, depuis: typeof hg, vers: typeof hg) => {
      const d = Math.abs(f.z) > 1e-6 ? new THREE.Vector3((f.x / f.z) * demi, (f.y / f.z) * demi, -1) : new THREE.Vector3(f.x, f.y, 0);
      d.normalize();
      // en avançant le long de d depuis « depuis », on doit aller vers « vers » à l'image
      const vx = d.x + depuis.x * demi * d.z;
      const vy = d.y + depuis.y * demi * d.z;
      if (vx * (vers.x - depuis.x) + vy * (vers.y - depuis.y) < 0) d.negate();
      return d;
    };
    const dx = sens(fx, hg, hd);
    const dyBrut = sens(fy, bg, hg);
    const z = dx.clone().cross(dyBrut).normalize();
    if (!(z.z > 0.05)) {
      this.chargerMur(m);
      return false;
    }
    const y = z.clone().cross(dx).normalize();
    const euler = new THREE.Euler().setFromRotationMatrix(new THREE.Matrix4().makeBasis(dx, y, z), 'YXZ');
    m.orientation.lacet = euler.y;
    m.orientation.tangage = euler.x;
    m.orientation.roulis = euler.z;
    g.rotation.set(euler.x, euler.y, euler.z, 'YXZ');
    g.updateMatrixWorld(true);
    // le point d'appui (l'enseigne) reste au même endroit de l'image, à la même taille
    g.position.add(appui.sub(local.clone().applyMatrix4(g.matrixWorld)));
    g.updateMatrixWorld(true);
    m.position.copy(g.position);
    m.points = points.map((q) => ({ x: q.x / rect.width, y: q.y / rect.height }));
    m.sale = true;
    this.cadrer();
    return true;
  }

  /** La photo de fond, telle qu'elle est (pour la retoucher) */
  get imagePhoto(): { image: TexImageSource; largeur: number; hauteur: number } | null {
    return this.photo ? { image: this.photo.image, largeur: this.photo.largeur, hauteur: this.photo.hauteur } : null;
  }

  /** Remplace l'image de la photo (retouche) sans rien changer aux murs ni aux enseignes */
  remplacerImagePhoto(image: TexImageSource, largeur: number, hauteur: number): void {
    if (!this.photo) return;
    const vue = this.etatVue();
    const murs = this.internes.map((i) => i.calque.mur);
    this.definirPhoto(image, largeur, hauteur);
    this.restaurerVue({ ...vue, photo: { image, largeur, hauteur } });
    this.internes.forEach((i, n) => (i.calque.mur = murs[n]));
    this.majPlacements();
  }

  /** La vue sur photo, pour annuler / rétablir */
  etatVue(): EtatVue {
    return {
      photo: this.photo ? { image: this.photo.image, largeur: this.photo.largeur, hauteur: this.photo.hauteur } : null,
      champ: this.camera.fov,
      murs: this.murs.map((m) => ({ id: m.id, position: [m.position.x, m.position.y, m.position.z], orientation: { ...m.orientation }, points: m.points ? m.points.map((q) => ({ ...q })) : null })),
      murActif: this.murActif,
    };
  }

  restaurerVue(v: EtatVue): void {
    if ((v.photo?.image ?? null) !== (this.photo?.image ?? null)) this.definirPhoto(v.photo?.image ?? null, v.photo?.largeur, v.photo?.hauteur);
    if (!v.photo) return;
    for (const m of this.murs) this.libererMur(m);
    this.murs = [];
    for (const d of v.murs) {
      const m = this.creerMur(new THREE.Vector3(...d.position), d.orientation, d.id);
      m.points = d.points ? d.points.map((q) => ({ ...q })) : null;
    }
    this.murActif = this.murs.some((m) => m.id === v.murActif) ? v.murActif : (this.murs[0]?.id ?? 0);
    this.camera.fov = v.champ;
    this.chargerMur(this.murCourant());
    this.cadrer();
  }

  // ---------- calques ----------

  definirCalques(calques: Calque[]): void {
    for (const i of this.internes) {
      this.groupeMur.remove(i.noeud);
      for (const c of i.cartes) c.dispose();
      for (const j of i.jetables) j.dispose();
    }
    this.internes = calques.map((calque) => this.monter(calque));
    this.majPlacements();
    this.cadrer();
  }

  private maillesPlates(regions: Region[], materiau: THREE.Material, jetables: { dispose(): void }[]): THREE.Mesh {
    const geo = new THREE.ShapeGeometry(versFormes(regions), 1);
    jetables.push(geo, materiau);
    return new THREE.Mesh(geo, materiau);
  }

  private monter(calque: Calque): Interne {
    const e = calque.enseigne;
    const noeud = new THREE.Group();
    noeud.add(e.groupe);
    this.groupeMur.add(noeud);
    const jetables: { dispose(): void }[] = [];
    const sources: Interne['sources'] = [];
    for (const l of e.lumieresMur) {
      const n = new THREE.Group();
      n.add(this.maillesPlates(l.regions, matEmetteur(new THREE.Color(l.couleur), l.puissance), jetables));
      sources.push({ noeud: n, distanceMm: l.distanceMm });
    }
    // les objets opaques sont regroupés par distance au mur
    const parDistance = new Map<number, THREE.Group>();
    for (const o of e.occulteursMur) {
      if (o.distanceMm <= 0.5) continue; // plaqué au mur : rien ne dépasse de sa propre silhouette
      const cle = Math.round(o.distanceMm);
      let n = parDistance.get(cle);
      if (!n) {
        n = new THREE.Group();
        parDistance.set(cle, n);
        sources.push({ noeud: n, distanceMm: o.distanceMm });
      }
      n.add(this.maillesPlates(o.regions, matOcculteur(), jetables));
    }
    // faces de l'enseigne qui reçoivent elles-mêmes de la lumière
    const cartes: CarteLumiere[] = [];
    for (const rec of e.recepteurs) {
      const carte = new CarteLumiere(this.renderer, Math.round(this.qualite.carte * 0.75));
      const src: SourceCarte[] = rec.sources.map((s) => ({
        objets: [this.maillesPlates(s.regions, matEmetteur(new THREE.Color(s.couleur), s.puissance), jetables)],
        distance: s.distanceMm,
      }));
      const marge = Math.max(...rec.sources.map((s) => s.distanceMm)) * 8;
      carte.calculer({ minX: rec.boite.minX - marge, minY: rec.boite.minY - marge, maxX: rec.boite.maxX + marge, maxY: rec.boite.maxY + marge }, src);
      for (const m of rec.materiaux) rendreRecepteur(m, carte, 0);
      cartes.push(carte);
    }
    // projecteurs réels : ils suivent l'enseigne (placement, taille)
    const lumieres: Interne['lumieres'] = [];
    for (const p of e.projecteurs) {
      const lampe = new THREE.SpotLight(p.couleur, 0, 0, p.angle, p.penombre, 2);
      lampe.position.set(...p.position);
      lampe.target.position.set(...p.cible);
      if (p.ombre) {
        lampe.castShadow = true;
        const cote = Math.max(512, this.qualite.ombres >> 1);
        lampe.shadow.mapSize.set(cote, cote);
        lampe.shadow.bias = -0.0005;
        lampe.shadow.normalBias = 0.6;
        lampe.shadow.radius = 4;
      }
      if (p.coupeHaut !== undefined) {
        // coupe-flux : une image projetée par la source, noire au-dessus de la barre
        const toile = document.createElement('canvas');
        toile.width = 4;
        toile.height = 256;
        const ctx = toile.getContext('2d')!;
        const limite = 1 - (0.5 + 0.5 * THREE.MathUtils.clamp(p.coupeHaut, -1, 1));
        const degrade = ctx.createLinearGradient(0, 0, 0, 256);
        degrade.addColorStop(Math.max(0, limite - 0.012), '#000000');
        degrade.addColorStop(Math.min(1, limite + 0.03), '#ffffff');
        ctx.fillStyle = degrade;
        ctx.fillRect(0, 0, 4, 256);
        const cache = new THREE.CanvasTexture(toile);
        cache.minFilter = THREE.LinearFilter;
        cache.generateMipmaps = false;
        lampe.map = cache;
        jetables.push(cache);
      }
      noeud.add(lampe, lampe.target);
      jetables.push(lampe);
      lumieres.push({ lampe, projecteur: p });
    }
    return { calque, noeud, sources, cartes, lumieres, jetables };
  }

  /** À appeler après avoir modifié le placement ou la visibilité d'un calque. */
  majPlacements(): void {
    for (const i of this.internes) {
      const p = i.calque.placement;
      for (const n of [i.noeud, ...i.sources.map((s) => s.noeud)]) {
        n.position.set(p.x, p.y, 0);
        n.scale.setScalar(p.echelle);
        n.rotation.z = p.rotation;
        n.visible = i.calque.visible;
        n.updateMatrixWorld(true);
      }
    }
    this.carteSale = true;
    for (const m of this.murs) m.sale = true;
    this.doserProjecteurs();
    this.cadrerOmbres();
  }

  /** Emprise d'un calque sur le mur (boîte englobante, rotation comprise) */
  empriseCalque(c: Calque): Boite {
    const b = c.enseigne.boite;
    const p = c.placement;
    const cos = Math.abs(Math.cos(p.rotation));
    const sin = Math.abs(Math.sin(p.rotation));
    const demiL = ((b.maxX - b.minX) / 2) * p.echelle;
    const demiH = ((b.maxY - b.minY) / 2) * p.echelle;
    const cx = p.x + ((b.minX + b.maxX) / 2) * p.echelle;
    const cy = p.y + ((b.minY + b.maxY) / 2) * p.echelle;
    const l = demiL * cos + demiH * sin;
    const h = demiL * sin + demiH * cos;
    return { minX: cx - l, minY: cy - h, maxX: cx + l, maxY: cy + h };
  }

  /** Emprise des enseignes visibles ; en mode photo, celles d'un mur (le mur en cours par défaut) */
  emprise(mur?: number): Boite {
    const cible = this.photo ? (mur ?? this.murCourant()?.id ?? 0) : null;
    let b: Boite | null = null;
    for (const i of this.internes) {
      if (!i.calque.visible) continue;
      if (cible !== null && this.murDe(i.calque) !== cible) continue;
      const e = this.empriseCalque(i.calque);
      b = b ? unirBoites(b, e) : e;
    }
    return b ?? { minX: -500, minY: -150, maxX: 500, maxY: 150 };
  }

  private profondeurMax(): number {
    let p = 20;
    for (const i of this.internes) p = Math.max(p, i.calque.enseigne.profondeurMm * i.calque.placement.echelle);
    return p;
  }

  /** Calcule la carte de lumière d'un mur (ou du mur neutre avec `null`) et la renvoie branchée */
  private calculerCarte(carte: CarteLumiere, mur: number | null): void {
    const e = this.emprise(mur ?? undefined);
    const sources: SourceCarte[] = [];
    let dMax = 0;
    for (const i of this.internes) {
      if (!i.calque.visible) continue;
      if (mur !== null && this.murDe(i.calque) !== mur) continue;
      for (const s of i.sources) {
        const d = s.distanceMm * i.calque.placement.echelle;
        dMax = Math.max(dMax, d);
        sources.push({ objets: [s.noeud], distance: d });
      }
    }
    const taille = Math.max(e.maxX - e.minX, e.maxY - e.minY);
    const marge = Math.min(Math.max(dMax * 9, taille * 0.08), taille * 1.2);
    carte.calculer({ minX: e.minX - marge, minY: e.minY - marge, maxX: e.maxX + marge, maxY: e.maxY + marge }, sources);
  }

  private brancherCarte(carte: CarteLumiere): void {
    this.uCarte.uTexture.value = carte.uTexture.value;
    this.uCarte.uOrigine.value.copy(carte.uOrigine.value);
    this.uCarte.uTaille.value.copy(carte.uTaille.value);
  }

  // ---------- cadrage ----------

  private cadrerOmbres(mur?: number): void {
    const e = this.emprise(mur);
    const cx = (e.minX + e.maxX) / 2;
    const cy = (e.minY + e.maxY) / 2;
    const rayon = Math.hypot(e.maxX - e.minX, e.maxY - e.minY) / 2 + this.profondeurMax() * 3;
    this.cle.target.position.set(cx, cy, 0);
    this.cle.position.set(cx, cy, 0).addScaledVector(DIRECTION_CLE, rayon * 4);
    const cam = this.cle.shadow.camera;
    cam.left = -rayon * 1.15;
    cam.right = rayon * 1.15;
    cam.top = rayon * 1.15;
    cam.bottom = -rayon * 1.15;
    cam.near = rayon * 0.5;
    cam.far = rayon * 8;
    cam.updateProjectionMatrix();

    // Le réverbère de nuit (vue neutre) : en haut à gauche, hors champ. Sa lumière
    // décroît le long du mur et allonge l'ombre de l'enseigne : c'est lui qui
    // fait une nuit, et non un jour assombri.
    const nuit = this.ambiance === 'nuit' && !this.photo;
    this.reverbere.visible = nuit;
    if (nuit) {
      const taille = Math.max(e.maxX - e.minX, e.maxY - e.minY);
      const pos = new THREE.Vector3(cx - taille * 0.95, cy + taille * 1.15, taille * 1.25 + this.profondeurMax());
      const cible = new THREE.Vector3(cx + taille * 0.08, cy - taille * 0.05, 0);
      this.reverbere.position.copy(pos);
      this.reverbere.target.position.copy(cible);
      const vers = cible.clone().sub(pos);
      const d2 = vers.lengthSq();
      const cosMur = Math.abs(vers.z) / Math.sqrt(d2);
      this.reverbere.intensity = (REGLAGES.nuit.reverbere * Math.PI * d2) / cosMur;
      this.reverbere.angle = Math.atan((taille * 1.9) / Math.sqrt(d2));
      const sc = this.reverbere.shadow.camera;
      sc.near = Math.sqrt(d2) * 0.2;
      sc.far = Math.sqrt(d2) * 4;
      sc.updateProjectionMatrix();
    }
  }

  /** Cadre la vue. En mode neutre : caméra proportionnelle à l'enseigne (même image à toute taille). */
  cadrer(): void {
    const cam = this.camera;
    if (this.photo) {
      let dMin = Infinity;
      let dMax = 0;
      for (const m of this.murs) {
        const d = m.position.length();
        dMin = Math.min(dMin, d);
        dMax = Math.max(dMax, d);
      }
      if (!isFinite(dMin)) dMin = dMax = 1000;
      cam.near = Math.max(1, dMin * 0.05);
      cam.far = dMax * 400;
      this.cadrerOmbres();
    } else {
      const e = this.emprise();
      const l = e.maxX - e.minX;
      const h = e.maxY - e.minY;
      const taille = Math.max(l, h);
      // mur « sans bord » : il déborde largement du champ. La géométrie est
      // décalée (et non la maille) : la carte de lumière lit les coordonnées
      // locales du mur, qui doivent rester celles du repère du mur.
      const cote = taille * 80;
      const cx = (e.minX + e.maxX) / 2;
      const cy = (e.minY + e.maxY) / 2;
      const cle = `${Math.round(cote)}/${Math.round(cx)}/${Math.round(cy)}`;
      if (this.mur.userData.cle !== cle) {
        this.geoNeutre.dispose();
        this.geoNeutre = new THREE.PlaneGeometry(cote, cote).translate(cx, cy, 0);
        this.mur.userData.cle = cle;
      }
      this.mur.geometry = this.geoNeutre;
      this.cadrerOmbres();
      const prof = this.profondeurMax();
      const { lacet, tangage } = this.orbite;
      const direction = new THREE.Vector3(Math.sin(lacet) * Math.cos(tangage), Math.sin(tangage), Math.cos(lacet) * Math.cos(tangage));
      const centre = new THREE.Vector3((e.minX + e.maxX) / 2, (e.minY + e.maxY) / 2, prof / 2);
      const coins: THREE.Vector3[] = [];
      for (const x of [e.minX, e.maxX]) for (const y of [e.minY, e.maxY]) for (const z of [0, prof]) coins.push(new THREE.Vector3(x, y, z));
      // Distance trouvée en PROJETANT l'enseigne : elle tient dans l'image sous tous
      // les angles, et reste au-dessus de la barre de réglages (bas de l'image).
      const { haut: HAUT, bas: BAS, cote: COTE } = this.marges;
      let d = taille * 3;
      const cible = centre.clone();
      for (let tour = 0; tour < 4; tour++) {
        cam.position.copy(cible).addScaledVector(direction, d);
        cam.lookAt(cible);
        cam.near = Math.max(1, d * 0.2);
        cam.far = d + taille * 120;
        cam.updateProjectionMatrix();
        cam.updateMatrixWorld(true);
        let xMax = 0;
        let yMin = Infinity;
        let yMax = -Infinity;
        for (const c of coins) {
          const v = c.clone().project(cam);
          xMax = Math.max(xMax, Math.abs(v.x));
          yMin = Math.min(yMin, v.y);
          yMax = Math.max(yMax, v.y);
        }
        const facteur = Math.max(xMax / COTE, (yMax - yMin) / (HAUT - BAS));
        d *= facteur;
        // l'enseigne est remontée : son milieu vise le milieu de la zone libre
        const milieu = (yMax + yMin) / 2 / facteur;
        const haut = new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion);
        cible.addScaledVector(haut, (milieu - (HAUT + BAS) / 2) * d * Math.tan((cam.fov * Math.PI) / 360));
      }
      d /= this.orbite.zoom;
      cam.position.copy(cible).addScaledVector(direction, d);
      cam.lookAt(cible);
      cam.near = Math.max(1, d * 0.05);
      cam.far = d + taille * 120;
      this.majFond();
    }
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld(true);
  }

  definirVue(vue: Vue): void {
    this.vue = vue;
    this.vueLibre = false;
    this.orbite.lacet = (ANGLES[vue][0] * Math.PI) / 180;
    this.orbite.tangage = (ANGLES[vue][1] * Math.PI) / 180;
    this.orbite.zoom = 1;
    this.cadrer();
  }

  /**
   * Rotation libre (vue neutre) : on tourne tout autour de l'enseigne, de côté
   * comme de dos. Passé derrière, le mur s'efface pour montrer l'arrière de
   * l'enseigne et ses fixations.
   */
  tourner(dLacet: number, dTangage: number): void {
    if (this.photo) return;
    const tour = Math.PI * 2;
    this.orbite.lacet = ((((this.orbite.lacet + dLacet + Math.PI) % tour) + tour) % tour) - Math.PI;
    // on s'arrête juste avant la verticale : au-delà, l'image se retournerait
    this.orbite.tangage = THREE.MathUtils.clamp(this.orbite.tangage + dTangage, -1.4, 1.4);
    this.vueLibre = true;
    this.cadrer();
  }

  zoomer(facteur: number): void {
    if (this.photo) return;
    this.orbite.zoom = THREE.MathUtils.clamp(this.orbite.zoom * facteur, 0.4, 3.2);
    this.cadrer();
  }

  /** Quadrillage du mur en cours : pour contrôler à l'œil qu'il suit bien les lignes de la façade. */
  afficherGrille(visible: boolean): void {
    this.grilleVisible = visible;
    if (this.grille) {
      this.groupeMur.remove(this.grille);
      this.grille.geometry.dispose();
      (this.grille.material as THREE.Material).dispose();
      this.grille = null;
    }
    if (!visible) return;
    const e = this.emprise();
    // discret et limité aux abords de l'enseigne : on doit voir la façade et les poignées avant lui
    const pas = Math.max(e.maxY - e.minY, 1) * 0.6;
    const cx = (e.minX + e.maxX) / 2;
    const cy = (e.minY + e.maxY) / 2;
    const n = 5;
    const pts: number[] = [];
    for (let i = -n; i <= n; i++) {
      pts.push(cx - n * pas, cy + i * pas, 1, cx + n * pas, cy + i * pas, 1);
      pts.push(cx + i * pas, cy - n * pas, 1, cx + i * pas, cy + n * pas, 1);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    this.grille = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0xffe9a8, depthTest: false, transparent: true, opacity: 0.3 }));
    this.grille.renderOrder = 999;
    this.groupeMur.add(this.grille);
  }

  /** Image en haute définition (téléchargement, devis). */
  exporterPng(grandCote = 2800): Promise<Blob> {
    const r = this.renderer;
    const rect = this.canvas.getBoundingClientRect();
    const k = grandCote / Math.max(rect.width, rect.height);
    const L = Math.round(rect.width * k);
    const H = Math.round(rect.height * k);
    // ⚠ taille en pixels RÉELS, rapport de pixels forcé à 1 : rien ne se cumule d'un export à l'autre
    r.setPixelRatio(1);
    r.setSize(L, H, false);
    this.cibleScene.setSize(L, H);
    this.eblouissement.redimensionner(L, H);
    this.uPhoto.uResolution.value.set(L, H);
    const grille = this.grilleVisible;
    if (grille) this.afficherGrille(false);
    this.rendre();
    return new Promise((resolve, reject) => {
      this.canvas.toBlob((blob) => {
        if (grille) this.afficherGrille(true);
        this.redimensionner(rect.width, rect.height);
        this.rendre();
        if (blob) resolve(blob);
        else reject(new Error("L'image n'a pas pu être produite."));
      }, 'image/png');
    });
  }

  redimensionner(largeur: number, hauteur: number): void {
    const r = this.renderer;
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.qualite.ratioPixelsMax));
    r.setSize(largeur, hauteur, false);
    const L = this.canvas.width;
    const H = this.canvas.height;
    this.cibleScene.setSize(L, H);
    this.eblouissement.redimensionner(L, H);
    this.uPhoto.uResolution.value.set(L, H);
    this.camera.aspect = largeur / hauteur;
    this.cadrer();
  }

  // ---------- rendu ----------

  /** Prépare la scène pour le rendu d'un mur de la photo */
  private preparerMur(m: MurInterne): void {
    this.chargerMur(m);
    for (const i of this.internes) i.noeud.visible = !this.enseignesCachees && i.calque.visible && this.murDe(i.calque) === m.id;
    if (this.grille) this.grille.visible = m.id === this.murActif;
    // Le mur n'est dessiné qu'aux abords de ses enseignes (là où tombent leur
    // ombre et leur lumière) : un plan sans bord couperait à travers les
    // enseignes des autres murs.
    const e = this.emprise(m.id);
    const marge = Math.max(e.maxX - e.minX, e.maxY - e.minY) * 1.35 + this.profondeurMax() * 3;
    const cle = [e.minX - marge, e.minY - marge, e.maxX + marge, e.maxY + marge].map((v) => Math.round(v)).join('/');
    if (m.cleGeometrie !== cle || !m.geometrie) {
      m.geometrie?.dispose();
      m.geometrie = new THREE.PlaneGeometry(e.maxX - e.minX + 2 * marge, e.maxY - e.minY + 2 * marge).translate((e.minX + e.maxX) / 2, (e.minY + e.maxY) / 2, 0);
      m.cleGeometrie = cle;
    }
    this.mur.geometry = m.geometrie;
    if (m.sale) {
      this.calculerCarte(m.carte, m.id);
      m.sale = false;
    }
    this.brancherCarte(m.carte);
    this.cadrerOmbres(m.id);
    for (const i of this.internes) for (const { lampe } of i.lumieres) lampe.shadow.camera.up.set(0, 1, 0).transformDirection(i.noeud.matrixWorld);
  }

  rendre(): void {
    const r = this.renderer;
    if (!this.photo) {
      if (this.carteSale) {
        this.calculerCarte(this.carteNeutre, null);
        this.carteSale = false;
      }
      this.brancherCarte(this.carteNeutre);
      r.shadowMap.needsUpdate = true;
      r.setRenderTarget(this.cibleScene);
      r.render(this.scene, this.camera);
      this.eblouissement.capturer(this.scene, this.camera, true);
    } else {
      // un mur après l'autre, dans la même image et la même profondeur
      let passes = this.murs.filter((m) => this.internes.some((i) => i.calque.visible && this.murDe(i.calque) === m.id));
      const courant = this.murCourant();
      if (passes.length === 0 && courant) passes = [courant];
      const auto = r.autoClear;
      passes.forEach((m, n) => {
        this.preparerMur(m);
        this.fondPhoto.visible = n === 0;
        r.shadowMap.needsUpdate = true;
        r.setRenderTarget(this.cibleScene);
        r.autoClear = n === 0;
        r.render(this.scene, this.camera);
        r.autoClear = auto;
        // le mur n'émet rien et ne doit masquer la lueur d'aucune enseigne
        this.mur.visible = false;
        this.eblouissement.capturer(this.scene, this.camera, n === 0);
        this.mur.visible = true;
      });
      // la scène revient sur le mur en cours (gestes, poignées)
      this.fondPhoto.visible = true;
      for (const i of this.internes) i.noeud.visible = i.calque.visible;
      if (this.grille) this.grille.visible = true;
      this.chargerMur(courant);
    }
    const lueur = this.eblouissement.diffuser();
    this.matAssemblage.uniforms.tScene.value = this.cibleScene.texture;
    this.matAssemblage.uniforms.tEblouissement.value = lueur;
    passe(r, this.matAssemblage, null);
  }

  /** Couleur affichée à un endroit de l'image (fractions de l'écran, origine en haut à gauche). */
  lirePixel(xFraction: number, yFraction: number): [number, number, number] {
    this.rendre();
    const gl = this.renderer.getContext();
    const px = new Uint8Array(4);
    const x = Math.min(this.canvas.width - 1, Math.round(xFraction * this.canvas.width));
    const y = Math.min(this.canvas.height - 1, Math.round((1 - yFraction) * this.canvas.height));
    gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return [px[0], px[1], px[2]];
  }

  /** Toute l'image affichée (lignes du bas vers le haut), pour les mesures du banc. */
  lireImage(): { largeur: number; hauteur: number; pixels: Uint8Array } {
    this.rendre();
    const gl = this.renderer.getContext();
    const pixels = new Uint8Array(this.canvas.width * this.canvas.height * 4);
    gl.readPixels(0, 0, this.canvas.width, this.canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    return { largeur: this.canvas.width, hauteur: this.canvas.height, pixels };
  }

  // ---------- passerelles écran ↔ mur (gestes) ----------

  /** Matrice d'un mur de la photo (le mur en cours si `mur` est omis) */
  private matriceMur(mur?: number): THREE.Matrix4 {
    const m = mur === undefined || mur === this.murActif ? null : this.murs.find((x) => x.id === mur);
    if (!m) {
      this.groupeMur.updateMatrixWorld(true);
      return this.groupeMur.matrixWorld;
    }
    const rotation = new THREE.Quaternion().setFromEuler(new THREE.Euler(m.orientation.tangage, m.orientation.lacet, m.orientation.roulis, 'YXZ'));
    return new THREE.Matrix4().compose(m.position, rotation, new THREE.Vector3(1, 1, 1));
  }

  /** Point du mur (mm) → position à l'écran (pixels CSS) */
  versEcran(x: number, y: number, z = 0, mur?: number): { x: number; y: number } {
    const v = new THREE.Vector3(x, y, z).applyMatrix4(this.matriceMur(mur)).project(this.camera);
    const rect = this.canvas.getBoundingClientRect();
    return { x: ((v.x + 1) / 2) * rect.width, y: ((1 - v.y) / 2) * rect.height };
  }

  /** Position à l'écran (pixels CSS) → point du mur (mm), ou null si le rayon ne le touche pas */
  versMur(xEcran: number, yEcran: number, mur?: number): { x: number; y: number } | null {
    const rect = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2((xEcran / rect.width) * 2 - 1, 1 - (yEcran / rect.height) * 2);
    const rayon = new THREE.Raycaster();
    rayon.setFromCamera(ndc, this.camera);
    const matrice = this.matriceMur(mur);
    const normale = new THREE.Vector3(0, 0, 1).transformDirection(matrice);
    const origine = new THREE.Vector3().setFromMatrixPosition(matrice);
    const plan = new THREE.Plane().setFromNormalAndCoplanarPoint(normale, origine);
    const touche = rayon.ray.intersectPlane(plan, new THREE.Vector3());
    if (!touche) return null;
    const local = touche.applyMatrix4(matrice.clone().invert());
    return { x: local.x, y: local.y };
  }

  dispose(): void {
    this.definirCalques([]);
    this.carteNeutre.dispose();
    for (const m of this.murs) this.libererMur(m);
    this.geoNeutre.dispose();
    this.reverbere.dispose();
    this.eblouissement.dispose();
    this.cibleScene.dispose();
    for (const e of Object.values(this.envs)) e.dispose();
    this.photo?.texture.dispose();
    this.photo?.ciel.dispose();
    this.renderer.dispose();
  }
}
