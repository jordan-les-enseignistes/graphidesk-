// Fiches « Nos réalisations » : un texte court et de vraies photos de chantiers pour chaque
// modèle et chaque éclairage. Photos choisies une à une par Jordan (17/11/2026) dans la
// photothèque (Y:\PHOTOTHEQUE_DISCORD), exportées dans public/realisations (webp, sans EXIF).
// Textes repris des plaquettes produits (Z:\L\LES ENSEIGNISTES\Catalogue produits, FICHES MODIFIEES)
// et des fiches produits (ACTIF/FICHES_PRODUITS_ENSEIGNISTES) ; rampe et spots : descriptifs de mr-enseignes.fr, corrigés par Jordan le 17/11/2026
// (ex. : face d'un ajouré laquée OU adhésivée). Rien d'inventé, pas de détail engageant.
import type { Eclairage, Modele } from './catalogue';

export interface Fiche {
  titre: string;
  texte: string;
  /** préfixe des photos dans public/realisations : <cle>-<n>.webp et <cle>-<n>-mini.webp */
  photos: { cle: string; nombre: number } | null;
}

export const SUR_MESURE = 'Ces photos montrent nos standards, mais chaque enseigne est fabriquée sur mesure : dimensions, couleurs et finitions suivent votre projet.';

const F = (titre: string, texte: string, cle: string | null, nombre = 3): Fiche => ({ titre, texte, photos: cle ? { cle, nombre } : null });

const PAR_ECLAIRAGE: Record<string, Fiche> = {
  'lettres-aucun': F('Lettres découpées, sans éclairage', 'Découpées dans de l’aluminium composite de 3 mm, ou dans du PVC de 3 à 30 mm pour plus de volume. Finition brute, laquée ou adhésivée, mate ou brillante (brossée ou miroir en aluminium) ; posées au double face, vissées ou sur entretoises.', 'lettres-aucun'),
  'lettres-retro': F('Lettres rétroéclairées', 'Des lettres en PVC de 19 ou 30 mm, creusées à l’arrière pour y loger des LED et posées sur entretoises : la nuit, un contour lumineux se dessine sur le mur autour de chaque lettre. Finition laquée, adhésivée, miroir ou métallique ; couleur des LED au choix.', 'lettres-retro'),
  'lettres-face': F('Lettres boîtier à face lumineuse', 'Des lettres boîtier en plexi (PMMA) translucide, éclairées de l’intérieur par des LED. Les chants sont opacifiés : seule la face s’allume, pour une grande visibilité de jour comme de nuit. Couleurs en laquage ou en adhésif diffusant ; fixation vissée ou sur lisses.', 'lettres-face'),
  'lettres-bloc': F('Lettres bloc LED', 'Des lettres découpées dans un bloc de plexi de 30 mm, creusé au dos pour y insérer les LED : toute la lettre s’éclaire, face et chants, avec une grande puissance lumineuse. La face ou les chants peuvent aussi être opacifiés. Couleurs en adhésif diffusant ; pose sur entretoises ou sur panneau plié.', 'lettres-bloc', 2),
  rampe: F('Rampe lumineuse', 'Une rampe LED, à tubes ou à modules, fixée au-dessus de l’enseigne sur des potences fixes, réglables ou orientables : elle l’éclaire sur toute sa longueur. Longueur standard ou sur mesure ; rampe et potences laquables à vos couleurs.', 'rampe'),
  spots: F('Éclairage par spots', 'Des projecteurs LED à pied orientable, fixés sur potences au-dessus de l’enseigne, sont dirigés vers elle. Plusieurs puissances et coloris de coque : l’enseigne n’est pas lumineuse elle-même, ce sont les spots qui la mettent en valeur la nuit.', 'spots'),
  'caisson-aucun': F('Panneau ou caisson, sans éclairage', 'Un panneau en aluminium composite, en PVC ou en aluminium plié, ou un caisson non lumineux. Votre visuel en laquage RAL, en marquage adhésif ou en impression directe ; découpe à la forme possible.', 'caisson-aucun', 4),
  'caisson-face': F('Caisson à face plexi diffusante', 'Un caisson aux tranches laquées RAL, mates ou brillantes, fermé par une face en plexi (PMMA) diffusant, entièrement lumineuse. Votre visuel est en adhésif sur le plexi : il se change facilement. Découpe à la forme possible.', 'caisson-face'),
  'caisson-aplat': F('Caisson ajouré à plat', 'La face du caisson est en aluminium, laquée ou adhésivée à vos couleurs. Votre logo et vos textes y sont découpés à plat et laissent apparaître le plexi (PMMA) diffusant contrecollé derrière : de jour une face nette, de nuit seules les découpes s’allument.', 'caisson-aplat'),
  'caisson-relief': F('Caisson ajouré relief', 'Votre logo et vos textes sont découpés dans la face en aluminium, laquée ou adhésivée, et le plexi (PMMA) diffusant traverse chaque découpe pour ressortir en relief. Le logo prend du volume le jour, et s’illumine la nuit.', 'caisson-relief'),
  'drapeau-aucun': F('Caisson drapeau sans éclairage', 'Un caisson double face en aluminium, posé perpendiculairement à la façade pour être vu des deux sens de la rue. Laquage RAL mat ou brillant, adhésif ou impression ; découpe à la forme et plusieurs systèmes de fixation possibles.', 'drapeau-aucun'),
  'drapeau-face': F('Caisson drapeau à faces plexi', 'Ses deux faces en plexi (PMMA) adhésivable sont entièrement lumineuses, et ses tranches peuvent être laquées à la couleur de votre choix. Le visuel en adhésif se change facilement ; découpe à la forme possible.', 'drapeau-face'),
  'drapeau-aplat': F('Caisson drapeau ajouré à plat', 'Les deux faces en aluminium, laquées ou adhésivées, sont découpées à plat à la forme de votre logo et de vos textes, sur un plexi (PMMA) diffusant contrecollé. De jour des faces nettes ; de nuit seules les découpes s’allument, des deux côtés.', 'drapeau-aplat'),
  'drapeau-relief': F('Caisson drapeau ajouré relief', 'Le plexi (PMMA) diffusant traverse chaque découpe des faces en aluminium et en ressort : le logo prend du volume le jour, et s’illumine la nuit, des deux côtés de la rue.', 'drapeau-relief'),
  'drapeau-bache': F('Drapeau bâche', 'Une solution économique et entièrement personnalisable : vous choisissez les dimensions et la couleur de la bâche, et votre visuel y est imprimé. Vendue avec ou sans potence.', 'drapeau-bache'),
  neon: F('Néon LED', 'Un tube souple en silicone éclairé par LED, mis en forme selon votre logo ou votre écriture et posé sur entretoises. Plusieurs couleurs disponibles, à l’intérieur comme à l’extérieur, pour un effet vintage assuré.', 'neon'),
};

