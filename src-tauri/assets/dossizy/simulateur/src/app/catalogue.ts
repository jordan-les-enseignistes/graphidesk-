// ============================================================
// Catalogue des produits
// ============================================================
// Un PRODUIT, ici, est une FORME d'enseigne — pas un nom de fabrication. Des
// lettres boîtiers ou des lettres bloc LED sont des lettres découpées réglées
// autrement (épaisseur, éclairage) ; un panneau est un support rectangulaire
// réduit à sa plaque. Le client ne connaît pas ces noms : il choisit une forme,
// dit ce dont il a besoin (questionnaire de départ, `questionnaire()` plus
// bas), et le simulateur propose la configuration. (Leçon du 12/11/2026 :
// j'avais fait un produit par nom de fabrication ; Jordan : « avec Lettres
// découpées bien configuré je fais des lettres boîtiers, la logique ne va pas ».)
//
// Chaque produit est décrit UNE fois : ce qu'on en dit au client, sa « base »
// (la recette qui le fabrique et ses réglages) et les éclairages qu'il accepte.
// Ce qui est commun à tous n'est pas ici : le dessin (texte, logo), le mur ou
// la photo, la lumière (halo, éblouissement, rampe, spots), le placement, les
// couleurs, l'historique.
//
// Ajouter un produit vraiment différent (néon, enseigne drapeau, vitrine) : une
// entrée ici, sa fabrication dans `etat.ts` (`fabriquer`), ses réglages propres
// dans `interface.ts`, et sa place dans le questionnaire.

export type Modele = 'lettres' | 'caisson' | 'drapeau' | 'neon';
/** La base d'un produit : la recette qui le fabrique, et le jeu de réglages qu'il utilise */
export type Base = 'lettres' | 'caisson' | 'neon';
export type Eclairage = 'aucun' | 'retro' | 'face' | 'faceRetro' | 'bloc' | 'aplat' | 'relief' | 'rampe' | 'spots';

export interface ChoixEclairage {
  v: Eclairage;
  titre: string;
  texte: string;
}

export interface Produit {
  id: Modele;
  base: Base;
  nom: string;
  texte: string;
  eclairages: ChoixEclairage[];
}

export const PRODUITS: Produit[] = [
  {
    id: 'lettres',
    base: 'lettres',
    nom: 'Lettres ou logo découpés',
    texte: 'Chaque lettre, ou votre logo, est découpé à sa forme et fixé au mur. Fines ou épaisses, lumineuses ou non.',
    eclairages: [
      { v: 'aucun', titre: 'Sans éclairage', texte: 'L’enseigne n’est pas lumineuse.' },
      { v: 'retro', titre: 'Rétroéclairé', texte: 'Un halo de lumière se dessine sur le mur, derrière les lettres.' },
      { v: 'face', titre: 'Lumineux en façade', texte: 'La face des lettres s’allume ; leurs côtés restent opaques.' },
      { v: 'bloc', titre: 'Lumineux face et côtés', texte: 'Les lettres sont taillées dans un bloc diffusant : tout s’allume.' },
      { v: 'rampe', titre: 'Rampe lumineuse', texte: 'Une barre de lumière, au-dessus, éclaire l’enseigne sur toute sa longueur.' },
      { v: 'spots', titre: 'Spots', texte: 'Des projecteurs, au-dessus, sont dirigés vers l’enseigne.' },
    ],
  },
  {
    id: 'caisson',
    base: 'caisson',
    nom: 'Caisson ou panneau',
    texte: 'Votre visuel sur un support rectangulaire : une plaque fine, ou un caisson qui peut s’éclairer de l’intérieur.',
    eclairages: [
      { v: 'aucun', titre: 'Sans éclairage', texte: 'Le support n’est pas lumineux.' },
      { v: 'face', titre: 'Face plexi diffusant', texte: 'La face s’illumine de l’intérieur, bordée par le profilé du caisson.' },
      { v: 'aplat', titre: 'Ajourage à plat', texte: 'Seules les parties choisies laissent passer la lumière, au ras de la face.' },
      { v: 'relief', titre: 'Ajourage relief', texte: 'Les parties choisies ressortent de la face et diffusent tout autour.' },
      { v: 'rampe', titre: 'Rampe lumineuse', texte: 'Une barre de lumière, au-dessus, éclaire le support sur toute sa longueur.' },
      { v: 'spots', titre: 'Spots', texte: 'Des projecteurs, au-dessus, sont dirigés vers le support.' },
    ],
  },
  {
    id: 'drapeau',
    base: 'caisson',
    nom: 'Enseigne drapeau',
    texte: 'Un caisson ou une bâche, double face, perpendiculaire à la façade : on le lit des deux côtés de la rue.',
    eclairages: [
      { v: 'aucun', titre: 'Sans éclairage', texte: 'L’enseigne drapeau n’est pas lumineuse.' },
      { v: 'face', titre: 'Face plexi diffusant', texte: 'Les deux faces s’illuminent de l’intérieur, bordées par le profilé.' },
      { v: 'aplat', titre: 'Ajourage à plat', texte: 'Seules les parties choisies laissent passer la lumière, au ras des faces.' },
      { v: 'relief', titre: 'Ajourage relief', texte: 'Les parties choisies ressortent des faces et diffusent tout autour.' },
    ],
  },
  {
    id: 'neon',
    base: 'neon',
    nom: 'Néon',
    texte: 'Un tube lumineux souple dessine vos lettres ou votre logo, sur une plaque de plexi ou directement au mur.',
    eclairages: [
      { v: 'face', titre: 'Néon allumé', texte: 'Le tube s’allume et dessine un halo de sa couleur.' },
      { v: 'aucun', titre: 'Néon éteint', texte: 'Tel qu’on le voit de jour, éteint : un tube blanc laiteux.' },
    ],
  },
];

