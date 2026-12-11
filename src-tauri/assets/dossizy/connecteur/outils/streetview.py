"""Street View pour DossIzy : chercher une façade, se déplacer dans la rue, regarder en HD.

Sous-commandes (un argument JSON, réponse JSON sur stdout) :
  chercher  {"adresse": "...", ou "lat":.., "lng":.., "rayon": 50}
  lieu      {"pano": "..."}                                    (pour se déplacer : un voisin donné par chercher/lieu)
  panorama  {"pano": "...", "sortie": "x.jpg"}                 (tour d'horizon 360° gradué, ~8 tuiles)
  vue       {"pano": "...", "cap": 90, "inclinaison": 5, "champ": 70, "largeur": 1600, "hauteur": 1000, "sortie": "x.jpg"}

APIs Google (projet Google Cloud « graphidesk ») :
  - Street View Static API, métadonnées seulement (gratuites) : trouver la vue prise depuis la rue la plus proche d'une adresse ;
  - Map Tiles API, tuiles Street View (100 000 gratuites / mois) : métadonnées (voisins, date, adresse) et images HD.
La clé Google est sur le serveur (relais dossizy-streetview) : aucun poste ne l'a.
Plafond mensuel COMMUN à l'équipe tenu par le serveur (Google ne propose que des plafonds par jour) : au-delà, refus.
"""
import json, math, os, sys, time, urllib.error, urllib.parse, urllib.request
from datetime import datetime
from io import BytesIO

import numpy as np
from PIL import Image, ImageDraw, ImageFont

TUILE = 512


class Refus(Exception):
    """Erreur expliquée à l'IA (pas de trace Python)."""


# ------------------------------------------------------------------ relais du serveur (Jordan, 12/12/2026)
# Plus de clé Google sur les postes : chaque appel passe par la fonction serveur « dossizy-streetview », qui ajoute la clé,
# ne laisse passer que les appels Street View utiles et tient le compteur COMMUN à l'équipe (plafond du gratuit).
# L'outil s'identifie avec le laissez-passer que GraphiDesk renouvelle chaque minute (<racine>\_session.json).
RACINE = os.environ.get("BATIZY_RACINE") or os.path.join(os.path.expanduser("~"), "Documents", "GraphiDesk", "batizy")
FICHIER_PASSE = os.path.join(RACINE, "_session.json")


def passe():
    try:
        p = json.load(open(FICHIER_PASSE, encoding="utf-8-sig"))
    except (OSError, ValueError):
        raise Refus("Street View passe par le serveur de l'équipe : GraphiDesk doit être ouvert et connecté sur ce poste "
                    "(laissez-passer absent). Continuer avec les photos du client en attendant.")
    if float(p.get("expire", 0)) - time.time() < 60:
        raise Refus("Laissez-passer Street View expiré : GraphiDesk est-il ouvert ? (il le renouvelle chaque minute)")
    return p


def relais(corps):
    p = passe()
    req = urllib.request.Request(str(p["url"]).rstrip("/") + "/functions/v1/dossizy-streetview", data=json.dumps(corps).encode(),
                                 headers={"Content-Type": "application/json", "Authorization": "Bearer " + p["jeton"], "apikey": p["anon"]})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return r.read()
    except urllib.error.HTTPError as e:
        brut = e.read().decode("utf-8", "replace")
        try:
            j = json.loads(brut)
            msg = j.get("erreur") or j.get("message") or brut[:300]
        except ValueError:
            msg = brut[:300]
        if e.code == 429 and msg == "plafond_mensuel":
            raise Refus("plafond mensuel gratuit Street View de l'équipe atteint : Street View coupé jusqu'au mois prochain pour ne rien "
                        "payer. Continuer avec les photos du client.")
        if e.code == 429:
            raise Refus("plafond Street View du JOUR atteint (sécurité anti-facture) : réessayer demain, ou continuer avec les photos du client.")
        if e.code == 401:
            raise Refus("Le serveur refuse le laissez-passer Street View : rouvrir GraphiDesk (compte connecté).")
        if e.code == 503:
            raise Refus(str(msg))
        raise Refus("Street View (serveur) : " + str(msg) + " (HTTP " + str(e.code) + ")")
    except urllib.error.URLError as e:
        raise Refus("Serveur Street View injoignable (réseau) : " + str(e.reason))


