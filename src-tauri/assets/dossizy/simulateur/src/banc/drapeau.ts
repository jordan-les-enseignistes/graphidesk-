// ============================================================
// Banc de l'enseigne drapeau — piloté par l'URL (captures reproductibles)
// ============================================================
// banc-drapeau.html
//   ?texte=…&police=montserrat&graisse=700&couleur=1f4fa3     un texte
//   ?fichier=/refs/….ai&page=5                                un logo (plan de travail d'un .ai)
//   ?repere=1                                                 dessin d'essai ASYMÉTRIQUE (carré rouge en haut à gauche, vert en bas à droite, un F)
//   &mode=nonLumineux|lumineux|aplat|relief  &h=600&l=600|auto&ep=…&saillie=10
//   &fond=…&chant=…&zones=1,2&int=1&led=ffffff&finition=mat|brillant
//   &potence=deuxTubes|monopotence&ecart=100&section=30&cpot=…&epPotence=30&hPotence=30&debord=40
//   &amb=jour|nuit&mur=e9e6df
//   &lacet=-32&tangage=9&zoom=1          caméra, en degrés (lacet 90 = on lit la face droite, -90 la gauche, 180 = de dos)
//   &photo=/refs/facades/…jpg&rect=hg,hd,bd,bg (fractions)&ex=0.5&ey=0.5&part=0.1
//                                        photo de façade : 4 points d'un rectangle du mur, position de l'attache,
//                                        hauteur du drapeau en part de la hauteur de l'image
//   ?repere=2                                                 autre dessin d'essai : un grand pavé blanc à gauche (rang 0), pour une zone lumineuse décentrée
//   ?repere=3 | 4                                             le dessin donne sa forme au caisson : un disque (3), une flèche sans symétrie (4)
//   &mesure=miroir|nappe|ombre|mailles   (vue neutre seulement) ; &decentre=1 avec nappe : zone lumineuse à gauche du visuel
//   &reference=1                         montre le caisson ordinaire (mêmes réglages) à la place du drapeau
//   &retrait=0.02                        diagnostic : rentre chaque pièce du dessin de 0,02 mm avant de fabriquer
//   &nom=xxx                             mesures déposées dans banc/mesures/drapeau_xxx.json
import type { Mesh, MeshStandardMaterial } from 'three';
import { type Dessin, creerDessin } from '../core/dessin';
import { decaler, rectangle, unir } from '../core/geometrie/polygones';
import { importerFichier } from '../core/import/fichier';
import { chargerPolice, texteVersDessin } from '../core/import/texte';
import { EPAISSEUR_CAISSON, type ModeCaisson, type OptionsCaisson, caisson } from '../core/produits/caisson';
import { DRAPEAU_DEFAUT, type OptionsDrapeau, drapeau } from '../core/produits/drapeau';
import type { Enseigne } from '../core/produits/types';
import { type Calque, Moteur } from '../core/scene/Moteur';
import { DIRECTION_CLE } from '../core/scene/studio';

const q = new URLSearchParams(location.search);
const p = (cle: string, defaut: string) => q.get(cle) ?? defaut;
const n = (cle: string, defaut: number) => (q.has(cle) ? Number(q.get(cle)) : defaut);
const hex = (cle: string, defaut: string) => '#' + p(cle, defaut).replace('#', '');
const RAD = Math.PI / 180;

const toile = document.getElementById('toile') as HTMLCanvasElement;
const cadre = document.getElementById('cadre') as HTMLDivElement;
const zone = document.getElementById('scene') as HTMLDivElement;
const legende = document.getElementById('legende') as HTMLDivElement;
const moteur = new Moteur(toile);

const ROUGE = '#e0141a';
const VERT = '#12b04a';

