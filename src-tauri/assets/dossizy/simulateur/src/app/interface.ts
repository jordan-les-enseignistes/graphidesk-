// ============================================================
// Interface du simulateur — pensée pour un client qui ne connaît pas le métier
// ============================================================
// À gauche : le panneau guidé, quatre étapes (Votre enseigne, Modèle, Lumière,
// Finitions). Sous l'image : tout ce qui règle la VUE (mur neutre ou photo,
// jour ou nuit, angle, zoom). Chaque réglage agit tout de suite sur l'image.
import type { Dessin, Piece } from '../core/dessin';
import { FORMATS_ACCEPTES } from '../core/import/fichier';
import { fondDuDessin } from '../core/produits/caisson';
import { PVC_BLANC, TRANCHES_BOITIER } from '../core/produits/lettresRelief';
import type { Vue } from '../core/scene/Moteur';
import { chercherRal, cmjnVersHex, hexVersCmjn, lireHex, ralDe, referenceDe, retenirReference } from './couleurs';
import { type Base, PRODUITS, type Proposition, type Question, estProposition, produit, questionnaire } from './catalogue';
import { type Eclairage, type Entree, type Etat, type Modele, RACINE_POLICES, type Source, caissonDe, typeDeFichier } from './etat';
import { BACHE } from '../core/produits/drapeau';
import { EPAISSEURS_PLAQUE, TEINTES_NEON } from '../core/produits/neon';
import type { Gestes } from './gestes';
import { PHOTOS_MODELE, type Photo, SUR_MESURE, ficheEclairage, photoUrl, photosDe } from './fiches';

declare const __VERSION_ESSAI__: string;

type Enfant = Node | string | number | null | undefined | false;

export function h(nom: string, props: Record<string, unknown> | null = null, ...enfants: (Enfant | Enfant[])[]): HTMLElement {
  const e = document.createElement(nom);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === false || v === null || v === undefined) continue;
      if (k === 'class') e.className = String(v);
      else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
      else if (k === 'style' || k.startsWith('data-') || k.startsWith('aria-') || k === 'for' || k === 'role') e.setAttribute(k, String(v));
      else (e as unknown as Record<string, unknown>)[k] = v;
    }
  }
  for (const c of enfants.flat()) if (c !== null && c !== undefined && c !== false) e.append(c instanceof Node ? c : String(c));
  return e;
}

const NS = 'http://www.w3.org/2000/svg';
function svg(nom: string, attrs: Record<string, string>, ...enfants: Element[]): SVGElement {
  const e = document.createElementNS(NS, nom);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  for (const c of enfants) e.appendChild(c);
  return e;
}

const ETAPES = ['Votre enseigne', 'Modèle', 'Lumière', 'Finitions'];

const FAMILLES: [string, string[]][] = [
  ['Simples', ['Bâton']],
  ['Arrondies', ['Bâton arrondi']],
  ['Grasses', ['Condensé / impact']],
  ['Classiques', ['Serif', 'Égyptienne']],
  ['Manuscrites', ['Script']],
  ['Rétro', ['Rétro / display', 'Néon', 'Pochoir']],
];

type Teinte = { c: string; nom: string };
const COULEURS_LETTRES: Teinte[] = [
  { c: '#1d1d1b', nom: 'Noir' },
  { c: '#ffffff', nom: 'Blanc' },
  { c: '#c9a24a', nom: 'Doré' },
  { c: '#c8202a', nom: 'Rouge' },
  { c: '#1f4fa3', nom: 'Bleu' },
  { c: '#2e7d4f', nom: 'Vert' },
];
const COULEURS_CAISSON: Teinte[] = [
  { c: '#f2f1ec', nom: 'Blanc' },
  { c: '#141414', nom: 'Noir' },
  { c: '#2b2d31', nom: 'Anthracite' },
  { c: '#9a9da1', nom: 'Gris aluminium' },
  { c: '#c8202a', nom: 'Rouge' },
  { c: '#1f4fa3', nom: 'Bleu' },
];
const COULEURS_LUMIERE: Teinte[] = [
  { c: '#ffffff', nom: 'Blanc' },
  { c: '#fff1dc', nom: 'Blanc chaud' },
  { c: '#dfeaff', nom: 'Blanc froid' },
  { c: '#ff4a3d', nom: 'Rouge' },
  { c: '#3d8bff', nom: 'Bleu' },
  { c: '#49e08a', nom: 'Vert' },
];
const COULEURS_NEON: Teinte[] = TEINTES_NEON.map((t) => ({ c: t.couleur, nom: t.nom }));
const COULEURS_PLAQUE_NEON: Teinte[] = [
  { c: '#0e0e0f', nom: 'Noir' },
  { c: '#f4f4f2', nom: 'Blanc' },
];
const COULEURS_MUR: Teinte[] = [
  { c: '#e9e6df', nom: 'Clair' },
  { c: '#a7a9ac', nom: 'Gris' },
  { c: '#4a4d52', nom: 'Anthracite' },
  { c: '#8a5140', nom: 'Brique' },
  { c: '#274263', nom: 'Bleu nuit' },
];
const COULEURS_MATERIEL: Teinte[] = [
  { c: '#2f3338', nom: 'Anthracite' },
  { c: '#0e0e0f', nom: 'Noir' },
  { c: '#f1f0ec', nom: 'Blanc' },
  { c: '#9a9da1', nom: 'Gris aluminium' },
];
const COULEURS_COTES: Teinte[] = [
  { c: '#141414', nom: 'Noir' },
  { c: '#2b2d31', nom: 'Anthracite' },
  { c: '#f2f1ec', nom: 'Blanc' },
  { c: '#9a9da1', nom: 'Gris aluminium' },
];

export interface Actions {
  rendre(): void;
  ajuster(): void;
  chargerPhoto(source: Blob | string): Promise<void>;
  retirerPhoto(): void;
  /** revient sur la photo gardée pendant le passage par le mur neutre ; faux s'il n'y en a pas */
  reprendrePhoto(): boolean;
  telecharger(): Promise<void>;
  image(): Promise<Blob>;
  annuler(): void;
  retablir(): void;
}

export class Interface {
  private panneau = document.getElementById('panneau') as HTMLElement;
  private barre = document.getElementById('barre') as HTMLElement;
  private aide = document.getElementById('aide') as HTMLElement;
  private couche = document.getElementById('couche') as HTMLElement;
  private histo = document.getElementById('historique') as HTMLElement;
  onglet: 'texte' | 'fichier' = 'texte';
  private famille = 'Manuscrites';
  private familleDe = '';
  private memeCouleur = true;
  private minuterie = 0;
  private minuterieToast = 0;
  /** le nuancier « Autre couleur » ouvert, s'il y en a un */
  private selecteur: { cle: string; onglet: 'ral' | 'hex' | 'cmjn' } | null = null;
  private selecteurVu = '';
  private vignettes = new WeakMap<Blob, Promise<{ numero: number; vignette: HTMLCanvasElement }[]>>();

  constructor(
    private etat: Etat,
    private gestes: Gestes,
    private actions: Actions
  ) {
    const style = document.createElement('style');
    style.textContent = etat.polices
      .flatMap((p) => p.fichiers.map((f) => `@font-face{font-family:'sim-${p.id}';font-weight:${f.graisse};src:url('${RACINE_POLICES}${f.fichier}') format('woff');font-display:swap}`))
      .join('\n');
    document.head.appendChild(style);
    this.installerDepot();
  }

  // ---------- glisser-déposer ----------

  /**
   * Un fichier se dépose N'IMPORTE OÙ sur la page. Sans ces écouteurs, le
   * navigateur ouvre le fichier dans un onglet (défaut constaté le 12/11/2026 :
   * seule l'image acceptait le dépôt, pas la zone « Choisir mon logo »).
   */
  private installerDepot(): void {
    let compteur = 0;
    const aDesFichiers = (ev: DragEvent) => [...(ev.dataTransfer?.types ?? [])].includes('Files');
    window.addEventListener('dragenter', (ev) => {
      if (!aDesFichiers(ev)) return;
      compteur++;
      document.body.classList.add('glisse');
    });
    window.addEventListener('dragleave', () => {
      compteur = Math.max(0, compteur - 1);
      if (compteur === 0) document.body.classList.remove('glisse');
    });
    window.addEventListener('dragover', (ev) => {
      if (!aDesFichiers(ev)) return;
      ev.preventDefault();
      if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'copy';
    });
    window.addEventListener('drop', (ev) => {
      if (!aDesFichiers(ev)) return;
      ev.preventDefault();
      compteur = 0;
      document.body.classList.remove('glisse');
      const f = ev.dataTransfer?.files?.[0];
      if (!f) return;
      const surImage = !!(ev.target as Element | null)?.closest?.('#scene');
      const type = typeDeFichier(f.name, f.type);
      // une image lâchée sur l'image peut être le logo… ou la photo de la façade : on demande
      if (surImage && type === 'image') {
        this.choix('Cette image, c’est…', null, [
          { libelle: 'Mon logo', principal: true, action: () => void this.deposer(f) },
          { libelle: 'La photo de ma façade', action: () => void this.actions.chargerPhoto(f).then(() => this.dessiner()) },
        ]);
      } else void this.deposer(f);
    });
  }

  // ---------- petits composants ----------

  private segments<T extends string>(options: { v: T; libelle: string }[], actuel: T | '', choisir: (v: T) => void, classe = ''): HTMLElement {
    return h(
      'div',
      { class: 'seg ' + classe, role: 'group' },
      options.map((o) => h('button', { type: 'button', class: o.v === actuel ? 'actif' : '', 'aria-pressed': String(o.v === actuel), onclick: () => choisir(o.v) }, o.libelle))
    );
  }