def http(url, donnees=None):
    corps = {"action": "google", "url": url}
    if donnees is not None:
        corps["donnees"] = donnees
    return relais(corps)


def cle():
    return "relais"          # la vraie clé est sur le serveur ; le relais remplace ce paramètre


def masquer(t):
    return str(t)


def session():
    return "relais"          # session des tuiles créée et gardée par le serveur


def mois():
    return datetime.now().strftime("%Y-%m")


_COMPTEUR = None


def compteur():
    global _COMPTEUR
    if _COMPTEUR is None:
        _COMPTEUR = json.loads(relais({"action": "compteur"}))
    return _COMPTEUR


def tuiles_du_mois():
    return int(compteur().get("tuiles", 0))


def compter(n):
    global _COMPTEUR
    _COMPTEUR = None         # le serveur compte lui-même chaque tuile ; on relira le compteur commun


def reste():
    return int(compteur().get("restantes", 0))


# ------------------------------------------------------------------ métadonnées
def distance_m(a, b, c, d):
    r = 6371000.0
    p1, p2 = math.radians(a), math.radians(c)
    dp, dl = p2 - p1, math.radians(d - b)
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return round(2 * r * math.asin(math.sqrt(h)))


def cap_vers(a, b, c, d):
    p1, p2, dl = math.radians(a), math.radians(c), math.radians(d - b)
    y = math.sin(dl) * math.cos(p2)
    x = math.cos(p1) * math.sin(p2) - math.sin(p1) * math.cos(p2) * math.cos(dl)
    return round((math.degrees(math.atan2(y, x)) + 360) % 360)


def adresse_de(meta):
    comp = {}
    for c in meta.get("addressComponents", []):
        for t in c.get("types", []):
            comp.setdefault(t, c.get("longName"))
    morceaux = [" ".join(x for x in (comp.get("street_number"), comp.get("route")) if x),
                " ".join(x for x in (comp.get("postal_code"), comp.get("locality")) if x)]
    return ", ".join(m for m in morceaux if m) or None


def meta_tuiles(pano):
    try:
        return json.loads(http("https://tile.googleapis.com/v1/streetview/metadata?" + urllib.parse.urlencode(
            {"session": session(), "key": cle(), "panoId": pano})))
    except Refus as e:
        if "HTTP 400" in str(e) or "HTTP 404" in str(e):
            raise Refus("vue Street View « %s » inconnue (identifiant faux ou expiré) : la retrouver avec batizy_streetview_lieu (adresse ou position)." % pano)
        raise


def resume(m, origine=None):
    """Ce dont l'IA a besoin pour décider où regarder et où aller."""
    r = {
        "pano": m["panoId"],
        "date_prise_de_vue": m.get("date"),
        "position": {"lat": round(m["lat"], 6), "lng": round(m["lng"], 6)},
        "adresse_google": adresse_de(m),
        "cap_de_la_voiture": round(m.get("heading", 0)) % 360,
        "auteur": m.get("copyright"),
        "voisins": [{"pano": l["panoId"], "cap": round(l.get("heading", 0)) % 360, "rue": l.get("text")}
                    for l in m.get("links", [])],
    }
    if origine:
        r["distance_au_point_demande_m"] = distance_m(origine[0], origine[1], m["lat"], m["lng"])
        r["cap_vers_le_point_demande"] = cap_vers(m["lat"], m["lng"], origine[0], origine[1])
    if not r["voisins"]:
        r["note"] = "pas de voisin : cette vue est isolée (photo ponctuelle) — chercher plus loin avec un autre point si besoin"
    r["tuiles_restantes_ce_mois"] = reste()
    return r