/** Dessin d'essai : rien n'y est symétrique, un miroir se voit et se mesure */
function dessinRepere(variante: string): Dessin {
  const f = unir(rectangle({ minX: 230, minY: 60, maxX: 285, maxY: 340 }), rectangle({ minX: 280, minY: 285, maxX: 410, maxY: 340 }), rectangle({ minX: 280, minY: 175, maxX: 370, maxY: 225 }));
  // variantes 3 et 4 : le dessin donne sa FORME au caisson — un disque, puis une flèche (contour sans symétrie)
  if (variante === '3' || variante === '4') {
    const disque: { x: number; y: number }[] = [];
    for (let i = 0; i < 96; i++) disque.push({ x: 300 + 300 * Math.cos((i / 96) * Math.PI * 2), y: 300 + 300 * Math.sin((i / 96) * Math.PI * 2) });
    const fleche = [{ x: 0, y: 0 }, { x: 420, y: 0 }, { x: 640, y: 200 }, { x: 420, y: 400 }, { x: 0, y: 400 }];
    const dy = variante === '3' ? 100 : 0;
    const dx = variante === '3' ? 20 : -60;
    const deplacer = (r: { minX: number; minY: number; maxX: number; maxY: number }) => rectangle({ minX: r.minX + dx, minY: r.minY + dy, maxX: r.maxX + dx, maxY: r.maxY + dy });
    return creerDessin(variante === '3' ? 'repère rond' : 'repère flèche', [
      { regions: [{ ext: variante === '3' ? disque : fleche, trous: [] }], couleur: '#1f2a44' },
      { regions: deplacer({ minX: 110, minY: 250, maxX: 190, maxY: 330 }), couleur: ROUGE },
      { regions: unir(deplacer({ minX: 230, minY: 60, maxX: 285, maxY: 340 }), deplacer({ minX: 280, minY: 285, maxX: 410, maxY: 340 }), deplacer({ minX: 280, minY: 175, maxX: 370, maxY: 225 })), couleur: '#ffffff' },
    ]);
  }
  // variante 2 : un grand pavé blanc à GAUCHE du visuel (rang 0), pour une zone lumineuse franchement décentrée
  if (variante === '2') {
    return creerDessin('repère décentré', [
      { regions: rectangle({ minX: 0, minY: 0, maxX: 200, maxY: 400 }), couleur: '#ffffff' },
      { regions: rectangle({ minX: 480, minY: 0, maxX: 600, maxY: 120 }), couleur: VERT },
      { regions: f, couleur: '#8fa3c8' },
    ]);
  }
  return creerDessin('repère', [
    { regions: rectangle({ minX: 0, minY: 280, maxX: 120, maxY: 400 }), couleur: ROUGE },
    { regions: rectangle({ minX: 480, minY: 0, maxX: 600, maxY: 120 }), couleur: VERT },
    { regions: f, couleur: '#1f2a44' },
  ]);
}

async function lireDessin(): Promise<Dessin> {
  if (q.has('repere')) return dessinRepere(p('repere', '1'));
  if (q.has('fichier')) {
    const url = p('fichier', '');
    const r = await fetch(url);
    if (!r.ok) throw new Error(`Fichier introuvable : ${url}`);
    return importerFichier(await r.blob(), url.split('/').pop() ?? 'logo', 'volume', false, n('page', 1));
  }
  const police = p('police', 'montserrat');
  const graisse = n('graisse', 700);
  return texteVersDessin(await chargerPolice(`/polices/${police}/${police}-latin-${graisse}-normal.woff`), p('texte', 'Boulangerie'), { couleur: hex('couleur', '1f4fa3') });
}

function options(): OptionsDrapeau {
  const c: OptionsCaisson = {
    ...DRAPEAU_DEFAUT.caisson,
    mode: p('mode', 'nonLumineux') as ModeCaisson,
    hauteurMm: n('h', 600),
    largeurMm: p('l', '600') === 'auto' ? null : n('l', 600),
    epaisseurMm: q.has('ep') ? n('ep', 45) : null,
    saillieMm: n('saillie', DRAPEAU_DEFAUT.caisson.saillieMm),
    couleur: q.has('fond') ? hex('fond', 'ffffff') : null,
    couleurChant: q.has('chant') ? hex('chant', 'ffffff') : null,
    zones: q.has('zones') ? p('zones', '').split(',').filter(Boolean).map(Number) : null,
    intensite: n('int', 1),
    couleurLumiere: hex('led', 'ffffff'),
    finition: p('finition', 'mat') === 'brillant' ? 'brillant' : 'mat',
  };
  return {
    ...DRAPEAU_DEFAUT,
    caisson: c,
    ecartMurMm: n('ecart', DRAPEAU_DEFAUT.ecartMurMm),
    potence: p('potence', 'deuxTubes') === 'monopotence' ? 'monopotence' : 'deuxTubes',
    sectionTubeMm: n('section', DRAPEAU_DEFAUT.sectionTubeMm),
    couleurPotence: q.has('cpot') ? hex('cpot', '9aa0a6') : null,
    epaisseurPotenceMm: n('epPotence', DRAPEAU_DEFAUT.epaisseurPotenceMm),
    hauteurPotenceMm: n('hPotence', DRAPEAU_DEFAUT.hauteurPotenceMm),
    debordPlatineMm: n('debord', DRAPEAU_DEFAUT.debordPlatineMm),
  };
}