  /**
   * Pastilles de couleur + « Autre ». « Autre » ouvre, juste dessous, le choix
   * dans le vocabulaire du métier : nuancier RAL, code hexadécimal, CMJN
   * (matière) — ou le seul code hexadécimal pour une lumière. Jamais de RVB.
   */
  private nuancier(cle: string, couleurs: Teinte[], actuel: string, choisir: (c: string) => void, libre: 'matiere' | 'lumiere' | null = 'matiere'): HTMLElement {
    const connue = couleurs.find((k) => k.c.toLowerCase() === actuel.toLowerCase());
    const ouvert = this.selecteur?.cle === cle;
    const prendre = (c: string, reference: string | null) => {
      retenirReference(c, reference);
      choisir(c);
    };
    const pastilles = h(
      'div',
      { class: 'nuancier' },
      couleurs.map((k) =>
        h('button', {
          type: 'button',
          class: 'pastille' + (k === connue ? ' actif' : ''),
          title: k.nom,
          'aria-label': k.nom,
          style: `background:${k.c}`,
          onclick: () => {
            if (ouvert) this.selecteur = null;
            prendre(k.c, k.nom);
          },
        })
      ),
      libre &&
        h(
          'button',
          {
            type: 'button',
            class: 'pastille libre' + (connue ? '' : ' actif') + (ouvert ? ' ouvert' : ''),
            title: 'Autre couleur : RAL, code hexadécimal ou CMJN',
            'aria-expanded': String(ouvert),
            onclick: () => {
              this.selecteur = ouvert ? null : { cle, onglet: libre === 'lumiere' ? 'hex' : ralDe(actuel) || connue ? 'ral' : referenceDe(actuel)?.startsWith('CMJN') ? 'cmjn' : 'hex' };
              this.dessiner();
            },
          },
          connue ? null : h('i', { style: `background:${actuel}` }),
          h('span', null, connue ? 'Autre' : (referenceDe(actuel)?.replace(/^(RAL \d{4}).*$/, '$1') ?? actuel.toUpperCase()))
        )
    );
    if (!ouvert || !libre || !this.selecteur) return pastilles;
    const onglet = this.selecteur.onglet;
    const corps: Enfant[] = [];
    if (libre === 'matiere') {
      corps.push(
        this.segments(
          [
            { v: 'ral', libelle: 'RAL' },
            { v: 'hex', libelle: 'Code hexa' },
            { v: 'cmjn', libelle: 'CMJN' },
          ],
          onglet,
          (v) => {
            this.selecteur = { cle, onglet: v };
            this.dessiner();
          },
          'large petit'
        )
      );
    }
    if (onglet === 'ral') {
      const choisie = ralDe(actuel);
      const grille = h('div', { class: 'ral-grille' });
      const remplir = (recherche: string) => {
        const teintes = chercherRal(recherche);
        grille.replaceChildren(
          ...teintes.map((t) =>
            h('button', {
              type: 'button',
              class: 'ral' + (choisie?.numero === t.numero ? ' actif' : ''),
              title: `RAL ${t.numero} — ${t.nom}`,
              'aria-label': `RAL ${t.numero} ${t.nom}`,
              style: `background:${t.hex}`,
              onclick: () => prendre(t.hex, `RAL ${t.numero} ${t.nom}`),
            })
          )
        );
        if (teintes.length === 0) grille.append(h('p', { class: 'aide-champ' }, 'Aucune teinte RAL ne correspond.'));
      };
      remplir('');
      corps.push(
        h('input', { type: 'search', class: 'saisie fine', placeholder: 'Numéro ou nom : 7016, anthracite…', 'data-champ': cle + '-ral', oninput: (ev: Event) => remplir((ev.target as HTMLInputElement).value) }),
        grille,
        h('p', { class: 'aide-champ' }, choisie ? `RAL ${choisie.numero} — ${choisie.nom}` : 'Passez la souris sur une teinte pour lire sa référence.')
      );
    } else if (onglet === 'hex') {
      corps.push(
        h(
          'label',
          { class: 'code' },
          h('i', { style: `background:${actuel}` }),
          h('input', {
            type: 'text',
            class: 'saisie fine',
            maxLength: 7,
            spellcheck: false,
            placeholder: '#1F4FA3',
            value: actuel.toUpperCase(),
            'data-champ': cle + '-hex',
            oninput: (ev: Event) => {
              const champ = ev.target as HTMLInputElement;
              const brut = champ.value.trim().replace(/^#/, '');
              const c = brut.length === 6 ? lireHex(brut) : null;
              champ.classList.toggle('invalide', brut.length >= 6 && !c);
              if (c && c !== actuel.toLowerCase()) prendre(c, null);
            },
            onchange: (ev: Event) => {
              const c = lireHex((ev.target as HTMLInputElement).value);
              if (c && c !== actuel.toLowerCase()) prendre(c, null);
            },
          })
        ),
        h('p', { class: 'aide-champ' }, 'Six caractères, de 0 à 9 et de A à F. Exemple : #1F4FA3.')
      );
    } else {
      const ref = referenceDe(actuel)?.match(/^CMJN (\d+) \/ (\d+) \/ (\d+) \/ (\d+)$/);
      const valeurs = ref ? ref.slice(1).map(Number) : hexVersCmjn(actuel);
      const appliquer = () => {
        const v = ['c', 'm', 'j', 'n'].map((n) => Math.max(0, Math.min(100, Math.round(Number((this.panneau.querySelector(`[data-champ="${cle}-${n}"]`) as HTMLInputElement | null)?.value) || 0))));
        prendre(cmjnVersHex(v[0], v[1], v[2], v[3]), `CMJN ${v[0]} / ${v[1]} / ${v[2]} / ${v[3]}`);
      };
      corps.push(
        h(
          'div',
          { class: 'cmjn' },
          ['C', 'M', 'J', 'N'].map((lettre, i) =>
            h('label', null, lettre, h('input', { type: 'number', min: '0', max: '100', step: '1', value: String(valeurs[i]), 'data-champ': `${cle}-${lettre.toLowerCase()}`, onchange: appliquer }), h('small', null, '%'))
          ),
          h('i', { style: `background:${actuel}` })
        ),
        h('p', { class: 'aide-champ' }, 'L’aperçu à l’écran est approximatif : c’est votre référence CMJN qui est transmise.')
      );
    }
    return h('div', null, pastilles, h('div', { class: 'selecteur' }, corps));
  }

  private champ(titre: string, aide: string | null, ...contenu: Enfant[]): HTMLElement {
    return h('div', { class: 'champ' }, h('div', { class: 'titre-champ' }, titre), aide ? h('p', { class: 'aide-champ' }, aide) : null, contenu);
  }

  toast(message: string): void {
    const t = document.getElementById('toast') as HTMLElement;
    t.textContent = message;
    t.classList.add('visible');
    window.clearTimeout(this.minuterieToast);
    this.minuterieToast = window.setTimeout(() => t.classList.remove('visible'), 4200);
  }

  occupe(message: string | null): void {
    const o = document.getElementById('occupe') as HTMLElement;
    o.textContent = message ?? '';
    o.classList.toggle('visible', !!message);
  }

  /** Petite fenêtre de choix (deux ou trois réponses, en mots simples) */
  private choix(titre: string, texte: string | null, options: { libelle: string; principal?: boolean; action: () => void }[]): void {
    const fermer = () => {
      this.couche.classList.remove('visible');
      this.couche.replaceChildren();
    };
    this.couche.replaceChildren(
      h(
        'div',
        { class: 'fenetre etroite', role: 'dialog', 'aria-label': titre },
        h('h2', null, titre),
        texte ? h('p', { class: 'aide-champ' }, texte) : null,
        h(
          'div',
          { class: 'pas colonne' },
          options.map((o) =>
            h('button', { type: 'button', class: o.principal ? 'principal' : 'secondaire', onclick: () => { fermer(); o.action(); } }, o.libelle)
          )
        )
      )
    );
    this.couche.classList.add('visible');
    this.couche.onclick = (ev) => {
      if (ev.target === this.couche) fermer();
    };
  }

  /** « Nos réalisations » : vraies photos de chantiers + texte court, sous le choix en cours.
   *  `legendes` : chaque vignette porte le nom de sa variante (étape Modèle, où les photos diffèrent) */
  private realisations(titre: string, texte: string | null, photos: Photo[], options: { legendes?: boolean; note?: string } = {}): HTMLElement {
    return h(
      'section',
      { class: 'realisations', 'aria-label': 'Nos réalisations' },
      h('h3', null, 'Nos réalisations', h('span', null, ' · ' + titre)),
      texte ? h('p', { class: 'aide-champ' }, texte) : null,
      photos.length
        ? h(
            'div',
            { class: 'vignettes' + (options.legendes ? ' legendees' : '') },
            photos.map((p, i) =>
              h(
                'button',
                { type: 'button', class: 'vignette', 'aria-label': `Agrandir : ${p.titre} (photo ${i + 1} sur ${photos.length})`, onclick: () => this.visionneuse(photos, i) },
                h('img', { src: photoUrl(p.nom, true), alt: '', loading: 'lazy', decoding: 'async' }),
                options.legendes ? h('span', { class: 'legende' }, p.titre) : null
              )
            )
          )
        : null,
      options.note ? h('p', { class: 'note-etape' }, options.note) : null,
      h('p', { class: 'sur-mesure' }, SUR_MESURE)
    );
  }

  /** Photo en grand avec son descriptif dessous ; photo précédente / suivante (flèches du clavier, Échap pour fermer) */
  private visionneuse(photos: Photo[], depart: number): void {
    let i = depart;
    const img = h('img', { alt: '' }) as HTMLImageElement;
    const compteur = h('span', { class: 'compteur' });
    const titre = h('h2', null);
    const texte = h('p', { class: 'descriptif' });
    const montrer = () => {
      const p = photos[i];
      img.src = photoUrl(p.nom);
      img.alt = `${p.titre} — réalisation ${i + 1} sur ${photos.length}`;
      titre.textContent = p.titre;
      texte.textContent = p.texte;
      compteur.textContent = `${i + 1} / ${photos.length}`;
    };
    const aller = (d: number) => {
      i = (i + d + photos.length) % photos.length;
      montrer();
    };
    const clavier = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') fermer();
      else if (ev.key === 'ArrowLeft') aller(-1);
      else if (ev.key === 'ArrowRight') aller(1);
    };
    const fermer = () => {
      document.removeEventListener('keydown', clavier);
      this.couche.classList.remove('visible');
      this.couche.replaceChildren();
    };
    const plusieurs = photos.length > 1;
    this.couche.replaceChildren(
      h(
        'div',
        { class: 'fenetre visionneuse', role: 'dialog', 'aria-label': 'Nos réalisations' },
        h('div', { class: 'tete' }, titre, h('button', { type: 'button', class: 'fermer', 'aria-label': 'Fermer', onclick: fermer }, '×')),
        h(
          'div',
          { class: 'cadre-photo' },
          img,
          plusieurs ? h('button', { type: 'button', class: 'nav prec', 'aria-label': 'Photo précédente', onclick: () => aller(-1) }, '‹') : null,
          plusieurs ? h('button', { type: 'button', class: 'nav suiv', 'aria-label': 'Photo suivante', onclick: () => aller(1) }, '›') : null
        ),
        texte,
        h('p', { class: 'pied' }, compteur, h('span', null, SUR_MESURE))
      )
    );
    montrer();
    document.addEventListener('keydown', clavier);
    this.couche.classList.add('visible');
    this.couche.onclick = (ev) => {
      if (ev.target === this.couche) fermer();
    };
  }

  /** Dessin vu à plat (aperçu, choix des zones) */
  private apercu(dessin: Dessin, options: { zones?: Set<number>; fond?: Piece | null; cliquer?: (p: Piece) => void } = {}): SVGElement {
    const b = dessin.boite;
    const marge = Math.max(b.maxX - b.minX, b.maxY - b.minY) * 0.04;
    const racine = svg('svg', { viewBox: `${b.minX - marge} ${-b.maxY - marge} ${b.maxX - b.minX + 2 * marge} ${b.maxY - b.minY + 2 * marge}`, class: 'apercu' });
    for (const p of dessin.pieces) {
      const d = p.regions.map((r) => [r.ext, ...r.trous].map((a) => 'M' + a.map((q) => `${q.x.toFixed(2)},${(-q.y).toFixed(2)}`).join('L') + 'Z').join('')).join('');
      const estFond = p === options.fond;
      const allume = options.zones?.has(p.rang) ?? false;
      const chemin = svg('path', { d, fill: p.couleur, 'fill-rule': 'evenodd' });
      if (options.zones) {
        chemin.setAttribute('class', estFond ? 'piece fond' : 'piece' + (allume ? ' allumee' : ' eteinte'));
        if (!estFond && options.cliquer) chemin.addEventListener('click', () => options.cliquer!(p));
      }
      racine.appendChild(chemin);
    }
    return racine;
  }

  // ---------- fichiers ----------

  async deposer(fichier: File): Promise<void> {
    const type = typeDeFichier(fichier.name, fichier.type);
    if (!type) {
      this.toast('Format non reconnu. Formats acceptés : SVG, PDF, AI, PNG, JPG.');
      return;
    }
    if (fichier.size > 25 * 1024 * 1024) {
      this.toast('Ce fichier dépasse 25 Mo.');
      return;
    }
    const source: Source = { type: 'fichier', nom: fichier.name, blob: fichier, mode: 'volume', estImage: type === 'image', page: 1 };
    this.occupe('Lecture de votre fichier…');
    try {
      const e = this.etat.courante;
      if (e) {
        const avant = { source: e.source, dessin: e.dessin };
        e.source = source;
        try {
          await this.etat.relire(e);
        } catch (err) {
          // le fichier n'a pas pu être lu : l'enseigne d'avant reste en place
          e.source = avant.source;
          e.dessin = avant.dessin;
          throw err;
        }
        // un logo qui a un fond se prête au caisson
        if (fondDuDessin(e.dessin) && e.modele === 'lettres') {
          e.modele = 'caisson';
          this.etat.refaire(e);
        }
      } else await this.etat.ajouter(source);
      this.onglet = 'fichier';
      this.etat.etape = 0;
      const remarque = this.etat.courante?.dessin.remarques[0];
      if (remarque) this.toast(remarque);
    } catch (err) {
      this.toast(err instanceof Error ? err.message : "Ce fichier n'a pas pu être lu.");
    } finally {
      this.occupe(null);
      this.dessiner();
    }
  }

  private choisirFichier(accept: string, suite: (f: File) => void): void {
    const input = h('input', { type: 'file', accept }) as HTMLInputElement;
    input.onchange = () => {
      const f = input.files?.[0];
      if (f) suite(f);
    };
    input.click();
  }

  private relireBientot(e: Entree): void {
    window.clearTimeout(this.minuterie);
    this.minuterie = window.setTimeout(() => {
      void this.etat.relire(e).catch((err) => this.toast(err instanceof Error ? err.message : 'Lecture impossible.'));
    }, 220);
  }

  /** Relit le fichier d'une entrée après un changement de lecture (page, mode…) */
  private relire(e: Entree): void {
    this.occupe('Lecture de votre fichier…');
    void this.etat
      .relire(e)
      .catch((err) => this.toast(err instanceof Error ? err.message : 'Lecture impossible.'))
      .finally(() => {
        this.occupe(null);
        this.dessiner();
      });
  }

  /** Plans de travail d'un .ai / pages d'un PDF : le client choisit lequel utiliser */
  private choixPage(e: Entree, s: Extract<Source, { type: 'fichier' }>): HTMLElement {
    const liste = h('div', { class: 'pages' }, h('p', { class: 'aide-champ' }, 'Chargement des aperçus…'));
    let promesse = this.vignettes.get(s.blob);
    if (!promesse) {
      promesse = import('../core/import/pdf').then((m) => m.listerPagesPdf(s.blob, 132));
      this.vignettes.set(s.blob, promesse);
    }
    void promesse
      .then((pages) => {
        liste.replaceChildren(
          ...pages.map((p) => {
            // une même vignette ne peut être qu'à un endroit de la page : on la recopie
            const copie = document.createElement('canvas');
            copie.width = p.vignette.width;
            copie.height = p.vignette.height;
            copie.getContext('2d')!.drawImage(p.vignette, 0, 0);
            return h(
              'button',
              {
                type: 'button',
                class: 'page' + (p.numero === (s.page ?? 1) ? ' actif' : ''),
                title: `Plan ${p.numero}`,
                onclick: () => {
                  if (p.numero === (s.page ?? 1)) return;
                  s.page = p.numero;
                  this.relire(e);
                },
              },
              copie,
              h('span', null, String(p.numero))
            );
          })
        );
      })
      .catch(() => liste.replaceChildren(h('p', { class: 'aide-champ' }, 'Les aperçus n’ont pas pu être préparés.')));
    return liste;
  }

  // ---------- étapes ----------

