/**
 * VérifIzy — analyse en cours : étapes, pourcentage, durée restante, ce que
 * l'assistant fait en ce moment ; puis, s'il en a, son bilan et ses questions
 * (réponses par boutons) avant le rapport.
 */
import { useState } from "react";
import { Check, Send, ThumbsDown } from "lucide-react";
import type { Attente } from "@/lib/verifFab/conversation";
import { formaterDuree } from "@/lib/verifFab/inventaire";
import { BOUTON_PRINCIPAL, CARTE, MONO, NIVEAUX, SORA } from "./theme";
import { useAlphaAdmin } from "@/lib/alpha";

export type EtatEtape = "fait" | "encours" | "avenir";
export interface Etape { nom: string; etat: EtatEtape; compte?: string }

export interface Progression {
  etapes: Etape[];
  pourcent: number;
  resteSec: number | null;
  action: string;
}

export function EcranAnalyse(props: {
  titre: string;
  progression: Progression;
  occupe: boolean;
  attente: Attente | null;
  bilan: { erreurs: string[]; alertes: string[]; remarques: string[]; conforme: string } | null;
  onRepondre: (reponses: string[], precision: string) => void;
  onCibler: (choisis: string[]) => void;
  /** présent quand l'analyse s'est arrêtée sans rapport ni question */
  onRelancer?: () => void;
  /** dans une carte (DossIzy, alpha) : sans les marges de page, titre plus petit */
  compact?: boolean;
  /** alpha : envoyer les points ET les réponses choisies à DossIzy (au lieu de répondre tout de suite) */
  onEnvoyerDossizy?: (reponses: string[], precision: string) => void;
  /** alpha : les points sont partis en correction dans DossIzy, la vérification reprendra seule */
  attenteDossizy?: boolean;
}) {
  const alphaAdmin = useAlphaAdmin();
  const p = props.progression;
  // points du bilan contestés par le graphiste, avec sa raison : envoyés avec ses réponses
  const [contestes, setContestes] = useState<Map<string, string>>(new Map());
  const peutContester = !!props.attente && !props.attente.ciblage && !props.occupe;
  const contester = (t: string) => setContestes((s) => { const n = new Map(s); if (n.has(t)) n.delete(t); else n.set(t, ""); return n; });
  const motiver = (t: string, raison: string) => setContestes((s) => new Map(s).set(t, raison));
  const ligne = (niveau: "erreur" | "alerte" | "remarque", t: string, i: number) => (
    <Ligne key={`${niveau}${i}`} niveau={niveau} texte={t} conteste={contestes.has(t)} raison={contestes.get(t) ?? ""}
      onContester={peutContester ? () => contester(t) : undefined} onRaison={(r) => motiver(t, r)} />
  );
  const avecContestes = (precision: string) => {
    const liste = [...contestes];
    const ajout = liste.length
      ? `Points du bilan CONTESTÉS par le graphiste (ne les garde ni en erreur, ni en alerte, ni en remarque ; si sa raison décrit une façon de faire générale de l'atelier, propose-la avec proposer_regle) :\n${liste.map(([t, r]) => `• ${t}${r.trim() ? `\n  Raison du graphiste : ${r.trim()}` : ""}`).join("\n")}`
      : "";
    return [precision.trim(), ajout].filter(Boolean).join("\n\n");
  };
  const repondre = (reponses: string[], precision: string) => props.onRepondre(reponses, avecContestes(precision));
  const envoyerDossizy = props.onEnvoyerDossizy ? (reponses: string[], precision: string) => props.onEnvoyerDossizy!(reponses, avecContestes(precision)) : undefined;
  return (
    <main className={props.compact ? "w-full flex flex-col gap-4" : "w-full max-w-[960px] mx-auto px-8 pt-10 pb-14 flex flex-col gap-5"}>
      <section className={`${CARTE} ${props.compact ? "p-5 gap-4" : "p-[30px] gap-6"} flex flex-col`}>
        <div className="flex flex-wrap justify-between items-end gap-4">
          <div>
            <span className="text-[13px] font-bold tracking-[1px] uppercase text-[var(--vz-accent-hi)]">Étape 2 sur 2 · Analyse</span>
            <h1 style={SORA} className={`mt-1.5 mb-0 font-bold tracking-[-0.5px] ${props.compact ? "text-[20px]" : "text-[28px]"}`}>
              {props.attente ? "J'ai besoin de toi avant de conclure" : props.titre}
            </h1>
          </div>
          <div className="text-right">
            <span style={SORA} className="block font-bold text-[30px] text-[var(--vz-accent-hi)]">{Math.round(p.pourcent)} %</span>
            <span className="text-[14px] text-[var(--vz-muted)]">
              {props.attente ? "en attente de tes réponses" : p.resteSec != null ? `encore environ ${formaterDuree(p.resteSec)}` : "estimation en cours…"}
            </span>
          </div>
        </div>

        <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(p.pourcent)} aria-label="Progression de l'analyse"
          className="h-3 rounded-full bg-[var(--vz-surface2)] overflow-hidden">
          <div className="h-full rounded-full bg-[var(--vz-accent)] transition-[width] duration-700" style={{ width: `${p.pourcent}%` }} />
        </div>

        <ol className="list-none m-0 p-0 grid gap-2" style={{ gridTemplateColumns: `repeat(${p.etapes.length}, minmax(0, 1fr))` }}>
          {p.etapes.map((e, i) => (
            <li key={e.nom} className="flex flex-col items-center gap-2 text-center">
              <span className={`w-[34px] h-[34px] rounded-full border-2 flex items-center justify-center text-[12px] font-extrabold ${
                e.etat === "fait" ? "bg-[var(--vz-accent)] border-[var(--vz-accent)] text-white"
                  : e.etat === "encours" ? "border-[var(--vz-accent-hi)] text-[var(--vz-accent-hi)]"
                    : "bg-[var(--vz-surface2)] border-[var(--vz-surface2)] text-[var(--vz-muted)]"}`}>
                {e.etat === "fait" ? <Check className="w-4 h-4" /> : e.compte ?? i + 1}
              </span>
              <span className={`text-[13px] font-semibold ${e.etat === "encours" ? "text-[var(--vz-accent-hi)]" : e.etat === "fait" ? "" : "text-[var(--vz-muted)]"}`}>{e.nom}</span>
            </li>
          ))}
        </ol>

        {props.occupe && (
          <div className="flex items-center gap-3 px-4 py-3.5 rounded-xl bg-[var(--vz-surface2)]">
            <span className="w-[9px] h-[9px] rounded-full bg-[var(--vz-accent-hi)] shrink-0 animate-pulse" />
            <span className="text-[15px]">{p.action}</span>
          </div>
        )}
      </section>

      {props.bilan && (props.bilan.erreurs.length > 0 || props.bilan.alertes.length > 0 || props.bilan.remarques.length > 0 || props.bilan.conforme) && (
        <section className="flex flex-col gap-2.5">
          <h2 style={SORA} className="m-0 font-semibold text-[17px]">Déjà repéré</h2>
          {props.bilan.erreurs.map((t, i) => ligne("erreur", t, i))}
          {props.bilan.alertes.map((t, i) => ligne("alerte", t, i))}
          {props.bilan.remarques.map((t, i) => ligne("remarque", t, i))}
          {props.bilan.conforme && <Ligne niveau="ok" texte={props.bilan.conforme} />}
        </section>
      )}

      {alphaAdmin && props.attente && !props.occupe && props.attenteDossizy && (
        <section className={`${CARTE} p-[22px] flex flex-col gap-1.5 border-[var(--vz-que-bord)]`}>
          <span style={SORA} className="font-semibold text-[17px] text-[var(--vz-que)]">En attente de DossIzy</span>
          <span className="text-[14.5px]">Les points et tes réponses sont partis en correction dans DossIzy. Je reprends seul dès qu'il représente les fichiers de FAB : je relis les nouveaux fichiers, puis je rends le rapport.</span>
        </section>
      )}
      {props.attente && !props.occupe && !(alphaAdmin && props.attenteDossizy) && (props.attente.ciblage
        ? <CarteCiblageVz key={props.attente.toolUseId} attente={props.attente} onValider={props.onCibler} />
        : <CarteQuestionsVz key={props.attente.toolUseId} attente={props.attente} onRepondre={repondre} onEnvoyerDossizy={envoyerDossizy} />)}

      {props.occupe && !props.attente && (
        <p className="text-[14px] text-[var(--vz-muted)] m-0">Tu peux aller ailleurs dans GraphiDesk : l'analyse continue et je te préviens dès que j'ai fini. Ne ferme pas l'application.</p>
      )}

      {!props.occupe && !props.attente && props.onRelancer && (
        <section className={`${CARTE} p-[22px] flex flex-wrap gap-4 items-center justify-between`}>
          <span className="text-[15px]">Cette analyse s'est interrompue avant le rapport (application fermée ou coupure réseau).</span>
          <button type="button" onClick={props.onRelancer} className={BOUTON_PRINCIPAL}>Relancer la vérification</button>
        </section>
      )}
    </main>
  );
}