def chercher(a):
    rayon = int(min(max(a.get("rayon", 50), 10), 1000))
    if a.get("adresse"):
        lieu_txt = a["adresse"]
        origine = None
    elif "lat" in a and "lng" in a:
        lieu_txt = "%.7f,%.7f" % (a["lat"], a["lng"])
        origine = (float(a["lat"]), float(a["lng"]))
    else:
        raise Refus("donner une adresse, ou lat et lng")
    m = json.loads(http("https://maps.googleapis.com/maps/api/streetview/metadata?" + urllib.parse.urlencode(
        {"location": lieu_txt, "radius": rayon, "source": "outdoor", "key": cle()})))
    st = m.get("status")
    if st == "ZERO_RESULTS":
        return {"trouve": False, "message": "Aucune vue Street View prise depuis la rue à moins de %d m de « %s »." % (rayon, lieu_txt)
                + " Google n'a pas d'image ici (ou plus loin que ce rayon)."}
    if st == "NOT_FOUND":
        return {"trouve": False, "message": "Google ne trouve pas l'adresse « %s » : la préciser (n°, rue, code postal, ville) ou donner lat/lng." % lieu_txt}
    if st != "OK":
        raise Refus("Google : " + masquer(m.get("error_message") or st))
    r = resume(meta_tuiles(m["pano_id"]), origine)
    r["trouve"] = True
    if not origine:
        r["attention"] = ("l'adresse donne souvent un point approximatif (milieu de rue, entrée de zone) : la façade du client peut être "
                          "plus loin. Regarder le panorama, puis se déplacer de voisin en voisin pour la trouver.")
    return r


def lieu(a):
    r = resume(meta_tuiles(a["pano"]))
    r["trouve"] = True
    return r


# ------------------------------------------------------------------ images
def geometrie(m, z):
    """Taille du panorama au zoom z (mesurée sur la Map Tiles API le 30/11/2026 : largeur / 2^(zmax - z), rapport 2:1,
    les tuiles du bord droit reprennent le début du panorama)."""
    w, h = int(m["imageWidth"]), int(m["imageHeight"])
    zmax = max(0, math.ceil(math.log2(w / TUILE)))
    z = max(0, min(z, zmax))
    f = 2 ** (zmax - z)
    return z, zmax, w / f, h / f


def charger_tuiles(pano, z, liste, cache):
    """Télécharge les tuiles manquantes (avec contrôle du plafond mensuel AVANT), renvoie {(x, y): array}."""
    os.makedirs(cache, exist_ok=True)
    manquantes = [t for t in liste if not os.path.exists(os.path.join(cache, "%s_%d_%d_%d.jpg" % (pano, z, t[0], t[1])))]
    if len(manquantes) > reste():
        raise Refus("plafond mensuel gratuit presque atteint (%d tuiles restantes ce mois, %d nécessaires) : Street View coupé jusqu'au mois prochain "
                    "pour ne rien payer. Continuer avec les photos du client." % (reste(), len(manquantes)))
    s, k = session(), cle()
    telechargees = 0
    try:
        for (x, y) in manquantes:
            b = http("https://tile.googleapis.com/v1/streetview/tiles/%d/%d/%d?%s" % (z, x, y, urllib.parse.urlencode({"session": s, "key": k, "panoId": pano})))
            telechargees += 1
            open(os.path.join(cache, "%s_%d_%d_%d.jpg" % (pano, z, x, y)), "wb").write(b)
    finally:
        compter(telechargees)
    out = {}
    for (x, y) in liste:
        out[(x, y)] = np.asarray(Image.open(os.path.join(cache, "%s_%d_%d_%d.jpg" % (pano, z, x, y))).convert("RGB"))
    return out, telechargees


