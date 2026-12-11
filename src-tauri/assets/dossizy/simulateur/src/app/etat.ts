// ============================================================
// État de l'application : les enseignes du client et leurs réglages
// ============================================================
// Chaque « entrée » = une enseigne : d'où elle vient (texte ou fichier), son
// dessin, son modèle et ses réglages. Le moteur n'en reçoit que le résultat.
// L'état tient aussi l'HISTORIQUE (annuler / rétablir) : une photographie de
// tout ce que le client a réglé, prise après chaque changement.
import { type Dessin, clarte } from '../core/dessin';
import { type ModeImage, importerFichier, typeDeFichier } from '../core/import/fichier';
import { chargerPolice, texteVersDessin } from '../core/import/texte';
import { APPOINT_DEFAUT, type OptionsAppoint, poserAppoint } from '../core/produits/appoint';
import { CAISSON_DEFAUT, EPAISSEUR_CAISSON, type OptionsCaisson, caisson, fondDuDessin, zonesParDefaut } from '../core/produits/caisson';
import { BACHE, DRAPEAU_DEFAUT, type OptionsDrapeau, drapeau } from '../core/produits/drapeau';
import { aire, decaler, transformer, unir } from '../core/geometrie/polygones';
import { LETTRES_DEFAUT, type OptionsLettres, lettresRelief } from '../core/produits/lettresRelief';
import { LIBELLES_FIXATION } from '../core/produits/fixations';
import { NEON_DEFAUT, type OptionsNeon, TEINTES_NEON, neon } from '../core/produits/neon';
import type { Enseigne } from '../core/produits/types';
import type { Ambiance, Calque, EtatVue, Moteur } from '../core/scene/Moteur';
import { type Eclairage, type Modele, type Proposition, eclairagesParDefaut, nomEclairage, produit } from './catalogue';
import { nomCouleur } from './couleurs';

export type { Eclairage, Modele } from './catalogue';

export interface PoliceDispo {
  id: string;
  nom: string;
  categorie: string;
  fichiers: { graisse: number; fichier: string }[];
}

export type Source =
  | { type: 'texte'; texte: string; police: string; graisse: number; couleur: string }
  | { type: 'fichier'; nom: string; blob: Blob; mode: ModeImage; estImage: boolean; interieurPlein?: boolean; /** page du PDF / plan de travail du .ai */ page?: number };

export interface Entree {
  calque: Calque;
  source: Source;
  dessin: Dessin;
  modele: Modele;
  lettres: OptionsLettres;
  caisson: OptionsCaisson;
  /** enseigne drapeau : sa potence, son écart au mur, et SON caisson (ses dimensions ne sont pas celles d'un caisson de façade) */
  drapeau: OptionsDrapeau;
  /** néon : tracé, couleurs, support */
  neon: OptionsNeon;
  /** éclairage extérieur (rampe, spots) : réglages communs à tous les produits */
  appoint: OptionsAppoint;
  /** type d'éclairage choisi pour chaque produit (on retrouve son choix en revenant sur un produit) */
  eclairages: Record<Modele, Eclairage>;
}

export const RACINE_POLICES = '/polices/';

/** Les réglages de caisson d'une entrée : ceux de son enseigne drapeau, ou ceux de son caisson de façade */
export function caissonDe(e: Entree): OptionsCaisson {
  return e.modele === 'drapeau' ? e.drapeau.caisson : e.caisson;
}

interface Instantane {
  cle: string;
  entrees: {
    id: number;
    nom: string;
    visible: boolean;
    mur?: number;
    placement: Calque['placement'];
    source: Source;
    dessin: Dessin;
    modele: Modele;
    lettres: OptionsLettres;
    caisson: OptionsCaisson;
    drapeau: OptionsDrapeau;
    neon: OptionsNeon;
    appoint: OptionsAppoint;
    eclairages: Record<Modele, Eclairage>;
  }[];
  selection: number;
  ambiance: Ambiance;
  couleurMur: string;
  vue: EtatVue;
}

export class Etat {
  entrees: Entree[] = [];
  selection = 0;
  etape = 0;
  polices: PoliceDispo[] = [];
  couleurMur = '#e9e6df';
  private prochainId = 1;
  /** appelé après chaque changement qui touche l'image */
  surImage: () => void = () => {};
  /** appelé après chaque changement qui touche le panneau */
  surPanneau: () => void = () => {};
  /** appelé quand la photo de fond a changé (le cadre de l'image doit suivre) */
  surPhoto: () => void = () => {};