/** Fiche de l'éclairage choisi pour un modèle (étape Lumière) */
export function ficheEclairage(modele: Modele, ecl: Eclairage, bache = false): Fiche | null {
  if (modele === 'neon') return PAR_ECLAIRAGE.neon;
  if (modele === 'drapeau' && bache) return PAR_ECLAIRAGE['drapeau-bache'];
  if (ecl === 'rampe' || ecl === 'spots') return PAR_ECLAIRAGE[ecl];
  return PAR_ECLAIRAGE[`${modele}-${ecl}`] ?? null;
}

/** Une photo de réalisation, avec la fiche qui la décrit (titre + texte, repris en grand sous la photo) */
export interface Photo {
  nom: string; // ex. « lettres-face-1 » (public/realisations/<nom>.webp)
  titre: string;
  texte: string;
}

const photo = (nom: string, cle: string): Photo => ({ nom, titre: PAR_ECLAIRAGE[cle].titre, texte: PAR_ECLAIRAGE[cle].texte });

/** Photos d'une fiche d'éclairage */
export const photosDe = (f: Fiche): Photo[] => (f.photos ? Array.from({ length: f.photos.nombre }, (_, k) => ({ nom: `${f.photos!.cle}-${k + 1}`, titre: f.titre, texte: f.texte })) : []);

/** Étape Modèle : une photo par grande variante, chacune légendée (l'éclairage se choisit à l'étape Lumière) */
export const PHOTOS_MODELE: Record<Modele, { titre: string; photos: Photo[] }> = {
  lettres: { titre: 'Lettres ou logo découpés', photos: [photo('lettres-face-1', 'lettres-face'), photo('lettres-retro-2', 'lettres-retro'), photo('lettres-aucun-1', 'lettres-aucun')] },
  caisson: { titre: 'Caisson ou panneau', photos: [photo('caisson-face-1', 'caisson-face'), photo('caisson-aplat-1', 'caisson-aplat'), photo('caisson-relief-1', 'caisson-relief')] },
  drapeau: { titre: 'Enseigne drapeau', photos: [photo('drapeau-face-1', 'drapeau-face'), photo('drapeau-aplat-1', 'drapeau-aplat'), photo('drapeau-aucun-1', 'drapeau-aucun')] },
  neon: { titre: 'Néon', photos: [photo('neon-1', 'neon'), photo('neon-2', 'neon'), photo('neon-3', 'neon')] },
};

export const photoUrl = (nom: string, mini = false) => `${import.meta.env.BASE_URL}realisations/${nom}${mini ? '-mini' : ''}.webp`;
