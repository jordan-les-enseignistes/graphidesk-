// ============================================================
// Banc « effacer une zone » — piloté par l'URL (captures et mesures reproductibles)
// ============================================================
// ?photo=/refs/…jpg
// &zone=x1,y1,x2,y2,…   polygone en fractions (0 à 1) de la photo ; 2 points seulement = rectangle
//                       (coins opposés) ; plusieurs « zone= » possibles
// &nom=xxx              mesures déposées dans banc/mesures/effacer_xxx.json
// &marge=3              élargissement du polygone, en px de la photo
// &fondu=4 &coteMax=720 options du moteur
// &largeur=1600         ramène d'abord la photo à cette largeur (comme le ferait l'application)
// &controle=1           la zone est du mur NU : le résultat est comparé au vrai contenu (critères ci-dessous)
// &essais=3             nombre de calculs chronométrés (le premier est « à froid »)
// &etapes=1             passe par effacerZoneAsync (vérifie que la page reste vivante)
// &zoom=i               agrandissement sur la zone n° i (toutes par défaut)
// &serre=1.6            largeur de l'agrandissement, en multiple de la zone (1.05 = au plus près)
// &temoins=1            montre les images intermédiaires du calcul (chaque échelle, au départ et à la fin)
// &pinceau=1..4         masque « au pinceau » : contour tremblé qui déborde + marge de l'interface (0,3 % du grand côté)
// &mur=x,y              un point de mur nu (fractions de la photo) : référence de la mesure « fragments étrangers »
// &murDabord=0          ancien comportement (la matière est prise dans tout ce qui entoure la zone)
// Réglages internes, pour comparer des variantes :
//   &grain=50 &nettete=0.5 &coutures=0|1 &saut=20 &trou=32 &etranger=1 &seuilEtranger=2
//   &distance=1 &bruit=3 &devine=0.25 &passes=2,3,4,5 &depart=8 &graine=1
import { type OptionsEffacement, REGLAGES, effacerZone, effacerZoneAsync, journal, masquePolygone, temoins } from '../core/photo/effacer';

// Critères du cas de contrôle (mur nu masqué puis rempli, comparé au vrai mur), fixés AVANT les mesures :
//  - moyenne locale (image floutée sur ~11 px) : écart moyen ≤ 3/255 et écart maximal ≤ 8/255 → pas de tache ;
//  - grain fin (détail à moins de ~3 px) : entre 0,80 et 1,25 fois celui du vrai mur → ni flou, ni bruit ajouté ;
//  - grain moyen (détail entre ~3 et ~11 px) : entre 0,70 et 1,40 fois celui du vrai mur ;
//  - couture (saut de luminosité au franchissement du bord du masque) : ≤ 1,3 fois celui du vrai mur ;
//  - temps : moins de 2 s pour une zone d'environ 250 × 80 px sur une photo de 1600 px de large.
const CRITERES = {
  moyenneLocaleMoyen: 3,
  moyenneLocaleMax: 8,
  grainFin: [0.8, 1.25] as [number, number],
  grainMoyen: [0.7, 1.4] as [number, number],
  couture: 1.3,
  tempsMs: 2000,
};

const q = new URLSearchParams(location.search);
const p = (cle: string, defaut: string) => q.get(cle) ?? defaut;
const n = (cle: string, defaut: number) => (q.has(cle) ? Number(q.get(cle)) : defaut);

interface Cadre {
  x: number;
  y: number;
  l: number;
  h: number;
}

function charger(url: string): Promise<HTMLImageElement> {
  return new Promise((ok, non) => {
    const image = new Image();
    image.onload = () => ok(image);
    image.onerror = () => non(new Error('Photo introuvable : ' + url));
    image.src = url;
  });
}

