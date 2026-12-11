// ============================================================
// Simulateur d'enseigne — démarrage de l'application
// ============================================================
// Paramètres d'URL (essais et captures reproductibles) :
//   ?texte=…&police=pacifico&graisse=400&couleur=1d1d1b
//   ?fichier=/refs/…(svg|pdf|ai|png|jpg)&lecture=volume|imprime&page=1
//   &modele=lettres|caisson|drapeau|neon &trace=simple &support=forme|aucun &neon=3cb4ff &plaqueneon=0e0e0f &support=bache &potence=centrale|blanche &genre=boitier (lettres en boîtier) &plaque=1 (panneau fin) &pose=entretoises
//   &largeur=9000&hauteur=600 (dimensions du support, en mm)
//   &guide=1 (ouvre le questionnaire de départ ; il s'ouvre seul quand l'adresse n'a aucun paramètre)
//   &eclairage=retro|face|rampe|spots|aplat|relief  (ou &lumiere=1 : éclairage courant du modèle, &partiel=1 &relief=1)
//   &halo=ffe2b8 (couleur de la lumière) &spots=3
//   &cotes=face|141414 (côtés des lettres) &caisson=c8202a (couleur du caisson) &chant=2b2d31 (côtés du caisson) &brillant=1
//   &etape=1..4 &nuit=1 &mur=274263 (couleur du mur neutre) &vue=face|gauche|rasant|dos &lacet=-120&tangage=10 (degrés)
//   &photo=/refs/….jpg &rect=x1,y1,…(fractions) &points=1 (reste en mode alignement)
//   &ex=0.5&ey=0.3&ech=1  (place la première enseigne sur la photo)
//   &texte2=…&ex2=…&ey2=…&mur2=1&rect2=…  (deuxième enseigne ; mur2=1 : sur un autre mur)
import './style.css';
import { type ModeImage } from '../core/import/fichier';
import { Moteur, type Vue } from '../core/scene/Moteur';
import { type Eclairage, Etat, type Modele, type Source } from './etat';
import { installerGestes } from './gestes';
import { Interface } from './interface';
import { installerNotes } from './notes';
import { nomEclairage, produit } from './catalogue';

declare const __VERSION_ESSAI__: string;

const q = new URLSearchParams(location.search);
const toile = document.getElementById('toile') as HTMLCanvasElement;
const cadre = document.getElementById('cadre') as HTMLDivElement;
const scene = document.getElementById('scene') as HTMLDivElement;
const moteur = new Moteur(toile);
const etat = new Etat(moteur);

function ajuster(): void {
  const l = scene.clientWidth;
  const h = scene.clientHeight;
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

// ---------- historique : annuler / rétablir ----------
let minuterieNote = 0;
/** Note l'état dans l'historique une fois le réglage posé (pas à chaque image d'un geste) */
function noterBientot(): void {
  window.clearTimeout(minuterieNote);
  minuterieNote = window.setTimeout(() => {
    if (gestes.enCours()) return;
    const avant = `${etat.peutAnnuler}${etat.peutRetablir}`;
    etat.noter();
    if (avant !== `${etat.peutAnnuler}${etat.peutRetablir}`) ui.majHistorique();
  }, 420);
}

const gestes = installerGestes(
  {
    moteur,
    calques: () => etat.entrees.map((e) => e.calque),
    selection: () => etat.selection,
    selectionner: (id) => {
      etat.selectionner(id);
      ui.dessiner();
    },
    rendre,
    finGeste: () => {
      etat.noter();
      ui.majVue();
    },
    peinture: () => ui.majVue(),
  },
  document.getElementById('poignees') as unknown as SVGSVGElement
);

function rendre(): void {
  moteur.rendre();
  gestes.redessiner();
  noterBientot();
}

async function chargerPhoto(source: Blob | string): Promise<void> {
  const url = typeof source === 'string' ? source : URL.createObjectURL(source);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    gestes.aligner(false);
    gestes.effacement(false);
    etat.memoriserNeutre();
    etat.oublierPhoto();
    moteur.definirPhoto(img, img.naturalWidth, img.naturalHeight);
  } finally {
    if (typeof source !== 'string') URL.revokeObjectURL(url);
  }
  ajuster();
  moteur.majPlacements();
  rendre();
}

