/**
 * DossIzy — écran « Réglages » (Jordan, 11/12/2026 : un bouton au-dessus d'Accueil / Statistiques / Thème, des réglages PROPRES
 * à DossIzy, pour ne pas encombrer l'interface) : pack d'outils, consignes communes à l'équipe, règles apprises à valider.
 * Suivront : vérification du poste, connexion Claude, VM.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { chercherDoublon, lireRubriques, rubriqueFranchise, suggerer, type Rubrique } from "@/lib/batizy/rubriques";
import { AlertTriangle, Check, CheckCircle2, Copy, Eye, EyeOff, Globe, Pencil, Plus, Download, FlaskConical, KeyRound, Monitor, Moon, Palette, Sun, LogIn, LogOut, Trash2, User, Users, UserRound, XCircle, FileText, Loader2, Package, RefreshCw, Settings, Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import { useHasPermission } from "@/hooks/useHasPermission";
import { useMajKit } from "@/hooks/useMajKit";
import { comparerVersions, lireReference, suivreReference, verifierPoste, type RelevePoste, type VersionsAdobe } from "@/lib/batizy/poste";
import { APPUI, BOUTON_PRINCIPAL, BOUTON_SECONDAIRE, CARTE, SORA } from "@/components/batizy/theme";
import {
  ajouterPreference, classerRegle, contenusConsignes, etatConsignes, importerConsignesDuPoste, lireOrigine, mesPreferences, mesReglesAClasser,
  propositionsEnAttente, refuserProposition, supprimerPreference, synchroniserConsignes, validerProposition, type PropositionBase,
} from "@/lib/batizy/consignes";
import { connecterEtAttendre, deconnecterCompte, enregistrerJeton, etatCompte, ouvrirCreationJeton, type EtatCompte } from "@/lib/batizy/compte";
import { enregistrerMonIdentifiant, listerMesIdentifiants, lireMonMotDePasse, supprimerMonIdentifiant, type MonIdentifiant } from "@/lib/sitesInternet";
import { ajouterCompte, fermerCompte, lireSites, listerComptes, modelesComptes, modifierCompte, ouvrirCompte, supprimerCompte, type CompteNavigateur, type ModeleNavigateur } from "@/lib/batizy/navigateur";
import { LIBELLE_STATUT, etatOutils, installerOutils, suivreInstallation, testerOutil, type EtatOutils, type Progression, type ResultatTest } from "@/lib/batizy/outils";

const CHAMP = "rounded-lg border border-[var(--vz-border)] bg-[var(--vz-surface2)] px-2.5 text-[13.5px] text-[var(--vz-text)] outline-none focus:border-[var(--vz-accent-hi)]";

function dateCourte(iso: string) {
  return new Date(iso).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

export function Proposition({ p, rubriques, onFait }: { p: PropositionBase; rubriques: Rubrique[]; onFait: () => void }) {
  const origine = lireOrigine(p.origine);
  const [texte, setTexte] = useState(p.texte);
  // Rubriques en clair (Jordan, 15/12/2026) : la plus proche du texte est présélectionnée ; c'est Jordan qui choisit.
  const franchise = useMemo(() => rubriqueFranchise(rubriques, p.franchise), [rubriques, p.franchise]);
  const toutes = useMemo(() => (franchise?.nouvelle ? [...rubriques, franchise] : rubriques), [rubriques, franchise]);
  const [valeur, setValeur] = useState(() => suggerer(rubriques, p.texte, franchise, origine.fichier)?.valeur ?? "");
  const choisie = toutes.find((r) => r.valeur === valeur);
  const doublon = useMemo(() => chercherDoublon(rubriques, texte), [rubriques, texte]);
  const groupes = useMemo(() => [...new Set(toutes.map((r) => r.groupe))], [toutes]);
  const [occupe, setOccupe] = useState<"valider" | "refuser" | null>(null);
  const agir = async (quoi: "valider" | "refuser") => {
    setOccupe(quoi);
    try {
      if (quoi === "valider") {
        if (!choisie) throw new Error("Choisis une rubrique");
        await validerProposition(p.id, choisie.chemin, texte, choisie.titre);
        toast.success(`Règle rangée dans « ${choisie.libelle.replace(/^Nouvelle rubrique : /, "")} » pour toute l'équipe`);
      } else { await refuserProposition(p.id); toast.success("Règle refusée"); }
      onFait();
    } catch (e) { toast.error(String(e instanceof Error ? e.message : e)); setOccupe(null); }
  };
  return (
    <li className="flex flex-col gap-2 rounded-xl border border-[var(--vz-border)] bg-[var(--vz-surface)] p-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-[var(--vz-muted)]">
        <span>Proposée le {dateCourte(p.created_at)}</span>
        {origine.dossier && <span>· dossier {origine.dossier}</span>}
        {p.franchise && <span className="rounded-md bg-[var(--vz-surface2)] px-1.5 py-0.5">Franchise {p.franchise}</span>}
      </div>
      <textarea className={`${CHAMP} min-h-[72px] py-2 leading-snug`} value={texte} onChange={(e) => setTexte(e.target.value)}
        aria-label="Texte de la règle (modifiable avant validation)" />
      {doublon && (
        <div className="flex gap-2 rounded-lg border border-[var(--vz-ale)] bg-[var(--vz-ale-bg)] px-2.5 py-2 text-[12.5px]">
          <AlertTriangle className="mt-0.5 w-4 h-4 shrink-0 text-[var(--vz-ale)]" />
          <div className="flex flex-col gap-0.5">
            <span className="font-semibold text-[var(--vz-ale)]">Une règle proche existe déjà dans « {doublon.rubrique} »</span>
            <span className="text-[var(--vz-text)]">« {doublon.extrait} »</span>
            <span className="text-[var(--vz-muted)]">Si c'est la même, refuse celle-ci ; sinon complète le texte avant de valider.</span>
          </div>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex min-w-0 flex-1 items-center gap-2 text-[12.5px] text-[var(--vz-muted)]">
          Ranger dans la rubrique
          <select className={`${CHAMP} h-8 min-w-0 max-w-[560px] flex-1`} value={valeur} onChange={(e) => setValeur(e.target.value)}>
            {!choisie && <option value="">Choisir une rubrique…</option>}
            {groupes.map((g) => (
              <optgroup key={g} label={g}>
                {toutes.filter((r) => r.groupe === g).map((r) => <option key={r.valeur} value={r.valeur}>{r.libelle}</option>)}
              </optgroup>
            ))}
          </select>
        </label>
        <div className="ml-auto flex gap-2">
          <button type="button" disabled={!!occupe} onClick={() => void agir("refuser")}
            className={`${APPUI} ${BOUTON_SECONDAIRE} min-h-[34px] px-3 text-[13px]`}>
            {occupe === "refuser" ? <Loader2 className="w-4 h-4 animate-spin" /> : <X className="w-4 h-4" />} Refuser
          </button>
          <button type="button" disabled={!!occupe || !texte.trim() || !choisie} onClick={() => void agir("valider")}
            className={`${APPUI} ${BOUTON_PRINCIPAL} min-h-[34px] px-3 text-[13px]`}>
            {occupe === "valider" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />} Valider pour tous
          </button>
        </div>
      </div>
    </li>
  );
}

const TON_STATUT: Record<string, string> = {
  ok: "text-[var(--vz-ok)] bg-[var(--vz-ok-bg)]",
  absent: "text-[var(--vz-ale)] bg-[var(--vz-ale-bg)]",
  a_mettre_a_jour: "text-[var(--vz-ale)] bg-[var(--vz-ale-bg)]",
  indisponible: "text-[var(--vz-muted)] bg-[var(--vz-surface2)]",
};

/** « Pas dans le pack » quand le poste a déjà l'outil (sinon on croirait qu'il manque) */
function libelleOutil(c: { statut: keyof typeof LIBELLE_STATUT; poste: string | null; source?: string }) {
  if (c.statut === "ok" && c.source === "poste") return "À jour (déjà sur le poste)";
  if (c.statut === "ok" && c.source === "inutile") return "Pas nécessaire ici";
  return c.statut === "absent" && c.poste ? "Pas dans le pack" : LIBELLE_STATUT[c.statut];
}