/** Les « zone= » de l'URL, en pixels de la photo */
function lireZones(L: number, H: number): { x: number; y: number }[][] {
  return q.getAll('zone').map((texte) => {
    const v = texte.split(',').map(Number);
    if (v.length === 4) {
      const [x1, y1, x2, y2] = v;
      return [
        { x: x1 * L, y: y1 * H },
        { x: x2 * L, y: y1 * H },
        { x: x2 * L, y: y2 * H },
        { x: x1 * L, y: y2 * H },
      ];
    }
    const points: { x: number; y: number }[] = [];
    for (let i = 0; i + 1 < v.length; i += 2) points.push({ x: v[i] * L, y: v[i + 1] * H });
    return points;
  });
}

function boiteDuMasque(masque: Uint8Array, L: number, H: number): Cadre {
  let x0 = L;
  let y0 = H;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < L; x++) {
      if (!masque[y * L + x]) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  return { x: x0, y: y0, l: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** Cadre de vue autour d'une boîte : agrandi, mis aux proportions du panneau, gardé dans la photo */
function cadrer(b: Cadre, facteur: number, rapport: number, L: number, H: number): Cadre {
  let l = Math.max(b.l * facteur, 60);
  let h = Math.max(b.h * facteur, 60);
  if (l / h < rapport) l = h * rapport;
  else h = l / rapport;
  if (l > L) {
    l = L;
    h = Math.min(H, l / rapport);
  }
  if (h > H) {
    h = H;
    l = Math.min(L, h * rapport);
  }
  const x = Math.min(L - l, Math.max(0, b.x + b.l / 2 - l / 2));
  const y = Math.min(H - h, Math.max(0, b.y + b.h / 2 - h / 2));
  return { x: Math.round(x), y: Math.round(y), l: Math.round(l), h: Math.round(h) };
}

/** Ajoute un panneau : une partie d'une ou plusieurs toiles superposées, à la taille du panneau */
function panneau(parent: HTMLElement, titre: string, couches: HTMLCanvasElement[], cadreDe: (rapport: number) => Cadre): void {
  const figure = document.createElement('figure');
  parent.append(figure);
  const lp = figure.clientWidth || 290;
  const hp = figure.clientHeight || 220;
  const c = cadreDe(lp / hp);
  const k = Math.min(lp / c.l, hp / c.h);
  const toile = document.createElement('canvas');
  toile.width = Math.max(1, Math.round(c.l * k));
  toile.height = Math.max(1, Math.round(c.h * k));
  const ctx = toile.getContext('2d')!;
  ctx.imageSmoothingEnabled = k < 2; // au-delà de ×2, on montre les vrais pixels
  ctx.imageSmoothingQuality = 'high';
  for (const couche of couches) ctx.drawImage(couche, c.x, c.y, c.l, c.h, 0, 0, toile.width, toile.height);
  const legende = document.createElement('figcaption');
  legende.textContent = `${titre} — ×${k.toFixed(k < 2 ? 2 : 1)}`;
  figure.append(toile, legende);
}

// ---------- Mesures du cas de contrôle ----------

/** Trois moyennes glissantes de suite ≈ un flou gaussien (écart type ≈ rayon) */
function flou(src: Float32Array, l: number, h: number, rayon: number): Float32Array {
  let a = src;
  for (let passe = 0; passe < 3; passe++) {
    const b = new Float32Array(l * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < l; x++) {
        let s = 0;
        let nb = 0;
        for (let k = Math.max(0, x - rayon); k <= Math.min(l - 1, x + rayon); k++) {
          s += a[y * l + k];
          nb++;
        }
        b[y * l + x] = s / nb;
      }
    }
    const c = new Float32Array(l * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < l; x++) {
        let s = 0;
        let nb = 0;
        for (let k = Math.max(0, y - rayon); k <= Math.min(h - 1, y + rayon); k++) {
          s += b[k * l + x];
          nb++;
        }
        c[y * l + x] = s / nb;
      }
    }
    a = c;
  }
  return a;
}

function canal(px: Uint8ClampedArray, k: number): Float32Array {
  const c = new Float32Array(px.length / 4);
  for (let i = 0; i < c.length; i++) c[i] = k < 3 ? px[i * 4 + k] : 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
  return c;
}

