/**
 * Décodeur de QR codes (zxing-cpp en WebAssembly), chargé à la première utilisation.
 * Le fichier .wasm est LIVRÉ avec l'application : par défaut la bibliothèque irait le
 * chercher sur un site externe (bloqué par la politique de sécurité, et sans réseau).
 */
import urlWasm from "zxing-wasm/reader/zxing_reader.wasm?url";
import { decodeurZxing } from "./qr";

let lecteur: Promise<typeof import("zxing-wasm/reader")> | null = null;

function charger() {
  lecteur ??= import("zxing-wasm/reader").then(async (m) => {
    await m.prepareZXingModule({ overrides: { locateFile: (f: string, dossier: string) => (f.endsWith(".wasm") ? urlWasm : dossier + f) }, fireImmediately: true });
    return m;
  }).catch((e) => { lecteur = null; throw e; });
  return lecteur;
}

export const decoderQr = decodeurZxing(async (image, options) =>
  (await charger()).readBarcodes(new ImageData(new Uint8ClampedArray(image.donnees), image.largeur, image.hauteur), options));
