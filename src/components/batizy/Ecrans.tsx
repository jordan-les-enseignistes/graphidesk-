/**
 * BATizy — les écrans du parcours (accueil → préparation → lecture → questions → génération → BAT).
 * Composants d'affichage seulement : l'état et l'enchaînement sont dans pages/BATizy.tsx.
 */
import { useEffect, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, Search } from "lucide-react";
import {
  AlertTriangle, Archive, ArchiveRestore, ArrowRight, Check, CheckCircle2, ExternalLink, FileText, FolderOpen, History,
  Loader2, Pencil, RotateCcw, Sparkles, StickyNote, Trash2, X,
} from "lucide-react";
import type { DossierBat, QuestionBat, VersionBat } from "@/lib/batizy/demo";
import { open as choisir } from "@tauri-apps/plugin-dialog";
import { STATUTS } from "@/lib/constants";
import { APPUI, BOUTON_PRINCIPAL as BP, BOUTON_SECONDAIRE as BS, CARTE, CARTE_CLIQUABLE, MONO, PASTILLE_SOURCE, SORA } from "./theme";

// tous les boutons de BATizy montrent l'appui
const BOUTON_PRINCIPAL = `${BP} ${APPUI}`;
const BOUTON_SECONDAIRE = `${BS} ${APPUI}`;