function ecartType(v: Float32Array, masque: Uint8Array): number {
  let s = 0;
  let s2 = 0;
  let nb = 0;
  for (let i = 0; i < v.length; i++) {
    if (!masque[i]) continue;
    s += v[i];
    s2 += v[i] * v[i];
    nb++;
  }
  return nb > 0 ? Math.sqrt(Math.max(0, s2 / nb - (s / nb) ** 2)) : 0;
}

const arr = (v: number, d = 2) => Math.round(v * 10 ** d) / 10 ** d;

/** Compare le remplissage au vrai mur, dans un recadrage (masque : 1 = zone remplie). */
function comparer(vrai: Uint8ClampedArray, rempli: Uint8ClampedArray, masque: Uint8Array, l: number, h: number) {
  let nb = 0;
  let ecart = 0;
  for (let i = 0; i < masque.length; i++) {
    if (!masque[i]) continue;
    nb++;
    for (let k = 0; k < 3; k++) ecart += Math.abs(vrai[i * 4 + k] - rempli[i * 4 + k]) / 3;
  }
  // moyenne locale : chaque couleur floutée (écart type ≈ 5,5 px)
  let localMoyen = 0;
  let localMax = 0;
  for (let k = 0; k < 3; k++) {
    const a = flou(canal(vrai, k), l, h, 5);
    const b = flou(canal(rempli, k), l, h, 5);
    for (let i = 0; i < masque.length; i++) {
      if (!masque[i]) continue;
      const d = Math.abs(a[i] - b[i]);
      localMoyen += d / 3;
      if (d > localMax) localMax = d;
    }
  }
  // grain : détail fin (ce qu'un petit flou enlève) et détail moyen (entre petit et grand flou)
  const lumV = canal(vrai, 3);
  const lumR = canal(rempli, 3);
  const petitV = flou(lumV, l, h, 1);
  const petitR = flou(lumR, l, h, 1);
  const grandV = flou(lumV, l, h, 5);
  const grandR = flou(lumR, l, h, 5);
  const finV = lumV.map((v, i) => v - petitV[i]);
  const finR = lumR.map((v, i) => v - petitR[i]);
  const moyenV = petitV.map((v, i) => v - grandV[i]);
  const moyenR = petitR.map((v, i) => v - grandR[i]);
  // structure : les reliefs de taille moyenne tombent-ils au même endroit que dans le vrai mur ?
  let pv = 0;
  let vv = 0;
  let rr = 0;
  for (let i = 0; i < masque.length; i++) {
    if (!masque[i]) continue;
    pv += moyenV[i] * moyenR[i];
    vv += moyenV[i] * moyenV[i];
    rr += moyenR[i] * moyenR[i];
  }
  // couture : saut de luminosité entre un pixel du masque et son voisin hors du masque
  let sautV = 0;
  let sautR = 0;
  let bords = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < l; x++) {
      const i = y * l + x;
      if (!masque[i]) continue;
      for (const j of [x > 0 ? i - 1 : -1, x < l - 1 ? i + 1 : -1, y > 0 ? i - l : -1, y < h - 1 ? i + l : -1]) {
        if (j < 0 || masque[j]) continue;
        sautV += Math.abs(lumV[i] - lumV[j]);
        sautR += Math.abs(lumR[i] - lumR[j]);
        bords++;
      }
    }
  }
  const grainFinVrai = ecartType(finV, masque);
  const grainMoyenVrai = ecartType(moyenV, masque);
  const m = {
    ecartMoyen: arr(ecart / nb),
    moyenneLocaleMoyen: arr(localMoyen / nb),
    moyenneLocaleMax: arr(localMax),
    grainFinVrai: arr(grainFinVrai),
    grainFin: arr(ecartType(finR, masque) / Math.max(1e-6, grainFinVrai)),
    grainMoyenVrai: arr(grainMoyenVrai),
    grainMoyen: arr(ecartType(moyenR, masque) / Math.max(1e-6, grainMoyenVrai)),
    sautVrai: arr(sautV / Math.max(1, bords)),
    couture: arr(sautR / Math.max(1e-6, sautV)),
    structure: arr(pv / Math.max(1e-6, Math.sqrt(vv * rr))),
  };
  const dans = (v: number, [a, b]: [number, number]) => v >= a && v <= b;
  const conforme = {
    moyenneLocale: m.moyenneLocaleMoyen <= CRITERES.moyenneLocaleMoyen && m.moyenneLocaleMax <= CRITERES.moyenneLocaleMax,
    grainFin: dans(m.grainFin, CRITERES.grainFin),
    grainMoyen: dans(m.grainMoyen, CRITERES.grainMoyen),
    couture: m.couture <= CRITERES.couture,
  };
  return { ...m, conforme };
}