export function produit(id: Modele): Produit {
  return PRODUITS.find((p) => p.id === id) ?? PRODUITS[0];
}

/** Éclairage par défaut de chaque produit, à la création d'une enseigne */
export function eclairagesParDefaut(): Record<Modele, Eclairage> {
  return { lettres: 'aucun', caisson: 'aucun', drapeau: 'aucun', neon: 'face' };
}

/** Un éclairage, tel qu'on l'écrit dans le récapitulatif */
export function nomEclairage(modele: Modele, v: Eclairage): string {
  return produit(modele).eclairages.find((c) => c.v === v)?.titre ?? 'Sans éclairage';
}

// ============================================================
// Questionnaire de départ : « de quoi avez-vous besoin ? »
// ============================================================
// Quelques questions en mots simples ; la réponse à chacune mène à la suivante,
// puis à une PROPOSITION (produit + éclairage + réglages). Le client peut le
// passer, et tout reste modifiable ensuite dans les étapes.

/** Ce que le simulateur propose à la fin du questionnaire */
export interface Proposition {
  modele: Modele;
  eclairage: Eclairage;
  /** lettres : pleines ou en boîtier ; support : plaque fine ou caisson */
  boitier?: boolean;
  plaque?: boolean;
  /** néon : tracé du tube et support */
  neon?: { trace: 'contour' | 'simple'; support: 'plaque' | 'forme' | 'aucun' };
  /** enseigne drapeau : caisson ou bâche, une ou deux potences */
  drapeau?: { support: 'caisson' | 'bache'; potence: 'deuxTubes' | 'monopotence' };
  /** la phrase dite au client */
  resume: string;
}

export interface Question {
  titre: string;
  aide?: string;
  /** `illu` : la petite maquette dessinée à côté de la réponse (voir `illuGuide` dans interface.ts) */
  /** `photo` : une vraie réalisation (public/realisations/<photo>-mini.webp), montrée à droite de la réponse */
  reponses: { libelle: string; detail?: string; illu?: string; photo?: string; suite: Question | Proposition }[];
}

export const estProposition = (x: Question | Proposition): x is Proposition => 'modele' in x;

const exterieur = (modele: Modele, quoi: string): Question => ({
  titre: 'Quel éclairage extérieur ?',
  reponses: [
    { photo: 'rampe-1', illu: 'ecl:rampe:lettres', libelle: 'Une rampe lumineuse', detail: 'Une barre de lumière au-dessus, sur toute la longueur.', suite: { modele, eclairage: 'rampe', plaque: modele === 'caisson', resume: `${quoi}, éclairé par une rampe lumineuse` } },
    { photo: 'spots-3', illu: 'ecl:spots:lettres', libelle: 'Des spots', detail: 'Des projecteurs au-dessus, dirigés vers l’enseigne.', suite: { modele, eclairage: 'spots', plaque: modele === 'caisson', resume: `${quoi}, éclairé par des spots` } },
  ],
});

/** Enseigne drapeau en caisson : une ou deux potences */
const potences = (eclairage: Eclairage, quoi: string): Question => ({
  titre: 'Comment la tenir à la façade ?',
  reponses: [
    { illu: 'potence:deux', libelle: 'Deux potences, en haut et en bas', detail: 'La pose standard.', suite: { modele: 'drapeau', eclairage, drapeau: { support: 'caisson', potence: 'deuxTubes' }, resume: `${quoi}, sur deux potences` } },
    { illu: 'potence:centrale', libelle: 'Une potence centrale', detail: 'Un bras large, haut d’un quart du caisson, à mi-hauteur.', suite: { modele: 'drapeau', eclairage, drapeau: { support: 'caisson', potence: 'monopotence' }, resume: `${quoi}, sur une potence centrale` } },
  ],
});