  /** la photo et tout ce qui y a été réglé, gardés pendant qu'on regarde le mur neutre */
  private photoGardee: { vue: EtatVue; placements: Map<number, Calque['placement']>; murs: Map<number, number | undefined> } | null = null;
  /** disposition des enseignes en vue neutre, gardée pendant qu'on travaille sur la photo */
  private placementsNeutres = new Map<number, Calque['placement']>();

  private historique: Instantane[] = [];
  private rang = -1;
  private gele = false;
  private identites = new WeakMap<object, number>();
  private prochaineIdentite = 1;

  constructor(readonly moteur: Moteur) {}

  get courante(): Entree | null {
    return this.entrees.find((e) => e.calque.id === this.selection) ?? null;
  }

  /** Sélectionne une enseigne ; sur une photo, les gestes passent sur SON mur */
  selectionner(id: number): void {
    this.selection = id;
    const e = this.courante;
    if (e && this.moteur.enModePhoto) this.moteur.activerMur(this.moteur.murDe(e.calque));
  }

  async chargerPolices(): Promise<void> {
    const r = await fetch(RACINE_POLICES + 'polices.json');
    this.polices = (await r.json()) as PoliceDispo[];
  }

  urlPolice(id: string, graisse: number): string {
    const p = this.polices.find((x) => x.id === id);
    const f = p?.fichiers.find((x) => x.graisse === graisse) ?? p?.fichiers[0];
    return RACINE_POLICES + (f?.fichier ?? `${id}/${id}-latin-400-normal.woff`);
  }

  private async lireSource(s: Source): Promise<Dessin> {
    if (s.type === 'texte') {
      const police = await chargerPolice(this.urlPolice(s.police, s.graisse));
      return texteVersDessin(police, s.texte.trim() || 'Votre enseigne', { couleur: s.couleur });
    }
    return importerFichier(s.blob, s.nom, s.mode, !!s.interieurPlein, s.page ?? 1);
  }

  /** L'éclairage en cours d'une entrée (celui de son produit) */
  eclairage(e: Entree): Eclairage {
    // une bâche n'est jamais lumineuse
    if (e.modele === 'drapeau' && e.drapeau.support === 'bache') return 'aucun';
    return e.eclairages[e.modele] ?? 'aucun';
  }

  /** Enseigne drapeau : caisson double face ou bâche. La bâche a ses formats et sa potence noire ou blanche. */
  choisirSupportDrapeau(e: Entree, support: 'caisson' | 'bache'): void {
    e.drapeau.support = support;
    if (support === 'bache') {
      const c = e.drapeau.caisson;
      if (c.hauteurMm < BACHE.hauteurMin || c.hauteurMm > BACHE.hauteurMax) c.hauteurMm = BACHE.hauteurDefaut;
      if (c.largeurMm !== null && (c.largeurMm < BACHE.largeurMin || c.largeurMm > BACHE.largeurMax)) c.largeurMm = BACHE.largeurDefaut;
      if (e.drapeau.couleurPotence !== BACHE.noire && e.drapeau.couleurPotence !== BACHE.blanche) e.drapeau.couleurPotence = BACHE.noire;
    } else if (e.drapeau.couleurPotence === BACHE.noire || e.drapeau.couleurPotence === BACHE.blanche) {
      // la potence d'un caisson est laquée de sa couleur, sauf choix contraire
      e.drapeau.couleurPotence = null;
    }
  }

  /**
   * Faisabilité : une lettre LUMINEUSE s'usine avec au moins 2 cm de matière
   * par zone (consigne de Jordan, 12/11/2026). Vrai si des parties du dessin,
   * à la taille commandée, sont plus fines : on le signale, l'atelier vérifie.
   */
  partiesFines(e: Entree): boolean {
    if (produit(e.modele).base !== 'lettres') return false;
    const ecl = this.eclairage(e);
    if (ecl !== 'retro' && ecl !== 'face' && ecl !== 'faceRetro' && ecl !== 'bloc') return false;
    const k = e.lettres.hauteurMm / Math.max(1e-6, e.dessin.hauteurRef);
    const tout = unir(...e.dessin.pieces.map((p) => transformer(p.regions, k)));
    const a = aire(tout);
    if (a <= 0) return false;
    // ouverture de 1 cm : ce qui disparaît fait moins de 2 cm de large (les angles vifs ne pèsent presque rien)
    const reste = aire(decaler(decaler(tout, -10), 10));
    return reste < a * 0.95;
  }