const calqueDe = (enseigne: Enseigne, nom: string): Calque => ({ id: 1, nom, enseigne, placement: { x: 0, y: 0, echelle: 1, rotation: 0 }, visible: true });

function ajuster(): void {
  const l = zone.clientWidth;
  const h = zone.clientHeight;
  const a = moteur.aspectPhoto;
  let cl = l;
  let ch = h;
  if (a) {
    if (l / h > a) cl = Math.round(h * a);
    else ch = Math.round(l / a);
  }
  cadre.style.width = cl + 'px';
  cadre.style.height = ch + 'px';
  moteur.redimensionner(cl, ch);
}

/** Place la caméra (vue neutre) : angles en radians, tout le tour est permis */
function viser(lacet: number, tangage: number, zoom = 1): void {
  moteur.orbite.lacet = lacet;
  moteur.orbite.tangage = tangage;
  moteur.orbite.zoom = zoom;
  moteur.tourner(0, 0);
}

async function deposer(nom: string, donnees: unknown): Promise<void> {
  const w = window as unknown as { __mesures?: Record<string, unknown> };
  (w.__mesures ??= {})[nom] = donnees;
  try {
    await fetch('/__mesure?nom=' + encodeURIComponent(nom), { method: 'POST', body: JSON.stringify(donnees, null, 1) });
  } catch {
    // hors serveur de développement : les mesures restent dans window.__mesures
  }
}

// ------------------------------------------------------------
// Lecture de l'image rendue
// ------------------------------------------------------------

