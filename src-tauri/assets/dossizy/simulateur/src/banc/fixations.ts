// ============================================================
// Banc des fixations de lettres — piloté par l'URL (captures reproductibles)
// ============================================================
// Dessin :   ?texte=…  (« | » = retour à la ligne) &police=montserrat&graisse=700
//       ou   ?fichier=/refs/…&page=1
// Lettres :  &h=300 (hauteur de lettre ou d'enseigne, mm) &ep=19 &couleur=1d1d1b (impose une couleur)
// Fixation : &fixation=aplat|entretoises|lisses|entretoisesSurLisses|tiges
//            &deport=30 &section=30 &nb=2 &retrait=18 &lisse=9aa0a6 &tige=3 &reprise=0
// Vue :      &lacet=-32&tangage=9 (degrés) &zoom=1 &cadre=x0,y0,x1,y1 (gros plan : part de l'enseigne, 0 à 1)
//       ou   &vues=tq,dos,cote,dessous (mosaïque : une vue par bande) &colonnes=1
//            une vue peut avoir son gros plan : « cote@0:0:0.3:1 » ; angles libres : « -70:5 »
//            (⚠ en vue rasante, le cadrage du moteur perd une enseigne large : on y cadre un bout)
//            &amb=jour|nuit &mur=e9e6df
// Mesures :  &nom=… (déposées dans banc/mesures/fixations_<nom>.json) &mots=2 (nombre de mots attendu)
//            &repet=5 (répétitions de la pose pour le temps)
//
// Les lettres de ce banc sont volontairement SIMPLES (une île = un bloc d'une
// couleur) : on juge la quincaillerie, pas les lettres.
import * as THREE from 'three';
import type { Dessin } from '../core/dessin';
import { type Boite, type Region, aire, boiteDe, contient, intersecter, rectangle, transformer, unir } from '../core/geometrie/polygones';
import { extruder } from '../core/geometrie/volumes';
import { importerFichier } from '../core/import/fichier';
import { chargerPolice, texteVersDessin } from '../core/import/texte';
import { matPvc } from '../core/matieres';
import { FIXATION_DEFAUT, type Fixation, type OptionsFixation, type PoseFixations, poserFixations } from '../core/produits/fixations';
import type { Enseigne } from '../core/produits/types';
import { type Calque, Moteur, QUALITE_ORDINATEUR } from '../core/scene/Moteur';

const q = new URLSearchParams(location.search);
const p = (cle: string, defaut: string) => q.get(cle) ?? defaut;
const n = (cle: string, defaut: number) => (q.has(cle) ? Number(q.get(cle)) : defaut);
const hex = (cle: string, defaut: string) => '#' + p(cle, defaut).replace('#', '');

const zone = document.getElementById('scene') as HTMLDivElement;
const toile = document.getElementById('toile') as HTMLCanvasElement;
const mosaique = document.getElementById('mosaique') as HTMLCanvasElement;
const legende = document.getElementById('legende') as HTMLDivElement;

const PVC_BLANC = '#f3f2ee';
const CHANFREIN = 0.5;
const RAD = Math.PI / 180;
/** vues nommées : [lacet, tangage] en degrés */
const VUES: Record<string, [number, number]> = {
  face: [0, 0],
  tq: [-32, 9],
  cote: [-76, 5],
  dessous: [-24, -58],
  dessus: [-24, 55],
  dos: [150, 14],
  dosbas: [158, -30],
};

async function lireDessin(): Promise<Dessin> {
  if (q.has('fichier')) {
    const url = p('fichier', '');
    const r = await fetch(url);
    if (!r.ok) throw new Error(`Fichier introuvable : ${url}`);
    return importerFichier(await r.blob(), url.split('/').pop() ?? 'logo', 'volume', false, n('page', 1));
  }
  const id = p('police', 'montserrat');
  const police = await chargerPolice(`/polices/${id}/${id}-latin-${n('graisse', 700)}-normal.woff`);
  return texteVersDessin(police, p('texte', 'ATELIER').replace(/\|/g, '\n'), { couleur: hex('couleur', '1d1d1b') });
}

interface Montage {
  enseigne: Enseigne;
  iles: Region[];
  lettres: THREE.Mesh[];
  pose: PoseFixations;
  options: OptionsFixation;
  premiereMs: number;
}