def echantillonner(pano, z, W, H, u, v, cache):
    """Couleur (bilinéaire) aux coordonnées panorama u (0..W, bouclé) et v (0..H) au zoom z."""
    u = np.mod(u, W)
    v = np.clip(v, 0, H - 1.001)
    u0, v0 = np.floor(u).astype(int), np.floor(v).astype(int)
    u1, v1 = np.mod(u0 + 1, int(math.ceil(W))), np.minimum(v0 + 1, int(math.ceil(H)) - 1)
    u1 = np.where(u1 >= W, 0, u1)
    besoin = set()
    for uu in (u0, u1):
        for vv in (v0, v1):
            besoin |= set(zip((uu // TUILE).ravel().tolist(), (vv // TUILE).ravel().tolist()))
    tuiles, n = charger_tuiles(pano, z, sorted(besoin), cache)

    def pix(uu, vv):
        res = np.zeros(uu.shape + (3,), np.float32)
        tx, ty = uu // TUILE, vv // TUILE
        for (x, y), t in tuiles.items():
            sel = (tx == x) & (ty == y)
            if sel.any():
                res[sel] = t[vv[sel] % TUILE, uu[sel] % TUILE]
        return res
    fu, fv = (u - u0)[..., None], (v - v0)[..., None]
    c = (pix(u0, v0) * (1 - fu) * (1 - fv) + pix(u1, v0) * fu * (1 - fv) + pix(u0, v1) * (1 - fu) * fv + pix(u1, v1) * fu * fv)
    return np.clip(c, 0, 255).astype(np.uint8), n


def police(t):
    for f in ("arialbd.ttf", "arial.ttf", "DejaVuSans-Bold.ttf"):
        try:
            return ImageFont.truetype(f, t)
        except OSError:
            pass
    return ImageFont.load_default()


def bandeau(img, txt):
    """Attribution obligatoire (© Google + date) et repères, en bas de l'image."""
    d = ImageDraw.Draw(img)
    f = police(max(14, img.width // 90))
    hb = int(f.size * 1.7)
    d.rectangle([0, img.height - hb, img.width, img.height], fill=(0, 0, 0))
    d.text((10, img.height - hb + (hb - f.size) // 2 - 1), txt, fill=(255, 255, 255), font=f)


def cache_de(a):
    return a.get("cache") or os.path.join(os.path.dirname(os.path.abspath(a["sortie"])), "_tuiles_streetview")


NOMS_CAP = ["N", "NE", "E", "SE", "S", "SO", "O", "NO"]


def nom_cap(c):
    return NOMS_CAP[int(((c % 360) + 22.5) // 45) % 8]


def panorama(a):
    """Tour d'horizon : 4 vues REDRESSÉES (perspective normale, comme dans Street View : lignes droites, pas de fisheye),
    devant / droite / derrière / gauche par rapport à la rue, en planche 2 x 2 avec le cap de chaque vue."""
    m = meta_tuiles(a["pano"])
    cap0 = m.get("heading", 0)
    w, h = 960, 640
    planche = Image.new("RGB", (2 * w + 12, 2 * h + 12), (0, 0, 0))
    total = 0
    for i, dc in enumerate((0, 90, 180, 270)):
        c = (cap0 + dc) % 360
        img, n, _ = rendre(m, a["pano"], c, 0, 90, w, h, cache_de(a))
        total += n
        d = ImageDraw.Draw(img)
        lab = "%s %d°" % (nom_cap(c), round(c))
        vois = [j + 1 for j, l in enumerate(m.get("links", [])) if abs((l.get("heading", 0) - c + 180) % 360 - 180) <= 45]
        if vois:
            lab += "  ·  on peut avancer par ici (voisin %s)" % ", ".join(map(str, vois))
        f = police(22)
        d.rectangle([0, 0, 16 + int(f.getlength(lab)), 36], fill=(0, 0, 0))
        d.text((8, 5), lab, fill=(255, 230, 0), font=f)
        planche.paste(img, ((i % 2) * (w + 12), (i // 2) * (h + 12)))
    out = Image.new("RGB", (planche.width, planche.height + 40), (0, 0, 0))
    out.paste(planche, (0, 0))
    bandeau(out, "© Google · prise de vue %s · tour d'horizon : 4 vues à 90° (cap en haut à gauche de chaque vue)" % m.get("date", "?"))
    out.save(a["sortie"], quality=88)
    return {"image": a["sortie"], "date_prise_de_vue": m.get("date"), "tuiles_telechargees": total, "tuiles_restantes_ce_mois": reste(),
            "lecture": "4 vues redressées (0° = nord, 90° = est…) ; pour mieux voir une façade : batizy_streetview_vue avec son cap, champ plus serré."}


def rendre(m, pano, cap, incl, champ, w, h, cache):
    """Vue en perspective normale (rectiligne, comme un appareil photo ou Street View à l'écran) depuis le panorama."""
    # zoom : le plus petit qui donne au moins ~80 % de la résolution demandée (moins de tuiles, donc gratuit plus longtemps)
    besoin = w / champ * 360
    z = 0
    while True:
        z2, zmax, W, H = geometrie(m, z)
        if W >= 0.8 * besoin or z2 >= zmax:
            break
        z += 1
    z, _, W, H = geometrie(m, z)
    f = (w / 2) / math.tan(math.radians(champ) / 2)
    jj, ii = np.meshgrid(np.arange(w) + 0.5, np.arange(h) + 0.5)
    x, y, zc = (jj - w / 2) / f, (h / 2 - ii) / f, np.ones_like(jj)
    p = math.radians(incl)
    y2 = y * math.cos(p) + zc * math.sin(p)
    z2c = -y * math.sin(p) + zc * math.cos(p)
    azimut = cap + np.degrees(np.arctan2(x, z2c))
    elev = np.degrees(np.arctan2(y2, np.hypot(x, z2c)))
    u = ((azimut - m.get("heading", 0)) / 360 + 0.5) * W
    v = (0.5 - elev / 180) * H
    rgb, n = echantillonner(pano, z, W, H, u, v, cache)
    return Image.fromarray(rgb), n, z


def vue(a):
    m = meta_tuiles(a["pano"])
    w, h = int(a.get("largeur", 1600)), int(a.get("hauteur", 1000))
    w, h = max(400, min(w, 3200)), max(300, min(h, 2400))
    champ = float(min(max(a.get("champ", 70), 10), 110))
    cap = float(a.get("cap", m.get("heading", 0))) % 360
    incl = float(min(max(a.get("inclinaison", 0), -60), 60))
    img, n, z = rendre(m, a["pano"], cap, incl, champ, w, h, cache_de(a))
    bandeau(img, "© Google · prise de vue %s · cap %d° (%s) · inclinaison %d° · champ %d°" % (m.get("date", "?"), round(cap), nom_cap(cap), round(incl), round(champ)))
    img.save(a["sortie"], quality=90)
    return {"image": a["sortie"], "date_prise_de_vue": m.get("date"), "cap": round(cap), "inclinaison": round(incl), "champ": round(champ),
            "zoom_tuiles": z, "tuiles_telechargees": n, "tuiles_restantes_ce_mois": reste()}


# ------------------------------------------------------------------ années (historique)
def destination(lat, lng, cap, d):
    r = 6371000.0
    p1, l1, b = math.radians(lat), math.radians(lng), math.radians(cap)
    p2 = math.asin(math.sin(p1) * math.cos(d / r) + math.cos(p1) * math.sin(d / r) * math.cos(b))
    l2 = l1 + math.atan2(math.sin(b) * math.sin(d / r) * math.cos(p1), math.cos(d / r) - math.sin(p1) * math.sin(p2))
    return math.degrees(p2), math.degrees(l2)


def cible_de(a):
    """Point regardé : lat/lng donnés, ou la façade vue depuis `pano` dans la direction `cap`, à `distance` m."""
    if "lat" in a and "lng" in a:
        return float(a["lat"]), float(a["lng"])
    m = meta_tuiles(a["pano"])
    return destination(m["lat"], m["lng"], float(a["cap"]), float(a.get("distance", 12)))


def annees(a):
    """Toutes les vues Street View autour d'une façade, par date de prise de vue (Google ne liste pas l'historique :
    on interroge une grille de points autour de la façade, chaque point renvoie la vue la plus proche, souvent d'années différentes)."""
    lat0, lng0 = cible_de(a)
    pts = [{"lat": lat0 + dy / 111320, "lng": lng0 + dx / (111320 * math.cos(math.radians(lat0)))}
           for dy in range(-40, 41, 10) for dx in range(-40, 41, 10)]        # 81 points sur ±40 m (Google : 100 au plus)
    url = "https://tile.googleapis.com/v1/streetview/panoIds?" + urllib.parse.urlencode({"session": session(), "key": cle()})
    ids = set()
    for rayon in (10, 25):
        ids |= {p for p in json.loads(http(url, {"locations": pts, "radius": rayon})).get("panoIds", []) if p}
    vues = []
    for p in ids:
        try:
            m = meta_tuiles(p)
        except Refus:
            continue
        auteur = str(m.get("copyright", "")).split("Photo by:")[-1].strip()
        vues.append({"pano": p, "date": m.get("date"), "source": "Google" if auteur == "Google" else "autre auteur (" + auteur + ")",
                     "distance_m": distance_m(m["lat"], m["lng"], lat0, lng0),
                     "cap_vers_la_facade": cap_vers(m["lat"], m["lng"], lat0, lng0)})
    par_date = {}
    for v in sorted(vues, key=lambda v: v["distance_m"]):
        par_date.setdefault((v["date"], v["source"]), []).append(v)
    # passages de la voiture Google d'abord (prises depuis la rue, régulières), puis les photos 360° d'autres auteurs ; récent d'abord
    dates = [{"date": d, "source": src, "vues": l[:3]} for (d, src), l in
             sorted(par_date.items(), key=lambda x: (x[0][1] != "Google", [-int(n) for n in str(x[0][0] or "0-0").split("-")]))]
    return {"facade": {"lat": round(lat0, 6), "lng": round(lng0, 6)}, "nb_vues": len(vues), "dates": dates,
            "lecture": "une ligne par date de prise de vue : voiture Google d'abord, puis photos 360° d'autres auteurs (parfois prises du trottoir) ; "
                       "vues triées de la plus proche à la plus éloignée de la façade. Comparer en image avec batizy_streetview_comparer."}


def comparer(a):
    """Même façade vue à chaque date (vue la plus proche de chaque passage, dirigée vers la façade), en planche."""
    lat0, lng0 = cible_de(a)
    # au-delà de ~30 m, la vue vient souvent d'une autre rue (mur, angle masqué) : écartée
    proches = [d for d in annees({"lat": lat0, "lng": lng0})["dates"] if d["vues"][0]["distance_m"] <= 30]
    liste = proches[: int(min(max(a.get("max", 6), 2), 8))]
    liste.sort(key=lambda d: str(d["date"]), reverse=True)
    if not liste:
        raise Refus("aucune vue Street View à moins de 30 m de cette façade (Google n'a rien de plus proche)")
    w, h = 800, 540
    cols = 2 if len(liste) <= 4 else 3
    lignes = math.ceil(len(liste) / cols)
    planche = Image.new("RGB", (cols * w + (cols - 1) * 10, lignes * h + (lignes - 1) * 10 + 40), (0, 0, 0))
    choix, total = [], 0
    for i, d in enumerate(liste):
        v = d["vues"][0]
        m = meta_tuiles(v["pano"])
        dist = max(v["distance_m"], 3)
        champ = max(40.0, min(95.0, math.degrees(2 * math.atan(11 / dist))))   # la façade et ses abords (~22 m) dans le cadre
        img, n, _ = rendre(m, v["pano"], v["cap_vers_la_facade"], float(a.get("inclinaison", 5)), champ, w, h, cache_de(a))
        total += n
        dr = ImageDraw.Draw(img)
        lab = "%d · %s%s · à %d m" % (i + 1, d["date"], "" if d["source"] == "Google" else " · autre auteur", v["distance_m"])
        f = police(22)
        dr.rectangle([0, 0, 16 + int(f.getlength(lab)), 36], fill=(0, 0, 0))
        dr.text((8, 5), lab, fill=(255, 230, 0), font=f)
        planche.paste(img, ((i % cols) * (w + 10), (i // cols) * (h + 10)))
        choix.append({"n": i + 1, "date": d["date"], "source": d["source"], "pano": v["pano"], "cap": v["cap_vers_la_facade"], "champ": round(champ), "distance_m": v["distance_m"]})
    bandeau(planche, "© Google et auteurs cités · même façade à chaque date de prise de vue (n° · date · distance)")
    planche.save(a["sortie"], quality=88)
    return {"image": a["sortie"], "vues": choix, "tuiles_telechargees": total, "tuiles_restantes_ce_mois": reste(),
            "lecture": "choisir la date où la devanture est la plus dégagée et la mieux cadrée, puis la rendre en HD avec batizy_streetview_vue "
                       "(pano et cap de la liste ; ajuster cap, inclinaison et champ, ou passer à un voisin pour un meilleur angle)."}


def main():
    cmd, arg = sys.argv[1], json.loads(sys.argv[2]) if len(sys.argv) > 2 else {}
    try:
        res = {"chercher": chercher, "lieu": lieu, "panorama": panorama, "vue": vue, "annees": annees, "comparer": comparer, "compteur": lambda a: {
            "mois": mois(), "tuiles": tuiles_du_mois(), "plafond": compteur().get("plafond"), "restantes": reste()}}[cmd](arg)
        print(json.dumps(res, ensure_ascii=False))
    except Refus as e:
        print(json.dumps({"erreur": str(e)}, ensure_ascii=False))
    except Exception as e:  # jamais de clé dans une trace
        print(json.dumps({"erreur": masquer(type(e).__name__ + " : " + str(e))}, ensure_ascii=False))


if __name__ == "__main__":
    main()