  /** Fabrique l'enseigne d'une entrée d'après ses réglages */
  private fabriquer(e: Entree): Enseigne {
    const ecl = this.eclairage(e);
    let enseigne: Enseigne;
    if (produit(e.modele).base === 'lettres') {
      // Lettres pleines, en boîtier ou en bloc lumineux : une seule recette. La
      // construction suit les réglages (épaisseur choisie, éclairage), pas un nom de produit.
      enseigne = lettresRelief(e.dessin, {
        ...e.lettres,
        eclairage: ecl === 'retro' || ecl === 'face' || ecl === 'faceRetro' || ecl === 'bloc' ? ecl : 'aucun',
        // un bloc lumineux se pose à plat ; il n'a pas d'entretoises visibles
        fixation: ecl === 'bloc' ? 'aplat' : e.lettres.fixation,
        couleur: e.source.type === 'texte' ? e.source.couleur : e.lettres.couleur,
      });
    } else if (e.modele === 'neon') {
      // Néon : le tube suit le contour ou le cœur des traits ; allumé ou éteint
      enseigne = neon(e.dessin, { ...e.neon, allume: ecl !== 'aucun' });
    } else if (e.modele === 'drapeau') {
      // Enseigne drapeau : deux faces de caisson dos à dos, sur potence
      const mode = ecl === 'face' ? 'lumineux' : ecl === 'aplat' ? 'aplat' : ecl === 'relief' ? 'relief' : 'nonLumineux';
      enseigne = drapeau(e.dessin, { ...e.drapeau, caisson: { ...e.drapeau.caisson, mode, panneau: false, pose: 'aplat' } });
    } else {
      // Caisson ou panneau : la même recette, le panneau n'est que la plaque de face
      // (une plaque ne s'éclaire pas de l'intérieur).
      const mode = ecl === 'face' ? 'lumineux' : ecl === 'aplat' ? 'aplat' : ecl === 'relief' ? 'relief' : 'nonLumineux';
      const panneau = e.caisson.panneau && mode === 'nonLumineux';
      enseigne = caisson(e.dessin, { ...e.caisson, mode, panneau, profondeurMm: e.caisson.epaisseurMm ?? (mode === 'nonLumineux' ? EPAISSEUR_CAISSON.nonLumineux : EPAISSEUR_CAISSON.lumineux) });
    }
    if (ecl === 'rampe' || ecl === 'spots') poserAppoint(enseigne, { ...e.appoint, type: ecl });
    return enseigne;
  }

  private nomDe(s: Source): string {
    return s.type === 'texte' ? s.texte.split('\n')[0].trim() || 'Texte' : s.nom.replace(/\.[^.]+$/, '');
  }

  async ajouter(source: Source, modele?: Modele): Promise<Entree> {
    const dessin = await this.lireSource(source);
    // un logo qui a un fond se prête au caisson ; un texte, aux lettres découpées
    const choix: Modele = modele ?? (source.type === 'fichier' && fondDuDessin(dessin) ? 'caisson' : 'lettres');
    const decalage = this.entrees.length ? this.moteur.emprise().minY - 260 : 0;
    const e: Entree = {
      calque: {
        id: this.prochainId++,
        nom: this.nomDe(source),
        enseigne: null as never,
        placement: { x: 0, y: decalage, echelle: 1, rotation: 0 },
        visible: true,
        mur: this.moteur.enModePhoto ? this.moteur.murActif : undefined,
      },
      source,
      dessin,
      modele: choix,
      lettres: { ...LETTRES_DEFAUT },
      caisson: { ...CAISSON_DEFAUT },
      drapeau: { ...DRAPEAU_DEFAUT, caisson: { ...DRAPEAU_DEFAUT.caisson } },
      neon: { ...NEON_DEFAUT, zones2: [] },
      appoint: { ...APPOINT_DEFAUT },
      eclairages: eclairagesParDefaut(),
    };
    e.calque.enseigne = this.fabriquer(e);
    if (this.entrees.length) {
      // sous les enseignes déjà là, à la même taille qu'elles sur une photo
      const voisine = this.courante ?? this.entrees[0];
      e.calque.placement.echelle = this.moteur.enModePhoto ? voisine.calque.placement.echelle : 1;
      e.calque.placement.x = this.moteur.enModePhoto ? voisine.calque.placement.x : 0;
      e.calque.placement.y = decalage - ((e.calque.enseigne.boite.maxY - e.calque.enseigne.boite.minY) / 2) * e.calque.placement.echelle;
    }
    this.entrees.push(e);
    this.selection = e.calque.id;
    this.envoyer(true);
    return e;
  }