  private etapeEnseigne(e: Entree): Enfant[] {
    const s = e.source;
    const corps: Enfant[] = [
      this.segments(
        [
          { v: 'texte', libelle: 'Écrire un texte' },
          { v: 'fichier', libelle: 'Importer mon logo' },
        ],
        this.onglet,
        (v) => {
          this.onglet = v;
          this.dessiner();
        },
        'large'
      ),
    ];
    if (this.onglet === 'texte') {
      const texte = s.type === 'texte' ? s : { type: 'texte' as const, texte: 'Votre enseigne', police: 'pacifico', graisse: 400, couleur: '#1d1d1b' };
      const appliquer = (modif: Partial<typeof texte>, redessiner = true) => {
        const avant = e.source;
        e.source = { ...texte, ...(e.source.type === 'texte' ? e.source : {}), ...modif };
        if (redessiner) {
          void this.etat
            .relire(e)
            .catch((err) => {
              // la police n'a pas pu être lue : on revient à ce qui marchait, et on le dit
              console.error('SIMULATEUR', err);
              e.source = avant;
              this.toast('Cette police n’a pas pu être chargée. Choisissez-en une autre.');
            })
            .finally(() => this.dessiner());
        } else this.relireBientot(e);
      };
      // l'onglet de style suit la police de l'enseigne affichée
      const cle = e.calque.id + ':' + texte.police;
      if (this.familleDe !== cle) {
        this.familleDe = cle;
        const cat = this.etat.polices.find((p) => p.id === texte.police)?.categorie;
        this.famille = FAMILLES.find(([, cats]) => cat && cats.includes(cat))?.[0] ?? this.famille;
      }
      const familles = FAMILLES.filter(([, cats]) => this.etat.polices.some((p) => cats.includes(p.categorie)));
      const liste = this.etat.polices.filter((p) => FAMILLES.find(([nom]) => nom === this.famille)?.[1].includes(p.categorie));
      const actuelle = this.etat.polices.find((p) => p.id === texte.police);
      corps.push(
        this.champ(
          'Votre texte',
          null,
          h('textarea', {
            class: 'saisie',
            rows: 2,
            maxLength: 60,
            value: texte.texte,
            placeholder: 'Le nom de votre commerce',
            'data-champ': 'texte',
            oninput: (ev: Event) => appliquer({ texte: (ev.target as HTMLTextAreaElement).value }, false),
          })
        ),
        this.champ(
          'Style de lettres',
          null,
          h(
            'div',
            { class: 'familles' },
            familles.map(([nom]) => h('button', { type: 'button', class: nom === this.famille ? 'actif' : '', onclick: () => { this.famille = nom; this.dessiner(); } }, nom))
          ),
          h(
            'div',
            { class: 'polices' },
            liste.map((p) =>
              h(
                'button',
                { type: 'button', class: 'police' + (p.id === texte.police ? ' actif' : ''), title: p.nom, style: `font-family:'sim-${p.id}'`, onclick: () => appliquer({ police: p.id, graisse: p.fichiers.some((f) => f.graisse === texte.graisse) ? texte.graisse : p.fichiers[0].graisse }) },
                p.nom
              )
            )
          ),
          actuelle && actuelle.fichiers.length > 1
            ? this.segments(
                [
                  { v: '400', libelle: 'Normal' },
                  { v: '700', libelle: 'Gras' },
                ],
                String(texte.graisse),
                (v) => appliquer({ graisse: Number(v) })
              )
            : null
        ),
        e.modele === 'neon'
          ? h('p', { class: 'aide-champ' }, 'La couleur du néon se choisit à l’étape Lumière.')
          : this.champ('Couleur des lettres', 'Seule la face des lettres est en couleur. Leurs côtés se règlent à la dernière étape.', this.nuancier('lettres', COULEURS_LETTRES, texte.couleur, (c) => appliquer({ couleur: c })))
      );
    } else {
      const ouvrir = () => this.choisirFichier(FORMATS_ACCEPTES, (f) => void this.deposer(f));
      if (s.type === 'fichier') {
        const n = e.dessin.pieces.length;
        corps.push(
          h(
            'div',
            { class: 'fichier' },
            h('div', { class: 'vignette' }, this.apercu(e.dessin)),
            h(
              'div',
              null,
              h('strong', null, s.nom),
              h('p', { class: 'aide-champ' }, e.dessin.remarques[0] ?? `${n} forme${n > 1 ? 's' : ''} reconnue${n > 1 ? 's' : ''}`),
              h('button', { type: 'button', class: 'bouton', onclick: ouvrir }, 'Changer de fichier')
            )
          )
        );
        if ((e.dessin.pages ?? 1) > 1) {
          corps.push(this.champ(`Ce fichier contient ${e.dessin.pages} plans de travail`, 'Choisissez celui à utiliser.', this.choixPage(e, s)));
        }
        if (s.estImage) {
          corps.push(
            this.champ(
              'Comment lire cette image ?',
              s.mode === 'volume' ? 'Chaque couleur devient une pièce : on peut la découper ou l’allumer.' : 'L’image entière est imprimée telle quelle sur l’enseigne.',
              this.segments(
                [
                  { v: 'volume', libelle: 'Par couleurs' },
                  { v: 'imprime', libelle: 'Imprimée' },
                ],
                s.mode,
                (v) => {
                  s.mode = v;
                  this.relire(e);
                }
              )
            )
          );
        }
        if (e.dessin.fondParCouleur) {
          corps.push(
            this.champ(
              'Zones fermées de la couleur du fond',
              s.interieurPlein ? 'Elles font partie du logo (un disque blanc, par exemple).' : 'Elles sont vides, comme l’intérieur d’un O.',
              this.segments(
                [
                  { v: 'vide', libelle: 'Vides' },
                  { v: 'plein', libelle: 'Pleines' },
                ],
                s.interieurPlein ? 'plein' : 'vide',
                (v) => {
                  s.interieurPlein = v === 'plein';
                  this.relire(e);
                }
              )
            )
          );
        }
      }
      corps.push(
        h(
          'button',
          { type: 'button', class: 'depot', onclick: ouvrir },
          h('strong', null, s.type === 'fichier' ? 'Déposer un autre fichier ici' : 'Déposez votre logo ici'),
          h('span', null, 'ou cliquez pour le choisir — SVG, PDF, AI, PNG ou JPG')
        ),
        h('p', { class: 'aide-champ' }, 'Votre fichier reste sur votre appareil : il n’est envoyé nulle part.')
      );
    }
    return corps;
  }

  /** Petit dessin d'une forme du catalogue */
  private illuProduit(id: Modele): SVGElement {
    const AB = 'M17 46 27 20h7l10 26h-7l-2-6H26l-2 6Zm11-12h5l-2.500-8Zm21 12V20h13c5 0 8 3 8 7 0 3-1.500 4.500-3.500 5.500 3 .8 4.500 3 4.500 6 0 4.500-3.500 7.500-9 7.500Zm7-15.500h5c1.700 0 2.600-.9 2.600-2.300S61.700 26 60 26h-4Zm0 9.800h5.500c2 0 3-1 3-2.500s-1-2.500-3-2.500H56Z';
    const fond = svg('rect', { x: '0', y: '0', width: '96', height: '64', rx: '8', fill: 'var(--fond-doux)' });
    if (id === 'lettres') return svg('svg', { viewBox: '0 0 96 64', class: 'illu' }, fond, svg('path', { d: AB, fill: 'rgba(0,0,0,.18)', transform: 'translate(2.500 3)' }), svg('path', { d: AB, fill: 'var(--encre)' }));
    if (id === 'neon') {
      // un tracé lumineux sur fond sombre
      return svg(
        'svg',
        { viewBox: '0 0 96 64', class: 'illu' },
        svg('rect', { x: '0', y: '0', width: '96', height: '64', rx: '8', fill: '#1c2030' }),
        svg('path', { d: 'M18 42c4-14 8-20 12-20s3 12 7 12 6-14 11-14 3 14 8 14 6-10 9-10 4 6 13 6', fill: 'none', stroke: '#ff3eb5', 'stroke-width': '7', 'stroke-linecap': 'round', opacity: '0.35' }),
        svg('path', { d: 'M18 42c4-14 8-20 12-20s3 12 7 12 6-14 11-14 3 14 8 14 6-10 9-10 4 6 13 6', fill: 'none', stroke: '#ffd2ee', 'stroke-width': '2.600', 'stroke-linecap': 'round' })
      );
    }
    if (id === 'drapeau') {
      // la façade à gauche, le caisson qui s'avance dans la rue, tenu par ses deux tubes
      return svg(
        'svg',
        { viewBox: '0 0 96 64', class: 'illu' },
        fond,
        svg('rect', { x: '16', y: '7', width: '6', height: '50', fill: '#b9bdc6' }),
        svg('rect', { x: '22', y: '19', width: '16', height: '3', fill: '#8d939c' }),
        svg('rect', { x: '22', y: '42', width: '16', height: '3', fill: '#8d939c' }),
        svg('rect', { x: '40', y: '17', width: '36', height: '34', fill: 'rgba(0,0,0,.18)' }),
        svg('rect', { x: '38', y: '14', width: '36', height: '34', fill: 'var(--encre)' }),
        svg('circle', { cx: '56', cy: '31', r: '8', fill: 'var(--accent)' })
      );
    }
    return svg(
      'svg',
      { viewBox: '0 0 96 64', class: 'illu' },
      fond,
      svg('rect', { x: '15', y: '23', width: '70', height: '26', fill: 'rgba(0,0,0,.18)' }),
      svg('rect', { x: '12', y: '19', width: '70', height: '26', fill: 'var(--encre)' }),
      svg('rect', { x: '20', y: '27', width: '10', height: '10', rx: '5', fill: 'var(--accent)' }),
      svg('rect', { x: '36', y: '28', width: '38', height: '3.500', fill: '#fff' }),
      svg('rect', { x: '36', y: '34', width: '24', height: '3', fill: 'rgba(255,255,255,.55)' })
    );
  }