const quand = (iso: string) =>
  new Date(iso).toLocaleString("fr-FR", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

const ETAT_VERSION: Record<VersionBat["etat"], { nom: string; classe: string }> = {
  en_preparation: { nom: "En préparation", classe: "text-[var(--vz-muted)] bg-[var(--vz-surface2)]" },
  genere: { nom: "Généré, à relire", classe: "text-[var(--vz-ale)] bg-[var(--vz-ale-bg)]" },
  envoye: { nom: "Envoyé au client", classe: "text-[var(--vz-que)] bg-[var(--vz-que-bg)]" },
  valide: { nom: "Validé", classe: "text-[var(--vz-ok)] bg-[var(--vz-ok-bg)]" },
};

export function PastilleVersion({ v, sansValide }: { v: VersionBat; sansValide?: boolean }) {
  const e = ETAT_VERSION[v.etat];
  const masque = sansValide && (v.etat === "valide" || v.etat === "envoye");
  return (
    <span className="inline-flex items-center gap-2">
      <span style={SORA} className="rounded-md bg-[var(--vz-accent)] px-2 py-0.5 text-[13px] font-bold text-white">V{v.v}</span>
      {!masque && <span className={`rounded-md px-2 py-0.5 text-[12px] font-semibold ${e.classe}`}>{e.nom}</span>}
    </span>
  );
}

/* ---------------------------------------------------------------- demande du client (nouvelle version) : carte d'accueil ET fiche */
const sansAccents = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export function DemandeVersion(props: { version: number; chemin: string; onLancer: (demande: string, pieces: string[]) => void; onAnnuler: () => void; libelle?: string }) {
  const [demande, setDemande] = useState("");
  const [pieces, setPieces] = useState<string[]>([]);
  const ajouter = async (dossier: boolean) => {
    const c = await choisir({ directory: dossier, multiple: !dossier, defaultPath: props.chemin, title: dossier ? "Dossier des nouvelles pièces" : "Nouvelles pièces (PJ du client…)" });
    const liste = !c ? [] : Array.isArray(c) ? c : [c];
    if (liste.length) setPieces((p) => [...p, ...liste.filter((x) => !p.includes(x))]);
  };
  return (
    <div className="rounded-xl border border-[var(--bz-accent-bord)] bg-[var(--bz-accent-bg)] p-4 flex flex-col gap-3 cursor-auto" onClick={(e) => e.stopPropagation()}>
      <div className="flex items-center justify-between">
        <label style={SORA} className="font-semibold text-[15px]">La demande du client pour la V{props.version}</label>
        <button type="button" onClick={props.onAnnuler} aria-label="Annuler" className="text-[var(--vz-muted)] hover:text-[var(--vz-text)]"><X className="w-4 h-4" /></button>
      </div>
      <textarea autoFocus value={demande} onChange={(e) => setDemande(e.target.value)} rows={3}
        placeholder="Copie le mail, le WhatsApp ou résume l'appel du client…"
        className="w-full rounded-xl border border-[var(--vz-border)] bg-[var(--vz-surface)] px-4 py-3 text-[14.5px] text-[var(--vz-text)] placeholder:text-[var(--vz-muted)] outline-none focus:border-[var(--vz-accent-hi)]" />
      <div className="flex flex-col gap-1.5">
        <span className="text-[13.5px] font-semibold">Nouvelles pièces <span className="font-normal text-[var(--vz-muted)]">(facultatif : PJ du client, nouveau logo, photos…)</span></span>
        {pieces.map((pc) => (
          <span key={pc} className="flex items-center gap-2 rounded-lg bg-[var(--vz-surface)] border border-[var(--vz-border)] px-2.5 py-1.5 text-[12.5px]">
            <FileText className="w-3.5 h-3.5 shrink-0 text-[var(--vz-muted)]" />
            <span style={MONO} className="flex-1 min-w-0 truncate" title={pc}>{pc}</span>
            <button type="button" onClick={() => setPieces(pieces.filter((x) => x !== pc))} aria-label="Retirer" className="text-[var(--vz-muted)] hover:text-[var(--vz-err)]"><X className="w-3.5 h-3.5" /></button>
          </span>
        ))}
        <div className="flex gap-2 flex-wrap">
          <button type="button" onClick={() => void ajouter(false)} className={BOUTON_SECONDAIRE + " min-h-[36px] text-[13.5px]"}><FileText className="w-4 h-4" /> Joindre des fichiers</button>
          <button type="button" onClick={() => void ajouter(true)} className={BOUTON_SECONDAIRE + " min-h-[36px] text-[13.5px]"}><FolderOpen className="w-4 h-4" /> Choisir un dossier</button>
        </div>
        <span className="text-[12.5px] text-[var(--vz-muted)]">Les pièces prises hors du dossier client y sont copiées dans « RETOUR CLIENT V{props.version} » (rien n'est écrasé).</span>
      </div>
      <p className="m-0 text-[13px] text-[var(--vz-muted)]">Mets d'abord la maquette à jour si la demande la touche : je repars de la maquette du dossier.</p>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={props.onAnnuler} className={BOUTON_SECONDAIRE}>Annuler</button>
        <button type="button" disabled={!demande.trim()} onClick={() => props.onLancer(demande.trim(), pieces)} className={BOUTON_PRINCIPAL}>{props.libelle ?? `Préparer la V${props.version}`}</button>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- 1. accueil */
export interface MonDossier { id: string; nom: string; statut: string; chemin: string | null; recherche: boolean }

export function EcranAccueilBat(props: {
  prenom: string;
  enCours: { dossier: DossierBat; maj: string; archive?: boolean }[];
  /** BAT sur lequel BATizy travaille en ce moment (lecture, plan, mise en page) */
  travail?: { id: string; libelle: string } | null;
  voirArchives?: boolean;
  onVoirArchives?: (v: boolean) => void;
  /** archiver (valeur true) ; `statut` = nouveau statut du dossier GraphiDesk relié (« Mes dossiers »), si le graphiste en choisit un */
  onArchiver?: (d: DossierBat, valeur: boolean, lie?: MonDossier, statut?: string) => void;
  onSupprimer?: (d: DossierBat) => void;
  mesDossiers?: MonDossier[];
  onChemin: (chemin: string) => void;
  onOuvrir: (d: DossierBat) => void;
  /** « Prochain BAT » : nouvelle version lancée depuis la carte, avec la demande du client */
  onProchain?: (d: DossierBat, demande: string, pieces: string[]) => void;
  onDossier?: (d: MonDossier) => void;
  onParcourir?: () => void;
}) {
  const [chemin, setChemin] = useState("");
  // suppression en deux clics (pas de boîte de dialogue qui bloquerait l'application)
  const [aSupprimer, setASupprimer] = useState<string | null>(null);
  const [ouverture, setOuverture] = useState<string | null>(null);
  const [prochain, setProchain] = useState<string | null>(null);
  // archivage d'un BAT relié à un de « Mes dossiers » : archiver seulement, ou archiver ET changer le statut du dossier
  const [archivage, setArchivage] = useState<{ id: string; statut: string } | null>(null);
  const normChemin = (c: string | null | undefined) => (c ?? "").replace(/[\\/]+$/, "").replace(/\//g, "\\").toLowerCase();
  const dossierLie = (d: DossierBat) => props.mesDossiers?.find((m) => m.chemin && normChemin(m.chemin) === normChemin(d.chemin));
  // recherche (indispensable quand la liste grandit) : nom, chemin, référence CO — sans tenir compte des accents
  const [rechDossiers, setRechDossiers] = useState("");
  const [rechBat, setRechBat] = useState("");
  const correspond = (q: string, ...champs: (string | null | undefined)[]) => !q.trim() || sansAccents(champs.filter(Boolean).join(" ")).includes(sansAccents(q.trim()));
  const dossiersVus = (props.mesDossiers ?? []).filter((d) => correspond(rechDossiers, d.nom, d.chemin, d.statut)).slice(0, rechDossiers.trim() ? 60 : 9);
  const batsVus = props.enCours.filter(({ dossier }) => correspond(rechBat, dossier.nom, dossier.chemin, dossier.reference));
  const RECHERCHE = "min-h-[40px] w-full sm:w-72 rounded-xl border border-[var(--vz-border)] bg-[var(--vz-surface2)] pl-9 pr-3 text-[14px] text-[var(--vz-text)] placeholder:text-[var(--vz-muted)] outline-none focus:border-[var(--vz-accent-hi)]";
  return (
    <main className="w-full max-w-[1080px] mx-auto px-8 pt-12 pb-14 flex flex-col gap-9">
      <section className="flex flex-col gap-4">
        <div>
          <h1 style={SORA} className="m-0 font-bold text-[34px] tracking-[-0.8px]">Quel dossier on gère, {props.prenom} ?</h1>
          <p className="mt-2 text-[16px] text-[var(--vz-muted)]">
            Donne-moi le dossier : je lis la maquette, le devis, les notes et la VT, je te pose mes questions, puis je monte le BAT dans InDesign.
          </p>
        </div>
        <form className={`${CARTE} p-2.5 flex flex-wrap gap-2.5`} onSubmit={(e) => { e.preventDefault(); if (chemin.trim()) props.onChemin(chemin.trim()); }}>
          <label htmlFor="bz-chemin" className="sr-only">Chemin d'accès du dossier</label>
          <input
            id="bz-chemin" value={chemin} onChange={(e) => setChemin(e.target.value)} placeholder="Z:\M\MEILLEURTAUX\VICHY" style={MONO}
            className="flex-[1_1_360px] min-h-[52px] px-4 rounded-xl border border-[var(--vz-border)] bg-[var(--vz-surface2)] text-[var(--vz-text)] text-[15px] placeholder:text-[var(--vz-muted)] outline-none focus:border-[var(--vz-accent-hi)]"
          />
          <button type="button" onClick={props.onParcourir} className={BOUTON_SECONDAIRE + " min-h-[52px]"}><FolderOpen className="w-4 h-4" /> Parcourir…</button>
          <button type="submit" disabled={!chemin.trim()} className={BOUTON_PRINCIPAL + " min-h-[52px] px-6"}>Préparer le BAT</button>
        </form>
      </section>

      {props.mesDossiers && props.mesDossiers.length > 0 && (
        <section className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <h2 style={SORA} className="m-0 text-[18px] font-semibold flex items-center gap-2"><FolderOpen className="w-5 h-5 text-[var(--vz-accent-hi)]" /> Mes dossiers en cours</h2>
            <label className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--vz-muted)]" />
              <input value={rechDossiers} onChange={(e) => setRechDossiers(e.target.value)} placeholder="Rechercher un dossier…" className={RECHERCHE} />
            </label>
          </div>
          {dossiersVus.length === 0 && <div className="text-[14px] text-[var(--vz-muted)]">Aucun dossier ne correspond à « {rechDossiers} ».</div>}
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {dossiersVus.map((d) => (
              <button key={d.id} type="button" onClick={() => { setOuverture(d.id); props.onDossier?.(d); }}
                className={`${CARTE} ${CARTE_CLIQUABLE} p-3.5 text-left flex flex-col gap-1 ${ouverture === d.id ? "border-[var(--vz-accent-hi)] bg-[var(--bz-accent-bg)]" : ""}`}>
                <span className="font-semibold text-[15px] truncate">{d.nom}</span>
                <span style={MONO} className="text-[12px] text-[var(--vz-muted)] truncate">
                  {d.recherche ? "Je cherche le dossier sur le serveur…" : d.chemin ?? "Clique : je le cherche sur le serveur (sinon tu le choisis)"}
                </span>
                <span className="text-[12px] text-[var(--vz-muted)] flex items-center gap-1.5">{ouverture === d.id && <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--vz-accent-hi)]" />}{ouverture === d.id ? "Ouverture…" : d.statut}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <h2 style={SORA} className="m-0 text-[18px] font-semibold flex items-center gap-2"><History className="w-5 h-5 text-[var(--vz-accent-hi)]" /> BAT en cours</h2>
          <label className="relative">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--vz-muted)]" />
            <input value={rechBat} onChange={(e) => setRechBat(e.target.value)} placeholder="Rechercher un BAT (nom, CO…)" className={RECHERCHE} />
          </label>
        </div>
        <div className="flex items-center justify-between gap-2 -mt-1">
          {props.enCours.length === 0 ? <div className="text-[14px] text-[var(--vz-muted)]">{props.voirArchives ? "Aucun BAT archivé." : "Aucun BAT préparé avec BATizy pour l'instant."}</div>
            : batsVus.length === 0 ? <div className="text-[14px] text-[var(--vz-muted)]">Aucun BAT ne correspond à « {rechBat} ».</div> : <span />}
          {props.onVoirArchives && (
            <button type="button" onClick={() => props.onVoirArchives!(!props.voirArchives)} className="text-[13.5px] text-[var(--vz-muted)] hover:text-[var(--vz-text)] inline-flex items-center gap-1.5">
              <Archive className="w-4 h-4" /> {props.voirArchives ? "Revenir aux BAT en cours" : "Voir les archivés"}
            </button>
          )}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {batsVus.map(({ dossier, maj, archive }) => {
            const derniere = dossier.versions[dossier.versions.length - 1];
            const occupe = props.travail?.id === dossier.id;
            return (
              <div key={dossier.id} onClick={() => { if (prochain === dossier.id || archivage?.id === dossier.id) return; setOuverture(dossier.id); props.onOuvrir(dossier); }}
                className={`${CARTE} ${CARTE_CLIQUABLE} cursor-pointer p-4 flex flex-col gap-3 ${occupe || ouverture === dossier.id ? "border-[var(--vz-accent-hi)] bg-[var(--bz-accent-bg)]" : ""}`}>
                <button type="button" onClick={(e) => { e.stopPropagation(); setOuverture(dossier.id); props.onOuvrir(dossier); }} className="text-left flex items-start justify-between gap-3 focus-visible:outline-none">
                  <div className="min-w-0">
                    <div style={SORA} className="font-semibold text-[17px] truncate">{dossier.nom}</div>
                    <div style={MONO} className="text-[12.5px] text-[var(--vz-muted)] truncate">{dossier.reference} · {dossier.chemin}</div>
                  </div>
                  {ouverture === dossier.id ? <Loader2 className="w-5 h-5 animate-spin text-[var(--vz-accent-hi)] shrink-0" /> : <ArrowRight className="w-5 h-5 text-[var(--vz-muted)] shrink-0" />}
                </button>
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  {occupe ? (
                    <span className="inline-flex items-center gap-2 text-[13px] font-semibold text-[var(--vz-accent-hi)]"><Loader2 className="w-4 h-4 animate-spin" /> {props.travail!.libelle}</span>
                  ) : derniere ? (
                    <span className="flex items-center gap-2 flex-wrap">
                      <PastilleVersion v={derniere} sansValide />
                      {props.onProchain && !archive && (derniere.etat === "valide" || derniere.etat === "envoye") && prochain !== dossier.id && (
                        <button type="button" onClick={(e) => { e.stopPropagation(); setProchain(dossier.id); }}
                          className={`rounded-lg border border-[var(--bz-accent-bord)] bg-[var(--bz-accent-bg)] px-2.5 py-1 text-[12.5px] font-semibold text-[var(--vz-accent-hi)] hover:border-[var(--vz-accent-hi)] ${APPUI}`}>
                          Prochain BAT (V{derniere.v + 1})
                        </button>
                      )}
                    </span>
                  ) : <span />}
                  <span className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                    <span className="text-[12.5px] text-[var(--vz-muted)] mr-1">{quand(maj)}</span>
                    {!occupe && props.onArchiver && (
                      <button type="button" title={archive ? "Désarchiver" : "Archiver"} aria-label={archive ? "Désarchiver" : "Archiver"}
                        onClick={() => {
                          const lie = !archive ? dossierLie(dossier) : undefined;
                          if (lie) setArchivage(archivage?.id === dossier.id ? null : { id: dossier.id, statut: lie.statut });
                          else props.onArchiver!(dossier, !archive);
                        }}
                        className="p-1.5 rounded-lg text-[var(--vz-muted)] hover:text-[var(--vz-text)] hover:bg-[var(--vz-surface2)]">
                        {archive ? <ArchiveRestore className="w-4 h-4" /> : <Archive className="w-4 h-4" />}
                      </button>
                    )}
                    {!occupe && props.onSupprimer && (aSupprimer === dossier.id ? (
                      <button type="button" onClick={() => { setASupprimer(null); props.onSupprimer!(dossier); }}
                        className="rounded-lg px-2 py-1 text-[12.5px] font-semibold text-[var(--vz-err)] bg-[var(--vz-err-bg)] border border-[var(--vz-err-bord)]">
                        Supprimer toutes les versions ?
                      </button>
                    ) : (
                      <button type="button" onClick={() => setASupprimer(dossier.id)} title="Supprimer" aria-label="Supprimer"
                        className="p-1.5 rounded-lg text-[var(--vz-muted)] hover:text-[var(--vz-err)] hover:bg-[var(--vz-surface2)]">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    ))}
                  </span>
                </div>
                {archivage?.id === dossier.id && dossierLie(dossier) && (
                  <div className="flex flex-col gap-2.5 border-t border-[var(--vz-border)] pt-3 cursor-auto" onClick={(e) => e.stopPropagation()}>
                    <span className="text-[13.5px]">Ce BAT est relié à ton dossier <b>{dossierLie(dossier)!.nom}</b> (statut actuel : <b>{dossierLie(dossier)!.statut}</b>).</span>
                    <div className="flex items-center gap-2 flex-wrap">
                      <button type="button" onClick={() => { setArchivage(null); props.onArchiver!(dossier, true); }} className={BOUTON_SECONDAIRE + " min-h-[38px] text-[13.5px]"}>
                        <Archive className="w-4 h-4" /> Archiver seulement
                      </button>
                      <span className="text-[13px] text-[var(--vz-muted)]">ou</span>
                      <select value={archivage.statut} onChange={(e) => setArchivage({ ...archivage, statut: e.target.value })}
                        className="min-h-[38px] rounded-xl border border-[var(--vz-border)] bg-[var(--vz-surface2)] px-3 text-[13.5px] text-[var(--vz-text)]">
                        {STATUTS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                      </select>
                      <button type="button" disabled={archivage.statut === dossierLie(dossier)!.statut}
                        onClick={() => { const st = archivage.statut; setArchivage(null); props.onArchiver!(dossier, true, dossierLie(dossier), st); }}
                        className={BOUTON_PRINCIPAL + " min-h-[38px] text-[13.5px]"}>
                        Archiver et passer en « {archivage.statut} »
                      </button>
                      <button type="button" onClick={() => setArchivage(null)} className="text-[13px] text-[var(--vz-muted)] hover:text-[var(--vz-text)] underline underline-offset-2">Annuler</button>
                    </div>
                  </div>
                )}
                {prochain === dossier.id && derniere && (
                  <DemandeVersion version={derniere.v + 1} chemin={dossier.chemin} libelle={`Lancer la V${derniere.v + 1}`}
                    onAnnuler={() => setProchain(null)}
                    onLancer={(dm, pj) => { setProchain(null); setOuverture(dossier.id); props.onProchain!(dossier, dm, pj); }} />
                )}
              </div>
            );
          })}
        </div>
      </section>
    </main>
  );
}

/* ---------------------------------------------------------------- 2. préparation */
const ICONE_ETAT = {
  trouve: <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[var(--vz-ok-bg)] text-[var(--vz-ok)]"><Check className="w-4 h-4" /></span>,
  absent: <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[var(--vz-ale-bg)] text-[var(--vz-ale)]"><AlertTriangle className="w-4 h-4" /></span>,
  a_completer: <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[var(--vz-que-bg)] text-[var(--vz-que)]"><StickyNote className="w-4 h-4" /></span>,
};

export function EnteteDossier({ d, version }: { d: DossierBat; version: number }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <div className="text-[13px] font-semibold uppercase tracking-wider text-[var(--vz-accent-hi)]">BAT V{version}</div>
        <h1 style={SORA} className="m-0 font-bold text-[28px] tracking-[-0.6px]">{d.nom}</h1>
        <div style={MONO} className="text-[13px] text-[var(--vz-muted)]">{d.reference} · {d.chemin}</div>
      </div>
      <div className="text-[13px] text-[var(--vz-muted)]">Commercial : <span className="text-[var(--vz-text)] font-semibold">{d.commercial}</span></div>
    </div>
  );
}

export function EcranPreparationBat(props: {
  d: DossierBat; version: number; demande?: string;
  /** nouvelle version : notes FP de la version précédente ("" = il n'y en avait pas) → rappel en grisé, ajout facultatif */
  notesPrecedentes?: string;
  onLire: (notes: string | null, sansVT: boolean) => void; onRetour: () => void;
}) {
  const [notes, setNotes] = useState("");
  const [aucune, setAucune] = useState(false);
  const vtTrouvee = props.d.sources.some((s) => s.cle === "vt" && s.etat === "trouve");
  const [sansVT, setSansVT] = useState(false);
  const suite = props.notesPrecedentes !== undefined;
  const pret = suite || aucune || notes.trim().length > 0;
  const notesFinales = (): string | null => {
    if (!suite) return aucune ? null : notes.trim();
    const anciennes = props.notesPrecedentes?.trim() ?? "";
    const nouvelles = notes.trim() ? `Nouvelles notes depuis la V${props.version - 1} :\n${notes.trim()}` : "";
    return [anciennes, nouvelles].filter(Boolean).join("\n\n") || null;
  };
  return (
    <main className="w-full max-w-[1080px] mx-auto px-8 pt-10 pb-14 flex flex-col gap-6">
      <EnteteDossier d={props.d} version={props.version} />
      {props.demande && (
        <div className={`${CARTE} p-4 border-[var(--bz-accent-bord)] bg-[var(--bz-accent-bg)]`}>
          <div className="text-[13px] font-semibold text-[var(--vz-accent-hi)]">La demande du client pour la V{props.version}</div>
          <p className="m-0 mt-1 text-[15px] whitespace-pre-line">{props.demande}</p>
        </div>
      )}
      {props.d.avantVT && (
        <div className="rounded-xl border border-[var(--vz-ale-bord)] bg-[var(--vz-ale-bg)] px-4 py-3 text-[14.5px] text-[var(--vz-ale)] flex items-start gap-2.5">
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
          <span><b>Dossier avant visite technique.</b> Je coche « Dimensions provisoires » en page 1 et j'écris sous les légendes : « Toutes les dimensions sont provisoires en attente de la visite technique ».</span>
        </div>
      )}
      <section className={`${CARTE} divide-y divide-[var(--vz-border)]`}>
        <div className="px-5 py-3.5 flex items-center justify-between">
          <span style={SORA} className="font-semibold text-[16px]">Ce que j'ai trouvé dans le dossier</span>
          {props.d.sources.length === 0 && (
            <span className="flex items-center gap-2 text-[13.5px] text-[var(--vz-muted)]"><Loader2 className="w-4 h-4 animate-spin text-[var(--vz-accent-hi)]" /> Je parcours le dossier et je cherche le devis dans Dolibarr…</span>
          )}
          {props.d.sources.length > 0 && <span className="text-[13px] text-[var(--vz-muted)]">{props.d.sources.filter((s) => s.etat === "trouve").length} / {props.d.sources.length}</span>}
        </div>
        {props.d.sources.map((s) => (
          <div key={s.cle} className="px-5 py-3 flex items-center gap-3.5">
            {ICONE_ETAT[s.etat]}
            <div className="min-w-0 flex-1">
              <div className="font-semibold text-[15px]">{s.nom}</div>
              <div className="text-[13.5px] text-[var(--vz-muted)] truncate">{s.detail}</div>
            </div>
            {s.cle === "vt" && !vtTrouvee && (
              <label className="inline-flex items-center gap-2 text-[14px] cursor-pointer select-none shrink-0">
                <input type="checkbox" checked={sansVT} onChange={(e) => setSansVT(e.target.checked)} className="h-4 w-4 accent-[var(--vz-accent)]" />
                Pas de VT sur ce dossier
              </label>
            )}
          </div>
        ))}
      </section>
      {suite ? (
        <section className={`${CARTE} p-5 flex flex-col gap-3`}>
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span style={SORA} className="font-semibold text-[16px]">Notes FreshProcess</span>
            <span className="text-[13px] text-[var(--vz-muted)]">Je garde celles de la V{props.version - 1}. Ajoute seulement ce qui est nouveau.</span>
          </div>
          <div className="rounded-xl border border-dashed border-[var(--vz-border)] px-4 py-3">
            <div className="text-[12.5px] font-semibold text-[var(--vz-muted)] mb-1">Rappel : notes de la V{props.version - 1}</div>
            <div className="text-[13.5px] text-[var(--vz-muted)] whitespace-pre-line max-h-40 overflow-y-auto">{props.notesPrecedentes?.trim() || "Aucune note FP sur ce dossier."}</div>
          </div>
          <textarea
            value={notes} onChange={(e) => setNotes(e.target.value)} rows={3}
            placeholder={`Nouvelles notes depuis la V${props.version - 1} (facultatif)`}
            className="w-full rounded-xl border border-[var(--vz-border)] bg-[var(--vz-surface2)] px-4 py-3 text-[14.5px] text-[var(--vz-text)] placeholder:text-[var(--vz-muted)] outline-none focus:border-[var(--vz-accent-hi)]"
          />
        </section>
      ) : (
      <section className={`${CARTE} p-5 flex flex-col gap-3`}>
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span style={SORA} className="font-semibold text-[16px]">Notes FreshProcess <span className="text-[var(--vz-err)]">*</span></span>
          <span className="text-[13px] text-[var(--vz-muted)]">Colle toutes les notes du dossier : je m'en sers pour mes questions.</span>
        </div>
        <textarea
          value={notes} onChange={(e) => { setNotes(e.target.value); setAucune(false); }} disabled={aucune} rows={5}
          placeholder="Michael - 04/11/2026 : il faut faire le BAT et la VT…"
          className="w-full rounded-xl border border-[var(--vz-border)] bg-[var(--vz-surface2)] px-4 py-3 text-[14.5px] text-[var(--vz-text)] placeholder:text-[var(--vz-muted)] outline-none focus:border-[var(--vz-accent-hi)] disabled:opacity-50"
        />
        <label className="inline-flex items-center gap-2.5 text-[14.5px] cursor-pointer select-none w-fit">
          <input type="checkbox" checked={aucune} onChange={(e) => setAucune(e.target.checked)} className="h-4 w-4 accent-[var(--vz-accent)]" />
          Aucune note FP sur ce dossier
        </label>
      </section>
      )}
      <div className="flex justify-between gap-3 flex-wrap">
        <button type="button" onClick={props.onRetour} className={BOUTON_SECONDAIRE}>Retour</button>
        <button type="button" onClick={() => props.onLire(notesFinales(), sansVT)} disabled={!pret || props.d.sources.length === 0} className={BOUTON_PRINCIPAL}>
          <Sparkles className="w-4 h-4" /> Lire le dossier
        </button>
      </div>
    </main>
  );
}

/* ---------------------------------------------------------------- 3. lecture */
export interface LigneLecture { texte: string; debut: number }

const duree = (ms: number) => (ms < 60000 ? `${Math.max(0, Math.round(ms / 1000))} s` : `${Math.floor(ms / 60000)} min ${Math.round((ms % 60000) / 1000)} s`);

export function EcranLectureBat({ titre, lignes, erreur, onRetour }: { titre: string; lignes: LigneLecture[]; erreur?: string | null; onRetour: () => void }) {
  // horloge : le temps de la tâche en cours avance à l'écran
  const [maintenant, setMaintenant] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setMaintenant(Date.now()), 500); return () => clearInterval(t); }, []);
  const total = lignes.length ? (erreur ? lignes[lignes.length - 1].debut : maintenant) - lignes[0].debut : 0;
  return (
    <main className="w-full max-w-[680px] mx-auto px-8 pt-20 pb-14 flex flex-col gap-6">
      <div className="flex items-end justify-between gap-3">
        <h1 style={SORA} className="m-0 font-bold text-[28px] tracking-[-0.6px]">{titre}</h1>
        <span style={MONO} className="text-[13px] text-[var(--vz-muted)]">{duree(total)}</span>
      </div>
      <div className={`${CARTE} p-5 flex flex-col gap-3.5`}>
        {lignes.map((l, k) => {
          const enCours = k === lignes.length - 1 && !erreur;
          const ms = (k < lignes.length - 1 ? lignes[k + 1].debut : maintenant) - l.debut;
          const lent = ms > 20000;
          return (
            <div key={k} className="flex items-center gap-3 text-[15.5px]">
              {enCours ? <Loader2 className="w-5 h-5 animate-spin text-[var(--vz-accent-hi)] shrink-0" /> : <CheckCircle2 className="w-5 h-5 text-[var(--vz-ok)] shrink-0" />}
              <span className="truncate flex-1">{l.texte}</span>
              <span style={MONO} className={`text-[12.5px] shrink-0 ${lent ? "text-[var(--vz-ale)]" : "text-[var(--vz-muted)]"}`}>{duree(ms)}</span>
            </div>
          );
        })}
      </div>
      {erreur && (
        <div className="rounded-xl border border-[var(--vz-err-bord)] bg-[var(--vz-err-bg)] px-4 py-3 text-[14.5px] text-[var(--vz-err)] flex flex-col gap-2">
          <span>{erreur}</span>
          <button type="button" onClick={onRetour} className={BOUTON_SECONDAIRE + " w-fit"}>Revenir</button>
        </div>
      )}
    </main>
  );
}

/* ---------------------------------------------------------------- 4. questions */
function DansLeDetail({ texte }: { texte: string }) {
  const [ouvert, setOuvert] = useState(false);
  if (!texte) return null;
  return (
    <div>
      <button type="button" onClick={() => setOuvert(!ouvert)} className="inline-flex items-center gap-1 text-[13px] font-semibold text-[var(--vz-accent-hi)]">
        <ChevronDown className={`w-4 h-4 transition-transform ${ouvert ? "" : "-rotate-90"}`} /> Dans le détail
      </button>
      {ouvert && <p className="m-0 mt-1.5 text-[13.5px] text-[var(--vz-muted)] leading-relaxed">{texte}</p>}
    </div>
  );
}

function CarteQuestion({ q, choix, onChoix, libre, onLibre }: { q: QuestionBat; choix: number; onChoix: (k: number) => void; libre: string; onLibre: (t: string) => void }) {
  const resume = q.resume || q.contexte;
  const detail = q.resume ? q.contexte : "";
  const enLibre = libre.trim().length > 0;
  return (
    <div className={`${CARTE} p-5 flex flex-col gap-3`}>
      <div className="flex flex-col gap-1">
        <div style={SORA} className="font-semibold text-[16.5px]">{q.titre}</div>
        <p className="m-0 text-[14px] text-[var(--vz-muted)]">{resume}</p>
        <DansLeDetail texte={detail} />
      </div>
      <div className="flex flex-col gap-2">
        {q.options.map((o, k) => {
          const actif = choix === k && !enLibre;
          return (
            <button key={k} type="button" onClick={() => { onChoix(k); onLibre(""); }}
              className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left transition-all active:scale-[0.99] ${actif ? "border-[var(--vz-accent-hi)] bg-[var(--bz-accent-bg)]" : "border-[var(--vz-border)] hover:bg-[var(--vz-surface2)]"}`}>
              <span className="flex items-center gap-3 flex-1 min-w-0">
                <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${actif ? "border-[var(--vz-accent-hi)]" : "border-[var(--vz-border)]"}`}>
                  {actif && <span className="h-2.5 w-2.5 rounded-full bg-[var(--vz-accent-hi)]" />}
                </span>
                <span className="text-[15px] font-medium">{o.libelle}</span>
              </span>
              {/* étiquettes : jamais plus de 40 % de la largeur (une longue source ne doit pas écraser la réponse) */}
              <span className="flex items-center gap-2 flex-wrap justify-end max-w-[40%]">
                {k === q.preRemplie && <span className="text-[11.5px] font-semibold uppercase tracking-wide text-[var(--vz-muted)]">Pré-rempli</span>}
                {o.source && <span className={PASTILLE_SOURCE}>{o.source}</span>}
              </span>
            </button>
          );
        })}
        <input value={libre} onChange={(e) => onLibre(e.target.value)} placeholder="Autre réponse (texte libre)…"
          className={`w-full rounded-xl border px-4 py-3 text-[14.5px] text-[var(--vz-text)] bg-[var(--vz-surface2)] placeholder:text-[var(--vz-muted)] outline-none focus:border-[var(--vz-accent-hi)] ${enLibre ? "border-[var(--vz-accent-hi)]" : "border-[var(--vz-border)]"}`} />
      </div>
    </div>
  );
}

export function EcranQuestionsBat(props: { d: DossierBat; version: number; onGenerer: (choix: Record<string, number>, precision: string, libres: Record<string, string>, alertes: Record<string, string>) => void; onRetour: () => void; occupe?: boolean }) {
  const [libres, setLibres] = useState<Record<string, string>>({});
  // chaque alerte se tranche À PART (« Générer quand même » sur l'une ne vaut pas pour l'autre)
  const [decisions, setDecisions] = useState<Record<string, string>>({});
  const [precision, setPrecision] = useState("");
  const [choix, setChoix] = useState<Record<string, number>>(() => Object.fromEntries(props.d.questions.map((q) => [q.id, q.preRemplie])));
  const modifiees = props.d.questions.filter((q) => choix[q.id] !== q.preRemplie || (libres[q.id] ?? "").trim()).length;
  const restantes = props.d.alertes.filter((a) => !decisions[a.titre]).length;
  // légendes selon les choix en cours : l'effet de l'option choisie remplace la légende pré-remplie ; une réponse libre
  // marque les éléments que la question touche (l'IA en tiendra compte au plan)
  const legendes: Record<string, { texte: string; change: boolean; libre: boolean }> = {};
  for (const e of props.d.elements) legendes[e.num] = { texte: e.legende, change: false, libre: false };
  for (const q of props.d.questions) {
    const touches = new Set(q.options.flatMap((o) => (o.effets ?? []).map((x) => x.num)));
    if ((libres[q.id] ?? "").trim()) { for (const n of touches) if (legendes[n]) legendes[n].libre = true; continue; }
    for (const ef of q.options[choix[q.id]]?.effets ?? []) {
      if (legendes[ef.num]) legendes[ef.num] = { texte: ef.legende, change: choix[q.id] !== q.preRemplie, libre: false };
    }
  }
  const bloque = restantes > 0;
  return (
    <main className="w-full max-w-[1240px] mx-auto px-8 pt-10 pb-14 flex flex-col gap-6">
      <EnteteDossier d={props.d} version={props.version} />
      {props.d.alertes.map((a) => {
        const decision = decisions[a.titre];
        return (
          <div key={a.titre} className={`rounded-xl border px-4 py-3.5 flex items-start gap-3 ${decision ? "border-[var(--vz-border)] bg-[var(--vz-surface)]" : "border-[var(--vz-err-bord)] bg-[var(--vz-err-bg)]"}`}>
            <AlertTriangle className={`w-5 h-5 shrink-0 mt-0.5 ${decision ? "text-[var(--vz-muted)]" : "text-[var(--vz-err)]"}`} />
            <div className="flex-1 flex flex-col gap-1">
              <div className={`font-semibold text-[15px] ${decision ? "" : "text-[var(--vz-err)]"}`}>{a.titre}</div>
              <div className="text-[14px]">{a.resume || a.detail}</div>
              {a.resume && <DansLeDetail texte={a.detail} />}
              {decision && <div className="text-[13px] text-[var(--vz-muted)]">Ta décision : {decision}</div>}
            </div>
            <div className="flex gap-2 flex-wrap">
              {decision ? (
                <button type="button" onClick={() => setDecisions((d) => { const n = { ...d }; delete n[a.titre]; return n; })} className={BOUTON_SECONDAIRE + " min-h-[38px] text-[14px]"}>Changer</button>
              ) : (
                <>
                  <button type="button" onClick={() => setDecisions((d) => ({ ...d, [a.titre]: "corrigé dans la maquette, relis-la" }))} className={BOUTON_SECONDAIRE + " min-h-[38px] text-[14px]"}><RotateCcw className="w-4 h-4" /> J'ai corrigé</button>
                  <button type="button" onClick={() => setDecisions((d) => ({ ...d, [a.titre]: "générer quand même, sans en tenir compte" }))} className={BOUTON_SECONDAIRE + " min-h-[38px] text-[14px]"}>Générer quand même</button>
                </>
              )}
            </div>
          </div>
        );
      })}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_400px] items-start">
        <section className="flex flex-col gap-4">
          <div className="flex items-end justify-between gap-3 flex-wrap">
            <h2 style={SORA} className="m-0 text-[20px] font-semibold">{props.d.questions.length} questions avant de monter le BAT</h2>
            <span className="text-[13.5px] text-[var(--vz-muted)]">J'ai pré-rempli chaque réponse : change seulement ce qui ne va pas.</span>
          </div>
          {props.d.questions.map((q) => (
            <CarteQuestion key={q.id} q={q} choix={choix[q.id]} onChoix={(k) => setChoix((c) => ({ ...c, [q.id]: k }))}
              libre={libres[q.id] ?? ""} onLibre={(t) => setLibres((l) => ({ ...l, [q.id]: t }))} />
          ))}
          <div className={`${CARTE} p-5 flex flex-col gap-2`}>
            <label htmlFor="bz-precision" style={SORA} className="font-semibold text-[15px]">Une précision ? (facultatif)</label>
            <textarea id="bz-precision" value={precision} onChange={(e) => setPrecision(e.target.value)} rows={2}
              placeholder="Ex. : le drapeau est posé à droite de la porte, la cliente veut le logo en blanc…"
              className="w-full rounded-xl border border-[var(--vz-border)] bg-[var(--vz-surface2)] px-4 py-3 text-[14.5px] text-[var(--vz-text)] placeholder:text-[var(--vz-muted)] outline-none focus:border-[var(--vz-accent-hi)]" />
          </div>
        </section>
        <aside className={`${CARTE} p-5 flex flex-col gap-4 lg:sticky lg:top-24`}>
          <div style={SORA} className="font-semibold text-[16px]">Ce que je vais mettre dans le BAT</div>
          <ol className="m-0 p-0 list-none flex flex-col gap-2.5">
            {props.d.elements.map((e) => (
              <li key={e.num} className="flex gap-3">
                <span style={SORA} className="flex h-7 min-w-[28px] px-1.5 items-center justify-center rounded-lg bg-[var(--vz-accent)] text-[13px] font-bold text-white">{e.num}</span>
                <div className="min-w-0">
                  <div className="font-semibold text-[14.5px]">{e.titre}</div>
                  <div className={`text-[12.5px] leading-snug ${legendes[e.num]?.change ? "text-[var(--vz-accent-hi)]" : "text-[var(--vz-muted)]"}`}>{legendes[e.num]?.texte ?? e.legende}</div>
                  {legendes[e.num]?.libre && <div className="text-[12px] text-[var(--vz-ale)] mt-0.5">Sera ajusté selon ta réponse libre</div>}
                </div>
              </li>
            ))}
          </ol>
          <div className="border-t border-[var(--vz-border)] pt-3 text-[13.5px] text-[var(--vz-muted)]">
            {props.d.pages.length} pages · {props.d.pages.map((p) => p.titre).join(" · ")}
          </div>
          <button type="button" onClick={() => props.onGenerer(choix, precision.trim(), libres, decisions)} disabled={bloque || props.occupe} className={BOUTON_PRINCIPAL + " w-full"}>
            <Sparkles className="w-4 h-4" /> Générer le BAT V{props.version}
          </button>
          <div className="text-[12.5px] text-[var(--vz-muted)] text-center -mt-1">
            {bloque ? `${restantes} alerte${restantes > 1 ? "s" : ""} à trancher en haut de la page.` : modifiees ? `${modifiees} réponse${modifiees > 1 ? "s" : ""} modifiée${modifiees > 1 ? "s" : ""}` : "Toutes les réponses pré-remplies sont gardées"}
          </div>
          <button type="button" onClick={props.onRetour} className="text-[13.5px] text-[var(--vz-muted)] hover:text-[var(--vz-text)]">Revenir aux sources</button>
        </aside>
      </div>
    </main>
  );
}

