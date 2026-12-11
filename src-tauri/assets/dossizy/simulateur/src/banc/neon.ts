// ============================================================
// Banc du néon LED — piloté par l'URL (captures reproductibles)
// ============================================================
// ?texte=Open|Bar (| = retour à la ligne) &police=pacifico&graisse=400   ou   ?fichier=/refs/…&page=1
// &trace=contour|simple &h=300 &diam=10.6
// &couleur=ff3eb5 &couleur2=3cb4ff &zones2=moitie|bas|3,4,5 &allume=1|0 &int=1
// &support=plaque|forme|aucun &plaque=transparent|111111 &entretoises=1|0 &filins=0|1 &ep=5 &marge=12
// &amb=jour|nuit &vue=face|gauche|droite|rasant|dos|plongee|contre &lacet=…&tangage=… (degrés) &zoom=1 &mur=e9e6df
// &photo=/refs/facades/…jpg &ex=0.5&ey=0.4&ech=1
// &plan=1 : vue à plat du tracé (contrôle des axes des tubes)   &nom=… : nom de la mesure déposée
import type { Dessin } from '../core/dessin';
import { importerFichier } from '../core/import/fichier';
import { chargerPolice, texteVersDessin } from '../core/import/texte';
import { NEON_DEFAUT, type OptionsNeon, neon, tracerNeon } from '../core/produits/neon';
import { type Calque, Moteur, type Vue } from '../core/scene/Moteur';
import type * as THREE from 'three';

const q = new URLSearchParams(location.search);
const p = (cle: string, defaut: string) => q.get(cle) ?? defaut;
const n = (cle: string, defaut: number) => (q.has(cle) ? Number(q.get(cle)) : defaut);
const hex = (cle: string, defaut: string) => '#' + p(cle, defaut).replace('#', '');

const toile = document.getElementById('toile') as HTMLCanvasElement;
const cadre = document.getElementById('cadre') as HTMLDivElement;
const zone = document.getElementById('scene') as HTMLDivElement;
const note = document.getElementById('note') as HTMLDivElement;

async function lireDessin(): Promise<Dessin> {
  if (q.has('fichier')) {
    const url = p('fichier', '');
    const r = await fetch(url);
    if (!r.ok) throw new Error(`Fichier introuvable : ${url}`);
    return importerFichier(await r.blob(), url.split('/').pop() ?? 'logo', 'volume', false, n('page', 1));
  }
  const police = p('police', 'pacifico');
  const url = `/polices/${police}/${police}-latin-${n('graisse', 400)}-normal.woff`;
  return texteVersDessin(await chargerPolice(url), p('texte', 'Boulangerie').replace(/\|/g, '\n'), { couleur: '#1d1d1b' });
}

function lireOptions(dessin: Dessin): OptionsNeon {
  const o: OptionsNeon = {
    ...NEON_DEFAUT,
    hauteurMm: n('h', NEON_DEFAUT.hauteurMm),
    trace: p('trace', 'contour') as OptionsNeon['trace'],
    diametreMm: n('diam', NEON_DEFAUT.diametreMm),
    couleur: hex('couleur', NEON_DEFAUT.couleur),
    couleur2: q.has('couleur2') ? hex('couleur2', '3cb4ff') : null,
    allume: p('allume', '1') !== '0',
    intensite: n('int', 1),
    support: p('support', 'plaque') as OptionsNeon['support'],
    couleurPlaque: p('plaque', 'transparent') === 'transparent' ? 'transparent' : hex('plaque', '111111'),
    entretoises: p('entretoises', '1') !== '0',
    filins: p('filins', '0') === '1',
    epaisseurPlaqueMm: n('ep', NEON_DEFAUT.epaisseurPlaqueMm),
    margePct: n('marge', NEON_DEFAUT.margePct),
  };
  if (o.couleur2) {
    const choix = p('zones2', 'moitie');
    const milieuX = (dessin.boite.minX + dessin.boite.maxX) / 2;
    const milieuY = (dessin.boite.minY + dessin.boite.maxY) / 2;
    if (choix === 'moitie') o.zones2 = dessin.pieces.filter((x) => (x.boite.minX + x.boite.maxX) / 2 > milieuX).map((x) => x.rang);
    else if (choix === 'bas') o.zones2 = dessin.pieces.filter((x) => (x.boite.minY + x.boite.maxY) / 2 < milieuY).map((x) => x.rang);
    else o.zones2 = choix.split(',').map(Number);
  }
  return o;
}

