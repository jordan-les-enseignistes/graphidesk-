/**
 * BATizy — les règles d'un graphiste : il en crée, puis choisit « Juste pour moi » (s'applique tout de suite à SES dossiers)
 * ou « Pour tout le monde » (proposée à Jordan, qui la valide dans l'espace admin). Chaque règle vaut pour tous les dossiers
 * ou pour une franchise.
 */
import { useEffect, useState } from "react";
import { Plus, Trash2, X } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAuthStore } from "@/stores/authStore";
import { BOUTON_PRINCIPAL, BOUTON_SECONDAIRE, CARTE, SORA } from "./theme";

interface Regle { id: string; niveau: string; franchise: string | null; texte: string; statut: string; auteur: string | null; created_at: string }

const ETAT: Record<string, { nom: string; classe: string }> = {
  validee: { nom: "Active", classe: "text-[var(--vz-ok)] bg-[var(--vz-ok-bg)]" },
  proposee: { nom: "En attente de Jordan", classe: "text-[var(--vz-ale)] bg-[var(--vz-ale-bg)]" },
  refusee: { nom: "Refusée", classe: "text-[var(--vz-muted)] bg-[var(--vz-surface2)]" },
};

export function EcranReglesBat({ onFermer }: { onFermer: () => void }) {
  const moi = useAuthStore((s) => s.profile);
  const [regles, setRegles] = useState<Regle[]>([]);
  const [communes, setCommunes] = useState<Regle[]>([]);
  const [texte, setTexte] = useState("");
  const [pour, setPour] = useState<"moi" | "tous">("moi");
  const [concerne, setConcerne] = useState<"tous" | "franchise">("tous");
  const [franchise, setFranchise] = useState("");

  const charger = async () => {
    if (!moi?.id) return;
    const { data } = await supabase.from("batizy_regles").select("*").order("created_at", { ascending: false });
    const toutes = (data ?? []) as Regle[];
    setRegles(toutes.filter((r) => r.auteur === moi.id));
    setCommunes(toutes.filter((r) => r.auteur !== moi.id && r.statut === "validee" && r.niveau !== "perso"));
  };
  useEffect(() => { void charger(); }, [moi?.id]);

  const ajouter = async () => {
    if (!texte.trim() || (concerne === "franchise" && !franchise.trim())) return;
    const f = concerne === "franchise" ? franchise.trim() : null;
    await supabase.from("batizy_regles").insert(
      pour === "moi"
        ? { niveau: "perso", franchise: f, texte: texte.trim(), origine: "Règle personnelle", statut: "validee", validee_le: new Date().toISOString() }
        : { niveau: f ? "franchise" : "generale", franchise: f, texte: texte.trim(), origine: `Proposée par ${moi?.full_name ?? "un graphiste"}`, statut: "proposee" },
    );
    setTexte(""); setFranchise("");
    void charger();
  };
  const supprimer = async (id: string) => {
    await supabase.from("batizy_regles").delete().eq("id", id);
    void charger();
  };

  const portee = (r: Regle) =>
    `${r.niveau === "perso" ? "Juste pour moi" : "Pour tout le monde"} · ${r.franchise ? `franchise ${r.franchise}` : "tous les dossiers"}`;

  return (
    <main className="w-full max-w-[1080px] mx-auto px-8 pt-10 pb-14 flex flex-col gap-6">
      <div className="flex items-end justify-between gap-3 flex-wrap">
        <div>
          <h1 style={SORA} className="m-0 font-bold text-[28px] tracking-[-0.6px]">Mes règles</h1>
          <p className="m-0 mt-1 text-[14.5px] text-[var(--vz-muted)]">« Pour GDS, je mets TOUJOURS cette mention », « je ne mets JAMAIS cette info »… BATizy les suit pour tes BAT.</p>
        </div>
        <button type="button" onClick={onFermer} className={BOUTON_SECONDAIRE}><X className="w-4 h-4" /> Fermer</button>
      </div>

      <section className={`${CARTE} p-5 flex flex-col gap-3`}>
        <span style={SORA} className="font-semibold text-[16px]">Nouvelle règle</span>
        <textarea value={texte} onChange={(e) => setTexte(e.target.value)} rows={2} placeholder="Ex. : pour Centre Services, les horaires ne sont jamais imprimés (ils sont sur le QR code)."
          className="w-full rounded-xl border border-[var(--vz-border)] bg-[var(--vz-surface2)] px-4 py-3 text-[14.5px] text-[var(--vz-text)] placeholder:text-[var(--vz-muted)] outline-none focus:border-[var(--vz-accent-hi)]" />
        <div className="flex flex-wrap gap-x-6 gap-y-2 text-[14.5px]">
          <span className="flex items-center gap-3">
            <span className="text-[var(--vz-muted)]">Pour qui :</span>
            <label className="inline-flex items-center gap-1.5 cursor-pointer"><input type="radio" checked={pour === "moi"} onChange={() => setPour("moi")} className="accent-[var(--vz-accent)]" /> Juste pour moi</label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer"><input type="radio" checked={pour === "tous"} onChange={() => setPour("tous")} className="accent-[var(--vz-accent)]" /> Pour tout le monde</label>
          </span>
          <span className="flex items-center gap-3 flex-wrap">
            <span className="text-[var(--vz-muted)]">Quels dossiers :</span>
            <label className="inline-flex items-center gap-1.5 cursor-pointer"><input type="radio" checked={concerne === "tous"} onChange={() => setConcerne("tous")} className="accent-[var(--vz-accent)]" /> Tous</label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer"><input type="radio" checked={concerne === "franchise"} onChange={() => setConcerne("franchise")} className="accent-[var(--vz-accent)]" /> Une franchise</label>
            {concerne === "franchise" && (
              <input value={franchise} onChange={(e) => setFranchise(e.target.value)} placeholder="Ex. : Centre Services"
                className="min-h-[38px] w-52 rounded-lg border border-[var(--vz-border)] bg-[var(--vz-surface2)] px-3 text-[14px] text-[var(--vz-text)] placeholder:text-[var(--vz-muted)]" />
            )}
          </span>
        </div>
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <span className="text-[13px] text-[var(--vz-muted)]">{pour === "moi" ? "Active tout de suite, sur tes dossiers seulement." : "Proposée à Jordan : elle s'appliquera à tout le monde une fois validée."}</span>
          <button type="button" onClick={ajouter} disabled={!texte.trim() || (concerne === "franchise" && !franchise.trim())} className={BOUTON_PRINCIPAL}>
            <Plus className="w-4 h-4" /> {pour === "moi" ? "Ajouter" : "Proposer"}
          </button>
        </div>
      </section>

      <section className={`${CARTE} p-5 flex flex-col gap-1`}>
        <span style={SORA} className="font-semibold text-[16px] mb-2">Mes règles ({regles.length})</span>
        {regles.length === 0 && <span className="text-[14px] text-[var(--vz-muted)]">Aucune pour l'instant.</span>}
        {regles.map((r) => (
          <div key={r.id} className="flex items-start gap-3 border-t border-[var(--vz-border)] py-3 first-of-type:border-t-0">
            <div className="flex-1 min-w-0">
              <div className="text-[14.5px]">{r.texte}</div>
              <div className="text-[12.5px] text-[var(--vz-muted)] mt-0.5">{portee(r)}</div>
            </div>
            <span className={`rounded-md px-2 py-0.5 text-[12px] font-semibold shrink-0 ${ETAT[r.statut]?.classe ?? ""}`}>{ETAT[r.statut]?.nom ?? r.statut}</span>
            <button type="button" onClick={() => void supprimer(r.id)} aria-label="Supprimer" className="p-1.5 rounded-lg text-[var(--vz-muted)] hover:text-[var(--vz-err)]"><Trash2 className="w-4 h-4" /></button>
          </div>
        ))}
      </section>

      <section className={`${CARTE} p-5 flex flex-col gap-1`}>
        <span style={SORA} className="font-semibold text-[16px] mb-2">Règles de l'atelier ({communes.length})</span>
        {communes.map((r) => (
          <div key={r.id} className="border-t border-[var(--vz-border)] py-2.5 first-of-type:border-t-0">
            <div className="text-[14px]">{r.texte}</div>
            <div className="text-[12px] text-[var(--vz-muted)]">{r.franchise ? `Franchise ${r.franchise}` : "Tous les dossiers"}</div>
          </div>
        ))}
      </section>
    </main>
  );
}
