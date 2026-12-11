# Planche de contrôle : toutes les pages d'un PDF côte à côte dans UNE image (Claude relit le document d'un coup d'œil).
# Usage : python -I planche.py <pdf> <sortie.png> [colonnes=3] [dpi=40]
import sys, fitz, cv2, numpy as np
src, out = sys.argv[1], sys.argv[2]
col = int(sys.argv[3]) if len(sys.argv) > 3 else 3
dpi = float(sys.argv[4]) if len(sys.argv) > 4 else 40
d = fitz.open(src); ims = []
for p in d:
    pix = p.get_pixmap(dpi=int(round(dpi)))
    a = np.frombuffer(pix.samples, np.uint8).reshape(pix.height, pix.width, pix.n)[..., :3][..., ::-1].copy()
    ims.append(a)
h = max(i.shape[0] for i in ims); w = max(i.shape[1] for i in ims)
ims = [cv2.copyMakeBorder(i, 4, h - i.shape[0] + 4, 4, w - i.shape[1] + 4, cv2.BORDER_CONSTANT, value=(200, 200, 200)) for i in ims]
while len(ims) % col: ims.append(np.full_like(ims[0], 255))
rows = [np.hstack(ims[k:k + col]) for k in range(0, len(ims), col)]
cv2.imwrite(out, np.vstack(rows)); print(len(d))