function Ligne({ niveau, texte, conteste, raison, onContester, onRaison }: {
  niveau: keyof typeof NIVEAUX; texte: string; conteste?: boolean; raison?: string;
  onContester?: () => void; onRaison?: (r: string) => void;
}) {
  const n = NIVEAUX[niveau];
  return (
    <div className={`${CARTE} flex flex-col gap-2.5 px-4 py-3.5`}>
    <div className="flex gap-3 items-start">
      <span className={`text-[12px] font-bold rounded-full px-2.5 py-1 whitespace-nowrap ${n.classe} ${conteste ? "opacity-60" : ""}`}>{n.nom}</span>
      <span className={`text-[15px] flex-1 ${conteste ? "line-through opacity-60" : ""}`}>{texte}</span>
      {onContester && (
        <button type="button" onClick={onContester} aria-pressed={!!conteste}
          title={conteste ? "Annuler la contestation" : "Ce n'est pas une erreur : VérifIzy en tiendra compte avec tes réponses"}
          className={`shrink-0 inline-flex items-center gap-1 text-[12px] font-semibold min-h-[30px] px-2.5 rounded-lg border ${conteste
            ? "border-[var(--vz-accent-hi)] text-[var(--vz-accent-hi)]"
            : "border-[var(--vz-border)] text-[var(--vz-muted)] hover:border-[var(--vz-accent-hi)]"}`}>
          <ThumbsDown className="w-3.5 h-3.5" /> {conteste ? "Contesté" : "Pas d'accord"}
        </button>
      )}
    </div>
    {conteste && onContester && onRaison && (
      <textarea value={raison} onChange={(e) => onRaison(e.target.value)} autoFocus rows={2}
        aria-label="Pourquoi n'es-tu pas d'accord ?"
        placeholder="Pourquoi ? (ex. : découpe droite, la limite de 2000 mm ne s'applique pas) — VérifIzy en tient compte, et Jordan valide s'il faut en faire une règle."
        className="w-full rounded-xl border border-[var(--vz-border)] bg-[var(--vz-surface2)] text-[var(--vz-text)] text-[14px] px-3 py-2 placeholder:text-[var(--vz-muted)] outline-none focus:border-[var(--vz-accent-hi)] resize-y" />
    )}
    </div>
  );
}