/** Des lettres simples (une île = un bloc extrudé, face de sa couleur dominante, côtés et dos blancs) + leurs fixations */
function monter(dessin: Dessin): Montage {
  const k = n('h', 300) / dessin.hauteurRef;
  const epaisseur = n('ep', 19);
  const pieces = dessin.pieces.map((x) => ({ couleur: q.has('couleur') ? hex('couleur', '1d1d1b') : x.couleur, regions: transformer(x.regions, k) }));
  const iles = unir(...pieces.map((x) => x.regions));
  const options: OptionsFixation = {
    ...FIXATION_DEFAUT,
    type: p('fixation', 'entretoises') as Fixation,
    deportMm: n('deport', FIXATION_DEFAUT.deportMm),
    sectionLisseMm: n('section', FIXATION_DEFAUT.sectionLisseMm),
    nbLisses: n('nb', FIXATION_DEFAUT.nbLisses),
    retraitLissePct: n('retrait', FIXATION_DEFAUT.retraitLissePct),
    couleurLisse: hex('lisse', FIXATION_DEFAUT.couleurLisse),
    tigeDiamMm: n('tige', FIXATION_DEFAUT.tigeDiamMm),
    reprendreAuMur: n('reprise', 1) !== 0,
  };
  const groupe = new THREE.Group();
  const jetables: { dispose(): void }[] = [];
  const garder = <T extends { dispose(): void }>(x: T): T => {
    jetables.push(x);
    return x;
  };

  // la quincaillerie d'abord : c'est elle qui dit où est le dos des lettres
  const t0 = performance.now();
  const pose = poserFixations(groupe, iles, options, jetables);
  const premiereMs = performance.now() - t0;
  const dos = pose.dosMm;

  const matCote = garder(matPvc(PVC_BLANC, 'mat'));
  const matDos = garder(matPvc(PVC_BLANC, 'mat'));
  const faces = new Map<string, THREE.MeshStandardMaterial>();
  const lettres: THREE.Mesh[] = [];
  for (const ile of iles) {
    // couleur de la pièce qui couvre le plus l'île
    let couleur = pieces[0].couleur;
    let record = 0;
    const b = boiteDe([ile]);
    for (const piece of pieces) {
      const bp = boiteDe(piece.regions);
      if (bp.minX > b.maxX || bp.maxX < b.minX || bp.minY > b.maxY || bp.maxY < b.minY) continue;
      const a = aire(intersecter(piece.regions, [ile]));
      if (a > record) {
        record = a;
        couleur = piece.couleur;
      }
    }
    let face = faces.get(couleur);
    if (!face) {
      face = garder(matPvc(couleur, 'mat'));
      faces.set(couleur, face);
    }
    const maille = new THREE.Mesh(garder(extruder([ile], dos, epaisseur, CHANFREIN, true)), [face, matCote, matDos]);
    maille.castShadow = true;
    maille.receiveShadow = true;
    groupe.add(maille);
    lettres.push(maille);
  }
  const enseigne: Enseigne = {
    groupe,
    boite: boiteDe(iles),
    profondeurMm: dos + epaisseur,
    lumieresMur: [],
    occulteursMur: iles.map((ile) => ({ regions: [ile], distanceMm: dos })),
    recepteurs: [],
    projecteurs: [],
    jetables,
    infos: { ...pose.infos },
  };
  return { enseigne, iles, lettres, pose, options, premiereMs };
}

// ---------- mesures (critères fixés AVANT, rappelés dans le fichier déposé) ----------

const CRITERES = {
  tenue: 'toute île est fixée (lisse ou entretoise / tige dans sa matière), ou listée dans nonTenues : 0 île ni tenue ni signalée',
  silhouette: 'vue de face (projection droite), 0 pixel d’entretoise ou de tige hors de la silhouette des lettres ; les lisses sont comptées à part',
  contacts: '0 pièce en l’air : une entretoise ou une tige va du mur (ou de la face avant d’une lisse) au dos des lettres ; une lisse touche le mur',
  temps: 'pose en moins de 150 ms pour 20 lettres',
};

