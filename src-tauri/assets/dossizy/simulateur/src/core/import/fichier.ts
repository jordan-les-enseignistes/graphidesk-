// Point d'entrée unique : un fichier déposé par le client → un Dessin.
// SVG : lecture vectorielle (repli en image). PNG / JPG / WebP : lecture d'image.
// PDF / AI : lecture vectorielle des tracés de la page choisie (plan de travail
// d'un .ai) ; ce qu'elle ne sait pas rendre fidèlement (image incorporée, texte
// non vectorisé, transparence) retombe sur la lecture en image.
// Le lecteur de PDF n'est chargé que si un PDF est déposé.
import type { Dessin } from '../dessin';
import { type OptionsImage, importerImage } from './image';
import { importerPdf } from './pdf';
import { importerSvg } from './svg';

export type ModeImage = OptionsImage['mode'];

export const FORMATS_ACCEPTES = '.svg,.pdf,.ai,.png,.jpg,.jpeg,.webp';

export function typeDeFichier(nom: string, mime = ''): 'svg' | 'pdf' | 'image' | null {
  const ext = nom.toLowerCase().split('.').pop() ?? '';
  if (ext === 'svg' || mime === 'image/svg+xml') return 'svg';
  if (ext === 'pdf' || ext === 'ai' || mime === 'application/pdf') return 'pdf';
  if (['png', 'jpg', 'jpeg', 'webp'].includes(ext) || /^image\/(png|jpeg|webp)$/.test(mime)) return 'image';
  return null;
}

/** `page` : page du PDF ou plan de travail du .ai à lire (1 = première) */
export async function importerFichier(fichier: Blob, nomFichier: string, mode: ModeImage = 'volume', interieurPlein = false, page = 1): Promise<Dessin> {
  const nom = nomFichier.replace(/\.[^.]+$/, '');
  const type = typeDeFichier(nomFichier, fichier.type);
  if (type === 'svg') return importerSvg(await fichier.text(), nom, { mode, interieurPlein });
  if (type === 'pdf') return importerPdf(fichier, nom, { mode, interieurPlein, page });
  if (type === 'image') return importerImage(fichier, { mode, nom, interieurPlein });
  throw new Error('Format non reconnu. Formats acceptés : SVG, PDF, PNG, JPG.');
}
