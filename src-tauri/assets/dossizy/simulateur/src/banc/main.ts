// ============================================================
// Banc de prototype — piloté par l'URL (captures reproductibles)
// ============================================================
// ?scene=lettres|logo|caisson|multi|nuancier
// &amb=jour|soir|nuit  &vue=face|gauche|droite|plongee|contre|rasant  &mur=e9e6df
// &texte=…&police=pacifico&graisse=400&couleur=…&h=300&ep=19&fix=aplat|entretoises&ecl=aucun|retro&halo=ffffff&int=1
// &mode=nonLumineux|aplat|relief&saillie=10
// &photo=/refs/…jpg &lacet=0&tangage=0&roulis=0&ech=1&px=0&py=0
// &mesure=couleurs|taille|mur|photo   &ui=1
import type { Dessin } from '../core/dessin';
import { CAISSON_DEFAUT, type OptionsCaisson, caisson as caissonAjoure } from '../core/produits/caisson';
import { LETTRES_DEFAUT, type OptionsLettres, lettresRelief } from '../core/produits/lettresRelief';
import { type Ambiance, type Calque, Moteur, QUALITE_MOBILE, QUALITE_ORDINATEUR, type Vue } from '../core/scene/Moteur';
import { installerGestes } from '../app/gestes';
import { dessinCaisson, dessinNuancier, dessinSvg, dessinTexte } from './scenes';

const q = new URLSearchParams(location.search);
const p = (cle: string, defaut: string) => q.get(cle) ?? defaut;
const n = (cle: string, defaut: number) => (q.has(cle) ? Number(q.get(cle)) : defaut);
const hex = (cle: string, defaut: string) => '#' + p(cle, defaut).replace('#', '');

const toile = document.getElementById('toile') as HTMLCanvasElement;
const cadre = document.getElementById('cadre') as HTMLDivElement;
const zone = document.getElementById('scene') as HTMLDivElement;
const moteur = new Moteur(toile, p('qualite', 'ordinateur') === 'mobile' ? QUALITE_MOBILE : QUALITE_ORDINATEUR);

export interface Etat {
  calques: Calque[];
  selection: number;
  /** de quoi reconstruire chaque calque quand un réglage change */
  recettes: Map<number, { dessin: Dessin; produit: 'lettres' | 'caisson'; lettres: OptionsLettres; caisson: OptionsCaisson }>;
}
const etat: Etat = { calques: [], selection: 0, recettes: new Map() };
let prochainId = 1;

function ajouterCalque(nom: string, dessin: Dessin, produit: 'lettres' | 'caisson', lettres: Partial<OptionsLettres>, caisson: Partial<OptionsCaisson>, x = 0, y = 0): Calque {
  const recette = { dessin, produit, lettres: { ...LETTRES_DEFAUT, ...lettres }, caisson: { ...CAISSON_DEFAUT, ...caisson } };
  const enseigne = produit === 'lettres' ? lettresRelief(dessin, recette.lettres) : caissonAjoure(dessin, recette.caisson);
  const calque: Calque = { id: prochainId++, nom, enseigne, placement: { x, y, echelle: 1, rotation: 0 }, visible: true };
  etat.recettes.set(calque.id, recette);
  etat.calques.push(calque);
  return calque;
}

/** Reconstruit l'enseigne d'un calque après un changement de réglage. */
export function reconstruire(calque: Calque): void {
  const r = etat.recettes.get(calque.id);
  if (!r) return;
  const ancienne = calque.enseigne;
  calque.enseigne = r.produit === 'lettres' ? lettresRelief(r.dessin, r.lettres) : caissonAjoure(r.dessin, r.caisson);
  moteur.definirCalques(etat.calques);
  for (const j of ancienne.jetables) j.dispose();
}

function optionsLettres(): Partial<OptionsLettres> {
  return {
    hauteurMm: n('h', 300),
    epaisseurMm: n('ep', 19),
    fixation: p('fix', 'aplat') as OptionsLettres['fixation'],
    eclairage: p('ecl', 'aucun') as OptionsLettres['eclairage'],
    couleurHalo: hex('halo', 'ffffff'),
    intensite: n('int', 1),
    tranche: q.has('tranche') ? hex('tranche', 'ffffff') : 'face',
  };
}

