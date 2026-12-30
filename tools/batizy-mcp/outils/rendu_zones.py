# Affiche des zones de pages d'un PDF à la demande (lecture des QR codes, cf. qr.mjs).
# Usage : python -I rendu_zones.py <pdf> ; écrit une ligne JSON {"pages": [[largeur mm, hauteur mm], …]}, puis pour chaque
# ligne reçue {"page", "zone" (en %), "cote"} : une ligne JSON {"l", "h"} suivie de l x h octets de gris.
import sys, json
import fitz

doc = fitz.open(sys.argv[1])
s = sys.stdout.buffer
ligne = lambda o: s.write(json.dumps(o).encode() + b"\n")
ligne({"pages": [[p.rect.width * 25.4 / 72, p.rect.height * 25.4 / 72] for p in doc]}); s.flush()
page, numero, liste = None, 0, None
for l in sys.stdin:
    d = json.loads(l)
    if d["page"] != numero: numero = d["page"]; page = doc[numero - 1]; liste = page.get_displaylist()  # page lue une seule fois
    R, z = page.rect, d["zone"]
    clip = fitz.Rect(R.x0 + R.width * z["gauche"] / 100, R.y0 + R.height * z["haut"] / 100,
                     R.x0 + R.width * (z["gauche"] + z["largeur"]) / 100, R.y0 + R.height * (z["haut"] + z["hauteur"]) / 100) & R
    k = min(d["cote"] / max(clip.width, clip.height), 200)
    p = liste.get_pixmap(matrix=fitz.Matrix(k, k), clip=clip, colorspace=fitz.csGRAY, alpha=0)
    ligne({"l": p.width, "h": p.height})
    s.write(p.samples if p.stride == p.width else b"".join(p.samples[y * p.stride:y * p.stride + p.width] for y in range(p.height)))
    s.flush()