function CarteQuestionsVz({ attente, onRepondre, onEnvoyerDossizy }: { attente: Attente; onRepondre: (r: string[], p: string) => void; onEnvoyerDossizy?: (r: string[], p: string) => void }) {
  const alphaAdmin = useAlphaAdmin();
  const [choix, setChoix] = useState<string[]>(() => attente.questions.map(() => ""));
  const [precision, setPrecision] = useState("");
  const complet = choix.every((c) => c.trim());
  return (
    <section className={`${CARTE} p-[22px] flex flex-col gap-5 border-[var(--vz-que-bord)]`}>
      <span style={SORA} className="font-semibold text-[18px] text-[var(--vz-que)]">
        {attente.questions.length > 1 ? `${attente.questions.length} questions` : "Une question"} avant le rapport
      </span>
      {attente.questions.map((q, i) => (
        <div key={i} className="flex flex-col gap-2.5">
          <p className="m-0 text-[15px]"><span className="font-bold">{i + 1}.</span> {q.question}</p>
          <div className="flex flex-wrap gap-2">
            {q.choix.map((c) => (
              <button key={c} type="button" aria-pressed={choix[i] === c}
                onClick={() => setChoix((v) => v.map((x, j) => (j === i ? c : x)))}
                className={`min-h-[40px] px-3.5 rounded-xl text-[14px] font-semibold border ${choix[i] === c
                  ? "bg-[var(--vz-accent)] border-[var(--vz-accent)] text-white"
                  : "border-[var(--vz-border)] text-[var(--vz-text)] hover:border-[var(--vz-accent-hi)]"}`}>
                {c}
              </button>
            ))}
            <label className="sr-only" htmlFor={`vz-autre-${i}`}>Autre réponse</label>
            <input id={`vz-autre-${i}`} placeholder="Autre réponse…"
              value={q.choix.includes(choix[i]) ? "" : choix[i]}
              onChange={(e) => setChoix((v) => v.map((x, j) => (j === i ? e.target.value : x)))}
              className="flex-1 min-w-[12rem] min-h-[40px] px-3 rounded-xl border border-[var(--vz-border)] bg-[var(--vz-surface2)] text-[var(--vz-text)] text-[14px] placeholder:text-[var(--vz-muted)]" />
          </div>
        </div>
      ))}
      <div className="flex gap-2">
        <label className="sr-only" htmlFor="vz-precision">Précision</label>
        <input id="vz-precision" value={precision} onChange={(e) => setPrecision(e.target.value)} placeholder="Une précision à ajouter ? (facultatif)"
          className="flex-1 min-h-[46px] px-3 rounded-xl border border-[var(--vz-border)] bg-[var(--vz-surface2)] text-[var(--vz-text)] text-[14px] placeholder:text-[var(--vz-muted)]" />
        <button type="button" disabled={!complet} onClick={() => onRepondre(choix, precision)} className={BOUTON_PRINCIPAL}>
          <Send className="w-4 h-4" /> Répondre
        </button>
      </div>
      {alphaAdmin && onEnvoyerDossizy && (
        // alpha : les points partent en correction dans DossIzy avec ces réponses ; la vérification reprendra quand il aura fini
        <button type="button" onClick={() => onEnvoyerDossizy(choix, precision)}
          className="self-start min-h-[40px] px-3.5 rounded-xl text-[14px] font-semibold border border-[var(--vz-accent-hi)] text-[var(--vz-text)] hover:bg-[var(--vz-surface2)] flex items-center gap-2">
          <Send className="w-4 h-4" /> Envoyer les points et mes réponses à DossIzy
        </button>
      )}
    </section>
  );
}

