/**
 * BATizy — BAT automatique (BÊTA, admins seulement).
 * Parcours : dossier → sources (notes FP obligatoires) → lecture par l'IA → questions pré-remplies → plan →
 * mise en page InDesign par le superviseur (étapes, sentinelle, relances) → BAT + validation + versions.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open as choisirDossier } from "@tauri-apps/plugin-dialog";
import { BookOpen, FolderOpen, Loader2, Moon, Settings2, Sun } from "lucide-react";
import { toast } from "sonner";
import { useAuthStore } from "@/stores/authStore";
import { useHasPermission } from "@/hooks/useHasPermission";
import { supabase } from "@/lib/supabase";
import { listerDossier, type EntreeDossier } from "@/lib/verifFab/outils";
import type { MessageApi } from "@/lib/verifFab/conversation";
import type { DossierBat, SourceBat, VersionBat } from "@/lib/batizy/demo";
import {
  boucle, devisDolibarr, nomFichierBat, resserrerZones, premierMessage, referenceCO, reponsesEnMessage, versDonnees,
  type PlanIA, type QuestionsIA,
} from "@/lib/batizy/moteur";
import { BOUTON_SECONDAIRE, FIGTREE, LogoBatizy, MONO, NomBatizy, useThemeBatizy } from "@/components/batizy/theme";
import {
  EcranAccueilBat, EcranGenerationBat, EcranLectureBat, EcranPreparationBat, EcranQuestionsBat, EcranResultatBat,
  type EtapeAffichee, type MonDossier, type LigneLecture,
} from "@/components/batizy/Ecrans";
import { EspaceAdminBat } from "@/components/batizy/EspaceAdmin";
import { EcranReglesBat } from "@/components/batizy/Regles";

type Ecran = "accueil" | "preparation" | "lecture" | "questions" | "generation" | "resultat" | "admin" | "regles";
const ETAPES: { cle: Ecran[]; nom: string }[] = [
  { cle: ["accueil"], nom: "Dossier" },
  { cle: ["preparation", "lecture"], nom: "Sources" },
  { cle: ["questions"], nom: "Questions" },
  { cle: ["generation"], nom: "Génération" },
  { cle: ["resultat"], nom: "BAT" },
];
const CLE_GABARIT = "batizy_gabarit";
// mêmes mémoires que VérifIzy : racine du serveur et chemins déjà trouvés pour chaque dossier GraphiDesk
const CLE_RACINE = "graphidesk_verif_racine_serveur";
const CLE_CHEMINS = "verifizy_chemins_dossiers";
const lireLocal = <T,>(cle: string, defaut: T): T => { try { const v = localStorage.getItem(cle); return v ? (JSON.parse(v) as T) : defaut; } catch { return defaut; } };
const racineServeur = () => { try { return localStorage.getItem(CLE_RACINE) || "Z:\\"; } catch { return "Z:\\"; } };
const memoriserChemin = (id: string, chemin: string) => { try { localStorage.setItem(CLE_CHEMINS, JSON.stringify({ ...lireLocal<Record<string, string>>(CLE_CHEMINS, {}), [id]: chemin })); } catch { /* sans stockage */ } };
const GABARIT_DEFAUT = "~/Desktop/NOMDUDOSSIER/BAT_.indd";

interface LigneBat {
  id: string; dossier_chemin: string; dossier_nom: string; reference: string | null; franchise: string | null;
  version: number; etat: string; demande_client: string | null; plan: PlanIA | null; questions: QuestionsIA | null;
  fichier: string | null; updated_at: string; created_at: string; relances: number;
}

const ETAT_VERS_VERSION: Record<string, VersionBat["etat"]> = {
  en_preparation: "en_preparation", genere: "genere", modifs_demandees: "genere", valide_tel_quel: "valide", valide_modifie: "valide",
};
const versionDe = (l: LigneBat): VersionBat => ({ v: l.version, date: l.updated_at, etat: ETAT_VERS_VERSION[l.etat] ?? "genere", demande: l.demande_client ?? undefined, pages: l.plan?.pages.length });
// Z:\M\MEILLEURTAUX\VICHY → « MEILLEURTAUX - VICHY » (classement par lettre) ; sinon le dernier dossier seul
const nomDepuisChemin = (c: string) => {
  const parts = c.replace(/[\\/]+$/, "").split(/[\\/]/).filter(Boolean);
  const n = parts.length;
  return (n >= 3 && /^[A-Za-z0-9]$/.test(parts[n - 3]) ? parts.slice(-2).join(" - ") : parts[n - 1] ?? c).toUpperCase();
};
const titrePage = (p: PlanIA["pages"][number]) => (p.type === "avant" ? "Avant travaux" : p.type === "apres" ? "Après travaux" : p.titre || "Sans déformation");