async function telecharger(): Promise<void> {
  const blob = await moteur.exporterPng();
  gestes.redessiner();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'maquette-enseigne.png';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

function annuler(): void {
  window.clearTimeout(minuterieNote);
  gestes.aligner(false);
  const efface = gestes.effacementActif();
  if (!etat.annuler()) ui.toast('Il n’y a plus rien à annuler.');
  // on reste en retouche si on y était (annuler un effacement, puis recommencer)
  if (efface) gestes.effacement(true);
  ui.dessiner();
}

function retablir(): void {
  window.clearTimeout(minuterieNote);
  gestes.aligner(false);
  if (!etat.retablir()) ui.toast('Il n’y a rien à rétablir.');
  ui.dessiner();
}

const ui = new Interface(etat, gestes, {
  rendre,
  ajuster,
  chargerPhoto,
  retirerPhoto: () => {
    gestes.effacement(false);
    etat.quitterPhoto();
    ajuster();
    moteur.majPlacements();
    rendre();
  },
  reprendrePhoto: () => {
    if (!etat.reprendrePhoto()) return false;
    ajuster();
    moteur.majPlacements();
    rendre();
    return true;
  },
  telecharger,
  image: () => moteur.exporterPng(1600),
  annuler,
  retablir,
});
etat.surImage = rendre;
etat.surPanneau = () => ui.dessiner();
etat.surPhoto = ajuster;

// Ctrl + Z / Ctrl + Y (ou Ctrl + Maj + Z). Dans un champ de saisie, c'est la saisie qui s'annule.
window.addEventListener('keydown', (ev) => {
  if (!(ev.ctrlKey || ev.metaKey) || ev.altKey) return;
  const touche = ev.key.toLowerCase();
  if (touche !== 'z' && touche !== 'y') return;
  const cible = ev.target as HTMLElement | null;
  const saisie = cible && (cible.tagName === 'TEXTAREA' || (cible.tagName === 'INPUT' && ['text', 'search', 'number'].includes((cible as HTMLInputElement).type)));
  if (saisie) return;
  ev.preventDefault();
  if (touche === 'y' || ev.shiftKey) retablir();
  else annuler();
});

const fractions = (cle: string) => q.get(cle)!.split(',').map(Number);

async function demarrer(): Promise<void> {
  await etat.chargerPolices();
  // le constructeur de l'interface a besoin des polices : on rejoue ses @font-face
  const style = document.createElement('style');
  style.textContent = etat.polices.flatMap((p) => p.fichiers.map((f) => `@font-face{font-family:'sim-${p.id}';font-weight:${f.graisse};src:url('/polices/${f.fichier}') format('woff');font-display:swap}`)).join('\n');
  document.head.appendChild(style);
  ajuster();

  let source: Source = {
    type: 'texte',
    texte: q.get('texte') ?? 'Votre enseigne',
    police: q.get('police') ?? 'pacifico',
    graisse: Number(q.get('graisse') ?? 400),
    couleur: '#' + (q.get('couleur') ?? '1d1d1b').replace('#', ''),
  };
  const fichier = q.get('fichier');
  if (fichier) {
    const r = await fetch(fichier);
    const blob = await r.blob();
    const nom = fichier.split('/').pop() ?? 'logo';
    source = { type: 'fichier', nom, blob, mode: (q.get('lecture') as ModeImage) ?? 'volume', estImage: /\.(png|jpe?g|webp)$/i.test(nom), page: Number(q.get('page') ?? 1) };
  }
  const e = await etat.ajouter(source, (q.get('modele') as Modele) ?? undefined);
  ui.onglet = source.type === 'texte' ? 'texte' : 'fichier';
  if (q.get('pose') === 'entretoises') e.lettres.fixation = e.caisson.pose = 'entretoises';
  if (q.get('pose') === 'lisses' || q.get('pose') === 'entretoisesSurLisses' || q.get('pose') === 'tiges') e.lettres.fixation = q.get('pose') as 'lisses';
  if (q.get('genre') === 'boitier') e.lettres.genre = 'boitier';
  if (q.has('plaque')) e.caisson.panneau = true;
  if (q.has('largeur')) e.caisson.largeurMm = e.drapeau.caisson.largeurMm = Number(q.get('largeur'));
  if (q.has('hauteur')) e.caisson.hauteurMm = e.drapeau.caisson.hauteurMm = Number(q.get('hauteur'));
  if (q.get('potence') === 'monopotence' || q.get('potence') === 'centrale') e.drapeau.potence = 'monopotence';
  if (q.get('support') === 'bache') etat.choisirSupportDrapeau(e, 'bache');
  if (q.get('support') === 'forme' || q.get('support') === 'aucun') e.neon.support = q.get('support') as 'forme' | 'aucun';
  if (q.get('trace') === 'simple') e.neon.trace = 'simple';
  if (q.get('pose') === 'filins') e.neon.filins = true;
  if (q.has('reliefs')) {
    e.caisson.reliefs = e.drapeau.caisson.reliefs = q.get('reliefs') === 'tout' ? e.dessin.pieces.map((p) => p.rang) : q.get('reliefs')!.split(',').map(Number);
  }
  if (q.has('neon')) e.neon.couleur = '#' + q.get('neon');
  if (q.has('plaqueneon')) e.neon.couleurPlaque = '#' + q.get('plaqueneon');
  if (q.get('potence') === 'blanche') e.drapeau.couleurPotence = '#f4f4f2';
  if (q.has('halo')) {
    e.lettres.couleurHalo = e.caisson.couleurLumiere = e.appoint.couleurLumiere = '#' + q.get('halo');
  }
  if (q.has('spots')) e.appoint.nbSpots = Number(q.get('spots'));
  if (q.has('cotes')) e.lettres.tranche = q.get('cotes') === 'face' ? 'face' : '#' + q.get('cotes');
  if (q.has('caisson')) e.caisson.couleur = e.drapeau.caisson.couleur = '#' + q.get('caisson');
  if (q.has('chant')) e.caisson.couleurChant = '#' + q.get('chant');
  if (q.has('brillant')) e.lettres.finition = e.caisson.finition = 'brillant';
  let eclairage = q.get('eclairage') as Eclairage | null;
  if (!eclairage && q.has('lumiere')) eclairage = e.modele === 'caisson' ? (q.has('partiel') ? (q.has('relief') ? 'relief' : 'aplat') : 'face') : 'retro';
  if (eclairage === 'faceRetro') eclairage = 'face'; // option retirée du catalogue le 17/11/2026 (moins de 1 % des commandes)
  if (eclairage) e.eclairages[e.modele] = eclairage;
  etat.refaire(e);
  if (q.has('mur')) etat.definirCouleurMur('#' + q.get('mur'));
  if (q.has('nuit')) moteur.definirAmbiance('nuit');
  if (q.has('vue')) moteur.definirVue(q.get('vue') as Vue);
  if (q.has('lacet') || q.has('tangage')) {
    moteur.orbite.lacet = (Number(q.get('lacet') ?? 0) * Math.PI) / 180;
    moteur.orbite.tangage = (Number(q.get('tangage') ?? 0) * Math.PI) / 180;
    moteur.tourner(0, 0);
  }
  if (q.has('etape')) etat.etape = Math.max(0, Math.min(3, Number(q.get('etape')) - 1));
  if (q.has('photo')) {
    await chargerPhoto(q.get('photo')!);
    const r = toile.getBoundingClientRect();
    const placer = (entree: typeof e, ex: number, ey: number, ech: number | null) => {
      const p = entree.calque.placement;
      if (ech !== null) p.echelle = ech;
      const m = moteur.versMur(ex * r.width, ey * r.height);
      if (m) {
        p.x = m.x;
        p.y = m.y;
      }
      moteur.majPlacements();
    };
    placer(e, Number(q.get('ex') ?? 0.5), Number(q.get('ey') ?? 0.3), q.has('ech') ? Number(q.get('ech')) : null);
    if (q.has('rect')) {
      const v = fractions('rect');
      gestes.poserPoints([0, 1, 2, 3].map((i) => ({ x: v[i * 2] * r.width, y: v[i * 2 + 1] * r.height })));
      if (!q.has('points')) gestes.aligner(false);
    }
    if (q.has('texte2')) {
      const e2 = await etat.ajouter({ type: 'texte', texte: q.get('texte2')!, police: 'montserrat', graisse: 700, couleur: '#1d1d1b' });
      if (q.has('mur2')) etat.changerDeMur(e2, null);
      placer(e2, Number(q.get('ex2') ?? 0.5), Number(q.get('ey2') ?? 0.6), q.has('ech2') ? Number(q.get('ech2')) : null);
      if (q.has('rect2')) {
        const v = fractions('rect2');
        gestes.poserPoints([0, 1, 2, 3].map((i) => ({ x: v[i * 2] * r.width, y: v[i * 2 + 1] * r.height })));
        gestes.aligner(false);
      }
    }
  } else if (q.has('texte2')) {
    await etat.ajouter({ type: 'texte', texte: q.get('texte2')!, police: 'montserrat', graisse: 700, couleur: '#1d1d1b' });
  }
  ui.dessiner();
  rendre();
  window.clearTimeout(minuterieNote);
  etat.noter();
  ui.majVue();
  window.addEventListener('resize', () => {
    ajuster();
    rendre();
  });
  (window as unknown as { simulateur: unknown }).simulateur = { moteur, etat, ui, gestes, rendre };
  // notes des testeurs : clic droit n'importe où (voir notes.ts)
  const VUES: Record<Vue, string> = { face: 'de face', gauche: 'de biais gauche', droite: 'de biais droite', plongee: 'en plongée', contre: 'en contre-plongée', rasant: 'rasante', dos: 'de dos' };
  const decor = () => (moteur.aspectPhoto !== null ? 'rendu photo' : 'mur neutre');
  installerNotes({
    decrireScene: (x, y) => {
      let sous = '';
      for (const en of [...etat.entrees].reverse()) {
        if (!en.calque.visible) continue;
        const mur = moteur.murDe(en.calque);
        const p = moteur.versMur(x, y, mur);
        const b = moteur.empriseCalque(en.calque);
        if (p && p.x >= b.minX && p.x <= b.maxX && p.y >= b.minY && p.y <= b.maxY) {
          sous = `enseigne « ${en.calque.nom} » (${produit(en.modele).nom.toLowerCase()}, ${nomEclairage(en.modele, etat.eclairage(en)).toLowerCase()})`;
          break;
        }
      }
      const vue = moteur.vueLibre ? 'vue tournée à la main' : `vue ${VUES[moteur.vue] ?? moteur.vue}`;
      return `Scène 3D (${decor()}, ${moteur.ambiance === 'nuit' ? 'nuit' : 'jour'}, ${vue}) › ${sous || (moteur.aspectPhoto !== null ? 'la photo, hors enseigne' : 'le mur, hors enseigne')}`;
    },
    imageScene: () => {
      moteur.rendre();
      return toile.toDataURL('image/png');
    },
    contexte: () => {
      const en = etat.courante;
      return {
        version: __VERSION_ESSAI__ || 'travail',
        etape: etat.etape + 1,
        enseigne: en ? en.calque.nom : null,
        modele: en ? produit(en.modele).nom : null,
        eclairage: en ? nomEclairage(en.modele, etat.eclairage(en)) : null,
        enseignes: etat.entrees.length,
        decor: decor(),
        ambiance: moteur.ambiance,
        vue: moteur.vueLibre ? 'libre' : moteur.vue,
        ecran: `${window.innerWidth}×${window.innerHeight}`,
        navigateur: navigator.userAgent,
      };
    },
  });
  document.body.dataset.pret = '1';
  // une arrivée « à vide » commence par le questionnaire (on peut le passer)
  if (!location.search || q.get('guide') === '1') ui.ouvrirGuide();
}

// Version figée (celle que teste Jordan) : elle ne se recharge JAMAIS toute seule. Quand une
// version plus récente a été publiée, un bandeau le dit ; c'est lui qui choisit de recharger.
if (__VERSION_ESSAI__) {
  const surveiller = async () => {
    try {
      const publiee = (await (await fetch('/version.txt', { cache: 'no-store' })).text()).trim();
      if (!publiee || publiee === __VERSION_ESSAI__ || document.getElementById('nouvelle-version')) return;
      const bandeau = document.createElement('div');
      bandeau.id = 'nouvelle-version';
      const texte = document.createElement('span');
      texte.textContent = `Une version plus récente est prête (${publiee}). Rechargez quand vous voulez : ce que vous avez réglé ici sera perdu.`;
      const bouton = document.createElement('button');
      bouton.type = 'button';
      bouton.textContent = 'Recharger';
      bouton.onclick = () => location.reload();
      bandeau.append(texte, bouton);
      document.body.appendChild(bandeau);
    } catch {
      // serveur arrêté : rien à signaler
    }
  };
  window.setInterval(surveiller, 20000);
}

demarrer().catch((err) => {
  console.error('SIMULATEUR', err);
  document.body.dataset.pret = 'erreur';
  ui.toast(err instanceof Error ? err.message : 'Le simulateur n’a pas pu démarrer.');
});