  private etapeModele(e: Entree): Enfant[] {
    const refaire = () => {
      this.etat.refaire(e);
      this.dessiner();
    };
    const actuel = produit(e.modele);
    const ecl = this.etat.eclairage(e);
    const corps: Enfant[] = [
      h('button', { type: 'button', class: 'guide', onclick: () => this.ouvrirGuide() }, h('strong', null, 'Me guider'), h('span', null, 'Trois questions, et le simulateur vous propose l’enseigne adaptée.')),
      h(
        'div',
        { class: 'modeles' },
        PRODUITS.map((p) =>
          h(
            'button',
            {
              type: 'button',
              class: 'modele' + (e.modele === p.id ? ' actif' : ''),
              'aria-pressed': String(e.modele === p.id),
              'data-modele': p.id,
              onclick: () => {
                if (e.modele === p.id) return;
                e.modele = p.id;
                if (p.id === 'neon' && this.etat.eclairage(e) !== 'aucun') {
                  if (this.etat.choisirEclairage(e, this.etat.eclairage(e))) this.toast('Vue de nuit activée pour voir le néon allumé.');
                  this.dessiner();
                } else refaire();
              },
            },
            this.illuProduit(p.id) as unknown as Node,
            h('span', null, h('strong', null, p.nom), h('small', null, p.texte))
          )
        )
      ),
      this.realisations(PHOTOS_MODELE[e.modele].titre, null, PHOTOS_MODELE[e.modele].photos, e.modele === 'neon' ? {} : { legendes: true, note: 'L’éclairage se choisit à l’étape suivante, Lumière. Cliquez sur une photo pour voir son descriptif.' }),
    ];
    if (actuel.base === 'neon') {
      const n = e.neon;
      corps.push(
        this.champ(
          'Tracé du tube',
          n.trace === 'contour' ? 'Le tube fait le tour de chaque lettre : pour toutes les polices et les logos.' : 'Un seul tube au cœur de chaque trait, comme une écriture : idéal pour une police fine ou manuscrite.',
          this.segments(
            [
              { v: 'contour', libelle: 'Tour des lettres' },
              { v: 'simple', libelle: 'Un seul trait' },
            ],
            n.trace,
            (v) => {
              n.trace = v;
              refaire();
            }
          )
        ),
        this.champ(
          'Support',
          n.support === 'aucun' ? 'Le tube est fixé directement au mur.' : n.support === 'forme' ? 'Une plaque de plexi découpée en suivant le néon.' : 'Une plaque de plexi rectangulaire, autour du néon.',
          this.segments(
            [
              { v: 'plaque', libelle: 'Plaque' },
              { v: 'forme', libelle: 'À la forme' },
              { v: 'aucun', libelle: 'Sans plaque' },
            ],
            n.support,
            (v) => {
              n.support = v;
              refaire();
            }
          )
        )
      );
      if (n.support !== 'aucun') {
        const teintee = n.couleurPlaque !== 'transparent';
        corps.push(
          this.champ(
            'Plaque',
            teintee ? 'Plexi teinté : le néon se détache sur un fond uni.' : 'Plexi transparent : on voit le mur à travers.',
            this.segments(
              [
                { v: 'transparent', libelle: 'Transparente' },
                { v: 'teintee', libelle: 'De couleur' },
              ],
              teintee ? 'teintee' : 'transparent',
              (v) => {
                n.couleurPlaque = v === 'teintee' ? '#0e0e0f' : 'transparent';
                refaire();
              }
            ),
            teintee ? this.nuancier('plaque-neon', COULEURS_PLAQUE_NEON, n.couleurPlaque, (c) => { n.couleurPlaque = c; refaire(); }) : null
          ),
          this.champ(
            'Pose',
            n.filins ? 'La plaque est suspendue par deux filins d’acier, devant le mur ou dans la vitrine.' : n.entretoises ? 'La plaque est décollée du mur par des entretoises.' : 'La plaque est posée à plat contre le mur.',
            this.segments(
              [
                { v: 'entretoises', libelle: 'Sur entretoises' },
                { v: 'plaquee', libelle: 'À plat' },
                { v: 'filins', libelle: 'Suspendue par filins' },
              ],
              n.filins ? 'filins' : n.entretoises ? 'entretoises' : 'plaquee',
              (v) => {
                n.filins = v === 'filins';
                n.entretoises = v === 'entretoises';
                refaire();
              }
            )
          )
        );
      }
    } else if (actuel.base === 'lettres') {
      const bloc = ecl === 'bloc';
      const faceLumineuse = ecl === 'face' || ecl === 'faceRetro';
      const boitier = e.lettres.genre === 'boitier' || faceLumineuse;
      if (!bloc) {
        corps.push(
          this.champ(
            'Lettres',
            boitier ? (faceLumineuse ? 'Des lettres dont la face s’allume sont des boîtiers : creuses, épaisses, à côtés en aluminium.' : 'Des boîtiers : lettres creuses et épaisses, à côtés en aluminium laqué.') : 'Des lettres pleines, découpées dans la matière.',
            this.segments(
              [
                { v: 'decoupe', libelle: 'Pleines' },
                { v: 'boitier', libelle: 'En boîtier' },
              ],
              boitier ? 'boitier' : 'decoupe',
              (v) => {
                if (faceLumineuse && v === 'decoupe') {
                  this.toast('Choisissez d’abord un autre éclairage (étape Lumière) : une face lumineuse demande des lettres en boîtier.');
                  return;
                }
                e.lettres.genre = v;
                refaire();
              }
            )
          )
        );
      }
      const retro = ecl === 'retro' || ecl === 'faceRetro';
      if (!bloc) {
        corps.push(
          this.champ(
            'Pose',
            ({
              aplat: 'Les lettres sont collées directement sur le mur.',
              entretoises: 'Les lettres sont tenues à 3 cm du mur par de petites entretoises : l’ombre leur donne du relief.',
              lisses: 'Les lettres sont fixées sur deux barres (lisses) posées au mur : une seule pose par mot.',
              entretoisesSurLisses: 'Des barres (lisses) au mur, et les lettres sur entretoises devant elles.',
              tiges: 'Les lettres sont tenues par des tiges filetées fines, presque invisibles.',
            } as Record<string, string>)[retro && e.lettres.fixation === 'aplat' ? 'entretoises' : e.lettres.fixation] + (retro ? ' Rétroéclairées, elles ne sont jamais collées au mur.' : ''),
            this.segments(
              [
                { v: 'aplat', libelle: 'Collées au mur' },
                { v: 'entretoises', libelle: 'Entretoises' },
                { v: 'lisses', libelle: 'Lisses' },
                { v: 'entretoisesSurLisses', libelle: 'Lisses + entretoises' },
                { v: 'tiges', libelle: 'Tiges filetées' },
              ],
              retro && e.lettres.fixation === 'aplat' ? 'entretoises' : e.lettres.fixation,
              (v) => {
                if (retro && v === 'aplat') {
                  this.toast('Choisissez d’abord un autre éclairage (étape Lumière) pour coller les lettres au mur.');
                  return;
                }
                e.lettres.fixation = v;
                refaire();
              }
            )
          )
        );
        if (e.lettres.fixation === 'lisses' || e.lettres.fixation === 'entretoisesSurLisses') {
          corps.push(
            this.champ(
              'Couleur des lisses',
              null,
              this.nuancier('lisses', COULEURS_COTES, e.lettres.lisses?.couleurLisse ?? '#9aa0a6', (c) => {
                e.lettres.lisses = { ...e.lettres.lisses, couleurLisse: c };
                refaire();
              })
            )
          );
        }
      } else corps.push(h('p', { class: 'aide-champ' }, 'Avec l’éclairage « face et côtés », les lettres sont taillées dans un bloc diffusant de 3 cm, posé contre le mur.'));
    } else {
      const lumineuxDedans = ecl === 'face' || ecl === 'aplat' || ecl === 'relief';
      const plaque = caissonDe(e).panneau && !lumineuxDedans;
      if (e.modele !== 'drapeau') corps.push(
        this.champ(
          'Support',
          plaque ? 'Un panneau : une plaque fine en composite aluminium de 3 mm.' : lumineuxDedans ? 'Un support qui s’éclaire de l’intérieur est un caisson.' : 'Un caisson : un boîtier fermé, avec de l’épaisseur.',
          this.segments(
            [
              { v: 'plaque', libelle: 'Plaque fine' },
              { v: 'caisson', libelle: 'Caisson' },
            ],
            plaque ? 'plaque' : 'caisson',
            (v) => {
              if (lumineuxDedans && v === 'plaque') {
                this.toast('Choisissez d’abord un autre éclairage (étape Lumière) : une plaque ne s’éclaire pas de l’intérieur.');
                return;
              }
              caissonDe(e).panneau = v === 'plaque';
              refaire();
            }
          )
        )
      );
      const couleur = String(e.calque.enseigne.infos.couleur ?? '#f2f1ec');
      const bache = e.modele === 'drapeau' && e.drapeau.support === 'bache';
      if (e.modele === 'drapeau') {
        corps.push(
          this.champ(
            'Enseigne drapeau',
            bache ? 'Une bâche double face, tendue entre deux tubes ronds : plus économique, légère, sans électricité.' : 'Un caisson rigide, double face ; il peut s’éclairer.',
            this.segments(
              [
                { v: 'caisson', libelle: 'Caisson double face' },
                { v: 'bache', libelle: 'Bâche double face' },
              ],
              e.drapeau.support,
              (v) => {
                this.etat.choisirSupportDrapeau(e, v);
                refaire();
              }
            )
          )
        );
      }
      corps.push(
        this.champ(
          bache ? 'Couleur de fond de la bâche' : plaque ? 'Couleur du panneau' : 'Couleur du caisson',
          bache ? 'Le fond imprimé, des deux côtés.' : plaque ? 'La couleur de fond de la plaque.' : 'La face et les côtés sont de la même couleur.',
          this.nuancier('caisson', COULEURS_CAISSON, couleur, (c) => {
            caissonDe(e).couleur = c;
            refaire();
          })
        )
      );
      if (!lumineuxDedans && !bache) {
        const c = caissonDe(e);
        const fond = fondDuDessin(e.dessin);
        const reliefs = new Set(c.reliefs ?? []);
        const avecRelief = reliefs.size > 0;
        const basculer = (p: Piece) => {
          if (p === fond) return;
          const cibles = this.memeCouleur ? e.dessin.pieces.filter((q) => q.couleur === p.couleur && q !== fond) : [p];
          const mettre = !reliefs.has(p.rang);
          for (const q of cibles) {
            if (mettre) reliefs.add(q.rang);
            else reliefs.delete(q.rang);
          }
          c.reliefs = [...reliefs];
          refaire();
        };
        corps.push(
          this.champ(
            'Lettres et motifs',
            avecRelief ? 'Les parties choisies sont découpées et collées en relief sur la face ; le reste est en adhésif. Touchez une partie pour changer.' : 'Tout le visuel est en adhésif, à plat sur la face.',
            this.segments(
              [
                { v: 'adhesif', libelle: 'Tout en adhésif' },
                { v: 'relief', libelle: 'Certaines en relief' },
              ],
              avecRelief ? 'relief' : 'adhesif',
              (v) => {
                c.reliefs = v === 'relief' ? e.dessin.pieces.filter((p) => p !== fond).map((p) => p.rang) : [];
                refaire();
              }
            ),
            avecRelief ? h('div', { class: 'zones' }, this.apercu(e.dessin, { zones: reliefs, fond, cliquer: basculer }) as unknown as Node) : null,
            avecRelief
              ? this.segments([3, 5, 10, 19].map((v) => ({ v: String(v), libelle: `${v} mm` })), String(c.epaisseurReliefMm ?? 10), (v) => {
                  c.epaisseurReliefMm = Number(v);
                  refaire();
                })
              : null
          )
        );
      }
      if (e.modele === 'drapeau' && bache) {
        corps.push(
          this.champ(
            'Potence',
            'Deux tubes ronds de 3 cm, en haut et en bas, vissés au mur par une base ronde.',
            this.segments(
              [
                { v: BACHE.noire, libelle: 'Noire' },
                { v: BACHE.blanche, libelle: 'Blanche' },
              ],
              e.drapeau.couleurPotence === BACHE.blanche ? BACHE.blanche : BACHE.noire,
              (v) => {
                e.drapeau.couleurPotence = v;
                refaire();
              }
            )
          )
        );
      } else if (e.modele === 'drapeau') {
        corps.push(
          this.champ(
            'Potence',
            e.drapeau.potence === 'deuxTubes' ? 'Deux potences, en haut et en bas, tiennent le caisson à la façade.' : 'Une potence centrale, haute d’un quart du caisson, le tient à mi-hauteur.',
            this.segments(
              [
                { v: 'deuxTubes', libelle: 'Deux potences' },
                { v: 'monopotence', libelle: 'Une potence centrale' },
              ],
              e.drapeau.potence,
              (v) => {
                e.drapeau.potence = v;
                refaire();
              }
            )
          )
        );
      }
      if (plaque) {
        const surEntretoises = caissonDe(e).pose === 'entretoises';
        corps.push(
          this.champ(
            'Pose',
            surEntretoises ? 'Le panneau est tenu à 3 cm du mur par quatre entretoises rondes de 12 mm, à 2,5 cm des bords.' : 'Le panneau est fixé à plat contre le mur.',
            this.segments(
              [
                { v: 'aplat', libelle: 'À plat contre le mur' },
                { v: 'entretoises', libelle: 'Sur entretoises' },
              ],
              caissonDe(e).pose,
              (v) => {
                caissonDe(e).pose = v;
                refaire();
              }
            )
          )
        );
        if (surEntretoises) {
          const peintes = caissonDe(e).couleurEntretoises !== null;
          corps.push(
            this.champ(
              'Entretoises',
              null,
              this.segments(
                [
                  { v: 'chrome', libelle: 'Chromées' },
                  { v: 'peintes', libelle: 'Peintes' },
                ],
                peintes ? 'peintes' : 'chrome',
                (v) => {
                  caissonDe(e).couleurEntretoises = v === 'peintes' ? '#141414' : null;
                  refaire();
                }
              ),
              peintes ? this.nuancier('entretoises', COULEURS_COTES, caissonDe(e).couleurEntretoises as string, (c) => { caissonDe(e).couleurEntretoises = c; refaire(); }) : null
            )
          );
        }
      }
    }
    corps.push(h('p', { class: 'aide-champ' }, 'D’autres formes arrivent : vitrine, stores.'));
    return corps;
  }

  /**
   * Questionnaire de départ : quelques questions en mots simples, puis une
   * proposition. On peut le passer ; tout reste modifiable dans les étapes.
   */
  ouvrirGuide(apres?: () => void): void {
    const chemin: Question[] = [questionnaire()];
    const fermer = () => {
      this.couche.classList.remove('visible');
      this.couche.replaceChildren();
      apres?.();
    };
    const passer = h('button', { type: 'button', class: 'lien', onclick: fermer }, 'Passer : je choisis moi-même');
    const afficher = (noeud: Question | Proposition) => {
      const retour = chemin.length > 1 || estProposition(noeud) ? h('button', { type: 'button', class: 'secondaire', onclick: () => { if (!estProposition(noeud)) chemin.pop(); afficher(chemin[chemin.length - 1]); } }, 'Retour') : null;
      if (estProposition(noeud)) {
        this.couche.replaceChildren(
          h(
            'div',
            { class: 'fenetre etroite questionnaire', role: 'dialog', 'aria-label': 'Notre proposition' },
            h('p', { class: 'etape-guide' }, 'Notre proposition'),
            h('h2', null, noeud.resume + '.'),
            h('p', { class: 'aide-champ' }, 'Le simulateur règle l’enseigne ainsi. Vous pourrez tout modifier ensuite, étape par étape.'),
            h(
              'div',
              { class: 'pas' },
              retour,
              h(
                'button',
                {
                  type: 'button',
                  class: 'principal',
                  onclick: () => {
                    fermer();
                    const e = this.etat.courante;
                    if (!e) return;
                    void this.etat.appliquerProposition(e, noeud).then((nuit) => {
                      this.etat.etape = 0;
                      this.dessiner();
                      this.toast(nuit ? 'C’est réglé, en vue de nuit pour juger l’éclairage. Écrivez votre texte ou importez votre logo.' : 'C’est réglé. Écrivez votre texte ou importez votre logo.');
                    });
                  },
                },
                'Commencer avec cette enseigne'
              )
            ),
            passer
          )
        );
        return;
      }
      this.couche.replaceChildren(
        h(
          'div',
          { class: 'fenetre etroite questionnaire', role: 'dialog', 'aria-label': noeud.titre },
          h('p', { class: 'etape-guide' }, `Question ${chemin.length}`),
          h('h2', null, noeud.titre),
          noeud.aide ? h('p', { class: 'aide-champ' }, noeud.aide) : null,
          h(
            'div',
            { class: 'reponses' },
            noeud.reponses.map((r) =>
              h(
                'button',
                {
                  type: 'button',
                  class: 'reponse',
                  onclick: () => {
                    if (!estProposition(r.suite)) chemin.push(r.suite);
                    afficher(r.suite);
                  },
                },
                this.illuGuide(r.illu) as unknown as Node,
                h('span', null, h('strong', null, r.libelle), r.detail ? h('small', null, r.detail) : null),
                r.photo ? h('img', { class: 'photo-reponse', src: photoUrl(r.photo, true), alt: '', loading: 'lazy', decoding: 'async' }) : null
              )
            )
          ),
          retour ? h('div', { class: 'pas' }, retour) : null,
          passer
        )
      );
    };
    afficher(chemin[0]);
    this.couche.classList.add('visible');
    this.couche.onclick = (ev) => {
      if (ev.target === this.couche) fermer();
    };
  }

