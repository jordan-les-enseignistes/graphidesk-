// VM DossIzy (Jordan, 10/12/2026) : Adobe tourne dans une machine virtuelle sur le PC du graphiste, plus aucune fenêtre Adobe
// ne s'ouvre devant lui. DossIzy dépose chaque lancement Adobe dans une file partagée (<racine>\_vm), l'agent de la VM
// (tools/vm/agent-vm.ps1) l'exécute et renvoie la sortie brute : le reste de DossIzy ne voit aucune différence.
//
// Interrupteur : <racine>\_vm\config.json = { "actif": true }. Absent ou false = Adobe du PC, comme avant.
// VM activée mais agent muet : ERREUR claire (jamais de repli silencieux sur l'Adobe du PC, qui ouvrirait des fenêtres chez lui),
// sauf si config.json dit { "repli": "local" }.
import fs from "node:fs";
import path from "node:path";

const lireJson = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8").replace(/^﻿/, "")); } catch { return null; } };
export const dossierVm = (racine) => path.join(racine, "_vm");
const SILENCE_MAX = 30_000;   // l'agent écrit son battement toutes les 5 s

/** "local" (Adobe du PC), "vm" (agent prêt) ou { erreur } (VM activée mais injoignable, sans repli permis) */
export function modeAdobe(racine) {
  const cfg = lireJson(path.join(dossierVm(racine), "config.json"));
  if (!cfg || cfg.actif !== true) return "local";
  const fa = path.join(dossierVm(racine), "agent.json"), a = lireJson(fa);
  // date écrite par l'agent (horloge de la VM) OU date du fichier sur le disque du PC : juste après la reprise d'une VM mise en
  // pause, son horloge retarde un moment, mais le fichier, lui, vient d'être réécrit
  let mtime = 0; try { mtime = fs.statSync(fa).mtimeMs; } catch { /* jamais écrit */ }
  // l'agent REMPLACE ce fichier toutes les 5 s : une lecture qui tombe pile pendant le remplacement échoue. Ce n'est pas une
  // panne (faux « ne répond plus » vus le 11/12/2026) : la date du fichier suffit alors, et on relit une fois.
  if (Date.now() - mtime < SILENCE_MAX) return "vm";
  if (a && Date.now() - a.t < SILENCE_MAX) return "vm";
  if (cfg.repli === "local") {
    try { fs.appendFileSync(path.join(dossierVm(racine), "repli.log"), new Date().toISOString() + "  VM silencieuse : Adobe lancé sur le PC" +
      (a ? " (dernier signe de vie il y a " + Math.round((Date.now() - Math.max(a.t, mtime)) / 1000) + " s)" : "") + "\n"); } catch { /* facultatif */ }
    return "local";
  }
  return { erreur: "la VM DossIzy ne répond pas (agent arrêté, VM éteinte ou session Windows fermée dans la VM)" +
    (a ? " — dernier signe de vie il y a " + Math.round((Date.now() - a.t) / 60000) + " min" : "") +
    ". Préviens Jordan avec batizy_message et termine ton tour ; ne lance pas Adobe autrement." };
}

/** Lance un .ps1 dans la VM et attend sa fin : même forme de résultat que lancer() (code, stdout, stderr, tue) */
export async function psVm(racine, fichier, args, delaiMs, { attente = 400 } = {}) {
  const file = dossierVm(racine);
  fs.mkdirSync(file, { recursive: true });
  const base = path.join(file, Date.now() + "_" + process.pid + "_" + Math.random().toString(36).slice(2, 8));
  // échéance : une demande que DossIzy n'attend plus (tour arrêté, connecteur tué) n'est jamais exécutée par l'agent
  fs.writeFileSync(base + ".demande.json.tmp", JSON.stringify({ script: fichier, args: args.map(String), delai_ms: delaiMs, expire: Date.now() + 60_000 }));
  fs.renameSync(base + ".demande.json.tmp", base + ".demande.json");
  // l'agent applique lui-même le délai ; on lui laisse 2 min de plus (prise de la demande, arrêt propre)
  const fin = Date.now() + delaiMs + 120_000;
  try {
    for (;;) {
      const r = lireJson(base + ".resultat.json");
      if (r) {
        return { code: r.code ?? 1, stdout: Buffer.from(r.stdout_b64 || "", "base64").toString("utf8"),
          stderr: Buffer.from(r.stderr_b64 || "", "base64").toString("utf8"), tue: !!r.tue, duree_ms: r.duree_ms };
      }
      if (Date.now() > fin) return { code: 1, stdout: "", stderr: "VM DossIzy : pas de réponse de l'agent dans le délai", tue: true };
      await new Promise((ok) => setTimeout(ok, attente));
    }
  } finally {
    for (const ext of [".demande.json", ".resultat.json"]) { try { fs.unlinkSync(base + ext); } catch { /* déjà parti */ } }
  }
}