const pieces = (m: Montage, sorte: (piece: string) => boolean): THREE.Mesh[] => m.enseigne.groupe.children.filter((c): c is THREE.Mesh => c instanceof THREE.Mesh && sorte(String(c.userData.piece ?? '')));

function emprise(maille: THREE.Mesh): THREE.Box3 {
  maille.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(maille);
}

/** Chaque île a-t-elle une pièce qui la tient ? Contrôle fait sur les MAILLAGES posés, pas sur ce que le module annonce. */
function controlerTenue(m: Montage) {
  const points = pieces(m, (x) => x === 'entretoise' || x === 'tige').map((x) => ({ x: x.position.x, y: x.position.y }));
  const barres = m.options.type === 'lisses' ? pieces(m, (x) => x === 'lisse').map(emprise) : [];
  const sansFixation: number[] = [];
  // à plat, la lettre est collée au mur : c'est `controlerContacts` qui vérifie que son dos y est bien
  const collees = m.options.type === 'aplat' && m.pose.dosMm === 0;
  m.iles.forEach((ile, i) => {
    const b = boiteDe([ile]);
    let fixee = collees || points.some((pt) => contient([ile], pt));
    for (const barre of barres) {
      if (fixee) break;
      if (barre.min.x > b.maxX || barre.max.x < b.minX || barre.min.y > b.maxY || barre.max.y < b.minY) continue;
      fixee = aire(intersecter([ile], rectangle({ minX: barre.min.x, minY: barre.min.y, maxX: barre.max.x, maxY: barre.max.y }))) >= 1;
    }
    if (!fixee) sansFixation.push(i);
  });
  const niTenuesNiSignalees = sansFixation.filter((i) => !m.pose.nonTenues.includes(i));
  return { iles: m.iles.length, tenuesParLaStructure: m.iles.length - m.pose.nonTenues.length, signalees: m.pose.nonTenues, sansFixation, niTenuesNiSignalees };
}

/** Rien ne flotte : chaque pièce va d'un appui à l'autre */
function controlerContacts(m: Montage) {
  const eps = 0.05;
  const dos = m.pose.dosMm;
  const barres = pieces(m, (x) => x === 'lisse').map(emprise);
  let flottantes = 0;
  const detail: string[] = [];
  for (const barre of barres) {
    const collee = m.options.type === 'lisses' ? Math.abs(barre.max.z - dos) < eps : barre.max.z < dos - eps;
    if (Math.abs(barre.min.z) > eps || !collee) {
      flottantes++;
      detail.push(`lisse z ${barre.min.z.toFixed(2)} → ${barre.max.z.toFixed(2)}`);
    }
  }
  for (const pied of pieces(m, (x) => x === 'entretoise' || x === 'tige')) {
    const e = emprise(pied);
    const { x, y } = pied.position;
    const auMur = Math.abs(e.min.z) < eps;
    const surLisse = barres.some((barre) => Math.abs(e.min.z - barre.max.z) < eps && x >= barre.min.x && x <= barre.max.x && y >= barre.min.y && y <= barre.max.y);
    if (!(auMur || surLisse) || Math.abs(e.max.z - dos) > eps) {
      flottantes++;
      detail.push(`${pied.userData.piece} (${x.toFixed(0)}, ${y.toFixed(0)}) z ${e.min.z.toFixed(2)} → ${e.max.z.toFixed(2)}`);
    }
  }
  for (const lettre of m.lettres) {
    const e = emprise(lettre);
    if (Math.abs(e.min.z - dos) > eps) {
      flottantes++;
      detail.push(`lettre dos à z ${e.min.z.toFixed(2)}`);
    }
  }
  return { pieces: barres.length + pieces(m, (x) => x === 'entretoise' || x === 'tige').length, flottantes, detail: detail.slice(0, 12) };
}

/**
 * Vue de FACE en projection droite, aplats de couleur pure : lettres en bleu,
 * entretoises et tiges en rouge, lisses en vert. Un pixel rouge visible = une
 * pièce qui dépasse de la silhouette. Rendu refait SANS les lettres pour
 * vérifier que l'instrument voit bien les pièces (sinon « 0 » ne prouverait rien).
 */