  /** La petite maquette d'une réponse du questionnaire : on voit d'un coup d'œil de quoi on parle */
  private illuGuide(cle: string | undefined): SVGElement | null {
    if (!cle) return null;
    const [type, a, b] = cle.split(':');
    if (type === 'produit') return this.illuProduit(a as Modele);
    if (type === 'ecl') return this.illuEclairage(a as Eclairage, (b ?? 'lettres') as Base);
    const fond = (sombre = false) => svg('rect', { x: '0', y: '0', width: '96', height: '64', rx: '8', fill: sombre ? '#1c2030' : 'var(--fond-doux)' });
    const r = (x: number, y: number, l: number, ht: number, fill: string, extra: Record<string, string> = {}) => svg('rect', { x: String(x), y: String(y), width: String(l), height: String(ht), fill, ...extra });
    const tracer = (d: string, couleur: string, ep = '2.600') => [svg('path', { d, fill: 'none', stroke: couleur, 'stroke-width': String(Number(ep) * 2.6), 'stroke-linecap': 'round', 'stroke-linejoin': 'round', opacity: '0.35' }), svg('path', { d, fill: 'none', stroke: '#ffe3f4', 'stroke-width': ep, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })];
    const mur = r(14, 6, 6, 52, '#b9bdc6');
    let enfants: Element[] = [];
    if (type === 'drapeau' && a === 'caisson') enfants = [fond(), mur, r(20, 16, 18, 3, '#8d939c'), r(20, 42, 18, 3, '#8d939c'), r(40, 14, 36, 34, 'rgba(0,0,0,.18)'), r(38, 11, 36, 34, 'var(--encre)'), r(43, 13, 4, 30, 'rgba(255,255,255,.25)')];
    else if (type === 'drapeau' && a === 'bache') enfants = [fond(), mur, r(20, 12, 58, 3.500, '#2b2d31', { rx: '1.750' }), r(20, 46, 58, 3.500, '#2b2d31', { rx: '1.750' }), r(34, 15, 40, 31, 'var(--accent)'), r(42, 26, 24, 4, '#fff', { opacity: '0.85' })];
    else if (type === 'potence' && a === 'deux') enfants = [fond(), mur, r(20, 15, 20, 4, '#8d939c'), r(20, 44, 20, 4, '#8d939c'), r(38, 12, 38, 40, 'var(--encre)')];
    else if (type === 'potence') enfants = [fond(), mur, r(20, 26, 20, 11, '#8d939c'), r(38, 12, 38, 40, 'var(--encre)')];
    else if (type === 'support' && a === 'plaque') enfants = [fond(), r(16, 20, 64, 22, 'rgba(0,0,0,.14)'), r(14, 18, 64, 22, '#f4f4f2', { stroke: '#c9ccd1' }), r(24, 26, 44, 6, 'var(--encre)')];
    else if (type === 'support') enfants = [fond(), r(19, 21, 64, 24, 'rgba(0,0,0,.2)'), r(14, 16, 64, 24, 'var(--encre)'), r(14, 40, 64, 4, '#55595f'), r(24, 25, 44, 6, '#fff')];
    else if (type === 'neon') {
      const mot = 'M22 40c3-12 7-17 10-17s3 10 6 10 5-12 9-12 3 12 7 12 5-8 8-8 4 5 12 5';
      const plaqueNeon = a === 'plaque' ? [r(14, 13, 68, 38, 'rgba(255,255,255,.12)', { stroke: 'rgba(255,255,255,.35)', rx: '2' })] : a === 'forme' ? [svg('path', { d: 'M16 44c2-18 10-26 16-26 5 0 5 6 8 6s5-8 10-8 6 10 10 10 5-6 9-6 9 4 9 10v14Z', fill: 'rgba(255,255,255,.12)', stroke: 'rgba(255,255,255,.35)' })] : [];
      enfants = [fond(true), ...plaqueNeon, ...(a === 'contour' ? [...tracer('M22 22h14v20H22Z M48 22h4l8 20h4 M58 22l-6 20', '#ff3eb5', '2')] : tracer(mot, '#ff3eb5'))];
    } else return null;
    return svg('svg', { viewBox: '0 0 96 64', class: 'illu' }, ...enfants);
  }

  /** Petit schéma d'un type d'éclairage, de nuit */
  private illuEclairage(type: Eclairage, modele: Base): SVGElement {
    const id = 'ecl-' + modele + '-' + type;
    const fond = svg('rect', { x: '0', y: '0', width: '64', height: '44', rx: '6', fill: type === 'aucun' ? '#d9dce1' : '#1c2030' });
    const defs = svg(
      'defs',
      {},
      svg('radialGradient', { id: id + '-halo', cx: '50%', cy: '50%', r: '50%' }, svg('stop', { offset: '0', 'stop-color': '#fff6da', 'stop-opacity': '0.95' }), svg('stop', { offset: '1', 'stop-color': '#fff6da', 'stop-opacity': '0' })),
      svg('linearGradient', { id: id + '-nappe', x1: '0', y1: '0', x2: '0', y2: '1' }, svg('stop', { offset: '0', 'stop-color': '#fff1cf', 'stop-opacity': '0.85' }), svg('stop', { offset: '1', 'stop-color': '#fff1cf', 'stop-opacity': '0' }))
    );
    const enfants: Element[] = [defs, fond];
    const sombre = type === 'aucun' ? '#3a3e46' : '#0c0e14';
    const clair = '#fff8e4';
    // l'enseigne : trois « lettres » ou un boîtier
    const lettres = (couleur: string) => [14, 27, 40].map((x) => svg('rect', { x: String(x), y: '18', width: '10', height: '14', rx: '1.500', fill: couleur }));
    const boitier = (couleur: string) => [svg('rect', { x: '10', y: '16', width: '44', height: '18', fill: couleur })];
    const corps = modele === 'caisson' ? boitier : lettres;
    if (type === 'retro') enfants.push(svg('ellipse', { cx: '32', cy: '25', rx: '30', ry: '17', fill: `url(#${id}-halo)` }), ...corps(sombre));
    else if (type === 'faceRetro') enfants.push(svg('ellipse', { cx: '32', cy: '25', rx: '30', ry: '17', fill: `url(#${id}-halo)` }), ...corps(clair));
    else if (type === 'bloc') enfants.push(svg('ellipse', { cx: '32', cy: '25', rx: '30', ry: '16', fill: `url(#${id}-halo)`, opacity: '0.8' }), ...corps('#fff3cf').map((r) => (r.setAttribute('transform', 'translate(1.500 1.300)'), r)), ...corps(clair));
    else if (type === 'face') enfants.push(svg('ellipse', { cx: '32', cy: '25', rx: '28', ry: '14', fill: `url(#${id}-halo)`, opacity: '0.45' }), ...corps(clair));
    else if (type === 'aplat' || type === 'relief') {
      enfants.push(...boitier(type === 'relief' ? '#2b2f3c' : '#232733'));
      if (type === 'relief') enfants.push(svg('ellipse', { cx: '32', cy: '25', rx: '20', ry: '9', fill: `url(#${id}-halo)`, opacity: '0.7' }));
      enfants.push(...[16, 28, 40].map((x) => svg('rect', { x: String(x), y: '21', width: '8', height: '8', rx: '1', fill: clair })));
    } else if (type === 'rampe') {
      enfants.push(svg('rect', { x: '8', y: '9', width: '48', height: '30', fill: `url(#${id}-nappe)` }), ...corps('#5a5f6b'), svg('rect', { x: '9', y: '6', width: '46', height: '3', rx: '1.500', fill: '#aeb3bd' }));
    } else if (type === 'spots') {
      enfants.push(
        ...[16, 32, 48].map((x) => svg('path', { d: `M${x} 8 L${x - 10} 38 L${x + 10} 38 Z`, fill: `url(#${id}-nappe)` })),
        ...corps('#5a5f6b'),
        ...[16, 32, 48].map((x) => svg('circle', { cx: String(x), cy: '7', r: '3', fill: '#aeb3bd' }))
      );
    } else enfants.push(...corps(sombre));
    return svg('svg', { viewBox: '0 0 64 44', class: 'illu-ecl' }, ...enfants);
  }

  private etapeLumiere(e: Entree): Enfant[] {
    const refaire = () => {
      this.etat.refaire(e);
      this.dessiner();
    };
    const actuel = this.etat.eclairage(e);
    const base = produit(e.modele).base;
    const corps: Enfant[] = [
      h(
        'div',
        { class: 'eclairages' },
        produit(e.modele).eclairages.filter((o) => !(e.modele === 'drapeau' && e.drapeau.support === 'bache') || o.v === 'aucun').map((o) =>
          h(
            'button',
            {
              type: 'button',
              class: 'eclairage' + (o.v === actuel ? ' actif' : ''),
              'aria-pressed': String(o.v === actuel),
              'data-eclairage': o.v,
              onclick: () => {
                if (o.v === actuel) return;
                if (this.etat.choisirEclairage(e, o.v)) this.toast('Vue de nuit activée pour juger l’éclairage.');
                this.dessiner();
              },
            },
            this.illuEclairage(o.v, base) as unknown as Node,
            h('span', null, h('strong', null, o.titre), h('small', null, o.texte))
          )
        )
      ),
    ];
    const fiche = ficheEclairage(e.modele, actuel, e.modele === 'drapeau' && e.drapeau.support === 'bache');
    if (fiche) corps.push(this.realisations(fiche.titre, fiche.texte, photosDe(fiche)));
    if (e.modele === 'drapeau' && e.drapeau.support === 'bache') {
      corps.push(h('p', { class: 'aide-champ' }, 'Une bâche n’est pas lumineuse. Pour une enseigne drapeau qui s’éclaire, choisissez « Caisson double face » à l’étape Modèle.'));
    }
    if (this.etat.partiesFines(e)) {
      corps.unshift(h('p', { class: 'alerte', 'data-alerte': 'fines' }, 'Certaines parties de vos lettres font moins de 2 cm de large. En lumineux, chaque partie doit pouvoir être usinée : nous vérifierons la faisabilité avec vous, ou choisissez des lettres plus grandes ou une police plus épaisse.'));
    }
    if (actuel === 'aucun') return corps;

    if (base === 'caisson' && (actuel === 'aplat' || actuel === 'relief')) {
      const zones = new Set(this.etat.zones(e));
      const basculer = (p: Piece) => {
        const cibles = this.memeCouleur ? e.dessin.pieces.filter((q) => q.couleur === p.couleur) : [p];
        const allumer = !zones.has(p.rang);
        for (const q of cibles) {
          if (allumer) zones.add(q.rang);
          else zones.delete(q.rang);
        }
        caissonDe(e).zones = [...zones];
        refaire();
      };
      const tous = e.dessin.pieces.map((p) => p.rang);
      corps.push(
        this.champ(
          'Touchez les parties à allumer',
          'Allumé : la lumière traverse. Éteint : la partie reste visible, mais opaque.',
          h('div', { class: 'zones' }, this.apercu(e.dessin, { zones, cliquer: basculer }) as unknown as Node),
          h(
            'div',
            { class: 'outils-zones' },
            h('button', { type: 'button', onclick: () => { caissonDe(e).zones = tous; refaire(); } }, 'Tout allumer'),
            h('button', { type: 'button', onclick: () => { caissonDe(e).zones = []; refaire(); } }, 'Tout éteindre'),
            h('button', { type: 'button', onclick: () => { caissonDe(e).zones = tous.filter((r) => !zones.has(r)); refaire(); } }, 'Inverser')
          ),
          h('label', { class: 'case' }, h('input', { type: 'checkbox', checked: this.memeCouleur, onchange: (ev: Event) => { this.memeCouleur = (ev.target as HTMLInputElement).checked; } }), 'Allumer d’un coup toutes les parties de la même couleur')
        )
      );
    }

    const exterieur = actuel === 'rampe' || actuel === 'spots';
    if (actuel === 'spots') {
      corps.push(
        this.champ(
          'Nombre de spots',
          null,
          this.segments([1, 2, 3, 4, 5, 6].map((n) => ({ v: String(n), libelle: String(n) })), String(e.appoint.nbSpots), (v) => {
            e.appoint.nbSpots = Number(v);
            refaire();
          })
        )
      );
    }
    if (actuel === 'rampe') {
      corps.push(
        this.champ(
          'Longueur de la rampe',
          null,
          this.segments(
            [
              { v: '60', libelle: 'Courte' },
              { v: '80', libelle: 'Moyenne' },
              { v: '100', libelle: 'Toute la largeur' },
            ],
            String(e.appoint.longueurPct),
            (v) => {
              e.appoint.longueurPct = Number(v);
              refaire();
            }
          )
        )
      );
    }
    if (base === 'neon') {
      const n = e.neon;
      const deux = n.couleur2 !== null;
      const zones2 = new Set(n.zones2);
      corps.push(
        this.champ('Couleur du néon', null, this.nuancier('neon', COULEURS_NEON, n.couleur, (c) => { n.couleur = c; refaire(); }, 'lumiere')),
        this.champ(
          'Deuxième couleur',
          deux ? 'Touchez les parties qui prennent la deuxième couleur.' : 'Tout le néon est d’une seule couleur.',
          this.segments(
            [
              { v: 'une', libelle: 'Une couleur' },
              { v: 'deux', libelle: 'Deux couleurs' },
            ],
            deux ? 'deux' : 'une',
            (v) => {
              n.couleur2 = v === 'deux' ? (n.couleur === '#3cb4ff' ? '#ff3eb5' : '#3cb4ff') : null;
              refaire();
            }
          ),
          deux ? this.nuancier('neon2', COULEURS_NEON, n.couleur2 as string, (c) => { n.couleur2 = c; refaire(); }, 'lumiere') : null,
          deux
            ? h(
                'div',
                { class: 'zones' },
                this.apercu(e.dessin, {
                  zones: zones2,
                  cliquer: (p: Piece) => {
                    if (zones2.has(p.rang)) zones2.delete(p.rang);
                    else zones2.add(p.rang);
                    n.zones2 = [...zones2];
                    refaire();
                  },
                }) as unknown as Node
              )
            : null
        ),
        this.champ(
          'Intensité',
          null,
          h('input', { type: 'range', min: '0.2', max: '2', step: '0.05', value: String(n.intensite), 'data-champ': 'intensite', oninput: (ev: Event) => { n.intensite = Number((ev.target as HTMLInputElement).value); this.etat.refaire(e); } })
        )
      );
      return corps;
    }
    const couleur = exterieur ? e.appoint.couleurLumiere : base === 'lettres' ? e.lettres.couleurHalo : caissonDe(e).couleurLumiere;
    const intensite = exterieur ? e.appoint.intensite : base === 'lettres' ? e.lettres.intensite : caissonDe(e).intensite;
    const definirIntensite = (v: number) => {
      if (exterieur) e.appoint.intensite = v;
      else if (base === 'lettres') e.lettres.intensite = v;
      else caissonDe(e).intensite = v;
    };
    corps.push(
      this.champ(
        'Couleur de la lumière',
        null,
        this.nuancier(
          'lumiere',
          COULEURS_LUMIERE,
          couleur,
          (c) => {
            if (exterieur) e.appoint.couleurLumiere = c;
            else if (base === 'lettres') e.lettres.couleurHalo = c;
            else caissonDe(e).couleurLumiere = c;
            refaire();
          },
          'lumiere'
        )
      ),
      this.champ(
        'Intensité',
        null,
        h('input', {
          type: 'range',
          min: '0.2',
          max: '2',
          step: '0.05',
          value: String(intensite),
          'data-champ': 'intensite',
          oninput: (ev: Event) => {
            definirIntensite(Number((ev.target as HTMLInputElement).value));
            this.etat.refaire(e);
          },
        })
      )
    );
    if (exterieur) {
      corps.push(
        this.champ(
          actuel === 'rampe' ? 'Couleur de la rampe' : 'Couleur des spots',
          'La peinture du matériel, pas celle de la lumière.',
          this.nuancier('materiel', COULEURS_MATERIEL, e.appoint.couleurCorps, (c) => {
            e.appoint.couleurCorps = c;
            refaire();
          })
        )
      );
    }
    if (this.etat.moteur.ambiance === 'jour') corps.push(h('p', { class: 'aide-champ alerte' }, 'En plein jour, un éclairage se voit peu. Passez en « Nuit » sous l’image pour le juger.'));
    return corps;
  }

