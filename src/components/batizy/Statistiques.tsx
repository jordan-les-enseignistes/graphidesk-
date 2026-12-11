/**
 * DossIzy — écran « Statistiques » (refait le 01/12/2026 à la demande de Jordan : « le total d'un dossier en premier »).
 * Tout est en TEMPS de travail réel de l'IA (aucun coût affiché), calculé côté client à partir de `atelier_statistiques`.
 *
 * Couleurs des étapes : palette catégorielle du skill dataviz (teintes claires / sombres propres à chaque thème).
 * 7 groupes (toutes les versions du BAT partagent le jaune), ordre choisi au script de validation : deux étapes
 * voisines dans une barre, ou séparées par UNE étape absente, restent distinctes en vision normale (ΔE ≥ 19) et pour
 * un daltonien (ΔE ≥ 8,4) dans les deux thèmes. Au-delà (deux étapes manquantes d'affilée), pas de garantie : la
 * légende, l'infobulle et le détail du dossier portent toujours le nom de l'étape. La couleur suit l'étape, jamais
 * son rang : elle ne change pas quand un filtre retire des dossiers.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { BarChart3, ChevronDown, Loader2, RotateCcw, Search, X } from "lucide-react";
import { APPUI, BOUTON_SECONDAIRE, CARTE, SORA } from "@/components/batizy/theme";
import { LIBELLE_STATUT, duree, statistiques, titreEtape, type StatutEtape, type TempsDossier } from "@/lib/batizy/atelier";

// ------------------------------------------------------------------ couleurs des étapes
interface Groupe { cle: string; nom: string; clair: string; sombre: string; ids: string[] }
const GROUPES: Groupe[] = [
  { cle: "analyse", nom: "Analyse", clair: "#eb6834", sombre: "#d95926", ids: ["analyse"] },
  { cle: "maquette", nom: "Maquette", clair: "#1baf7a", sombre: "#199e70", ids: ["maquette"] },
  { cle: "mise_en_situation", nom: "Mise en situation", clair: "#2a78d6", sombre: "#3987e5", ids: ["mise_en_situation"] },
  { cle: "bat", nom: "BAT", clair: "#eda100", sombre: "#c98500", ids: ["bat", "vt", "provisoire", "bat_definitif", "mairie"] },
  { cle: "rangement", nom: "Rangement serveur", clair: "#e87ba4", sombre: "#d55181", ids: ["rangement"] },
  { cle: "mails", nom: "Message FreshProcess", clair: "#6250d6", sombre: "#9085e9", ids: ["mails"] },
  { cle: "fab", nom: "Fichiers de FAB", clair: "#008300", sombre: "#0ca30c", ids: ["fab"] },
];
const HORS_ETAPES = "hors_etapes";
const groupeDe = (id: string) => GROUPES.find((g) => g.ids.includes(id));
/** Ordre d'affichage des étapes (celui de l'Atelier) */
const ORDRE_ETAPES = GROUPES.flatMap((g) => g.ids);