  /** Relit la source (texte modifié, autre police, autre lecture d'image) puis refabrique */
  async relire(e: Entree): Promise<void> {
    e.dessin = await this.lireSource(e.source);
    e.calque.nom = this.nomDe(e.source);
    e.caisson.zones = null;
    e.drapeau.caisson.zones = null;
    e.neon.zones2 = [];
    this.refaire(e);
  }

  /** Refabrique l'enseigne après un changement de réglage */
  refaire(e: Entree): void {
    const ancienne = e.calque.enseigne;
    e.calque.enseigne = this.fabriquer(e);
    this.envoyer(false);
    for (const j of ancienne.jetables) j.dispose();
  }

  supprimer(e: Entree): void {
    this.entrees = this.entrees.filter((x) => x !== e);
    this.selectionner(this.entrees[this.entrees.length - 1]?.calque.id ?? 0);
    this.envoyer(true);
    for (const j of e.calque.enseigne.jetables) j.dispose();
  }

  private envoyer(recadrer: boolean): void {
    const orbite = { ...this.moteur.orbite };
    const libre = this.moteur.vueLibre;
    this.moteur.definirCalques(this.entrees.map((e) => e.calque));
    if (!recadrer) {
      Object.assign(this.moteur.orbite, orbite);
      this.moteur.vueLibre = libre;
    }
    this.moteur.cadrer();
    this.surImage();
  }

  /** Dimensions hors tout de l'enseigne telle qu'elle est réglée, en mm (largeur, hauteur, épaisseur) */
  dimensions(e: Entree): { largeur: number; hauteur: number; epaisseur: number; plaques: number; plaqueL: number; plaqueH: number; jointsPropres: boolean } {
    const b = e.calque.enseigne.boite;
    const infos = e.calque.enseigne.infos;
    // une enseigne drapeau n'a que sa tranche contre le mur : ses dimensions sont celles de ses faces
    const drapeauOk = e.modele === 'drapeau';
    return {
      largeur: drapeauOk ? Number(infos.largeur ?? 0) : Math.round(b.maxX - b.minX),
      hauteur: drapeauOk ? Number(infos.hauteur ?? 0) : Math.round(b.maxY - b.minY),
      epaisseur: Number(infos.epaisseur ?? 0),
      // un support plus grand qu'une plaque (3050 × 1500 mm) est fait de plusieurs plaques
      plaques: Number(infos.plaques ?? 1),
      plaqueL: Number(infos.plaqueL ?? 0),
      plaqueH: Number(infos.plaqueH ?? 0),
      // vrai si aucun joint ne coupe le visuel
      jointsPropres: String(infos.jointsPropres ?? 'oui') === 'oui',
    };
  }

  /** Zones lumineuses effectives d'un caisson (choix du client, sinon proposition) */
  zones(e: Entree): number[] {
    return caissonDe(e).zones ?? zonesParDefaut(e.dessin);
  }

  definirAmbiance(a: Ambiance): void {
    this.moteur.definirAmbiance(a);
    this.surImage();
    this.surPanneau();
  }

  definirCouleurMur(c: string): void {
    this.couleurMur = c;
    this.moteur.definirCouleurMur(c);
    this.surImage();
  }

  /**
   * Choisit le type d'éclairage. Un éclairage ne se juge pas en plein jour :
   * on passe en nuit. Renvoie vrai si la vue a changé.
   */
  choisirEclairage(e: Entree, type: Eclairage): boolean {
    e.eclairages[e.modele] = type;
    // un support qui s'éclaire de l'intérieur est forcément un caisson, pas une plaque
    if (type === 'face' || type === 'aplat' || type === 'relief') e.caisson.panneau = false;
    let change = false;
    if (type !== 'aucun' && this.moteur.ambiance === 'jour') {
      this.moteur.definirAmbiance('nuit');
      change = true;
    }
    this.refaire(e);
    return change;
  }

