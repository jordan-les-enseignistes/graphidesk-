// Lecture des QR codes d'un PDF : MÊME logique (qr.ts) et MÊME décodeur que VérifIzy, pour que les deux ne se contredisent jamais.
// Seul l'affichage de la page change (PyMuPDF ici, pdf.js dans l'application). L'adresse lue n'est jamais appelée.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { prepareZXingModule, readBarcodes } from "zxing-wasm/reader";

const ICI = path.dirname(fileURLToPath(import.meta.url));
// copie livrée avec le connecteur (preparer-dossizy.ps1), sinon le dépôt (développement)
const LIVRE = path.join(ICI, "qr.ts");
const { chercherQr, decodeurZxing } = await import(new URL("file:///" + (fs.existsSync(LIVRE) ? LIVRE : path.resolve(ICI, "..", "..", "src", "lib", "verifFab", "qr.ts")).replace(/\\/g, "/")).href);

let pret = null;
const preparer = () => (pret ??= prepareZXingModule({
  // le .wasm installé avec le connecteur : par défaut la bibliothèque le téléchargerait
  overrides: { wasmBinary: new Uint8Array(fs.readFileSync(createRequire(import.meta.url).resolve("zxing-wasm/reader/zxing_reader.wasm"))).buffer },
  fireImmediately: true,
}));

const decoder = decodeurZxing(async (im, options) => {
  await preparer();
  return readBarcodes({ data: im.donnees, width: im.largeur, height: im.hauteur, colorSpace: "srgb" }, options);
});

/** Lit des lignes et des blocs d'octets dans la sortie d'un programme */
function lecteur(flux, fini) {
  let blocs = [], total = 0, attente = null, mort = null;
  const servir = () => {
    if (!attente) return;
    if (attente.n === null) {
      let avant = 0;
      for (const b of blocs) { const i = b.indexOf(10); if (i >= 0) { attente.n = avant + i + 1; break; } avant += b.length; }
    }
    if (attente.n !== null && total >= attente.n) {
      const tout = blocs.length === 1 ? blocs[0] : Buffer.concat(blocs), { n, ok } = attente;
      attente = null; blocs = [tout.subarray(n)]; total -= n; ok(tout.subarray(0, n));
    } else if (mort) { const { ko } = attente; attente = null; ko(mort); }
  };
  flux.on("data", (b) => { blocs.push(b); total += b.length; servir(); });
  fini((e) => { mort = e; servir(); });
  const lire = (n) => new Promise((ok, ko) => { attente = { n, ok, ko }; servir(); });
  return { ligne: async () => JSON.parse((await lire(null)).toString("utf8")), octets: lire };
}

const NON = (raison) => ({ etat: "non_recherche", note: `QR codes NON recherchés (${raison}) : ne pas conclure qu'il n'y en a pas.` });

/** QR codes de chaque page. N'échoue jamais : ce qui n'a pas été lu est écrit. */
export async function lireQrPdf(python, pdf, delaiMs = 90000) {
  const p = spawn(python, ["-I", "-X", "utf8", path.join(ICI, "outils", "rendu_zones.py"), pdf], { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
  let err = "";
  p.stderr.on("data", (b) => { err = (err + b).slice(-300); });
  p.stdin.on("error", () => { /* programme déjà fini : dit par « close » */ });
  let horsDelai = false;
  const minuterie = setTimeout(() => { horsDelai = true; p.kill(); }, delaiMs);
  const l = lecteur(p.stdout, (dire) => {
    p.on("error", (e) => dire(e));
    p.on("close", () => dire(new Error(horsDelai ? "fichier trop long à afficher" : err.trim().split("\n").pop() || "affichage interrompu")));
  });
  const r = [];
  try {
    const { pages } = await l.ligne();
    for (let n = 1; n <= pages.length; n++) {
      if (n > 30) { r.push({ page: n, ...NON("au-delà de 30 pages") }); continue; }
      const [largeur, hauteur] = pages[n - 1];
      try {
        r.push({ page: n, ...(await chercherQr(async (zone, cote) => {
          p.stdin.write(JSON.stringify({ page: n, zone, cote }) + "\n");
          const t = await l.ligne(), gris = await l.octets(t.l * t.h);
          const donnees = new Uint8ClampedArray(gris.length * 4).fill(255);
          for (let i = 0, j = 0; i < gris.length; i++, j += 4) donnees[j] = donnees[j + 1] = donnees[j + 2] = gris[i];
          return { largeur: t.l, hauteur: t.h, donnees };
        }, decoder, { largeur, hauteur })) });
      } catch (e) { r.push({ page: n, ...NON(e?.message || "page illisible") }); }
    }
  } catch (e) { r.push({ page: 1, ...NON(e.message) }); }
  finally { clearTimeout(minuterie); p.stdin.end(); p.kill(); }
  return r;
}