/** Le thème est posé par l'Atelier en variables CSS : on lit le fond pour choisir les teintes claires ou sombres */
function useSombre(ref: React.RefObject<HTMLElement | null>) {
  const [sombre, setSombre] = useState(true);
  useLayoutEffect(() => {
    if (!ref.current) return;
    const v = getComputedStyle(ref.current).getPropertyValue("--vz-bg").trim();
    const m = /^#?([0-9a-f]{6})$/i.exec(v);
    if (!m) return;
    const n = parseInt(m[1], 16), lum = (0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
    if ((lum < 0.45) !== sombre) setSombre(lum < 0.45);
  });
  return sombre;
}

// ------------------------------------------------------------------ formats
const nf = (n: number, dec = 1) => n.toLocaleString("fr-FR", { maximumFractionDigits: dec });
const pluriel = (n: number, mot: string) => `${nf(n)} ${mot}${n >= 2 ? "s" : ""}`;
function dateCourte(iso: string) {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return d.toLocaleDateString("fr-FR", d.getFullYear() === new Date().getFullYear() ? { day: "numeric", month: "short" } : { day: "numeric", month: "short", year: "numeric" });
}
/** Graduation d'axe en minutes : « 30 min », « 1 h », « 1 h 30 » */
const graduation = (min: number) => (min === 0 ? "0" : min < 60 ? `${min} min` : min % 60 ? `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")}` : `${min / 60} h`);
const mediane = (v: number[]) => { if (!v.length) return 0; const s = [...v].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const moyenne = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0);

// ------------------------------------------------------------------ filtres (mémorisés sur le poste)
type Periode = "7j" | "30j" | "3m" | "tout";
type FiltreStatut = "tous" | "termines" | "en_cours" | "archives";
type FiltreGabarit = "tous" | "les_enseignistes" | "mister_enseignes";
type Tri = "date" | "temps";
interface Filtres { periode: Periode; statut: FiltreStatut; gabarit: FiltreGabarit; par: string; recherche: string; tri: Tri }
const FILTRES_DEFAUT: Filtres = { periode: "tout", statut: "tous", gabarit: "tous", par: "", recherche: "", tri: "date" };
const CLE_FILTRES = "dossizy_stats_filtres";
const PERIODES: Array<[Periode, string, number]> = [["7j", "7 jours", 7], ["30j", "30 jours", 30], ["3m", "3 mois", 91], ["tout", "Tout", 0]];
const STATUTS: Array<[FiltreStatut, string]> = [["tous", "Tous"], ["termines", "Terminés"], ["en_cours", "En cours"], ["archives", "Archivés"]];
const GABARITS: Array<[FiltreGabarit, string]> = [["tous", "Tous"], ["les_enseignistes", "Les Enseignistes"], ["mister_enseignes", "Mister Enseignes"]];

function lireFiltres(): Filtres {
  try {
    const f = { ...FILTRES_DEFAUT, ...JSON.parse(localStorage.getItem(CLE_FILTRES) || "{}") } as Filtres;
    return {
      periode: PERIODES.some(([v]) => v === f.periode) ? f.periode : "tout",
      statut: STATUTS.some(([v]) => v === f.statut) ? f.statut : "tous",
      gabarit: GABARITS.some(([v]) => v === f.gabarit) ? f.gabarit : "tous",
      par: typeof f.par === "string" ? f.par : "",
      recherche: typeof f.recherche === "string" ? f.recherche : "",
      tri: f.tri === "temps" ? "temps" : "date",
    };
  } catch { return FILTRES_DEFAUT; }
}

const misterEnseignes = (d: TempsDossier) => !!d.modeles?.includes("mister_enseignes");
const enCours = (d: TempsDossier) => !d.termine && !d.archive;
const allersRetours = (d: TempsDossier) => d.etapes.reduce((a, e) => a + e.allers_retours, 0);
/** Un dossier sans aucun temps mesuré (créé avant la mesure) ne compte pas dans les moyennes */
const mesure = (d: TempsDossier) => d.total_ms > 0;

function filtrer(dossiers: TempsDossier[], f: Filtres, par: string): TempsDossier[] {
  const jours = PERIODES.find(([v]) => v === f.periode)?.[2] ?? 0;
  const depuis = jours ? Date.now() - jours * 86400000 : 0;
  const q = f.recherche.trim().toLocaleLowerCase("fr-FR");
  return dossiers.filter((d) =>
    (!depuis || new Date(d.cree).getTime() >= depuis)
    && (f.statut === "tous" || (f.statut === "termines" && d.termine) || (f.statut === "archives" && !!d.archive) || (f.statut === "en_cours" && enCours(d)))
    && (f.gabarit === "tous" || (f.gabarit === "mister_enseignes") === misterEnseignes(d))
    && (!par || d.par === par)
    && (!q || d.nom.toLocaleLowerCase("fr-FR").includes(q)));
}

/** Morceaux de la barre d'un dossier, dans l'ordre des étapes (+ le temps hors étapes s'il pèse) */
interface Morceau { cle: string; nom: string; ms: number }
function morceaux(d: TempsDossier): Morceau[] {
  const r: Morceau[] = [];
  for (const g of GROUPES) {
    const ms = d.etapes.filter((e) => g.ids.includes(e.id)).reduce((a, e) => a + e.total_ms, 0);
    if (ms > 0) r.push({ cle: g.cle, nom: g.ids.length > 1 ? d.etapes.filter((e) => g.ids.includes(e.id) && e.total_ms > 0).map((e) => titreEtape(e.id)).join(" + ") : g.nom, ms });
  }
  const reste = d.total_ms - r.reduce((a, m) => a + m.ms, 0);
  if (reste > Math.max(60000, d.total_ms * 0.02)) r.push({ cle: HORS_ETAPES, nom: "Hors étapes", ms: reste });
  return r;
}

// ------------------------------------------------------------------ infobulle (survol et focus)
interface Bulle { x: number; y: number; valeur: string; libelle: string; detail?: string }
function Infobulle({ b }: { b: Bulle | null }) {
  if (!b) return null;
  const x = Math.min(Math.max(b.x, 110), window.innerWidth - 110);
  return (
    <div role="tooltip" className="pointer-events-none fixed z-50 max-w-[220px] rounded-lg border border-[var(--vz-border)] bg-[var(--vz-surface)] px-2.5 py-1.5 shadow-lg"
      style={{ left: x, top: b.y - 10, transform: "translate(-50%, -100%)" }}>
      <div className="text-[14px] font-bold text-[var(--vz-text)]">{b.valeur}</div>
      <div className="text-[12.5px] leading-snug text-[var(--vz-text)]">{b.libelle}</div>
      {b.detail && <div className="text-[12px] text-[var(--vz-muted)]">{b.detail}</div>}
    </div>
  );
}

// ------------------------------------------------------------------ petits composants
const ETIQUETTE = "mb-1 block text-[11px] font-bold uppercase tracking-wide text-[var(--vz-muted)]";
const CHAMP = "h-9 rounded-lg border border-[var(--vz-border)] bg-[var(--vz-surface2)] px-2.5 text-[13.5px] text-[var(--vz-text)] outline-none focus:border-[var(--vz-accent-hi)]";

function Segments<T extends string>({ titre, valeur, options, onChange }: { titre: string; valeur: T; options: Array<[T, string]>; onChange: (v: T) => void }) {
  return (
    <div>
      <span className={ETIQUETTE}>{titre}</span>
      <div role="group" aria-label={titre} className="inline-flex h-9 rounded-lg border border-[var(--vz-border)] bg-[var(--vz-surface2)] p-0.5">
        {options.map(([v, l]) => (
          <button key={v} type="button" aria-pressed={valeur === v} onClick={() => onChange(v)}
            className={`${APPUI} rounded-md px-2.5 text-[13px] font-semibold whitespace-nowrap ${valeur === v ? "bg-[var(--vz-surface)] text-[var(--vz-accent-hi)] shadow-sm" : "text-[var(--vz-muted)] hover:text-[var(--vz-text)]"}`}>
            {l}
          </button>
        ))}
      </div>
    </div>
  );
}

const Pastille = ({ children, ton }: { children: React.ReactNode; ton: "ok" | "accent" | "neutre" | "mister" }) => {
  const c = {
    ok: "text-[var(--vz-ok)] bg-[var(--vz-ok-bg)]",
    accent: "text-[var(--vz-accent-hi)] bg-[var(--bz-accent-bg)]",
    neutre: "text-[var(--vz-muted)] bg-[var(--vz-surface2)]",
    mister: "text-[var(--vz-err)] bg-[var(--vz-err-bg)]",
  }[ton];
  return <span className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[11.5px] font-semibold whitespace-nowrap ${c}`}>{children}</span>;
};

function Legende({ cles, couleur }: { cles: string[]; couleur: (cle: string) => string }) {
  if (!cles.length) return null;
  return (
    <ul className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1.5 p-0" aria-label="Légende des étapes">
      {cles.map((c) => {
        const g = GROUPES.find((x) => x.cle === c);
        return (
          <li key={c} className="flex items-center gap-1.5 text-[12.5px] text-[var(--vz-muted)]" title={g?.cle === "bat" ? "Tous les BAT : BAT, BAT VT, BAT provisoire, BAT définitif, BAT mairie" : undefined}>
            <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: couleur(c) }} />
            {g?.nom ?? "Hors étapes"}
          </li>
        );
      })}
    </ul>
  );
}

// ------------------------------------------------------------------ écran
export function PanneauStatistiques({ onFermer }: { onFermer: () => void }) {
  const racine = useRef<HTMLElement>(null);
  const sombre = useSombre(racine);
  const couleur = (cle: string) => {
    const g = GROUPES.find((x) => x.cle === cle);
    return g ? (sombre ? g.sombre : g.clair) : sombre ? "#5B6B85" : "#A3AEBF";
  };

  const [dossiers, setDossiers] = useState<TempsDossier[] | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  useEffect(() => { statistiques().then((s) => setDossiers(s.dossiers ?? [])).catch((e) => setErreur(String(e))); }, []);

  const [f, setF] = useState<Filtres>(lireFiltres);
  useEffect(() => { try { localStorage.setItem(CLE_FILTRES, JSON.stringify(f)); } catch { /* facultatif */ } }, [f]);
  const maj = (p: Partial<Filtres>) => setF((x) => ({ ...x, ...p }));
  const [ouvert, setOuvert] = useState<string | null>(null);
  const [bulle, setBulle] = useState<Bulle | null>(null);

  const createurs = useMemo(() => [...new Set((dossiers ?? []).map((d) => d.par).filter((p): p is string => !!p))].sort((a, b) => a.localeCompare(b, "fr")), [dossiers]);
  // un créateur mémorisé qui n'existe plus → « Tous »
  const par = createurs.includes(f.par) ? f.par : "";
  const filtres = useMemo(() => filtrer(dossiers ?? [], f, par), [dossiers, f, par]);
  const actifs = f.periode !== "tout" || f.statut !== "tous" || f.gabarit !== "tous" || !!par || !!f.recherche.trim();

  const tries = useMemo(() => [...filtres].sort((a, b) => (f.tri === "temps" ? b.total_ms - a.total_ms : 0) || b.cree.localeCompare(a.cree)), [filtres, f.tri]);
  const mesures = filtres.filter(mesure);
  const maxTotal = Math.max(1, ...filtres.map((d) => d.total_ms));
  const clesPresentes = useMemo(() => {
    const s = new Set(filtres.flatMap((d) => morceaux(d).map((m) => m.cle)));
    return [...GROUPES.map((g) => g.cle), HORS_ETAPES].filter((c) => s.has(c));
  }, [filtres]);

  return (
    <main ref={racine} className="flex-1 min-w-0 h-full overflow-y-auto px-4 xl:px-6 py-5 flex flex-col gap-5" style={{ colorScheme: sombre ? "dark" : "light" }}
      onScroll={() => setBulle(null)}>
      <header className="flex flex-col gap-1">
        <div className="flex items-center gap-3">
          <BarChart3 className="w-6 h-6 shrink-0 text-[var(--vz-accent-hi)]" />
          <h1 style={SORA} className="m-0 text-[20px] font-semibold">Statistiques de DossIzy</h1>
          <button type="button" onClick={onFermer} className={`${APPUI} ${BOUTON_SECONDAIRE} ml-auto min-h-[36px] px-3 text-[13.5px]`}><X className="w-4 h-4" /> Fermer</button>
        </div>
        <p className="m-0 text-[13.5px] text-[var(--vz-muted)]">Temps de travail réel de l'IA, mesuré à chaque tour, sans tes délais de réponse.</p>
      </header>

      {erreur && <p className="m-0 text-[14px] text-[var(--vz-err)]">{erreur}</p>}
      {!dossiers && !erreur && <Loader2 className="w-5 h-5 animate-spin text-[var(--vz-muted)]" />}

      {dossiers && (
        <>
          {/* ---- filtres : une ligne au-dessus de tout, ils s'appliquent à tout l'écran */}
          <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
            <Segments titre="Période" valeur={f.periode} options={PERIODES.map(([v, l]) => [v, l] as [Periode, string])} onChange={(v) => maj({ periode: v })} />
            <Segments titre="Statut" valeur={f.statut} options={STATUTS} onChange={(v) => maj({ statut: v })} />
            <label>
              <span className={ETIQUETTE}>Gabarit</span>
              <select className={CHAMP} value={f.gabarit} onChange={(e) => maj({ gabarit: e.target.value as FiltreGabarit })}>
                {GABARITS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </label>
            <label>
              <span className={ETIQUETTE}>Créé par</span>
              <select className={CHAMP} value={par} onChange={(e) => maj({ par: e.target.value })}>
                <option value="">Tous</option>
                {createurs.map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
            </label>
            <label className="min-w-[160px] flex-1">
              <span className={ETIQUETTE}>Rechercher</span>
              <span className="relative block">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 w-4 h-4 -translate-y-1/2 text-[var(--vz-muted)]" />
                <input type="search" value={f.recherche} onChange={(e) => maj({ recherche: e.target.value })} placeholder="Nom du dossier"
                  className={`${CHAMP} w-full pl-8 placeholder:text-[var(--vz-muted)]`} />
              </span>
            </label>
            {actifs && (
              <button type="button" onClick={() => setF({ ...FILTRES_DEFAUT, tri: f.tri })} className={`${APPUI} inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-semibold text-[var(--vz-muted)] hover:bg-[var(--vz-surface2)] hover:text-[var(--vz-text)]`}>
                <RotateCcw className="w-3.5 h-3.5" /> Réinitialiser
              </button>
            )}
          </div>

          {!filtres.length ? (
            <div className={`${CARTE} flex flex-col items-center gap-3 px-6 py-10 text-center`}>
              <p className="m-0 text-[15px] font-semibold">{dossiers.length ? "Aucun dossier pour ces filtres" : "Aucun dossier traité pour l'instant"}</p>
              {actifs && <button type="button" onClick={() => setF({ ...FILTRES_DEFAUT, tri: f.tri })} className={`${APPUI} ${BOUTON_SECONDAIRE} min-h-[36px] px-3 text-[13.5px]`}><RotateCcw className="w-4 h-4" /> Réinitialiser les filtres</button>}
            </div>
          ) : (
            <>
              <ChiffresCles dossiers={filtres} mesures={mesures} />

              {/* ---- par dossier : le total d'abord */}
              <section className={`${CARTE} flex flex-col gap-3 p-4`} aria-labelledby="stats-par-dossier">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <h2 id="stats-par-dossier" style={SORA} className="m-0 text-[16px] font-semibold">Par dossier</h2>
                  <span className="text-[13px] text-[var(--vz-muted)]">{pluriel(filtres.length, "dossier")}</span>
                  <div className="ml-auto flex items-center gap-2 text-[13px] text-[var(--vz-muted)]">
                    Trier par
                    <div role="group" aria-label="Trier par" className="inline-flex rounded-lg border border-[var(--vz-border)] bg-[var(--vz-surface2)] p-0.5">
                      {([["date", "Date"], ["temps", "Temps"]] as Array<[Tri, string]>).map(([v, l]) => (
                        <button key={v} type="button" aria-pressed={f.tri === v} onClick={() => maj({ tri: v })}
                          className={`${APPUI} rounded-md px-2.5 py-1 text-[13px] font-semibold ${f.tri === v ? "bg-[var(--vz-surface)] text-[var(--vz-accent-hi)] shadow-sm" : "text-[var(--vz-muted)] hover:text-[var(--vz-text)]"}`}>{l}</button>
                      ))}
                    </div>
                  </div>
                </div>
                <Legende cles={clesPresentes} couleur={couleur} />
                <ul className="m-0 flex list-none flex-col gap-2 p-0">
                  {tries.map((d) => (
                    <LigneDossier key={d.id} d={d} maxTotal={maxTotal} ouvert={ouvert === d.id} couleur={couleur}
                      onBasculer={() => setOuvert(ouvert === d.id ? null : d.id)} onBulle={setBulle} />
                  ))}
                </ul>
              </section>

              <Evolution dossiers={mesures} />
              <ParEtape dossiers={filtres} couleur={couleur} />
            </>
          )}
        </>
      )}
      <Infobulle b={bulle} />
    </main>
  );
}

// ------------------------------------------------------------------ chiffres clés
function ChiffresCles({ dossiers, mesures }: { dossiers: TempsDossier[]; mesures: TempsDossier[] }) {
  const temps = mesures.map((d) => d.total_ms);
  const tuiles: Array<[string, string, string?]> = [
    ["Dossiers", nf(dossiers.length), mesures.length < dossiers.length ? `${mesures.length} mesuré${mesures.length > 1 ? "s" : ""} sur ${dossiers.length}` : undefined],
    ["Temps total", duree(temps.reduce((a, b) => a + b, 0))],
    ["Temps moyen", duree(moyenne(temps)), "par dossier"],
    ["Temps médian", duree(mediane(temps)), "par dossier"],
    ["Allers-retours", mesures.length ? nf(moyenne(mesures.map(allersRetours))) : "—", "en moyenne par dossier"],
  ];
  return (
    <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(118px, 1fr))" }}>
      {tuiles.map(([l, v, s]) => (
        <div key={l} className={`${CARTE} px-4 py-3`}>
          <div className="text-[12.5px] text-[var(--vz-muted)]">{l}</div>
          <div style={SORA} className="mt-0.5 text-[22px] font-semibold leading-tight">{v}</div>
          {s && <div className="text-[12px] text-[var(--vz-muted)]">{s}</div>}
        </div>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ une ligne « dossier »
function LigneDossier({ d, maxTotal, ouvert, couleur, onBasculer, onBulle }: {
  d: TempsDossier; maxTotal: number; ouvert: boolean; couleur: (cle: string) => string; onBasculer: () => void; onBulle: (b: Bulle | null) => void;
}) {
  const parts = morceaux(d);
  const ar = allersRetours(d);
  const idDetail = `stats-detail-${d.id}`;
  const etapes = [...d.etapes].sort((a, b) => ORDRE_ETAPES.indexOf(a.id) - ORDRE_ETAPES.indexOf(b.id));
  return (
    <li className={`rounded-xl border ${ouvert ? "border-[var(--bz-accent-bord)] bg-[var(--vz-surface2)]" : "border-[var(--vz-border)]"}`}>
      <button type="button" onClick={onBasculer} aria-expanded={ouvert} aria-controls={idDetail}
        className={`${APPUI} flex w-full flex-col gap-2 rounded-xl px-3.5 py-3 text-left hover:bg-[var(--vz-surface2)] active:scale-100`}>
        <div className="flex w-full items-start gap-3">
          <ChevronDown aria-hidden className={`mt-0.5 w-4 h-4 shrink-0 text-[var(--vz-muted)] transition-transform ${ouvert ? "rotate-180" : ""}`} />
          <div className="min-w-0 flex-1">
            <div className="line-clamp-2 break-words text-[14.5px] font-semibold" title={d.nom}>{d.nom}</div>
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[12.5px] text-[var(--vz-muted)]">
              <span>{dateCourte(d.cree)}</span>
              {d.par && <span>· {d.par}</span>}
              {d.termine && <Pastille ton="ok">Terminé</Pastille>}
              {enCours(d) && <Pastille ton="accent">En cours</Pastille>}
              {d.archive && <Pastille ton="neutre">Archivé</Pastille>}
              {misterEnseignes(d) && <Pastille ton="mister">Mister Enseignes</Pastille>}
            </div>
          </div>
          <div className="shrink-0 text-right">
            <div style={SORA} className="text-[20px] font-semibold leading-tight">{duree(d.total_ms)}</div>
            <div className="text-[12px] text-[var(--vz-muted)] whitespace-nowrap">{pluriel(d.tours, "tour")} · {ar} A/R</div>
          </div>
        </div>
        {parts.length > 0 ? (
          <div className="flex h-2.5 w-full pl-7">
            <div className="flex h-full gap-[2px]" style={{ width: `${(d.total_ms / maxTotal) * 100}%` }}
              aria-label={`Répartition : ${parts.map((m) => `${m.nom} ${duree(m.ms)}`).join(", ")}`} role="img">
              {parts.map((m, i) => (
                <span key={m.cle} className="h-full transition-[filter] hover:brightness-110"
                  style={{ flexGrow: m.ms, flexBasis: 0, minWidth: 3, background: couleur(m.cle), borderRadius: `${i === 0 ? 4 : 1}px ${i === parts.length - 1 ? 4 : 1}px ${i === parts.length - 1 ? 4 : 1}px ${i === 0 ? 4 : 1}px` }}
                  onPointerMove={(e) => onBulle({ x: e.clientX, y: e.currentTarget.getBoundingClientRect().top, valeur: duree(m.ms), libelle: m.nom, detail: `${nf((m.ms / d.total_ms) * 100, 0)} % du dossier` })}
                  onPointerLeave={() => onBulle(null)} />
              ))}
            </div>
          </div>
        ) : (
          <div className="pl-7 text-[12px] text-[var(--vz-muted)]">Pas de temps mesuré pour ce dossier</div>
        )}
      </button>
      {ouvert && (
        <div id={idDetail} className="overflow-x-auto px-3.5 pb-3">
          {etapes.length ? (
            <table className="w-full border-collapse text-[13px] tabular-nums">
              <thead>
                <tr className="text-left text-[11px] font-bold uppercase tracking-wide text-[var(--vz-muted)]">
                  <th className="px-2 py-1.5">Étape</th><th className="px-2 py-1.5">Statut</th><th className="px-2 py-1.5 text-right">1re version</th>
                  <th className="px-2 py-1.5 text-right">Corrections</th><th className="px-2 py-1.5 text-right">A/R</th><th className="px-2 py-1.5 text-right">Temps</th><th className="px-2 py-1.5 text-right">Part</th>
                </tr>
              </thead>
              <tbody>
                {etapes.map((e) => (
                  <tr key={e.id} className="border-t border-[var(--vz-border)]">
                    <td className="px-2 py-1.5 font-semibold whitespace-nowrap">
                      <span aria-hidden className="mr-2 inline-block h-2.5 w-2.5 rounded-[3px] align-middle" style={{ background: couleur(groupeDe(e.id)?.cle ?? HORS_ETAPES) }} />
                      {titreEtape(e.id)}
                    </td>
                    <td className="px-2 py-1.5 text-[var(--vz-muted)] whitespace-nowrap">{LIBELLE_STATUT[e.statut as StatutEtape] ?? e.statut}</td>
                    <td className="px-2 py-1.5 text-right">{duree(e.production_ms)}</td>
                    <td className="px-2 py-1.5 text-right">{e.corrections_ms > 0 ? duree(e.corrections_ms) : "—"}</td>
                    <td className="px-2 py-1.5 text-right">{e.allers_retours || "—"}</td>
                    <td className="px-2 py-1.5 text-right font-semibold">{duree(e.total_ms)}</td>
                    <td className="px-2 py-1.5 text-right text-[var(--vz-muted)]">{d.total_ms ? `${nf((e.total_ms / d.total_ms) * 100, 0)} %` : "—"}</td>
                  </tr>
                ))}
                <tr className="border-t border-[var(--vz-border)] font-bold">
                  <td className="px-2 py-1.5" colSpan={4}>Total</td>
                  <td className="px-2 py-1.5 text-right">{ar || "—"}</td>
                  <td className="px-2 py-1.5 text-right">{duree(d.total_ms)}</td>
                  <td />
                </tr>
              </tbody>
            </table>
          ) : <p className="m-0 text-[13px] text-[var(--vz-muted)]">Aucune étape mesurée.</p>}
          {(d.attente_adobe_ms ?? 0) > 60000 && <p className="m-0 mt-2 text-[12px] text-[var(--vz-muted)]">Sans compter {duree(d.attente_adobe_ms ?? 0)} d'attente d'Adobe (pris par un autre dossier).</p>}
        </div>
      )}
    </li>
  );
}

// ------------------------------------------------------------------ évolution (un dossier par barre, ordre chronologique)
function Evolution({ dossiers }: { dossiers: TempsDossier[] }) {
  const serie = [...dossiers].sort((a, b) => a.cree.localeCompare(b.cree));
  const [actif, setActif] = useState<string | null>(null);
  if (!serie.length) return null;
  const minutes = serie.map((d) => d.total_ms / 60000);
  const max = Math.max(...minutes);
  const pas = [5, 10, 15, 20, 30, 60, 90, 120, 180, 240, 360, 480, 720].find((p) => max / p <= 4) ?? 1440;
  const haut = Math.max(pas, Math.ceil(max / pas) * pas);
  const ticks = Array.from({ length: haut / pas + 1 }, (_, i) => i * pas);
  const moy = moyenne(minutes);
  // infobulle posée DANS le graphique (pas en position fixe) : elle reste juste même si le focus clavier fait défiler l écran
  const iActif = serie.findIndex((d) => d.id === actif);
  const cacher = () => setActif(null);
  return (
    <section className={`${CARTE} flex flex-col gap-3 p-4`} aria-labelledby="stats-evolution">
      <div>
        <h2 id="stats-evolution" style={SORA} className="m-0 text-[16px] font-semibold">Évolution</h2>
        <p className="m-0 text-[13px] text-[var(--vz-muted)]">Temps total de chaque dossier, du plus ancien au plus récent</p>
      </div>
      <div className="flex gap-2">
        {/* axe des temps */}
        <div className="relative h-[200px] w-[52px] shrink-0 text-right text-[11.5px] tabular-nums text-[var(--vz-muted)]" aria-hidden>
          {ticks.map((t) => <span key={t} className="absolute right-0 translate-y-1/2 whitespace-nowrap leading-none" style={{ bottom: `${(t / haut) * 100}%` }}>{graduation(t)}</span>)}
        </div>
        <div className="relative h-[200px] min-w-0 flex-1">
          {ticks.map((t) => <div key={t} aria-hidden className="absolute inset-x-0 border-t" style={{ bottom: `${(t / haut) * 100}%`, borderColor: t === 0 ? "var(--vz-muted)" : "var(--vz-border)", opacity: t === 0 ? 0.6 : 1 }} />)}
          <ul className="absolute inset-0 m-0 flex list-none p-0" aria-label="Temps total par dossier">
            {serie.map((d, i) => (
              <li key={d.id} tabIndex={0} aria-label={`${d.nom}, ${dateCourte(d.cree)} : ${duree(d.total_ms)}`}
                className="flex h-full min-w-0 flex-1 cursor-default items-end justify-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-[var(--vz-accent-hi)]"
                onPointerEnter={() => setActif(d.id)} onPointerLeave={cacher} onFocus={() => setActif(d.id)} onBlur={cacher}>
                <span className="block w-[70%] max-w-[24px] rounded-t-[4px] transition-[filter]"
                  style={{ height: `${(minutes[i] / haut) * 100}%`, background: "var(--vz-accent-hi)", filter: actif === d.id ? "brightness(1.15)" : undefined, opacity: actif && actif !== d.id ? 0.55 : 1 }} />
              </li>
            ))}
          </ul>
          {iActif >= 0 && (
            <div role="tooltip" className="pointer-events-none absolute z-10 max-w-[220px] rounded-lg border border-[var(--vz-border)] bg-[var(--vz-surface)] px-2.5 py-1.5 shadow-lg"
              style={{ left: `${((iActif + 0.5) / serie.length) * 100}%`, bottom: `calc(${Math.min(100, (minutes[iActif] / haut) * 100)}% + 8px)`,
                transform: `translateX(${(iActif + 0.5) / serie.length < 0.2 ? "-12px" : (iActif + 0.5) / serie.length > 0.8 ? "calc(-100% + 12px)" : "-50%"})`, width: "max-content" }}>
              <div className="text-[14px] font-bold text-[var(--vz-text)]">{duree(serie[iActif].total_ms)}</div>
              <div className="text-[12.5px] leading-snug text-[var(--vz-text)]">{serie[iActif].nom}</div>
              <div className="text-[12px] text-[var(--vz-muted)]">{dateCourte(serie[iActif].cree)}</div>
            </div>
          )}
          {/* moyenne */}
          <div aria-hidden className="pointer-events-none absolute inset-x-0" style={{ bottom: `${(moy / haut) * 100}%` }}>
            <div className="border-t-2 border-[var(--vz-text)] opacity-70" />
            <span className="absolute right-0 bottom-1 rounded bg-[var(--vz-surface)] px-1 text-[11.5px] font-semibold text-[var(--vz-text)]">Moyenne {duree(moy * 60000)}</span>
          </div>
        </div>
      </div>
      <div className="flex justify-between pl-[60px] text-[11.5px] text-[var(--vz-muted)]" aria-hidden>
        <span>{dateCourte(serie[0].cree)}</span>
        {serie.length > 1 && <span>{dateCourte(serie[serie.length - 1].cree)}</span>}
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ par étape (moyenne des étapes validées)
function ParEtape({ dossiers, couleur }: { dossiers: TempsDossier[]; couleur: (cle: string) => string }) {
  const lignes = ORDRE_ETAPES.map((id) => {
    const e = dossiers.flatMap((d) => d.etapes.filter((x) => x.id === id && x.statut === "valide"));
    return {
      id, n: e.length,
      moy: moyenne(e.map((x) => x.total_ms)),
      prod: moyenne(e.map((x) => x.production_ms)),
      corr: moyenne(e.map((x) => x.corrections_ms)),
      ar: moyenne(e.map((x) => x.allers_retours)),
    };
  }).filter((l) => l.n > 0);
  const max = Math.max(1, ...lignes.map((l) => l.moy));
  return (
    <section className={`${CARTE} flex flex-col gap-3 p-4`} aria-labelledby="stats-par-etape">
      <div>
        <h2 id="stats-par-etape" style={SORA} className="m-0 text-[16px] font-semibold">Par étape</h2>
        <p className="m-0 text-[13px] text-[var(--vz-muted)]">Temps moyen d'une étape, seules les étapes validées comptent</p>
      </div>
      {!lignes.length ? <p className="m-0 text-[13.5px] text-[var(--vz-muted)]">Aucune étape validée pour ces filtres.</p> : (
        <ul className="m-0 flex list-none flex-col gap-3.5 p-0">
          {lignes.map((l) => (
            <li key={l.id} className="flex flex-col gap-1">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                <span className="text-[13.5px] font-semibold">{titreEtape(l.id)}</span>
                <span className="text-[12.5px] text-[var(--vz-muted)]">
                  {pluriel(l.n, "dossier")} · 1re version {duree(l.prod)}{l.corr > 0 ? ` · corrections ${duree(l.corr)}` : ""} · {nf(l.ar)} A/R en moyenne
                </span>
              </div>
              {/* valeur au bout de la barre */}
              <div className="flex items-center gap-2">
                <div className="h-3 shrink-0 rounded-r-[4px]" style={{ width: `calc((100% - 72px) * ${Math.max(0.01, l.moy / max)})`, background: couleur(groupeDe(l.id)?.cle ?? HORS_ETAPES) }} />
                <span className="text-[13.5px] font-semibold tabular-nums whitespace-nowrap">{duree(l.moy)}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
