// Rubriques des consignes de DossIzy (Jordan, 15/12/2026 : « Ajouter à : SKILL.md » n'est pas parlant).
// Une règle apprise est rangée dans une RUBRIQUE (un titre « ## … » d'un fichier de consignes), présentée en clair ;
// la plus proche du texte est présélectionnée, et une règle déjà présente dans les consignes est signalée (doublon).

export interface FichierConsignes { chemin: string; contenu: string }
export interface Rubrique {
  valeur: string;          // « chemin::titre exact » (envoyé à la base)
  chemin: string;
  titre: string;           // ligne de titre exacte, ex. « ## 2. Maquette à plat (.ai, 1:10, CMJN) »
  groupe: string;          // libellé du groupe affiché
  libelle: string;         // libellé de l'option affichée
  nouvelle?: boolean;      // rubrique à créer
  corps: string;           // texte de la rubrique (pour la présélection)
}
export interface Doublon { rubrique: string; extrait: string; score: number }

const MOTS_VIDES = new Set(["dans", "pour", "avec", "plus", "sont", "etre", "cette", "cela", "tout", "tous", "toute", "toutes",
  "elle", "elles", "leur", "leurs", "nous", "vous", "mais", "donc", "comme", "sans", "sous", "entre", "chaque", "aussi", "jamais",
  "toujours", "faut", "doit", "doivent", "fait", "faire", "quand", "alors", "ainsi", "avant", "apres", "depuis", "encore", "meme",
  "regle", "validee", "jordan", "dossier", "dossiers"]);

export function mots(texte: string): Set<string> {
  return new Set(texte.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").split(/[^a-z0-9_]+/)
    .filter((m) => m.length >= 4 && !MOTS_VIDES.has(m)));
}

function commun(a: Set<string>, b: Set<string>) {
  let n = 0;
  for (const m of a) if (b.has(m)) n++;
  return n;
}

function groupeDe(chemin: string): string {
  if (chemin === "SKILL.md") return "Consignes générales (BAT, maquette, VT, rangement…)";
  if (chemin === "fab/00_ANNUAIRE.md") return "Fichiers de FAB — annuaire";
  if (chemin === "fab/01_COMMUN.md") return "Fichiers de FAB — règles communes";
  if (chemin.startsWith("fab/")) return "Recettes de FAB";
  return chemin.replace(/\.md$/, "");
}

const nettoyer = (titre: string) => titre.replace(/^#+\s*/, "").trim();

/** Rubriques de tous les fichiers : titres de niveau 2 (ou le titre du fichier s'il n'en a pas) */
export function lireRubriques(fichiers: FichierConsignes[]): Rubrique[] {
  const res: Rubrique[] = [];
  for (const f of fichiers) {
    const lignes = f.contenu.replace(/\r\n/g, "\n").split("\n");
    const titres = lignes.map((l, i) => ({ l: l.trim(), i })).filter((x) => /^#{1,2} /.test(x.l));
    const niv2 = titres.filter((x) => x.l.startsWith("## "));
    const retenus = niv2.length ? niv2 : titres.slice(0, 1);
    retenus.forEach((t, k) => {
      const fin = k + 1 < retenus.length ? retenus[k + 1].i : lignes.length;
      const groupe = groupeDe(f.chemin);
      res.push({ valeur: `${f.chemin}::${t.l}`, chemin: f.chemin, titre: t.l, groupe,
        libelle: nettoyer(t.l), corps: lignes.slice(t.i, fin).join("\n") });
    });
  }
  return res;
}

/** Rubrique « Franchise X » : existante, sinon proposée à la création dans les consignes générales */
export function rubriqueFranchise(rubriques: Rubrique[], franchise: string | null): Rubrique | null {
  if (!franchise?.trim()) return null;
  const nom = franchise.trim();
  const existe = rubriques.find((r) => mots(r.libelle).has([...mots(nom)][0] ?? "§") && /franchise/i.test(r.libelle));
  if (existe) return existe;
  const titre = `## Franchise ${nom}`;
  return { valeur: `SKILL.md::${titre}`, chemin: "SKILL.md", titre, groupe: groupeDe("SKILL.md"),
    libelle: `Nouvelle rubrique : Franchise ${nom}`, nouvelle: true, corps: "" };
}

/** Rubrique présélectionnée : celle de la franchise s'il y en a une, sinon la plus proche du texte (titre compté triple),
 *  sinon la première rubrique du fichier proposé par l'IA. */
export function suggerer(rubriques: Rubrique[], texte: string, franchise: Rubrique | null, fichierIA: string): Rubrique | null {
  if (franchise) return franchise;
  const m = mots(texte);
  let mieux: Rubrique | null = null, score = 0;
  for (const r of rubriques) {
    if (/journal des tests/i.test(r.libelle)) continue;
    const s = 3 * commun(m, mots(r.libelle)) + commun(m, mots(r.corps)) / Math.sqrt(1 + mots(r.corps).size / 40);
    if (s > score) { score = s; mieux = r; }
  }
  return mieux ?? rubriques.find((r) => r.chemin === fichierIA) ?? rubriques[0] ?? null;
}

/** Règle déjà présente ? Compare le texte à chaque puce / paragraphe des consignes (mots en commun / plus petit des deux). */
export function chercherDoublon(rubriques: Rubrique[], texte: string, seuil = 0.5): Doublon | null {
  const m = mots(texte);
  if (m.size < 4) return null;
  let mieux: Doublon | null = null;
  for (const r of rubriques) {
    const blocs = r.corps.split(/\n(?=\s*(?:[-*]|\d+\.) )|\n\s*\n/).map((b) => b.trim()).filter((b) => b && !b.startsWith("#"));
    for (const b of blocs) {
      const mb = mots(b);
      if (mb.size < 4) continue;
      const score = commun(m, mb) / Math.min(m.size, mb.size);
      if (score >= seuil && (!mieux || score > mieux.score)) {
        const propre = b.replace(/^\s*(?:[-*]|\d+\.)\s+/, "").replace(/\*\*|`/g, "").replace(/\s+/g, " ").trim();
        mieux = { rubrique: `${r.groupe} › ${r.libelle}`, extrait: propre.length > 260 ? propre.slice(0, 257) + "…" : propre, score };
      }
    }
  }
  return mieux;
}