async function construire(): Promise<void> {
  const scene = p('scene', 'lettres');
  if (scene === 'lettres' || scene === 'multi') {
    const d = await dessinTexte(p('texte', 'Boulangerie'), p('police', 'pacifico'), n('graisse', 400), hex('couleur', '1d1d1b'));
    ajouterCalque(d.nom, d, 'lettres', optionsLettres(), {}, 0, scene === 'multi' ? 520 : 0);
  }
  if (scene === 'logo') {
    const d = await dessinSvg(p('fichier', '/refs/gd/lettres.svg'));
    ajouterCalque(d.nom, d, 'lettres', { ...optionsLettres(), tranche: q.has('tranche') ? hex('tranche', 'ffffff') : '#f3f2ee' }, {});
  }
  if (scene === 'caisson' || scene === 'multi') {
    const { dessin, zones } = await dessinCaisson();
    ajouterCalque(dessin.nom, dessin, 'caisson', {}, {
      hauteurMm: n('hc', 600),
      mode: p('mode', 'aplat') as OptionsCaisson['mode'],
      saillieMm: n('saillie', 10),
      intensite: n('int', 1),
      zones,
    }, 0, scene === 'multi' ? -330 : 0);
  }
  if (scene === 'logocaisson') {
    const d = await dessinSvg(p('fichier', '/refs/gd/lettres.svg'));
    const zones = q.has('zones') ? p('zones', '').split(',').map(Number) : [1, 2];
    ajouterCalque(d.nom, d, 'caisson', {}, { hauteurMm: n('hc', 600), mode: p('mode', 'aplat') as OptionsCaisson['mode'], saillieMm: n('saillie', 10), intensite: n('int', 1), zones });
  }
  if (scene === 'nuancier') {
    const d = dessinNuancier(COULEURS_TEST);
    ajouterCalque('nuancier', d, 'lettres', { hauteurMm: n('h', 100), tranche: 'face' }, {});
  }
  for (const c of etat.calques) {
    c.placement.echelle = n('ech', 1);
    c.placement.x += n('px', 0);
    c.placement.y += n('py', 0);
  }
}

const COULEURS_TEST = ['#d92226', '#34363a', '#1f4fa3', '#f2c200', '#2e9e5b', '#ffffff', '#7a3fb0', '#e8732a'];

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

export function rendre(): void {
  moteur.rendre();
  document.dispatchEvent(new CustomEvent('banc:apres-rendu'));
}

async function chargerPhoto(url: string): Promise<void> {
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
    // hors serveur de développement : les mesures restent consultables dans window.__mesures
  }
}

const rvb = (h: string): [number, number, number] => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

/** Centre de la i-ième pastille du nuancier, à l'écran (fractions) */
function centrePastille(calque: Calque, i: number): [number, number] {
  const r = etat.recettes.get(calque.id)!;
  const k = r.lettres.hauteurMm / r.dessin.hauteurRef;
  const b = r.dessin.pieces[i].boite;
  const e = moteur.versEcran(((b.minX + b.maxX) / 2) * k, ((b.minY + b.maxY) / 2) * k, r.lettres.epaisseurMm);
  const rect = toile.getBoundingClientRect();
  return [e.x / rect.width, e.y / rect.height];
}

async function mesurer(quoi: string): Promise<void> {
  if (quoi === 'couleurs') {
    // critère fixé AVANT mesure : écart ≤ 6/255 par canal, de jour, face vue de face
    const calque = etat.calques[0];
    const lignes = COULEURS_TEST.map((c, i) => {
      const lu = moteur.lirePixel(...centrePastille(calque, i));
      const attendu = rvb(c);
      const ecart = Math.max(...lu.map((v, k) => Math.abs(v - attendu[k])));
      return { couleur: c, attendu, lu, ecart };
    });
    await deposer('couleurs', { critere: 'écart ≤ 6/255 par canal', ecartMax: Math.max(...lignes.map((l) => l.ecart)), lignes });
  }
  if (quoi === 'taille') {
    // critère : même couleur de face à 100 mm et à 1 000 mm de haut (écart ≤ 2/255)
    const calque = etat.calques[0];
    const r = etat.recettes.get(calque.id)!;
    const lus: Record<string, [number, number, number][]> = {};
    for (const h of [100, 1000]) {
      r.lettres.hauteurMm = h;
      reconstruire(calque);
      lus[h] = COULEURS_TEST.map((_, i) => moteur.lirePixel(...centrePastille(calque, i)));
    }
    const ecartMax = Math.max(...lus[100].map((a, i) => Math.max(...a.map((v, k) => Math.abs(v - lus[1000][i][k])))));
    await deposer('taille', { critere: 'écart ≤ 2/255 entre 100 mm et 1 000 mm', ecartMax, lus });
  }
  if (quoi === 'mur') {
    // critère : mur blanc + rétroéclairage, de soir : moins de 1 % de pixels saturés,
    // et le halo se voit (mur nettement plus clair près des lettres qu'au loin)
    const im = moteur.lireImage();
    let satures = 0;
    const total = im.largeur * im.hauteur;
    for (let i = 0; i < total; i++) if (im.pixels[i * 4] >= 250 && im.pixels[i * 4 + 1] >= 250 && im.pixels[i * 4 + 2] >= 250) satures++;
    // luminosités du mur : médiane (mur au loin) et 99,5e centile (halo)
    const histo = new Uint32Array(256);
    for (let i = 0; i < total; i++) histo[Math.round(0.2126 * im.pixels[i * 4] + 0.7152 * im.pixels[i * 4 + 1] + 0.0722 * im.pixels[i * 4 + 2])]++;
    const centile = (q: number) => {
      let cumul = 0;
      for (let v = 0; v < 256; v++) {
        cumul += histo[v];
        if (cumul >= total * q) return v;
      }
      return 255;
    };
    await deposer('mur', { critere: '< 1 % de pixels saturés ; halo au moins 2 fois plus clair que le mur au loin', pourcentSature: +((100 * satures) / total).toFixed(3), murAuLoin: centile(0.5), halo: centile(0.995) });
  }
  if (quoi === 'photo') {
    // critère : de jour, sans enseigne, la photo ressort inchangée (écart ≤ 2/255)
    const l = toile.width;
    const h = toile.height;
    const c2 = document.createElement('canvas');
    c2.width = l;
    c2.height = h;
    const ctx = c2.getContext('2d')!;
    const degrade = ctx.createLinearGradient(0, 0, l, 0);
    degrade.addColorStop(0, '#000000');
    degrade.addColorStop(1, '#ffffff');
    ctx.fillStyle = degrade;
    ctx.fillRect(0, 0, l, h);
    ['#ff0000', '#00ff00', '#0000ff', '#ffff00', '#00ffff', '#ff00ff', '#ffffff', '#000000', '#808080', '#f2c200', '#1f4fa3', '#e8d8c0'].forEach((c, i, t) => {
      ctx.fillStyle = c;
      ctx.fillRect((i * l) / t.length, h * 0.35, l / t.length, h * 0.3);
    });
    for (const c of etat.calques) c.visible = false;
    moteur.majPlacements();
    moteur.definirPhoto(c2, l, h);
    ajuster();
    const im = moteur.lireImage();
    const src = ctx.getImageData(0, 0, l, h).data;
    let max = 0;
    let somme = 0;
    let nb = 0;
    if (im.largeur === l && im.hauteur === h) {
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < l; x++) {
          const a = (y * l + x) * 4;
          const b = ((h - 1 - y) * l + x) * 4;
          for (let k = 0; k < 3; k++) {
            const d = Math.abs(src[a + k] - im.pixels[b + k]);
            if (d > max) max = d;
            somme += d;
            nb++;
          }
        }
      }
    }
    await deposer('photo', { critere: 'écart ≤ 2/255', taille: [l, h], tailleLue: [im.largeur, im.hauteur], ecartMax: max, ecartMoyen: +(somme / Math.max(1, nb)).toFixed(3) });
  }
}