interface Image {
  largeur: number;
  hauteur: number;
  pixels: Uint8Array;
}
interface Cadre {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Point de l'enseigne (mm) → position dans l'image, en fractions (origine en haut à gauche) */
function fraction(x: number, y: number, z: number): [number, number] {
  const e = moteur.versEcran(x, y, z);
  const r = toile.getBoundingClientRect();
  return [e.x / r.width, e.y / r.height];
}

/** Rectangle de l'image qui contient des points de l'enseigne, un peu rentré pour ne pas mordre sur ses bords */
function cadreDe(points: [number, number, number][], retrait = 0.05): Cadre {
  const f = points.map((q3) => fraction(...q3));
  const x0 = Math.min(...f.map((v) => v[0]));
  const x1 = Math.max(...f.map((v) => v[0]));
  const y0 = Math.min(...f.map((v) => v[1]));
  const y1 = Math.max(...f.map((v) => v[1]));
  return { x0: x0 + (x1 - x0) * retrait, x1: x1 - (x1 - x0) * retrait, y0: y0 + (y1 - y0) * retrait, y1: y1 - (y1 - y0) * retrait };
}

function pixel(im: Image, fx: number, fy: number): [number, number, number] {
  const x = Math.max(0, Math.min(im.largeur - 1, Math.round(fx * im.largeur)));
  const y = Math.max(0, Math.min(im.hauteur - 1, Math.round(fy * im.hauteur)));
  const i = ((im.hauteur - 1 - y) * im.largeur + x) * 4;
  return [im.pixels[i], im.pixels[i + 1], im.pixels[i + 2]];
}
const clarte = (c: [number, number, number]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

/** Clartés d'un rectangle de l'image, lues de gauche à droite et de haut en bas, TELLES QU'ON LES VOIT */
function grille(im: Image, c: Cadre, cote = 56): Float32Array {
  const g = new Float32Array(cote * cote);
  for (let j = 0; j < cote; j++) for (let i = 0; i < cote; i++) g[j * cote + i] = clarte(pixel(im, c.x0 + ((c.x1 - c.x0) * (i + 0.5)) / cote, c.y0 + ((c.y1 - c.y0) * (j + 0.5)) / cote));
  return g;
}

function miroir(g: Float32Array): Float32Array {
  const cote = Math.round(Math.sqrt(g.length));
  const m = new Float32Array(g.length);
  for (let j = 0; j < cote; j++) for (let i = 0; i < cote; i++) m[j * cote + i] = g[j * cote + (cote - 1 - i)];
  return m;
}

/** Ressemblance de deux grilles, de -1 à 1 (insensible à l'éclairage : une face à l'ombre reste comparable) */
function ressemblance(a: Float32Array, b: Float32Array): number {
  let ma = 0;
  let mb = 0;
  for (let i = 0; i < a.length; i++) {
    ma += a[i];
    mb += b[i];
  }
  ma /= a.length;
  mb /= b.length;
  let ab = 0;
  let aa = 0;
  let bb = 0;
  for (let i = 0; i < a.length; i++) {
    ab += (a[i] - ma) * (b[i] - mb);
    aa += (a[i] - ma) * (a[i] - ma);
    bb += (b[i] - mb) * (b[i] - mb);
  }
  return aa > 0 && bb > 0 ? +(ab / Math.sqrt(aa * bb)).toFixed(4) : 0;
}

/** Centre des pixels d'une teinte dans un rectangle de l'image (fractions du rectangle, origine en haut à gauche) */
function centreTeinte(im: Image, c: Cadre, teinte: 'rouge' | 'vert'): { x: number; y: number; pixels: number } | null {
  let sx = 0;
  let sy = 0;
  let nb = 0;
  const pas = 1 / Math.max(im.largeur, im.hauteur);
  for (let fy = c.y0; fy <= c.y1; fy += pas) {
    for (let fx = c.x0; fx <= c.x1; fx += pas) {
      const [r, v, b] = pixel(im, fx, fy);
      const oui = teinte === 'rouge' ? r > 60 && r > 2.2 * v && r > 2.2 * b : v > 50 && v > 1.6 * r && v > 1.6 * b;
      if (!oui) continue;
      sx += (fx - c.x0) / (c.x1 - c.x0);
      sy += (fy - c.y0) / (c.y1 - c.y0);
      nb++;
    }
  }
  return nb ? { x: +(sx / nb).toFixed(3), y: +(sy / nb).toFixed(3), pixels: nb } : null;
}

// ------------------------------------------------------------
// Mesures
// ------------------------------------------------------------

/**
 * Le visuel est-il en miroir sur une face ? Critère :
 *  - chaque face, vue bien en face, doit ressembler au MÊME visuel posé sur un
 *    caisson ordinaire vu de face (ressemblance ≥ 0,95), et nettement moins à
 *    son miroir : l'écart doit atteindre la moitié de ce qui sépare le visuel
 *    de son propre miroir (un visuel presque symétrique ressemble forcément à
 *    son miroir ; s'il l'est trop, la mesure se dit « non concluante ») ;
 *    ⚠ critère revu après la première mesure : l'écart exigé était fixe (0,3)
 *    et le logo réel, un losange, ne pouvait pas l'atteindre (0,999 contre 0,773) ;
 *  - avec le dessin d'essai, le carré rouge (dessiné en haut à gauche) doit se
 *    trouver à gauche du vert et au-dessus de lui, sur les DEUX faces.
 * On lit l'image telle qu'elle s'affiche : aucune hypothèse sur le sens des axes.
 */
async function mesurerMiroir(dessin: Dessin, o: OptionsDrapeau, enseigne: Enseigne, nom: string): Promise<void> {
  const c = o.caisson;
  const epaisseur = c.epaisseurMm ?? (c.mode === 'nonLumineux' ? EPAISSEUR_CAISSON.nonLumineux : EPAISSEUR_CAISSON.lumineux);
  // 1. la référence : le caisson ordinaire, contre le mur, vu de face
  const ref = caisson(dessin, { ...c, panneau: false, pose: 'aplat', profondeurMm: epaisseur });
  moteur.definirCalques([calqueDe(ref, 'référence')]);
  viser(0, 0);
  const br = ref.boite;
  const cadreRef = cadreDe([[br.minX, br.minY, epaisseur], [br.maxX, br.minY, epaisseur], [br.minX, br.maxY, epaisseur], [br.maxX, br.maxY, epaisseur]]);
  const imRef = moteur.lireImage();
  const gRef = grille(imRef, cadreRef);
  // ce que le visuel a de symétrique par lui-même : sa ressemblance à son propre miroir
  const symetrie = ressemblance(gRef, miroir(gRef));
  const concluant = 1 - symetrie >= 0.1;
  const reperesRef = { rouge: centreTeinte(imRef, cadreRef, 'rouge'), vert: centreTeinte(imRef, cadreRef, 'vert') };
  // 2. le drapeau, chaque face vue bien en face
  moteur.definirCalques([calqueDe(enseigne, 'drapeau')]);
  const b = enseigne.boite;
  const z0 = Number(enseigne.infos.ecartMur);
  const z1 = enseigne.profondeurMm;
  const y0 = b.minY + (b.maxY - b.minY - Number(enseigne.infos.hauteur)) / 2;
  const y1 = y0 + Number(enseigne.infos.hauteur);
  const faces: Record<string, unknown> = {};
  let verdict = true;
  for (const [cote, sens] of [['droite', 1], ['gauche', -1]] as const) {
    viser((sens * Math.PI) / 2, 0);
    const x = (sens * epaisseur) / 2;
    const cf = cadreDe([[x, y0, z0], [x, y0, z1], [x, y1, z0], [x, y1, z1]]);
    const im = moteur.lireImage();
    const g = grille(im, cf);
    const endroit = ressemblance(g, gRef);
    const envers = ressemblance(g, miroir(gRef));
    const rouge = centreTeinte(im, cf, 'rouge');
    const vert = centreTeinte(im, cf, 'vert');
    const reperes = rouge && vert ? { rouge, vert, rougeAGaucheDuVert: rouge.x < vert.x - 0.2, rougeAuDessusDuVert: rouge.y < vert.y - 0.2 } : null;
    const ok = endroit >= 0.95 && endroit - envers >= 0.5 * (1 - symetrie) && (!reperes || (reperes.rougeAGaucheDuVert && reperes.rougeAuDessusDuVert));
    verdict &&= ok;
    faces[cote] = { ressemblanceALEndroit: endroit, ressemblanceAuMiroir: envers, reperes, aLEndroit: ok };
  }
  ref.jetables.forEach((j) => j.dispose());
  await deposer(nom + '_miroir', {
    critere: 'chaque face : ressemblance au visuel de référence ≥ 0,95, et supérieure à celle de son miroir d’au moins la moitié de (1 - symétrie propre du visuel) ; dessin d’essai : rouge à gauche et au-dessus du vert',
    reference: { symetriePropreDuVisuel: symetrie, reperes: reperesRef },
    faces,
    concluant,
    aucunMiroir: concluant ? verdict : null,
  });
  legende.textContent += `\nmiroir : ${!concluant ? 'mesure non concluante (visuel symétrique)' : verdict ? 'aucun (les deux faces à l’endroit)' : 'ÉCHEC'}`;
}

/**
 * La lumière des faces sur le mur, de nuit, vue de face. On compare le MÊME
 * drapeau allumé puis éteint : la différence est la nappe.
 * Critères fixés avant la mesure : la nappe existe des deux côtés (au moins
 * +12/255 à son sommet), le mur est moins éclairé au pied de l'attache qu'au
 * sommet de la nappe, elle a disparu loin du drapeau (≤ 2/255), et rien ne se
 * coupe net au bord de la carte de lumière (marche ≤ 1/255 entre deux pixels voisins).
 */
async function mesurerNappe(dessin: Dessin, o: OptionsDrapeau, enseigne: Enseigne, nom: string): Promise<void> {
  viser(0, 0);
  const allume = moteur.lireImage();
  const eteinte = drapeau(dessin, { ...o, caisson: { ...o.caisson, intensite: 0 } });
  moteur.definirCalques([calqueDe(eteinte, 'éteint')]);
  viser(0, 0);
  const eteint = moteur.lireImage();
  moteur.definirCalques([calqueDe(enseigne, 'drapeau')]);
  viser(0, 0);
  eteinte.jetables.forEach((j) => j.dispose());

  const b = enseigne.boite;
  const hauteur = Number(enseigne.infos.hauteur);
  // un peu au-dessus du milieu : ni tube ni platine sur cette ligne, quelle que soit la potence
  const yMilieu = (b.minY + b.maxY) / 2 + hauteur * 0.2;
  // premier point du mur que la caméra voit à côté du caisson (son bout, plus proche d'elle, cache le pied du mur)
  const zCamera = moteur.camera.position.z;
  const pied = ((Number(enseigne.infos.epaisseur) / 2) * zCamera) / (zCamera - enseigne.profondeurMm) + 12;
  const gain = (x: number, y: number) => {
    const f = fraction(x, y, 0);
    return +(clarte(pixel(allume, ...f)) - clarte(pixel(eteint, ...f))).toFixed(1);
  };
  // bord de la carte de lumière, tel que le moteur le calcule (voir calculerCarte)
  const taille = Math.max(b.maxX - b.minX, b.maxY - b.minY);
  const dMax = Math.max(0, ...enseigne.lumieresMur.map((l) => l.distanceMm), ...enseigne.occulteursMur.map((l) => l.distanceMm));
  const marge = Math.min(Math.max(dMax * 9, taille * 0.08), taille * 1.2);
  const bord = b.maxX + marge;
  const distances = [60, 80, 100, 150, 200, 300, 400, 500, 600, 700, 800, 1000].filter((d) => d > pied && d < bord * 1.5);
  const profil = distances.map((d) => ({ mm: d, aDroite: gain(d, yMilieu), aGauche: gain(-d, yMilieu) }));
  const enHauteur = [0.4, 0.7, 1, 1.3, 1.6, 2].map((k) => ({ partDeLaDemiHauteur: k, aDroite: gain(150, (b.minY + b.maxY) / 2 + (k * hauteur) / 2) }));
  // marche au bord de la carte : différence allumé - éteint, pixel après pixel, de part et d'autre du bord
  let marche = 0;
  for (const cote of [1, -1]) {
    for (const y of [yMilieu, yMilieu - hauteur * 0.5]) {
      const [fa, fy] = fraction(cote * (bord - 60), y, 0);
      const [fb] = fraction(cote * (bord + 60), y, 0);
      const pas = 1 / allume.largeur;
      let avant: number | null = null;
      for (let fx = Math.min(fa, fb); fx <= Math.max(fa, fb); fx += pas) {
        const v = clarte(pixel(allume, fx, fy)) - clarte(pixel(eteint, fx, fy));
        if (avant !== null) marche = Math.max(marche, Math.abs(v - avant));
        avant = v;
      }
    }
  }
  const sommet = (cote: 'aDroite' | 'aGauche') => Math.max(...profil.map((l) => l[cote]));
  const auPied = { mm: Math.round(pied), aDroite: gain(pied, yMilieu), aGauche: gain(-pied, yMilieu) };
  const auLoin = { aDroite: gain(bord + 80, yMilieu), aGauche: gain(-bord - 80, yMilieu) };
  const propre = Math.abs(auLoin.aDroite) <= 2 && Math.abs(auLoin.aGauche) <= 2 && marche <= 1;
  // &decentre=1 : la zone lumineuse est à gauche du visuel — au bout du caisson sur la face droite, contre le mur sur la face gauche
  const ok = q.has('decentre')
    ? propre && sommet('aGauche') >= 6 && sommet('aGauche') >= 1.5 * sommet('aDroite')
    : propre && sommet('aDroite') >= 12 && sommet('aGauche') >= 12 && auPied.aDroite < sommet('aDroite') && auPied.aGauche < sommet('aGauche');
  await deposer(nom + '_nappe', {
    critere: q.has('decentre')
      ? 'zone lumineuse décentrée (contre le mur sur la face gauche, au bout du caisson sur la droite) : le mur est au moins 1,5 fois plus éclairé à gauche qu’à droite ; ≤ 2 au loin, marche ≤ 1 au bord de la carte'
      : 'gain de clarté du mur (allumé - éteint, sur 255) : ≥ 12 au sommet des deux côtés, moindre au pied de l’attache, ≤ 2 au loin, marche ≤ 1 au bord de la carte',
    sommets: { aDroite: sommet('aDroite'), aGauche: sommet('aGauche') },
    bordDeLaCarteMm: Math.round(bord),
    sources: enseigne.lumieresMur.map((l) => ({ puissance: +l.puissance.toFixed(4), distanceMm: +l.distanceMm.toFixed(1), couleur: l.couleur, lobes: l.regions.length })),
    profil,
    enHauteur,
    auPied,
    auLoin,
    marcheAuBord: +marche.toFixed(2),
    conforme: ok,
  });
  legende.textContent += `\nnappe : ${ok ? 'conforme' : 'À REVOIR'}`;
}

/**
 * L'ombre portée du caisson sur le mur, de jour, vue de face : le point du mur
 * où tombe l'ombre d'un point du caisson, comparé à son symétrique, au soleil.
 * Critère : le point à l'ombre est au moins 12 % plus sombre.
 */
async function mesurerOmbre(enseigne: Enseigne, nom: string): Promise<void> {
  viser(0, 0);
  const im = moteur.lireImage();
  const b = enseigne.boite;
  const z = Number(enseigne.infos.ecartMur) + Number(enseigne.infos.largeur) * 0.3;
  const x = (-DIRECTION_CLE.x / DIRECTION_CLE.z) * z;
  const y = (b.minY + b.maxY) / 2 - (DIRECTION_CLE.y / DIRECTION_CLE.z) * z;
  const ombre = clarte(pixel(im, ...fraction(x, y, 0)));
  const soleil = clarte(pixel(im, ...fraction(-x, y, 0)));
  await deposer(nom + '_ombre', {
    critere: 'le mur à l’ombre du caisson est au moins 12 % plus sombre que son symétrique au soleil',
    pointMm: [Math.round(x), Math.round(y)],
    aLOmbre: +ombre.toFixed(1),
    auSoleil: +soleil.toFixed(1),
    conforme: ombre <= soleil * 0.88,
  });
  legende.textContent += `\nombre portée : ${ombre <= soleil * 0.88 ? 'présente' : 'ABSENTE'} (${ombre.toFixed(0)} / ${soleil.toFixed(0)})`;
}

/**
 * Surfaces plates de l'enseigne (adhésifs, faces lumineuses) : aire de leurs
 * triangles et emprise. Sert à repérer une pièce dont les triangles débordent
 * de sa forme (ils recouvrent alors la pièce voisine, à la même profondeur).
 */
async function mesurerMailles(enseigne: Enseigne, nom: string): Promise<void> {
  const mailles: unknown[] = [];
  enseigne.groupe.traverse((objet) => {
    const m = objet as Mesh;
    if (!m.isMesh || m.geometry.type !== 'ShapeGeometry') return;
    const pos = m.geometry.getAttribute('position');
    const index = m.geometry.getIndex();
    const nb = index ? index.count : pos.count;
    const s = (i: number) => (index ? index.getX(i) : i);
    let aire = 0;
    for (let i = 0; i < nb; i += 3) {
      const [a, b, c] = [s(i), s(i + 1), s(i + 2)];
      aire += Math.abs((pos.getX(b) - pos.getX(a)) * (pos.getY(c) - pos.getY(a)) - (pos.getX(c) - pos.getX(a)) * (pos.getY(b) - pos.getY(a))) / 2;
    }
    m.geometry.computeBoundingBox();
    const bb = m.geometry.boundingBox!;
    const mat = (Array.isArray(m.material) ? m.material[0] : m.material) as MeshStandardMaterial;
    mailles.push({ couleur: '#' + mat.color.getHexString(), triangles: nb / 3, aireTriangles: Math.round(aire), boite: [bb.min.x, bb.min.y, bb.max.x, bb.max.y].map((v) => +v.toFixed(1)), z: +bb.max.z.toFixed(2) });
  });
  await deposer(nom + '_mailles', mailles);
}

// ------------------------------------------------------------

async function chargerPhoto(url: string): Promise<void> {
  const img = new Image();
  img.src = url;
  await img.decode();
  moteur.definirPhoto(img, img.naturalWidth, img.naturalHeight);
}

async function demarrer(): Promise<void> {
  // le banc n'a pas de barre de réglages : l'enseigne est centrée
  Object.assign(moteur.marges, { haut: 0.62, bas: -0.62, cote: 0.8 });
  moteur.definirCouleurMur(hex('mur', 'e9e6df'));
  moteur.definirAmbiance(p('amb', 'jour') === 'nuit' ? 'nuit' : 'jour');
  let dessin = await lireDessin();
  if (q.has('retrait')) {
    // diagnostic : chaque pièce rentrée de quelques centièmes de millimètre (deux pièces ne se touchent plus bord à bord)
    const r = n('retrait', 0.02);
    dessin = { ...dessin, pieces: dessin.pieces.map((piece) => ({ ...piece, regions: decaler(piece.regions, -r) })) };
  }
  const o = options();
  // &reference=1 : le caisson ordinaire, contre le mur, avec les mêmes réglages (pour comparer un défaut à sa source)
  const enseigne = q.has('reference')
    ? caisson(dessin, { ...o.caisson, panneau: false, pose: 'aplat', profondeurMm: o.caisson.epaisseurMm ?? (o.caisson.mode === 'nonLumineux' ? EPAISSEUR_CAISSON.nonLumineux : EPAISSEUR_CAISSON.lumineux) })
    : drapeau(dessin, o);
  // durée de fabrication (deux demi-caissons, potence, calcul de la nappe de lumière)
  const debut = performance.now();
  if (!q.has('reference')) drapeau(dessin, o).jetables.forEach((j) => j.dispose());
  const dureeMs = +(performance.now() - debut).toFixed(1);
  const calque = calqueDe(enseigne, 'drapeau');
  moteur.definirCalques([calque]);
  const nom = 'drapeau_' + p('nom', `${o.caisson.mode}_${o.potence}_${p('amb', 'jour')}`);
  legende.textContent = `${dessin.nom} — ${o.caisson.mode} — ${o.potence === 'monopotence' ? 'monopotence' : 'deux tubes'} — ${p('amb', 'jour')}${q.has('photo') ? ' — photo' : ` — lacet ${n('lacet', -32)}°, tangage ${n('tangage', 9)}°`}`;

  if (q.has('photo')) {
    await chargerPhoto(p('photo', ''));
    ajuster();
    // ⚠ Le moteur place le mur d'après la LARGEUR de l'emprise (pour un drapeau :
    // celle des platines, une dizaine de centimètres) : à l'échelle 1, le caisson
    // traverserait l'appareil photo. On donne donc au drapeau la hauteur voulue
    // à l'image, en part de la hauteur de la photo.
    const mur = moteur.mursPhoto[0];
    const hauteurVue = 2 * Math.tan((moteur.camera.fov * Math.PI) / 360) * mur.position.length();
    calque.placement.echelle = (n('part', 0.1) * hauteurVue) / (enseigne.boite.maxY - enseigne.boite.minY);
    const r = toile.getBoundingClientRect();
    const m = moteur.versMur(n('ex', 0.5) * r.width, n('ey', 0.5) * r.height);
    if (m) {
      calque.placement.x = m.x;
      calque.placement.y = m.y;
    }
    moteur.majPlacements();
    const pivot = { x: calque.placement.x, y: calque.placement.y };
    if (q.has('rect')) {
      // 4 points d'un rectangle de la façade, en fractions de l'image : hg, hd, bd, bg
      const v = p('rect', '').split(',').map(Number);
      const ok = moteur.orienterDepuisRectangle([0, 1, 2, 3].map((i) => ({ x: v[i * 2] * r.width, y: v[i * 2 + 1] * r.height })), pivot);
      if (!ok) legende.textContent += '\nalignement REFUSÉ';
    } else moteur.orienter(n('murLacet', 0) * RAD, n('murTangage', 0) * RAD, n('murRoulis', 0) * RAD, pivot);
    moteur.majPlacements();
  } else {
    ajuster();
    const mesure = p('mesure', '');
    if (mesure === 'miroir') await mesurerMiroir(dessin, o, enseigne, nom);
    if (mesure === 'nappe') await mesurerNappe(dessin, o, enseigne, nom);
    if (mesure === 'ombre') await mesurerOmbre(enseigne, nom);
    if (mesure === 'mailles') await mesurerMailles(enseigne, nom);
    viser(n('lacet', -32) * RAD, n('tangage', 9) * RAD, n('zoom', 1));
  }
  moteur.rendre();
  await deposer(nom, {
    dessin: dessin.nom,
    options: o,
    boite: enseigne.boite,
    profondeurMm: enseigne.profondeurMm,
    infos: enseigne.infos,
    lumieresMur: enseigne.lumieresMur.map((l) => ({ puissance: +l.puissance.toFixed(4), distanceMm: +l.distanceMm.toFixed(1), couleur: l.couleur, lobes: l.regions.length })),
    occulteursMur: enseigne.occulteursMur.map((x) => ({ distanceMm: +x.distanceMm.toFixed(1), bandes: x.regions.length })),
    recepteurs: enseigne.recepteurs.length,
    echelle: calque.placement.echelle,
    dureeFabricationMs: dureeMs,
  });
  window.addEventListener('resize', () => {
    ajuster();
    moteur.rendre();
  });
  (window as unknown as { banc: unknown }).banc = { moteur, enseigne, calque, viser };
  document.body.dataset.pret = '1';
}

demarrer().catch((e) => {
  console.error('BANC DRAPEAU', e);
  legende.classList.add('erreur');
  legende.textContent = 'ERREUR : ' + (e instanceof Error ? e.message + '\n' + e.stack : String(e));
  document.body.dataset.pret = 'erreur';
});