/** Vue à plat : les formes du dessin en gris, l'axe de chaque tube et son épaisseur */
function dessinerPlan(dessin: Dessin, o: OptionsNeon): void {
  document.body.classList.add('plan');
  const plan = document.getElementById('plan') as HTMLCanvasElement;
  plan.style.display = 'block';
  const L = (plan.width = window.innerWidth * 2);
  const H = (plan.height = window.innerHeight * 2);
  const ctx = plan.getContext('2d')!;
  const trace = tracerNeon(dessin, o);
  const k = o.hauteurMm / dessin.hauteurRef;
  // &piece=3 (ou 3-5) : gros plan sur ces pièces du dessin
  const [premiere, derniere] = q.has('piece') ? p('piece', '0').split('-').map(Number) : [0, dessin.pieces.length - 1];
  const cadrees = dessin.pieces.slice(premiere, (derniere ?? premiere) + 1);
  const b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const piece of cadrees.length ? cadrees : dessin.pieces) {
    b.minX = Math.min(b.minX, piece.boite.minX * k);
    b.minY = Math.min(b.minY, piece.boite.minY * k);
    b.maxX = Math.max(b.maxX, piece.boite.maxX * k);
    b.maxY = Math.max(b.maxY, piece.boite.maxY * k);
  }
  const zoom = n('zoom', 1);
  const e = Math.min((L * 0.92) / (b.maxX - b.minX), (H * 0.86) / (b.maxY - b.minY)) * zoom;
  const cx = (b.minX + b.maxX) / 2 + n('cx', 0);
  const cy = (b.minY + b.maxY) / 2 + n('cy', 0);
  const X = (x: number) => L / 2 + (x - cx) * e;
  const Y = (y: number) => H / 2 - (y - cy) * e;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, L, H);
  ctx.fillStyle = '#d9dbe0';
  for (const piece of dessin.pieces) {
    ctx.beginPath();
    for (const r of piece.regions) {
      for (const a of [r.ext, ...r.trous]) {
        a.forEach((pt, i) => (i ? ctx.lineTo(X(pt.x * k), Y(pt.y * k)) : ctx.moveTo(X(pt.x * k), Y(pt.y * k))));
        ctx.closePath();
      }
    }
    ctx.fill('evenodd');
  }
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const tracer = (largeur: number, couleur: (teinte: number) => string) => {
    for (const t of trace.trajets) {
      ctx.strokeStyle = couleur(t.teinte);
      ctx.lineWidth = largeur;
      ctx.beginPath();
      if (t.points.length === 1) {
        ctx.moveTo(X(t.points[0].x), Y(t.points[0].y));
        ctx.lineTo(X(t.points[0].x) + 0.01, Y(t.points[0].y));
      } else {
        t.points.forEach((pt, i) => (i ? ctx.lineTo(X(pt.x), Y(pt.y)) : ctx.moveTo(X(pt.x), Y(pt.y))));
        if (t.ferme) ctx.closePath();
      }
      ctx.stroke();
    }
  };
  tracer(o.diametreMm * e, (t) => (t ? 'rgba(40,140,255,0.45)' : 'rgba(255,40,150,0.45)'));
  tracer(2, (t) => (t ? '#0b4fb0' : '#b00560'));
  if (q.has('points')) {
    ctx.fillStyle = '#111111';
    for (const t of trace.trajets) for (const pt of t.points) ctx.fillRect(X(pt.x) - 2, Y(pt.y) - 2, 4, 4);
  }
}

async function chargerPhoto(moteur: Moteur, url: string): Promise<void> {
  const img = new Image();
  img.src = url;
  await img.decode();
  moteur.definirPhoto(img, img.naturalWidth, img.naturalHeight);
}

async function deposer(nom: string, donnees: unknown): Promise<void> {
  (window as unknown as { __mesures: Record<string, unknown> }).__mesures ??= {};
  (window as unknown as { __mesures: Record<string, unknown> }).__mesures[nom] = donnees;
  try {
    await fetch('/__mesure?nom=' + encodeURIComponent(nom), { method: 'POST', body: JSON.stringify(donnees, null, 1) });
  } catch {
    // hors serveur de développement : les mesures restent dans window.__mesures
  }
}