async function demarrer(): Promise<void> {
  // le banc n a pas de barre de reglages : l enseigne est centree
  Object.assign(moteur.marges, { haut: 0.62, bas: -0.62, cote: 0.8 });
  moteur.definirCouleurMur(hex('mur', 'e9e6df'));
  moteur.definirAmbiance(p('amb', 'jour') === 'jour' ? 'jour' : 'nuit');
  await construire();
  moteur.definirCalques(etat.calques);
  // ⚠ l angle se regle par definirVue (rotation libre) : affecter le champ `vue` ne tourne plus rien,
  // et une mesure « de face » etait alors prise de trois quarts (ecart de couleurs fausse le 10/11/2026)
  moteur.definirVue(p('vue', 'gauche') as Vue);
  etat.selection = q.has('ui') || q.has('poignees') ? (etat.calques[0]?.id ?? 0) : 0;
  if (q.has('photo')) await chargerPhoto(p('photo', ''));
  ajuster();
  if (moteur.enModePhoto) {
    const rad = Math.PI / 180;
    const premier = etat.calques[0]?.placement;
    if (premier && q.has('ex')) {
      // position voulue a l ecran (fractions de l image) -> point du mur
      const r = toile.getBoundingClientRect();
      const m = moteur.versMur(n('ex', 0.5) * r.width, n('ey', 0.5) * r.height);
      if (m) {
        premier.x = m.x;
        premier.y = m.y;
        moteur.majPlacements();
      }
    }
    moteur.orienter(n('lacet', 0) * rad, n('tangage', 0) * rad, n('roulis', 0) * rad, premier ? { x: premier.x, y: premier.y } : undefined);
    if (q.has('rect')) {
      // 4 points d'un rectangle de la façade, en fractions de l'image : hg, hd, bd, bg
      const v = p('rect', '').split(',').map(Number);
      const r = toile.getBoundingClientRect();
      const pts = [0, 1, 2, 3].map((i) => ({ x: v[i * 2] * r.width, y: v[i * 2 + 1] * r.height }));
      const ok = moteur.orienterDepuisRectangle(pts, premier ? { x: premier.x, y: premier.y } : undefined);
      document.body.dataset.rect = String(ok);
    }
    moteur.majPlacements();
  }
  if (q.has('grille')) moteur.afficherGrille(true);
  const gestes = installerGestes({ moteur, calques: () => etat.calques, selection: () => etat.selection, selectionner: (id) => { etat.selection = id; }, rendre }, document.getElementById('poignees') as unknown as SVGSVGElement);
  document.addEventListener('banc:apres-rendu', () => gestes.redessiner());
  window.addEventListener('resize', () => {
    ajuster();
    rendre();
  });
  rendre();
  if (q.has('mesure')) await mesurer(p('mesure', ''));
  rendre();
  (window as unknown as { banc: unknown }).banc = { moteur, etat, rendre, mesurer };
  document.body.dataset.pret = '1';
}

demarrer().catch((e) => {
  console.error('BANC', e);
  document.body.dataset.pret = 'erreur';
});