  private etapeFinitions(e: Entree): Enfant[] {
    const refaire = () => {
      this.etat.refaire(e);
      this.dessiner();
    };
    const cm = (mm: number) => String(Math.round(mm) / 10).replace('.', ',');
    const lire = (ev: Event) => Number((ev.target as HTMLInputElement).value.replace(',', '.'));
    const dims = this.etat.dimensions(e);
    const corps: Enfant[] = [];
    const base = produit(e.modele).base;
    const ecl = this.etat.eclairage(e);
    const panneau = String(e.calque.enseigne.infos.plaque ?? '') === 'oui';
    const boitier = e.lettres.genre === 'boitier' || ecl === 'face' || ecl === 'faceRetro';

    if (base === 'neon') {
      const n = e.neon;
      const definirHauteur = (v: number) => {
        n.hauteurMm = Math.max(50, Math.min(3000, Math.round(v) || 300));
        refaire();
      };
      corps.push(
        this.champ(
          e.dessin.estTexte ? 'Hauteur de lettre' : 'Hauteur du néon',
          'Une taille approximative suffit. Les dimensions exactes seront vues avec vous.',
          h(
            'div',
            { class: 'tailles' },
            this.segments([200, 300, 500].map((v) => ({ v: String(v), libelle: `${v / 10} cm` })), String(n.hauteurMm), (v) => definirHauteur(Number(v))),
            h('label', { class: 'autre' }, 'Autre', h('input', { type: 'number', min: '5', max: '300', value: String(n.hauteurMm / 10), 'data-champ': 'hauteur', onchange: (ev: Event) => definirHauteur(lire(ev) * 10) }), 'cm')
          ),
          h('p', { class: 'cotes' }, 'Votre néon mesure environ ', h('strong', null, `${cm(dims.largeur)} × ${cm(dims.hauteur)} cm`), n.support === 'aucun' ? '' : ', plaque comprise', ` ; environ ${String(Math.round(Number(e.calque.enseigne.infos.longueurTubeMm ?? 0) / 100) / 10).replace('.', ',')} m de tube.`)
        )
      );
      if (n.support !== 'aucun') {
        corps.push(
          this.champ(
            'Épaisseur de la plaque',
            'Plexi de 3, 5 ou 8 mm.',
            this.segments(EPAISSEURS_PLAQUE.map((v) => ({ v: String(v), libelle: `${v} mm` })), String(n.epaisseurPlaqueMm), (v) => {
              n.epaisseurPlaqueMm = Number(v);
              refaire();
            })
          ),
          this.champ(
            'Débord de la plaque',
            'La marge de plexi autour du néon.',
            h('input', { type: 'range', min: '5', max: '30', step: '1', value: String(n.margePct), 'data-champ': 'marge', oninput: (ev: Event) => { n.margePct = Number((ev.target as HTMLInputElement).value); this.etat.refaire(e); }, onchange: () => this.dessiner() })
          )
        );
      }
    } else if (base === 'caisson') {
      // Un caisson se commande à ses dimensions : largeur × hauteur, et son épaisseur.
      const aUnFond = !!fondDuDessin(e.dessin);
      const formeDuLogo = aUnFond && !caissonDe(e).rectangle;
      const bache = e.modele === 'drapeau' && e.drapeau.support === 'bache';
      const borner = (mm: number) => Math.max(100, Math.min(20000, Math.round(mm) || 600));
      /** une bâche se fait de 40 à 75 cm de large, de 40 à 150 cm de haut */
      const dansBache = (mm: number, min: number, max: number) => {
        if (!bache || (mm >= min && mm <= max)) return mm;
        this.toast(`Une bâche se fait de ${BACHE.largeurMin / 10} à ${BACHE.largeurMax / 10} cm de large et de ${BACHE.hauteurMin / 10} à ${BACHE.hauteurMax / 10} cm de haut.`);
        return Math.max(min, Math.min(max, mm));
      };
      const definirLargeur = (v: number) => {
        const mm = dansBache(borner(v * 10), BACHE.largeurMin, BACHE.largeurMax);
        // caisson à la forme du logo : les proportions sont celles du logo
        if (formeDuLogo) caissonDe(e).hauteurMm = borner((mm * dims.hauteur) / Math.max(1, dims.largeur));
        else caissonDe(e).largeurMm = mm;
        refaire();
      };
      const definirHauteur = (v: number) => {
        caissonDe(e).hauteurMm = dansBache(borner(v * 10), BACHE.hauteurMin, BACHE.hauteurMax);
        refaire();
      };
      corps.push(
        this.champ(
          bache ? 'Dimensions de la bâche' : e.modele === 'drapeau' ? 'Dimensions de chaque face' : panneau ? 'Dimensions du panneau' : 'Dimensions du caisson',
          bache
            ? `La zone visible, de ${BACHE.largeurMin / 10} à ${BACHE.largeurMax / 10} cm de large et de ${BACHE.hauteurMin / 10} à ${BACHE.hauteurMax / 10} cm de haut. Votre visuel se place au centre.`
            : formeDuLogo
              ? `Le ${panneau ? 'panneau' : 'caisson'} a la forme de votre logo : largeur et hauteur restent proportionnelles.`
              : 'Saisissez la largeur et la hauteur voulues : votre visuel se place au centre. Les dimensions exactes seront vues avec vous.',
          h(
            'div',
            { class: 'dims' },
            h('label', null, h('span', null, 'Largeur'), h('input', { type: 'number', min: '10', max: '2000', step: '1', value: String(Math.round(dims.largeur) / 10), 'data-champ': 'largeur', onchange: (ev: Event) => definirLargeur(lire(ev)) })),
            h('b', null, '×'),
            h('label', null, h('span', null, 'Hauteur'), h('input', { type: 'number', min: '10', max: '2000', step: '1', value: String(Math.round(dims.hauteur) / 10), 'data-champ': 'hauteur', onchange: (ev: Event) => definirHauteur(lire(ev)) })),
            h('i', null, 'cm')
          ),
          !formeDuLogo && caissonDe(e).largeurMm !== null
            ? h('button', { type: 'button', class: 'bouton', onclick: () => { caissonDe(e).largeurMm = null; refaire(); } }, 'Revenir à la largeur conseillée')
            : !formeDuLogo
              ? h('p', { class: 'aide-champ' }, 'Largeur conseillée d’après votre visuel. Modifiez-la librement.')
              : null,
          e.modele === 'caisson' && dims.plaques > 1
            ? h(
                'p',
                { class: 'cotes' },
                'Une plaque mesure au plus 305 × 150 cm : ce support est fabriqué en ',
                h('strong', null, `${dims.plaques} plaques`),
                ` (la plus grande : ${cm(dims.plaqueL)} × ${cm(dims.plaqueH)} cm). `,
                dims.jointsPropres ? 'Les joints passent entre les lettres.' : 'Un joint traverse le visuel : aucun vide n’est assez large à cet endroit.'
              )
            : null
        ),
        aUnFond && !bache
          ? this.champ(
              'Forme du support',
              formeDuLogo ? 'Le support est découpé à la forme du fond de votre logo.' : 'Le support est un rectangle, à vos dimensions.',
              this.segments(
                [
                  { v: 'logo', libelle: 'Celle du logo' },
                  { v: 'rectangle', libelle: 'Rectangle' },
                ],
                formeDuLogo ? 'logo' : 'rectangle',
                (v) => {
                  caissonDe(e).rectangle = v === 'rectangle';
                  refaire();
                }
              )
            )
          : null,
        !formeDuLogo
          ? this.champ(
              'Taille du visuel sur le support',
              'Agrandissez le support sans grossir le visuel, ou l’inverse.',
              h('input', {
                type: 'range',
                min: '20',
                max: '95',
                step: '1',
                value: String(Math.round(caissonDe(e).partVisuel * 100)),
                'data-champ': 'part-visuel',
                oninput: (ev: Event) => {
                  caissonDe(e).partVisuel = Number((ev.target as HTMLInputElement).value) / 100;
                  this.etat.refaire(e);
                },
                onchange: () => this.dessiner(),
              })
            )
          : null,
        bache
          ? this.champ('Bâche', 'Bâche imprimée recto-verso, opaque (blockout) : le visuel reste net de chaque côté.')
          : panneau
          ? this.champ('Épaisseur du panneau', 'Composite aluminium de 3 mm.')
          : this.champ(
          'Épaisseur du caisson',
          'Standard : 4,5 cm sans éclairage, 7 cm avec éclairage. Le sur-mesure reste possible.',
          h(
            'div',
            { class: 'tailles' },
            this.segments(
              [
                { v: '45', libelle: '4,5 cm' },
                { v: '70', libelle: '7 cm' },
              ],
              String(dims.epaisseur),
              (v) => {
                caissonDe(e).epaisseurMm = Number(v);
                refaire();
              }
            ),
            h('label', { class: 'autre' }, 'Autre', h('input', { type: 'number', min: '2', max: '50', step: '0.5', value: String(dims.epaisseur / 10), 'data-champ': 'epaisseur', onchange: (ev: Event) => { caissonDe(e).epaisseurMm = Math.max(20, Math.min(500, Math.round(lire(ev) * 10) || 70)); refaire(); } }), 'cm')
          )
        )
      );
      if (e.modele === 'drapeau') {
        const autre = e.drapeau.couleurPotence !== null;
        corps.push(
          this.champ(
            'Écart au mur',
            `La distance entre la façade et le début ${bache ? 'de la bâche' : 'du caisson'} : 10 cm en standard.`,
            h(
              'div',
              { class: 'tailles' },
              h('label', { class: 'autre' }, h('input', { type: 'number', min: '2', max: '100', step: '1', value: String(e.drapeau.ecartMurMm / 10), 'data-champ': 'ecart', onchange: (ev: Event) => { e.drapeau.ecartMurMm = Math.max(20, Math.min(1000, Math.round(lire(ev) * 10) || 100)); refaire(); } }), 'cm')
            )
          ),
          bache ? null : this.champ(
            'Laquage de la potence',
            autre ? 'La potence et ses platines sont laquées d’une autre couleur que le caisson.' : 'La potence et ses platines sont laquées de la couleur du caisson.',
            this.segments(
              [
                { v: 'caisson', libelle: 'Comme le caisson' },
                { v: 'autre', libelle: 'Autre couleur' },
              ],
              autre ? 'autre' : 'caisson',
              (v) => {
                e.drapeau.couleurPotence = v === 'autre' ? '#2b2d31' : null;
                refaire();
              }
            ),
            autre ? this.nuancier('potence', COULEURS_COTES, e.drapeau.couleurPotence as string, (c) => { e.drapeau.couleurPotence = c; refaire(); }) : null
          )
        );
      }
    } else {
      const definirHauteur = (v: number) => {
        e.lettres.hauteurMm = Math.max(30, Math.min(5000, Math.round(v) || 300));
        refaire();
      };
      corps.push(
        this.champ(
          e.dessin.estTexte ? 'Hauteur de lettre' : 'Hauteur de l’enseigne',
          'Une taille approximative suffit. Les dimensions exactes seront vues avec vous.',
          h(
            'div',
            { class: 'tailles' },
            this.segments([200, 300, 400].map((v) => ({ v: String(v), libelle: `${v / 10} cm` })), String(e.lettres.hauteurMm), (v) => definirHauteur(Number(v))),
            h('label', { class: 'autre' }, 'Autre', h('input', { type: 'number', min: '3', max: '500', value: String(e.lettres.hauteurMm / 10), 'data-champ': 'hauteur', onchange: (ev: Event) => definirHauteur(lire(ev) * 10) }), 'cm')
          ),
          h('p', { class: 'cotes' }, 'Votre enseigne mesure environ ', h('strong', null, `${cm(dims.largeur)} × ${cm(dims.hauteur)} cm`), ' (largeur × hauteur).')
        )
      );
      if (ecl === 'bloc') {
        corps.push(this.champ('Épaisseur des lettres', 'Un bloc de plexi diffusant de 3 cm.'));
      } else if (boitier) {
        // lettres boîtiers (ou lettres lumineuses en façade) : tranche profonde
        corps.push(
          this.champ(
            'Épaisseur des lettres',
            'La profondeur des boîtiers : 6 cm en standard.',
            h(
              'div',
              { class: 'tailles' },
              this.segments(TRANCHES_BOITIER.map((v) => ({ v: String(v), libelle: `${v / 10} cm` })), String(e.lettres.epaisseurFaceMm), (v) => {
                e.lettres.epaisseurFaceMm = Number(v);
                refaire();
              }),
              h('label', { class: 'autre' }, 'Autre', h('input', { type: 'number', min: '2', max: '30', step: '0.5', value: String(e.lettres.epaisseurFaceMm / 10), 'data-champ': 'epaisseur', onchange: (ev: Event) => { e.lettres.epaisseurFaceMm = Math.max(20, Math.min(300, Math.round(lire(ev) * 10) || 60)); refaire(); } }), 'cm')
            )
          )
        );
      } else {
        corps.push(
          this.champ(
            'Épaisseur des lettres (en mm)',
            'En PVC. Plus la lettre est épaisse, plus le relief se voit de côté.',
            this.segments([3, 5, 10, 19, 30].map((v) => ({ v: String(v), libelle: String(v) })), String(e.lettres.epaisseurMm), (v) => {
              e.lettres.epaisseurMm = Number(v);
              refaire();
            })
          )
        );
      }
      if (e.source.type === 'fichier') {
        corps.push(
          this.champ(
            'Couleurs',
            null,
            this.segments(
              [
                { v: 'logo', libelle: 'Celles du logo' },
                { v: 'une', libelle: 'Une seule couleur' },
              ],
              e.lettres.couleur ? 'une' : 'logo',
              (v) => {
                e.lettres.couleur = v === 'une' ? '#1d1d1b' : undefined;
                refaire();
              }
            ),
            e.lettres.couleur ? this.nuancier('uni', COULEURS_LETTRES, e.lettres.couleur, (c) => { e.lettres.couleur = c; refaire(); }) : null
          )
        );
      }
      const tranche = e.lettres.tranche;
      const mode = tranche === 'face' ? 'face' : tranche.toLowerCase() === PVC_BLANC ? 'blanc' : 'autre';
      if (ecl !== 'bloc') corps.push(
        this.champ(
          boitier ? 'Côtés des lettres (aluminium laqué)' : 'Côtés des lettres',
          mode === 'blanc' ? (boitier ? 'Les côtés sont laqués en blanc.' : 'Les côtés gardent le blanc de la matière.') : mode === 'face' ? 'Les côtés sont peints de la couleur de la face.' : 'Les côtés sont peints d’une autre couleur.',
          this.segments(
            [
              { v: 'blanc', libelle: 'Blancs' },
              { v: 'face', libelle: 'Comme la face' },
              { v: 'autre', libelle: 'Autre couleur' },
            ],
            mode,
            (v) => {
              e.lettres.tranche = v === 'blanc' ? PVC_BLANC : v === 'face' ? 'face' : '#141414';
              refaire();
            }
          ),
          mode === 'autre' ? this.nuancier('cotes', COULEURS_COTES, tranche, (c) => { e.lettres.tranche = c.toLowerCase() === PVC_BLANC ? '#f2f1ec' : c; refaire(); }) : null
        )
      );
    }

    if (base === 'caisson' && !panneau && !(e.modele === 'drapeau' && e.drapeau.support === 'bache')) {
      const autre = caissonDe(e).couleurChant !== null;
      corps.push(
        this.champ(
          'Côtés du caisson',
          autre ? 'Les côtés sont d’une autre couleur que la face.' : 'Les côtés sont de la couleur de la face.',
          this.segments(
            [
              { v: 'face', libelle: 'Comme la face' },
              { v: 'autre', libelle: 'Autre couleur' },
            ],
            autre ? 'autre' : 'face',
            (v) => {
              caissonDe(e).couleurChant = v === 'autre' ? '#2b2d31' : null;
              refaire();
            }
          ),
          autre ? this.nuancier('chant', COULEURS_COTES, caissonDe(e).couleurChant as string, (c) => { caissonDe(e).couleurChant = c; refaire(); }) : null
        )
      );
      if (ecl === 'face') {
        corps.push(
          this.champ(
            'Profilé',
            caissonDe(e).profileLaque ? 'Le profilé qui tient le plexi est laqué de la couleur des côtés.' : 'Le profilé qui tient le plexi est en aluminium naturel.',
            this.segments(
              [
                { v: 'alu', libelle: 'Aluminium' },
                { v: 'laque', libelle: 'Laqué' },
              ],
              caissonDe(e).profileLaque ? 'laque' : 'alu',
              (v) => {
                caissonDe(e).profileLaque = v === 'laque';
                refaire();
              }
            )
          )
        );
      }
      if (ecl === 'relief') {
        corps.push(
          this.champ(
            'Saillie du relief',
            `${caissonDe(e).saillieMm} mm`,
            h('input', { type: 'range', min: '5', max: '30', step: '1', value: String(caissonDe(e).saillieMm), 'data-champ': 'saillie', oninput: (ev: Event) => { caissonDe(e).saillieMm = Number((ev.target as HTMLInputElement).value); this.etat.refaire(e); }, onchange: () => this.dessiner() })
          )
        );
      }
    }
    const finition = base === 'lettres' ? e.lettres.finition : caissonDe(e).finition;
    if (base !== 'neon') corps.push(
      this.champ(
        'Aspect',
        null,
        this.segments(
          [
            { v: 'mat', libelle: 'Mat' },
            { v: 'brillant', libelle: 'Brillant' },
          ],
          finition,
          (v) => {
            if (base === 'lettres') e.lettres.finition = v;
            else caissonDe(e).finition = v;
            refaire();
          }
        )
      )
    );
    return corps;
  }