// ---------- Masque « au pinceau » ----------

/**
 * Redessine un polygone comme une sélection peinte à la main : contour tremblé
 * (deux ondulations superposées) qui déborde vers l'extérieur de quelques pixels.
 * `g` (1, 2, 3…) change l'ampleur et la phase ; `k` met les pixels à l'échelle de la photo.
 */
function auPinceau(points: { x: number; y: number }[], g: number, k: number): { x: number; y: number }[] {
  const cx = points.reduce((s, pt) => s + pt.x, 0) / points.length;
  const cy = points.reduce((s, pt) => s + pt.y, 0) / points.length;
  const ampleur = (3 + 2 * g) * k; // 5, 7, 9, 11 px sur une photo de 1000 px
  const sortie: { x: number; y: number }[] = [];
  let s = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const longueur = Math.hypot(b.x - a.x, b.y - a.y);
    const pas = Math.max(1, Math.round(longueur / (6 * k)));
    for (let j = 0; j < pas; j++) {
      const x = a.x + ((b.x - a.x) * j) / pas;
      const y = a.y + ((b.y - a.y) * j) / pas;
      const u = (s + (longueur * j) / pas) / k;
      // de 0 à 2 fois l'ampleur vers l'extérieur : le pinceau déborde, il ne rentre presque jamais
      const ecart = ampleur * (1 + 0.6 * Math.sin(u / 14 + 1.7 * g) + 0.4 * Math.sin(u / 5.9 + 0.6 * g * g));
      const d = Math.hypot(x - cx, y - cy) || 1;
      sortie.push({ x: x + ((x - cx) / d) * ecart, y: y + ((y - cy) / d) * ecart });
    }
    s += longueur;
  }
  return sortie;
}

// ---------- Fragments étrangers ----------
// Part des pixels remplis qui ne sont pas « du mur ».
//  - Un pixel n'est pas du mur si sa couleur, lissée sur ~5 px (pour ignorer le grain et un trait fin),
//    s'écarte de la couleur du mur de plus de 30/255. L'écart : la teinte comparée à LUMINOSITÉ ÉGALE,
//    plus un tiers de la différence de luminosité (un mur à l'ombre reste du mur ; une menuiserie, une
//    vitre, une dalle, une ferronnerie, non). 30 est l'ordre de grandeur de la tolérance du moteur
//    (14 à 28) ; le seuil se contrôle sur les cas « mur nu » : le VRAI mur caché doit y donner ~0.
//  - La couleur du mur est relevée À LA MAIN (&mur=x,y : un point de mur nu, en fractions de la photo) ;
//    à défaut c'est la couleur la plus répandue de la couronne (12 px autour du masque).
//  - Visé sur un mur uni : moins de 1 %. Sur un mur à joints (brique, bardage), comparer au vrai mur.
// Histoire de l'instrument : la première version (fixée avant toute mesure) comparait les couleurs
// telles quelles, la luminosité comptant pour un quart. Sur la façade de la pharmacie elle prenait une
// ferronnerie sombre pour du mur à l'ombre (couleurs sombres toutes « proches ») : corrigée avant de
// juger les résultats. Seuil (30) et visée (< 1 %) inchangés.
const SEUIL_FRAGMENT = 30;