/* ---------------------------------------------------------------- 5. génération */
export interface EtapeAffichee { nom: string; etat: "attente" | "en_cours" | "ok" | "relance" | "degrade"; info?: string }

export function EcranGenerationBat(props: { version: number; titre?: string; etapes: EtapeAffichee[]; journal: string; erreur?: string | null; onRetour: () => void; onRelancer?: () => void }) {
  const faites = props.etapes.filter((e) => e.etat === "ok" || e.etat === "degrade").length;
  const pct = props.etapes.length ? Math.round((faites / props.etapes.length) * 100) : 0;
  return (
    <main className="w-full max-w-[720px] mx-auto px-8 pt-16 pb-14 flex flex-col gap-6">
      <div>
        <h1 style={SORA} className="m-0 font-bold text-[28px] tracking-[-0.6px]">{props.titre ?? `Je monte le BAT V${props.version} dans InDesign…`}</h1>
        <p className="mt-2 text-[15px] text-[var(--vz-muted)]">N'utilise pas InDesign pendant ce temps. Tu peux continuer ailleurs dans GraphiDesk.</p>
      </div>
      <div className="h-2 rounded-full bg-[var(--vz-surface2)] overflow-hidden">
        <div className="h-full rounded-full bg-[var(--vz-accent-hi)] transition-all duration-500" style={{ width: `${pct}%` }} />
      </div>
      <div className={`${CARTE} p-5 flex flex-col gap-3`}>
        {props.etapes.map((e, k) => (
          <div key={k} className="flex flex-col gap-1">
            <div className={`flex items-center gap-3 text-[15.5px] ${e.etat === "attente" ? "text-[var(--vz-muted)] opacity-60" : ""}`}>
              {e.etat === "ok" && <CheckCircle2 className="w-5 h-5 text-[var(--vz-ok)]" />}
              {e.etat === "degrade" && <AlertTriangle className="w-5 h-5 text-[var(--vz-ale)]" />}
              {e.etat === "en_cours" && <Loader2 className="w-5 h-5 animate-spin text-[var(--vz-accent-hi)]" />}
              {e.etat === "relance" && <RotateCcw className="w-5 h-5 animate-spin text-[var(--vz-ale)]" />}
              {e.etat === "attente" && <span className="w-5 h-5 rounded-full border border-[var(--vz-border)]" />}
              {e.nom}
            </div>
            {e.info && (
              <div className="ml-8 rounded-lg border border-[var(--vz-ale-bord)] bg-[var(--vz-ale-bg)] px-3 py-2 text-[13.5px] text-[var(--vz-ale)]">{e.info}</div>
            )}
          </div>
        ))}
      </div>
      {props.journal && <pre style={MONO} className="m-0 max-h-40 overflow-auto rounded-xl bg-[var(--vz-surface2)] p-3 text-[11.5px] text-[var(--vz-muted)] whitespace-pre-wrap">{props.journal}</pre>}
      {props.erreur && (
        <div className="rounded-xl border border-[var(--vz-err-bord)] bg-[var(--vz-err-bg)] px-4 py-3 text-[14.5px] text-[var(--vz-err)] flex flex-col gap-2">
          <span>{props.erreur}</span>
          <div className="flex gap-2 flex-wrap">
            {props.onRelancer && <button type="button" onClick={props.onRelancer} className={BOUTON_PRINCIPAL + " w-fit"}><RotateCcw className="w-4 h-4" /> Relancer la mise en page</button>}
            <button type="button" onClick={props.onRetour} className={BOUTON_SECONDAIRE + " w-fit"}>Revenir aux questions</button>
          </div>
          <span className="text-[12.5px] text-[var(--vz-muted)]">« Relancer » refait seulement la mise en page avec le même plan : l'IA n'est pas rappelée.</span>
        </div>
      )}
    </main>
  );
}