  /**
   * Applique ce que le questionnaire de départ propose : la forme, l'éclairage et
   * les réglages qui vont avec. Renvoie vrai si la vue est passée en nuit.
   */
  async appliquerProposition(e: Entree, p: Proposition): Promise<boolean> {
    e.modele = p.modele;
    if (p.modele === 'lettres') e.lettres.genre = p.boitier ? 'boitier' : 'decoupe';
    else if (p.modele === 'caisson') e.caisson.panneau = !!p.plaque;
    else if (p.modele === 'neon' && p.neon) {
      e.neon.trace = p.neon.trace;
      e.neon.support = p.neon.support;
    } else if (p.modele === 'drapeau' && p.drapeau) {
      this.choisirSupportDrapeau(e, p.drapeau.support);
      e.drapeau.potence = p.drapeau.potence;
    }
    // Une face qui s'allume doit être claire : un texte resté noir ne montrerait aucune lumière.
    const faceLumineuse = p.eclairage === 'face' || p.eclairage === 'faceRetro' || p.eclairage === 'bloc';
    if (p.modele === 'lettres' && faceLumineuse && e.source.type === 'texte' && clarte(e.source.couleur) < 0.06) {
      e.source = { ...e.source, couleur: '#ffffff' };
      await this.relire(e);
    }
    return this.choisirEclairage(e, p.eclairage);
  }

  /** Sur une photo : met l'enseigne sur un autre mur (`null` = un nouveau mur). Renvoie l'identifiant du mur. */
  changerDeMur(e: Entree, mur: number | null): number {
    const id = mur ?? this.moteur.ajouterMur();
    e.calque.mur = id;
    this.moteur.activerMur(id);
    this.moteur.majPlacements();
    this.surImage();
    return id;
  }

  // ---------- mur neutre ↔ photo : rien ne se perd ----------

  /** À appeler juste avant de poser une photo : la disposition de la vue neutre est mise de côté */
  memoriserNeutre(): void {
    if (this.moteur.enModePhoto) return;
    this.placementsNeutres = new Map(this.entrees.map((e) => [e.calque.id, { ...e.calque.placement }]));
  }

  /** Une nouvelle photo remplace celle qui était gardée */
  oublierPhoto(): void {
    this.photoGardee = null;
  }

  get aUnePhotoGardee(): boolean {
    return this.photoGardee !== null;
  }

  /**
   * Retour au mur neutre. La photo n'est PAS perdue : elle est gardée avec ses
   * murs, leurs alignements, ce qui y a été effacé et la place de chaque
   * enseigne ; « Ma photo » la retrouve telle quelle.
   */
  quitterPhoto(): void {
    const m = this.moteur;
    if (!m.enModePhoto) return;
    this.photoGardee = {
      vue: m.etatVue(),
      placements: new Map(this.entrees.map((e) => [e.calque.id, { ...e.calque.placement }])),
      murs: new Map(this.entrees.map((e) => [e.calque.id, e.calque.mur])),
    };
    m.definirPhoto(null);
    // les enseignes reprennent leur disposition de vue neutre ; celles nées sur la photo se rangent dessous
    let bas = 0;
    for (const e of this.entrees) {
      const connu = this.placementsNeutres.get(e.calque.id);
      const h = e.calque.enseigne.boite.maxY - e.calque.enseigne.boite.minY;
      e.calque.placement = connu ? { ...connu } : { x: 0, y: bas - 260 - h / 2, echelle: 1, rotation: 0 };
      bas = Math.min(bas, e.calque.placement.y - (h / 2) * e.calque.placement.echelle);
    }
    m.majPlacements();
    m.cadrer();
  }

  /** Revient sur la photo gardée, avec tous ses réglages. Renvoie faux s'il n'y en a pas. */
  reprendrePhoto(): boolean {
    const g = this.photoGardee;
    const m = this.moteur;
    if (!g || m.enModePhoto) return false;
    this.memoriserNeutre();
    m.restaurerVue(g.vue);
    const voisine = this.entrees.find((e) => g.placements.has(e.calque.id));
    for (const e of this.entrees) {
      const connu = g.placements.get(e.calque.id);
      // une enseigne ajoutée entre-temps se pose à côté d'une enseigne déjà placée sur la photo
      const repere = voisine ? g.placements.get(voisine.calque.id)! : null;
      e.calque.placement = connu ? { ...connu } : repere ? { ...repere, y: repere.y - 300 * repere.echelle } : e.calque.placement;
      e.calque.mur = g.murs.get(e.calque.id) ?? m.murActif;
    }
    this.photoGardee = null;
    const courante = this.courante;
    if (courante) m.activerMur(m.murDe(courante.calque));
    m.majPlacements();
    return true;
  }

  // ---------- annuler / rétablir ----------

  private identite(o: object | null | undefined): number {
    if (!o) return 0;
    let n = this.identites.get(o);
    if (!n) {
      n = this.prochaineIdentite++;
      this.identites.set(o, n);
    }
    return n;
  }