function CarteCiblageVz({ attente, onValider }: { attente: Attente; onValider: (c: string[]) => void }) {
  const groupes = attente.ciblage ?? [];
  const [coches, setCoches] = useState<Set<string>>(() => new Set(groupes.flatMap((g) => g.fichiers.filter((f) => f.conseille).map((f) => f.chemin))));
  const basculer = (c: string) => setCoches((s) => { const n = new Set(s); if (n.has(c)) n.delete(c); else n.add(c); return n; });
  return (
    <section className={`${CARTE} p-[22px] flex flex-col gap-3`}>
      <span style={SORA} className="font-semibold text-[18px]">J'aimerais regarder d'autres fichiers</span>
      {groupes.map((g) => (
        <div key={g.titre} className="flex flex-col gap-1.5">
          <span className="text-[12px] uppercase tracking-wide text-[var(--vz-muted)]">{g.titre}</span>
          {g.fichiers.map((f) => (
            <label key={f.chemin} className="flex gap-3 items-start px-3 py-2.5 rounded-xl bg-[var(--vz-surface2)] cursor-pointer">
              <input type="checkbox" checked={coches.has(f.chemin)} onChange={() => basculer(f.chemin)} className="w-[18px] h-[18px] mt-0.5 accent-[#186FB7]" />
              <span className="flex flex-col gap-0.5 min-w-0">
                <span style={MONO} className="text-[14px] font-semibold break-all">{f.chemin}</span>
                <span className="text-[13px] text-[var(--vz-muted)]">{f.pourquoi}</span>
              </span>
            </label>
          ))}
        </div>
      ))}
      <div className="flex justify-end">
        <button type="button" onClick={() => onValider([...coches])} className={BOUTON_PRINCIPAL}>
          {coches.size ? `Examiner ${coches.size} fichier${coches.size > 1 ? "s" : ""}` : "N'examiner aucun fichier"}
        </button>
      </div>
    </section>
  );
}