/* ---------------------------------------------------------------- 6. le BAT + versions */
function Vignette({ titre, sousTitre, n, image, onClic }: { titre: string; sousTitre: string; n: number; image?: string; onClic?: () => void }) {
  if (image)
    return (
      <button type="button" onClick={onClic} title="Agrandir (flèches pour naviguer)"
        className="group flex flex-col gap-1.5 text-left rounded-xl p-1 -m-1 transition-all duration-150 hover:bg-[var(--vz-surface2)] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vz-accent-hi)]">
        <img src={`data:image/jpeg;base64,${image}`} alt={`Page ${n} : ${titre}`} className="aspect-[297/210] w-full rounded-lg border border-[var(--vz-border)] bg-white object-contain transition-colors group-hover:border-[var(--vz-accent-hi)]" />
        <div className="text-[13px] leading-tight font-semibold">{n}. {titre}</div>
      </button>
    );
  return (
    <div className="flex flex-col gap-1.5">
      <div className="aspect-[297/210] rounded-lg border border-[var(--vz-border)] bg-white overflow-hidden flex flex-col">
        <div className="h-[14%] bg-[#186FB7] flex items-center px-2.5 gap-1.5">
          <span className="h-2 w-2 rotate-45 bg-white/90" />
          <span className="text-[9px] font-bold text-white tracking-wide truncate">BON À TIRER</span>
        </div>
        <div className="flex-1 m-2 rounded bg-[#E9EEF4] flex items-center justify-center">
          <FileText className="w-6 h-6 text-[#9DB0CB]" />
        </div>
      </div>
      <div className="text-[13px] leading-tight"><span className="font-semibold">{n}. {titre}</span><br /><span className="text-[var(--vz-muted)]">{sousTitre}</span></div>
    </div>
  );
}