function ecartAuMur(r: number, v: number, b: number, mur: number[]): number {
  const normeMur = Math.hypot(mur[0], mur[1], mur[2]);
  const norme = Math.hypot(r, v, b);
  const k = normeMur / Math.max(20, norme);
  const lum = 0.35 * (norme - normeMur);
  return Math.sqrt((r * k - mur[0]) ** 2 + (v * k - mur[1]) ** 2 + (b * k - mur[2]) ** 2 + lum * lum);
}

/** Couleurs lissées, en ne mélangeant que les pixels où `poids` vaut 1 (3 valeurs par pixel ; −1 si rien autour) */
function lisser(px: Uint8ClampedArray, poids: Uint8Array, l: number, h: number): Float32Array {
  const part = flou(Float32Array.from(poids), l, h, 2);
  const sortie = new Float32Array(l * h * 3).fill(-1);
  for (let c = 0; c < 3; c++) {
    const val = canal(px, c);
    for (let i = 0; i < val.length; i++) val[i] *= poids[i];
    const f = flou(val, l, h, 2);
    for (let i = 0; i < f.length; i++) if (part[i] > 0.05) sortie[i * 3 + c] = f[i] / part[i];
  }
  return sortie;
}

function mesurerFragments(avant: Uint8ClampedArray, apres: Uint8ClampedArray, masque: Uint8Array, l: number, h: number, repere: { x: number; y: number } | null, avecVrai: boolean) {
  const dehors = Uint8Array.from(masque, (m) => 1 - m);
  const pres = flou(Float32Array.from(masque), l, h, 4); // > 0 jusqu'à 12 px du masque
  const autour = lisser(avant, dehors, l, h);
  // la couleur du mur : au point donné, sinon la plus répandue de la couronne
  let mur = [0, 0, 0];
  if (repere) {
    const i = (Math.round(repere.y) * l + Math.round(repere.x)) * 3;
    mur = [autour[i], autour[i + 1], autour[i + 2]];
  } else {
    const cases = new Map<number, number[]>();
    let pleine: number[] = [0, 0, 0, 0];
    for (let i = 0; i < l * h; i++) {
      if (masque[i] || pres[i] < 0.001 || autour[i * 3] < 0) continue;
      const cle = ((autour[i * 3] >> 4) << 8) | ((autour[i * 3 + 1] >> 4) << 4) | (autour[i * 3 + 2] >> 4);
      const c = cases.get(cle) ?? [0, 0, 0, 0];
      c[0] += autour[i * 3];
      c[1] += autour[i * 3 + 1];
      c[2] += autour[i * 3 + 2];
      c[3]++;
      cases.set(cle, c);
      if (c[3] > pleine[3]) pleine = c;
    }
    if (pleine[3] > 0) mur = [pleine[0] / pleine[3], pleine[1] / pleine[3], pleine[2] / pleine[3]];
  }
  const part = (couleurs: Float32Array, ou: (i: number) => boolean): number => {
    let nb = 0;
    let hors = 0;
    for (let i = 0; i < l * h; i++) {
      if (!ou(i) || couleurs[i * 3] < 0) continue;
      nb++;
      if (ecartAuMur(couleurs[i * 3], couleurs[i * 3 + 1], couleurs[i * 3 + 2], mur) > SEUIL_FRAGMENT) hors++;
    }
    return nb > 0 ? arr((100 * hors) / nb) : 0;
  };
  return {
    seuil: SEUIL_FRAGMENT,
    couleurMur: mur.map((v) => Math.round(v)),
    murReleveALaMain: repere !== null,
    /** % des pixels remplis qui ne sont pas du mur */
    fragmentsEtrangers: part(lisser(apres, masque, l, h), (i) => masque[i] === 1),
    /** % de la couronne (12 px autour du masque) qui n'est pas du mur : ce qui borde la zone */
    couronneHorsMur: part(autour, (i) => !masque[i] && pres[i] >= 0.001),
    /** contrôles seulement : la même mesure sur le VRAI mur caché (doit être proche de 0) */
    vraiHorsMur: avecVrai ? part(lisser(avant, masque, l, h), (i) => masque[i] === 1) : null,
  };
}

// ---------- Déroulé ----------

