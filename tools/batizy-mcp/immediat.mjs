// « Envoyer immédiatement » (Jordan, 14/12/2026) : lancé par Claude Code après CHAQUE action de l'IA (hook PostToolUse, réglages écrits
// par GraphiDesk au lancement). Si Jordan a demandé qu'un message passe tout de suite, son texte est glissé à l'IA entre deux actions :
// elle n'est jamais coupée au milieu d'un fichier, et n'attend plus la fin de son tour pour le découvrir.
//   <session>\immediat.json            écrit par GraphiDesk : { ids: [...] } actions à transmettre tout de suite
//   <session>\immediat_transmis.json   écrit ici : { ids: [...] } déjà glissées à l'IA (une seule fois chacune)
// Le message reste « pas encore lu » jusqu'à ce que l'IA appelle batizy_attendre (photos, changement d'étape, journal).
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const lire = (f, defaut) => { try { return JSON.parse(fs.readFileSync(f, "utf8").replace(/^﻿/, "")); } catch { return defaut; } };

/** Texte à glisser à l'IA, ou "" s'il n'y a rien de nouveau */
export function aTransmettre(dir) {
  const demandes = lire(path.join(dir, "immediat.json"), {}).ids || [];
  if (!demandes.length) return "";
  const fait = path.join(dir, "immediat_transmis.json");
  const transmis = lire(fait, {}).ids || [], lues = lire(path.join(dir, "session.json"), {}).traitees || [];
  const ids = demandes.filter((i) => !transmis.includes(i) && !lues.includes(i));
  if (!ids.length) return "";
  const dos = path.join(dir, "entrees");
  const entrees = fs.readdirSync(dos).filter((f) => f.endsWith(".json")).sort().map((f) => lire(path.join(dos, f), {})).filter((e) => ids.includes(e.id));
  if (!entrees.length) return "";
  fs.writeFileSync(fait + ".tmp", JSON.stringify({ ids: [...transmis, ...entrees.map((e) => e.id)] }, null, 2), "utf8");
  fs.renameSync(fait + ".tmp", fait);
  const corps = entrees.map((e) => `[${e.type}${e.etape ? " · étape " + e.etape : ""}${e.photos?.length ? " · " + e.photos.length + " photo(s)" : ""}] ${String(e.texte || "").slice(0, 6000)}`).join("\n\n");
  return "MESSAGE IMMÉDIAT DE L'UTILISATEUR (bouton « Envoyer immédiatement » de GraphiDesk), arrivé pendant ton travail :\n" + corps +
    "\n\nAVANT toute autre action : lis-le avec batizy_attendre (secondes 1), qui te donne aussi les photos et le marque comme lu. Puis tiens-en compte " +
    "tout de suite : s'il change ou annule ce que tu es en train de faire, ne termine pas l'ancienne version (ne laisse pas de fichier à moitié écrit, " +
    "ni d'ancienne version dans un dossier de FAB). Sinon, reprends ton travail là où tu en étais.";
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // une panne ici ne doit jamais gêner l'IA : on se tait et on sort en succès
  try {
    const t = aTransmettre(process.argv[2]);
    if (t) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: t } }));
  } catch { /* rien */ }
}