function mesurerSilhouette(m: Montage) {
  const b: Boite = m.enseigne.boite;
  const marge = 40;
  const lMm = b.maxX - b.minX + 2 * marge;
  const hMm = b.maxY - b.minY + 2 * marge;
  const pxParMm = Math.min(3, 4096 / lMm, 4096 / hMm);
  const L = Math.ceil(lMm * pxParMm);
  const H = Math.ceil(hMm * pxParMm);
  const r = new THREE.WebGLRenderer({ canvas: document.createElement('canvas'), antialias: false, alpha: false, preserveDrawingBuffer: true });
  r.setPixelRatio(1);
  r.setSize(L, H, false);
  r.setClearColor(0x000000, 1);
  const camera = new THREE.OrthographicCamera(-lMm / 2, lMm / 2, hMm / 2, -hMm / 2, 1, 20000);
  camera.position.set((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, 10000);
  camera.lookAt((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, 0);
  const scene = new THREE.Scene();
  const rouge = new THREE.MeshBasicMaterial({ color: 0xff0000 });
  const vert = new THREE.MeshBasicMaterial({ color: 0x00ff00 });
  const bleu = new THREE.MeshBasicMaterial({ color: 0x0000ff });
  const copie = (source: THREE.Mesh, mat: THREE.Material) => {
    const c = new THREE.Mesh(source.geometry, mat);
    c.position.copy(source.position);
    c.quaternion.copy(source.quaternion);
    c.scale.copy(source.scale);
    scene.add(c);
    return c;
  };
  for (const x of pieces(m, (s) => s === 'entretoise' || s === 'tige')) copie(x, rouge);
  for (const x of pieces(m, (s) => s === 'lisse')) copie(x, vert);
  const lettres = m.lettres.map((x) => copie(x, bleu));
  const compter = () => {
    r.render(scene, camera);
    const gl = r.getContext();
    const px = new Uint8Array(L * H * 4);
    gl.readPixels(0, 0, L, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
    let rouges = 0;
    let verts = 0;
    let bleus = 0;
    for (let i = 0; i < px.length; i += 4) {
      if (px[i] > 200 && px[i + 1] < 60 && px[i + 2] < 60) rouges++;
      else if (px[i + 1] > 200 && px[i] < 60 && px[i + 2] < 60) verts++;
      else if (px[i + 2] > 200 && px[i] < 60 && px[i + 1] < 60) bleus++;
    }
    return { rouges, verts, bleus };
  };
  const avec = compter();
  for (const x of lettres) x.visible = false;
  const sans = compter();
  rouge.dispose();
  vert.dispose();
  bleu.dispose();
  r.dispose();
  r.forceContextLoss();
  return {
    pxParMm: +pxParMm.toFixed(2),
    image: [L, H],
    pixelsLettres: avec.bleus,
    pixelsEntretoisesTiges: sans.rouges,
    pixelsHorsSilhouette: avec.rouges,
    pixelsLisses: sans.verts,
    pixelsLissesVisibles: avec.verts,
    lissesCacheesPct: sans.verts ? +(100 * (1 - avec.verts / sans.verts)).toFixed(1) : null,
  };
}

function chronometrer(m: Montage) {
  const repet = Math.max(1, n('repet', 5));
  const temps: number[] = [];
  for (let k = 0; k < repet; k++) {
    const g = new THREE.Group();
    const j: { dispose(): void }[] = [];
    const t0 = performance.now();
    poserFixations(g, m.iles, m.options, j);
    temps.push(performance.now() - t0);
    for (const x of j) x.dispose();
  }
  temps.sort((a, b) => a - b);
  return { iles: m.iles.length, premiereMs: +m.premiereMs.toFixed(1), medianeMs: +temps[Math.floor(temps.length / 2)].toFixed(1), maxMs: +temps[temps.length - 1].toFixed(1), repetitions: repet };
}

async function deposer(nom: string, donnees: unknown): Promise<void> {
  (window as unknown as { __mesures: Record<string, unknown> }).__mesures ??= {};
  (window as unknown as { __mesures: Record<string, unknown> }).__mesures[nom] = donnees;
  try {
    await fetch('/__mesure?nom=' + encodeURIComponent(nom), { method: 'POST', body: JSON.stringify(donnees, null, 1) });
  } catch {
    // hors serveur de développement : les mesures restent consultables dans window.__mesures
  }
}

// ---------- vues ----------

function viser(moteur: Moteur, lacet: number, tangage: number, zoom: number): void {
  moteur.orbite.lacet = lacet * RAD;
  moteur.orbite.tangage = tangage * RAD;
  moteur.orbite.zoom = zoom;
  moteur.tourner(0, 0);
}

/** Ne cadre qu'une part de l'enseigne (fractions de sa boîte : x0, y0, x1, y1), ou toute l'enseigne */
function cadrerPart(moteur: Moteur, enseigne: Enseigne, entiere: Boite, part?: number[]): void {
  const l = entiere.maxX - entiere.minX;
  const h = entiere.maxY - entiere.minY;
  enseigne.boite = part && part.length === 4 ? { minX: entiere.minX + part[0] * l, minY: entiere.minY + part[1] * h, maxX: entiere.minX + part[2] * l, maxY: entiere.minY + part[3] * h } : entiere;
  moteur.majPlacements();
}

function rendreVues(moteur: Moteur, titre: string, enseigne: Enseigne, entiere: Boite): void {
  const l = zone.clientWidth;
  const h = zone.clientHeight;
  const zoom = n('zoom', 1);
  if (!q.has('vues')) {
    cadrerPart(moteur, enseigne, entiere, q.has('cadre') ? p('cadre', '').split(',').map(Number) : undefined);
    viser(moteur, n('lacet', VUES.tq[0]), n('tangage', VUES.tq[1]), zoom);
    toile.style.width = l + 'px';
    toile.style.height = h + 'px';
    moteur.redimensionner(l, h);
    moteur.rendre();
    return;
  }
  // mosaïque : chaque vue est rendue à la taille de sa case, puis recopiée
  const noms = p('vues', 'tq,dos').split(',');
  const colonnes = Math.max(1, n('colonnes', 1));
  const rangees = Math.ceil(noms.length / colonnes);
  const lc = Math.floor(l / colonnes);
  const hc = Math.floor(h / rangees);
  mosaique.width = l;
  mosaique.height = h;
  mosaique.style.display = 'block';
  toile.style.visibility = 'hidden';
  toile.style.width = lc + 'px';
  toile.style.height = hc + 'px';
  const ctx = mosaique.getContext('2d')!;
  ctx.fillStyle = '#14161a';
  ctx.fillRect(0, 0, l, h);
  noms.forEach((vue, i) => {
    const [nom, part] = vue.split('@');
    const angles = VUES[nom] ?? (nom.split(':').map(Number) as [number, number]);
    cadrerPart(moteur, enseigne, entiere, part?.split(':').map(Number));
    viser(moteur, angles[0], angles[1], zoom);
    moteur.redimensionner(lc, hc);
    moteur.rendre();
    const x = (i % colonnes) * lc;
    const y = Math.floor(i / colonnes) * hc;
    ctx.drawImage(toile, x, y, lc, hc);
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(20,22,26,.78)';
    ctx.fillRect(x + 8, y + 8, ctx.measureText(`${titre} — ${nom}`).width + 12, 22);
    ctx.fillStyle = '#e8e6e1';
    ctx.fillText(`${titre} — ${nom}`, x + 14, y + 23);
    ctx.strokeStyle = '#14161a';
    ctx.strokeRect(x + 0.5, y + 0.5, lc - 1, hc - 1);
  });
}

async function demarrer(): Promise<void> {
  const moteur = new Moteur(toile, QUALITE_ORDINATEUR);
  // le banc n'a pas de barre de réglages : l'enseigne est centrée
  Object.assign(moteur.marges, { haut: 0.6, bas: -0.6, cote: 0.8 });
  moteur.definirCouleurMur(hex('mur', 'e9e6df'));
  moteur.definirAmbiance(p('amb', 'jour') === 'jour' ? 'jour' : 'nuit');

  const dessin = await lireDessin();
  const m = monter(dessin);

  // mesures sur l'enseigne entière, avant tout gros plan
  const tenue = controlerTenue(m);
  const contacts = controlerContacts(m);
  const silhouette = mesurerSilhouette(m);
  const temps = chronometrer(m);
  const motsAttendus = q.has('mots') ? n('mots', 0) : null;
  const nbPoints = m.pose.points.length;
  const defauts: string[] = [];
  if (tenue.niTenuesNiSignalees.length) defauts.push(`${tenue.niTenuesNiSignalees.length} île(s) ni tenue(s) ni signalée(s)`);
  if (silhouette.pixelsHorsSilhouette) defauts.push(`${silhouette.pixelsHorsSilhouette} px d’entretoise ou de tige hors silhouette`);
  if (nbPoints && !silhouette.pixelsEntretoisesTiges) defauts.push('instrument : aucune entretoise vue par la mesure de silhouette');
  if (contacts.flottantes) defauts.push(`${contacts.flottantes} pièce(s) en l’air`);
  if (motsAttendus !== null && m.options.type.toLowerCase().includes('lisses') && m.pose.mots.length !== motsAttendus) defauts.push(`${m.pose.mots.length} mot(s) au lieu de ${motsAttendus}`);
  if (temps.premiereMs > 150 * Math.max(1, m.iles.length / 20)) defauts.push(`pose en ${temps.premiereMs} ms`);
  const cas = { texte: q.get('texte'), police: q.get('police'), fichier: q.get('fichier'), hauteurMm: n('h', 300), epaisseurMm: n('ep', 19), options: m.options };
  const nom = p('nom', `${m.options.type}_${(q.get('fichier')?.split('/').pop() ?? p('texte', 'ATELIER')).replace(/[^\w]+/g, '_')}_${p('police', '')}`);
  await deposer('fixations_' + nom, {
    cas,
    criteres: CRITERES,
    verdict: defauts.length ? 'NON CONFORME : ' + defauts.join(' ; ') : 'conforme',
    dosMm: m.pose.dosMm,
    infos: m.pose.infos,
    tenue,
    silhouette,
    contacts,
    temps,
    motsAttendus,
    mots: m.pose.mots.map((x) => ({ ligne: x.ligne, iles: x.indices, corps: x.corps.map((v) => +v.toFixed(1)), boite: [x.boite.minX, x.boite.minY, x.boite.maxX, x.boite.maxY].map((v) => +v.toFixed(1)) })),
    lisses: m.pose.lisses.map((x) => ({ mot: x.mot, y: +x.y.toFixed(1), x0: +x.x0.toFixed(1), x1: +x.x1.toFixed(1), longueur: +(x.x1 - x.x0).toFixed(1) })),
    boite: m.enseigne.boite,
  });

  const entiere = m.enseigne.boite;
  const calque: Calque = { id: 1, nom: dessin.nom, enseigne: m.enseigne, placement: { x: 0, y: 0, echelle: 1, rotation: 0 }, visible: true };
  moteur.definirCalques([calque]);

  const i = m.pose.infos;
  const titre = String(i.fixation);
  legende.innerHTML =
    `<b>${titre}</b> — dos des lettres à ${m.pose.dosMm} mm · ${m.iles.length} îles` +
    (i.mots ? ` · ${i.mots} mot(s), ${i.lisses} lisse(s)` : '') +
    (i.entretoises ? ` · ${i.entretoises} entretoises` : '') +
    (i.tiges ? ` · ${i.tiges} tiges` : '') +
    (m.pose.nonTenues.length ? ` · non tenues par la structure : ${m.pose.nonTenues.length}${i.reprisesAuMur ? ` (reprises au mur : ${i.reprisesAuMur})` : ''}` : '') +
    ` · hors silhouette : ${silhouette.pixelsHorsSilhouette} px · pose ${temps.premiereMs} ms (médiane ${temps.medianeMs})` +
    (defauts.length ? ` · <b>${defauts.join(' ; ')}</b>` : '');
  legende.classList.toggle('alerte', defauts.length > 0);
  if (q.has('sanslegende')) legende.style.display = 'none';

  rendreVues(moteur, titre, m.enseigne, entiere);
  window.addEventListener('resize', () => rendreVues(moteur, titre, m.enseigne, entiere));
  (window as unknown as { banc: unknown }).banc = { moteur, montage: m, rendre: () => rendreVues(moteur, titre, m.enseigne, entiere) };
  document.body.dataset.pret = '1';
}

demarrer().catch((e) => {
  console.error('BANC FIXATIONS', e);
  legende.textContent = String(e);
  legende.classList.add('alerte');
  document.body.dataset.pret = 'erreur';
});
