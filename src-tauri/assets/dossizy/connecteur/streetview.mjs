// Street View pour DossIzy (alpha) : retrouver la façade du client, se déplacer dans la rue, la regarder en HD.
// Tout le travail (Google, tuiles, compteur mensuel, rendu redressé) est dans outils/streetview.py ; ici, seulement les outils MCP.
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";

export function enregistrerStreetView(serveur, { py, texte, image, repondre, proteger, S }) {
  const lancerSv = async (cmd, args) => {
    const r = await py("streetview.py", [cmd, JSON.stringify(args)], 240000);
    let j;
    try { j = JSON.parse(r.stdout); } catch { throw new Error("Street View : réponse illisible " + (r.stderr || r.stdout).slice(-400)); }
    if (j.erreur) throw new Error(j.erreur);
    return j;
  };
  const sortie = (id, prefixe, nom) => {
    const base = ("streetview_" + (nom || prefixe)).replace(/[^\w.-]+/g, "_").slice(0, 80);
    let f = path.join(S.dossierApercus(id), base + ".jpg");
    for (let i = 2; fs.existsSync(f); i++) f = path.join(S.dossierApercus(id), base + "_" + i + ".jpg");
    return f;
  };
  const cache = (id) => path.join(S.dossierSession(id), "streetview_tuiles");

  serveur.registerTool("batizy_streetview_lieu", {
    title: "Street View : trouver un point de vue",
    description: "Cherche la vue Street View (prise depuis la rue) la plus proche d'une adresse ou d'un point GPS, ou décrit une vue connue (`pano`). " +
      "Renvoie : identifiant `pano`, date de prise de vue, position, adresse Google, et les `voisins` (vues voisines dans la rue, avec leur cap) " +
      "pour se déplacer : appeler de nouveau cet outil avec le `pano` d'un voisin pour avancer. Si Google n'a aucune image, la réponse le dit (`trouve: false`). " +
      "Gratuit (métadonnées).",
    inputSchema: {
      id: z.string(),
      adresse: z.string().optional().describe("adresse du chantier (n°, rue, code postal, ville)"),
      lat: z.number().optional(), lng: z.number().optional(),
      rayon: z.number().min(10).max(1000).default(50).describe("rayon de recherche en mètres"),
      pano: z.string().optional().describe("identifiant d'une vue déjà trouvée (ex. un voisin) : se déplacer dessus"),
    },
  }, (a) => proteger(async () => {
    const r = a.pano ? await lancerSv("lieu", { pano: a.pano })
      : await lancerSv("chercher", a.adresse ? { adresse: a.adresse, rayon: a.rayon } : { lat: a.lat, lng: a.lng, rayon: a.rayon });
    return repondre(texte(r));
  }));

  serveur.registerTool("batizy_streetview_tour", {
    title: "Street View : tour d'horizon",
    description: "Tour d'horizon depuis une vue Street View : 4 vues redressées (perspective normale, comme à l'écran dans Street View) à 90° les unes des autres, " +
      "cap indiqué sur chaque vue. Pour s'orienter et repérer la façade avant de la regarder en détail (batizy_streetview_vue). " +
      "Image rangée dans apercus\\ de la session. ~15 tuiles.",
    inputSchema: { id: z.string(), pano: z.string(), nom: z.string().optional() },
  }, (a) => proteger(async () => {
    const f = sortie(a.id, "tour_" + a.pano.slice(0, 8), a.nom);
    const r = await lancerSv("panorama", { pano: a.pano, sortie: f, cache: cache(a.id) });
    return repondre(texte(r), image(r.image));
  }));

  const cibleSchema = {
    pano: z.string().optional().describe("vue d'où l'on voit la façade"), cap: z.number().min(0).max(360).optional().describe("direction de la façade depuis cette vue"),
    distance: z.number().min(2).max(60).default(12).describe("distance approximative de la façade depuis cette vue, en mètres"),
    lat: z.number().optional(), lng: z.number().optional(),
  };
  const cible = (a) => (a.lat != null && a.lng != null ? { lat: a.lat, lng: a.lng } : { pano: a.pano, cap: a.cap, distance: a.distance });
  const verifierCible = (a) => {
    if (!(a.lat != null && a.lng != null) && !(a.pano && a.cap != null)) throw new Error("donner la façade : pano + cap (+ distance), ou lat + lng");
  };

  serveur.registerTool("batizy_streetview_annees", {
    title: "Street View : dates disponibles",
    description: "Liste les vues Street View disponibles autour d'une façade, par date de prise de vue (passages de la voiture Google, puis photos 360° " +
      "d'autres auteurs), avec pour chacune sa distance à la façade et le cap pour la regarder. Gratuit (métadonnées).",
    inputSchema: { id: z.string(), ...cibleSchema },
  }, (a) => proteger(async () => { verifierCible(a); return repondre(texte(await lancerSv("annees", cible(a)))); }));

  serveur.registerTool("batizy_streetview_comparer", {
    title: "Street View : comparer les années",
    description: "Planche de la MÊME façade vue à chaque date de prise de vue disponible (vue la plus proche de chaque passage, à moins de 30 m, " +
      "dirigée vers la façade), pour choisir la photo où la devanture est la plus dégagée (pas de véhicule, d'échafaudage, de palissade, d'arbre devant) " +
      "et la mieux cadrée. Renvoie pour chaque vignette son pano et son cap, à rendre ensuite en HD avec batizy_streetview_vue. ~5 à 15 tuiles par date.",
    inputSchema: { id: z.string(), ...cibleSchema, max: z.number().int().min(2).max(8).default(6), inclinaison: z.number().min(-30).max(40).default(5), nom: z.string().optional() },
  }, (a) => proteger(async () => {
    verifierCible(a);
    const f = sortie(a.id, "comparer_" + (a.pano ? a.pano.slice(0, 8) : "point"), a.nom);
    const r = await lancerSv("comparer", { ...cible(a), max: a.max, inclinaison: a.inclinaison, sortie: f, cache: cache(a.id) });
    return repondre(texte(r), image(r.image));
  }));

  serveur.registerTool("batizy_streetview_vue", {
    title: "Street View : regarder",
    description: "Vue Street View redressée (perspective normale, comme un humain la voit dans Street View, sans effet fisheye) depuis une vue `pano` : " +
      "`cap` = direction regardée (0 = nord, 90 = est, 180 = sud, 270 = ouest), `inclinaison` = lever (+) ou baisser (−) le regard, " +
      "`champ` = angle de vue (70 = normal, 30 = zoom sur une enseigne ou un détail, 100 = grand angle). Haute définition (tuiles Google). " +
      "Image JPEG rangée dans apercus\\ de la session (utilisable dans batizy_etape). Date de prise de vue et © Google inscrits sur l'image. ~6 à 25 tuiles.",
    inputSchema: {
      id: z.string(), pano: z.string(),
      cap: z.number().min(0).max(360), inclinaison: z.number().min(-60).max(60).default(0),
      champ: z.number().min(10).max(110).default(70),
      largeur: z.number().int().min(400).max(3200).default(1600), hauteur: z.number().int().min(300).max(2400).default(1000),
      nom: z.string().optional(),
    },
  }, (a) => proteger(async () => {
    const f = sortie(a.id, a.pano.slice(0, 8) + "_cap" + Math.round(a.cap), a.nom);
    const r = await lancerSv("vue", { pano: a.pano, cap: a.cap, inclinaison: a.inclinaison, champ: a.champ, largeur: a.largeur, hauteur: a.hauteur, sortie: f, cache: cache(a.id) });
    return repondre(texte(r), image(r.image));
  }));
}