/** Néon : sur quoi le poser */
const supportsNeon = (trace: 'contour' | 'simple', quoi: string): Question => ({
  titre: 'Sur quel support ?',
  reponses: [
    { illu: 'neon:plaque', libelle: 'Une plaque de plexi transparent', detail: 'Rectangulaire, décollée du mur.', suite: { modele: 'neon', eclairage: 'face', neon: { trace, support: 'plaque' }, resume: `${quoi}, sur une plaque de plexi transparent` } },
    { illu: 'neon:forme', libelle: 'Une plaque découpée à la forme', detail: 'Le plexi suit le dessin du néon.', suite: { modele: 'neon', eclairage: 'face', neon: { trace, support: 'forme' }, resume: `${quoi}, sur une plaque découpée à sa forme` } },
    { illu: 'neon:aucun', libelle: 'Sans plaque', detail: 'Le tube est fixé directement au mur.', suite: { modele: 'neon', eclairage: 'face', neon: { trace, support: 'aucun' }, resume: `${quoi}, fixé directement au mur` } },
  ],
});

export function questionnaire(): Question {
  const lettres = 'Des lettres (ou votre logo) découpées';
  const support = 'Votre visuel sur un support rectangulaire';
  const drapeauNom = 'Une enseigne drapeau en caisson double face';
  return {
    titre: 'Que voulez-vous montrer ?',
    aide: 'Quelques questions pour vous proposer l’enseigne adaptée. Vous pourrez tout modifier ensuite.',
    reponses: [
      {
        photo: 'lettres-aucun-1', illu: 'produit:lettres', libelle: 'Mon nom ou mon logo, découpé à sa forme',
        detail: 'Chaque lettre est une pièce fixée au mur.',
        suite: {
          titre: 'Votre enseigne doit-elle être lumineuse ?',
          reponses: [
            { photo: 'lettres-aucun-2', illu: 'ecl:aucun:lettres', libelle: 'Non', detail: 'Elle se voit de jour, sans éclairage.', suite: { modele: 'lettres', eclairage: 'aucun', resume: `${lettres}, sans éclairage` } },
            {
              photo: 'lettres-face-1', illu: 'ecl:retro:lettres', libelle: 'Oui, les lettres s’éclairent elles-mêmes',
              suite: {
                titre: 'Comment doivent-elles s’éclairer ?',
                reponses: [
                  { photo: 'lettres-retro-1', illu: 'ecl:retro:lettres', libelle: 'Un halo derrière les lettres', detail: 'La lumière se dessine sur le mur : rétroéclairage.', suite: { modele: 'lettres', eclairage: 'retro', resume: `${lettres}, rétroéclairées` } },
                  { photo: 'lettres-face-1', illu: 'ecl:face:lettres', libelle: 'La face des lettres s’allume', detail: 'Des lettres épaisses, en boîtier.', suite: { modele: 'lettres', eclairage: 'face', boitier: true, resume: `${lettres}, en boîtier, lumineuses en façade` } },
                  { photo: 'lettres-bloc-2', illu: 'ecl:bloc:lettres', libelle: 'Tout s’allume, face et côtés', detail: 'Des lettres taillées dans un bloc diffusant.', suite: { modele: 'lettres', eclairage: 'bloc', resume: `${lettres} dans un bloc diffusant, entièrement lumineuses` } },
                ],
              },
            },
            { photo: 'rampe-1', illu: 'ecl:rampe:lettres', libelle: 'Oui, éclairée de l’extérieur', detail: 'Une rampe ou des spots au-dessus.', suite: exterieur('lettres', lettres) },
          ],
        },
      },
      {
        photo: 'caisson-aucun-1', illu: 'produit:caisson', libelle: 'Mon visuel sur un support rectangulaire',
        detail: 'Un panneau ou un caisson, imprimé à votre visuel.',
        suite: {
          titre: 'Votre enseigne doit-elle être lumineuse ?',
          reponses: [
            {
              photo: 'caisson-aucun-1', illu: 'ecl:aucun:caisson',
              libelle: 'Non',
              suite: {
                titre: 'Quel support ?',
                reponses: [
                  { photo: 'caisson-aucun-2', illu: 'support:plaque', libelle: 'Une plaque fine', detail: 'Un panneau de 3 mm, à plat ou décollé du mur.', suite: { modele: 'caisson', eclairage: 'aucun', plaque: true, resume: `${support} : un panneau fin, sans éclairage` } },
                  { photo: 'caisson-aucun-1', illu: 'support:caisson', libelle: 'Un caisson, avec de l’épaisseur', detail: 'Un boîtier de 4,5 cm.', suite: { modele: 'caisson', eclairage: 'aucun', plaque: false, resume: `${support} : un caisson, sans éclairage` } },
                ],
              },
            },
            {
              photo: 'caisson-face-2', illu: 'ecl:face:caisson', libelle: 'Oui, il s’éclaire de l’intérieur',
              suite: {
                titre: 'Qu’est-ce qui doit s’allumer ?',
                reponses: [
                  { photo: 'caisson-face-1', illu: 'ecl:face:caisson', libelle: 'Toute la face', detail: 'Face plexi diffusant.', suite: { modele: 'caisson', eclairage: 'face', plaque: false, resume: `${support} : un caisson lumineux, face plexi diffusant` } },
                  { photo: 'caisson-aplat-1', illu: 'ecl:aplat:caisson', libelle: 'Seulement certaines parties, au ras de la face', detail: 'Ajourage à plat.', suite: { modele: 'caisson', eclairage: 'aplat', plaque: false, resume: `${support} : un caisson lumineux, ajourage à plat` } },
                  { photo: 'caisson-relief-1', illu: 'ecl:relief:caisson', libelle: 'Seulement certaines parties, en relief', detail: 'Ajourage relief.', suite: { modele: 'caisson', eclairage: 'relief', plaque: false, resume: `${support} : un caisson lumineux, ajourage relief` } },
                ],
              },
            },
            { photo: 'rampe-1', illu: 'ecl:rampe:caisson', libelle: 'Oui, éclairé de l’extérieur', detail: 'Une rampe ou des spots au-dessus.', suite: exterieur('caisson', support) },
          ],
        },
      },
      {
        photo: 'neon-1', illu: 'produit:neon', libelle: 'Un néon, pour l’ambiance',
        detail: 'Un tube lumineux qui dessine vos lettres.',
        suite: {
          titre: 'Comment le tube suit-il vos lettres ?',
          reponses: [
            { photo: 'neon-2', illu: 'neon:contour', libelle: 'Il fait le tour de chaque lettre', detail: 'Le tube suit le contour : pour toutes les polices et les logos.', suite: supportsNeon('contour', 'Un néon qui fait le tour de vos lettres') },
            { photo: 'neon-3', illu: 'neon:simple', libelle: 'Un seul trait, comme une écriture', detail: 'Le tube suit le cœur du trait, pour une police fine. Le rendu dépend de la police : nous le vérifierons avec vous.', suite: supportsNeon('simple', 'Un néon d’un seul trait') },
          ],
        },
      },
      {
        photo: 'drapeau-face-1', illu: 'produit:drapeau', libelle: 'Être vu de loin dans la rue, des deux côtés',
        detail: 'Une enseigne drapeau, perpendiculaire à la façade.',
        suite: {
          titre: 'Quelle enseigne drapeau ?',
          reponses: [
            {
              photo: 'drapeau-aplat-1', illu: 'drapeau:caisson', libelle: 'Un caisson double face',
              detail: 'Rigide, avec de l’épaisseur : il peut s’éclairer.',
              suite: {
                titre: 'Doit-il être lumineux ?',
                reponses: [
                  { photo: 'drapeau-aucun-1', illu: 'ecl:aucun:caisson', libelle: 'Non', suite: potences('aucun', `${drapeauNom}, sans éclairage`) },
                  {
                    photo: 'drapeau-face-1', illu: 'ecl:face:caisson', libelle: 'Oui, il s’éclaire de l’intérieur',
                    suite: {
                      titre: 'Qu’est-ce qui doit s’allumer ?',
                      reponses: [
                        { photo: 'drapeau-face-1', illu: 'ecl:face:caisson', libelle: 'Toute la face, des deux côtés', detail: 'Face plexi diffusant.', suite: potences('face', `${drapeauNom} lumineuse, faces plexi diffusant`) },
                        { photo: 'drapeau-aplat-1', illu: 'ecl:aplat:caisson', libelle: 'Seulement certaines parties, au ras des faces', detail: 'Ajourage à plat.', suite: potences('aplat', `${drapeauNom} lumineuse, ajourage à plat`) },
                        { photo: 'drapeau-relief-1', illu: 'ecl:relief:caisson', libelle: 'Seulement certaines parties, en relief', detail: 'Ajourage relief.', suite: potences('relief', `${drapeauNom} lumineuse, ajourage relief`) },
                      ],
                    },
                  },
                ],
              },
            },
            {
              photo: 'drapeau-bache-1', illu: 'drapeau:bache', libelle: 'Une bâche double face',
              detail: 'Plus économique : une bâche imprimée des deux côtés, tendue entre deux tubes. Sans électricité.',
              suite: { modele: 'drapeau', eclairage: 'aucun', drapeau: { support: 'bache', potence: 'deuxTubes' }, resume: 'Une enseigne drapeau en bâche double face, tendue entre deux tubes' },
            },
          ],
        },
      },
    ],
  };
}