  // ---------- panneau ----------

  dessiner(): void {
    this.dessinerPanneau();
    this.dessinerBarre();
    this.gestes.redessiner();
  }

  /** Une nouvelle enseigne ; sur une photo, on demande sur quel mur elle va */
  private ajouterEnseigne(): void {
    this.choix('Une nouvelle enseigne', 'Laissez-vous guider, ou réglez-la vous-même.', [
      { libelle: 'Me guider (quelques questions)', principal: true, action: () => this.creerEnseigne(true) },
      { libelle: 'Partir de rien', action: () => this.creerEnseigne(false) },
    ]);
  }

  private creerEnseigne(guide: boolean): void {
    const etat = this.etat;
    void etat.ajouter({ type: 'texte', texte: 'Deuxième enseigne', police: 'montserrat', graisse: 700, couleur: '#1d1d1b' }).then((nouvelle) => {
      etat.etape = 0;
      this.onglet = 'texte';
      this.dessiner();
      if (guide) {
        this.ouvrirGuide(() => this.placerNouvelle(nouvelle));
        return;
      }
      this.placerNouvelle(nouvelle);
    });
  }

  /** Une enseigne vient d'être ajoutée : où va-t-elle ? */
  private placerNouvelle(nouvelle: Entree): void {
    const etat = this.etat;
    {
      if (!etat.moteur.enModePhoto) {
        this.toast('Nouvelle enseigne ajoutée. Glissez-la sur l’image pour la placer.');
        return;
      }
      this.choix('Où se trouve cette nouvelle enseigne ?', 'Deux enseignes sur des murs différents n’ont pas la même perspective.', [
        { libelle: 'Sur le même mur que la précédente', principal: true, action: () => this.toast('Glissez la nouvelle enseigne à sa place.') },
        {
          libelle: 'Sur un autre mur',
          action: () => {
            etat.changerDeMur(nouvelle, null);
            this.gestes.aligner(true);
            this.dessiner();
            this.actions.rendre();
          },
        },
      ]);
    }
  }

  private dessinerPanneau(): void {
    const etat = this.etat;
    const e = etat.courante;
    const defilement = this.panneau.querySelector('.contenu')?.scrollTop ?? 0;
    // le champ en cours de saisie retrouve le curseur après le redessin
    const actif = document.activeElement as HTMLInputElement | null;
    const champActif = actif && this.panneau.contains(actif) ? actif.getAttribute('data-champ') : null;
    const curseur = champActif && (actif!.type === 'text' || actif!.type === 'search' || actif!.tagName === 'TEXTAREA') ? [actif!.selectionStart, actif!.selectionEnd] : null;
    const saisieRal = champActif?.endsWith('-ral') ? actif!.value : '';
    const enseignes = h(
      'div',
      { class: 'enseignes' },
      etat.entrees.map((x, i) =>
        h(
          'span',
          { class: 'groupe-puce' },
          h(
          'button',
          {
            type: 'button',
            class: 'puce' + (x === e ? ' actif' : '') + (x.calque.visible ? '' : ' masquee'),
            title: x.calque.nom,
            onclick: () => {
              etat.selectionner(x.calque.id);
              this.onglet = x.source.type === 'texte' ? 'texte' : 'fichier';
              this.selecteur = null;
              this.dessiner();
              this.actions.rendre();
            },
          },
          h('b', null, String(i + 1)),
          h('span', null, x.calque.nom)
          ),
          etat.entrees.length > 1
            ? h('button', { type: 'button', class: 'retirer', title: `Supprimer « ${x.calque.nom} »`, 'aria-label': `Supprimer « ${x.calque.nom} »`, onclick: () => { etat.supprimer(x); this.dessiner(); this.actions.rendre(); } }, '×')
            : null
        )
      ),
      h('button', { type: 'button', class: 'puce ajouter', onclick: () => this.ajouterEnseigne() }, '+ Ajouter une enseigne')
    );
    const etapes = h(
      'nav',
      { class: 'etapes' },
      ETAPES.map((nom, i) =>
        h('button', { type: 'button', class: i === etat.etape ? 'actif' : i < etat.etape ? 'faite' : '', onclick: () => { etat.etape = i; this.selecteur = null; this.dessiner(); } }, h('b', null, String(i + 1)), h('span', null, nom))
      )
    );
    let contenu: Enfant[] = [];
    if (e) contenu = [this.etapeEnseigne, this.etapeModele, this.etapeLumiere, this.etapeFinitions][etat.etape].call(this, e);
    const outils =
      e && etat.entrees.length > 1
        ? h(
            'div',
            { class: 'outils-enseigne' },
            h('button', { type: 'button', onclick: () => { e.calque.visible = !e.calque.visible; etat.moteur.majPlacements(); this.actions.rendre(); this.dessiner(); } }, e.calque.visible ? 'Masquer cette enseigne' : 'Afficher cette enseigne'),
            h('button', { type: 'button', onclick: () => { etat.supprimer(e); this.dessiner(); } }, 'Supprimer')
          )
        : null;
    const pied = h(
      'footer',
      null,
      h(
        'div',
        { class: 'pas' },
        h('button', { type: 'button', class: 'secondaire', disabled: etat.etape === 0, onclick: () => { etat.etape--; this.selecteur = null; this.dessiner(); } }, 'Précédent'),
        etat.etape < ETAPES.length - 1
          ? h('button', { type: 'button', class: 'principal', onclick: () => { etat.etape++; this.selecteur = null; this.dessiner(); } }, `Suivant : ${ETAPES[etat.etape + 1]}`)
          : h('button', { type: 'button', class: 'principal', onclick: () => this.ouvrirDevis() }, 'Demander un devis')
      ),
      h('button', { type: 'button', class: 'lien', onclick: () => void this.actions.telecharger() }, 'Télécharger votre simulation'),
      h('p', { class: 'mention reserve' }, 'Maquette à titre d’exemple, sous réserve de faisabilité à vérifier avec nous.'),
      h('p', { class: 'mention' }, 'Sans valeur contractuelle. Dimensions et épaisseurs standard ; le sur-mesure reste toujours possible.'),
      __VERSION_ESSAI__ ? h('p', { class: 'mention version' }, `Version d’essai du ${__VERSION_ESSAI__}`) : null
    );
    this.panneau.replaceChildren(
      h('header', null, h('h1', null, 'Simulateur d’enseigne'), h('p', null, 'Voyez votre enseigne avant de la commander.')),
      enseignes,
      etapes,
      h('section', { class: 'contenu' }, h('h2', null, ETAPES[etat.etape]), contenu, outils),
      pied
    );
    const c = this.panneau.querySelector('.contenu');
    if (c) c.scrollTop = defilement;
    // le nuancier qu'on vient d'ouvrir doit se voir en entier
    if (this.selecteur && this.selecteurVu !== this.selecteur.cle + this.selecteur.onglet) this.panneau.querySelector('.selecteur')?.scrollIntoView({ block: 'nearest' });
    this.selecteurVu = this.selecteur ? this.selecteur.cle + this.selecteur.onglet : '';
    if (champActif) {
      const champ = this.panneau.querySelector(`[data-champ="${champActif}"]`) as HTMLInputElement | null;
      if (champ) {
        if (saisieRal) {
          champ.value = saisieRal;
          champ.dispatchEvent(new Event('input'));
        }
        champ.focus({ preventScroll: true });
        if (curseur && curseur[0] !== null) champ.setSelectionRange(curseur[0], curseur[1]);
      }
    }
  }