async function lancer(): Promise<void> {
  const nom = p('nom', 'essai');
  const image = await charger(p('photo', '/refs/retours-1211/facade_enseignes_en_place.webp'));
  const largeur = n('largeur', image.naturalWidth);
  const photo = document.createElement('canvas');
  photo.width = Math.round(largeur);
  photo.height = Math.round((image.naturalHeight * largeur) / image.naturalWidth);
  const ctxPhoto = photo.getContext('2d', { willReadFrequently: true })!;
  ctxPhoto.imageSmoothingQuality = 'high';
  ctxPhoto.drawImage(image, 0, 0, photo.width, photo.height);
  const L = photo.width;
  const H = photo.height;

  // le masque : réunion des polygones
  const zones = lireZones(L, H);
  if (zones.length === 0) throw new Error('Aucune zone : ajouter &zone=x1,y1,x2,y2,… (fractions de la photo).');
  // &pinceau=g : contour tremblé qui déborde, et la marge de l'interface (0,3 % du grand côté)
  const pinceau = n('pinceau', 0);
  const marge = pinceau > 0 ? Math.max(2, Math.round(Math.max(L, H) * 0.003)) : n('marge', 3);
  const masque = new Uint8Array(L * H);
  const masques = zones.map((z) => masquePolygone(L, H, pinceau > 0 ? auPinceau(z, pinceau, Math.max(L, H) / 1000) : z, marge));
  for (const m of masques) for (let i = 0; i < m.length; i++) masque[i] |= m[i];
  let pixels = 0;
  for (let i = 0; i < masque.length; i++) pixels += masque[i];

  // réglages
  const options: OptionsEffacement = {};
  if (q.has('fondu')) options.fondu = n('fondu', 4);
  if (q.has('coteMax')) options.coteMax = n('coteMax', 720);
  if (q.has('grain')) REGLAGES.poidsGrain = n('grain', 50);
  if (q.has('nettete')) REGLAGES.nettete = n('nettete', 0.5);
  if (q.has('coutures')) REGLAGES.coutures = p('coutures', '1') !== '0';
  if (q.has('saut')) REGLAGES.sautMax = n('saut', 20);
  if (q.has('trou')) REGLAGES.trouDepart = n('trou', 32);
  if (q.has('etranger')) REGLAGES.poidsEtranger = n('etranger', 1);
  if (q.has('seuilEtranger')) REGLAGES.seuilEtranger = n('seuilEtranger', 2);
  if (q.has('graine')) REGLAGES.graine = n('graine', 1);
  if (q.has('distance')) REGLAGES.poidsDistance = n('distance', 1);
  if (q.has('bruit')) REGLAGES.bruit = n('bruit', 3);
  if (q.has('devine')) REGLAGES.poidsDevine = n('devine', 0.25);
  if (q.has('murDabord')) REGLAGES.murDabord = p('murDabord', '1') !== '0';
  if (q.has('partMurSure')) REGLAGES.partMurSure = n('partMurSure', 0.5);
  if (q.has('sourcesMin')) REGLAGES.sourcesMin = n('sourcesMin', 40);
  if (q.has('passes')) REGLAGES.passes = p('passes', '').split(',').map(Number);
  if (q.has('depart')) REGLAGES.passesDepart = n('depart', 8);

  // le calcul, chronométré
  const temps: number[] = [];
  let apres = photo;
  let pauses = 0;
  let plusLongBlocage = 0;
  const essais = Math.max(1, n('essais', 3));
  temoins.actif = p('temoins', '0') === '1';
  for (let i = 0; i < essais; i++) {
    temoins.images = [];
    const t0 = performance.now();
    if (p('etapes', '0') === '1') {
      let dernier = t0;
      apres = await effacerZoneAsync(photo, masque, options, () => {
        const t = performance.now();
        plusLongBlocage = Math.max(plusLongBlocage, t - dernier);
        dernier = t;
        pauses++;
      });
    } else apres = effacerZone(photo, masque, options);
    temps.push(Math.round(performance.now() - t0));
  }
  const tries = [...temps].sort((a, b) => a - b);
  const mediane = tries[tries.length >> 1];

  // mesures
  const boite = boiteDuMasque(masque, L, H);
  const mesures: Record<string, unknown> = {
    nom,
    photo: p('photo', ''),
    taillePhoto: [L, H],
    zones: zones.length,
    pixelsMasque: pixels,
    boiteMasque: [boite.x, boite.y, boite.l, boite.h],
    marge,
    options: { fondu: options.fondu ?? 4, coteMax: options.coteMax ?? 720 },
    reglages: { ...REGLAGES },
    tempsMs: { premier: temps[0], mediane, tous: temps },
    tempsConforme: mediane < CRITERES.tempsMs,
    chantiers: journal.chantiers,
  };
  if (p('etapes', '0') === '1') mesures.etapes = { pauses, plusLongBlocageMs: Math.round(plusLongBlocage) };
  let controle: ReturnType<typeof comparer> | null = null;
  // recadrage de mesure : le masque et 30 px autour (et le point de mur relevé à la main, s'il y en a un)
  const repere = q.has('mur') ? { x: Number(p('mur', '').split(',')[0]) * L, y: Number(p('mur', '').split(',')[1]) * H } : null;
  const b = 30;
  const x = Math.max(0, Math.min(boite.x - b, repere ? Math.floor(repere.x) - 8 : L));
  const y = Math.max(0, Math.min(boite.y - b, repere ? Math.floor(repere.y) - 8 : H));
  const l = Math.min(L, Math.max(boite.x + boite.l + b, repere ? Math.ceil(repere.x) + 8 : 0)) - x;
  const h = Math.min(H, Math.max(boite.y + boite.h + b, repere ? Math.ceil(repere.y) + 8 : 0)) - y;
  const vrai = ctxPhoto.getImageData(x, y, l, h).data;
  const rempli = apres.getContext('2d')!.getImageData(x, y, l, h).data;
  const local = new Uint8Array(l * h);
  for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < l; xx++) local[yy * l + xx] = masque[(y + yy) * L + x + xx];
  const fragments = mesurerFragments(vrai, rempli, local, l, h, repere ? { x: repere.x - x, y: repere.y - y } : null, p('controle', '0') === '1');
  mesures.fragments = fragments;
  if (p('controle', '0') === '1') {
    controle = comparer(vrai, rempli, local, l, h);
    mesures.criteres = CRITERES;
    mesures.controle = controle;
  }

  // affichage : avant / masque / après, puis agrandissement de la zone
  const voile = document.createElement('canvas');
  voile.width = L;
  voile.height = H;
  const ctxVoile = voile.getContext('2d')!;
  const teinte = ctxVoile.createImageData(L, H);
  for (let i = 0; i < masque.length; i++) {
    if (!masque[i]) continue;
    teinte.data[i * 4] = 255;
    teinte.data[i * 4 + 1] = 40;
    teinte.data[i * 4 + 2] = 60;
    teinte.data[i * 4 + 3] = 150;
  }
  ctxVoile.putImageData(teinte, 0, 0);
  const iZoom = n('zoom', -1);
  const boiteZoom = iZoom >= 0 && iZoom < masques.length ? boiteDuMasque(masques[iZoom], L, H) : boite;
  const haut = document.getElementById('haut')!;
  const bas = document.getElementById('bas')!;
  const large = (r: number) => cadrer(boite, 3.2, r, L, H);
  const serre = (r: number) => cadrer(boiteZoom, n('serre', 1.6), r, L, H);
  panneau(haut, 'Avant', [photo], large);
  panneau(haut, 'Masque', [photo, voile], large);
  panneau(haut, 'Après', [apres], large);
  if (temoins.actif) {
    // mise au point : les images intermédiaires du calcul, à la place de l'agrandissement
    bas.style.gridTemplateColumns = `repeat(${Math.ceil(temoins.images.length / 2)}, 1fr)`;
    bas.style.gridTemplateRows = '1fr 1fr';
    for (const t of temoins.images) {
      const toile = document.createElement('canvas');
      toile.width = t.l;
      toile.height = t.h;
      const image = new ImageData(t.l, t.h);
      image.data.set(t.rvb);
      toile.getContext('2d')!.putImageData(image, 0, 0);
      panneau(bas, `${t.nom} (${t.l} × ${t.h})`, [toile], () => ({ x: 0, y: 0, l: t.l, h: t.h }));
    }
  } else {
    panneau(bas, 'Avant (agrandi)', [photo], serre);
    panneau(bas, 'Après (agrandi)', [apres], serre);
  }
  panneau(document.getElementById('vignette')!, 'Photo entière, après', [apres], () => ({ x: 0, y: 0, l: L, h: H }));

  document.getElementById('titre')!.textContent = nom;
  const oui = (v: boolean) => `<span class="${v ? 'ok' : 'non'}">${v ? 'conforme' : 'HORS critère'}</span>`;
  const ch = journal.chantiers.map((c) => `cadre ${c.cadre[2]} × ${c.cadre[3]} px, trou large de ${c.epaisseur} px, calcul à 1/${c.facteur} (${c.coteTravail[0]} × ${c.coteTravail[1]}), ${c.echelles} échelles`).join('\n');
  let texte = `<b>${p('photo', '').split('/').pop()}</b> — ${L} × ${H} px\n${zones.length} zone(s), ${pixels} px masqués (${boite.l} × ${boite.h})\nmarge ${marge} px, fondu ${options.fondu ?? 4} px\n${ch}\n\n<b>Temps</b> : ${temps.join(' / ')} ms (médiane ${mediane}) ${oui(mediane < CRITERES.tempsMs)}`;
  if (p('etapes', '0') === '1') texte += `\npar étapes : ${pauses} pauses, plus long blocage ${Math.round(plusLongBlocage)} ms`;
  const murs = journal.chantiers.map((c) => `${c.matieres.length} matière(s) ${c.matieres.map((m) => `(${m.slice(0, 3).join(',')} ±${m[3]})`).join(' ')}, ${Math.round(c.partMur * 100)} % de la couronne, ${c.lignes} ligne(s) traversante(s), ${c.sources} motifs${c.secours ? ' — SECOURS' : ''}${c.degradeImpose ? ' — dégradé imposé' : ''}`).join('\n');
  texte += `\n\n<b>Mur reconnu</b> : ${murs}\n<b>Fragments étrangers</b> : ${fragments.fragmentsEtrangers} % ${oui(fragments.fragmentsEtrangers < 1)}\n(mur ${fragments.couleurMur.join(',')}${fragments.murReleveALaMain ? ' relevé à la main' : ''} ; couronne hors mur : ${fragments.couronneHorsMur} %${fragments.vraiHorsMur === null ? '' : ` ; vrai mur : ${fragments.vraiHorsMur} %`})`;
  if (controle) {
    texte += `\n\n<b>Contrôle (comparé au vrai mur)</b>\nécart moyen par pixel : ${controle.ecartMoyen} / 255\nmoyenne locale : écart moyen ${controle.moyenneLocaleMoyen}, max ${controle.moyenneLocaleMax} ${oui(controle.conforme.moyenneLocale)}\ngrain fin : ×${controle.grainFin} (vrai : ${controle.grainFinVrai}) ${oui(controle.conforme.grainFin)}\ngrain moyen : ×${controle.grainMoyen} (vrai : ${controle.grainMoyenVrai}) ${oui(controle.conforme.grainMoyen)}\ncouture : ×${controle.couture} (vrai : ${controle.sautVrai}) ${oui(controle.conforme.couture)}\nstructure retrouvée : ${controle.structure}`;
  }
  document.getElementById('mesures')!.innerHTML = texte;
  await fetch('/__mesure?nom=effacer_' + encodeURIComponent(nom), { method: 'POST', body: JSON.stringify(mesures, null, 1) });
}

lancer()
  .catch((e: unknown) => {
    document.getElementById('erreur')!.textContent = e instanceof Error ? e.message : String(e);
    console.error(e);
  })
  .finally(() => {
    document.body.dataset.pret = '1';
  });