/** Pack d'outils : tout ce dont l'IA a besoin pour un dossier complet, installé depuis les sites officiels */
function SectionOutils({ onMaj }: { onMaj?: () => void }) {
  const [etat, setEtat] = useState<EtatOutils | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [encours, setEncours] = useState(false);
  const [progres, setProgres] = useState<Record<string, Progression>>({});
  const [tests, setTests] = useState<Record<string, ResultatTest | "en_cours">>({});
  const tester = async (ids: string[]) => {
    for (const id of ids) {
      setTests((s) => ({ ...s, [id]: "en_cours" }));
      const r = await testerOutil(id).catch((x) => ({ id, ok: false, detail: String(x), ms: 0, image: null }) as ResultatTest);
      setTests((s) => ({ ...s, [id]: r }));
    }
  };
  const testables = (etat?.composants ?? []).filter((c) => c.statut === "ok").map((c) => c.id);
  const testEnCours = Object.values(tests).includes("en_cours");
  const charger = useCallback(() => { etatOutils().then((e) => { setEtat(e); setEncours(e.en_cours); }).catch((x) => setErreur(String(x))); }, []);
  useEffect(() => {
    charger();
    const arret = suivreInstallation((p) => {
      setProgres((s) => ({ ...s, [p.id]: p }));
      if (p.etape === "Installé" || p.etape === "Échec") { charger(); onMaj?.(); }
    });
    return () => { void arret.then((f) => f()); };
  }, [charger]);

  const aFaire = (etat?.composants ?? []).filter((c) => c.statut === "absent" || c.statut === "a_mettre_a_jour");
  const installer = async () => {
    setEncours(true); setErreur(null); setProgres({});
    try {
      const r = await installerOutils();
      toast.success(r.installes.length ? `Outils installés : ${r.installes.length}` : "Tous les outils sont déjà à jour");
    } catch (x) { setErreur(String(x instanceof Error ? x.message : x)); }
    setEncours(false);
    charger();
    onMaj?.();
  };

  return (
    <section className={`${CARTE} flex flex-col gap-3 p-4`}>
      <div className="flex items-center gap-2.5">
        <Package className="w-5 h-5 text-[var(--vz-accent-hi)]" />
        <h2 style={SORA} className="m-0 text-[16px] font-semibold">Pack d'outils</h2>
        {etat && (etat.complet
          ? <span className="flex items-center gap-1 text-[12.5px] text-[var(--vz-ok)]"><CheckCircle2 className="w-4 h-4" /> Tout est à jour</span>
          : <span className="flex items-center gap-1 text-[12.5px] text-[var(--vz-ale)]"><AlertTriangle className="w-4 h-4" /> {aFaire.length} à installer ou mettre à jour</span>)}
      </div>
      <p className="m-0 text-[13px] text-[var(--vz-muted)]">
        Ce dont l'IA a besoin pour traiter un dossier de A à Z, téléchargé depuis les sites officiels et vérifié avant d'être installé
        {etat ? <> dans <span className="font-mono text-[12px]">{etat.racine}</span></> : null}. Rien n'est touché sur le reste du poste.
      </p>
      {!etat && !erreur && <Loader2 className="w-5 h-5 animate-spin text-[var(--vz-muted)]" />}
      {etat && (
        <ul className="m-0 flex list-none flex-col divide-y divide-[var(--vz-border)] rounded-xl border border-[var(--vz-border)] p-0">
          {etat.composants.map((c) => {
            const p = progres[c.id];
            return (
              <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 text-[13.5px]">
                <span className="min-w-[180px] font-medium">{c.nom}</span>
                <span className={`rounded-md px-1.5 py-0.5 text-[11.5px] font-semibold ${TON_STATUT[c.statut]}`}>{libelleOutil(c)}</span>
                <span className="text-[12px] text-[var(--vz-muted)]">{c.statut === "ok" ? (c.source === "inutile" ? "" : `version ${c.version}`) : `≈ ${c.taille}`}</span>
                {c.poste && <span className="text-[12px] text-[var(--vz-muted)]" title={c.poste}>· celui du poste sert en attendant</span>}
                {c.statut === "ok" && !(p && p.etape !== "Installé") && (
                  <button type="button" disabled={testEnCours || encours} onClick={() => void tester([c.id])}
                    className={`${APPUI} ${BOUTON_SECONDAIRE} ml-auto min-h-[30px] px-2.5 text-[12.5px]`}>
                    {tests[c.id] === "en_cours" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FlaskConical className="w-3.5 h-3.5" />} Tester
                  </button>
                )}
                {(() => { const r = tests[c.id]; return r && r !== "en_cours" ? (
                  <div className="flex w-full flex-col gap-1.5 pl-1">
                    <span className={`flex items-start gap-1.5 text-[12.5px] ${r.ok ? "text-[var(--vz-ok)]" : "text-[var(--vz-err)]"}`}>
                      {r.ok ? <CheckCircle2 className="mt-0.5 w-3.5 h-3.5 shrink-0" /> : <XCircle className="mt-0.5 w-3.5 h-3.5 shrink-0" />}
                      <span className="whitespace-pre-wrap">{r.ok ? "Réussi" : "Échec"} ({(r.ms / 1000).toFixed(1)} s) — {r.detail}</span>
                    </span>
                    {r.image && <img src={`data:image/png;base64,${r.image}`} alt={`Rendu du test ${c.nom}`} className="max-h-[160px] w-auto self-start rounded-lg border border-[var(--vz-border)]" />}
                  </div>
                ) : null; })()}
                {p && p.etape !== "Installé" && (
                  <span className="ml-auto flex items-center gap-2 text-[12.5px] text-[var(--vz-accent-hi)]">
                    {p.etape !== "Échec" && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    {p.etape}{p.pct != null && p.etape === "Téléchargement" ? ` ${Math.round(p.pct)} %` : ""}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {erreur && <p className="m-0 whitespace-pre-wrap text-[13px] text-[var(--vz-err)]">{erreur}</p>}
      {etat && testables.length > 0 && (
        <div>
          <button type="button" disabled={testEnCours || encours} onClick={() => void tester(testables)}
            className={`${APPUI} ${BOUTON_SECONDAIRE} min-h-[36px] px-3.5 text-[13px]`}>
            {testEnCours ? <Loader2 className="w-4 h-4 animate-spin" /> : <FlaskConical className="w-4 h-4" />} Tout tester
          </button>
        </div>
      )}
      {etat && aFaire.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" disabled={encours} onClick={() => void installer()} className={`${APPUI} ${BOUTON_PRINCIPAL} min-h-[38px] px-4 text-[13.5px]`}>
            {encours ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
            {etat.composants.some((c) => c.statut === "absent") ? "Tout installer" : "Tout mettre à jour"}
          </button>
          <span className="text-[12.5px] text-[var(--vz-muted)]">La première installation peut prendre 10 à 20 minutes selon la connexion. Tu peux continuer à travailler.</span>
        </div>
      )}
    </section>
  );
}

/** Compte Claude du graphiste, sur le profil réservé à DossIzy (ses consignes à lui ne s'y mêlent pas) */
function SectionCompte({ onMaj }: { onMaj?: () => void }) {
  const [etat, setEtat] = useState<EtatCompte | null>(null);
  const [attente, setAttente] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const arret = useRef(false);
  useEffect(() => { etatCompte().then(setEtat).catch((x) => setErreur(String(x))); return () => { arret.current = true; }; }, []);
  const connecter = async () => {
    setAttente(true); setErreur(null);
    try {
      const e = await connecterEtAttendre(() => arret.current);
      setEtat(e);
      if (e.connecte) toast.success(`Compte Claude connecté${e.compte ? ` : ${e.compte}` : ""}`);
      onMaj?.();
    } catch (x) { setErreur(String(x instanceof Error ? x.message : x)); }
    setAttente(false);
  };
  const deconnecter = async () => {
    try { setEtat(await deconnecterCompte()); toast.success("Compte Claude déconnecté de DossIzy"); onMaj?.(); }
    catch (x) { setErreur(String(x instanceof Error ? x.message : x)); }
  };
  // connexion d'un an : la fenêtre officielle affiche un jeton, que le graphiste colle ici (chiffré par Windows, jamais en clair)
  const [jetonOuvert, setJetonOuvert] = useState(false);     // relais : coller le jeton à la main
  const [jeton, setJeton] = useState("");
  const [creation, setCreation] = useState(false);
  const ouvrirJeton = async () => {
    setErreur(null); setCreation(true);
    try { await ouvrirCreationJeton(); setJetonOuvert(true); }
    catch (x) { setErreur(String(x instanceof Error ? x.message : x)); }
    setCreation(false);
  };
  const garderJeton = async () => {
    setErreur(null);
    try {
      const e = await enregistrerJeton(jeton);
      setEtat(e); setJeton(""); setJetonOuvert(false); onMaj?.();
      toast.success("Connexion d'un an enregistrée");
    } catch (x) { setErreur(String(x instanceof Error ? x.message : x)); }
  };
  return (
    <section className={`${CARTE} flex flex-col gap-3 p-4`}>
      <div className="flex items-center gap-2.5">
        <UserRound className="w-5 h-5 text-[var(--vz-accent-hi)]" />
        <h2 style={SORA} className="m-0 text-[16px] font-semibold">Compte Claude</h2>
        {etat && (etat.connecte
          ? <span className="flex items-center gap-1 text-[12.5px] text-[var(--vz-ok)]"><CheckCircle2 className="w-4 h-4" /> Connecté</span>
          : <span className="flex items-center gap-1 text-[12.5px] text-[var(--vz-ale)]"><AlertTriangle className="w-4 h-4" /> Pas connecté</span>)}
      </div>
      <p className="m-0 text-[13px] text-[var(--vz-muted)]">
        L'IA de DossIzy travaille avec TON abonnement Claude, dans un profil qui lui est réservé : elle n'y voit que les consignes de l'équipe.
      </p>
      {!etat && !erreur && <Loader2 className="w-5 h-5 animate-spin text-[var(--vz-muted)]" />}
      {etat && !etat.claude_present && (
        <p className="m-0 text-[13.5px] text-[var(--vz-err)]">Claude Code n'est pas installé sur ce poste : demande à Jordan de l'installer.</p>
      )}
      {etat?.claude_present && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[13.5px]">
          {etat.connecte ? (
            <>
              <span>Compte : <strong>{etat.compte ?? "connecté"}</strong></span>
              {etat.jeton
                ? <span className="text-[var(--vz-muted)]">connexion d'un an, jusqu'au {new Date(etat.jeton.expire).toLocaleDateString("fr-FR")}</span>
                : etat.echeance && <span className="text-[var(--vz-ale)]">connexion à renouveler avant le {new Date(etat.echeance).toLocaleDateString("fr-FR")}</span>}
              {!etat.jeton && !jetonOuvert && (
                <button type="button" disabled={creation} onClick={() => void ouvrirJeton()} className={`${APPUI} ${BOUTON_PRINCIPAL} min-h-[34px] px-3 text-[13px]`}>
                  {creation ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />} Passer à une connexion d'un an
                </button>
              )}

              <button type="button" onClick={() => void deconnecter()} className={`${APPUI} ${BOUTON_SECONDAIRE} ml-auto min-h-[34px] px-3 text-[13px]`}>
                <LogOut className="w-4 h-4" /> Se déconnecter
              </button>
            </>
          ) : (
            <>
              <button type="button" disabled={attente} onClick={() => void connecter()} className={`${APPUI} ${BOUTON_PRINCIPAL} min-h-[38px] px-4 text-[13.5px]`}>
                {attente ? <Loader2 className="w-4 h-4 animate-spin" /> : <LogIn className="w-4 h-4" />} Se connecter à Claude
              </button>
              <span className="text-[12.5px] text-[var(--vz-muted)]">
                {attente ? "Termine la connexion dans la fenêtre et le navigateur qui viennent de s'ouvrir…" : "Une fenêtre de connexion Claude s'ouvre, puis la page de connexion dans ton navigateur."}
              </span>
            </>
          )}
        </div>
      )}
      {jetonOuvert && (
        <div className="flex flex-col gap-2 rounded-xl border border-[var(--vz-border)] bg-[var(--vz-surface)] p-3 text-[13px]">
          <p className="m-0">
            1. Une fenêtre noire vient de s'ouvrir, et la page de connexion Claude dans ton navigateur : connecte-toi.<br />
            2. De retour dans la fenêtre noire (elle reste ouverte), un <strong>jeton</strong> commençant par <span className="font-mono">sk-ant-oat</span> s'affiche :
            sélectionne-le en entier, copie-le (clic droit ou Ctrl+C) et colle-le ici. Il est chiffré par Windows sur ce PC, jamais écrit en clair.
            Tu peux ensuite fermer la fenêtre noire.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <input type="password" autoComplete="off" spellCheck={false} value={jeton} onChange={(e) => setJeton(e.target.value)}
              placeholder="sk-ant-oat…" aria-label="Jeton de connexion d'un an" className={`${CHAMP} h-9 min-w-[320px] flex-1 font-mono`} />
            <button type="button" disabled={!jeton.trim()} onClick={() => void garderJeton()} className={`${APPUI} ${BOUTON_PRINCIPAL} min-h-[36px] px-3 text-[13px]`}>
              <Check className="w-4 h-4" /> Enregistrer
            </button>
            <button type="button" onClick={() => { setJetonOuvert(false); setJeton(""); }} className={`${APPUI} ${BOUTON_SECONDAIRE} min-h-[36px] px-3 text-[13px]`}>Annuler</button>
          </div>
        </div>
      )}
      {erreur && <p className="m-0 whitespace-pre-wrap text-[13px] text-[var(--vz-err)]">{erreur}</p>}
    </section>
  );
}

/** Une règle apprise sur MES dossiers, à classer : pour moi, pour tout le monde, ou à ignorer */
function RegleAClasser({ p, onFait }: { p: PropositionBase; onFait: () => void }) {
  const origine = lireOrigine(p.origine);
  const [texte, setTexte] = useState(p.texte);
  const [occupe, setOccupe] = useState(false);
  const classer = async (choix: "moi" | "tous" | "ignorer") => {
    setOccupe(true);
    try {
      await classerRegle(p.id, choix, texte);
      toast.success(choix === "moi" ? "Ajoutée à tes préférences" : choix === "tous" ? "Envoyée à Jordan pour toute l'équipe" : "Règle ignorée");
      onFait();
    } catch (x) { toast.error(String(x instanceof Error ? x.message : x)); setOccupe(false); }
  };
  return (
    <li className="flex flex-col gap-2 rounded-xl border border-[var(--vz-border)] bg-[var(--vz-surface)] p-3">
      <span className="text-[12px] text-[var(--vz-muted)]">Apprise le {dateCourte(p.created_at)}{origine.dossier && ` · dossier ${origine.dossier}`}</span>
      <textarea className={`${CHAMP} min-h-[60px] py-2 leading-snug`} value={texte} onChange={(e) => setTexte(e.target.value)} aria-label="Texte de la règle" />
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" disabled={occupe} onClick={() => void classer("ignorer")} className={`${APPUI} ${BOUTON_SECONDAIRE} min-h-[34px] px-3 text-[13px]`}>
          <X className="w-4 h-4" /> Ignorer
        </button>
        <button type="button" disabled={occupe || !texte.trim()} onClick={() => void classer("moi")} className={`${APPUI} ${BOUTON_SECONDAIRE} min-h-[34px] px-3 text-[13px]`}>
          <User className="w-4 h-4" /> Juste pour moi
        </button>
        <button type="button" disabled={occupe || !texte.trim()} onClick={() => void classer("tous")} className={`${APPUI} ${BOUTON_PRINCIPAL} min-h-[34px] px-3 text-[13px]`}>
          <Users className="w-4 h-4" /> Pour tout le monde
        </button>
      </div>
    </li>
  );
}

/** Mes règles apprises à classer + mes préférences (habitudes personnelles, en complément des consignes de l'équipe) */
function SectionMesRegles({ onMaj }: { onMaj?: () => void }) {
  const [aClasser, setAClasser] = useState<PropositionBase[] | null>(null);
  const [prefs, setPrefs] = useState<PropositionBase[] | null>(null);
  const [nouvelle, setNouvelle] = useState("");
  const charger = useCallback(() => {
    onMaj?.();
    void mesReglesAClasser().then(setAClasser).catch(() => setAClasser([]));
    void mesPreferences().then(setPrefs).catch(() => setPrefs([]));
  }, [onMaj]);
  useEffect(() => { charger(); }, [charger]);
  const ajouter = async () => {
    try { await ajouterPreference(nouvelle); setNouvelle(""); toast.success("Préférence ajoutée"); charger(); }
    catch (x) { toast.error(String(x instanceof Error ? x.message : x)); }
  };
  const retirer = async (id: string) => {
    try { await supprimerPreference(id); charger(); } catch (x) { toast.error(String(x instanceof Error ? x.message : x)); }
  };
  return (
    <section className={`${CARTE} flex flex-col gap-3 p-4`}>
      <div className="flex items-center gap-2.5">
        <User className="w-5 h-5 text-[var(--vz-accent-hi)]" />
        <h2 style={SORA} className="m-0 text-[16px] font-semibold">Mes règles et préférences</h2>
        {!!aClasser?.length && <span className="rounded-full bg-[var(--vz-ale-bg)] px-2 py-0.5 text-[12px] font-semibold text-[var(--vz-ale)]">{aClasser.length} à classer</span>}
      </div>
      <p className="m-0 text-[13px] text-[var(--vz-muted)]">
        Quand tu corriges l'IA, elle applique la correction tout de suite et te la propose ici. « Juste pour moi » : elle devient une de tes
        habitudes, sur tes dossiers. « Pour tout le monde » : Jordan la valide pour toute l'équipe. Les consignes de l'équipe passent toujours en premier.
      </p>
      {!!aClasser?.length && (
        <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
          {aClasser.map((p) => <RegleAClasser key={p.id} p={p} onFait={charger} />)}
        </ul>
      )}
      <div className="flex flex-col gap-2">
        <span className="text-[12px] font-bold uppercase tracking-wide text-[var(--vz-muted)]">Mes préférences</span>
        {prefs?.length === 0 && <span className="text-[13px] text-[var(--vz-muted)]">Aucune pour l'instant.</span>}
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
          {prefs?.map((p) => (
            <li key={p.id} className="flex items-start gap-2 rounded-lg bg-[var(--vz-surface2)] px-3 py-2 text-[13.5px]">
              <span className="flex-1">{p.texte}</span>
              <button type="button" onClick={() => void retirer(p.id)} aria-label="Retirer cette préférence" className={`${APPUI} rounded p-1 text-[var(--vz-muted)] hover:text-[var(--vz-err)]`}>
                <Trash2 className="w-4 h-4" />
              </button>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-2">
          <input value={nouvelle} onChange={(e) => setNouvelle(e.target.value)} placeholder="Ajouter une habitude (ex. « toujours me proposer 2 variantes de maquette »)"
            className={`${CHAMP} h-9 min-w-[320px] flex-1`} onKeyDown={(e) => { if (e.key === "Enter" && nouvelle.trim()) void ajouter(); }} />
          <button type="button" disabled={!nouvelle.trim()} onClick={() => void ajouter()} className={`${APPUI} ${BOUTON_SECONDAIRE} min-h-[36px] px-3 text-[13px]`}>
            <Check className="w-4 h-4" /> Ajouter
          </button>
        </div>
      </div>
    </section>
  );
}

/** Navigateur DossIzy (15/12/2026) : les connexions du graphiste aux sites (fournisseurs, FreshProcess, Dolibarr). Un compte = un
 *  navigateur à part, avec ses propres connexions ; plusieurs comptes possibles chez un même fournisseur. */
// ------------------------------------------------------------------ « Mes identifiants » (Jordan, 16/12/2026)
/** Identifiants PERSONNELS (son FreshProcess, son Dolibarr…), visibles par toi seul, mot de passe chiffré : le bouton « Remplir »
 *  du navigateur de DossIzy les propose en premier. Les identifiants communs à l'équipe restent dans « Sites internet ». */
function SectionMesIdentifiants() {
  const [liste, setListe] = useState<MonIdentifiant[] | null>(null);
  const [form, setForm] = useState<{ id?: string; nom: string; url: string; identifiant: string; motDePasse: string; changerMdp: boolean } | null>(null);
  const [vus, setVus] = useState<Record<string, string>>({});
  const [occupe, setOccupe] = useState(false);
  const [aSupprimer, setASupprimer] = useState<string | null>(null);
  const charger = useCallback(async () => {
    try { setListe(await listerMesIdentifiants()); } catch (x) { toast.error(String(x instanceof Error ? x.message : x)); setListe([]); }
  }, []);
  useEffect(() => { void charger(); }, [charger]);
  const enregistrer = async () => {
    if (!form) return;
    setOccupe(true);
    try {
      await enregistrerMonIdentifiant({ id: form.id, nom: form.nom.trim(), url: form.url.trim(), identifiant: form.identifiant.trim(),
        motDePasse: !form.id || form.changerMdp ? form.motDePasse : undefined });
      toast.success("Identifiant enregistré (visible par toi seul)"); setForm(null); setVus({}); await charger();
    } catch (x) { toast.error(String(x instanceof Error ? x.message : x)); }
    setOccupe(false);
  };
  const voir = async (id: string) => {
    if (vus[id] !== undefined) { setVus((v) => { const n = { ...v }; delete n[id]; return n; }); return; }
    try { const m = await lireMonMotDePasse(id); setVus((v) => ({ ...v, [id]: m })); } catch (x) { toast.error(String(x)); }
  };
  const copier = async (id: string) => {
    try { await navigator.clipboard.writeText(vus[id] ?? (await lireMonMotDePasse(id))); toast.success("Mot de passe copié"); } catch (x) { toast.error(String(x)); }
  };
  const CH = `${CHAMP} h-9`;
  return (
    <section className={`${CARTE} flex flex-col gap-3 p-4`}>
      <div className="flex items-center gap-2.5">
        <KeyRound className="w-5 h-5 text-[var(--vz-accent-hi)]" />
        <h2 style={SORA} className="m-0 text-[16px] font-semibold">Mes identifiants</h2>
        <span className="rounded-full bg-[var(--vz-surface2)] px-2 py-0.5 text-[11.5px] text-[var(--vz-muted)]">privés</span>
      </div>
      <p className="m-0 text-[13px] leading-relaxed text-[var(--vz-muted)]">
        Tes identifiants personnels (ton FreshProcess, ton Dolibarr…) : visibles par toi seul, mot de passe chiffré. Dans le navigateur de
        DossIzy, le bouton « Remplir » les propose en premier sur le bon site ; c'est toi qui cliques ensuite sur « Se connecter ».
        Les accès communs à l'équipe restent dans « Sites internet ».
      </p>
      {liste === null ? <Loader2 className="w-4 h-4 animate-spin" /> : liste.length === 0 && !form ? (
        <p className="m-0 text-[13.5px]">Aucun identifiant personnel pour l'instant.</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {liste.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl border border-[var(--vz-border)] bg-[var(--vz-surface)] px-3 py-2">
              <div className="min-w-0 flex-1">
                <div className="text-[14px] font-semibold">{m.nom}</div>
                <div className="truncate text-[12.5px] text-[var(--vz-muted)]">{[m.url, m.identifiant].filter(Boolean).join(" · ") || "—"}</div>
              </div>
              {m.a_mot_de_passe && <code className="rounded bg-[var(--vz-surface2)] px-2 py-0.5 font-mono text-[12.5px]">{vus[m.id] ?? "••••••••"}</code>}
              {m.a_mot_de_passe && <button type="button" title={vus[m.id] !== undefined ? "Masquer" : "Afficher"} onClick={() => void voir(m.id)} className={`${APPUI} ${BOUTON_SECONDAIRE} min-h-[32px] px-2`}>{vus[m.id] !== undefined ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}</button>}
              {m.a_mot_de_passe && <button type="button" title="Copier le mot de passe" onClick={() => void copier(m.id)} className={`${APPUI} ${BOUTON_SECONDAIRE} min-h-[32px] px-2`}><Copy className="w-4 h-4" /></button>}
              <button type="button" title="Modifier" onClick={() => setForm({ id: m.id, nom: m.nom, url: m.url ?? "", identifiant: m.identifiant ?? "", motDePasse: "", changerMdp: !m.a_mot_de_passe })} className={`${APPUI} ${BOUTON_SECONDAIRE} min-h-[32px] px-2`}><Pencil className="w-4 h-4" /></button>
              {aSupprimer === m.id ? (
                <span className="flex items-center gap-1.5 text-[12.5px]">Supprimer ?
                  <button type="button" onClick={() => void supprimerMonIdentifiant(m.id).then(() => { setASupprimer(null); toast.success("Identifiant supprimé"); return charger(); }).catch((x) => toast.error(String(x)))} className={`${APPUI} ${BOUTON_SECONDAIRE} min-h-[32px] px-2 text-[var(--vz-err)]`}>Oui</button>
                  <button type="button" onClick={() => setASupprimer(null)} className={`${APPUI} ${BOUTON_SECONDAIRE} min-h-[32px] px-2`}>Non</button></span>
              ) : <button type="button" title="Supprimer" onClick={() => setASupprimer(m.id)} className={`${APPUI} ${BOUTON_SECONDAIRE} min-h-[32px] px-2`}><Trash2 className="w-4 h-4" /></button>}
            </li>
          ))}
        </ul>
      )}
      {form ? (
        <div className="grid gap-2 rounded-xl border border-[var(--vz-border)] bg-[var(--vz-surface2)] p-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-[12.5px] text-[var(--vz-muted)]">Nom<input className={CH} value={form.nom} placeholder="Mon FreshProcess" onChange={(e) => setForm({ ...form, nom: e.target.value })} /></label>
          <label className="flex flex-col gap-1 text-[12.5px] text-[var(--vz-muted)]">Adresse du site<input className={CH} value={form.url} placeholder="https://jmj-com.freshprocess.eu" onChange={(e) => setForm({ ...form, url: e.target.value })} /></label>
          <label className="flex flex-col gap-1 text-[12.5px] text-[var(--vz-muted)]">Identifiant<input className={CH} value={form.identifiant} autoComplete="off" onChange={(e) => setForm({ ...form, identifiant: e.target.value })} /></label>
          <label className="flex flex-col gap-1 text-[12.5px] text-[var(--vz-muted)]">Mot de passe
            {form.id && !form.changerMdp
              ? <button type="button" onClick={() => setForm({ ...form, changerMdp: true })} className={`${APPUI} ${BOUTON_SECONDAIRE} h-9 px-3 text-[13px]`}>Changer le mot de passe</button>
              : <input className={CH} type="password" autoComplete="new-password" value={form.motDePasse} onChange={(e) => setForm({ ...form, motDePasse: e.target.value })} />}
          </label>
          <div className="flex justify-end gap-2 sm:col-span-2">
            <button type="button" onClick={() => setForm(null)} className={`${APPUI} ${BOUTON_SECONDAIRE} min-h-[34px] px-3 text-[13px]`}>Annuler</button>
            <button type="button" disabled={occupe || !form.nom.trim()} onClick={() => void enregistrer()} className={`${APPUI} ${BOUTON_PRINCIPAL} min-h-[34px] px-3 text-[13px]`}>
              {occupe ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />} Enregistrer</button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => setForm({ nom: "", url: "", identifiant: "", motDePasse: "", changerMdp: true })} className={`${APPUI} ${BOUTON_SECONDAIRE} self-start min-h-[34px] px-3 text-[13px]`}><Plus className="w-4 h-4" /> Ajouter un identifiant</button>
      )}
    </section>
  );
}

function SectionNavigateur() {
  const [comptes, setComptes] = useState<CompteNavigateur[] | null>(null);
  const [modeles, setModeles] = useState<ModeleNavigateur[]>([]);
  const [erreur, setErreur] = useState<string | null>(null);
  const [occupe, setOccupe] = useState<string | null>(null);
  const [ajout, setAjout] = useState<{ modele: string; nom: string; depart: string; sites: string; note: string } | null>(null);
  const [edition, setEdition] = useState<{ id: string; nom: string; depart: string; sites: string; note: string } | null>(null);
  const [aSupprimer, setASupprimer] = useState<string | null>(null);
  const charger = useCallback(async () => {
    try { setComptes((await listerComptes()).comptes); setErreur(null); }
    catch (x) { setErreur(String(x instanceof Error ? x.message : x)); setComptes([]); }
  }, []);
  useEffect(() => { void charger(); modelesComptes().then((m) => setModeles(m.modeles)).catch(() => {}); }, [charger]);
  const agir = async (cle: string, fn: () => Promise<unknown>, ok?: string) => {
    setOccupe(cle); setErreur(null);
    try { await fn(); if (ok) toast.success(ok); await charger(); }
    catch (x) { setErreur(String(x instanceof Error ? x.message : x)); }
    setOccupe(null);
  };
  const choisirModele = (m: ModeleNavigateur) =>
    setAjout({ modele: m.modele, nom: m.nom, depart: m.depart, sites: m.sites.join(", "), note: "" });
  const enregistrerAjout = () => ajout && agir("ajout", async () => {
    const c = await ajouterCompte({ nom: ajout.nom, modele: ajout.modele, depart: ajout.depart, sites: lireSites(ajout.sites), note: ajout.note });
    setAjout(null);
    await ouvrirCompte(c.id);
  }, "Compte ajouté : connecte-toi dans la fenêtre qui s'ouvre");
  const enregistrerEdition = () => edition && agir("edition", async () => {
    await modifierCompte({ id: edition.id, nom: edition.nom, depart: edition.depart, sites: lireSites(edition.sites), note: edition.note });
    setEdition(null);
  }, "Compte modifié");
  const champs = (v: { nom: string; depart: string; sites: string; note: string }, maj: (p: Partial<typeof v>) => void) => (
    <div className="grid gap-2 sm:grid-cols-2">
      <label className="flex flex-col gap-1 text-[12.5px] text-[var(--vz-muted)]">Nom du compte
        <input value={v.nom} onChange={(e) => maj({ nom: e.target.value })} placeholder="ex. Pixartprinting — Les Enseignistes" className={`${CHAMP} min-h-[34px]`} />
      </label>
      <label className="flex flex-col gap-1 text-[12.5px] text-[var(--vz-muted)]">Page de départ
        <input value={v.depart} onChange={(e) => maj({ depart: e.target.value })} placeholder="https://…" className={`${CHAMP} min-h-[34px]`} />
      </label>
      <label className="flex flex-col gap-1 text-[12.5px] text-[var(--vz-muted)]">Sites autorisés (séparés par une virgule)
        <input value={v.sites} onChange={(e) => maj({ sites: e.target.value })} placeholder="pixartprinting.fr" className={`${CHAMP} min-h-[34px]`} />
      </label>
      <label className="flex flex-col gap-1 text-[12.5px] text-[var(--vz-muted)]">Note pour DossIzy (facultatif)
        <input value={v.note} onChange={(e) => maj({ note: e.target.value })} placeholder="ex. pour les dossiers Mister Enseignes" className={`${CHAMP} min-h-[34px]`} />
      </label>
    </div>
  );
  return (
    <section className={`${CARTE} flex flex-col gap-3 p-4`}>
      <div className="flex items-center gap-2.5">
        <Globe className="w-5 h-5 text-[var(--vz-accent-hi)]" />
        <h2 style={SORA} className="m-0 text-[16px] font-semibold">Navigateur</h2>
      </div>
      <p className="m-0 text-[13px] leading-relaxed text-[var(--vz-muted)]">
        Tes connexions aux sites (fournisseurs, FreshProcess, Dolibarr) : DossIzy y retrouve les informations et prépare tes paniers,
        dans une fenêtre que tu vois. Chaque compte a ses propres connexions, qui restent sur ce poste. DossIzy ne tape jamais de mot de
        passe et ne commande jamais : c'est toi qui te connectes et qui valides.
      </p>
      {erreur && <p className="m-0 text-[13.5px] text-[var(--vz-err)]">{erreur}</p>}
      {!comptes && <Loader2 className="w-5 h-5 animate-spin text-[var(--vz-muted)]" />}
      {comptes && comptes.length === 0 && !ajout && <p className="m-0 text-[13.5px]">Aucun compte pour l'instant.</p>}
      {comptes && comptes.length > 0 && (
        <ul className="m-0 flex list-none flex-col divide-y divide-[var(--vz-border)] rounded-xl border border-[var(--vz-border)] p-0">
          {comptes.map((c) => edition?.id === c.id ? (
            <li key={c.id} className="flex flex-col gap-2 p-3">
              {champs(edition, (p) => setEdition({ ...edition, ...p }))}
              <div className="flex gap-2">
                <button type="button" disabled={!!occupe} onClick={() => void enregistrerEdition()} className={`${APPUI} ${BOUTON_PRINCIPAL} min-h-[34px] px-3 text-[13px]`}>
                  {occupe === "edition" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />} Enregistrer
                </button>
                <button type="button" onClick={() => setEdition(null)} className={`${APPUI} ${BOUTON_SECONDAIRE} min-h-[34px] px-3 text-[13px]`}>Annuler</button>
              </div>
            </li>
          ) : (
            <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 p-3 text-[13.5px]">
              <span className="flex min-w-[220px] flex-1 flex-col">
                <span className="flex items-center gap-2 font-medium">{c.nom}
                  {c.fenetre_ouverte && <span className="rounded-full bg-[var(--vz-surface2)] px-2 text-[11.5px] font-normal text-[var(--vz-ok)]">fenêtre ouverte</span>}
                </span>
                <span className="text-[12.5px] text-[var(--vz-muted)]">
                  {c.sites.join(", ")}{c.note ? ` · ${c.note}` : ""}{c.ouvert ? ` · ouvert le ${dateCourte(c.ouvert)}` : " · jamais ouvert"}
                </span>
              </span>
              {aSupprimer === c.id ? (
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-[13px] text-[var(--vz-err)]">Supprimer ce compte et ses connexions ?</span>
                  <button type="button" disabled={!!occupe} onClick={() => void agir("suppr" + c.id, async () => { await supprimerCompte(c.id); setASupprimer(null); }, "Compte supprimé")}
                    className={`${APPUI} ${BOUTON_SECONDAIRE} min-h-[32px] px-3 text-[13px] text-[var(--vz-err)]`}>
                    {occupe === "suppr" + c.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />} Supprimer
                  </button>
                  <button type="button" onClick={() => setASupprimer(null)} className={`${APPUI} ${BOUTON_SECONDAIRE} min-h-[32px] px-3 text-[13px]`}>Annuler</button>
                </span>
              ) : (
                <span className="flex flex-wrap items-center gap-2">
                  <button type="button" disabled={!!occupe} onClick={() => void agir("ouvrir" + c.id, () => ouvrirCompte(c.id), "Fenêtre ouverte : connecte-toi au site si besoin")}
                    className={`${APPUI} ${BOUTON_PRINCIPAL} min-h-[32px] px-3 text-[13px]`}>
                    {occupe === "ouvrir" + c.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <LogIn className="w-4 h-4" />} {c.fenetre_ouverte ? "Afficher" : "Se connecter"}
                  </button>
                  {c.fenetre_ouverte && (
                    <button type="button" disabled={!!occupe} onClick={() => void agir("fermer" + c.id, () => fermerCompte(c.id))} className={`${APPUI} ${BOUTON_SECONDAIRE} min-h-[32px] px-3 text-[13px]`}>
                      <X className="w-4 h-4" /> Fermer la fenêtre
                    </button>
                  )}
                  <button type="button" aria-label={`Modifier ${c.nom}`} onClick={() => setEdition({ id: c.id, nom: c.nom, depart: c.depart, sites: c.sites.join(", "), note: c.note ?? "" })}
                    className={`${APPUI} ${BOUTON_SECONDAIRE} min-h-[32px] px-2.5 text-[13px]`}><Pencil className="w-4 h-4" /></button>
                  <button type="button" aria-label={`Supprimer ${c.nom}`} onClick={() => setASupprimer(c.id)}
                    className={`${APPUI} ${BOUTON_SECONDAIRE} min-h-[32px] px-2.5 text-[13px]`}><Trash2 className="w-4 h-4" /></button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {ajout ? (
        <div className="flex flex-col gap-2 rounded-xl border border-[var(--vz-border)] bg-[var(--vz-surface2)] p-3">
          {champs(ajout, (p) => setAjout({ ...ajout, ...p }))}
          <div className="flex gap-2">
            <button type="button" disabled={!!occupe || !ajout.nom.trim()} onClick={() => void enregistrerAjout()} className={`${APPUI} ${BOUTON_PRINCIPAL} min-h-[34px] px-3 text-[13px]`}>
              {occupe === "ajout" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />} Ajouter et me connecter
            </button>
            <button type="button" onClick={() => setAjout(null)} className={`${APPUI} ${BOUTON_SECONDAIRE} min-h-[34px] px-3 text-[13px]`}>Annuler</button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[13px] text-[var(--vz-muted)]">Ajouter un compte :</span>
          {modeles.map((m) => (
            <button key={m.modele} type="button" onClick={() => choisirModele(m)} className={`${APPUI} ${BOUTON_SECONDAIRE} min-h-[32px] px-3 text-[13px]`}>
              <Plus className="w-4 h-4" /> {m.nom || "Autre site"}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

export type OngletReglages = "compte" | "regles" | "outils" | "consignes" | "apparence" | "navigateur" | "poste";

type Etat = "ok" | "attention" | "bloquant";
const PUCE: Record<Etat, string> = {
  ok: "text-[var(--vz-ok)]", attention: "text-[var(--vz-ale)]", bloquant: "text-[var(--vz-err)]",
};
function Ligne({ etat, titre, detail, aide }: { etat: Etat; titre: string; detail: string; aide?: string }) {
  const Icone = etat === "ok" ? CheckCircle2 : etat === "attention" ? AlertTriangle : XCircle;
  return (
    <li className="flex items-start gap-2.5 px-3 py-2.5 text-[13.5px]">
      <Icone className={`mt-0.5 w-4 h-4 shrink-0 ${PUCE[etat]}`} />
      <span className="min-w-[170px] font-medium">{titre}</span>
      <span className="flex-1">
        {detail}
        {aide && <span className="block text-[12.5px] text-[var(--vz-muted)]">{aide}</span>}
      </span>
    </li>
  );
}

/** « Vérification poste et VM » (dernier onglet, Jordan 12/12/2026) : tout ce qu'il faut pour que DossIzy travaille ici, vérifié en lecture seule (rien n'est modifié) */
function SectionPoste({ admin, onMaj }: { admin: boolean; onMaj?: () => void }) {
  const [r, setR] = useState<RelevePoste | null>(null);
  const [ref, setRef] = useState<VersionsAdobe | null>(null);
  const [compte, setCompte] = useState<EtatCompte | null>(null);
  const [outils, setOutils] = useState<EtatOutils | null>(null);
  const [encours, setEncours] = useState(false);
  const kit = useMajKit();
  const verifier = useCallback(async () => {
    setEncours(true);
    try {
      const [releve, reference, c, o] = await Promise.all([verifierPoste(), lireReference(), etatCompte().catch(() => null), etatOutils().catch(() => null)]);
      // poste de Jordan : la référence de l'équipe suit ses versions d'Adobe, sans rien à cliquer
      const finale = admin ? await suivreReference(releve, reference) : reference;
      if (admin && JSON.stringify(finale) !== JSON.stringify(reference) && finale) toast.success("Versions d'Adobe de référence de l'équipe mises à jour (celles de ton poste)");
      setR(releve); setRef(finale); setCompte(c); setOutils(o);
    } catch (x) { toast.error(String(x instanceof Error ? x.message : x)); }
    setEncours(false);
    onMaj?.();
  }, [admin, onMaj]);
  useEffect(() => { void verifier(); }, [verifier]);

  const apps: Array<["illustrator" | "photoshop" | "indesign", string]> = [["illustrator", "Illustrator"], ["photoshop", "Photoshop"], ["indesign", "InDesign"]];
  return (
    <section className={`${CARTE} flex flex-col gap-3 p-4`}>
      <div className="flex items-center gap-2.5">
        <Monitor className="w-5 h-5 text-[var(--vz-accent-hi)]" />
        <h2 style={SORA} className="m-0 text-[16px] font-semibold">Vérification poste et VM</h2>
        <button type="button" disabled={encours} onClick={() => void verifier()} className={`${APPUI} ${BOUTON_SECONDAIRE} ml-auto min-h-[34px] px-3 text-[13px]`}>
          {encours ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />} Vérifier mon poste
        </button>
      </div>
      <p className="m-0 text-[13px] text-[var(--vz-muted)]">Tout ce dont DossIzy a besoin sur ce PC, vérifié en lecture seule : rien n'est modifié.</p>
      {!r && <Loader2 className="w-5 h-5 animate-spin text-[var(--vz-muted)]" />}
      {r && (
        <>
          <ul className="m-0 flex list-none flex-col divide-y divide-[var(--vz-border)] rounded-xl border border-[var(--vz-border)] p-0">
            <Ligne etat={compte?.connecte ? "ok" : "bloquant"} titre="Compte Claude"
              detail={compte?.connecte ? `Connecté${compte.compte ? ` : ${compte.compte}` : ""}${compte.jeton ? " (connexion d'un an)" : ""}` : "Pas connecté"}
              aide={compte?.connecte ? undefined : "Onglet « Compte » → Se connecter à Claude."} />
            <Ligne etat={r.claude.present ? "ok" : "bloquant"} titre="Claude Code"
              detail={r.claude.present ? `Installé (${r.claude.version})` : "Pas installé sur ce poste"} aide={r.claude.present ? undefined : "Demande à Jordan de l'installer."} />
            <Ligne etat={outils?.complet ? "ok" : "bloquant"} titre="Pack d'outils"
              detail={outils?.complet ? "Complet et à jour" : "À installer ou mettre à jour"} aide={outils?.complet ? undefined : "Onglet « Outils » → Tout installer."} />
            {apps.map(([id, nom]) => {
              const v = r.adobe[id]?.version;
              const attendu = ref?.[id];
              const etat: Etat = !v ? "bloquant" : attendu && comparerVersions(v, attendu) < 0 ? "attention" : "ok";
              return <Ligne key={id} etat={etat} titre={nom} detail={v ? `Version ${v}${attendu ? ` (référence de l'équipe : ${attendu})` : ""}` : "Pas installé"}
                aide={etat === "attention" ? "Mets-le à jour depuis Creative Cloud." : !v ? "À installer depuis Creative Cloud." : undefined} />;
            })}
            <Ligne etat={kit.nombre ? "attention" : "ok"} titre="Kit du graphiste"
              detail={kit.nombre ? `${kit.nombre} ressource${kit.nombre > 1 ? "s" : ""} à mettre à jour : ${kit.noms.join(", ")}` : "À jour"}
              aide={kit.nombre ? "Ouvre le Kit du graphiste dans GraphiDesk." : undefined} />
            {r.lecteurs.map((l) => (
              <Ligne key={l.lettre} etat={l.joignable ? "ok" : l.lettre === "Z" ? "bloquant" : "attention"} titre={`Lecteur ${l.lettre}:`}
                detail={l.joignable ? "Joignable" : "Introuvable"} aide={l.joignable ? undefined : "Vérifie le réseau (ou le tunnel en télétravail)."} />
            ))}
            <Ligne etat="ok" titre="Dossier de travail" detail={r.dossier_travail} />
          </ul>
          <div className={`flex flex-col gap-2 rounded-xl border p-3 text-[13.5px] ${r.vm.possible ? "border-[var(--vz-border)]" : "border-[var(--vz-border)]"}`}>
            <span className="font-semibold">
              Machine virtuelle : {r.vm_installee ? "installée sur ce poste" : r.vm.possible ? "possible sur ce poste" : "déconseillée sur ce poste"}
            </span>
            <span className="text-[12.5px] text-[var(--vz-muted)]">
              {r.machine.systeme} · {r.machine.ram_go} Go de mémoire · {r.machine.logiques} processeurs logiques · {r.machine.libre_go} Go libres · virtualisation {r.machine.virtualisation ? "activée" : "désactivée"}
            </span>
            {!r.vm.possible && !r.vm_installee && (
              <ul className="m-0 list-disc pl-5 text-[13px]">{r.vm.manques.map((m) => <li key={m}>{m}</li>)}</ul>
            )}
            {!r.vm.possible && !r.vm_installee && <span className="text-[13px]">Ce n'est pas bloquant : DossIzy travaille très bien sur le PC (« Mon PC »).</span>}
            {r.vm.possible && !r.vm_installee && (
              <span className="text-[13px]">
                {r.rustdesk ? "RustDesk est installé ✓." : "RustDesk n'est pas installé : installe-le avec l'installateur Les Enseignistes."} L'installation de la VM est faite
                par Jordan à distance (RustDesk) : compter de 1 heure à une matinée.
              </span>
            )}
          </div>
        </>
      )}
    </section>
  );
}

export function PanneauReglages({ onFermer, ongletInitial = "compte", theme, onBasculerTheme }: {
  onFermer: () => void; ongletInitial?: OngletReglages; theme: "sombre" | "clair"; onBasculerTheme: () => void;
}) {
  const admin = useHasPermission("manage:users");   // validation des règles « pour tout le monde » : Jordan seulement
  // onglets (Jordan, 11/12/2026 : « par onglet, sinon pas UX ») ; pastilles = ce qui attend dans chaque onglet
  const [onglet, setOnglet] = useState<OngletReglages>(ongletInitial);
  const [pastilles, setPastilles] = useState<Partial<Record<OngletReglages, number>>>({});
  const [tic, setTic] = useState(0);
  const recalculer = useCallback(() => setTic((n) => n + 1), []);
  useEffect(() => {
    let vivant = true;
    void Promise.all([
      mesReglesAClasser().then((l) => l.length).catch(() => 0),
      etatOutils().then((e) => e.composants.filter((c) => c.statut === "absent" || c.statut === "a_mettre_a_jour").length).catch(() => 0),
      etatCompte().then((c) => (c.claude_present && !c.connecte ? 1 : 0)).catch(() => 0),
    ]).then(([regles, outils, compte]) => { if (vivant) setPastilles((p) => ({ ...p, regles, outils, compte })); });
    return () => { vivant = false; };
  }, [onglet, tic]);
  const [etat, setEtat] = useState<{ fichiers: Array<{ chemin: string; maj_le: string }>; locale: string } | null>(null);
  const [props, setProps] = useState<PropositionBase[] | null>(null);
  const [rubriques, setRubriques] = useState<Rubrique[]>([]);
  const [erreur, setErreur] = useState<string | null>(null);
  const [occupe, setOccupe] = useState<"import" | "synchro" | null>(null);

  const charger = useCallback(async () => {
    try {
      const [e, p] = await Promise.all([etatConsignes(), propositionsEnAttente()]);
      setEtat(e); setProps(p); setErreur(null);
      if (p.length) setRubriques(lireRubriques(await contenusConsignes()));
    } catch (x) { setErreur(String(x instanceof Error ? x.message : x)); }
  }, []);
  useEffect(() => { void charger(); }, [charger]);
  useEffect(() => { setPastilles((p) => ({ ...p, consignes: admin ? (props?.length ?? 0) : 0 })); }, [props, admin]);

  const aJour = !!etat && etat.fichiers.length > 0 && etat.locale === etat.fichiers.map((f) => `${f.chemin}@${f.maj_le}`).join("\n");
  const derniere = etat?.fichiers.reduce((m, f) => (f.maj_le > m ? f.maj_le : m), "") ?? "";
  const cibles = (etat?.fichiers ?? []).map((f) => f.chemin).filter((c) => c.endsWith(".md"));

  const importer = async () => {
    setOccupe("import");
    try { const n = await importerConsignesDuPoste(); toast.success(`${n} fichiers de consignes partagés avec toute l'équipe`); await charger(); }
    catch (x) { toast.error(String(x instanceof Error ? x.message : x)); }
    setOccupe(null);
  };
  const synchro = async () => {
    setOccupe("synchro");
    try { const r = await synchroniserConsignes(); toast.success(r.maj ? "Consignes mises à jour sur ce poste" : "Consignes déjà à jour"); await charger(); }
    catch (x) { toast.error(String(x instanceof Error ? x.message : x)); }
    setOccupe(null);
  };

  return (
    <main className="flex-1 min-w-0 h-full overflow-y-auto px-4 xl:px-6 py-5 flex flex-col gap-5">
      <header className="flex flex-col gap-1">
        <div className="flex items-center gap-3">
          <Settings className="w-6 h-6 shrink-0 text-[var(--vz-accent-hi)]" />
          <h1 style={SORA} className="m-0 text-[20px] font-semibold">Réglages de DossIzy</h1>
          <button type="button" onClick={onFermer} className={`${APPUI} ${BOUTON_SECONDAIRE} ml-auto min-h-[36px] px-3 text-[13.5px]`}><X className="w-4 h-4" /> Fermer</button>
        </div>
        <p className="m-0 text-[13.5px] text-[var(--vz-muted)]">Ce qui fait travailler DossIzy de la même façon sur le poste de chaque graphiste.</p>
      </header>

      <nav role="tablist" aria-label="Réglages" className="flex flex-wrap gap-1 border-b border-[var(--vz-border)]">
        {([
          ["compte", "Compte", UserRound], ["regles", "Mes règles", User], ["outils", "Outils", Package],
          ["consignes", admin ? "Consignes et validation" : "Consignes", FileText], ["navigateur", "Navigateur", Globe], ["apparence", "Apparence", Palette],
          ["poste", "Vérification poste et VM", Monitor],
        ] as Array<[OngletReglages, string, typeof User]>).map(([id, nom, Icone]) => (
          <button key={id} type="button" role="tab" aria-selected={onglet === id} onClick={() => setOnglet(id)}
            className={`${APPUI} -mb-px flex items-center gap-1.5 rounded-t-lg border-b-2 px-3 py-2 text-[13.5px] ${onglet === id
              ? "border-[var(--vz-accent-hi)] text-[var(--vz-text)] font-semibold" : "border-transparent text-[var(--vz-muted)] hover:text-[var(--vz-text)]"}`}>
            <Icone className="w-4 h-4" /> {nom}
            {!!pastilles[id] && <span className="rounded-full bg-[var(--vz-ale-bg)] px-1.5 text-[11px] font-semibold text-[var(--vz-ale)]">{pastilles[id]}</span>}
          </button>
        ))}
      </nav>

      {onglet === "poste" && <SectionPoste admin={admin} onMaj={recalculer} />}

      {onglet === "compte" && <SectionCompte onMaj={recalculer} />}

      {onglet === "navigateur" && <SectionNavigateur />}
      {onglet === "navigateur" && <SectionMesIdentifiants />}

      {onglet === "regles" && <SectionMesRegles onMaj={recalculer} />}

      {onglet === "outils" && <SectionOutils onMaj={recalculer} />}

      {onglet === "apparence" && (
        <section className={`${CARTE} flex flex-col gap-3 p-4`}>
          <div className="flex items-center gap-2.5">
            <Palette className="w-5 h-5 text-[var(--vz-accent-hi)]" />
            <h2 style={SORA} className="m-0 text-[16px] font-semibold">Apparence</h2>
          </div>
          <div role="radiogroup" aria-label="Thème" className="flex gap-2">
            {(["sombre", "clair"] as const).map((t) => (
              <button key={t} type="button" role="radio" aria-checked={theme === t} onClick={() => { if (theme !== t) onBasculerTheme(); }}
                className={`${APPUI} flex min-h-[38px] items-center gap-2 rounded-lg border px-4 text-[13.5px] ${theme === t
                  ? "border-[var(--vz-accent-hi)] bg-[var(--vz-surface2)] font-semibold" : "border-[var(--vz-border)] text-[var(--vz-muted)] hover:text-[var(--vz-text)]"}`}>
                {t === "sombre" ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />} Thème {t}
              </button>
            ))}
          </div>
        </section>
      )}

      {onglet === "consignes" && erreur && <p className="m-0 text-[14px] text-[var(--vz-err)]">{erreur}</p>}
      {onglet === "consignes" && !etat && !erreur && <Loader2 className="w-5 h-5 animate-spin text-[var(--vz-muted)]" />}

      {onglet === "consignes" && etat && (
        <section className={`${CARTE} flex flex-col gap-3 p-4`}>
          <div className="flex items-center gap-2.5">
            <FileText className="w-5 h-5 text-[var(--vz-accent-hi)]" />
            <h2 style={SORA} className="m-0 text-[16px] font-semibold">Consignes communes</h2>
          </div>
          {etat.fichiers.length === 0 ? (
            <>
              <p className="m-0 text-[13.5px] leading-relaxed">
                Les consignes de l'IA (méthode, recettes de FAB, scripts) sont encore seulement sur ce poste. Partage-les une fois :
                elles deviennent communes à toute l'équipe, et chaque poste en garde une copie à jour. Les coordonnées de clients des
                exemples (mails, téléphones) sont retirées au passage.
              </p>
              <div>
                <button type="button" disabled={!!occupe} onClick={() => void importer()} className={`${APPUI} ${BOUTON_PRINCIPAL} min-h-[38px] px-4 text-[13.5px]`}>
                  {occupe === "import" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />} Partager les consignes de ce poste
                </button>
              </div>
            </>
          ) : (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[13.5px]">
              <span><strong>{etat.fichiers.length}</strong> fichiers, communs à toute l'équipe</span>
              {derniere && <span className="text-[var(--vz-muted)]">dernière modification le {dateCourte(derniere)}</span>}
              <span className={aJour ? "text-[var(--vz-ok)]" : "text-[var(--vz-ale)]"}>{aJour ? "Copie de ce poste à jour" : "Copie de ce poste à mettre à jour"}</span>
              <button type="button" disabled={!!occupe} onClick={() => void synchro()} className={`${APPUI} ${BOUTON_SECONDAIRE} ml-auto min-h-[34px] px-3 text-[13px]`}>
                {occupe === "synchro" ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />} Mettre à jour
              </button>
            </div>
          )}
        </section>
      )}

      {onglet === "consignes" && admin && props && (
        <section className={`${CARTE} flex flex-col gap-3 p-4`}>
          <div className="flex items-center gap-2.5">
            <Sparkles className="w-5 h-5 text-[var(--vz-accent-hi)]" />
            <h2 style={SORA} className="m-0 text-[16px] font-semibold">Règles apprises à valider</h2>
            {props.length > 0 && <span className="rounded-full bg-[var(--vz-ale-bg)] px-2 py-0.5 text-[12px] font-semibold text-[var(--vz-ale)]">{props.length}</span>}
          </div>
          <p className="m-0 text-[13px] text-[var(--vz-muted)]">
            Les règles qu'un graphiste a classées « Pour tout le monde ». Validée, une règle s'ajoute aux consignes de toute l'équipe.
          </p>
          {props.length === 0 ? (
            <p className="m-0 text-[13.5px]">Aucune règle en attente.</p>
          ) : !cibles.length || !rubriques.length ? (
            <p className="m-0 text-[13.5px] text-[var(--vz-ale)]">Partage d'abord les consignes de ce poste pour pouvoir valider des règles.</p>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
              {props.map((p) => <Proposition key={p.id} p={p} rubriques={rubriques} onFait={() => void charger()} />)}
            </ul>
          )}
        </section>
      )}
    </main>
  );
}

/** Fenêtre plein écran à l'ouverture de DossIzy quand des outils manquent ou sont à mettre à jour (Jordan, 11/12/2026 :
 *  « avant de pouvoir utiliser, qui reste fermable, avec un lien vers les réglages »). */
export function FenetreOutils({ etat, onReglages, onFermer }: { etat: EtatOutils; onReglages: () => void; onFermer: () => void }) {
  const aFaire = etat.composants.filter((c) => c.statut === "absent" || c.statut === "a_mettre_a_jour");
  const premiere = aFaire.some((c) => c.statut === "absent");
  useEffect(() => {
    const touche = (e: KeyboardEvent) => { if (e.key === "Escape") onFermer(); };
    window.addEventListener("keydown", touche);
    return () => window.removeEventListener("keydown", touche);
  }, [onFermer]);
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="titre-outils"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--vz-bg)]/95 p-6 backdrop-blur-sm">
      <div className={`${CARTE} relative flex w-full max-w-[620px] flex-col gap-4 p-7`}>
        <button type="button" onClick={onFermer} aria-label="Fermer"
          className={`${APPUI} absolute right-3 top-3 rounded-lg p-1.5 text-[var(--vz-muted)] hover:bg-[var(--vz-surface2)] hover:text-[var(--vz-text)]`}>
          <X className="w-5 h-5" />
        </button>
        <div className="flex items-center gap-3">
          <Package className="w-8 h-8 shrink-0 text-[var(--vz-accent-hi)]" />
          <h2 id="titre-outils" style={SORA} className="m-0 text-[21px] font-semibold">
            {premiere ? "DossIzy a besoin de ses outils" : "Des outils de DossIzy sont à mettre à jour"}
          </h2>
        </div>
        <p className="m-0 text-[14px] leading-relaxed">
          {premiere && aFaire.every((c) => c.poste)
            ? "Ce poste a déjà ses propres outils, mais pas le pack commun de l'équipe : mêmes versions et mêmes modules sur tous les postes, pour que l'IA travaille partout de la même façon. En attendant, elle utilise ceux du poste."
            : premiere
            ? "Pour traiter un dossier de A à Z (mises en situation, 3D, fichiers de FAB…), l'IA utilise des outils qui ne sont pas encore installés sur ce poste."
            : "Une nouvelle version de GraphiDesk apporte des outils plus récents : mets-les à jour pour que l'IA travaille comme sur les autres postes."}
        </p>
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
          {aFaire.map((c) => (
            <li key={c.id} className="flex items-center gap-2.5 text-[14px]">
              <span className={`rounded-md px-1.5 py-0.5 text-[11.5px] font-semibold ${TON_STATUT[c.statut]}`}>{libelleOutil(c)}</span>
              {c.nom} <span className="text-[12.5px] text-[var(--vz-muted)]">≈ {c.taille}</span>
              {c.poste && <span className="text-[12.5px] text-[var(--vz-muted)]">· celui du poste sert en attendant</span>}
            </li>
          ))}
        </ul>
        <p className="m-0 text-[13px] text-[var(--vz-muted)]">
          Tout se télécharge depuis les sites officiels, en tâche de fond, dans un dossier à part : rien n'est modifié sur le reste du poste.
        </p>
        <div className="flex flex-wrap justify-end gap-2.5">
          <button type="button" onClick={onFermer} className={`${APPUI} ${BOUTON_SECONDAIRE} min-h-[40px] px-4 text-[14px]`}>Plus tard</button>
          <button type="button" autoFocus onClick={onReglages} className={`${APPUI} ${BOUTON_PRINCIPAL} min-h-[40px] px-4 text-[14px]`}>
            <Settings className="w-4 h-4" /> {premiere ? "Installer dans les réglages" : "Mettre à jour dans les réglages"}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Fenêtre plein écran à l'ouverture de DossIzy quand le compte Claude n'est pas connecté (fermable) */
export function FenetreCompte({ onReglages, onFermer }: { onReglages: () => void; onFermer: () => void }) {
  useEffect(() => {
    const touche = (e: KeyboardEvent) => { if (e.key === "Escape") onFermer(); };
    window.addEventListener("keydown", touche);
    return () => window.removeEventListener("keydown", touche);
  }, [onFermer]);
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="titre-compte"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--vz-bg)]/95 p-6 backdrop-blur-sm">
      <div className={`${CARTE} relative flex w-full max-w-[560px] flex-col gap-4 p-7`}>
        <button type="button" onClick={onFermer} aria-label="Fermer"
          className={`${APPUI} absolute right-3 top-3 rounded-lg p-1.5 text-[var(--vz-muted)] hover:bg-[var(--vz-surface2)] hover:text-[var(--vz-text)]`}>
          <X className="w-5 h-5" />
        </button>
        <div className="flex items-center gap-3">
          <UserRound className="w-8 h-8 shrink-0 text-[var(--vz-accent-hi)]" />
          <h2 id="titre-compte" style={SORA} className="m-0 text-[21px] font-semibold">Connecte ton compte Claude</h2>
        </div>
        <p className="m-0 text-[14px] leading-relaxed">
          Pour les nouveaux dossiers, l'IA de DossIzy travaille avec ton abonnement Claude, dans un profil qui lui est réservé.
          Connecte-toi une fois : une fenêtre de connexion s'ouvre, puis la page de connexion dans ton navigateur.
        </p>
        <p className="m-0 text-[13px] text-[var(--vz-muted)]">Les dossiers déjà commencés continuent comme avant.</p>
        <div className="flex flex-wrap justify-end gap-2.5">
          <button type="button" onClick={onFermer} className={`${APPUI} ${BOUTON_SECONDAIRE} min-h-[40px] px-4 text-[14px]`}>Plus tard</button>
          <button type="button" autoFocus onClick={onReglages} className={`${APPUI} ${BOUTON_PRINCIPAL} min-h-[40px] px-4 text-[14px]`}>
            <Settings className="w-4 h-4" /> Me connecter dans les réglages
          </button>
        </div>
      </div>
    </div>
  );
}