function sourcesDe(entrees: EntreeDossier[], devis: string | null, version = 1): SourceBat[] {
  const f = entrees.filter((e) => !e.est_dossier).map((e) => e.chemin);
  const nom = (c: string) => c.split("/").pop() ?? c;
  const liste = (xs: string[]) => xs.slice(0, 3).map(nom).join(" · ") + (xs.length > 3 ? ` … (+${xs.length - 3})` : "");
  const maquettes = f.filter((c) => /\.ai$/i.test(c) && !/FAB/i.test(c));
  const avant = f.filter((c) => /(avant|existant)/i.test(nom(c)) && /\.(jpe?g|png|psd|pdf)$/i.test(c));
  const apres = f.filter((c) => /(simu|apr[eè]s|projection)/i.test(nom(c)) && /\.(jpe?g|png|psd)$/i.test(c));
  const vt = f.filter((c) => /(^|\/)VT\//i.test(c) || /(^|[^a-z])(VT|visite.?technique)([^a-z]|$)/i.test(nom(c)));
  const vtHorsDossier = vt.filter((c) => !/(^|\/)VT\//i.test(c));
  // pièces jointes à la demande du client (copiées dans « RETOUR CLIENT Vn ») ou retours déjà rangés pour cette version
  const pieces = version > 1 ? f.filter((c) => new RegExp(`^RETOUR CLIENT V${version}/`, "i").test(c)) : [];
  const client = f.filter((c) => /(^|\/)FP\//i.test(c) || /(client|franchis|charte)/i.test(c));
  const devisDossier = f.filter((c) => /(^|\/)(PR|CO)\d{4}-\d{3,6}.*\.pdf$/i.test(c) || /devis/i.test(nom(c)));
  return [
    { cle: "maquette", nom: "Maquette", etat: maquettes.length ? "trouve" : "absent", detail: maquettes.length ? liste(maquettes) : "Aucun .ai trouvé" },
    { cle: "avant", nom: "Photo avant travaux", etat: avant.length ? "trouve" : "absent", detail: avant.length ? liste(avant) : "À chercher par l'IA (photos de VT ?)" },
    { cle: "apres", nom: "Mise en situation", etat: apres.length ? "trouve" : "absent", detail: apres.length ? liste(apres) : "Aucune simulation trouvée" },
    { cle: "devis", nom: "Devis", etat: devis || devisDossier.length ? "trouve" : "absent", detail: devis ? `${devis} · récupéré dans Dolibarr` : devisDossier.length ? liste(devisDossier) : "Introuvable (ni Dolibarr ni dossier)" },
    { cle: "vt", nom: "Visite technique", etat: vt.length ? "trouve" : "absent", detail: vtHorsDossier.length ? liste(vtHorsDossier) : vt.length ? `${vt.length} fichier(s) dans VT` : "Pas encore faite : dimensions provisoires" },
    { cle: "client", nom: "Fichiers client / franchiseur", etat: client.length ? "trouve" : "absent", detail: client.length ? liste(client) : "Aucun" },
    ...(pieces.length ? [{ cle: "pieces", nom: `Nouvelles pièces de la V${version}`, etat: "trouve" as const, detail: liste(pieces) }] : []),
    { cle: "notes", nom: "Notes FreshProcess", etat: version > 1 ? "trouve" : "a_completer", detail: version > 1 ? "Celles de la version précédente (tu peux en ajouter)" : "À coller, ou « Aucune note FP »" },
  ];
}


/** Travail que BATizy fait en arrière-plan (un seul à la fois : une IA et un InDesign par poste) */
interface Travail { id: string; nom: string; phase: "lecture" | "plan" | "generation" | "apprendre"; libelle: string }

export default function BATizy({ actif = true }: { actif?: boolean }) {
  const profil = useAuthStore((s) => s.profile);
  const prenom = (profil?.full_name ?? "").split(" ")[0] || "toi";
  const estAdmin = useHasPermission("manage:users");
  const { theme, variables, basculer } = useThemeBatizy();
  const [ecran, setEcran] = useState<Ecran>("accueil");
  const [enCours, setEnCours] = useState<LigneBat[]>([]);
  const [voirArchives, setVoirArchives] = useState(false);
  const [mesDossiers, setMesDossiers] = useState<MonDossier[]>([]);
  // dossier AFFICHÉ (peut être différent de celui sur lequel BATizy travaille)
  const [ligne, setLigne] = useState<LigneBat | null>(null);
  const [versions, setVersions] = useState<VersionBat[]>([]);
  const [sources, setSources] = useState<SourceBat[]>([]);
  // nouvelle version : ce qu'on sait déjà de la précédente (commercial, notes FP) — rien n'est redemandé
  const [precedent, setPrecedent] = useState<{ commercial: string | null; notes: string | null } | null>(null);
  const [devis, setDevis] = useState<{ contenu: string; fichier: string } | null>(null);
  const [questions, setQuestions] = useState<QuestionsIA | null>(null);
  const [plan, setPlan] = useState<PlanIA | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  // travail en arrière-plan et son suivi
  const [travail, setTravailEtat] = useState<Travail | null>(null);
  const [lignes, setLignes] = useState<LigneLecture[]>([]);
  const [etapes, setEtapes] = useState<EtapeAffichee[]>([]);
  const [journal, setJournal] = useState("");
  const [erreurTravail, setErreurTravail] = useState<{ id: string; texte: string } | null>(null);
  const [apercus, setApercus] = useState<string[]>([]);
  const [gabarit, setGabarit] = useState(() => { try { return localStorage.getItem(CLE_GABARIT) || GABARIT_DEFAUT; } catch { return GABARIT_DEFAUT; } });

  const travailRef = useRef<Travail | null>(null);
  const setTravail = (t: Travail | null) => { travailRef.current = t; setTravailEtat(t); };
  const ecranRef = useRef(ecran); ecranRef.current = ecran;
  const ligneRef = useRef(ligne); ligneRef.current = ligne;
  const actifRef = useRef(actif); actifRef.current = actif;
  // historiques des conversations par BAT (en mémoire) et identifiants des outils finaux à qui répondre
  const convs = useRef<Record<string, { messages: MessageApi[]; idQuestions?: string; idPlan?: string }>>({});
  const debutGeneration = useRef(0);
  const chrono = useRef<LigneLecture[]>([]);

  /** le graphiste regarde-t-il ce BAT en ce moment ? Sinon on le prévient par une notification */
  const regarde = (id: string) => actifRef.current && ligneRef.current?.id === id && !["accueil", "admin", "regles"].includes(ecranRef.current);

  const etape = (texte: string, nouveau = false) => {
    const l = { texte, debut: Date.now() };
    chrono.current = nouveau ? [l] : [...chrono.current, l];
    setLignes(chrono.current);
  };
  const garderChrono = async (id: string, phase: string) => {
    const fin = Date.now();
    const taches = chrono.current.map((l, k) => ({ tache: l.texte, s: Math.round(((chrono.current[k + 1]?.debut ?? fin) - l.debut) / 100) / 10 }));
    const { data } = await supabase.from("batizy_bat").select("conversation").eq("id", id).single();
    await supabase.from("batizy_bat").update({ conversation: { ...((data?.conversation as object) ?? {}), [phase]: taches } }).eq("id", id);
  };

  const chargerEnCours = useCallback(async () => {
    const { data } = await supabase.from("batizy_bat").select("*").order("updated_at", { ascending: false }).limit(200);
    const derniers = new Map<string, LigneBat>();
    for (const l of (data ?? []) as LigneBat[]) if (!derniers.has(l.dossier_chemin)) derniers.set(l.dossier_chemin, l);
    setEnCours([...derniers.values()]);
  }, []);
  useEffect(() => { if (ecran === "accueil" && actif) void chargerEnCours(); }, [ecran, actif, chargerEnCours, travail]);

  // mes dossiers GraphiDesk en cours : chemin mémorisé (partagé avec VérifIzy), sinon cherché sur le serveur
  useEffect(() => {
    if (ecran !== "accueil" || !actif || !profil?.id) return;
    let annule = false;
    (async () => {
      const { data } = await supabase.from("dossiers").select("id, nom, statut")
        .eq("graphiste_id", profil.id).eq("is_archived", false).order("updated_at", { ascending: false }).limit(200);
      const memo = lireLocal<Record<string, string>>(CLE_CHEMINS, {});
      const liste: MonDossier[] = (data ?? []).map((d, k) => ({ id: d.id, nom: d.nom, statut: d.statut, chemin: memo[d.id] ?? null, recherche: !memo[d.id] && k < 9 }));
      if (annule) return;
      setMesDossiers(liste);
      for (const d of liste.filter((x) => x.recherche)) {
        let c: { chemin: string }[] = [];
        try { c = await invoke<{ chemin: string }[]>("verif_chercher_dossier", { racine: racineServeur(), nom: d.nom }); } catch { /* racine absente */ }
        if (annule) return;
        setMesDossiers((l) => l.map((x) => (x.id === d.id ? { ...x, chemin: c[0]?.chemin ?? null, recherche: false } : x)));
      }
    })();
    return () => { annule = true; };
  }, [ecran, actif, profil?.id]);
  useEffect(() => { try { localStorage.setItem(CLE_GABARIT, gabarit); } catch { /* sans stockage */ } }, [gabarit]);
  // vignettes : aperçus JPEG exportés par InDesign à la fin de la mise en page
  useEffect(() => {
    if (ecran !== "resultat" || !ligne?.id) return;
    let annule = false;
    invoke<string[]>("batizy_apercus", { id: ligne.id }).then((a) => { if (!annule) setApercus(a); }).catch(() => setApercus([]));
    return () => { annule = true; };
  }, [ecran, ligne?.id, ligne?.etat]);

  const parcourir = async (titre?: string): Promise<string | null> => {
    const choix = await choisirDossier({ directory: true, defaultPath: racineServeur(), title: titre ? `Dossier serveur de « ${titre} »` : "Dossier du BAT" });
    return !choix || Array.isArray(choix) ? null : choix;
  };
  const maj = async (id: string, champs: Record<string, unknown>) => {
    await supabase.from("batizy_bat").update({ ...champs, updated_at: new Date().toISOString() }).eq("id", id);
  };
  const relire = async (id: string): Promise<LigneBat | null> => {
    const { data } = await supabase.from("batizy_bat").select("*").eq("id", id).single();
    return (data as LigneBat) ?? null;
  };
  const chargerVersions = async (chemin: string) => {
    const { data } = await supabase.from("batizy_bat").select("*").eq("dossier_chemin", chemin).order("version");
    setVersions(((data ?? []) as LigneBat[]).map(versionDe));
  };
  const occupeAilleurs = (id: string) => {
    const t = travailRef.current;
    if (t && t.id !== id) { toast.error(`BATizy travaille déjà sur « ${t.nom} » : attends qu'il ait fini.`); return true; }
    return false;
  };
  const etapesDe = (p: PlanIA): EtapeAffichee[] => [{ nom: "Gabarit et page 1", etat: "attente" }, ...p.pages.map((x) => ({ nom: titrePage(x), etat: "attente" as const })), { nom: "Finition et enregistrement", etat: "attente" }];

  /* ------------------------------------------------ ouvrir un dossier */
  const preparer = async (l: LigneBat) => {
    setLigne(l); setErreur(null); setQuestions(l.questions); setPlan(null);
    setSources([]); setDevis(null); setEcran("preparation"); setPrecedent(null);
    if (l.version > 1) {
      const { data: pr } = await supabase.from("batizy_bat").select("plan, questions, notes_fp").eq("dossier_chemin", l.dossier_chemin)
        .eq("version", l.version - 1).order("created_at", { ascending: false }).limit(1);
      const x = pr?.[0] as { plan: PlanIA | null; questions: QuestionsIA | null; notes_fp: string | null } | undefined;
      if (x) setPrecedent({ commercial: x.plan?.commercial_prenom ?? x.questions?.commercial ?? null, notes: x.notes_fp && x.notes_fp !== "(aucune note FP)" ? x.notes_fp : null });
    }
    try {
      const entrees = await listerDossier(l.dossier_chemin);
      const ref = l.reference ?? referenceCO(entrees, l.dossier_chemin);
      const d = ref ? await devisDolibarr(ref) : null;
      if (ligneRef.current?.id !== l.id) return;
      setDevis(d);
      setSources(sourcesDe(entrees, d?.fichier ?? null, l.version));
      if (ref && !l.reference) { await maj(l.id, { reference: ref }); setLigne({ ...l, reference: ref }); }
    } catch (e) {
      setErreur(`Dossier illisible : ${(e as Error).message}`);
    }
    await chargerVersions(l.dossier_chemin);
  };

  const ouvrir = async (l0: LigneBat) => {
    const l = (await relire(l0.id)) ?? l0;
    setErreur(null); setLigne(l); setQuestions(l.questions); setPlan(l.plan);
    await chargerVersions(l.dossier_chemin);
    const t = travailRef.current;
    if (t?.id === l.id) { setEcran(t.phase === "generation" ? "generation" : "lecture"); return; }
    if (erreurTravail?.id === l.id) {
      setErreur(erreurTravail.texte);
      if (l.plan && l.etat === "en_preparation") { setEtapes(etapesDe(l.plan)); setJournal(""); setEcran("generation"); }
      else setEcran("lecture");
      return;
    }
    if (l.etat === "en_preparation" && l.plan) {
      // plan fait mais mise en page pas terminée (arrêt, redémarrage) : on la relance, sans rappeler l'IA
      setEtapes(etapesDe(l.plan)); setJournal("");
      setErreur("La mise en page de ce BAT ne s'est pas terminée. Le plan est prêt : tu peux la relancer.");
      setEcran("generation");
      return;
    }
    if (l.etat === "en_preparation" && l.questions) { setEcran("questions"); return; }
    if (l.etat === "en_preparation" || !l.plan) return preparer(l);
    setEcran("resultat");
  };

  const nouveauDossier = async (chemin: string, nom?: string) => {
    const propre = chemin.trim().replace(/[\\/]+$/, "");
    const { data: existants } = await supabase.from("batizy_bat").select("*").eq("dossier_chemin", propre).order("version", { ascending: false }).limit(1);
    if (existants?.length) {
      const l = existants[0] as LigneBat;
      if ((l as unknown as { archive?: boolean }).archive) await maj(l.id, { archive: false });
      return ouvrir(l);
    }
    const { data, error } = await supabase.from("batizy_bat").insert({ dossier_chemin: propre, dossier_nom: (nom ?? nomDepuisChemin(propre)).toUpperCase(), version: 1 }).select("*").single();
    if (error || !data) { toast.error(`Création impossible : ${error?.message}`); return; }
    await preparer(data as LigneBat);
  };
  const ouvrirMonDossier = async (d: MonDossier) => {
    let trouve: string | null = null;
    if (!d.chemin) {
      try { trouve = (await invoke<{ chemin: string }[]>("verif_chercher_dossier", { racine: racineServeur(), nom: d.nom }))[0]?.chemin ?? null; } catch { /* racine absente */ }
    }
    const chemin = d.chemin ?? trouve ?? (await parcourir(d.nom));
    if (!chemin) return;
    memoriserChemin(d.id, chemin);
    await nouveauDossier(chemin, d.nom);
  };

  /* ------------------------------------------------ fin d'un travail : on montre, ou on prévient */
  const finTravail = (l: LigneBat, ecranSuivant: Ecran, message: string, apres?: () => void) => {
    setTravail(null);
    if (regarde(l.id)) { apres?.(); setEcran(ecranSuivant); }
    else toast.success(message, { duration: 15000 });
    void chargerEnCours();
  };
  const echecTravail = (l: LigneBat, e: unknown) => {
    const texte = (e as Error)?.message ?? String(e);
    setTravail(null);
    setErreurTravail({ id: l.id, texte });
    if (regarde(l.id)) setErreur(texte);
    else toast.error(`BATizy, « ${l.dossier_nom} » : ${texte}`, { duration: 15000 });
  };

  /* ------------------------------------------------ lecture → questions */
  const lire = async (notes: string | null, sansVT: boolean) => {
    const l = ligne;
    if (!l || occupeAilleurs(l.id)) return;
    setTravail({ id: l.id, nom: l.dossier_nom, phase: "lecture", libelle: "Lecture du dossier…" });
    setErreurTravail(null); setErreur(null);
    setEcran("lecture"); etape("Je prépare le dossier pour l'IA", true);
    try {
      await maj(l.id, { notes_fp: notes ?? "(aucune note FP)" });
      let planPrecedent: PlanIA | null = null;
      if (l.version > 1) {
        const { data } = await supabase.from("batizy_bat").select("plan").eq("dossier_chemin", l.dossier_chemin).eq("version", l.version - 1).single();
        planPrecedent = (data?.plan as PlanIA) ?? null;
      }
      const m0 = await premierMessage({ dossier: l.dossier_chemin, notesFP: notes, devis, demandeClient: l.demande_client ?? undefined, planPrecedent, sansVT });
      const r = await boucle({ batId: l.id, action: "lecture", dossier: l.dossier_chemin, messages: [m0], suivi: (t) => etape(t) });
      void garderChrono(l.id, "lecture");
      if (!r.final) throw new Error("L'IA n'a pas posé ses questions (réponse incomplète). Relance.");
      convs.current[l.id] = { messages: r.messages, idQuestions: r.final.id };
      const q = r.final.entree as unknown as QuestionsIA;
      await maj(l.id, { questions: q, franchise: q.franchise ?? null });
      finTravail(l, "questions", `BATizy a ses questions pour « ${l.dossier_nom} »`, () => {
        setQuestions(q); setLigne({ ...l, franchise: q.franchise ?? null, questions: q });
      });
    } catch (e) {
      echecTravail(l, e);
    }
  };

  /* ------------------------------------------------ questions → plan → mise en page */
  const lancerGeneration = async (p: PlanIA, l: LigneBat) => {
    if (occupeAilleurs(l.id)) return;
    const apercu = await invoke<string>("batizy_dossier_apercu", { id: l.id }).catch(() => "");
    const { js, nbPages } = versDonnees(await resserrerZones(p, l.dossier_chemin), l.dossier_chemin, gabarit, apercu);
    // fichiers que ce BAT remplace : rangés dans « ANCIEN BAT » à la fin (jamais écrasés)
    //  - corrections AVANT envoi : même version (V1 reste V1 pour le client), l'ancien fichier de cette version
    //  - nouvelle version : le BAT de la version précédente
    const anciens: string[] = [];
    if (l.fichier) anciens.push(l.fichier);
    else if (l.version > 1) {
      const { data: prec } = await supabase.from("batizy_bat").select("fichier").eq("dossier_chemin", l.dossier_chemin)
        .eq("version", l.version - 1).order("created_at", { ascending: false }).limit(1);
      if (prec?.[0]?.fichier) anciens.push(prec[0].fichier);
    }
    const voulu = await nomFichierBat(l.dossier_chemin, p, l.version);
    const fichier = anciens.some((a) => a.toLowerCase() === voulu.toLowerCase()) ? voulu : await invoke<string>("batizy_nom_libre", { chemin: voulu });
    setTravail({ id: l.id, nom: l.dossier_nom, phase: "generation", libelle: "Mise en page dans InDesign…" });
    setErreurTravail(null); setErreur(null);
    setEtapes(etapesDe(p).map((e, k) => (k === 0 ? { ...e, etat: "en_cours" } : e))); setJournal("");
    if (regarde(l.id)) setEcran("generation");
    debutGeneration.current = Date.now();
    await maj(l.id, { plan: p, fichier });
    if (ligneRef.current?.id === l.id) { setLigne({ ...l, plan: p, fichier }); setPlan(p); }
    try {
      await invoke("batizy_generer", { donnees: js, sortie: fichier, nbPages, anciens });
    } catch (e) {
      echecTravail(l, e);
    }
  };

  const generer = async (choix: Record<string, number>, precision: string, libres: Record<string, string>, alertes: Record<string, string>) => {
    const l = ligne;
    if (!l || !questions || occupeAilleurs(l.id)) return;
    setTravail({ id: l.id, nom: l.dossier_nom, phase: "plan", libelle: "Préparation du plan…" });
    setErreurTravail(null); setErreur(null);
    setEcran("lecture"); etape("Je prends tes réponses et je prépare le plan du BAT", true);
    try {
      await maj(l.id, { reponses: { choix, precision, libres, alertes } });
      const c = convs.current[l.id];
      let msgs: MessageApi[];
      if (c?.idQuestions) {
        msgs = [...c.messages, reponsesEnMessage(c.idQuestions, questions, choix, precision, libres, alertes)];
      } else {
        // conversation perdue (application redémarrée) : on repart du dossier avec les questions et les réponses
        const m0 = await premierMessage({ dossier: l.dossier_chemin, notesFP: null, devis, demandeClient: l.demande_client ?? undefined });
        const rep = reponsesEnMessage("x", questions, choix, precision, libres, alertes).content[0] as { content: { text: string }[] };
        m0.content.push({ type: "text", text: `Tu as déjà lu ce dossier et posé ces questions : ${JSON.stringify(questions.questions.map((q) => q.titre))}.\n${rep.content[0].text}` });
        msgs = [m0];
      }
      const r = await boucle({ batId: l.id, action: "plan", dossier: l.dossier_chemin, messages: msgs, suivi: (t) => etape(t) });
      void garderChrono(l.id, "plan");
      if (!r.final) throw new Error("L'IA n'a pas rendu de plan. Relance.");
      convs.current[l.id] = { messages: r.messages, idQuestions: c?.idQuestions, idPlan: r.final.id };
      const p = r.final.entree as unknown as PlanIA;
      setTravail(null);
      await lancerGeneration(p, l);
    } catch (e) {
      echecTravail(l, e);
    }
  };

  /* ------------------------------------------------ suivi de la mise en page (compte rendu du superviseur) */
  useEffect(() => {
    if (travail?.phase !== "generation") return;
    const id = travail.id;
    const t = setInterval(async () => {
      try {
        const s = await invoke<{ compte_rendu: string; journal: string; fini: boolean; code: number | null }>("batizy_suivi");
        setJournal(s.journal);
        const cr = s.compte_rendu;
        setEtapes((es) => {
          const n = es.map((e) => ({ ...e }));
          const ok = (k: number) => { if (n[k] && n[k].etat !== "degrade") n[k].etat = "ok"; };
          if (/creer 1 : OK/.test(cr)) ok(0);
          for (const m of cr.matchAll(/page (\d+) : OK/g)) ok(Number(m[1]));
          for (const m of cr.matchAll(/page (\d+) : 2e plantage/g)) { const k = Number(m[1]); if (n[k]) { n[k].etat = "degrade"; n[k].info = "InDesign a planté deux fois sur cette page : le visuel est à placer à la main."; } }
          if (/finir 1 : OK/.test(cr)) ok(n.length - 1);
          const k = n.findIndex((e) => e.etat === "attente" || e.etat === "en_cours" || e.etat === "relance");
          if (k >= 0) {
            const relancee = new RegExp(`(${k === 0 ? "creer 1" : k === n.length - 1 ? "finir 1" : `page ${k}`}) : InDesign a plant`).test(cr);
            n[k].etat = relancee ? "relance" : "en_cours";
            if (relancee) n[k].info = "InDesign a planté sur cette étape : je l'ai relancé tout seul et je la refais. Rien n'est perdu.";
          }
          return n;
        });
        if (!s.fini) return;
        clearInterval(t);
        const l = await relire(id);
        if (!l) { setTravail(null); return; }
        // tolérant à l'encodage (« TERMINÉ » / « ARRÊT » illisibles si la console n'est pas en UTF-8)
        if (/TERMIN.{1,3} :/.test(cr)) {
          const relances = (cr.match(/relance d'InDesign/g) ?? []).length;
          // nom final (un ancien BAT resté ouvert peut l'avoir fait passer en « _2 »)
          const fichierFinal = cr.match(/TERMIN.{1,3} : (.+?\.indd)/)?.[1] ?? l.fichier;
          await maj(id, { etat: "genere", relances, fichier: fichierFinal, duree_generation_s: Math.round((Date.now() - debutGeneration.current) / 1000) });
          finTravail(l, "resultat", `Le BAT de « ${l.dossier_nom} » est prêt`, () => {
            setLigne({ ...l, etat: "genere", relances, fichier: fichierFinal }); void chargerVersions(l.dossier_chemin);
          });
        } else {
          const arret = cr.split("\n").filter((x) => /ARR.{1,3}T|ERREUR/.test(x)).pop();
          echecTravail(l, new Error(arret ? arret.replace(/^\d\d:\d\d:\d\d /, "") : `La mise en page s'est arrêtée (code ${s.code ?? "?"}).`));
        }
      } catch { /* suivi momentanément indisponible : on réessaie */ }
    }, 1500);
    return () => clearInterval(t);
  }, [travail?.phase, travail?.id]);

  /* ------------------------------------------------ résultat */
  const valider = async (mode: "tel_quel" | "modifie") => {
    const l = ligne;
    if (!l) return;
    if (mode === "tel_quel") {
      await maj(l.id, { etat: "valide_tel_quel" });
      setLigne({ ...l, etat: "valide_tel_quel" });
      toast.success(`BAT de « ${l.dossier_nom} » validé tel quel`);
      await chargerVersions(l.dossier_chemin);
      return;
    }
    if (occupeAilleurs(l.id)) return;
    // apprentissage : l'IA compare son plan au BAT final du graphiste (PDF du dossier) et propose des règles
    setTravail({ id: l.id, nom: l.dossier_nom, phase: "apprendre", libelle: "Apprentissage de tes retouches…" });
    setEcran("lecture"); etape("Je relis ton BAT final pour apprendre de tes retouches", true); setErreur(null);
    try {
      const m0: MessageApi = { role: "user", content: [{ type: "text", text: `Dossier : ${l.dossier_chemin}\nLe plan que tu avais produit :\n${JSON.stringify(l.plan)}\nLe graphiste a validé le BAT après l'avoir RETOUCHÉ à la main. Trouve dans le dossier le PDF du BAT final (le plus récent), compare-le à ton plan, puis propose les règles avec proposer_regles.` }] };
      const r = await boucle({ batId: l.id, action: "apprendre", dossier: l.dossier_chemin, messages: [m0], suivi: (t) => etape(t) });
      const regles = ((r.final?.entree?.regles ?? []) as { niveau: string; franchise?: string; texte: string }[]);
      if (regles.length) {
        await supabase.from("batizy_regles").insert(regles.map((x) => ({ niveau: x.niveau, franchise: x.franchise ?? null, texte: x.texte, origine: `Appris sur ${l.dossier_nom} V${l.version}`, statut: "proposee" })));
      }
      await maj(l.id, { etat: "valide_modifie" });
      finTravail(l, "resultat", `BATizy a appris de tes retouches sur « ${l.dossier_nom} » (${regles.length} règle(s) à valider)`, () => { void chargerVersions(l.dossier_chemin); });
    } catch (e) {
      echecTravail(l, e);
    }
  };

  const demanderModifs = async (texte: string) => {
    const l = ligne;
    if (!l || !l.plan || occupeAilleurs(l.id)) return;
    setTravail({ id: l.id, nom: l.dossier_nom, phase: "plan", libelle: "Correction du plan…" });
    setEcran("lecture"); etape("Je prends en compte tes modifications", true); setErreur(null);
    try {
      await maj(l.id, { etat: "modifs_demandees" });
      const c = convs.current[l.id];
      const msgs: MessageApi[] = c?.idPlan
        ? [...c.messages, { role: "user", content: [{ type: "tool_result", tool_use_id: c.idPlan, content: [{ type: "text", text: `Le graphiste demande des modifications : ${texte}\nRends le plan corrigé avec rendre_plan.` }] }] }]
        : [{ role: "user", content: [{ type: "text", text: `Dossier : ${l.dossier_chemin}\nPlan actuel du BAT :\n${JSON.stringify(l.plan)}\nLe graphiste demande des modifications : ${texte}\nRends le plan corrigé avec rendre_plan (relis le dossier seulement si nécessaire).` }] }];
      const r = await boucle({ batId: l.id, action: "plan", dossier: l.dossier_chemin, messages: msgs, suivi: (t) => etape(t) });
      if (!r.final) throw new Error("L'IA n'a pas rendu de plan corrigé.");
      convs.current[l.id] = { ...c, messages: r.messages, idPlan: r.final.id };
      setTravail(null);
      await lancerGeneration(r.final.entree as unknown as PlanIA, l);
    } catch (e) {
      echecTravail(l, e);
    }
  };

  const versionSuivante = async (demande: string, base?: LigneBat, pieces: string[] = []) => {
    const l = base ?? ligne;
    if (!l) return;
    if (pieces.length) {
      // nouvelles pièces : copiées dans le dossier client (« RETOUR CLIENT Vn ») si elles n'y sont pas, pour que l'IA puisse les lire
      try {
        const rel = await invoke<string[]>("batizy_joindre", { dossier: l.dossier_chemin, version: l.version + 1, chemins: pieces });
        demande += `\n\nNouvelles pièces fournies avec cette demande (à lire en priorité) :\n${rel.map((r) => `- ${r}`).join("\n")}`;
      } catch (e) { toast.error(`Pièces non jointes : ${String(e)}`); return; }
    }
    const { data, error } = await supabase.from("batizy_bat").insert({
      dossier_chemin: l.dossier_chemin, dossier_nom: l.dossier_nom, reference: l.reference, franchise: l.franchise,
      version: l.version + 1, demande_client: demande,
    }).select("*").single();
    if (error || !data) { toast.error(`Nouvelle version impossible : ${error?.message}`); return; }
    await preparer(data as LigneBat);
  };

  /* ------------------------------------------------ archiver / supprimer (jamais les fichiers du serveur) */
  const archiver = async (chemin: string, valeur: boolean, lie?: MonDossier, statut?: string) => {
    await supabase.from("batizy_bat").update({ archive: valeur }).eq("dossier_chemin", chemin);
    if (lie && statut) {
      // même mise à jour que dans « Mes dossiers » (historique : updated_by)
      const { error } = await supabase.from("dossiers").update({ statut, updated_by: profil?.id }).eq("id", lie.id);
      if (error) toast.error(`BAT archivé, mais statut du dossier non changé : ${error.message}`);
      else {
        setMesDossiers((l) => l.map((x) => (x.id === lie.id ? { ...x, statut } : x)));
        toast.success(`BAT archivé · « ${lie.nom} » passé en « ${statut} »`);
      }
    } else if (valeur) toast.success("BAT archivé");
    void chargerEnCours();
  };
  const supprimer = async (chemin: string, id: string) => {
    if (travailRef.current?.id === id) { toast.error("BATizy travaille sur ce BAT : attends qu'il ait fini."); return; }
    const { error } = await supabase.from("batizy_bat").delete().eq("dossier_chemin", chemin);
    if (error) toast.error(`Suppression impossible : ${error.message}`);
    else { delete convs.current[id]; if (erreurTravail?.id === id) setErreurTravail(null); toast.success("BAT supprimé de BATizy (les fichiers du dossier ne sont pas touchés)"); }
    void chargerEnCours();
  };

  /* ------------------------------------------------ affichage */
  const dossierAffiche = (l: LigneBat | null, avecDetail = true): DossierBat => ({
    id: l?.id ?? "", nom: l?.dossier_nom ?? "", reference: l?.reference ?? "—", chemin: l?.dossier_chemin ?? "",
    commercial: (avecDetail ? plan : l?.plan)?.commercial_prenom ?? (avecDetail ? questions : l?.questions)?.commercial ?? (avecDetail ? precedent?.commercial : null) ?? "—", avantVT: !!(avecDetail ? questions : l?.questions)?.avant_vt, sources: avecDetail ? sources : [],
    questions: ((avecDetail ? questions : null)?.questions ?? []).map((q) => ({ id: q.id, titre: q.titre, resume: q.resume, contexte: q.detail ?? q.contexte ?? "", options: q.options.map((o) => ({ libelle: o.libelle, source: o.source, effets: o.effets })), preRemplie: q.pre_remplie })),
    elements: (avecDetail ? questions : null)?.elements ?? [], alertes: (avecDetail ? questions : null)?.alertes ?? [],
    pages: ((avecDetail ? plan : l?.plan)?.pages ?? []).map((p) => ({ titre: titrePage(p), sousTitre: p.fichier.split("/").pop() ?? "" })),
    versions: avecDetail ? versions : l ? [versionDe(l)] : [],
  });
  const d = dossierAffiche(ligne);
  const indexEtape = ETAPES.findIndex((e) => e.cle.includes(ecran));
  const visibles = enCours.filter((l) => !!(l as unknown as { archive?: boolean }).archive === voirArchives);
  const enCoursAffiches = visibles.map((l) => ({ dossier: dossierAffiche(l, false), maj: l.updated_at, archive: !!(l as unknown as { archive?: boolean }).archive }));
  const ceTravail = travail && ligne && travail.id === ligne.id;

  // bêta : réservé aux admins (la page est montée par MainLayout, hors des routes protégées)
  if (!estAdmin) return <div className="p-8 text-[15px]">BATizy est en test : réservé aux administrateurs pour l'instant.</div>;

  return (
    <div className="-m-6 min-h-[calc(100%+3rem)] flex flex-col bg-[var(--vz-bg)] text-[var(--vz-text)]" style={{ ...variables, ...FIGTREE }}>
      <header className="flex flex-wrap items-center justify-between gap-4 px-10 py-3.5 border-b border-[var(--vz-border)] bg-[var(--vz-surface)] sticky -top-6 z-20">
        <button type="button" onClick={() => setEcran("accueil")} className="flex items-center gap-3" aria-label="BATizy, accueil">
          <LogoBatizy />
          <span className="flex flex-col items-start leading-tight">
            <span className="flex items-center gap-2">
              <NomBatizy />
              <span className="rounded-md border border-[var(--bz-accent-bord)] bg-[var(--bz-accent-bg)] px-1.5 py-0.5 text-[10.5px] font-bold uppercase tracking-wide text-[var(--vz-accent-hi)]">Bêta</span>
            </span>
            <span className="text-[12px] text-[var(--vz-muted)]">par Les Enseignistes</span>
          </span>
        </button>
        {ecran !== "admin" && ecran !== "regles" && (
          <ol className="m-0 p-0 list-none hidden md:flex items-center gap-1.5" aria-label="Étapes">
            {ETAPES.map((e, k) => (
              <li key={e.nom} className="flex items-center gap-1.5">
                <button type="button" disabled={k !== 0} onClick={() => setEcran("accueil")}
                  className={`flex items-center gap-2 rounded-full px-3 py-1.5 text-[13px] font-semibold ${k === indexEtape ? "bg-[var(--bz-accent-bg)] text-[var(--vz-accent-hi)] border border-[var(--bz-accent-bord)]" : k < indexEtape ? "text-[var(--vz-text)]" : "text-[var(--vz-muted)]"}`}>
                  <span className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] ${k < indexEtape ? "bg-[var(--vz-accent)] text-white" : k === indexEtape ? "bg-[var(--vz-accent-hi)] text-[var(--vz-bg)]" : "border border-[var(--vz-border)]"}`}>{k + 1}</span>
                  {e.nom}
                </button>
                {k < ETAPES.length - 1 && <span className="w-4 h-px bg-[var(--vz-border)]" />}
              </li>
            ))}
          </ol>
        )}
        <div className="flex items-center gap-2.5">
          {travail && !ceTravail && (
            <button type="button" onClick={() => { const l = enCours.find((x) => x.id === travail.id); if (l) void ouvrir(l); }}
              className="inline-flex items-center gap-2 rounded-xl border border-[var(--bz-accent-bord)] bg-[var(--bz-accent-bg)] px-3 min-h-[40px] text-[13.5px] font-semibold text-[var(--vz-accent-hi)]">
              <Loader2 className="w-4 h-4 animate-spin" /> {travail.nom} · {travail.libelle}
            </button>
          )}
          <button type="button" onClick={() => setEcran("regles")} className={BOUTON_SECONDAIRE + " min-h-[40px] text-[14px]"}>
            <BookOpen className="w-4 h-4" /> Mes règles
          </button>
          {estAdmin && (
            <button type="button" onClick={() => setEcran("admin")} className={BOUTON_SECONDAIRE + " min-h-[40px] text-[14px]"}>
              <Settings2 className="w-4 h-4" /> Admin
            </button>
          )}
          <button type="button" onClick={basculer} className={BOUTON_SECONDAIRE + " min-h-[40px] text-[14px]"} aria-label={`Passer au thème ${theme === "sombre" ? "clair" : "sombre"}`}>
            {theme === "sombre" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />} Thème {theme === "sombre" ? "clair" : "sombre"}
          </button>
        </div>
      </header>

      {ecran === "accueil" && (
        <>
          <EcranAccueilBat prenom={prenom} enCours={enCoursAffiches} onChemin={(c) => void nouveauDossier(c)}
            travail={travail ? { id: travail.id, libelle: travail.libelle } : null}
            voirArchives={voirArchives} onVoirArchives={setVoirArchives}
            onArchiver={(dz, v, lie, statut) => void archiver(dz.chemin, v, lie, statut)}
            onSupprimer={(dz) => void supprimer(dz.chemin, dz.id)}
            mesDossiers={mesDossiers} onDossier={(dz) => void ouvrirMonDossier(dz)}
            onParcourir={async () => { const c = await parcourir(); if (c) void nouveauDossier(c); }}
            onOuvrir={(dz) => { const l = enCours.find((x) => x.id === dz.id); if (l) void ouvrir(l); }}
            onProchain={(dz, demande, pieces) => { const l = enCours.find((x) => x.id === dz.id); if (l) void versionSuivante(demande, l, pieces); }} />
          <div className="w-full max-w-[1080px] mx-auto px-8 -mt-6 pb-10 text-[13px] text-[var(--vz-muted)] flex items-center gap-2 flex-wrap">
            Gabarit BAT utilisé :
            <input value={gabarit} onChange={(e) => setGabarit(e.target.value)} style={MONO}
              className="flex-1 min-w-[280px] rounded-lg border border-[var(--vz-border)] bg-[var(--vz-surface2)] px-3 py-1.5 text-[12.5px] text-[var(--vz-text)]" />
            <button type="button" className={BOUTON_SECONDAIRE + " min-h-[34px] text-[13px] px-3"}
              onClick={async () => {
                const f = await choisirDossier({ multiple: false, directory: false, title: "Gabarit BAT (InDesign)", filters: [{ name: "Gabarit InDesign", extensions: ["indd", "indt"] }] });
                if (f && !Array.isArray(f)) setGabarit(f);
              }}>
              <FolderOpen className="w-4 h-4" /> Parcourir…
            </button>
          </div>
        </>
      )}
      {ecran === "preparation" && ligne && (
        <EcranPreparationBat d={d} version={ligne.version} demande={ligne.demande_client ?? undefined} notesPrecedentes={ligne.version > 1 ? precedent?.notes ?? "" : undefined}
          onLire={(n, v) => void lire(n, v)} onRetour={() => setEcran("accueil")} />
      )}
      {ecran === "lecture" && ligne && (
        <EcranLectureBat titre={ceTravail ? "Je lis le dossier…" : "Lecture terminée"} lignes={ceTravail ? lignes : []} erreur={erreur}
          onRetour={() => { setErreur(null); setErreurTravail(null); setEcran(ligne.questions ? "questions" : "preparation"); }} />
      )}
      {ecran === "questions" && ligne && (
        <EcranQuestionsBat d={d} version={ligne.version} occupe={!!travail} onGenerer={(c, p, l, a) => void generer(c, p, l, a)} onRetour={() => setEcran("preparation")} />
      )}
      {ecran === "generation" && ligne && (
        <EcranGenerationBat version={ligne.version} etapes={etapes} journal={ceTravail ? journal : ""} erreur={erreur}
          onRetour={() => { setErreur(null); setErreurTravail(null); setEcran(ligne.questions ? "questions" : "preparation"); }}
          onRelancer={plan && !travail ? () => { setErreur(null); void lancerGeneration(plan, ligne); } : undefined} />
      )}
      {ecran === "resultat" && ligne && (
        <EcranResultatBat
          d={d} version={ligne.version} versions={versions} fichier={ligne.fichier?.split("\\").pop() ?? undefined} occupe={!!travail}
          apercus={apercus} decision={ligne.etat === "valide_tel_quel" ? "tel_quel" : ligne.etat === "valide_modifie" ? "modifie" : null}
          onOuvrir={() => { if (ligne.fichier) void invoke("batizy_ouvrir", { chemin: ligne.fichier }); }}
          onOuvrirDossier={() => void invoke("verif_ouvrir_dossier", { chemin: ligne.dossier_chemin })}
          onPdf={ligne.fichier ? (reduire?: string) => invoke<{ chemin: string; octets: number }>("batizy_pdf", { indd: ligne.fichier, reduire: reduire ?? null }) : undefined}
          onValider={(m) => void valider(m)}
          onModifs={(t) => void demanderModifs(t)}
          onVersionSuivante={(t, pj) => void versionSuivante(t, undefined, pj)}
        />
      )}
      {ecran === "admin" && estAdmin && <EspaceAdminBat onFermer={() => setEcran("accueil")} />}
      {ecran === "regles" && <EcranReglesBat onFermer={() => setEcran("accueil")} />}
    </div>
  );
}