  // ---------- barre sous l'image ----------

  private dessinerBarre(): void {
    const etat = this.etat;
    const m = etat.moteur;
    const photo = m.enModePhoto;
    const alignement = this.gestes.alignementActif();
    const effacement = this.gestes.effacementActif();
    const choisirPhoto = (suite: () => void) => this.choisirFichier('image/png,image/jpeg,image/webp', (f) => void this.actions.chargerPhoto(f).then(suite));
    if (effacement) {
      // on ne retouche que la photo : rien d'autre à l'écran
      const peint = !!this.gestes.masquePeint();
      const sortir = () => {
        this.gestes.effacement(false);
        this.dessiner();
        this.actions.rendre();
      };
      this.barre.replaceChildren(
        h(
          'div',
          { class: 'bloc-mur' },
          h('span', null, 'Pinceau'),
          this.segments(
            [
              { v: '12', libelle: 'Fin' },
              { v: '24', libelle: 'Moyen' },
              { v: '44', libelle: 'Large' },
            ],
            String(this.gestes.taillePinceau()),
            (v) => {
              this.gestes.taillePinceau(Number(v));
              this.dessinerBarre();
            }
          )
        ),
        h(
          'div',
          { class: 'seg' },
          h('button', { type: 'button', class: peint ? 'actif' : '', disabled: !peint, onclick: () => void this.effacerZone() }, 'Effacer ce que j’ai peint'),
          h('button', { type: 'button', disabled: !peint, onclick: () => { this.gestes.viderMasque(); this.dessinerBarre(); } }, 'Recommencer')
        ),
        h('div', { class: 'seg' }, h('button', { type: 'button', onclick: sortir }, 'Terminer'))
      );
      this.majHistorique();
      this.aide.textContent = 'Passez le pinceau sur l’ancienne enseigne, puis « Effacer ce que j’ai peint » · Ctrl + Z pour revenir en arrière';
      return;
    }
    const blocs: Enfant[] = [
      this.segments(
        [
          { v: 'neutre', libelle: 'Mur neutre' },
          { v: 'photo', libelle: 'Ma photo' },
        ],
        photo ? 'photo' : 'neutre',
        (v) => {
          if (v === 'neutre') {
            this.gestes.aligner(false);
            this.actions.retirerPhoto();
            this.dessiner();
          } else if (!photo) {
            // la photo déjà réglée revient telle quelle ; sinon on en choisit une
            if (this.actions.reprendrePhoto()) this.dessiner();
            else choisirPhoto(() => { this.dessiner(); this.toast('Glissez l’enseigne à sa place, puis agrandissez-la par les coins.'); });
          }
        }
      ),
      this.segments(
        [
          { v: 'jour', libelle: 'Jour' },
          { v: 'nuit', libelle: 'Nuit' },
        ],
        m.ambiance,
        (v) => etat.definirAmbiance(v)
      ),
    ];
    if (!photo) {
      blocs.push(
        this.segments<Vue>(
          [
            { v: 'face', libelle: 'Face' },
            { v: 'gauche', libelle: 'De trois quarts' },
            { v: 'rasant', libelle: 'De côté' },
            { v: 'dos', libelle: 'De dos' },
          ],
          m.vueLibre ? '' : m.vue,
          (v) => {
            m.definirVue(v);
            this.actions.rendre();
            this.dessinerBarre();
          }
        ),
        h('div', { class: 'seg' }, h('button', { type: 'button', title: 'Éloigner', onclick: () => { m.zoomer(1 / 1.2); this.actions.rendre(); } }, '−'), h('button', { type: 'button', title: 'Rapprocher', onclick: () => { m.zoomer(1.2); this.actions.rendre(); } }, '+')),
        h('div', { class: 'bloc-mur' }, h('span', null, 'Mur'), this.nuancier('mur', COULEURS_MUR, etat.couleurMur, (c) => { etat.definirCouleurMur(c); this.dessinerBarre(); }, null))
      );
    } else {
      const e = etat.courante;
      blocs.push(h('div', { class: 'seg' }, h('button', { type: 'button', onclick: () => choisirPhoto(() => this.dessiner()) }, 'Changer de photo')));
      const aligne = m.murAligne;
      const outilsMur: Enfant[] = [
        h(
          'button',
          {
            type: 'button',
            class: alignement ? 'actif' : '',
            onclick: () => {
              this.gestes.aligner();
              this.dessiner();
              this.actions.rendre();
            },
          },
          alignement ? 'Terminer l’alignement' : aligne ? 'Refaire l’alignement' : 'Photo prise de biais ?'
        ),
      ];
      if (aligne && !alignement) {
        outilsMur.push(
          h(
            'button',
            {
              type: 'button',
              title: 'Annule l’alignement : l’enseigne revient de face',
              onclick: () => {
                m.remettreDeFace(e?.calque.placement);
                m.majPlacements();
                this.dessiner();
                this.actions.rendre();
              },
            },
            'Remettre de face'
          )
        );
      }
      blocs.push(h('div', { class: 'seg' }, outilsMur));
      if (!alignement) {
        blocs.push(
          h(
            'div',
            { class: 'seg' },
            h(
              'button',
              {
                type: 'button',
                title: 'Estompe sur la photo une enseigne déjà en place (résultat approximatif)',
                onclick: () => {
                  this.gestes.effacement(true);
                  this.dessiner();
                  this.actions.rendre();
                },
              },
              'Effacer une ancienne enseigne'
            )
          )
        );
      }
      // plusieurs enseignes : chacune sur son mur
      if (e && etat.entrees.length > 1 && !alignement) {
        const murs = [...new Set(etat.entrees.map((x) => m.murDe(x.calque)))].sort((a, b) => a - b);
        const actuel = m.murDe(e.calque);
        blocs.push(
          h(
            'div',
            { class: 'bloc-mur' },
            h('span', null, 'Cette enseigne est sur'),
            this.segments(
              [...murs.map((id, i) => ({ v: String(id), libelle: `le mur ${i + 1}` })), { v: 'nouveau', libelle: 'un autre mur' }],
              String(actuel),
              (v) => {
                if (v === 'nouveau') {
                  etat.changerDeMur(e, null);
                  this.gestes.aligner(true);
                } else etat.changerDeMur(e, Number(v));
                this.dessiner();
                this.actions.rendre();
              }
            )
          )
        );
      }
    }
    this.barre.replaceChildren(...(blocs.filter(Boolean) as Node[]));
    this.barre.classList.toggle('discrete', alignement);
    this.majHistorique();
    this.aide.textContent = alignement
      ? 'Alignement sur votre façade : glissez les 4 points, puis « Terminer l’alignement ».'
      : photo
        ? m.murAligne
          ? 'Glissez l’enseigne pour la placer · les coins l’agrandissent · elle suit la perspective de votre façade'
          : 'Glissez l’enseigne pour la placer · les coins l’agrandissent · photo prise de biais ? Alignez-la sur votre façade'
        : m.deDos
          ? 'Vue de dos : le mur est retiré pour montrer l’arrière de l’enseigne et ses fixations'
          : etat.entrees.length > 1
            ? 'Maintenez appuyé sur le mur pour tourner tout autour · glissez une enseigne pour la déplacer · molette pour zoomer'
            : 'Maintenez appuyé et glissez pour tourner tout autour de votre enseigne · molette pour zoomer';
  }

  /**
   * Efface de la photo ce que le client a peint au pinceau : la zone est
   * remplacée par la matière du mur qui l'entoure. Tout se passe dans le
   * navigateur. Le résultat est une ESTIMATION (le mur caché est imaginé).
   */
  async effacerZone(): Promise<void> {
    const m = this.etat.moteur;
    const source = m.imagePhoto;
    const peinture = this.gestes.masquePeint();
    if (!source || !peinture) return;
    this.occupe('Effacement en cours…');
    try {
      // on laisse l'écran afficher le message avant de lancer le calcul
      await new Promise((r) => setTimeout(r, 30));
      const k = Math.min(1, 2400 / Math.max(source.largeur, source.hauteur));
      const L = Math.round(source.largeur * k);
      const H = Math.round(source.hauteur * k);
      const toile = document.createElement('canvas');
      toile.width = L;
      toile.height = H;
      toile.getContext('2d', { willReadFrequently: true })!.drawImage(source.image as CanvasImageSource, 0, 0, L, H);
      // la peinture, ramenée à la taille de la photo
      const calque = document.createElement('canvas');
      calque.width = L;
      calque.height = H;
      const ctx = calque.getContext('2d', { willReadFrequently: true })!;
      ctx.drawImage(peinture, 0, 0, L, H);
      const alpha = ctx.getImageData(0, 0, L, H).data;
      const brut = new Uint8Array(L * H);
      for (let i = 0; i < L * H; i++) brut[i] = alpha[i * 4 + 3] > 40 ? 1 : 0;
      // un liseré de sécurité : le bord de l'ancienne enseigne ne doit pas rester
      const marge = Math.max(2, Math.round(Math.max(L, H) * 0.003));
      const large = new Uint8Array(L * H);
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < L; x++) {
          if (!brut[y * L + x]) continue;
          for (let dx = -marge; dx <= marge; dx++) {
            const xx = x + dx;
            if (xx >= 0 && xx < L) large[y * L + xx] = 1;
          }
        }
      }
      const masque = new Uint8Array(L * H);
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < L; x++) {
          if (!large[y * L + x]) continue;
          for (let dy = -marge; dy <= marge; dy++) {
            const yy = y + dy;
            if (yy >= 0 && yy < H) masque[yy * L + x] = 1;
          }
        }
      }
      const { effacerZoneAsync } = await import('../core/photo/effacer');
      const resultat = await effacerZoneAsync(toile, masque, {}, (part) => this.occupe(`Effacement en cours… ${Math.round(part * 100)} %`));
      m.remplacerImagePhoto(resultat, resultat.width, resultat.height);
      this.gestes.viderMasque();
      this.actions.rendre();
      this.dessinerBarre();
    } catch (err) {
      this.toast(err instanceof Error && /trop grande/i.test(err.message) ? 'Cette zone est trop grande : il ne reste pas assez de mur autour pour la remplir.' : 'Cette zone n’a pas pu être effacée.');
    } finally {
      this.occupe(null);
    }
  }

  /** Rafraîchit ce qui dépend de la vue (boutons d'angle, aide, annuler / rétablir) sans toucher au panneau */
  majVue(): void {
    this.dessinerBarre();
  }

  /** Boutons Annuler / Rétablir (en haut de l'image) */
  majHistorique(): void {
    const etat = this.etat;
    this.histo.replaceChildren(
      h('button', { type: 'button', disabled: !etat.peutAnnuler, title: 'Annuler (Ctrl + Z)', onclick: () => this.actions.annuler() }, 'Annuler'),
      h('button', { type: 'button', disabled: !etat.peutRetablir, title: 'Rétablir (Ctrl + Y)', onclick: () => this.actions.retablir() }, 'Rétablir')
    );
  }

  // ---------- devis ----------

  private async ouvrirDevis(): Promise<void> {
    this.occupe('Préparation de votre maquette…');
    let url = '';
    let blob: Blob | null = null;
    try {
      blob = await this.actions.image();
      url = URL.createObjectURL(blob);
    } finally {
      this.occupe(null);
    }
    const resume = this.etat.resume();
    const fermer = () => {
      this.couche.classList.remove('visible');
      this.couche.replaceChildren();
      if (url) URL.revokeObjectURL(url);
    };
    document.dispatchEvent(new CustomEvent('simulateur:devis', { detail: { image: blob, resume } }));
    this.couche.replaceChildren(
      h(
        'div',
        { class: 'fenetre', role: 'dialog', 'aria-label': 'Votre demande de devis' },
        h('h2', null, 'Votre demande de devis'),
        h('img', { src: url, alt: 'Votre maquette' }),
        h('div', { class: 'resume' }, resume.map((bloc) => h('pre', null, bloc))),
        h('p', { class: 'aide-champ' }, 'Sur le site, ce récapitulatif et votre maquette seront joints à votre demande. Nous vous répondrons avec les dimensions et le prix.'),
        h('p', { class: 'mention reserve' }, 'Maquette à titre d’exemple, sous réserve de faisabilité à vérifier avec nous : certaines typographies, trop fines, ne se réalisent pas dans toutes les techniques.'),
        h('div', { class: 'pas' }, h('button', { type: 'button', class: 'secondaire', onclick: fermer }, 'Revenir à la maquette'), h('button', { type: 'button', class: 'principal', onclick: () => void this.actions.telecharger() }, 'Télécharger votre simulation'))
      )
    );
    this.couche.classList.add('visible');
    this.couche.onclick = (ev) => {
      if (ev.target === this.couche) fermer();
    };
  }
}