  private instantane(): Instantane {
    const vue = this.moteur.etatVue();
    const entrees = this.entrees.map((e) => ({
      id: e.calque.id,
      nom: e.calque.nom,
      visible: e.calque.visible,
      mur: e.calque.mur,
      placement: { ...e.calque.placement },
      source: { ...e.source },
      dessin: e.dessin,
      modele: e.modele,
      lettres: { ...e.lettres },
      caisson: { ...e.caisson, zones: e.caisson.zones ? [...e.caisson.zones] : null },
      neon: { ...e.neon, zones2: [...e.neon.zones2] },
      drapeau: { ...e.drapeau, caisson: { ...e.drapeau.caisson, zones: e.drapeau.caisson.zones ? [...e.drapeau.caisson.zones] : null } },
      appoint: { ...e.appoint },
      eclairages: { ...e.eclairages },
    }));
    const cle = JSON.stringify({
      e: entrees.map((x) => ({ ...x, dessin: this.identite(x.dessin), source: { ...x.source, blob: x.source.type === 'fichier' ? this.identite(x.source.blob) : 0 } })),
      s: this.selection,
      a: this.moteur.ambiance,
      m: this.couleurMur,
      v: { ...vue, photo: this.identite(vue.photo?.image as object | undefined) },
    });
    return { cle, entrees, selection: this.selection, ambiance: this.moteur.ambiance, couleurMur: this.couleurMur, vue };
  }

  /** Enregistre l'état présent dans l'historique, s'il a changé */
  noter(): void {
    if (this.gele) return;
    const i = this.instantane();
    if (this.rang >= 0 && this.historique[this.rang].cle === i.cle) return;
    this.historique.length = this.rang + 1;
    this.historique.push(i);
    if (this.historique.length > 80) this.historique.shift();
    this.rang = this.historique.length - 1;
  }

  get peutAnnuler(): boolean {
    return this.rang > 0;
  }
  get peutRetablir(): boolean {
    return this.rang < this.historique.length - 1;
  }

  annuler(): boolean {
    this.noter();
    if (!this.peutAnnuler) return false;
    this.restaurer(this.historique[--this.rang]);
    return true;
  }

  retablir(): boolean {
    if (!this.peutRetablir) return false;
    this.restaurer(this.historique[++this.rang]);
    return true;
  }

  private restaurer(i: Instantane): void {
    this.gele = true;
    try {
      const anciennes = this.entrees.map((e) => e.calque.enseigne);
      const photoAvant = this.moteur.etatVue().photo?.image ?? null;
      this.moteur.restaurerVue(i.vue);
      this.entrees = i.entrees.map((x) => {
        const e: Entree = {
          calque: { id: x.id, nom: x.nom, enseigne: null as never, placement: { ...x.placement }, visible: x.visible, mur: x.mur },
          source: { ...x.source },
          dessin: x.dessin,
          modele: x.modele,
          lettres: { ...x.lettres },
          caisson: { ...x.caisson, zones: x.caisson.zones ? [...x.caisson.zones] : null },
          neon: { ...x.neon, zones2: [...x.neon.zones2] },
          drapeau: { ...x.drapeau, caisson: { ...x.drapeau.caisson, zones: x.drapeau.caisson.zones ? [...x.drapeau.caisson.zones] : null } },
          appoint: { ...x.appoint },
          eclairages: { ...x.eclairages },
        };
        e.calque.enseigne = this.fabriquer(e);
        return e;
      });
      this.selection = this.entrees.some((e) => e.calque.id === i.selection) ? i.selection : (this.entrees[0]?.calque.id ?? 0);
      this.couleurMur = i.couleurMur;
      this.moteur.definirCouleurMur(i.couleurMur);
      this.moteur.definirAmbiance(i.ambiance);
      if ((i.vue.photo?.image ?? null) !== photoAvant) this.surPhoto();
      this.envoyer(false);
      for (const en of anciennes) for (const j of en.jetables) j.dispose();
    } finally {
      this.gele = false;
    }
    this.surPanneau();
  }

