/**
 * BATizy — espace admin (Jordan) : statistiques (BAT, validations, coût de la clé dédiée, relances InDesign)
 * et validation des règles (proposées par l'apprentissage ou par les graphistes, générales / franchise / perso partagées).
 */
import { useEffect, useState } from "react";
import { Check, Loader2, Plus, X } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { BOUTON_PRINCIPAL, BOUTON_SECONDAIRE, CARTE, SORA } from "./theme";

interface Regle { id: string; niveau: string; franchise: string | null; texte: string; origine: string | null; statut: string; partagee: boolean; created_at: string }
interface Stats { bats: number; parEtat: Record<string, number>; cout: number; coutMoyen: number; relances: number; dureeMoy: number }

const NOM_ETAT: Record<string, string> = {
  en_preparation: "En préparation", genere: "Générés, à relire", valide_tel_quel: "Validés tels quels",
  valide_modifie: "Validés après retouche", modifs_demandees: "Modifications demandées",
};

export function EspaceAdminBat({ onFermer }: { onFermer: () => void }) {
  const [stats, setStats] = useState<Stats | null>(null);
  const [regles, setRegles] = useState<Regle[]>([]);
  const [onglet, setOnglet] = useState<"proposee" | "validee" | "refusee">("proposee");
  const [nouvelle, setNouvelle] = useState({ niveau: "generale", franchise: "", texte: "" });
  const [charge, setCharge] = useState(true);

  const charger = async () => {
    setCharge(true);
    const [b, u, r] = await Promise.all([
      supabase.from("batizy_bat").select("etat, relances, duree_generation_s"),
      supabase.from("batizy_usage").select("cout_usd, bat_id"),
      supabase.from("batizy_regles").select("*").order("created_at", { ascending: false }),
    ]);
    const bats = b.data ?? [];
    const parEtat: Record<string, number> = {};
    for (const x of bats) parEtat[x.etat] = (parEtat[x.etat] ?? 0) + 1;
    const cout = (u.data ?? []).reduce((s, x) => s + Number(x.cout_usd ?? 0), 0);
    const avecCout = new Set((u.data ?? []).map((x) => x.bat_id)).size || 1;
    const durees = bats.map((x) => x.duree_generation_s).filter((x): x is number => !!x);
    setStats({
      bats: bats.length, parEtat, cout, coutMoyen: cout / avecCout,
      relances: bats.reduce((s, x) => s + (x.relances ?? 0), 0),
      dureeMoy: durees.length ? durees.reduce((s, x) => s + x, 0) / durees.length : 0,
    });
    setRegles((r.data ?? []) as Regle[]);
    setCharge(false);
  };
  useEffect(() => { void charger(); }, []);

  const statuer = async (id: string, statut: "validee" | "refusee") => {
    await supabase.from("batizy_regles").update({ statut, validee_le: statut === "validee" ? new Date().toISOString() : null }).eq("id", id);
    void charger();
  };
  const ajouter = async () => {
    if (!nouvelle.texte.trim()) return;
    await supabase.from("batizy_regles").insert({
      niveau: nouvelle.niveau, franchise: nouvelle.niveau === "franchise" ? nouvelle.franchise.trim() || null : null,
      texte: nouvelle.texte.trim(), origine: "Ajoutée par l'admin", statut: "validee", validee_le: new Date().toISOString(),
    });
    setNouvelle({ niveau: "generale", franchise: "", texte: "" });
    void charger();
  };

  const visibles = regles.filter((r) => r.statut === onglet && (r.niveau !== "perso" || r.partagee || onglet !== "proposee"));
  const nbProposees = regles.filter((r) => r.statut === "proposee").length;

  return (
    <main className="w-full max-w-[1240px] mx-auto px-8 pt-10 pb-14 flex flex-col gap-6">
      <div className="flex items-end justify-between gap-3 flex-wrap">
        <h1 style={SORA} className="m-0 font-bold text-[28px] tracking-[-0.6px]">Espace admin BATizy</h1>
        <button type="button" onClick={onFermer} className={BOUTON_SECONDAIRE}><X className="w-4 h-4" /> Fermer</button>
      </div>
      {charge && !stats ? <Loader2 className="w-6 h-6 animate-spin text-[var(--vz-accent-hi)]" /> : stats && (
        <section className="grid gap-3 grid-cols-2 lg:grid-cols-5">
          {[
            ["BAT générés", String(stats.bats)],
            ["Validés tels quels", String(stats.parEtat.valide_tel_quel ?? 0)],
            ["Coût total (clé BATizy)", `${stats.cout.toFixed(2)} $`],
            ["Coût moyen par BAT", `${stats.coutMoyen.toFixed(2)} $`],
            ["Plantages InDesign rattrapés", String(stats.relances)],
          ].map(([t, v]) => (
            <div key={t} className={`${CARTE} p-4`}>
              <div className="text-[13px] text-[var(--vz-muted)]">{t}</div>
              <div style={SORA} className="text-[26px] font-bold mt-1">{v}</div>
            </div>
          ))}
          <div className={`${CARTE} p-4 col-span-2 lg:col-span-5 flex flex-wrap gap-x-6 gap-y-1 text-[14px]`}>
            {Object.entries(stats.parEtat).map(([e, n]) => <span key={e}><b>{n}</b> <span className="text-[var(--vz-muted)]">{NOM_ETAT[e] ?? e}</span></span>)}
            {stats.dureeMoy > 0 && <span><b>{Math.round(stats.dureeMoy)} s</b> <span className="text-[var(--vz-muted)]">de mise en page en moyenne</span></span>}
          </div>
        </section>
      )}

      <section className={`${CARTE} p-5 flex flex-col gap-4`}>
        <div className="flex items-center gap-2 flex-wrap">
          <span style={SORA} className="font-semibold text-[17px] mr-2">Règles</span>
          {(["proposee", "validee", "refusee"] as const).map((o) => (
            <button key={o} type="button" onClick={() => setOnglet(o)}
              className={`rounded-full px-3 py-1.5 text-[13.5px] font-semibold border ${onglet === o ? "border-[var(--vz-accent-hi)] bg-[var(--bz-accent-bg)] text-[var(--vz-accent-hi)]" : "border-[var(--vz-border)] text-[var(--vz-muted)]"}`}>
              {o === "proposee" ? `À valider (${nbProposees})` : o === "validee" ? "Validées" : "Refusées"}
            </button>
          ))}
        </div>
        {visibles.length === 0 && <div className="text-[14px] text-[var(--vz-muted)]">Aucune règle ici.</div>}
        {visibles.map((r) => (
          <div key={r.id} className="flex items-start gap-3 border-t border-[var(--vz-border)] pt-3">
            <span className="rounded-md bg-[var(--vz-surface2)] px-2 py-0.5 text-[12px] font-semibold text-[var(--vz-muted)] shrink-0">
              {r.niveau === "generale" ? "Tous les dossiers" : r.niveau === "franchise" ? `Franchise ${r.franchise ?? ""}` : "Perso"}
            </span>
            <div className="flex-1 min-w-0">
              <div className="text-[14.5px]">{r.texte}</div>
              {r.origine && <div className="text-[12.5px] text-[var(--vz-muted)] mt-0.5">{r.origine}</div>}
            </div>
            {r.statut !== "validee" && <button type="button" onClick={() => statuer(r.id, "validee")} className={BOUTON_SECONDAIRE + " min-h-[36px] text-[13.5px]"}><Check className="w-4 h-4" /> Valider</button>}
            {r.statut !== "refusee" && <button type="button" onClick={() => statuer(r.id, "refusee")} className={BOUTON_SECONDAIRE + " min-h-[36px] text-[13.5px]"}><X className="w-4 h-4" /> Refuser</button>}
          </div>
        ))}
        <div className="border-t border-[var(--vz-border)] pt-4 flex flex-wrap gap-2.5 items-start">
          <select value={nouvelle.niveau} onChange={(e) => setNouvelle({ ...nouvelle, niveau: e.target.value })}
            className="min-h-[46px] rounded-xl border border-[var(--vz-border)] bg-[var(--vz-surface2)] px-3 text-[14.5px] text-[var(--vz-text)]">
            <option value="generale">Générale</option>
            <option value="franchise">Franchise</option>
          </select>
          {nouvelle.niveau === "franchise" && (
            <input value={nouvelle.franchise} onChange={(e) => setNouvelle({ ...nouvelle, franchise: e.target.value })} placeholder="Franchise (ex. Centre Services)"
              className="min-h-[46px] w-56 rounded-xl border border-[var(--vz-border)] bg-[var(--vz-surface2)] px-3 text-[14.5px] text-[var(--vz-text)] placeholder:text-[var(--vz-muted)]" />
          )}
          <input value={nouvelle.texte} onChange={(e) => setNouvelle({ ...nouvelle, texte: e.target.value })} placeholder="Nouvelle règle (« Pour GDS, je mets TOUJOURS… »)"
            className="min-h-[46px] flex-[1_1_320px] rounded-xl border border-[var(--vz-border)] bg-[var(--vz-surface2)] px-3 text-[14.5px] text-[var(--vz-text)] placeholder:text-[var(--vz-muted)]" />
          <button type="button" onClick={ajouter} disabled={!nouvelle.texte.trim()} className={BOUTON_PRINCIPAL}><Plus className="w-4 h-4" /> Ajouter</button>
        </div>
      </section>
    </main>
  );
}
