# Aperçus PNG d'un fichier (PDF, AI compatible PDF, PNG/JPG) — pour que Claude VOIE le résultat et que l'interface l'affiche.
# Usage : python -I apercu.py <fichier> <dossier_sortie> <prefixe> <pages "1,2" ou "tout"> <dpi> [<clip "x0,y0,x1,y1" en % de page>]
# Sortie (stdout) : JSON {"apercus": [chemins], "pages": n}
import sys, os, json
fichier, sortie, prefixe, pages, dpi = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4], float(sys.argv[5])
clip = [float(v) for v in sys.argv[6].split(",")] if len(sys.argv) > 6 and sys.argv[6] else None
os.makedirs(sortie, exist_ok=True)
ext = os.path.splitext(fichier)[1].lower()
res = []
if ext in (".png", ".jpg", ".jpeg", ".tif", ".tiff", ".webp"):
    import cv2
    im = cv2.imread(fichier, cv2.IMREAD_UNCHANGED)
    if im is None:
        raise SystemExit("image illisible : " + fichier)
    h, w = im.shape[:2]
    if clip:
        im = im[int(h * clip[1] / 100):int(h * clip[3] / 100), int(w * clip[0] / 100):int(w * clip[2] / 100)]
        h, w = im.shape[:2]
    k = min(1.0, (dpi * 20) / max(h, w))          # dpi sert ici de taille : côté max = dpi*20 px
    if k < 1:
        im = cv2.resize(im, (int(w * k), int(h * k)), interpolation=cv2.INTER_AREA)
    out = os.path.join(sortie, prefixe + ".png"); cv2.imwrite(out, im); res.append(out); n = 1
else:
    import fitz
    d = fitz.open(fichier); n = len(d)
    liste = range(n) if pages == "tout" else [int(p) - 1 for p in pages.split(",") if p.strip()]
    for i in liste:
        if i < 0 or i >= n:
            continue
        pg = d[i]; r = pg.rect
        c = fitz.Rect(r.x0 + r.width * clip[0] / 100, r.y0 + r.height * clip[1] / 100, r.x0 + r.width * clip[2] / 100, r.y0 + r.height * clip[3] / 100) if clip else None
        out = os.path.join(sortie, "%s_p%d.png" % (prefixe, i + 1))
        pg.get_pixmap(dpi=int(round(dpi)), clip=c).save(out); res.append(out)
print(json.dumps({"apercus": res, "pages": n}))