/** Aperçu du BAT en grand, page par page (flèches ← → du clavier ou boutons, Échap pour fermer) */
function Visionneuse({ images, titres, depart, onFermer }: { images: string[]; titres: string[]; depart: number; onFermer: () => void }) {
  const [i, setI] = useState(depart);
  const n = images.length;
  useEffect(() => {
    const touche = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight" || e.key === "ArrowDown" || e.key === "PageDown") { e.preventDefault(); setI((x) => Math.min(n - 1, x + 1)); }
      else if (e.key === "ArrowLeft" || e.key === "ArrowUp" || e.key === "PageUp") { e.preventDefault(); setI((x) => Math.max(0, x - 1)); }
      else if (e.key === "Home") setI(0);
      else if (e.key === "End") setI(n - 1);
      else if (e.key === "Escape") onFermer();
    };
    window.addEventListener("keydown", touche);
    return () => window.removeEventListener("keydown", touche);
  }, [n, onFermer]);
  const FLECHE = "absolute top-1/2 -translate-y-1/2 h-14 w-14 rounded-full bg-black/55 text-white flex items-center justify-center transition-all hover:bg-black/80 active:scale-90 disabled:opacity-20 disabled:pointer-events-none";
  return (
    <div className="fixed inset-0 z-[100] bg-black/85 flex flex-col" onClick={onFermer} role="dialog" aria-label="Aperçu du BAT">
      <div className="flex items-center justify-between px-6 py-3 text-white" onClick={(e) => e.stopPropagation()}>
        <div className="text-[15px] font-semibold">Page {i + 1} / {n}{titres[i] ? ` — ${titres[i]}` : ""}</div>
        <button type="button" onClick={onFermer} className="h-10 w-10 rounded-full hover:bg-white/15 active:scale-90 flex items-center justify-center" title="Fermer (Échap)"><X className="w-5 h-5" /></button>
      </div>
      <div className="relative flex-1 min-h-0 flex items-center justify-center px-20 pb-4">
        <img src={`data:image/jpeg;base64,${images[i]}`} alt={`Page ${i + 1}`} onClick={(e) => e.stopPropagation()}
          className="max-h-full max-w-full object-contain bg-white rounded-md shadow-2xl" />
        <button type="button" disabled={i === 0} onClick={(e) => { e.stopPropagation(); setI(i - 1); }} className={`${FLECHE} left-4`} title="Page précédente (←)"><ChevronLeft className="w-7 h-7" /></button>
        <button type="button" disabled={i === n - 1} onClick={(e) => { e.stopPropagation(); setI(i + 1); }} className={`${FLECHE} right-4`} title="Page suivante (→)"><ChevronRight className="w-7 h-7" /></button>
      </div>
      <div className="flex justify-center gap-2 pb-4 px-6 overflow-x-auto" onClick={(e) => e.stopPropagation()}>
        {images.map((img, k) => (
          <button key={k} type="button" onClick={() => setI(k)}
            className={`shrink-0 rounded border-2 transition-all active:scale-95 ${k === i ? "border-[#2ED3B7]" : "border-transparent opacity-60 hover:opacity-100"}`}>
            <img src={`data:image/jpeg;base64,${img}`} alt={`Page ${k + 1}`} className="h-14 w-auto bg-white rounded-sm" />
          </button>
        ))}
      </div>
    </div>
  );
}