  /** Résumé pour le devis */
  resume(): string[] {
    return this.entrees.map((e, i) => {
      const lignes = [`Enseigne ${i + 1} — ${e.calque.nom}`];
      if (e.source.type === 'texte') {
        const police = this.polices.find((p) => p.id === (e.source as { police: string }).police)?.nom ?? '';
        lignes.push(`Texte « ${e.source.texte.replace(/\n/g, ' / ')} », police ${police}, couleur ${nomCouleur(e.source.couleur)}`);
      } else lignes.push(`Fichier fourni : ${e.source.nom}${e.dessin.pages && e.dessin.pages > 1 ? ` (page ${e.dessin.page ?? 1} sur ${e.dessin.pages})` : ''}`);
      const ecl = this.eclairage(e);
      const p = produit(e.modele);
      const dims = this.dimensions(e);
      const plaque = String(e.calque.enseigne.infos.plaque ?? '') === 'oui';
      if (p.base === 'lettres') {
        const fixation = ecl === 'bloc' ? 'aplat' : (ecl === 'retro' || ecl === 'faceRetro') && e.lettres.fixation === 'aplat' ? 'entretoises' : e.lettres.fixation;
        const genre = String(e.calque.enseigne.infos.genre ?? '');
        lignes.push(genre === 'bloc LED' ? `Bloc de plexi diffusant, ${dims.epaisseur} mm` : genre === 'boîtier' ? `Lettres boîtiers (face plexi, côtés en aluminium laqué), épaisseur ${dims.epaisseur} mm` : `Lettres découpées, ${dims.epaisseur} mm`);
        lignes.push(`Pose : ${LIBELLES_FIXATION[fixation].toLowerCase()}${fixation === 'lisses' || fixation === 'entretoisesSurLisses' ? `, lisses ${nomCouleur(e.lettres.lisses?.couleurLisse ?? '#9aa0a6')}` : ''}`);
        if (e.source.type === 'fichier' && e.lettres.couleur) lignes.push(`Une seule couleur : ${nomCouleur(e.lettres.couleur)}`);
        if (genre !== 'bloc LED') lignes.push(`Côtés des lettres : ${e.lettres.tranche === 'face' ? 'comme la face' : nomCouleur(e.lettres.tranche)}`);
        if (e.dessin.estTexte) lignes.push(`Hauteur de lettre souhaitée : environ ${e.lettres.hauteurMm} mm`);
        lignes.push(`Dimensions hors tout : environ ${dims.largeur} × ${dims.hauteur} mm (largeur × hauteur)`);
      } else if (e.modele === 'neon') {
        const i = e.calque.enseigne.infos;
        const teinte = (c: string) => TEINTES_NEON.find((t) => t.couleur === c)?.nom.toLowerCase() ?? nomCouleur(c);
        lignes.push(`Néon LED souple, tube de ${String(i.diametreTubeMm ?? 10.6).replace('.', ',')} mm, ${e.neon.trace === 'contour' ? 'qui fait le tour des lettres' : 'd’un seul trait'}`);
        lignes.push(`Couleur : ${teinte(e.neon.couleur)}${e.neon.couleur2 ? `, et ${teinte(e.neon.couleur2)} sur les parties choisies` : ''}`);
        lignes.push(`Longueur de tube : environ ${(Number(i.longueurTubeMm ?? 0) / 1000).toFixed(1).replace('.', ',')} m`);
        lignes.push(
          e.neon.support === 'aucun'
            ? 'Sans plaque : tube fixé directement au mur'
            : `Plaque de plexi ${e.neon.couleurPlaque === 'transparent' ? 'transparent' : nomCouleur(e.neon.couleurPlaque)} de ${e.neon.epaisseurPlaqueMm} mm, ${e.neon.support === 'forme' ? 'découpée à la forme' : 'rectangulaire'}, ${e.neon.filins ? 'suspendue par deux filins d’acier' : e.neon.entretoises ? 'sur entretoises' : 'plaquée au mur'}`
        );
        lignes.push(`Dimensions hors tout : environ ${dims.largeur} × ${dims.hauteur} mm (largeur × hauteur)`);
      } else if (e.modele === 'drapeau') {
        if (e.drapeau.support === 'bache') {
          lignes.push('Enseigne drapeau en bâche : impression recto-verso sur bâche opaque (blockout), tendue entre deux tubes ronds Ø 30 mm');
          lignes.push(`Potence ${e.drapeau.couleurPotence === BACHE.blanche ? 'blanche' : 'noire'}, base ronde vissée au mur ; écart au mur ${e.drapeau.ecartMurMm} mm`);
          lignes.push(`Couleur de fond de la bâche : ${nomCouleur(String(e.calque.enseigne.infos.couleur ?? '#f2f1ec'))}`);
          lignes.push(`Dimensions de la bâche (zone visible) : ${dims.largeur} × ${dims.hauteur} mm (largeur × hauteur)`);
        } else {
          lignes.push(`Enseigne drapeau : caisson double face ${ecl === 'face' ? 'lumineux, faces plexi diffusant' : ecl === 'aplat' || ecl === 'relief' ? `lumineux, ajourage ${ecl === 'relief' ? 'relief' : 'à plat'}` : 'non lumineux'}`);
          lignes.push(`${e.drapeau.potence === 'deuxTubes' ? 'Deux potences (haut et bas)' : 'Une potence centrale'}, platines vissées au mur, laquées ${e.drapeau.couleurPotence ? nomCouleur(e.drapeau.couleurPotence) : 'de la couleur du caisson'} ; écart au mur ${e.drapeau.ecartMurMm} mm`);
          lignes.push(`Couleur du caisson : ${nomCouleur(String(e.calque.enseigne.infos.couleur ?? '#f2f1ec'))}${e.drapeau.caisson.couleurChant ? `, côtés ${nomCouleur(e.drapeau.caisson.couleurChant)}` : ''}`);
          lignes.push(`Dimensions de chaque face : ${dims.largeur} × ${dims.hauteur} mm (largeur × hauteur), épaisseur ${dims.epaisseur} mm`);
        }
      } else if (plaque) {
        lignes.push(`Panneau en composite aluminium de 3 mm, ${e.caisson.pose === 'entretoises' ? `décollé du mur sur entretoises Ø 12 mm ${e.caisson.couleurEntretoises ? 'peintes ' + nomCouleur(e.caisson.couleurEntretoises) : 'chromées'}` : 'posé à plat contre le mur'}`);
        lignes.push(`Couleur du panneau : ${nomCouleur(String(e.calque.enseigne.infos.couleur ?? '#f2f1ec'))}`);
        lignes.push(`Dimensions du panneau : ${dims.largeur} × ${dims.hauteur} mm (largeur × hauteur)`);
      } else {
        lignes.push(ecl === 'face' ? 'Caisson lumineux, face plexi diffusant' : ecl === 'aplat' || ecl === 'relief' ? `Caisson lumineux, ajourage ${ecl === 'relief' ? 'relief' : 'à plat'}` : 'Caisson non lumineux');
        lignes.push(`Couleur du caisson : ${nomCouleur(String(e.calque.enseigne.infos.couleur ?? '#f2f1ec'))}${e.caisson.couleurChant ? `, côtés ${nomCouleur(e.caisson.couleurChant)}` : ''}`);
        lignes.push(`Dimensions du caisson : ${dims.largeur} × ${dims.hauteur} mm (largeur × hauteur), épaisseur ${dims.epaisseur} mm`);
      }
      const reliefs = p.base === 'caisson' && !(e.modele === 'drapeau' && e.drapeau.support === 'bache') && ecl !== 'face' && ecl !== 'aplat' && ecl !== 'relief' ? (caissonDe(e).reliefs ?? []).length : 0;
      if (reliefs) lignes.push(`${reliefs} partie${reliefs > 1 ? 's' : ''} en relief (PVC découpé de ${caissonDe(e).epaisseurReliefMm ?? 10} mm, collé sur la face) ; le reste en adhésif`);
      if (ecl === 'face' && p.base === 'caisson') lignes.push(`Profilé ${caissonDe(e).profileLaque ? 'laqué' : 'en aluminium naturel'}`);
      if (e.modele === 'caisson' && dims.plaques > 1) lignes.push(`Fabriqué en ${dims.plaques} plaques (la plus grande : ${dims.plaqueL} × ${dims.plaqueH} mm ; plaque maxi 3050 × 1500 mm)${dims.jointsPropres ? ', joints entre les lettres' : ''}`);
      lignes.push(`Éclairage : ${nomEclairage(e.modele, ecl)}`);
      if (this.partiesFines(e)) lignes.push('À vérifier : des parties des lettres font moins de 2 cm de large, le minimum pour une lettre lumineuse');
      if (ecl !== 'aucun') {
        const lumiere = ecl === 'rampe' || ecl === 'spots' ? e.appoint.couleurLumiere : p.base === 'lettres' ? e.lettres.couleurHalo : caissonDe(e).couleurLumiere;
        lignes.push(`Couleur de la lumière : ${nomCouleur(lumiere)}${ecl === 'spots' ? `, ${e.appoint.nbSpots} spot${e.appoint.nbSpots > 1 ? 's' : ''}` : ''}`);
      }
      if (p.base !== 'neon') lignes.push(`Aspect : ${(p.base === 'lettres' ? e.lettres.finition : caissonDe(e).finition) === 'mat' ? 'mat' : 'brillant'}`);
      return lignes.join('\n');
    });
  }
}

export { typeDeFichier };