function compterTriangles(racine: THREE.Object3D): number {
  let total = 0;
  racine.traverse((objet) => {
    const maille = objet as THREE.Mesh;
    if (!maille.isMesh) return;
    const g = maille.geometry;
    total += (g.index ? g.index.count : g.attributes.position.count) / 3;
  });
  return Math.round(total);
}

async function demarrer(): Promise<void> {
  const dessin = await lireDessin();
  const options = lireOptions(dessin);
  const nom = 'neon_' + p('nom', 'essai');

  // --- construction, chronométrée : à froid, puis avec le tracé déjà en mémoire ---
  const t0 = performance.now();
  const enseigne = neon(dessin, options);
  const t1 = performance.now();
  const seconde = neon(dessin, { ...options, couleur: '#3cff96' });
  const t2 = performance.now();
  for (const j of seconde.jetables) j.dispose();
  const mesures: Record<string, unknown> = {
    url: location.search,
    constructionMs: +(t1 - t0).toFixed(1),
    reconstructionMs: +(t2 - t1).toFixed(1),
    triangles: compterTriangles(enseigne.groupe),
    sourcesMur: enseigne.lumieresMur.length,
    recepteurs: enseigne.recepteurs.length,
    profondeurMm: enseigne.profondeurMm,
    boite: enseigne.boite,
    pieces: dessin.pieces.length,
    infos: enseigne.infos,
  };

  if (q.has('plan')) {
    dessinerPlan(dessin, options);
    note.textContent = `${enseigne.infos.tubes} tubes · ${enseigne.infos.longueurTubeMm} mm · construction ${mesures.constructionMs} ms`;
    await deposer(nom, mesures);
    document.body.dataset.pret = '1';
    return;
  }

  const moteur = new Moteur(toile);
  // le banc n'a pas de barre de réglages : l'enseigne est centrée
  Object.assign(moteur.marges, { haut: 0.62, bas: -0.62, cote: 0.8 });
  moteur.definirCouleurMur(hex('mur', 'e9e6df'));
  moteur.definirAmbiance(p('amb', 'jour') === 'jour' ? 'jour' : 'nuit');
  const calque: Calque = { id: 1, nom: dessin.nom, enseigne, placement: { x: 0, y: 0, echelle: n('ech', 1), rotation: 0 }, visible: true };
  const t3 = performance.now();
  moteur.definirCalques([calque]);
  moteur.definirVue(p('vue', 'gauche') as Vue);
  if (q.has('lacet') || q.has('tangage')) {
    moteur.definirVue('face');
    moteur.tourner((n('lacet', 0) * Math.PI) / 180, (n('tangage', 0) * Math.PI) / 180);
  }
  if (q.has('zoom')) moteur.zoomer(n('zoom', 1));
  if (q.has('photo')) await chargerPhoto(moteur, p('photo', ''));

  const ajuster = () => {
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
  };
  ajuster();
  if (moteur.enModePhoto) {
    // position voulue à l'écran (fractions de l'image) → point du mur
    const r = toile.getBoundingClientRect();
    const m = moteur.versMur(n('ex', 0.5) * r.width, n('ey', 0.4) * r.height);
    if (m) {
      calque.placement.x = m.x;
      calque.placement.y = m.y;
    }
    moteur.majPlacements();
  }
  moteur.rendre();
  // la carte graphique travaille en différé : on attend qu'elle ait fini pour chronométrer
  moteur.lirePixel(0.5, 0.5);
  const t4 = performance.now();
  mesures.montageEtPremierRenduMs = +(t4 - t3).toFixed(1);
  const t5 = performance.now();
  for (let i = 0; i < 5; i++) {
    moteur.tourner(0.02, 0);
    moteur.rendre();
  }
  moteur.lirePixel(0.5, 0.5);
  mesures.renduEnRotationMs = +((performance.now() - t5) / 6).toFixed(1);
  moteur.tourner(-0.1, 0);
  moteur.rendre();
  window.addEventListener('resize', () => {
    ajuster();
    moteur.rendre();
  });
  if (q.has('note')) note.textContent = `${enseigne.infos.tubes} tubes · ${enseigne.infos.longueurTubeMm} mm · ${mesures.triangles} triangles · construction ${mesures.constructionMs} ms`;
  await deposer(nom, mesures);
  (window as unknown as { banc: unknown }).banc = { moteur, enseigne, dessin, options };
  document.body.dataset.pret = '1';
}

demarrer().catch((e) => {
  console.error('BANC NEON', e);
  note.textContent = String(e);
  document.body.dataset.pret = 'erreur';
});
