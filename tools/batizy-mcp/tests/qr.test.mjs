// Lecture des QR codes (module commun VérifIzy / DossIzy) sur des PDF fabriqués ici : adresses inventées.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { lireQrPdf } from "../qr.mjs";
import { anomalieContenu } from "../../../src/lib/verifFab/qr.ts";
import { classerInventaire } from "../../../src/lib/verifFab/inventaire.ts";

const D = fs.mkdtempSync(path.join(os.tmpdir(), "qr-test-"));
const PY = process.env.BATIZY_PYTHON || "python";
const BON = "https://agence-a.example.com/horaires", AUTRE = "https://agence-b.example.com/horaires", ENCODE = "https%3A%2F%2Fagence-a.example.com%2Fhoraires";
fs.writeFileSync(path.join(D, "faire.py"), `
import cv2, fitz, sys
from fitz import Rect
mm = 72 / 25.4
enc = cv2.QRCodeEncoder.create()
def modules(t):
    m = enc.encode(t); return m[2:-2, 2:-2] if m[0].max() == 255 and m[1].min() == 255 else m
def poser(p, t, x, y, cote, noir=(0, 0, 0), blanc=(1, 1, 1)):
    m = modules(t); n = m.shape[0]; u = cote * mm / n; x *= mm; y *= mm
    p.draw_rect(Rect(x - 4*u, y - 4*u, x + (n + 4)*u, y + (n + 4)*u), color=None, fill=blanc)
    s = p.new_shape()
    for i in range(n):
        for j in range(n):
            if m[i, j] < 128: s.draw_rect(Rect(x + j*u, y + i*u, x + (j + 1)*u, y + (i + 1)*u))
    s.finish(color=None, fill=noir); s.commit()
def doc(nom, l, h, *pages):
    d = fitz.open()
    for f in pages: f(d.new_page(width=l*mm, height=h*mm))
    d.save(sys.argv[1] + "/" + nom + ".pdf")
B, A, E = ${JSON.stringify([BON, AUTRE, ENCODE])}
def texte(p):
    for i in range(12): p.insert_text((20*mm, (20 + i*14)*mm), "Consultez nos horaires d'ouverture", fontsize=34, render_mode=1)
doc("fab", 59, 59, lambda p: poser(p, B, 10, 10, 39))
doc("encode", 100, 100, lambda p: poser(p, E, 20, 20, 40))
doc("cache", 100, 100, lambda p: (poser(p, A, 32, 32, 36), poser(p, B, 25, 25, 50)))
doc("bat", 297, 210, texte, lambda p: (texte(p), poser(p, B, 201.3, 121.7, 1.3)), lambda p: (poser(p, B, 20, 60, 30), poser(p, A, 120, 60, 30)))
doc("negatif", 100, 100, lambda p: (p.draw_rect(p.rect, color=None, fill=(0, .1, .3)), poser(p, B, 25, 25, 40, noir=(1, 1, 1), blanc=(0, .1, .3))))
def degrade(p):
    im = cv2.copyMakeBorder(modules(B), 2, 2, 2, 2, cv2.BORDER_CONSTANT, value=255)
    p.insert_image(Rect(100*mm, 100*mm, 102*mm, 102*mm), stream=cv2.imencode(".png", cv2.resize(im, (15, 15), interpolation=cv2.INTER_AREA))[1].tobytes())
doc("degrade", 297, 210, degrade)
def abime(p):
    poser(p, B, 25, 25, 50); p.draw_rect(Rect(44*mm, 44*mm, 66*mm, 66*mm), color=None, fill=(1, 1, 1))
doc("abime", 100, 100, abime)
`);
execFileSync(PY, ["-I", "-X", "utf8", path.join(D, "faire.py"), D]);
const lire = (n) => lireQrPdf(PY, path.join(D, n + ".pdf"));

test("FAB : contenu exact, taille réelle", async () => {
  const [p] = await lire("fab");
  assert.equal(p.etat, "lu"); assert.equal(p.codes.length, 1);
  assert.equal(p.codes[0].contenu, BON); assert.equal(p.codes[0].anomalie, undefined);
  assert.ok(Math.abs(p.codes[0].coteMm - 39) < 0.6, String(p.codes[0].coteMm));
});
test("adresse mal encodée : signalée", async () => {
  const [p] = await lire("encode");
  assert.equal(p.codes[0].contenu, ENCODE); assert.match(p.codes[0].anomalie, /mal encodée/);
});
test("ancien QR code caché sous le nouveau : seul celui qui s'imprime est lu", async () => {
  const [p] = await lire("cache");
  assert.deepEqual(p.codes.map((c) => c.contenu), [BON]);
});
test("BAT : texte seul = aucun, QR code de 1,3 mm lu, deux adresses différentes lues", async () => {
  const [texte, petit, deux] = await lire("bat");
  assert.equal(texte.etat, "aucun"); assert.match(texte.note, /illisible/);
  assert.equal(petit.etat, "lu"); assert.equal(petit.codes[0].contenu, BON); assert.equal(petit.codes.length, 1);
  assert.deepEqual(deux.codes.map((c) => c.contenu).sort(), [BON, AUTRE].sort());
});
test("blanc sur fond foncé : lu", async () => { assert.equal((await lire("negatif"))[0].codes[0].contenu, BON); });
test("dégradé ou abîmé : jamais « lu »", async () => {
  for (const n of ["degrade", "abime"]) { const [p] = await lire(n); assert.notEqual(p.etat, "lu", n); assert.ok(p.note, n); }
});
test("fichier absent ou délai dépassé : « non recherché », jamais « aucun »", async () => {
  assert.equal((await lireQrPdf(PY, path.join(D, "absent.pdf")))[0].etat, "non_recherche");
  const r = await lireQrPdf(PY, path.join(D, "bat.pdf"), 1);
  assert.ok(r.every((p) => p.etat === "non_recherche")); assert.match(r[0].note, /trop long/);
});
test("anomalies du contenu", () => {
  assert.equal(anomalieContenu(BON), undefined);
  assert.equal(anomalieContenu("tel:+33100000000"), undefined);
  assert.equal(anomalieContenu("WIFI:T:WPA;S:reseau;;"), undefined);
  assert.match(anomalieContenu("www.example.com"), /https/);
  assert.match(anomalieContenu(BON + "\n"), /espace/);
});
test.after(() => fs.rmSync(D, { recursive: true, force: true }));
test("inventaire VérifIzy : un QR code fourni est coché d'office, pas un nom qui contient seulement « qr »", () => {
  const f = (chemin) => ({ chemin, est_dossier: false, taille: 1000, modifie: 1 });
  const { annexes } = classerInventaire([f("BAT_X.pdf"), f("FAB_1/N1.pdf"), f("MAQUETTE/FP/QR-Code-40mm.pdf"), f("MAQUETTE/FP/logo_qr.png"), f("MAQUETTE/FP/sqrt.pdf")]);
  const coche = (n) => annexes.find((a) => a.chemin.endsWith(n))?.coche;
  assert.equal(coche("QR-Code-40mm.pdf"), true); assert.equal(coche("logo_qr.png"), true); assert.notEqual(coche("sqrt.pdf"), true);
});