export function EcranResultatBat(props: {
  d: DossierBat;
  version: number;
  versions: VersionBat[];
  fichier?: string;
  occupe?: boolean;
  /** aperçus JPEG des pages (exportés par InDesign) */
  apercus?: string[];
  /** décision déjà prise sur cette version (pour l'afficher) */
  decision?: "tel_quel" | "modifie" | null;
  onOuvrir?: () => void;
  onOuvrirDossier?: () => void;
  /** « Générer le PDF client » (HD) ; avec `reduire` = chemin d'un PDF HD trop lourd → version allégée à sa place */
  onPdf?: (reduire?: string) => Promise<{ chemin: string; octets: number }>;
  onValider: (mode: "tel_quel" | "modifie") => void;
  onModifs: (texte: string) => void;
  onVersionSuivante: (demande: string, pieces: string[]) => void;
}) {
  const [mode, setMode] = useState<null | "modifs" | "manuel">(null);
  const [texte, setTexte] = useState("");
  const [suivante, setSuivante] = useState(false);
  const [pageVue, setPageVue] = useState<number | null>(null);
  const [pdf, setPdf] = useState<{ etat: "attente" | "ok" | "erreur"; texte: string; octets?: number; leger?: boolean; garde?: boolean } | null>(null);
  const genererPdf = async (reduire?: string) => {
    if (!props.onPdf || pdf?.etat === "attente") return;
    setPdf({ etat: "attente", texte: reduire ? "Réduction du PDF…" : "" });
    try { const r = await props.onPdf(reduire); setPdf({ etat: "ok", texte: r.chemin, octets: r.octets, leger: !!reduire }); }
    catch (e) { setPdf({ etat: "erreur", texte: String(e) }); }
  };
  const mo = (o?: number) => `${((o ?? 0) / 1048576).toFixed(1).replace(".", ",")} Mo`;
  const tropLourd = pdf?.etat === "ok" && !pdf.leger && !pdf.garde && (pdf.octets ?? 0) > 20 * 1048576;
  const titresPages = (props.apercus ?? []).map((_, k) => (k === 0 ? "Votre bon à tirer" : props.d.pages[k - 1]?.titre ?? ""));
  const fichier = props.fichier ?? `BAT_${props.d.nom.toUpperCase().replace(/[^A-Z0-9]+/g, "-")}_${props.d.reference}_V${props.version}.indd`;
  const courante = props.versions.find((v) => v.v === props.version);
  const valide = courante?.etat === "valide" || courante?.etat === "envoye" || !!props.occupe;
  return (
    <main className="w-full max-w-[1240px] mx-auto px-8 pt-10 pb-14 flex flex-col gap-6">
      {pageVue !== null && props.apercus && <Visionneuse images={props.apercus} titres={titresPages} depart={pageVue} onFermer={() => setPageVue(null)} />}
      <EnteteDossier d={props.d} version={props.version} />
      {pdf && pdf.etat !== "attente" && (
        <div className={`rounded-xl border px-4 py-3 text-[14.5px] flex items-center gap-2 flex-wrap ${pdf.etat === "ok" ? "border-[var(--vz-ok)] bg-[var(--vz-ok-bg)] text-[var(--vz-ok)]" : "border-[var(--vz-err)] bg-[var(--vz-err-bg)] text-[var(--vz-err)]"}`}>
          {pdf.etat === "ok" ? <CheckCircle2 className="w-5 h-5 shrink-0" /> : <AlertTriangle className="w-5 h-5 shrink-0" />}
          <span className="font-semibold">{pdf.etat === "ok" ? `PDF client créé (${pdf.leger ? "allégé, images 150 ppp" : "HD, réglages PDF d'InDesign"}, ${mo(pdf.octets)}) :` : pdf.texte}</span>
          {pdf.etat === "ok" && <span style={MONO} className="text-[13px] break-all">{pdf.texte.split("\\").pop()}</span>}
          {pdf.etat === "ok" && props.onOuvrirDossier && (
            <button type="button" onClick={props.onOuvrirDossier} className={`ml-auto underline underline-offset-2 font-semibold ${APPUI}`}>Afficher dans le dossier</button>
          )}
        </div>
      )}
      {tropLourd && pdf && (
        <div className="rounded-xl border border-[var(--vz-warn,#B54708)] bg-[var(--vz-warn-bg,rgba(247,144,9,0.12))] px-4 py-3 text-[14.5px] flex items-center gap-3 flex-wrap">
          <AlertTriangle className="w-5 h-5 shrink-0" />
          <span className="flex-1 min-w-[240px]">Le PDF fait <b>{mo(pdf.octets)}</b> (plus de 20 Mo : lourd pour un mail ou WhatsApp). Le réduire (images à 150 ppp) ou le laisser en HD ?</span>
          <button type="button" onClick={() => void genererPdf(pdf.texte)} className={BOUTON_PRINCIPAL + " min-h-[38px] text-[13.5px]"}>Réduire</button>
          <button type="button" onClick={() => setPdf({ ...pdf, garde: true })} className={BOUTON_SECONDAIRE + " min-h-[38px] text-[13.5px]"}>Laisser tel quel</button>
        </div>
      )}
      <section className={`${CARTE} p-5 flex flex-col gap-4`}>
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="w-6 h-6 text-[var(--vz-ok)]" />
            <div>
              <div style={SORA} className="font-semibold text-[18px]">Le BAT V{props.version} est prêt, {props.d.pages.length} pages</div>
              <div style={MONO} className="text-[12.5px] text-[var(--vz-muted)]">{fichier}</div>
            </div>
          </div>
          <div className="flex gap-2 flex-wrap">
            <button type="button" onClick={props.onOuvrirDossier} className={BOUTON_SECONDAIRE}><FolderOpen className="w-4 h-4" /> Ouvrir le dossier</button>
            {props.onPdf && (
              <button type="button" onClick={() => void genererPdf()} disabled={pdf?.etat === "attente" || props.occupe} className={BOUTON_SECONDAIRE}
                title="Exporte le BAT en PDF léger, prêt à envoyer au client (retouches faites dans InDesign comprises)">
                {pdf?.etat === "attente" ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileText className="w-4 h-4" />}
                {pdf?.etat === "attente" ? (pdf.texte || "PDF en cours…") : "Générer le PDF client"}
              </button>
            )}
            <button type="button" onClick={props.onOuvrir} className={BOUTON_PRINCIPAL}><ExternalLink className="w-4 h-4" /> Ouvrir dans InDesign</button>
          </div>
        </div>
        {props.apercus && props.apercus.length > 0 ? (
          <div className="grid gap-4 grid-cols-2 sm:grid-cols-3 lg:grid-cols-4">
            {props.apercus.map((img, k) => <Vignette key={k} n={k + 1} image={img} titre={titresPages[k]} sousTitre="" onClic={() => setPageVue(k)} />)}
          </div>
        ) : (
          <div className="text-[13.5px] text-[var(--vz-muted)]">Aperçu des pages : disponible pour les BAT générés à partir de maintenant ({props.d.pages.length + 1} pages).</div>
        )}
      </section>

      {props.decision && (
        <div className="rounded-xl border border-[var(--vz-ok)] bg-[var(--vz-ok-bg)] px-4 py-3 text-[15px] font-semibold text-[var(--vz-ok)] flex items-center gap-2">
          <CheckCircle2 className="w-5 h-5" /> {props.decision === "tel_quel" ? "BAT validé tel quel : il peut partir au client." : "BAT validé après tes retouches : merci, BATizy en tire des règles (à valider par Jordan)."}
        </div>
      )}
      {!valide && (
        <section className="flex flex-col gap-3">
          <h2 style={SORA} className="m-0 text-[20px] font-semibold">Relis-le dans InDesign, puis dis-moi :</h2>
          <div className="grid gap-3 md:grid-cols-3">
            <button type="button" onClick={() => props.onValider("tel_quel")} className={`${CARTE} ${CARTE_CLIQUABLE} p-5 text-left flex flex-col gap-2`}>
              <CheckCircle2 className="w-6 h-6 text-[var(--vz-ok)]" />
              <span style={SORA} className="font-semibold text-[16px]">Valider le BAT tel quel</span>
              <span className="text-[13.5px] text-[var(--vz-muted)]">Il part au client comme je l'ai monté.</span>
            </button>
            <button type="button" onClick={() => setMode(mode === "modifs" ? null : "modifs")} className={`${CARTE} ${CARTE_CLIQUABLE} p-5 text-left flex flex-col gap-2 ${mode === "modifs" ? "border-[var(--vz-accent-hi)] bg-[var(--bz-accent-bg)]" : ""}`}>
              <Pencil className="w-6 h-6 text-[var(--vz-accent-hi)]" />
              <span style={SORA} className="font-semibold text-[16px]">Demander des modifications</span>
              <span className="text-[13.5px] text-[var(--vz-muted)]">Écris ce qui ne va pas, je corrige le BAT.</span>
            </button>
            <button type="button" onClick={() => setMode(mode === "manuel" ? null : "manuel")} className={`${CARTE} ${CARTE_CLIQUABLE} p-5 text-left flex flex-col gap-2 ${mode === "manuel" ? "border-[var(--vz-accent-hi)] bg-[var(--bz-accent-bg)]" : ""}`}>
              <Sparkles className="w-6 h-6 text-[var(--vz-accent-hi)]" />
              <span style={SORA} className="font-semibold text-[16px]">Validé, mais modifié à la main</span>
              <span className="text-[13.5px] text-[var(--vz-muted)]">Je relis ton BAT final pour apprendre de tes retouches.</span>
            </button>
          </div>
          {mode === "modifs" && (
            <div className={`${CARTE} p-5 flex flex-col gap-3`}>
              <label htmlFor="bz-modifs" style={SORA} className="font-semibold text-[15px]">Qu'est-ce que je dois changer ?</label>
              <textarea id="bz-modifs" value={texte} onChange={(e) => setTexte(e.target.value)} rows={4}
                placeholder="Ex. : mets le drapeau en n°1, la vitrophanie fait 1200 mm de haut, ajoute un zoom sur le kit horaires…"
                className="w-full rounded-xl border border-[var(--vz-border)] bg-[var(--vz-surface2)] px-4 py-3 text-[14.5px] text-[var(--vz-text)] placeholder:text-[var(--vz-muted)] outline-none focus:border-[var(--vz-accent-hi)]" />
              <div className="flex justify-end"><button type="button" disabled={!texte.trim()} onClick={() => props.onModifs(texte.trim())} className={BOUTON_PRINCIPAL}>Corriger le BAT</button></div>
            </div>
          )}
          {mode === "manuel" && (
            <div className={`${CARTE} p-5 flex flex-col gap-3`}>
              <div className="flex items-center gap-3 rounded-xl bg-[var(--vz-surface2)] px-4 py-3">
                <FileText className="w-5 h-5 text-[var(--vz-accent-hi)]" />
                <div className="min-w-0 flex-1">
                  <div className="text-[14.5px] font-semibold">Je relis le BAT final du dossier (PDF exporté)</div>
                  <div style={MONO} className="text-[12.5px] text-[var(--vz-muted)] truncate">{props.d.chemin}</div>
                </div>
              </div>
              <p className="m-0 text-[13.5px] text-[var(--vz-muted)]">Je compare ce que j'avais monté avec ta version : tes retouches deviennent des propositions de règles, que Jordan valide avant qu'elles servent.</p>
              <div className="flex justify-end"><button type="button" onClick={() => props.onValider("modifie")} className={BOUTON_PRINCIPAL}>Valider et apprendre</button></div>
            </div>
          )}
        </section>
      )}

      <section className={`${CARTE} p-5 flex flex-col gap-4`}>
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <span style={SORA} className="font-semibold text-[17px] flex items-center gap-2"><History className="w-5 h-5 text-[var(--vz-accent-hi)]" /> Versions de ce BAT</span>
          {valide && !suivante && (
            <button type="button" onClick={() => setSuivante(true)} className={BOUTON_PRINCIPAL}>Passer ce BAT en V{props.version + 1}</button>
          )}
        </div>
        <ol className="m-0 p-0 list-none flex flex-col">
          {props.versions.slice().reverse().map((v) => (
            <li key={v.v} className="flex gap-4 py-3 border-t border-[var(--vz-border)] first:border-t-0">
              <PastilleVersion v={v} />
              <div className="min-w-0 flex-1">
                <div className="text-[13.5px] text-[var(--vz-muted)]">{quand(v.date)}{v.pages ? ` · ${v.pages} pages` : ""}</div>
                {v.demande && <div className="text-[14.5px] mt-0.5"><span className="text-[var(--vz-muted)]">Demande du client : </span>{v.demande}</div>}
              </div>
            </li>
          ))}
        </ol>
        {suivante && (
          <DemandeVersion version={props.version + 1} chemin={props.d.chemin} onAnnuler={() => setSuivante(false)}
            onLancer={(dm, pj) => props.onVersionSuivante(dm, pj)} />
        )}
      </section>
    </main>
  );
}
