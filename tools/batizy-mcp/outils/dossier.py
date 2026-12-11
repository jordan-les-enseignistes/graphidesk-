# Lecture d'un dossier client : arborescence, note FP, mails .eml, PDF (devis, charte…) — TOUT est lu (Jordan, 26/11/2026 :
# « il faut tout consulter » : une réponse peut être en bas d'un fil de mails ou page 12 d'une charte).
#   - mails : texte COMPLET, pièces jointes extraites (et lues à leur tour : PDF, mails transférés .eml / message/rfc822, textes)
#   - PDF : texte de TOUTES les pages
# Le texte complet de chaque mail / PDF est écrit dans <dossier_extraction>\textes\*.txt (à lire EN ENTIER avec Read) ; la
# sortie JSON n'en donne que le début (une réponse d'outil trop longue serait coupée).
# Usage : python -I dossier.py <dossier_client> <dossier_extraction>
# Sortie (stdout) : JSON. Lecture seule sur le dossier client ; les pièces jointes et les textes vont dans <dossier_extraction>.
import sys, os, json, re, email, hashlib
from email import policy
src, ext = sys.argv[1], sys.argv[2]
TEXTES = os.path.join(ext, "textes")
os.makedirs(TEXTES, exist_ok=True)
DEBUT = 2500           # caractères montrés dans la réponse ; le reste est dans le .txt
IMAGES = (".jpg", ".jpeg", ".png", ".webp", ".gif", ".tif", ".tiff", ".heic", ".bmp")
arbre, mails, textes, pdfs, images = [], [], [], [], []
vus = set()


def nom_sur(s, n=80):
    return re.sub(r'[\\/:*?"<>|\s]+', "_", s or "piece").strip("_")[:n] or "piece"


def ecrire_texte(origine, texte):
    h = hashlib.md5(origine.encode("utf-8", "replace")).hexdigest()[:6]
    q = os.path.join(TEXTES, nom_sur(os.path.basename(origine), 70) + "_" + h + ".txt")
    open(q, "w", encoding="utf-8").write(texte)
    return q


def resume(origine, texte):
    t = texte or ""
    return {"longueur": len(t), "texte_complet": ecrire_texte(origine, t), "debut": t[:DEBUT],
            "coupe": len(t) > DEBUT}


def lire_pdf(p, origine=None):
    try:
        import fitz
        d = fitz.open(p)
        pages = [d[i].get_text() for i in range(len(d))]
        t = "\n".join(f"--- page {i + 1} ---\n{x}" for i, x in enumerate(pages))
        r = {"fichier": p, "pages": len(d), **resume(p, t)}
        if not "".join(pages).strip():
            r["note"] = "PDF sans texte (image / vectorisé) : le regarder avec batizy_apercu"
        if origine: r["joint_a"] = origine
        pdfs.append(r)
    except Exception as e:
        pdfs.append({"fichier": p, "erreur": str(e)})


def texte_corps(m):
    try:
        corps = m.get_body(preferencelist=("plain", "html"))
        t = corps.get_content() if corps else ""
    except Exception:
        t = ""
    t = re.sub(r"<(style|script)[^>]*>.*?</\1>", " ", t, flags=re.S | re.I)
    t = re.sub(r"<br\s*/?>|</p>|</div>|</tr>", "\n", t, flags=re.I)
    t = re.sub(r"<[^>]+>", " ", t)
    t = t.replace("&nbsp;", " ").replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">")
    t = re.sub(r"[ \t]+", " ", t); t = re.sub(r"\n\s*\n+", "\n", t)
    return t.strip()


def lire_eml(octets, origine, profondeur=0):
    """Un mail (fichier .eml ou mail joint) : en-têtes, texte complet, pièces jointes extraites et lues."""
    m = email.message_from_bytes(octets, policy=policy.default)
    t = texte_corps(m)
    pj = []
    dest = os.path.join(ext, nom_sur(os.path.splitext(os.path.basename(origine))[0], 60))
    for part in m.walk():
        if part is m:
            continue
        ctype = part.get_content_type()
        nom = part.get_filename()
        if ctype == "message/rfc822" and profondeur < 3:
            # mail transféré en pièce jointe
            try:
                sous = part.get_payload(0) if part.is_multipart() else None
                brut = sous.as_bytes() if sous is not None else part.get_payload(decode=True) or b""
                os.makedirs(dest, exist_ok=True)
                q = os.path.join(dest, nom_sur(nom or "mail_joint", 70) + ("" if (nom or "").lower().endswith(".eml") else ".eml"))
                open(q, "wb").write(brut); pj.append(q)
                lire_eml(brut, q, profondeur + 1)
            except Exception as e:
                pj.append(f"(mail joint illisible : {e})")
            continue
        if not nom:
            continue
        donnees = part.get_payload(decode=True) or b""
        os.makedirs(dest, exist_ok=True)
        q = os.path.join(dest, nom_sur(nom, 120))
        open(q, "wb").write(donnees); pj.append(q)
        lf = q.lower()
        if lf.endswith(".pdf"): lire_pdf(q, origine)
        elif lf.endswith(".eml") and profondeur < 3: lire_eml(donnees, q, profondeur + 1)
        elif lf.endswith(IMAGES): images.append({"fichier": q, "joint_a": origine})
        elif lf.endswith((".txt", ".csv")): textes.append({"fichier": q, "joint_a": origine, **resume(q, donnees.decode("utf-8", "replace"))})
    entete = f"De : {m['from']}\nÀ : {m['to']}\nCc : {m['cc']}\nDate : {m['date']}\nObjet : {m['subject']}\n\n"
    r = {"fichier": origine, "de": str(m["from"]), "a": str(m["to"]), "cc": str(m["cc"]), "date": str(m["date"]),
         "sujet": str(m["subject"]), **resume(origine, entete + t), "pieces_jointes": pj}
    if profondeur: r["mail_joint"] = True
    mails.append(r)


for racine, dossiers, fichiers in os.walk(src):
    dossiers.sort()
    for f in sorted(fichiers):
        if f.lower() in ("thumbs.db", "desktop.ini") or f.startswith("~"):
            continue
        p = os.path.join(racine, f)
        try:
            st = os.stat(p); arbre.append({"chemin": p, "taille": st.st_size, "modifie": int(st.st_mtime)})
        except OSError:
            continue
        lf = f.lower()
        if lf.endswith(".eml"):
            try:
                lire_eml(open(p, "rb").read(), p)
            except Exception as e:
                mails.append({"fichier": p, "erreur": str(e)})
        elif lf.endswith((".txt", ".csv")):
            try:
                textes.append({"fichier": p, **resume(p, open(p, encoding="utf-8", errors="replace").read())})
            except Exception as e:
                textes.append({"fichier": p, "erreur": str(e)})
        elif lf.endswith(".pdf") and st.st_size < 150_000_000:
            lire_pdf(p)

coupes = sum(1 for x in mails + pdfs + textes if x.get("coupe"))
print(json.dumps({
    "a_lire": ("LIS EN ENTIER (outil Read) chaque fichier « texte_complet » marqué coupe=true avant de conclure : "
               f"{coupes} texte(s) ne sont montrés ici qu'en partie. Les pièces jointes des mails sont extraites et lues ci-dessous "
               "(joint_a = mail d'origine) ; regarde les images jointes avec batizy_apercu."),
    "dossier": src, "fichiers": arbre, "mails": mails, "textes": textes, "pdfs": pdfs, "images_jointes": images,
}, ensure_ascii=False))
