/**
 * BATizy v2 — « Atelier » (BÊTA, admins, LOCAL), version « conversation » choisie par Jordan (24/11/2026) :
 *   - à gauche : les dossiers, rangés par « à qui la main » (À toi de jouer, Claude travaille…) ; on passe de l'un à l'autre
 *   - au centre : la conversation avec l'IA ; les livrables (BAT, VT…) y arrivent en cartes à valider ou corriger
 *   - à droite : les livrables du dossier (état, fichiers) ; « Demander » ajoute une étape au dossier
 * Claude = Claude Code via le serveur MCP local pendant les tests (tools/batizy-mcp), l'API Claude plus tard.
 * Les photos déposées restent sur ce PC (dossier de la session).
 */
import { createContext, Fragment, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open as choisirDossier } from "@tauri-apps/plugin-dialog";
import { getCurrentWindow, UserAttentionType } from "@tauri-apps/api/window";
import { isPermissionGranted, requestPermission, sendNotification } from "@tauri-apps/plugin-notification";
import { ExternalLink,
  AlertTriangle, Archive, BarChart3, Building2, Check, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, Circle, Clock, Copy, Eye, FileText, FolderKanban, FolderOpen, HelpCircle,
  FileImage, Hammer, Hourglass, ImagePlus, CalendarClock, LayoutDashboard, Laptop, Loader2, Mic, Phone, Server, Upload, Mail, Moon, PanelRight, PencilLine, Plus, RotateCcw, Search, Send, Settings, ShieldCheck, Sparkles, Square, Sun, X, Zap,
} from "lucide-react";
import { toast } from "sonner";
import { TexteLiens } from "@/components/batizy/TexteLiens";
import { EcranAnalyse } from "@/components/verifizy/EcranAnalyse";
import { ajouterAttenteDossizy, moteurVerifizy, retirerAttenteDossizy, useVerifizyDirect, type AttenteDossizy, type EtatVerifDirect, type ResultatLancement } from "@/lib/verifizyDirect";
import { inventaireTexte, listerDossier } from "@/lib/verifFab/outils";
import { useAuthStore } from "@/stores/authStore";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { annoncer, archiverMesDossiers, archiverVerifications, exporterReglesVerifizy, memeChemin, texteCorrectionsBilan, texteCorrectionsVerif, texteRetourDossizy, useLiaison, verificationDuDossier, type VerificationDossier } from "@/lib/liaisons";
import { useNavigate } from "react-router-dom";
import { ROUTES } from "@/lib/constants";
import { ajouterCommentaire, batEnvoye, changerStatut, creerDossier, envoiAvantArchive, renommerDossier, lireDossier, meilleurCandidat, mesDossiers, type DossierLie } from "@/lib/batizy/mesDossiers";
import { useHasPermission } from "@/hooks/useHasPermission";
import { APPUI, BOUTON_PRINCIPAL, BOUTON_SECONDAIRE, CARTE, FIGTREE, LogoBatizy, MONO, NomDossizy, SORA, useThemeBatizy } from "@/components/batizy/theme";
import { PanneauStatistiques } from "@/components/batizy/Statistiques";
import { FenetreCompte, FenetreOutils, PanneauReglages, type OngletReglages } from "@/components/batizy/Reglages";
import { dossierDe, dossierLivrable } from "@/lib/batizy/dossierLivrable";
import { PanneauNavigateur, PastilleNavigateur, useNavigateurIntegre } from "@/components/batizy/PanneauNavigateur";
import { ficheProjetFp, fpProjet, fpTaches, ouvrirCompte, piecesCollecteFp, type TacheFp } from "@/lib/batizy/navigateur";
import { etatCompte } from "@/lib/batizy/compte";
import { etatOutils, type EtatOutils } from "@/lib/batizy/outils";
import { compteAClasser, ecrireLaissezPasser, envoyerPropositions, exporterPreferences, synchroniserConsignes } from "@/lib/batizy/consignes";
import {
  ETAPES_ATELIER, LIBELLE_STATUT, MODELES_BAT, arreterClaude, fabFaite, derniereVersion, estCachee, refabriquer, noterDevisRefab, REF_COMMANDE, creerSession, deposerPhoto, derniereLigne, duree, envoyerEntree, envoyerMaintenant, etatClaude, etatGlobal,
  imageLocale, lancerClaude, erreurConnexion, lirePieces, detecterLivrables, etapesOrdonnees, estSuite, etatRelance, relanceFaite, decalerRelance, texteDepuisHtml, annulerRelance, reportEnCours, texteRelance, enMairie, fixerMairie, libelleMairie, seuilRelance, copierPourFreshProcess, surCopieFreshProcess, envoiEnClair, deposerPiece, devisDolibarr, refDolibarr, type DevisDolibarrDossizy, estImage, groupeDossier, lireSession, listerSessions, archiverSession, attenteClient, batParti, attendVisite, changerChemin, derniereActivite, infoRelance, lierDossier, livrablesCites, mo, placeSession, renommerSession, suiviLire, suiviNoter, nomDepuisChemin, quiSurEtape, recapDossier, tempsDossier, ticClaude, titreEtape, type Entree, type EtapeSession,
  type EtatClaude, type EtatSession, type IdEtape, type LecturePieces, type LivrableDetecte, type ModeleBat, type QuestionSession, type ResumeSession, type StatutEtape, type TempsDossier, type TourClaude, type TypeEntree,
  attendPreparationFp, demanderPreparationFp, preparationEnCoursFp, preparationFp, validationFab,
} from "@/lib/batizy/atelier";

/** Dictée vocale de Windows (Win+H) dans le champ qui a le focus */
const dicter = () => invoke("atelier_dictee").catch((e) => toast.error(`Dictée indisponible : ${String(e)}`));

/** Réveille Claude tout de suite après une action (sinon la boucle de l'interface s'en charge en 3 s) */
const reveiller = () => { void ticClaude().catch(() => undefined); };

/** Copie le texte de la relance à faire, et dit quoi faire du lien du BAT */
const copierRelance = async (r: ResumeSession) => {
  const { texte, conseil } = texteRelance(r);
  await copierPourFreshProcess(texte);
  toast.success("Texte de relance copié", conseil ? { description: conseil, duration: 8000 } : undefined);
};

const CLE_RACINE = "graphidesk_verif_racine_serveur";
const racineServeur = () => { try { return localStorage.getItem(CLE_RACINE) || "Z:\\"; } catch { return "Z:\\"; } };
const CHAMP = "w-full rounded-xl border border-[var(--vz-border)] bg-[var(--vz-surface2)] px-4 py-3 text-[15px] text-[var(--vz-text)] placeholder:text-[var(--vz-muted)] outline-none focus:border-[var(--vz-accent-hi)]";
const PETIT_BOUTON = BOUTON_SECONDAIRE + " min-h-[36px] px-3 text-[13.5px]";

/** « 14:02 » aujourd'hui, « hier », sinon « 21/11 » (avec l'heure si `detail`) */
function quand(t?: string, detail = false) {
  if (!t) return "";
  const d = new Date(t), auj = new Date(), h = d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  if (d.toDateString() === auj.toDateString()) return h;
  const hier = new Date(auj); hier.setDate(auj.getDate() - 1);
  const jour = d.toDateString() === hier.toDateString() ? "hier" : d.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" });
  return detail ? `${jour} ${h}` : jour;
}

const TON_STATUT: Record<StatutEtape, string> = {
  a_faire: "text-[var(--vz-muted)] bg-[var(--vz-surface2)]",
  en_cours: "text-[var(--vz-accent-hi)] bg-[var(--bz-accent-bg)]",
  a_valider: "text-[var(--vz-ale)] bg-[var(--vz-ale-bg)]",
  valide: "text-[var(--vz-ok)] bg-[var(--vz-ok-bg)]",
  a_corriger: "text-[var(--vz-err)] bg-[var(--vz-err-bg)]",
  ignoree: "text-[var(--vz-muted)] bg-transparent",
};
const Pastille = ({ statut }: { statut: StatutEtape }) => (
  <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${TON_STATUT[statut]}`}>
    {statut === "en_cours" && <Loader2 className="w-3 h-3 animate-spin" />}{LIBELLE_STATUT[statut]}
  </span>
);
/** Badge « Mairie » (rose, comme le statut de Mes Dossiers) : le dossier attend la mairie, pas le client — relances espacées
 *  (Jordan, 07/12/2026) */
const BadgeMairie = ({ r, court }: { r: ResumeSession; court?: boolean }) => (
  <span title={libelleMairie(r)} className="inline-flex shrink-0 items-center gap-1 rounded-full border border-pink-500/30 bg-pink-500/15 px-2 py-0.5 text-[11.5px] font-semibold text-pink-500">
    <Building2 className="w-3 h-3" />{court ? "Mairie" : libelleMairie(r)}
  </span>
);
function IconeStatut({ statut }: { statut: StatutEtape }) {
  if (statut === "valide") return <CheckCircle2 className="w-[18px] h-[18px] shrink-0 text-[var(--vz-ok)]" />;
  if (statut === "en_cours") return <Loader2 className="w-[18px] h-[18px] shrink-0 animate-spin text-[var(--vz-accent-hi)]" />;
  if (statut === "a_valider") return <Eye className="w-[18px] h-[18px] shrink-0 text-[var(--vz-ale)]" />;
  // correction envoyée : c'est à DossIzy de refaire → il « travaille », pas d'alerte
  if (statut === "a_corriger") return <Loader2 className="w-[18px] h-[18px] shrink-0 animate-spin text-[var(--vz-accent-hi)]" />;
  return <Circle className="w-[18px] h-[18px] shrink-0 text-[var(--vz-muted)]" />;
}

/** Vérification VérifIzy du dossier (Jordan, 26/11/2026 : DossIzy sait si le dossier a été vérifié). Même clé de cache pour
 *  la conversation et le panneau Livrables ; rafraîchie dès que VérifIzy annonce un rapport ou un archivage (lib/liaisons). */
function useVerification(etat: EtatSession | null): VerificationDossier | null {
  const moi = useAuthStore((st) => st.profile?.id ?? null);
  const did = etat?.demande.dossier.id ?? null, chemin = etat?.demande.refab?.chemin || etat?.demande.dossier.chemin || null;
  const queryClient = useQueryClient();
  useLiaison((l) => { if (l.type === "verification" || l.type === "archive") void queryClient.invalidateQueries({ queryKey: ["verif-dossier"] }); });
  const q = useQuery({ queryKey: ["verif-dossier", moi, did, chemin], queryFn: () => verificationDuDossier(moi!, did, chemin), enabled: !!moi && !!etat, refetchInterval: 60_000, staleTime: 10_000 });
  // alpha : une analyse en cours dans VérifIzy pour ce dossier compte tout de suite (la base n'est relue qu'à la fin ou toutes les minutes)
  const direct = useVerifizyDirect((st) => st.etat);
  const enAttente = useVerifizyDirect((st) => st.attentesDossizy);
  if (etat && direct && !direct.rapport && memeChemin(direct.chemin, dossierAVerifier(etat)))
    return { id: direct.conversationId, etat: direct.attente && !enAttente[direct.conversationId] ? "questions" : "en_cours", archive: false, maj: new Date().toISOString(), points: [] };
  return q.data ?? null;
}
const NIVEAU_POINT = { erreur: "text-[var(--vz-err)] bg-[var(--vz-surface)]", question: "text-[var(--vz-que)] bg-[var(--vz-surface)]", alerte: "text-[var(--vz-ale)] bg-[var(--vz-surface)]", remarque: "text-[var(--vz-muted)] bg-[var(--vz-surface)]" } as const;
const LIBELLE_POINT = { erreur: "Erreur", question: "Question", alerte: "Alerte", remarque: "Remarque" } as const;
const verifOk = (v: VerificationDossier | null) => v?.etat === "conforme" || v?.etat === "corrige";
const LIBELLE_VERIF: Record<VerificationDossier["etat"] | "aucune", string> = {
  aucune: "À faire", en_cours: "En cours", questions: "Tes réponses", a_corriger: "À corriger", conforme: "Conforme", corrige: "Corrigé",
};
const TON_VERIF: Record<VerificationDossier["etat"] | "aucune", StatutEtape> = {
  aucune: "a_faire", en_cours: "en_cours", questions: "a_valider", a_corriger: "a_corriger", conforme: "valide", corrige: "valide",
};
function IconeVerif({ v }: { v: VerificationDossier | null }) {
  if (v?.etat === "a_corriger") return <AlertTriangle className="w-[18px] h-[18px] shrink-0 text-[var(--vz-err)]" />;
  if (v?.etat === "questions") return <HelpCircle className="w-[18px] h-[18px] shrink-0 text-[var(--vz-ale)]" />;
  return <IconeStatut statut={TON_VERIF[v?.etat ?? "aucune"]} />;
}
const PastilleVerif = ({ v }: { v: VerificationDossier | null }) => (
  <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${TON_STATUT[TON_VERIF[v?.etat ?? "aucune"]]}`}>
    {v?.etat === "en_cours" && <Loader2 className="w-3 h-3 animate-spin" />}{LIBELLE_VERIF[v?.etat ?? "aucune"]}
  </span>
);
/** Dossier à vérifier : celui de la COMMANDE, où l'IA a rangé les fichiers de FAB (« …\CO2611-6000 - X200 », parent du dossier
 *  FAB_…), pas le dossier client entier (Jordan, 30/11/2026 : « Z:\A\AXIAL » = tous les adhérents AXIAL, VérifIzy listait tout) */
export function dossierAVerifier(etat: EtatSession): string {
  const base = etat.demande.refab?.chemin || etat.demande.dossier.chemin;   // refabrication : son propre dossier REFAB_CO…
  const racine = base.replace(/[\\/]+$/, "");
  const dans = (c: string) => c.toLowerCase().startsWith(racine.toLowerCase() + "\\");
  const fab = derniereVersion(etat.session, "fab");
  const f = fab?.fichiers.map((x) => x.chemin).find(dans);
  if (!f) return base;
  const morceaux = f.split(/[\\/]/);
  if (/\.[a-z0-9]{2,5}$/i.test(morceaux[morceaux.length - 1])) morceaux.pop();   // un fichier : son dossier
  if (/^fab/i.test(morceaux[morceaux.length - 1] ?? "")) morceaux.pop();            // le dossier FAB_… : la commande au-dessus
  const d = morceaux.join("\\");
  return dans(d) || d.toLowerCase() === racine.toLowerCase() ? d : base;
}
/** Ouvre VérifIzy sur ce dossier : sa vérification si elle existe, sinon une nouvelle, préparée sur le dossier de la commande */
function ouvrirVerifizy(navigate: ReturnType<typeof useNavigate>, etat: EtatSession) {
  const { id: did, nom } = etat.demande.dossier;
  const chemin = dossierAVerifier(etat);
  if (did) { memoriserChemin(did, chemin); navigate(`${ROUTES.VERIF_FAB}?dossier=${encodeURIComponent(did)}&nom=${encodeURIComponent(nom)}`); return; }
  navigate(`${ROUTES.VERIF_FAB}?chemin=${encodeURIComponent(chemin)}&nom=${encodeURIComponent(nom)}`);
}

/** Image locale (aperçu de l'IA, photo déposée) chargée par la commande Tauri */
/** Version des images du dossier (date de mise à jour de la session) : un aperçu refait sous le MÊME nom de fichier (ex. FAB_N1.png
 *  corrigée) est rechargé, au lieu de garder l'ancienne image (Jordan, 26/11/2026) */
const VersionImages = createContext<string>("");
function ImageLocale({ chemin, className }: { chemin: string; className?: string }) {
  const [src, setSrc] = useState<string | null>(null);
  const [absente, setAbsente] = useState(false);   // supprimée (dossier archivé) : plus d'image, pas de chargement sans fin
  const version = useContext(VersionImages);
  useEffect(() => { let vivant = true; setAbsente(false); imageLocale(chemin).then((s) => vivant && setSrc(s)).catch(() => { if (vivant) { setSrc(null); setAbsente(true); } }); return () => { vivant = false; }; }, [chemin, version]);
  if (absente) return <div className={`${className ?? ""} grid place-items-center bg-[var(--vz-surface2)] text-[11px] text-[var(--vz-muted)] text-center px-1`}>image retirée (archive)</div>;
  if (!src) return <div className={`${className ?? ""} grid place-items-center bg-[var(--vz-surface2)]`}><Loader2 className="w-4 h-4 animate-spin text-[var(--vz-muted)]" /></div>;
  return <img src={src} alt={chemin.split(/[\\/]/).pop()} className={className} draggable={false} />;
}

const AvatarClaude = () => (
  <span className="grid place-items-center w-8 h-8 shrink-0 rounded-full bg-[var(--vz-accent)] text-white" aria-hidden><Sparkles className="w-4 h-4" /></span>
);

// =================================================================== fil de la conversation
type Element =
  | { k: "demande"; t: string }
  | { k: "claude"; t: string; txt: string; etape: string | null }
  | { k: "suivi"; t: string; lignes: Array<{ t: string; txt: string; etape: string | null }> }
  | { k: "fin"; t: string }
  | { k: "mail"; t: string; txt: string; destinataire: string; fichier: string | null; quand: string | null }
  | { k: "majdossier"; t: string; commentaire: string | null; statut: string | null; bat_envoye: boolean }
  | { k: "systeme"; t: string; txt: string }
  | { k: "question"; t: string; q: QuestionSession; reponse: string | null }
  | { k: "entree"; t: string; e: Entree }
  | { k: "livrable"; t: string; etape: EtapeSession; mails?: TexteMail[] }
  | { k: "tour"; t: string; tour: TourClaude; dernier: boolean };

type TexteMail = { t: string; txt: string; destinataire: string; fichier: string | null; quand: string | null };
const iso = (ms?: number) => new Date(ms ?? 0).toISOString();

/** Assemble le fil : demande, journal de l'IA, questions, actions de l'utilisateur, cartes de livrables et fins de tour, dans l'ordre */
function construireFil(etat: EtatSession, tours: TourClaude[] = [], attente = false): Element[] {
  const s = etat.session, el: Array<Element & { o: number }> = [];
  el.push({ k: "demande", t: etat.demande.cree, o: 0 });
  const reponses = new Map<string, string>();
  for (const e of etat.entrees) if (e.type === "reponse" && e.question) reponses.set(e.question, e.texte ?? "");
  const textesQuestions = new Set((s?.questions ?? []).map((q) => "Question : " + q.texte));
  const derniereLigneEtape = new Map<string, string>();
  const mailsActuels: TexteMail[] = [];
  const etMails = s?.etapes.find((e) => e.id === "mails");
  const carteMails = !!etMails && ["a_valider", "valide", "a_corriger"].includes(etMails.statut);
  const derniereCorrectionMails = etat.entrees.filter((e) => e.type === "correction" && e.etape === "mails").map((e) => e.t).sort().pop() ?? "";
  // message déjà envoyé (validé) avant le texte le plus récent : ses textes sont ceux d'un envoi précédent (ex. BAT V1), pas à recopier
  const dernierTexteMail = (s?.journal ?? []).filter((j) => j.type === "mail").map((j) => j.t).sort().pop() ?? "";
  const envoiPrecedent = etat.entrees.filter((e) => e.type === "validation" && e.etape === "mails" && e.t < dernierTexteMail).map((e) => e.t).sort().pop() ?? "";
  for (const j of s?.journal ?? []) {
    const relance = j.par === "jordan" && j.txt.match(/^Relance n°(\d+) du client faite(?: \((.+)\))?/);
    if (relance) { el.push({ k: "systeme", t: j.t, txt: `Client relancé${relance[2] ? ` par ${relance[2] === "mail" ? "mail" : "téléphone"}` : ""} (relance n°${relance[1]})`, o: 1 }); continue; }
    if (j.par === "jordan" && j.txt.startsWith("Dossier client changé : ")) { el.push({ k: "systeme", t: j.t, txt: `Dossier client changé → ${j.txt.split(" → ").pop()}`, o: 1 }); continue; }
    if (j.par !== "claude") continue;   // les actions de l'utilisateur viennent des entrées (avec leurs photos)
    if (textesQuestions.has(j.txt)) continue;
    if (j.etape) derniereLigneEtape.set(j.etape, j.t);
    // texte d'envoi remplacé (correction de l'étape mails envoyée après lui) : une simple ligne grisée, pour ne garder qu'un jeu de textes à copier
    // avancement du travail (batizy_etape) : regroupé et replié, pour ne laisser en clair que l'essentiel
    if (j.type === "suivi") {
      const prec = el[el.length - 1];
      if (prec && prec.k === "suivi") prec.lignes.push({ t: j.t, txt: j.txt, etape: j.etape });
      else el.push({ k: "suivi", t: j.t, lignes: [{ t: j.t, txt: j.txt, etape: j.etape }], o: 1 });
      continue;
    }
    if (j.type === "maj_dossier") { el.push({ k: "majdossier", t: j.t, commentaire: j.commentaire ?? null, statut: j.statut ?? null, bat_envoye: !!j.bat_envoye, o: 1 }); continue; }
    if (j.type === "mail" && j.t < derniereCorrectionMails) { el.push({ k: "systeme", t: j.t, txt: `Texte à envoyer remplacé · ${j.destinataire ?? ""}`, o: 1 }); continue; }
    if (j.type === "mail" && j.t < envoiPrecedent) { el.push({ k: "systeme", t: j.t, txt: `Texte déjà envoyé (envoi précédent) · ${j.destinataire ?? ""}`, o: 1 }); continue; }
    if (j.type === "mail") {
      const m = { t: j.t, txt: j.txt, destinataire: j.destinataire ?? "", fichier: j.fichier ?? null, quand: j.quand ?? null };
      mailsActuels.push(m);
      if (!carteMails) el.push({ k: "mail", ...m, o: 1 });   // pas de carte de livrable : le texte s'affiche seul dans le fil
      continue;
    }
    if (j.txt === "Session ouverte par Claude.") { el.push({ k: "systeme", t: j.t, txt: "DossIzy a pris le dossier", o: 1 }); continue; }
    el.push({ k: "claude", t: j.t, txt: j.txt, etape: j.etape, o: 1 });
  }
  for (const q of s?.questions ?? []) el.push({ k: "question", t: q.t, q, reponse: q.reponse ?? reponses.get(q.id) ?? null, o: 2 });
  for (const e of etat.entrees) if (e.type !== "reponse") el.push({ k: "entree", t: e.t, e, o: 1 });
  (s?.historique ?? []).forEach((h, i) => {
    for (const et of h.etapes) {
      if (!et.apercus.length && !et.fichiers.length) continue;
      el.push({ k: "livrable", t: et.t ?? h.t, etape: { ...et, id: `${et.id}@${i}`, titre: `${et.titre} · ${h.titre.toLowerCase()}`, statut: "valide" }, o: 3 });
    }
  });
  for (const et of s?.etapes ?? []) {
    if (!["a_valider", "valide", "a_corriger"].includes(et.statut)) continue;
    const mails = et.id === "mails" && mailsActuels.length ? mailsActuels : undefined;
    if (!mails && !et.apercus.length && !et.fichiers.length && (et.statut === "valide" || !et.resume)) continue;
    el.push({ k: "livrable", t: derniereLigneEtape.get(et.id) ?? s?.maj ?? etat.demande.cree, etape: et, mails, o: 3 });
  }
  // fin de tour : affichée si c'est une erreur, ou si l'IA n'a rien écrit à Jordan pendant ce tour (jamais de silence)
  const lignesClaude = (s?.journal ?? []).filter((j) => j.par === "claude").map((j) => Date.parse(j.t));
  tours.forEach((tr, i) => {
    if (!tr.fin || !tr.resultat) return;
    const fin = tr.fin_ms || tr.ms, aEcrit = lignesClaude.some((m) => m >= tr.ms - 1000 && m <= fin + 1000);
    if (tr.erreur || !aEcrit) el.push({ k: "tour", t: iso(fin), tour: tr, dernier: i === tours.length - 1, o: 4 });
  });
  // tous les livrables demandés validés : carte de fin (ranger, ajouter un livrable, archiver), tout en bas
  const actives = (s?.etapes ?? []).filter((e) => e.active);
  const questionOuverte = (s?.questions ?? []).some((q) => !q.reponse && !reponses.has(q.id));
  const nonLue = etat.entrees.some((e) => !e.lue);
  // (en attente du client : affichée aussi quand il reste le BAT définitif ou la FAB à faire plus tard, pour les relances)
  if (actives.length && (actives.every((e) => e.statut === "valide") || (attente && batParti(s))) && !questionOuverte && !nonLue) el.push({ k: "fin", t: "9999", o: 9 });
  return el.sort((a, b) => a.t.localeCompare(b.t) || a.o - b.o);
}

/** VérifIzy piloté depuis la carte « Fichiers de FAB » (alpha) : lancement sans changer d'onglet, analyse en direct */
interface PiloteVerif {
  /** analyse affichée par VérifIzy pour CE dossier (null : aucune en cours ici) */
  direct: EtatVerifDirect | null;
  lancement: boolean;
  /** lancement refusé : la raison, et ce qu'il faut décider */
  besoin: { raison: Exclude<ResultatLancement, { ok: true }>["raison"]; message: string } | null;
  lancer: (sansDevis?: boolean) => void;
  /** ouvre l'onglet VérifIzy sur ce dossier (rapport complet, réglages fins) */
  ouvrir: () => void;
  repondre: (reponses: string[], precision: string) => void;
  cibler: (choisis: string[]) => void;
  /** prépare le message de correction pour l'IA dans la zone de saisie ; `lien` : la vérification attendra cette correction */
  envoyerPoints: (texte: string, lien?: { conversationId: string; reponses: string[]; precision: string }) => void;
  /** les points de l'analyse en direct sont partis en correction : VérifIzy attend DossIzy */
  enAttenteDossizy: boolean;
}

function CarteLivrable({ etape, dossier, mails, envoi, attente, onValider, onCorriger, onZoom, vz, verif, onCorrectionsVerif, onMailEnvoye }: {
  etape: EtapeSession; mails?: TexteMail[]; envoi: boolean; vz?: PiloteVerif;
  /** « Consulter le dossier » : le serveur si cette version y est rangée, sinon le dossier de travail */
  dossier: { chemin: string; serveur: boolean } | null;
  /** nouveau texte ajouté APRÈS l'envoi validé (réponse, question reposée…) : « Message envoyé » le remet en attente du client */
  onMailEnvoye?: () => Promise<unknown>;
  /** fichiers de FAB : où en est la vérification VérifIzy du dossier (on vérifie AVANT de valider, Jordan 30/11/2026) */
  verif?: VerificationDossier | null;
  /** les points VérifIzy à corriger, préparés en message de correction pour l'IA (Jordan ajoute sa décision puis envoie) */
  onCorrectionsVerif?: () => void; onValider: (suite: boolean) => void; onCorriger: () => void; onZoom: (liste: string[], i: number) => void;
  /** validation ou correction envoyée, que l'IA n'a pas encore lue (elle peut être en plein travail : plusieurs minutes) */
  attente?: "validation" | "correction";
}) {
  const bord = etape.statut === "a_valider" ? "border-[var(--vz-ale-bord)]" : etape.statut === "a_corriger" ? "border-[var(--vz-err-bord)]" : "border-[var(--vz-border)]";
  const [deplie, setDeplie] = useState(false);
  const [choix, setChoix] = useState(false);   // après « Valider » : on passe à l'étape suivante ou on met en standby ?
  const compact = etape.statut === "valide" && !deplie;   // déjà validé : on ne garde que l'essentiel dans le fil
  return (
    <div id={`livrable-${etape.id}`} className={`${CARTE} ${bord} p-4 flex flex-col gap-3 w-full max-w-[760px] scroll-mt-6`}>
      <div className="flex items-center justify-between gap-3">
        <span style={SORA} className="flex items-center gap-2 text-[16px] font-semibold"><FileText className="w-[18px] h-[18px] text-[var(--vz-accent-hi)]" /> {etape.titre}</span>
        <Pastille statut={etape.statut} />
      </div>
      {etape.resume && !compact && <p className="m-0 text-[14.5px] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]"><TexteLiens texte={etape.resume} /></p>}
      {etape.apercus.length > 0 && !compact && (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-2">
          {etape.apercus.map((a, i) => (
            <button key={a} type="button" onClick={() => onZoom(etape.apercus, i)} aria-label={`Agrandir l'aperçu ${i + 1}`}
              className={`${APPUI} rounded-lg overflow-hidden border border-[var(--vz-border)] bg-[var(--vz-surface2)] hover:border-[var(--vz-accent-hi)]`}>
              <ImageLocale chemin={a} className="w-full h-[92px] object-contain" />
            </button>
          ))}
        </div>
      )}
      {mails && mails.map((m, k) => <CarteMail key={m.t} m={m} onEnvoye={k === mails.length - 1 && etape.statut === "valide" ? onMailEnvoye : undefined} />)}
      {etape.fichiers.length > 0 && !mails && (
        <div className="flex flex-wrap gap-1.5">
          {etape.fichiers.map((f) => (
            <button key={f.chemin} type="button" title={f.chemin} onClick={() => void invoke("batizy_ouvrir", { chemin: f.chemin })}
              className={`${APPUI} inline-flex items-center gap-1.5 rounded-lg bg-[var(--vz-surface2)] px-2.5 py-1.5 text-[13px] hover:text-[var(--vz-accent-hi)]`}>
              <FileText className="w-3.5 h-3.5" /> {f.libelle ?? f.chemin.split(/[\\/]/).pop()}
            </button>
          ))}
          {dossier && <button type="button" title={dossier.chemin} onClick={() => void invoke("batizy_ouvrir", { chemin: dossier.chemin })}
            className={`${APPUI} inline-flex items-center gap-1.5 rounded-lg border border-[var(--vz-border)] px-2.5 py-1.5 text-[13px] hover:text-[var(--vz-accent-hi)] hover:border-[var(--vz-accent-hi)]`}>
            <FolderOpen className="w-3.5 h-3.5" /> Consulter le dossier <span className="text-[var(--vz-muted)]">({dossier.serveur ? "serveur" : "provisoire"})</span>
          </button>}
        </div>
      )}
      {attente && etape.statut !== "valide" && (
        <div role="status" className="flex items-center gap-2 rounded-xl bg-[var(--vz-surface2)] px-3 py-2.5 text-[14px]">
          <Loader2 className="w-4 h-4 shrink-0 animate-spin text-[var(--vz-accent-hi)]" />
          {attente === "validation" ? "Validation envoyée" : "Correction envoyée"} : DossIzy la prend en compte dès qu'il a fini ce qu'il est en train de faire.
        </div>
      )}
      {etape.statut === "a_valider" && !choix && !attente && (etape.id === "mails" || etape.id === "sous_traitance" ? (
        // le message FreshProcess n'est pas un livrable à valider : on l'envoie (ou on demande une correction) ;
        // la sous-traitance non plus : c'est le graphiste qui commande et paie, puis le note (Jordan, 16/12/2026)
        <div className="flex flex-wrap gap-2 pt-1">
          <button type="button" disabled={envoi} onClick={() => onValider(true)} className={BOUTON_PRINCIPAL + " min-h-[40px] text-[14px]"}>{envoi ? <Loader2 className="w-4 h-4 animate-spin" /> : etape.id === "mails" ? <Send className="w-4 h-4" /> : <Check className="w-4 h-4" />} {etape.id === "mails" ? "Message envoyé" : "Commande passée"}</button>
          <button type="button" disabled={envoi} onClick={onCorriger} className={BOUTON_SECONDAIRE + " min-h-[40px] text-[14px]"}><PencilLine className="w-4 h-4" /> Demander une correction</button>
        </div>
      ) : etape.id === "fab" && vz && !verifOk(verif ?? null) ? (
        // fichiers de FAB : on les vérifie dans VérifIzy AVANT de les valider (valider puis vérifier n'a pas de sens)
        <div className="flex flex-col gap-2 pt-1">
          {verif && (
            <span className="flex items-center gap-2 text-[13.5px]"><IconeVerif v={verif} /> Vérification VérifIzy : <PastilleVerif v={verif} /></span>
          )}
          <div className="flex flex-wrap gap-2">
            {/* points à corriger : les actions sont dans l'encadré VérifIzy plus bas (envoyer les corrections, voir le rapport) */}
            {/* analyse en direct : le panneau VérifIzy est plus bas (pas de second bouton) */}
            {!(verif?.etat === "a_corriger" && verif.points.length > 0 && onCorrectionsVerif) && !(vz.direct && !vz.direct.rapport) && (
              verif
                ? <button type="button" disabled={envoi} onClick={vz.ouvrir} className={BOUTON_PRINCIPAL + " min-h-[40px] text-[14px]"}><ShieldCheck className="w-4 h-4" /> Voir la vérification</button>
                : <button type="button" disabled={envoi || vz.lancement} onClick={() => vz.lancer()} className={BOUTON_PRINCIPAL + " min-h-[40px] text-[14px]"}>{vz.lancement ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />} Envoyer à VérifIzy</button>
            )}
            <button type="button" disabled={envoi} onClick={() => setChoix(true)} className={BOUTON_SECONDAIRE + " min-h-[40px] text-[14px]"}><Check className="w-4 h-4" /> {verif ? "Valider quand même" : "Valider sans vérification"}</button>
            <button type="button" disabled={envoi} onClick={onCorriger} className={BOUTON_SECONDAIRE + " min-h-[40px] text-[14px]"}><PencilLine className="w-4 h-4" /> Corriger</button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-2 pt-1">
          {etape.id === "fab" && verifOk(verif ?? null) && (
            <span className="flex items-center gap-2 text-[13.5px]"><IconeVerif v={verif ?? null} /> Vérifié dans VérifIzy : <PastilleVerif v={verif ?? null} /></span>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={envoi} onClick={() => setChoix(true)} className={BOUTON_PRINCIPAL + " min-h-[40px] text-[14px]"}><Check className="w-4 h-4" /> Valider</button>
            <button type="button" disabled={envoi} onClick={onCorriger} className={BOUTON_SECONDAIRE + " min-h-[40px] text-[14px]"}><PencilLine className="w-4 h-4" /> Corriger</button>
          </div>
        </div>
      ))}
      {etape.statut === "a_valider" && choix && !attente && (
        <div className="flex flex-col gap-2 rounded-xl border border-[var(--vz-que-bord)] bg-[var(--vz-que-bg)] p-3">
          <p className="m-0 text-[14.5px] font-semibold">Tu veux passer à l'étape suivante ?</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={envoi} onClick={() => onValider(true)} className={BOUTON_PRINCIPAL + " min-h-[40px] text-[14px]"}>{envoi ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />} Oui</button>
            <button type="button" disabled={envoi} onClick={() => onValider(false)} className={BOUTON_SECONDAIRE + " min-h-[40px] text-[14px]"}>En standby</button>
            <button type="button" onClick={() => setChoix(false)} className="ml-auto text-[13px] text-[var(--vz-muted)] underline hover:text-[var(--vz-text)]">Annuler</button>
          </div>
        </div>
      )}
      {etape.statut === "valide" && (
        <div className="flex items-center justify-between gap-2 text-[13.5px] text-[var(--vz-ok)]">
          <span className="flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4" /> {etape.id === "mails" ? "Message envoyé" : "Validé"}</span>
          <span className="flex items-center gap-4">
            {compact && etape.apercus.length > 0 && <button type="button" onClick={() => setDeplie(true)} className="text-[13px] text-[var(--vz-muted)] underline hover:text-[var(--vz-text)]">Voir les aperçus ({etape.apercus.length})</button>}
            <button type="button" onClick={onCorriger} className="text-[13px] text-[var(--vz-muted)] underline hover:text-[var(--vz-text)]">Demander une modification</button>
          </span>
        </div>
      )}
      {etape.id === "fab" && etape.statut === "valide" && vz && !verif && !vz.direct && (
        <button type="button" disabled={vz.lancement} onClick={() => vz.lancer()} className={BOUTON_PRINCIPAL + " self-start min-h-[40px] text-[14px]"}>{vz.lancement ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />} Passer le dossier dans VérifIzy</button>
      )}
      {etape.id === "fab" && vz?.besoin && (
        // lancement refusé : ce qu'il faut décider (rien n'est deviné à ta place)
        <div className="flex flex-col gap-2 rounded-xl border border-[var(--vz-ale-bord)] bg-[var(--vz-ale-bg)] p-3">
          <p className="m-0 flex items-start gap-2 text-[14px]"><AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-[var(--vz-ale)]" /> {vz.besoin.message}</p>
          <div className="flex flex-wrap gap-2">
            {vz.besoin.raison === "sans_devis" && <button type="button" disabled={vz.lancement} onClick={() => vz.lancer(true)} className={BOUTON_PRINCIPAL + " min-h-[38px] text-[14px]"}><ShieldCheck className="w-4 h-4" /> Vérifier sans devis</button>}
            <button type="button" onClick={vz.ouvrir} className={BOUTON_SECONDAIRE + " min-h-[38px] text-[14px]"}><ExternalLink className="w-4 h-4" /> {vz.besoin.raison === "sans_devis" ? "Déposer le devis dans VérifIzy" : "Ouvrir VérifIzy"}</button>
          </div>
        </div>
      )}
      {etape.id === "fab" && vz?.direct && !vz.direct.rapport && vz.enAttenteDossizy && (
        // points partis en correction : le panneau se replie, VérifIzy reprendra seul quand la FAB corrigée sera représentée
        <div className="flex items-center gap-2 rounded-xl border border-[var(--vz-que-bord)] bg-[var(--vz-que-bg)] px-3 py-2.5 text-[13.5px]">
          <Hourglass className="w-4 h-4 shrink-0 text-[var(--vz-que)]" />
          <span className="flex-1">VérifIzy attend ta correction : il reprendra seul, avec tes réponses, dès que DossIzy représentera les fichiers de FAB.</span>
          <button type="button" onClick={vz.ouvrir} className="text-[13px] text-[var(--vz-muted)] underline hover:text-[var(--vz-text)]">Ouvrir dans VérifIzy</button>
        </div>
      )}
      {etape.id === "fab" && vz?.direct && !vz.direct.rapport && !vz.enAttenteDossizy && (
        // analyse en direct : les mêmes écrans que l'onglet VérifIzy (progression, déjà repéré, questions)
        <div className="flex flex-col gap-2">
          <EcranAnalyse compact titre="VérifIzy vérifie les fichiers" progression={vz.direct.progression} occupe={vz.direct.occupe}
            attente={vz.direct.attente} bilan={vz.direct.bilan} onRepondre={vz.repondre} onCibler={vz.cibler}
            onEnvoyerDossizy={vz.direct.bilan && vz.direct.attente ? (reponses, precision) => {
              const d = vz.direct!;
              vz.envoyerPoints(texteCorrectionsBilan(d.bilan!, d.attente!.questions.map((q, i) => ({ question: q.question, reponse: reponses[i] ?? "" })), precision),
                { conversationId: d.conversationId, reponses, precision });
            } : undefined} />
          <div className="flex flex-wrap items-center gap-2">
            {!vz.direct.attente && vz.direct.bilan && vz.direct.bilan.erreurs.length + vz.direct.bilan.alertes.length + vz.direct.bilan.remarques.length > 0 && (
              <button type="button" disabled={envoi} onClick={() => vz.envoyerPoints(texteCorrectionsBilan(vz.direct!.bilan!))} className={BOUTON_SECONDAIRE + " min-h-[38px] text-[14px]"}><Send className="w-4 h-4" /> Envoyer ces points à DossIzy</button>
            )}
            <button type="button" onClick={vz.ouvrir} className="ml-auto text-[13px] text-[var(--vz-muted)] underline hover:text-[var(--vz-text)]">Ouvrir dans VérifIzy</button>
          </div>
        </div>
      )}
      {etape.id === "fab" && verif?.etat === "a_corriger" && verif.points.length > 0 && onCorrectionsVerif && !attente && etape.statut !== "a_corriger" && !(vz?.direct && !vz.direct.rapport) && (
        // liaison VérifIzy → DossIzy : les points du rapport, et l'envoi à l'IA en un clic (texte exact, pas une capture)
        <div className="flex flex-col gap-2 rounded-xl border border-[var(--vz-err-bord)] bg-[var(--vz-err-bg)] p-3">
          <p className="m-0 flex items-center gap-2 text-[14px] font-semibold"><AlertTriangle className="w-4 h-4 text-[var(--vz-err)]" /> VérifIzy a relevé {verif.points.length} point{verif.points.length > 1 ? "s" : ""} à reprendre</p>
          <ul className="m-0 pl-0 list-none flex flex-col gap-1.5">
            {verif.points.map((p, i) => (
              <li key={i} className="flex items-start gap-2 text-[13.5px] leading-snug [overflow-wrap:anywhere]">
                <span className={`shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-bold ${NIVEAU_POINT[p.niveau]}`}>{LIBELLE_POINT[p.niveau]}</span>
                <span>{p.titre}{p.detail ? <span className="text-[var(--vz-muted)]"> — {p.detail}</span> : null}</span>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2 pt-1">
            <button type="button" disabled={envoi} onClick={onCorrectionsVerif} className={BOUTON_PRINCIPAL + " min-h-[40px] text-[14px]"}><Send className="w-4 h-4" /> Envoyer les corrections à DossIzy</button>
            {vz && <button type="button" onClick={vz.ouvrir} className={BOUTON_SECONDAIRE + " min-h-[40px] text-[14px]"}><ShieldCheck className="w-4 h-4" /> Voir le rapport</button>}
          </div>
          <p className="m-0 text-[12.5px] text-[var(--vz-muted)]">Le message est préparé dans la zone de saisie : ajoute ta décision sur ce que tu dois trancher, puis envoie.</p>
        </div>
      )}
      {etape.statut === "a_corriger" && !attente && <p className="m-0 text-[13.5px] text-[var(--vz-err)]">Correction envoyée : DossIzy reprend ce livrable.</p>}
    </div>
  );
}

/** Texte d'un envoi FreshProcess : carte à part (enveloppe, bord accent, police du texte à copier), à coller à la place de « Bonjour, / Veuillez trouver ci-joint, votre BAT. » */
function CarteMail({ m, onEnvoye }: { m: { txt: string; destinataire: string; fichier: string | null; quand: string | null }; onEnvoye?: () => Promise<unknown> }) {
  const [copie, setCopie] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const copier = async () => {
    try { await copierPourFreshProcess(m.txt); setCopie(true); setTimeout(() => setCopie(false), 2000); }
    catch { toast.error("Copie impossible : sélectionne le texte à la main"); }
  };
  return (
    <div className="w-full max-w-[680px] rounded-2xl rounded-tl-md border-2 border-dashed border-[var(--vz-accent-hi)] bg-[var(--bz-accent-bg)] p-4 flex flex-col gap-2.5">
      <div className="flex items-start justify-between gap-3">
        <span className="flex flex-col gap-0.5 min-w-0">
          <span style={SORA} className="flex items-center gap-2 text-[15px] font-semibold"><Mail className="w-[18px] h-[18px] text-[var(--vz-accent-hi)]" /> Texte à envoyer · {m.destinataire}</span>
          <span className="text-[12.5px] text-[var(--vz-muted)]">{[m.fichier, m.quand].filter(Boolean).join(" · ")}{m.fichier || m.quand ? " · " : ""}remplace « Bonjour, Veuillez trouver ci-joint, votre BAT. » dans FreshProcess</span>
        </span>
        <button type="button" onClick={() => void copier()} className={PETIT_BOUTON + " shrink-0"}>{copie ? <><Check className="w-4 h-4" /> Copié</> : <><Copy className="w-4 h-4" /> Copier</>}</button>
      </div>
      <div className="rounded-xl bg-[var(--vz-surface)] border border-[var(--vz-border)] px-4 py-3 text-[14.5px] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere] select-text" onCopy={surCopieFreshProcess}>{m.txt}</div>
      {/* texte envoyé (réponse, question reposée au client…) : le dossier repasse en « Attente retour client » en un clic (Jordan, 16/12/2026) */}
      {onEnvoye && (
        <button type="button" disabled={envoi} onClick={() => { setEnvoi(true); void onEnvoye().finally(() => setEnvoi(false)); }}
          title="Tu as envoyé ce message : le dossier repasse en « Attente retour client » (relances comptées à partir d'aujourd'hui)"
          className={BOUTON_PRINCIPAL + " self-start min-h-[38px] text-[14px]"}>{envoi ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Message envoyé : en attente du client</button>
      )}
    </div>
  );
}

/** Avancement du travail de DossIzy : une ligne (la dernière étape), le détail se déplie (rien n'est retiré) */
function Suivi({ lignes }: { lignes: Array<{ t: string; txt: string; etape: string | null }> }) {
  const [ouvert, setOuvert] = useState(false);
  const derniere = lignes[lignes.length - 1];
  return (
    <div className="self-start ml-12 max-w-[680px] flex flex-col gap-1">
      <button type="button" onClick={() => setOuvert(!ouvert)} aria-expanded={ouvert}
        className={`${APPUI} flex items-center gap-2 rounded-lg px-2 py-1 text-left text-[12.5px] text-[var(--vz-muted)] hover:text-[var(--vz-text)] hover:bg-[var(--vz-surface2)]`}>
        <ChevronDown className={`w-3.5 h-3.5 shrink-0 transition-transform ${ouvert ? "rotate-180" : ""}`} />
        <span className="truncate">{lignes.length > 1 ? `Avancement (${lignes.length} étapes) · ` : "Avancement · "}{derniere.txt}</span>
        <span className="shrink-0">{quand(derniere.t)}</span>
      </button>
      {ouvert && (
        <ul className="m-0 ml-5 pl-3 border-l border-[var(--vz-border)] list-none flex flex-col gap-1">
          {lignes.map((l) => <li key={l.t} className="text-[12.5px] text-[var(--vz-muted)] whitespace-pre-wrap [overflow-wrap:anywhere]">{quand(l.t)} · {l.etape ? titreEtape(l.etape) + " · " : ""}<TexteLiens texte={l.txt} /></li>)}
        </ul>
      )}
    </div>
  );
}

function Bulle({ de, children, t, entete }: { de: "claude" | "moi"; children: React.ReactNode; t: string; entete?: boolean }) {
  if (de === "moi") return (
    <div className="flex flex-col items-end gap-1 pl-16">
      <div className="max-w-[640px] rounded-2xl rounded-br-md bg-[var(--bz-accent-bg)] border border-[var(--bz-accent-bord)] px-4 py-2.5 text-[14.5px] leading-relaxed">{children}</div>
      <span className="text-[11.5px] text-[var(--vz-muted)]">{quand(t, true)}</span>
    </div>
  );
  return (
    <div className="flex items-start gap-3 pr-16">
      {entete ? <AvatarClaude /> : <span className="w-8 shrink-0" />}
      <div className="flex flex-col gap-1 min-w-0 flex-1">
        {entete && <span className="text-[12px] font-semibold text-[var(--vz-muted)]">DossIzy · {quand(t, true)}</span>}
        {children}
      </div>
    </div>
  );
}

// =================================================================== conversation d'un dossier
function Conversation({ id, onEtat, onLivrables, archive, attente, resume, onArchive, onCompte }: { id: string; onCompte: () => void; onEtat: (etat: EtatSession) => void; onLivrables: () => void; archive: boolean; attente: boolean; resume?: ResumeSession; onArchive: (retourAccueil?: boolean) => void }) {
  const [etat, setEtat] = useState<EtatSession | null>(null);
  const moi = useAuthStore((st) => st.profile?.id ?? null);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [suivi, setSuivi] = useState<Record<string, string>>({});   // mises à jour de Mes Dossiers déjà traitées
  const enCours = useRef(new Set<string>());
  const [nomEdite, setNomEdite] = useState<string | null>(null);   // renommage du dossier en cours
  // renomme dans DossIzy et, si le dossier est lié à un de tes dossiers, dans « Mes Dossiers »
  const renommer = async () => {
    const nom = (nomEdite ?? "").trim();
    if (!nom || !etat) return;
    try {
      await renommerSession(id, nom);
      const did = etat.demande.dossier.id;
      if (did && moi) {
        try { await renommerDossier(did, moi, nom); void queryClient.invalidateQueries({ queryKey: ["dossiers"] }); }
        catch (err) { toast.error(`Mes Dossiers non renommé : ${String(err instanceof Error ? err.message : err)}`); }
      }
      toast.success("Dossier renommé"); setNomEdite(null); await charger();
    } catch (err) { toast.error(String(err)); }
  };
  // change le dossier client : DossIzy rangera (et pourra écrire) dans celui-ci à sa prochaine reprise
  const appliquerChemin = async (chemin: string): Promise<boolean> => {
    if (!etat) return false;
    try {
      const c = await changerChemin(id, chemin);
      const did = etat.demande.dossier.id;
      if (did) memoriserChemin(did, c);
      toast.success(`Dossier client : ${c}`);
      await charger();
      return true;
    } catch (err) { toast.error(String(err)); return false; }
  };
  const choisirChemin = async (): Promise<string | null> => {
    const c = await choisirDossier({ directory: true, defaultPath: etat?.demande.dossier.chemin || racineServeur(), title: "Dossier client sur le serveur" });
    return typeof c === "string" ? c : null;
  };
  const [texte, setTexte] = useState("");
  const [photos, setPhotos] = useState<string[]>([]);
  const [fichiers, setFichiers] = useState<string[]>([]);   // pièces jointes qui ne sont pas des photos (SVG, PDF, .ai…)
  const [cible, setCible] = useState<string | null>(null);   // livrable visé par une correction
  const [envoi, setEnvoi] = useState(false);
  const [refab, setRefab] = useState(false);   // cadre « Refabrication » ouvert
  const [depot, setDepot] = useState(false);
  const [zoom, setZoom] = useState<{ liste: string[]; i: number } | null>(null);
  const [reponses, setReponses] = useState<Record<string, string>>({});
  const [mention, setMention] = useState<{ debut: number; requete: string; i: number } | null>(null);   // « @livrable » en cours de saisie
  const fil = useRef<HTMLDivElement>(null);
  const saisie = useRef<HTMLTextAreaElement>(null);
  const champPhoto = useRef<HTMLInputElement>(null);
  const enBas = useRef(true);

  const [claude, setClaude] = useState<EtatClaude | null>(null);
  const charger = useCallback(async () => {
    try {
      const [e, c, sv] = await Promise.all([lireSession(id), etatClaude(id).catch(() => null), suiviLire(id).catch(() => ({}))]);
      setEtat(e); setClaude(c); onEtat(e); setSuivi(sv);
    } catch (err) { toast.error(String(err)); }
  }, [id, onEtat]);
  useEffect(() => { void charger(); const t = setInterval(() => void charger(), 2000); return () => clearInterval(t); }, [charger]);

  // « Mes Dossiers » : les commentaires proposés par l'IA s'écrivent tout seuls (une fois chacun), sur un dossier lié qui est le mien
  const dossierLie = etat?.demande.dossier.id ?? null;
  useEffect(() => {
    if (!etat || !dossierLie || !moi) return;
    for (const j of etat.session?.journal ?? []) {
      if (j.type !== "maj_dossier" || !j.commentaire) continue;
      const cle = `${j.t}|commentaire`;
      if (suivi[cle] || enCours.current.has(cle)) continue;
      enCours.current.add(cle);
      void ajouterCommentaire(dossierLie, moi, j.commentaire)   // même style que les notes de l'équipe (« [date] BAT V1 envoyé »), sans préfixe
        .then(() => suiviNoter(id, cle, "applique"))
        .catch((err) => { toast.error(`Mes Dossiers : ${String(err instanceof Error ? err.message : err)}`); return suiviNoter(id, cle, "refuse"); })
        .then(() => { void queryClient.invalidateQueries({ queryKey: ["dossiers"] }); return suiviLire(id).then(setSuivi); })
        .finally(() => enCours.current.delete(cle));
    }
  }, [etat, dossierLie, moi, suivi, id, queryClient]);
  const appliquerProposition = async (x: { t: string; statut: string | null; bat_envoye: boolean }, appliquer: boolean) => {
    const cle = `${x.t}|proposition`;
    try {
      if (appliquer) {
        if (!dossierLie || !moi) throw new Error("ce dossier n'est pas lié à Mes Dossiers (panneau de droite)");
        if (x.bat_envoye) await batEnvoye(dossierLie, moi);
        if (x.statut) await changerStatut(dossierLie, moi, x.statut);
        toast.success("Mes Dossiers mis à jour");
      }
      await suiviNoter(id, cle, appliquer ? "applique" : "ignore");
      void queryClient.invalidateQueries({ queryKey: ["dossiers"] });
      setSuivi(await suiviLire(id));
    } catch (err) { toast.error(`Mes Dossiers : ${String(err instanceof Error ? err.message : err)}`); }
  };
  const elements = useMemo(() => (etat ? construireFil(etat, claude?.tours ?? [], attente) : []), [etat, claude?.tours, attente]);
  const dernierMail = elements.map((x) => x.k).lastIndexOf("mail");   // seul le dernier texte à envoyer propose « Message envoyé »
  // dernier envoi validé par le graphiste (livrable « Message FreshProcess ») : un texte plus récent est une réponse à envoyer
  const envoiValide = [...(etat?.session?.journal ?? [])].reverse().find((j) => j.par === "jordan" && j.etape === "mails")?.t ?? "";
  // validations / corrections envoyées que l'IA n'a pas encore lues : la carte du livrable l'affiche tout de suite (sinon les
  // boutons restent là plusieurs minutes et on reclique)
  const enAttente = useMemo(() => {
    const m = new Map<string, "validation" | "correction">();
    for (const e of etat?.entrees ?? []) if (!e.lue && e.etape && (e.type === "validation" || e.type === "correction")) m.set(e.etape, e.type);
    return m;
  }, [etat?.entrees]);
  // reste collé en bas quand de nouveaux messages arrivent (sauf si on est remonté lire l'historique)
  useEffect(() => { const f = fil.current; if (f && enBas.current) f.scrollTop = f.scrollHeight; }, [elements.length, etat?.session?.maj, cible, photos.length]);

  const envoyer = async (e: { type: TypeEntree; etape?: string; question?: string; texte?: string; photos?: string[] }, ok?: string, immediat = false) => {
    setEnvoi(true);
    try { const eid = await envoyerEntree(id, e); if (immediat) await envoyerMaintenant(id, [eid]); if (ok) toast.success(ok); enBas.current = true; reveiller(); await charger(); return true; }
    catch (err) { toast.error(String(err)); return false; } finally { setEnvoi(false); }
  };
  // « Coller » une capture n'importe où dans la conversation : elle est jointe au prochain message (la zone de saisie gère son propre collage)
  useEffect(() => {
    const coller = (e: ClipboardEvent) => {
      const cible = e.target as HTMLElement | null;
      if (cible && (cible.id === "at-saisie" || cible.closest("[data-collage-local]"))) return;
      if (refab) return;   // cadre « Refabrication » ouvert : c'est lui qui prend les captures collées
      const f = Array.from(e.clipboardData?.files ?? []);
      if (!f.length) return;
      e.preventDefault();
      void ajouterPhotos(f);
    };
    window.addEventListener("paste", coller);
    return () => window.removeEventListener("paste", coller);
  });
  // photos (PNG, JPEG…) montrées dans le fil ; tout autre fichier (SVG, PDF, .ai, .eps…) part dans les pièces de la session
  const ajouterPhotos = async (liste: FileList | File[] | null) => {
    const tous = Array.from(liste ?? []);
    if (!tous.length) return;
    setEnvoi(true);
    try {
      const noms: string[] = [], pj: string[] = [];
      for (const f of tous) { if (estImage(f)) noms.push(await deposerPhoto(id, f)); else pj.push(await deposerPiece(id, f)); }
      if (noms.length) setPhotos((p) => [...p, ...noms]);
      if (pj.length) setFichiers((p) => [...p, ...pj]);
      saisie.current?.focus();
    } catch (err) { toast.error("Fichier non déposé : " + String(err)); } finally { setEnvoi(false); }
  };
  // « Envoyer immédiatement » (Jordan, 14/12/2026) : l'IA le reçoit entre deux actions, sans attendre la fin de son tour
  const transmettre = async (eid: string) => {
    try { await envoyerMaintenant(id, [eid]); await charger(); } catch (err) { toast.error(String(err)); }
  };
  const envoyerSaisie = async (immediat = false) => {
    if (!texte.trim() && !photos.length && !fichiers.length) return;
    const type: TypeEntree = cible ? "correction" : photos.length && !texte.trim() && !fichiers.length ? "photo" : "message";
    const joints = fichiers.length ? `${texte.trim() ? "\n\n" : ""}Fichiers joints (dossier « pieces » de la session) : ${fichiers.join(" ; ")}` : "";
    if (livrablesCites(texte).includes("bat_definitif") && !/[a-z]:[\/]|\\/i.test(texte) && !photos.length && !etat?.session?.etapes.find((x) => x.id === "bat_definitif")?.active) {
      toast.error("Pour le BAT définitif, donne le chemin de la VT complétée par le client (ou glisse ses photos)"); return;
    }
    // « @BAT mairie » : chaque livrable cité qui n'est pas encore au dossier y est ajouté (comme « Demander »), puis le message part
    for (const etape of livrablesCites(texte)) {
      if (etat?.session?.etapes.find((x) => x.id === etape)?.active) continue;
      try { await envoyerEntree(id, { type: "demande", etape }); } catch (err) { toast.error(String(err)); return; }
    }
    if (await envoyer({ type, etape: cible ?? undefined, texte: texte.trim() + joints, photos }, undefined, immediat)) {
      if (type === "correction" && cible === "fab" && lienVerif.current)
        ajouterAttenteDossizy({ ...lienVerif.current, sessionId: id, depuis: new Date().toISOString() });
      lienVerif.current = null;
      setTexte(""); setPhotos([]); setFichiers([]); setCible(null); setMention(null);
    }
  };
  const proposes = mention ? ETAPES_ATELIER.filter((d) => !("bientot" in d && d.bientot) && !estCachee(d.id) && d.titre.toLowerCase().includes(mention.requete.toLowerCase())) : [];
  const suivreMention = (valeur: string, curseur: number) => {
    const m = /(^|\s)@([^@\n]{0,24})$/.exec(valeur.slice(0, curseur));
    setMention(m ? { debut: curseur - m[2].length - 1, requete: m[2], i: 0 } : null);
  };
  const choisirLivrable = (idEtape: IdEtape) => {
    if (!mention) return;
    const fin = mention.debut + 1 + mention.requete.length, ajout = `@${titreEtape(idEtape)} `;
    const v = texte.slice(0, mention.debut) + ajout + texte.slice(fin);
    setTexte(v); setMention(null);
    setTimeout(() => { const t = saisie.current; if (t) { t.focus(); const c = mention.debut + ajout.length; t.setSelectionRange(c, c); } }, 0);
  };
  const corriger = (etape: string) => { setCible(etape); setTimeout(() => saisie.current?.focus(), 0); };
  // « Dossier client » : la copie locale de travail tant que le rangement n'est pas fait, le serveur ensuite
  const [dossierClient, setDossierClient] = useState<{ chemin: string; serveur: boolean } | null>(null);
  const majSession = etat?.session?.maj;
  useEffect(() => { invoke<{ chemin: string; serveur: boolean }>("atelier_dossier_client", { id }).then(setDossierClient).catch(() => setDossierClient(null)); }, [id, majSession]);

  const verif = useVerification(etat);   // avant le retour anticipé : un hook ne se saute jamais
  // VérifIzy piloté d'ici (alpha) : l'analyse publiée par l'onglet VérifIzy, si c'est celle de ce dossier
  const etatDirect = useVerifizyDirect((st) => st.etat);
  const [lancementVerif, setLancementVerif] = useState(false);
  const [besoinVerif, setBesoinVerif] = useState<PiloteVerif["besoin"]>(null);
  const attentesDossizy = useVerifizyDirect((st) => st.attentesDossizy);
  // points d'une analyse préparés en correction : quand le message part, la vérification attend la FAB corrigée
  const lienVerif = useRef<{ conversationId: string; reponses: string[]; precision: string } | null>(null);
  const [misEnAttente, setMisEnAttente] = useState(false);   // « En attente du client » de l'en-tête en cours
  if (!etat) return <div className="flex-1 grid place-items-center text-[var(--vz-muted)]"><Loader2 className="w-5 h-5 animate-spin" /></div>;
  const s = etat.session;
  const actif = !!claude?.actif, tours = claude?.tours ?? [];
  const g = actif ? { libelle: "DossIzy travaille", ton: "travail" as const } : etatGlobal(etat);
  const nonLues = etat.entrees.filter((e) => !e.lue).length;
  const questionsOuvertes = elements.flatMap((x) => (x.k === "question" && x.reponse === null ? [x.q] : []));
  const relancer = async () => { try { await lancerClaude(id); toast.success("DossIzy est relancé"); await charger(); } catch (err) { toast.error(String(err)); } };
  const arreter = async () => { try { await arreterClaude(id); toast.success("DossIzy est arrêté"); await charger(); } catch (err) { toast.error(String(err)); } };
  const cheminPhoto = (nom: string) => `${etat.dossier}\\photos\\${nom}`;
  // FAB validée = dossier terminé : la carte de fin propose VérifIzy puis l'archivage (Jordan, 26/11/2026)
  const derniereFab = derniereVersion(s, "fab");
  const fabFaite = !!derniereFab?.active && derniereFab.statut === "valide";
  // tâche FreshProcess « Préparation des fichiers » : préparée par DossIzy APRÈS VérifIzy conforme (Jordan, 16/12/2026)
  const fpPrep = preparationFp(resume);
  const fpDepuis = preparationEnCoursFp(resume);   // minutes depuis le signal « VérifIzy conforme », sans résultat
  // en attente de DossIzy : avant le signal, ou signal parti depuis moins de 20 min ; au-delà, la tâche est à faire à la main
  const fpEnAttente = !!resume && !fpPrep && (attendPreparationFp(resume) || (fpDepuis !== null && fpDepuis < 20));
  const fpManque = !!resume && !fpPrep && fpDepuis !== null && fpDepuis >= 20;
  // VérifIzy : lancé et suivi d'ici, sans changer d'onglet (alpha) ; son rapport revient aussi ici (useVerification)
  const cheminVerif = dossierAVerifier(etat);
  const direct = etatDirect && memeChemin(etatDirect.chemin, cheminVerif) ? etatDirect : null;
  const ouvrirVerif = () => ouvrirVerifizy(navigate, etat);
  const lancerVerif = async (sansDevis = false) => {
    setLancementVerif(true); setBesoinVerif(null);
    try {
      const m = await moteurVerifizy();
      if (!m) { setBesoinVerif({ raison: "indisponible", message: "VérifIzy ne répond pas : ouvre-le une fois, puis réessaie." }); return; }
      const r = await m.lancer({ chemin: cheminVerif, dossierId: etat.demande.dossier.id ?? null, nom: etat.demande.dossier.nom, sansDevis });
      if ("raison" in r) setBesoinVerif({ raison: r.raison, message: r.message });
    } catch (e) { setBesoinVerif({ raison: "erreur", message: String(e) }); }
    finally { setLancementVerif(false); }
  };
  const preparerCorrection = (t: string, lien?: { conversationId: string; reponses: string[]; precision: string }) => {
    lienVerif.current = lien ?? null;
    setCible("fab"); setTexte(t);
    setTimeout(() => { const z = saisie.current; if (z) { z.focus(); z.setSelectionRange(z.value.length, z.value.length); z.scrollTop = z.scrollHeight; } }, 0);
  };
  const vz: PiloteVerif = {
    direct, lancement: lancementVerif, besoin: besoinVerif, lancer: (sd) => void lancerVerif(sd), ouvrir: ouvrirVerif,
    repondre: (r, p) => useVerifizyDirect.getState().moteur?.repondre(r, p), cibler: (c) => useVerifizyDirect.getState().moteur?.cibler(c),
    envoyerPoints: preparerCorrection,
    enAttenteDossizy: !!direct && !!attentesDossizy[direct.conversationId],
  };
  const verifierFab = () => (verif ? ouvrirVerif() : void lancerVerif());

  return (
    <section className="relative flex-1 min-w-0 h-full flex flex-col"
      onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDepot(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDepot(false); }}
      onDrop={(e) => { e.preventDefault(); setDepot(false); if (!refab) void ajouterPhotos(e.dataTransfer.files); }}>
      <header className="flex items-center gap-3 px-6 py-3.5 border-b border-[var(--vz-border)]">
        <div className="flex-1 min-w-0">
          {nomEdite === null ? (
            <h1 style={SORA} className="m-0 flex items-center gap-2 text-[20px] font-bold tracking-[-0.4px] min-w-0">
              <span className="truncate">{etat.demande.dossier.nom}</span>
              <button type="button" onClick={() => setNomEdite(etat.demande.dossier.nom)} title="Renommer le dossier" aria-label="Renommer le dossier"
                className={`${APPUI} shrink-0 grid place-items-center w-7 h-7 rounded-md text-[var(--vz-muted)] hover:text-[var(--vz-text)] hover:bg-[var(--vz-surface2)]`}><PencilLine className="w-4 h-4" /></button>
            </h1>
          ) : (
            <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); void renommer(); }}>
              <label htmlFor="at-nom-dossier" className="sr-only">Nom du dossier</label>
              <input id="at-nom-dossier" autoFocus value={nomEdite} onChange={(e) => setNomEdite(e.target.value)} className={CHAMP + " py-1.5 text-[16px] font-semibold"} />
              <button type="submit" className={BOUTON_PRINCIPAL + " min-h-[36px] px-3 text-[13px]"}><Check className="w-4 h-4" /> Enregistrer</button>
              <button type="button" onClick={() => setNomEdite(null)} className={PETIT_BOUTON}>Annuler</button>
            </form>
          )}
          <span className="flex items-center gap-2 min-w-0 text-[12px] text-[var(--vz-muted)]">
            <span className="truncate" style={MONO} title={etat.demande.dossier.chemin}>{etat.demande.dossier.chemin || "Dossier client à choisir"}</span>
            <button type="button" disabled={actif} onClick={() => void choisirChemin().then((c) => { if (c) void appliquerChemin(c); })}
              title={actif ? "DossIzy travaille : attends qu'il ait fini, ou arrête-le" : "Choisir un autre dossier client sur le serveur"}
              className={`${APPUI} shrink-0 rounded-md px-1.5 py-0.5 underline hover:text-[var(--vz-text)] hover:bg-[var(--vz-surface2)] disabled:opacity-50 disabled:no-underline`}>Changer</button>
          </span>
        </div>
        <span className={`hidden md:inline-flex rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${g.ton === "valider" || g.ton === "question" ? "bg-[var(--vz-ale-bg)] text-[var(--vz-ale)]" : g.ton === "fini" ? "bg-[var(--vz-ok-bg)] text-[var(--vz-ok)]" : "bg-[var(--bz-accent-bg)] text-[var(--vz-accent-hi)]"}`}>{attente && !archive && !actif ? (resume && enMairie(resume) ? "Attente mairie" : "Attente client") : g.libelle}</span>
        {/* repasser le dossier en « Attente retour client » à la main, à tout moment (Jordan, 16/12/2026 : question reposée au
            client en cours de route, le dossier ne pouvait plus y retourner seul) */}
        {!attente && !archive && !actif && (
          <button type="button" disabled={misEnAttente} onClick={() => { setMisEnAttente(true); void mettreEnAttenteClient(id, moi, queryClient, etat.demande.dossier.nom).then(() => onArchive()).finally(() => setMisEnAttente(false)); }}
            title="Le dossier attend une réponse du client : il passe dans « Attente retour client » (relances comptées à partir de maintenant)" className={PETIT_BOUTON}>
            {misEnAttente ? <Loader2 className="w-4 h-4 animate-spin" /> : <Hourglass className="w-4 h-4" />} En attente du client</button>
        )}
        {actif && <button type="button" onClick={() => void arreter()} className={PETIT_BOUTON} title="Arrêter DossIzy sur ce dossier (il reprendra à ta prochaine action)"><Square className="w-3.5 h-3.5" /> Arrêter DossIzy</button>}
        <button type="button" disabled={!dossierClient?.chemin} onClick={() => dossierClient?.chemin && void invoke("batizy_ouvrir", { chemin: dossierClient.chemin })}
          title={dossierClient?.chemin ? dossierClient.chemin : "Pas encore créé : DossIzy le crée au rangement sur le serveur"} className={PETIT_BOUTON}>
          <FolderOpen className="w-4 h-4" /> Dossier client {dossierClient?.chemin ? <span className="font-normal text-[var(--vz-muted)]">({dossierClient.serveur ? "serveur" : "local"})</span> : null}</button>
        <button type="button" onClick={onLivrables} className={`xl:hidden ${PETIT_BOUTON}`}><PanelRight className="w-4 h-4" /> Livrables</button>
      </header>

      <div ref={fil} onScroll={(e) => { const f = e.currentTarget; enBas.current = f.scrollHeight - f.scrollTop - f.clientHeight < 80; }}
        className="flex-1 overflow-y-auto px-6 py-6 flex flex-col gap-4">
        {elements.map((x, i) => {
          const prec = elements[i - 1];
          const entete = !(prec && (prec.k === "claude" || prec.k === "livrable" || prec.k === "question"));
          if (x.k === "demande") return (
            <Bulle key="demande" de="moi" t={x.t}>
              <p className="m-0 font-semibold">Dossier confié à DossIzy</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {etat.demande.etapes.map((eid) => <span key={eid} className="rounded-md bg-[var(--vz-surface)] px-2 py-0.5 text-[12.5px]">{titreEtape(eid)}</span>)}
              </div>
              {etat.demande.consignes && <p className="m-0 mt-2 whitespace-pre-wrap [overflow-wrap:anywhere]"><TexteLiens texte={etat.demande.consignes} /></p>}
            </Bulle>
          );
          if (x.k === "systeme") return <div key={`s${i}`} className="self-center text-[12px] text-[var(--vz-muted)] rounded-full border border-[var(--vz-border)] px-3 py-1">{x.txt} · {quand(x.t, true)}</div>;
          if (x.k === "claude") return (
            <Bulle key={`c${i}`} de="claude" t={x.t} entete={entete}>
              <div className="self-start rounded-2xl rounded-tl-md bg-[var(--vz-surface)] border border-[var(--vz-border)] px-4 py-2.5 text-[14.5px] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere] max-w-[680px]">
                {x.etape && <span className="mr-2 rounded-md bg-[var(--vz-surface2)] px-1.5 py-0.5 text-[11.5px] font-semibold text-[var(--vz-muted)]">{titreEtape(x.etape)}</span>}<TexteLiens texte={x.txt} />
              </div>
            </Bulle>
          );
          if (x.k === "suivi") return <Suivi key={`v${i}`} lignes={x.lignes} />;
          // FAB validée mais DossIzy travaille encore (tâche « Préparation des fichiers » dans FreshProcess : note, BAT déposé, Fait) :
          // pas encore « à archiver » (Jordan, 16/12/2026)
          if (x.k === "fin" && fabFaite && !archive && actif) return (
            <div key="fin" className={`${CARTE} self-center w-full max-w-[680px] p-4 flex flex-col gap-2 border-[var(--bz-accent-bord)]`}>
              <p className="m-0 flex items-center gap-2 text-[15px] font-semibold"><Loader2 className="w-5 h-5 animate-spin text-[var(--vz-accent-hi)]" /> La FAB est terminée : DossIzy finit le nécessaire avant l'archivage.</p>
              <p className="m-0 text-[13.5px] text-[var(--vz-muted)]">Dans FreshProcess : note avec le chemin du dossier FAB, dernier BAT déposé sur la tâche « Préparation des fichiers », puis tâche passée en Fait. Tu pourras archiver le dossier dès qu'il aura fini.</p>
            </div>
          );
          if (x.k === "fin" && fabFaite && !archive) return (
            <div key="fin" className={`${CARTE} self-center w-full max-w-[680px] p-4 flex flex-col gap-3 border-[var(--vz-ok)]`}>
              <p className="m-0 flex items-center gap-2 text-[15px] font-semibold">
                {verifOk(verif) && fpEnAttente ? <Hourglass className="w-5 h-5 text-[var(--vz-accent-hi)]" /> : verifOk(verif) && ((fpPrep && fpPrep.resultat !== "fait") || fpManque) ? <AlertTriangle className="w-5 h-5 text-[var(--vz-ale)]" /> : verif?.etat === "a_corriger" ? <AlertTriangle className="w-5 h-5 text-[var(--vz-err)]" /> : verif && !verifOk(verif) ? <ShieldCheck className="w-5 h-5 text-[var(--vz-ale)]" /> : <CheckCircle2 className="w-5 h-5 text-[var(--vz-ok)]" />}
                {verifOk(verif) && fpEnAttente ? "La FAB est conforme dans VérifIzy : DossIzy va préparer la tâche FreshProcess « Préparation des fichiers »."
                  : verifOk(verif) && ((fpPrep && fpPrep.resultat !== "fait") || fpManque) ? "La FAB est conforme, mais la tâche FreshProcess « Préparation des fichiers » n'a pas pu être faite : fais-la à la main (voir le message de DossIzy)."
                  : verifOk(verif) ? `La FAB est terminée et vérifiée dans VérifIzy (${LIBELLE_VERIF[verif!.etat].toLowerCase()}) : le dossier est à archiver.`
                  : verif?.etat === "a_corriger" ? "La FAB est terminée, mais VérifIzy a trouvé des points à corriger."
                  : verif?.etat === "questions" ? "La FAB est terminée : VérifIzy attend tes réponses."
                  : verif?.etat === "en_cours" ? "La FAB est terminée : vérification VérifIzy en cours."
                  : "La FAB est terminée : passe-la dans VérifIzy, puis archive le dossier."}
              </p>
              <p className="m-0 text-[13.5px] text-[var(--vz-muted)]">Archiver ici archive aussi la vérification dans VérifIzy (et inversement). Le dossier reste consultable dans « Archivés ».</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={verifierFab} className={(verifOk(verif) ? BOUTON_SECONDAIRE : BOUTON_PRINCIPAL) + " min-h-[38px] text-[14px]"}><ShieldCheck className="w-4 h-4" /> {verif ? "Voir la vérification" : "Passer le dossier dans VérifIzy"}</button>
                <button type="button" disabled={verifOk(verif) && fpEnAttente} title={verifOk(verif) && fpEnAttente ? "DossIzy prépare d'abord la tâche FreshProcess (un dossier archivé ne serait plus repris)" : undefined}
                  onClick={() => void archiverAvecEnvoi(id, moi, queryClient).then((libere) => { if (libere !== null) onArchive(true); })} className={(verif && !verifOk(verif) ? BOUTON_SECONDAIRE : BOUTON_PRINCIPAL) + " min-h-[38px] text-[14px] disabled:opacity-50"}><Archive className="w-4 h-4" /> Archiver le dossier</button>
                <button type="button" onClick={() => { setTexte("@"); setMention({ debut: 0, requete: "", i: 0 }); setTimeout(() => saisie.current?.focus(), 0); }} className={BOUTON_SECONDAIRE + " min-h-[38px] text-[14px]"}><Plus className="w-4 h-4" /> Ajouter un livrable</button>
                {!refab && <button type="button" onClick={() => setRefab(true)} className={BOUTON_SECONDAIRE + " min-h-[38px] text-[14px]"}><Hammer className="w-4 h-4" /> Refabrication</button>}
              </div>
              {refab && <CadreRefab etat={etat} onFermer={() => setRefab(false)} onFait={() => { setRefab(false); onArchive(); void charger(); }} />}
            </div>
          );
          if (x.k === "fin") return (
            <div key="fin" className={`${CARTE} self-center w-full max-w-[680px] p-4 flex flex-col gap-3 border-[var(--vz-ok)]`}>
              <p className="m-0 flex items-center gap-2 text-[15px] font-semibold">{attente && !archive ? <Hourglass className="w-5 h-5 text-[var(--vz-accent-hi)]" /> : <CheckCircle2 className="w-5 h-5 text-[var(--vz-ok)]" />} {archive ? "Dossier terminé et archivé dans DossIzy." : attente && resume && enMairie(resume) ? <>BAT mairie envoyé : en attente de la mairie. <BadgeMairie r={resume} /></> : attente ? (attendVisite(etat.session) ? "BAT envoyé : en attente du client et de la visite technique." : "BAT envoyé au client : en attente de son retour.") : "Tous les livrables demandés sont validés."}</p>
              <p className="m-0 text-[13.5px] text-[var(--vz-muted)]">{archive
                ? "Il reste consultable ici (texte de la conversation). Ressors-le des archives pour lui demander un nouveau livrable, ou lance une refabrication si le client revient avec un nouveau dossier FreshProcess."
                : attente && resume && enMairie(resume)
                ? `La demande est en mairie${resume.mairie === "client" ? " (déposée par le client)" : resume.mairie === "nous" ? " (déposée par nous)" : ""} : pas de relance du client toutes les semaines, DossIzy te rappelle d'en demander des nouvelles au bout d'un mois, puis toutes les 3 semaines. Quand la mairie a répondu, colle sa réponse ici : DossIzy reprend le dossier.`
                : attente
                ? (attendVisite(etat.session) ? "Quand la visite technique est faite, envoie ici la VT remplie : DossIzy fera le BAT définitif. " : "") + "Quand le client répond, colle son retour ici (capture + demandes de modification) : DossIzy reprend le dossier et fait la nouvelle version (V2) à partir des fichiers rangés sur le serveur. Archive-le quand le dossier est fini (FAB faite)."
                : "Range-le sur le serveur, ajoute un livrable (« @ » dans le message), mets-le en attente du retour client ou archive-le dans DossIzy. Le dossier reste ouvert dans Mes Dossiers tant que tout n'est pas fabriqué : DossIzy y met seulement le bon statut."}</p>
              {attente && !archive && resume && (() => {
                const rl = etatRelance(resume);
                if (!rl) return null;
                const envoye = new Date(rl.depuis).toLocaleDateString("fr-FR", { day: "numeric", month: "long" });
                return (
                  <div className={`rounded-xl border px-3.5 py-3 flex flex-col gap-2 ${rl.due ? "border-[var(--vz-err-bord)] bg-[var(--vz-err-bg)]" : "border-[var(--vz-border)]"}`}>
                    <span className="text-[13.5px]"><b>{rl.mairie ? "BAT mairie" : "BAT"} envoyé le {envoye}</b> · J+{rl.jours} ouvré{rl.jours > 1 ? "s" : ""}
                      {rl.due ? ` · ${rl.numero === 1 ? "1re" : `${rl.numero}e`} ${rl.mairie ? "demande de nouvelles de la mairie" : "relance"} à faire${rl.appel ? " (un appel est conseillé)" : ""}` : infoRelance(resume) || reportEnCours(resume) ? "" : ` · ${rl.mairie ? "prochain point mairie" : "prochaine relance"} à J+${seuilRelance(resume, rl.numero)}`}</span>
                    {(() => { const i = infoRelance(resume); return i && !reportEnCours(resume) && <span className="flex flex-wrap items-center gap-1.5 text-[13.5px]"><CheckCircle2 className="w-4 h-4 shrink-0 text-[var(--vz-ok)]" /><span><b className="text-[var(--vz-ok)]">{i.fait}</b> · {i.suite}</span>
                      <button type="button" onClick={() => void annulerRelance(resume.id).then(() => { toast.success(`Dernière relance annulée${resume.demande.dossier.id ? " (pense à retirer son commentaire dans Mes Dossiers)" : ""}`); onArchive(); }).catch((e) => toast.error(String(e)))}
                        className={`${APPUI} ml-1 text-[12.5px] text-[var(--vz-muted)] underline underline-offset-2 hover:text-[var(--vz-text)]`}>Annuler (notée par erreur)</button></span>; })()}
                    <LigneReport r={resume} />
                    <div className="flex flex-wrap gap-2">
                      {/* demande déposée par nous : pas de texte pour le client (c'est nous qui suivons la mairie) */}
                      {!(rl.mairie && resume.mairie === "nous") && <button type="button" onClick={() => void copierRelance(resume)} className={PETIT_BOUTON}><Copy className="w-4 h-4" /> Copier un texte de relance</button>}
                      <button type="button" onClick={() => void noterRelance(resume, "mail", moi, queryClient).then(() => onArchive())} className={PETIT_BOUTON}><Mail className="w-4 h-4" /> {rl.mairie ? "Fait par mail" : "Relancé par mail"}</button>
                      <button type="button" onClick={() => void noterRelance(resume, "téléphonique", moi, queryClient).then(() => onArchive())} className={PETIT_BOUTON}><Phone className="w-4 h-4" /> {rl.mairie ? "Fait par téléphone" : "Relancé par téléphone"}</button>
                      <DecalerRelance r={resume} onFait={() => onArchive()} />
                    </div>
                    {/* correction à la main de la détection automatique (Jordan, 07/12/2026 : « un bouton c'est ok, mais ça doit être auto ») */}
                    <button type="button" onClick={() => void basculerMairie(resume, !rl.mairie, moi, queryClient).then(() => onArchive())}
                      className={`${APPUI} self-start inline-flex items-center gap-1.5 text-[12.5px] text-[var(--vz-muted)] underline-offset-2 hover:underline hover:text-[var(--vz-text)]`}>
                      <Building2 className="w-3.5 h-3.5" /> {rl.mairie ? "Ce n'est pas la mairie : on attend le client" : "Le dossier est en mairie : espacer les relances"}
                    </button>
                  </div>
                );
              })()}
              {archive ? (<>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => void archiverSession(id, false).then(() => { toast.success("Dossier ressorti des archives"); onArchive(); }).catch((e) => toast.error(String(e)))} className={BOUTON_SECONDAIRE + " min-h-[38px] text-[14px]"}><RotateCcw className="w-4 h-4" /> Ressortir des archives</button>
                  {!refab && <button type="button" onClick={() => setRefab(true)} className={BOUTON_SECONDAIRE + " min-h-[38px] text-[14px]"}><Hammer className="w-4 h-4" /> Refabrication</button>}
                </div>
                {refab && <CadreRefab etat={etat} onFermer={() => setRefab(false)} onFait={() => { setRefab(false); onArchive(); void charger(); }} />}
              </>) : (
              <div className="flex flex-wrap gap-2">
                {!attente && (
                  <button type="button" onClick={() => void mettreEnAttenteClient(id, moi, queryClient).then(() => onArchive())} className={BOUTON_SECONDAIRE + " min-h-[38px] text-[14px]"}><Hourglass className="w-4 h-4" /> En attente du client</button>
                )}
                {!attente && !etat.session?.etapes.find((e) => e.id === "rangement")?.active && (
                  <button type="button" disabled={envoi} onClick={() => void envoyer({ type: "demande", etape: "rangement" }, "Rangement demandé à DossIzy")} className={BOUTON_PRINCIPAL + " min-h-[38px] text-[14px]"}><FolderOpen className="w-4 h-4" /> Ranger sur le serveur</button>
                )}
                {/* BAT validé par le client → la FAB en un clic (Jordan, 26/11/2026) */}
                {/* FAB cochée dès la création (Jordan, 07/12/2026) : le bouton reste tant qu'elle n'est pas commencée */}
                {(!derniereFab?.active || derniereFab.statut === "a_faire") && (
                  <button type="button" disabled={envoi} onClick={() => void envoyer({ type: "demande", etape: derniereFab?.active ? derniereFab.id : "fab", texte: "BAT validé par le client : passe aux fichiers de FAB (inventaire « je sais le faire » / « à faire par toi » d'abord)." }, "Fichiers de FAB demandés à DossIzy")} className={BOUTON_PRINCIPAL + " min-h-[38px] text-[14px]"}><FileText className="w-4 h-4" /> Passer aux fichiers de FAB</button>
                )}
                <button type="button" onClick={() => { setTexte("@"); setMention({ debut: 0, requete: "", i: 0 }); setTimeout(() => saisie.current?.focus(), 0); }} className={BOUTON_SECONDAIRE + " min-h-[38px] text-[14px]"}><Plus className="w-4 h-4" /> Ajouter un livrable</button>
                <button type="button" onClick={() => void archiverAvecEnvoi(id, moi, queryClient).then((libere) => { if (libere !== null) onArchive(true); })} className={BOUTON_SECONDAIRE + " min-h-[38px] text-[14px]"}><Archive className="w-4 h-4" /> Archiver dans DossIzy</button>
              </div>
              )}
            </div>
          );
          if (x.k === "majdossier") {
            const propose = !!(x.statut || x.bat_envoye), etatProp = suivi[`${x.t}|proposition`], etatCom = suivi[`${x.t}|commentaire`];
            return (
              <div key={`d${i}`} className="self-start ml-12 flex flex-col gap-1.5 max-w-[620px]">
                {x.commentaire && (
                  <span className="text-[12.5px] text-[var(--vz-muted)]">
                    <FolderKanban className="inline w-3.5 h-3.5 mr-1 -mt-0.5" />Mes Dossiers · commentaire « {x.commentaire} » {etatCom === "applique" ? "ajouté" : etatCom === "refuse" ? "non ajouté" : dossierLie ? "en cours…" : "(dossier non lié)"}
                  </span>
                )}
                {propose && (
                  <div className="rounded-xl border border-[var(--vz-que-bord)] bg-[var(--vz-que-bg)] px-3.5 py-2.5 flex flex-wrap items-center gap-2.5 text-[13.5px]">
                    <FolderKanban className="w-4 h-4 text-[var(--vz-que)]" />
                    <span className="flex-1 min-w-[220px]">Mes Dossiers : {[x.bat_envoye && "compter un BAT envoyé", x.statut && `passer le statut à « ${x.statut} »`].filter(Boolean).join(" et ")}</span>
                    {etatProp ? <span className="font-semibold text-[var(--vz-muted)]">{etatProp === "applique" ? "Appliqué" : "Ignoré"}</span> : (
                      <>
                        <button type="button" onClick={() => void appliquerProposition(x, true)} className={BOUTON_PRINCIPAL + " min-h-[32px] px-3 text-[13px]"}><Check className="w-3.5 h-3.5" /> Appliquer</button>
                        <button type="button" onClick={() => void appliquerProposition(x, false)} className={PETIT_BOUTON + " min-h-[32px]"}>Ignorer</button>
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          }
          if (x.k === "mail") return (
            <Bulle key={`m${i}`} de="claude" t={x.t} entete={entete}><CarteMail m={x}
              onEnvoye={i === dernierMail && !attente && !archive && !actif ? () => mettreEnAttenteClient(id, moi, queryClient, etat.demande.dossier.nom).then(() => onArchive()) : undefined} /></Bulle>
          );
          if (x.k === "livrable") return (
            <Bulle key={`l${x.etape.id}`} de="claude" t={x.t} entete={entete}>
              <CarteLivrable etape={x.etape} dossier={dossierLivrable(x.etape, s, etat.demande, archive)} mails={x.mails} envoi={envoi} attente={enAttente.get(x.etape.id)} vz={vz} verif={verif} onZoom={(liste, n) => setZoom({ liste, i: n })}
                onMailEnvoye={x.etape.id === "mails" && !attente && !archive && !actif && !!x.mails?.length && x.mails[x.mails.length - 1].t > envoiValide
                  ? () => mettreEnAttenteClient(id, moi, queryClient, etat.demande.dossier.nom).then(() => onArchive()) : undefined}
                onCorrectionsVerif={verif ? () => preparerCorrection(texteCorrectionsVerif(verif)) : undefined}
                onValider={(suite) => void envoyer({ type: "validation", etape: x.etape.id,
                  texte: x.etape.id === "mails" ? "Message envoyé au client par FreshProcess." : x.etape.id === "sous_traitance" ? "Commande passée chez le fournisseur par le graphiste (commandée et payée)." : suite ? "Validé : passe à l'étape suivante." : "Validé, mais EN STANDBY : ne lance pas l'étape suivante, attends que je te la demande." },
                  x.etape.id === "mails" ? "Message noté comme envoyé" : x.etape.id === "sous_traitance" ? "Commande notée comme passée" : suite ? `${x.etape.titre} validé, DossIzy enchaîne` : `${x.etape.titre} validé (en standby)`)} onCorriger={() => corriger(x.etape.id)} />
            </Bulle>
          );
          if (x.k === "question") return (
            <Bulle key={x.q.id} de="claude" t={x.t} entete={entete}>
              <div id={`question-${x.q.id}`} className={`${CARTE} p-4 flex flex-col gap-3 max-w-[680px] scroll-mt-6 ${x.reponse === null ? "border-2 border-[var(--vz-que)] bg-[var(--vz-que-bg)] shadow-md" : "opacity-80"}`}>
                {x.reponse === null && <span className="self-start rounded-md bg-[var(--vz-que)] px-2 py-0.5 text-[11.5px] font-bold uppercase tracking-wide text-[var(--vz-bg)]">Question pour toi</span>}
                <p className="m-0 flex items-start gap-2 text-[14.5px]"><HelpCircle className="w-[18px] h-[18px] mt-0.5 shrink-0 text-[var(--vz-que)]" />
                  <span className="min-w-0 [overflow-wrap:anywhere]">{x.q.etape && <span className="font-semibold">{titreEtape(x.q.etape)} : </span>}<TexteLiens texte={x.q.texte} /></span></p>
                {!!x.q.apercus?.length && (
                  <div className="flex flex-wrap gap-2">
                    {x.q.apercus.map((a, n) => (
                      <button key={a} type="button" onClick={() => setZoom({ liste: x.q.apercus!, i: n })} title="Agrandir"
                        className={`${APPUI} rounded-lg overflow-hidden border border-[var(--vz-border)] hover:border-[var(--vz-accent-hi)]`}>
                        <ImageLocale chemin={a} className="h-28 w-auto max-w-[300px] object-contain bg-white" />
                      </button>
                    ))}
                  </div>
                )}
                {x.reponse !== null ? (
                  <p className="m-0 self-end rounded-xl bg-[var(--bz-accent-bg)] px-3 py-1.5 text-[14px]"><Check className="inline w-4 h-4 mr-1 text-[var(--vz-accent-hi)]" />{x.reponse}</p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {x.q.dossier && (
                      <div className="basis-full rounded-xl border border-[var(--bz-accent-bord)] bg-[var(--bz-accent-bg)] p-3 flex flex-col gap-2.5">
                        <span className="text-[12.5px] text-[var(--vz-muted)]">Dossier proposé</span>
                        <span style={MONO} className="text-[13px] [overflow-wrap:anywhere]">{x.q.dossier}</span>
                        <div className="flex flex-wrap gap-2">
                          <button type="button" disabled={envoi || actif} className={BOUTON_PRINCIPAL + " min-h-[38px] text-[14px]"}
                            onClick={() => void appliquerChemin(x.q.dossier!).then((ok) => { if (ok) void envoyer({ type: "reponse", question: x.q.id, etape: x.q.etape ?? undefined, texte: `Oui : le dossier client est maintenant ${x.q.dossier}` }); })}>
                            <Check className="w-4 h-4" /> Utiliser ce dossier</button>
                          <button type="button" disabled={envoi || actif} className={PETIT_BOUTON}
                            onClick={() => void choisirChemin().then(async (c) => { if (c && await appliquerChemin(c)) void envoyer({ type: "reponse", question: x.q.id, etape: x.q.etape ?? undefined, texte: `Non : le dossier client est maintenant ${c}` }); })}>
                            <FolderOpen className="w-4 h-4" /> En choisir un autre</button>
                        </div>
                      </div>
                    )}
                    {(x.q.choix ?? []).map((c) => (
                      <button key={c} type="button" disabled={envoi} className={PETIT_BOUTON}
                        onClick={() => void envoyer({ type: "reponse", question: x.q.id, etape: x.q.etape ?? undefined, texte: c })}>{c}</button>
                    ))}
                    <form className="flex flex-1 min-w-[220px] gap-2" onSubmit={async (ev) => { ev.preventDefault(); const r = (reponses[x.q.id] ?? "").trim(); if (r && await envoyer({ type: "reponse", question: x.q.id, etape: x.q.etape ?? undefined, texte: r })) setReponses({ ...reponses, [x.q.id]: "" }); }}>
                      <input value={reponses[x.q.id] ?? ""} onChange={(ev) => setReponses({ ...reponses, [x.q.id]: ev.target.value })} placeholder={x.q.choix ? "Autre réponse…" : "Ta réponse…"} aria-label="Réponse à DossIzy" className={CHAMP + " py-2 text-[14px]"} />
                      <button type="submit" disabled={envoi || !(reponses[x.q.id] ?? "").trim()} className={BOUTON_PRINCIPAL + " min-h-[38px] px-3"} aria-label="Répondre"><Send className="w-4 h-4" /></button>
                    </form>
                  </div>
                )}
              </div>
            </Bulle>
          );
          if (x.k === "tour") {
            const tr = x.tour;
            if (!tr.erreur) return (
              <Bulle key={`t${tr.ms}`} de="claude" t={x.t} entete={entete}>
                <div className="self-start rounded-2xl rounded-tl-md bg-[var(--vz-surface)] border border-[var(--vz-border)] px-4 py-2.5 text-[14.5px] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere] max-w-[680px]"><TexteLiens texte={tr.resultat} /></div>
              </Bulle>
            );
            const connexion = erreurConnexion(tr);
            return (
              <div key={`t${tr.ms}`} className={`${CARTE} self-center max-w-[680px] w-full p-4 flex flex-col gap-2.5 border-[var(--vz-err-bord)]`}>
                <p className="m-0 flex items-start gap-2 text-[14px]"><AlertTriangle className="w-[18px] h-[18px] mt-0.5 shrink-0 text-[var(--vz-err)]" />
                  <span><strong>{connexion?.titre ?? "DossIzy s'est arrêté sur une erreur."}</strong>{" "}
                    {connexion ? connexion.aide : <span className="text-[var(--vz-muted)]">{tr.resultat}</span>}</span></p>
                {x.dernier && !actif && <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => void relancer()} className={PETIT_BOUTON}><RotateCcw className="w-4 h-4" /> Relancer DossIzy</button>
                  {connexion && <button type="button" onClick={onCompte} className={PETIT_BOUTON}><Settings className="w-4 h-4" /> Ouvrir Réglages, Compte</button>}
                </div>}
              </div>
            );
          }
          const e = x.e;
          if (e.type === "validation" && e.etape === "mails") return <div key={e.id} className="self-end flex items-center gap-1.5 text-[13px] text-[var(--vz-ok)]"><Send className="w-4 h-4" /> Message FreshProcess envoyé · {quand(e.t, true)}</div>;
          if (e.type === "validation") return <div key={e.id} className="self-end flex items-center gap-1.5 text-[13px] text-[var(--vz-ok)]"><CheckCircle2 className="w-4 h-4" /> Tu as validé : {titreEtape(e.etape)}{e.texte?.includes("STANDBY") ? " · en standby" : e.texte?.includes("étape suivante") ? " · étape suivante" : ""} · {quand(e.t, true)}</div>;
          if (e.type === "retrait") return <div key={e.id} className="self-end flex items-center gap-1.5 text-[13px] text-[var(--vz-muted)]"><X className="w-4 h-4" /> Tu as retiré : {titreEtape(e.etape)} · {quand(e.t, true)}</div>;
          if (e.type === "demande") return <div key={e.id} className="self-end flex items-center gap-1.5 text-[13px] text-[var(--vz-muted)]"><Plus className="w-4 h-4" /> Tu as demandé en plus : {titreEtape(e.etape)} · {quand(e.t, true)}</div>;
          return (
            <Bulle key={e.id} de="moi" t={e.t}>
              {e.type === "correction" && <span className="block mb-1 text-[12px] font-bold uppercase tracking-wide text-[var(--vz-err)]">Correction · {titreEtape(e.etape)}</span>}
              {e.texte && <p className="m-0 whitespace-pre-wrap [overflow-wrap:anywhere]"><TexteLiens texte={e.texte} /></p>}
              {!!e.photos?.length && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {e.photos.map((p, n) => (
                    <button key={p} type="button" onClick={() => setZoom({ liste: e.photos!.map(cheminPhoto), i: n })} className={`${APPUI} rounded-lg overflow-hidden`} aria-label="Agrandir la photo">
                      <ImageLocale chemin={cheminPhoto(p)} className="h-24 w-auto max-w-[180px] object-cover" />
                    </button>
                  ))}
                </div>
              )}
              {!e.lue && (
                <span className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-[var(--vz-muted)]" aria-live="polite">
                  {!actif ? "pas encore lu par DossIzy" : e.immediat === "transmis" ? "transmis : DossIzy est en train de le prendre en compte" : e.immediat ? "envoyé : DossIzy le lit dès la fin de son action en cours" : <>
                    DossIzy le lira à la fin de son travail en cours
                    <button type="button" onClick={() => void transmettre(e.id)} className={`${APPUI} inline-flex items-center gap-1 rounded-lg border border-[var(--vz-border)] bg-[var(--vz-surface)] px-2 py-1 font-semibold text-[var(--vz-accent-hi)] hover:border-[var(--vz-accent-hi)]`}>
                      <Zap className="w-3.5 h-3.5" /> Envoyer immédiatement
                    </button>
                  </>}
                </span>
              )}
            </Bulle>
          );
        })}

        {actif ? (
          <div className="flex items-center gap-3 text-[13.5px] text-[var(--vz-muted)]">
            <AvatarClaude /><span className="flex items-center gap-2 min-w-0"><Loader2 className="w-4 h-4 shrink-0 animate-spin text-[var(--vz-accent-hi)]" />
              <span className="truncate">{claude?.activite ?? (tours.length <= 1 && !s ? "DossIzy prend le dossier…" : "DossIzy réfléchit…")}</span></span>
          </div>
        ) : claude?.complet && (!tours.length || nonLues > 0) ? (
          <p className="m-0 self-center text-[13px] text-[var(--vz-muted)]">DossIzy travaille déjà sur 3 dossiers en même temps : il prendra celui-ci dès qu'une place se libère.</p>
        ) : !tours.length ? (
          <p className="m-0 self-center flex items-center gap-2 text-[13px] text-[var(--vz-muted)]"><Loader2 className="w-4 h-4 animate-spin" /> DossIzy va prendre le dossier…</p>
        ) : questionsOuvertes.length > 0 && tours.length > 0 && !etat.entrees.some((e) => !e.lue && e.type !== "reponse" && Number(e.id.slice(1)) > (tours[tours.length - 1]?.ms ?? 0)) ? (
          // l'IA ne reprend qu'avec TOUTES les réponses (atelier_claude_tic) : sinon elle refait le travail pour rien
          <div className="self-center flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 text-[13px] text-[var(--vz-muted)]">
            <span>DossIzy attend toutes tes réponses avant de continuer ({questionsOuvertes.length} question{questionsOuvertes.length > 1 ? "s" : ""} restante{questionsOuvertes.length > 1 ? "s" : ""}).</span>
            <button type="button" disabled={envoi} onClick={() => void envoyer({ type: "message", texte: "Commence dès maintenant avec les réponses déjà données ; pour les autres questions, fais au plus logique et signale-le-moi." }, "DossIzy commence")}
              className="underline hover:text-[var(--vz-text)]">Tu veux qu'il commence dès maintenant ?</button>
          </div>
        ) : etat.entrees.some((e) => !e.lue && Number(e.id.slice(1)) > (tours[tours.length - 1]?.ms ?? 0)) ? (
          // GraphiDesk attend quelques secondes que l'utilisateur ait fini d'écrire avant de relancer l'IA (un seul tour pour tout)
          <p className="m-0 self-center flex items-center gap-2 text-[13px] text-[var(--vz-muted)]"><Loader2 className="w-4 h-4 animate-spin" /> DossIzy reprend dans un instant…</p>
        ) : null}
      </div>

      {/* barre de saisie */}
      <div className="px-6 pb-5 pt-2">
        {questionsOuvertes.length > 0 && (
          <button type="button" onClick={() => document.getElementById(`question-${questionsOuvertes[0].id}`)?.scrollIntoView({ behavior: "smooth", block: "center" })}
            className={`${APPUI} mb-2 w-full flex items-center gap-2 rounded-xl border border-[var(--vz-que-bord)] bg-[var(--vz-que-bg)] px-3.5 py-2 text-left text-[13.5px]`}>
            <HelpCircle className="w-4 h-4 shrink-0 text-[var(--vz-que)]" />
            <span className="flex-1 min-w-0 truncate"><strong>{questionsOuvertes.length > 1 ? `${questionsOuvertes.length} questions de DossIzy` : "Question de DossIzy"}</strong> : {questionsOuvertes[0].texte}</span>
            <span className="shrink-0 font-semibold text-[var(--vz-que)]">Répondre</span>
          </button>
        )}
        <div className={`${CARTE} relative p-2.5 flex flex-col gap-2 focus-within:border-[var(--vz-accent-hi)]`}>
          {mention && proposes.length > 0 && (
            <div role="listbox" aria-label="Livrables" className={`${CARTE} absolute bottom-full left-0 mb-2 z-20 w-[320px] max-h-[320px] overflow-y-auto p-1.5 shadow-lg`}>
              <p className="m-0 px-2.5 pt-1 pb-1.5 text-[11.5px] font-bold uppercase tracking-wide text-[var(--vz-muted)]">Citer un livrable</p>
              {proposes.map((d, k) => {
                const et = etat?.session?.etapes.find((x) => x.id === d.id), present = !!et?.active;
                return (
                  <button key={d.id} type="button" role="option" aria-selected={k === mention.i} onMouseDown={(e) => { e.preventDefault(); choisirLivrable(d.id); }}
                    className={`w-full text-left rounded-lg px-2.5 py-2 ${k === mention.i ? "bg-[var(--vz-surface2)]" : "hover:bg-[var(--vz-surface2)]"}`}>
                    <span className="block text-[14px] font-semibold">{d.titre}</span>
                    <span className="block text-[12px] text-[var(--vz-muted)]">{present && et ? LIBELLE_STATUT[et.statut] : "Pas encore au dossier : sera demandé à DossIzy"}</span>
                  </button>
                );
              })}
            </div>
          )}
          {(cible || photos.length > 0 || fichiers.length > 0) && (
            <div className="flex flex-wrap items-center gap-2 px-1 pt-1">
              {cible && (
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--vz-err-bg)] px-2.5 py-1 text-[13px] font-semibold text-[var(--vz-err)]">
                  <PencilLine className="w-3.5 h-3.5" /> Correction · {titreEtape(cible)}
                  <button type="button" onClick={() => setCible(null)} aria-label="Ne plus viser ce livrable"><X className="w-3.5 h-3.5" /></button>
                </span>
              )}
              {photos.map((p) => (
                <span key={p} className="relative">
                  <ImageLocale chemin={cheminPhoto(p)} className="h-14 w-14 rounded-lg object-cover border border-[var(--vz-border)]" />
                  <button type="button" onClick={() => setPhotos(photos.filter((x) => x !== p))} aria-label="Retirer la photo"
                    className="absolute -top-1.5 -right-1.5 grid place-items-center w-5 h-5 rounded-full bg-[var(--vz-text)] text-[var(--vz-bg)]"><X className="w-3 h-3" /></button>
                </span>
              ))}
              {fichiers.map((p) => (
                <span key={p} className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--vz-border)] bg-[var(--vz-surface2)] px-2.5 py-1 text-[13px]">
                  <FileText className="w-3.5 h-3.5 text-[var(--vz-accent-hi)]" /> <span className="max-w-[220px] truncate" title={p}>{p}</span>
                  <button type="button" onClick={() => setFichiers(fichiers.filter((x) => x !== p))} aria-label={`Retirer ${p}`}><X className="w-3.5 h-3.5" /></button>
                </span>
              ))}
            </div>
          )}
          <div className="flex items-end gap-2">
            <input ref={champPhoto} type="file" multiple className="hidden" onChange={(e) => { void ajouterPhotos(e.target.files); e.target.value = ""; }} />
            <button type="button" onClick={() => champPhoto.current?.click()} className={`${APPUI} grid place-items-center w-10 h-10 shrink-0 rounded-xl text-[var(--vz-muted)] hover:bg-[var(--vz-surface2)] hover:text-[var(--vz-text)]`} aria-label="Joindre une photo ou un fichier" title="Joindre une photo ou un fichier : SVG, PDF, .ai… (ils restent sur ce PC)">
              {envoi ? <Loader2 className="w-5 h-5 animate-spin" /> : <ImagePlus className="w-5 h-5" />}
            </button>
            <button type="button" onClick={() => { saisie.current?.focus(); void dicter(); }} className={`${APPUI} grid place-items-center w-10 h-10 shrink-0 rounded-xl text-[var(--vz-muted)] hover:bg-[var(--vz-surface2)] hover:text-[var(--vz-text)]`} aria-label="Dicter (Ctrl+D)" title="Dicter à la voix (Ctrl+D)">
              <Mic className="w-5 h-5" />
            </button>
            <label htmlFor="at-saisie" className="sr-only">Message à DossIzy</label>
            <textarea id="at-saisie" ref={saisie} rows={1} value={texte}
              onChange={(e) => { setTexte(e.target.value); suivreMention(e.target.value, e.target.selectionStart ?? e.target.value.length); }}
              onKeyDown={(e) => {
                if (mention && proposes.length) {
                  if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); const n = proposes.length; setMention({ ...mention, i: (mention.i + (e.key === "ArrowDown" ? 1 : n - 1)) % n }); return; }
                  if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); choisirLivrable(proposes[Math.min(mention.i, proposes.length - 1)].id); return; }
                  if (e.key === "Escape") { e.preventDefault(); setMention(null); return; }
                }
                if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void envoyerSaisie(actif && (e.ctrlKey || e.metaKey)); }
              }}
              onPaste={(e) => { const f = Array.from(e.clipboardData.files); if (f.length) { e.preventDefault(); void ajouterPhotos(f); } }}
              placeholder={cible ? `Qu'est-ce qui ne va pas ? (page, élément, ce que tu attends à la place)` : "Écris à DossIzy, @ pour citer un livrable, colle une capture…"}
              style={{ outline: "none" }}   // le contour de focus est porté par la carte (le *:focus-visible global, hors couche, l'emporterait sur une classe)
              className="flex-1 resize-none bg-transparent px-1 py-2 text-[15px] placeholder:text-[var(--vz-muted)] max-h-48 field-sizing-content" />
            {actif && (
              <button type="button" onClick={() => void arreter()} className={`${APPUI} grid place-items-center w-10 h-10 shrink-0 rounded-xl bg-[var(--vz-err-bg)] text-[var(--vz-err)] hover:brightness-95`}
                aria-label="Arrêter DossIzy" title="Arrêter DossIzy maintenant (il reprendra à ton prochain message)">
                <Square className="w-4 h-4 fill-current" />
              </button>
            )}
            {actif && (
              <button type="button" disabled={envoi || (!texte.trim() && !photos.length && !fichiers.length)} onClick={() => void envoyerSaisie(true)} className={PETIT_BOUTON + " min-h-[40px]"}
                title="DossIzy le lit dès la fin de son action en cours, sans attendre la fin de son travail (Ctrl + Entrée)">
                <Zap className="w-4 h-4" /> Immédiatement
              </button>
            )}
            <button type="button" disabled={envoi || (!texte.trim() && !photos.length && !fichiers.length)} onClick={() => void envoyerSaisie()} className={BOUTON_PRINCIPAL + " min-h-[40px] px-4 text-[14px]"}
              title={actif ? "DossIzy le lira à la fin de son travail en cours" : undefined}>
              <Send className="w-4 h-4" /> Envoyer
            </button>
          </div>
        </div>
        <p className="m-0 mt-1.5 px-1 text-[12px] text-[var(--vz-muted)]">
          Entrée pour envoyer{actif ? ", Ctrl + Entrée pour envoyer immédiatement" : ""}, Maj + Entrée pour aller à la ligne · Ctrl+D pour dicter · @ pour citer un livrable (ex. « @BAT mairie ») · les photos restent sur ce PC{nonLues ? ` · ${nonLues} message(s) pas encore lu(s) par DossIzy` : ""}
        </p>
      </div>

      {depot && (
        <div className="absolute inset-3 z-30 grid place-items-center rounded-2xl border-2 border-dashed border-[var(--vz-accent-hi)] bg-[var(--vz-bg)]/90 pointer-events-none">
          <span className="flex flex-col items-center gap-2 text-[16px] font-semibold">{refab ? <><Hammer className="w-8 h-8 text-[var(--vz-accent-hi)]" /> Lâche le fichier : il est joint à la refabrication</> : <><ImagePlus className="w-8 h-8 text-[var(--vz-accent-hi)]" /> Lâche la photo pour l'envoyer à DossIzy</>}</span>
        </div>
      )}
      {zoom && <Visionneuse liste={zoom.liste} depart={zoom.i} onFermer={() => setZoom(null)} />}
    </section>
  );
}

function Visionneuse({ liste, depart, onFermer }: { liste: string[]; depart: number; onFermer: () => void }) {
  const [i, setI] = useState(depart);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onFermer(); if (e.key === "ArrowRight") setI((n) => Math.min(liste.length - 1, n + 1)); if (e.key === "ArrowLeft") setI((n) => Math.max(0, n - 1)); };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  }, [liste.length, onFermer]);
  return (
    <div role="dialog" aria-label="Aperçu" className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-8" onClick={onFermer}>
      <ImageLocale chemin={liste[i]} className="max-w-full max-h-full object-contain rounded-lg" />
      <button type="button" className="absolute top-4 right-4 rounded-full bg-white/10 p-2 text-white hover:bg-white/20" aria-label="Fermer"><X className="w-6 h-6" /></button>
      {liste.length > 1 && <>
        <button type="button" disabled={i === 0} onClick={(e) => { e.stopPropagation(); setI(i - 1); }} className="absolute left-4 rounded-full bg-white/10 p-3 text-white hover:bg-white/20 disabled:opacity-30" aria-label="Précédent"><ChevronLeft className="w-6 h-6" /></button>
        <button type="button" disabled={i === liste.length - 1} onClick={(e) => { e.stopPropagation(); setI(i + 1); }} className="absolute right-4 rounded-full bg-white/10 p-3 text-white hover:bg-white/20 disabled:opacity-30" aria-label="Suivant"><ChevronRight className="w-6 h-6" /></button>
        <span className="absolute bottom-4 rounded-full bg-white/10 px-3 py-1 text-[13px] text-white">{i + 1} / {liste.length}</span>
      </>}
    </div>
  );
}

// =================================================================== panneau des livrables
function Livrables({ etat, onFermer }: { etat: EtatSession; onFermer?: () => void }) {
  const [envoi, setEnvoi] = useState<string | null>(null);
  const navigate = useNavigate();
  const verif = useVerification(etat);
  const s = etat.session;
  // refabrication (Jordan, 07/12/2026) : le dossier d'origine figé en haut, puis le nouveau cycle (Refabrication, BAT refab… FAB refab)
  const historique = s?.historique ?? [], refab = historique.length > 0, depuis = refab ? etat.demande.refab?.t ?? "" : "";
  const ordre = refab ? [...ETAPES_ATELIER.filter((d) => d.id === "refab"), ...ETAPES_ATELIER.filter((d) => d.id !== "refab")] : ETAPES_ATELIER;
  const etapes = ordre.flatMap((d0) => {
    const et = s?.etapes.find((x) => x.id === d0.id);
    const d = { ...d0, titre: et?.cycle ? et.titre : d0.titre };
    const actions = etat.entrees.filter((e) => (e.type === "demande" || e.type === "retrait") && e.etape === d.id && e.t >= depuis);
    const derniere = actions[actions.length - 1];
    const retiree = derniere?.type === "retrait";
    const demandee = !retiree && (etat.demande.etapes.includes(d.id) || derniere?.type === "demande");
    const statut: StatutEtape = retiree ? "ignoree" : et && et.active ? et.statut : demandee ? "a_faire" : "ignoree";
    // nouvelles versions après un retour client (BAT V2…) : juste sous leur livrable
    const versions = (s?.etapes ?? []).filter((x) => x.base === d.id && x.active).sort((a, b) => (a.version ?? 0) - (b.version ?? 0))
      .map((v) => ({ d: { id: v.id as IdEtape, titre: v.titre, detail: "" }, et: v, statut: v.statut, version: true }));
    return [{ d, et, statut, version: false }, ...versions];
  });
  const fichiers = (s?.etapes ?? []).flatMap((e) => e.fichiers.map((f) => ({ ...f, etape: e.titre })));
  const [fichiersOuverts, setFichiersOuverts] = useState(false);
  const [ajout, setAjout] = useState(false);
   // montre les livrables pas encore au dossier (« Demander »)
  const [fichierChoisi, setFichierChoisi] = useState<string | null>(null);
  const [place, setPlace] = useState<number | null>(null);   // place prise sur ce PC par le dossier de travail de DossIzy
  useEffect(() => { placeSession(etat.demande.id).then(setPlace).catch(() => setPlace(null)); }, [etat.demande.id, s?.maj]);
  const [vt, setVt] = useState<string | null>(null);   // « BAT définitif » : chemin de la VT complétée par le client (null = formulaire fermé)
  const [photosVt, setPhotosVt] = useState<string[]>([]);   // … ou captures collées (Ctrl+V)
  const collerVt = async (e: React.ClipboardEvent) => {
    const f = Array.from(e.clipboardData.files).filter((x) => x.type.startsWith("image/"));
    if (!f.length) return;
    e.preventDefault();
    try { const noms: string[] = []; for (const x of f) noms.push(await deposerPhoto(etat.demande.id, x)); setPhotosVt((p) => [...p, ...noms]); }
    catch (err) { toast.error("Capture non déposée : " + String(err)); }
  };
  const demander = async (etape: string, texte?: string, photos?: string[]) => {
    setEnvoi(etape);
    try { await envoyerEntree(etat.demande.id, { type: "demande", etape, texte, photos }); toast.success(`${titreEtape(etape)} demandé à DossIzy`); reveiller(); setVt(null); setPhotosVt([]); }
    catch (e) { toast.error(String(e)); } finally { setEnvoi(null); }
  };
  const retirer = async (etape: string) => {
    setEnvoi(etape);
    try { await envoyerEntree(etat.demande.id, { type: "retrait", etape }); toast.success(`${titreEtape(etape)} retiré du dossier`); }
    catch (e) { toast.error(String(e)); } finally { setEnvoi(null); }
  };
  const parcourirVt = async () => {
    const f = await choisirDossier({ multiple: false, directory: false, title: "VT complétée par le client", filters: [{ name: "VT (PDF ou photos)", extensions: ["pdf", "jpg", "jpeg", "png"] }] });
    if (typeof f === "string") setVt(f);
  };
  return (
    <aside className="w-[310px] shrink-0 h-full overflow-y-auto border-l border-[var(--vz-border)] bg-[var(--vz-surface)] px-4 py-4 flex flex-col gap-5">
      <div className="flex items-center justify-between">
        <h2 style={SORA} className="m-0 text-[16px] font-semibold">Livrables</h2>
        {onFermer && <button type="button" onClick={onFermer} aria-label="Fermer le panneau" className="p-1 text-[var(--vz-muted)]"><X className="w-5 h-5" /></button>}
      </div>
      {historique.map((h, i) => (
        <div key={i} className="flex flex-col gap-0.5">
          <p className="m-0 px-2 pb-1 text-[11px] font-bold uppercase tracking-wide text-[var(--vz-muted)]">{h.titre} · terminé</p>
          <ul className="m-0 p-0 list-none flex flex-col gap-0.5 opacity-80">
            {h.etapes.map((et) => (
              <li key={et.id} className={`flex items-center gap-2.5 rounded-xl px-2 py-1.5 ${et.base ? "ml-5 border-l-2 border-[var(--bz-accent-bord)] rounded-l-none" : ""}`}>
                <IconeStatut statut={et.statut} />
                <button type="button" onClick={() => { document.getElementById(`livrable-${et.id}@${i}`)?.scrollIntoView({ behavior: "smooth", block: "start" }); onFermer?.(); }}
                  className="flex-1 min-w-0 text-left text-[13.5px] hover:text-[var(--vz-accent-hi)]">{et.titre}</button>
                <Pastille statut={et.statut} />
              </li>
            ))}
          </ul>
        </div>
      ))}
      {refab && (
        <p className="m-0 -mb-3 flex items-center gap-2 px-2 text-[11px] font-bold uppercase tracking-wide text-[var(--vz-accent-hi)]">
          <Hammer className="w-3.5 h-3.5" /> Refabrication {etat.demande.refab?.co ?? ""}
        </p>
      )}
      {/* seules les étapes DU dossier ; les autres se demandent via « Ajouter un livrable » (sinon trop de lignes inutiles) */}
      <ul className="m-0 p-0 list-none flex flex-col gap-0.5">
        {etapes.filter((x) => x.statut !== "ignoree" || ((ajout || x.d.id === "rangement") && !estCachee(x.d.id))).map(({ d, et, statut, version }) => {
          const bientot = "bientot" in d && d.bientot, actif = statut !== "ignoree";
          const carte = et && (et.apercus.length || et.fichiers.length || et.resume) && ["a_valider", "valide", "a_corriger"].includes(et.statut);
          return (<Fragment key={d.id}>
            {d.id === "rangement" && (
              <li aria-hidden="true" className="flex items-center gap-2 px-2 pt-3 pb-1 text-[11px] font-bold uppercase tracking-wide text-[var(--vz-muted)]">
                <span className="h-px flex-1 bg-[var(--vz-border)]" /> La suite <span className="h-px flex-1 bg-[var(--vz-border)]" />
              </li>
            )}
            {"apresVt" in d && d.apresVt && (
              <li aria-hidden="true" className="flex items-center gap-2 px-2 pt-3 pb-1 text-[11px] font-bold uppercase tracking-wide text-[var(--vz-muted)]">
                <span className="h-px flex-1 bg-[var(--vz-border)]" /> Après le retour de la visite technique <span className="h-px flex-1 bg-[var(--vz-border)]" />
              </li>
            )}
            <li className={`group flex items-center gap-2.5 rounded-xl px-2 py-2 ${version ? "ml-5 border-l-2 border-[var(--bz-accent-bord)] rounded-l-none" : ""} ${actif ? "" : "opacity-75"}`}>
              {actif && statut === "a_faire" ? (
                // étape pas encore commencée : au survol, son icône devient « ✕ Retirer » (à la même place : rien ne bouge)
                <span className="relative grid place-items-center w-[18px] h-[18px] shrink-0">
                  <span className="group-hover:opacity-0 group-focus-within:opacity-0"><IconeStatut statut={statut} /></span>
                  <button type="button" disabled={envoi === d.id} title="Retirer cette étape du dossier" aria-label={`Retirer ${d.titre}`} onClick={() => void retirer(d.id)}
                    className="absolute inset-[-3px] grid place-items-center rounded-md opacity-0 group-hover:opacity-100 focus-visible:opacity-100 text-[var(--vz-err)] hover:bg-[var(--vz-err-bg)]">
                    <X className="w-4 h-4" /></button>
                </span>
              ) : actif ? <IconeStatut statut={statut} /> : <Circle className="w-[18px] h-[18px] shrink-0 text-[var(--vz-border)]" />}
              {carte ? (
                <button type="button" onClick={() => { document.getElementById(`livrable-${d.id}`)?.scrollIntoView({ behavior: "smooth", block: "start" }); onFermer?.(); }}
                  className="flex-1 min-w-0 text-left text-[14px] font-semibold hover:text-[var(--vz-accent-hi)]">{d.titre}</button>
              ) : <span className={`flex-1 min-w-0 text-[14px] ${actif ? "font-semibold" : "text-[var(--vz-muted)]"}`}>{d.titre}</span>}
              {bientot ? <span className="text-[12px] text-[var(--vz-muted)]">bientôt</span>
                : actif ? <Pastille statut={statut} />
                : <button type="button" disabled={envoi === d.id} onClick={() => (d.id === "bat_definitif" ? setVt(vt === null ? "" : null) : void demander(d.id))} className={`${APPUI} rounded-lg border border-[var(--vz-border)] px-2.5 py-1 text-[12.5px] font-semibold hover:border-[var(--vz-accent-hi)] hover:text-[var(--vz-accent-hi)]`}>
                    {envoi === d.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : "Demander"}
                  </button>}
            </li>
            {d.id === "bat_definitif" && !actif && vt !== null && (
              <li data-collage-local onPaste={(e) => void collerVt(e)} className="flex flex-col gap-2 rounded-xl border border-[var(--vz-border)] bg-[var(--vz-surface2)] p-2.5">
                <label htmlFor="at-vt" className="text-[12.5px] font-semibold">VT complétée par le client (obligatoire)</label>
                <span className="text-[11.5px] text-[var(--vz-muted)]">Colle ses captures (Ctrl+V) ou donne le chemin du PDF / du dossier</span>
                {photosVt.length > 0 && <span className="text-[12px] font-semibold text-[var(--vz-ok)]">{photosVt.length} capture{photosVt.length > 1 ? "s" : ""} collée{photosVt.length > 1 ? "s" : ""}</span>}
                <div className="flex gap-1.5">
                  <input id="at-vt" value={vt} onChange={(e) => setVt(e.target.value)} placeholder="Chemin du PDF ou du dossier de la VT" className={CHAMP + " py-1.5 px-2.5 text-[12.5px]"} />
                  <button type="button" onClick={() => void parcourirVt()} className={PETIT_BOUTON + " shrink-0 px-2"} aria-label="Choisir le fichier de la VT"><FolderOpen className="w-4 h-4" /></button>
                </div>
                <button type="button" disabled={(!vt.trim() && !photosVt.length) || envoi === d.id}
                  onClick={() => void demander(d.id, vt.trim() ? `VT complétée par le client : ${vt.trim()}` : "VT complétée par le client : voir les captures jointes", photosVt)} className={BOUTON_PRINCIPAL + " min-h-[34px] text-[13px]"}>
                  {envoi === d.id ? <Loader2 className="w-4 h-4 animate-spin" /> : "Demander le BAT définitif"}
                </button>
              </li>
            )}
          </Fragment>);
        })}
        {etapes.some((x) => x.d.id === "fab" && x.statut !== "ignoree") && (
          // la vérification des fichiers de FAB se fait dans VérifIzy : son état revient ici tout seul
          <li className="flex items-center gap-2.5 rounded-xl px-2 py-2">
            <IconeVerif v={verif} />
            <button type="button" onClick={() => { ouvrirVerifizy(navigate, etat); onFermer?.(); }} title="Ouvrir dans VérifIzy"
              className="flex-1 min-w-0 text-left text-[14px] font-semibold hover:text-[var(--vz-accent-hi)]">Vérification VérifIzy{refab ? " refab" : ""}</button>
            <PastilleVerif v={verif} />
          </li>
        )}
      </ul>
      {etapes.some((x) => x.statut === "ignoree") && (
        <button type="button" onClick={() => setAjout(!ajout)} aria-expanded={ajout}
          className={`${APPUI} -mt-3 self-start flex items-center gap-1.5 rounded-lg px-2 py-1 text-[13px] text-[var(--vz-muted)] hover:text-[var(--vz-text)] hover:bg-[var(--vz-surface2)]`}>
          {ajout ? <><ChevronDown className="w-4 h-4 rotate-180" /> Masquer les autres livrables</> : <><Plus className="w-4 h-4" /> Ajouter un livrable</>}
        </button>
      )}
      <LienMesDossiers etat={etat} />
      <TempsClaude id={etat.demande.id} cle={s?.maj ?? ""} />
      {fichiers.length > 0 && (
        <div className="flex flex-col gap-1">
          {/* replié par défaut ; un clic sur un fichier propose « Ouvrir le fichier » ou « Ouvrir le dossier » */}
          <button type="button" onClick={() => setFichiersOuverts((o) => !o)} aria-expanded={fichiersOuverts}
            className={`${APPUI} flex items-center gap-1.5 rounded-lg px-1 py-1 text-left text-[11.5px] font-bold uppercase tracking-wide text-[var(--vz-muted)] hover:text-[var(--vz-text)]`}>
            <FileText className="w-3.5 h-3.5" /> Fichiers produits <span className="font-semibold">· {fichiers.length}</span>
            <ChevronDown className={`ml-auto w-4 h-4 transition-transform ${fichiersOuverts ? "rotate-180" : ""}`} />
          </button>
          {fichiersOuverts && fichiers.map((f) => (
            <div key={f.chemin} className="rounded-lg">
              <button type="button" title={f.chemin} onClick={() => setFichierChoisi(fichierChoisi === f.chemin ? null : f.chemin)} aria-expanded={fichierChoisi === f.chemin}
                className={`${APPUI} w-full flex items-start gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-[var(--vz-surface2)]`}>
                <FileText className="w-4 h-4 mt-0.5 shrink-0 text-[var(--vz-accent-hi)]" />
                <span className="min-w-0"><span className="block text-[13.5px] font-semibold truncate">{f.libelle ?? f.chemin.split(/[\\/]/).pop()}</span>
                  <span className="block text-[11.5px] text-[var(--vz-muted)]">{f.etape}</span></span>
              </button>
              {fichierChoisi === f.chemin && (
                <div className="flex gap-1.5 px-2 pb-1.5 pl-8">
                  <button type="button" onClick={() => void invoke("batizy_ouvrir", { chemin: f.chemin })} className={PETIT_BOUTON + " min-h-[30px] text-[12.5px]"}><FileText className="w-3.5 h-3.5" /> Ouvrir le fichier</button>
                  <button type="button" onClick={() => void invoke("batizy_ouvrir", { chemin: dossierDe(f.chemin) })} className={PETIT_BOUTON + " min-h-[30px] text-[12.5px]"}><FolderOpen className="w-3.5 h-3.5" /> Ouvrir le dossier</button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      <div className="mt-auto flex flex-col gap-2">
        {/* VérifIzy contrôle les fichiers de fabrication du dossier client (une nouvelle vérification est préparée sur ce chemin) */}
        <button type="button" onClick={() => {
          const did = etat.demande.dossier.id;
          if (did) memoriserChemin(did, etat.demande.dossier.chemin);
          navigate(`${ROUTES.VERIF_FAB}?chemin=${encodeURIComponent(etat.demande.dossier.chemin)}&nom=${encodeURIComponent(etat.demande.dossier.nom)}${did ? `&dossier=${encodeURIComponent(did)}` : ""}`);
        }} className={PETIT_BOUTON + " justify-start"}><ShieldCheck className="w-4 h-4" /> Vérifier avec VérifIzy</button>
        <button type="button" onClick={() => void invoke("batizy_ouvrir", { chemin: etat.dossier })} className={PETIT_BOUTON + " justify-start"}><FolderOpen className="w-4 h-4" /> Photos et aperçus (ce PC){place !== null ? ` · ${mo(place)}` : ""}</button>
      </div>
    </aside>
  );
}

const CLE_CHEMINS = "verifizy_chemins_dossiers";   // mémoire commune VérifIzy / BATizy : { id du dossier : chemin serveur }
/** « Refabrication » (Jordan, 07/12/2026) : un dossier déjà fabriqué revient. C'est un NOUVEAU dossier FreshProcess (son numéro CO),
 *  rangé dans le dossier d'origine (REFAB_<co>) ; le brief et le mail du client partent à DossIzy, qui recrée les étapes à refaire. */
function CadreRefab({ etat, onFermer, onFait }: { etat: EtatSession; onFermer: () => void; onFait: () => void }) {
  const moi = useAuthStore((st) => st.profile?.id ?? null);
  const id = etat.demande.id;
  const [co, setCo] = useState("");
  const coManuelRef = useRef(false);   // tapé à la main : la lecture des pièces ne le remplace plus (vidé : elle reprend)
  const [lecture, setLecture] = useState(false);     // numéro cherché dans les pièces (capture FreshProcess…)
  const [introuvable, setIntrouvable] = useState(false);   // lecture finie sans numéro CO : à taper
  const joints = useRef<File[]>([]);
  const tourLecture = useRef(0);   // seule la DERNIÈRE lecture compte (mail joint, puis capture collée…)
  const [brief, setBrief] = useState("");
  const [photos, setPhotos] = useState<string[]>([]);
  const [pieces, setPieces] = useState<string[]>([]);
  const [liste, setListe] = useState<DossierLie[]>([]);
  const [lien, setLien] = useState("__creer");
  const [envoi, setEnvoi] = useState(false);
  const coPropre = co.trim().toUpperCase();
  const coValide = /^CO\d{4}-\d+$/.test(coPropre);
  const chemin = `${etat.demande.dossier.chemin.replace(/[\\/]+$/, "")}\\REFAB_${coValide ? coPropre : "CO…"}`;
  const nomACreer = `${etat.demande.dossier.nom} - REFAB${coValide ? " " + coPropre : ""}`;
  // Mes Dossiers : le nouveau dossier s'y trouve peut-être déjà (même numéro CO) ; sinon on le crée
  useEffect(() => {
    if (!moi) return;
    mesDossiers(moi).then((l) => { setListe(l); }).catch(() => setListe([]));
  }, [moi]);
  useEffect(() => { if (coValide) setLien(meilleurCandidat(liste, chemin)?.id ?? "__creer"); }, [coValide, coPropre, liste.length]);   // eslint-disable-line react-hooks/exhaustive-deps
  const deposer = async (liste: FileList | File[] | null) => {
    const f = Array.from(liste ?? []);
    if (!f.length) return;
    setEnvoi(true);
    try {
      for (const x of f) {
        if (estImage(x)) { const n = await deposerPhoto(id, x); setPhotos((p) => [...p, n]); }
        else { const n = await deposerPiece(id, x); setPieces((p) => [...p, n]); }
      }
    } catch (err) { toast.error("Fichier non déposé : " + String(err)); } finally { setEnvoi(false); }
    // numéro du nouveau dossier lu tout seul dans les pièces, comme à la création d'un dossier (Jordan, 07/12/2026)
    joints.current = [...joints.current, ...f];
    const dansNom = f.map((x) => REF_COMMANDE.exec(x.name)?.[0]).find(Boolean);
    if (coManuelRef.current) return;
    if (dansNom) { setCo(dansNom.toUpperCase()); return; }
    // la capture FreshProcess porte le numéro : on ne lit que les images quand il y en a (plus rapide, et pas de confusion avec
    // la référence du devis ou de l'ancien dossier citée dans les mails)
    const images = joints.current.filter(estImage);
    const n = ++tourLecture.current;
    setLecture(true); setIntrouvable(false);
    let ref: string | undefined;
    try { ref = REF_COMMANDE.exec((await lirePieces(images.length ? images : joints.current, racineServeur())).reference || "")?.[0]; }
    catch { /* lecture facultative : le numéro se tape à la main */ }
    if (n !== tourLecture.current) return;   // une lecture plus récente est en cours
    setLecture(false);
    if (coManuelRef.current) return;
    if (ref) setCo(ref.toUpperCase()); else setIntrouvable(true);
  };
  // Ctrl+V n'importe où (sauf dans la zone de message) : la capture va à la refabrication
  useEffect(() => {
    const coller = (e: ClipboardEvent) => {
      if ((e.target as HTMLElement | null)?.id === "at-saisie") return;
      const f = Array.from(e.clipboardData?.files ?? []);
      if (!f.length) return;
      e.preventDefault();
      void deposer(f);
    };
    // fichier lâché n'importe où dans le dossier (mail, capture…) : joint à la refabrication, pas au chat
    const lacher = (e: DragEvent) => {
      const f = Array.from(e.dataTransfer?.files ?? []);
      if (!f.length) return;
      e.preventDefault();
      void deposer(f);
    };
    window.addEventListener("paste", coller);
    window.addEventListener("drop", lacher);
    return () => { window.removeEventListener("paste", coller); window.removeEventListener("drop", lacher); };
  });
  const lancer = async () => {
    if (lecture) return;
    if (!coValide) { toast.error("Numéro du nouveau dossier introuvable : colle la capture FreshProcess ou tape-le (ex. CO2612-6051)"); return; }
    if (!brief.trim() && !photos.length && !pieces.length) { toast.error("Écris le brief ou joins le mail du client"); return; }
    setEnvoi(true);
    try {
      const jointsTxt = pieces.length ? `\n\nFichiers joints (dossier « pieces » de la session) : ${pieces.join(" ; ")}` : "";
      const texte = brief.trim() || "Pas de brief écrit : tout est dans les pièces jointes (mail du client, captures).";
      await refabriquer(id, coPropre, texte + jointsTxt, photos);
      if (moi && lien) {
        try {
          const did = lien === "__creer" ? await creerDossier(nomACreer, moi) : lien;
          await lierDossier(id, did); memoriserChemin(did, chemin);
        } catch (err) { toast.error("Mes Dossiers non relié : " + String(err)); }
      }
      toast.success(`Refabrication ${coPropre} demandée à DossIzy`);
      reveiller(); onFait();
    } catch (err) { toast.error(String(err)); } finally { setEnvoi(false); }
  };
  return (
    <div data-collage-local

      className="flex flex-col gap-3 rounded-xl border border-[var(--vz-border)] bg-[var(--vz-surface2)] p-3.5">
      <p className="m-0 flex items-center gap-2 text-[14.5px] font-semibold"><Hammer className="w-4 h-4 text-[var(--vz-accent-hi)]" /> Refabrication</p>
      <p className="m-0 text-[12.5px] text-[var(--vz-muted)]">Un nouveau dossier FreshProcess, rangé dans le dossier d'origine. DossIzy relit tout, te fait un constat et te propose les étapes à refaire (nouveau BAT, nouvelle FAB…). Le BAT et la FAB d'origine ne sont jamais modifiés.</p>
      <label htmlFor="rf-co" className="flex flex-col gap-1 text-[12.5px] font-semibold">Numéro du nouveau dossier FreshProcess
        <input id="rf-co" value={co} onChange={(e) => { setCo(e.target.value); coManuelRef.current = e.target.value.trim() !== ""; setIntrouvable(false); }}
          placeholder={lecture ? "Lecture des pièces…" : "Lu tout seul sur la capture FreshProcess, ou à taper (CO2612-6051)"} className={CHAMP + " py-1.5 px-2.5 text-[13.5px] font-normal"} />
      </label>
      <span className={`-mt-1.5 flex items-center gap-1.5 text-[12px] ${coValide ? "text-[var(--vz-muted)]" : "text-[var(--vz-muted)] opacity-70"}`} style={MONO}>
        {lecture && <Loader2 className="w-3.5 h-3.5 animate-spin" />}{lecture ? "Numéro cherché dans les pièces (quelques secondes)…" : introuvable && !coValide ? "Numéro non trouvé dans les pièces : colle la capture FreshProcess ou tape-le" : `Rangé dans : ${chemin}`}</span>
      <label htmlFor="rf-brief" className="flex flex-col gap-1 text-[12.5px] font-semibold"><span>Brief : ce qui ne va pas, ce qu'il faut refaire <span className="font-normal text-[var(--vz-muted)]">(facultatif si tu joins le mail du client)</span></span>
        <textarea id="rf-brief" value={brief} onChange={(e) => setBrief(e.target.value)} rows={4}
          placeholder="Ex. : la cliente veut un logo de 140 cm de long, lettres de 20 cm de haut (le BAT validé disait 100 cm et lettres de 14 cm). Refait à 50 %."
          className={CHAMP + " py-2 px-2.5 text-[13.5px] font-normal resize-y"} />
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <label className={PETIT_BOUTON + " cursor-pointer"}><Upload className="w-4 h-4" /> Joindre le mail du client, des captures
          <input type="file" multiple className="hidden" onChange={(e) => { void deposer(e.target.files); e.target.value = ""; }} />
        </label>
        <span className="text-[12px] text-[var(--vz-muted)]">ou glisse-les ici, ou colle une capture (Ctrl+V)</span>
      </div>
      {(photos.length > 0 || pieces.length > 0) && (
        <span className="text-[12.5px] font-semibold text-[var(--vz-ok)]">{[photos.length ? `${photos.length} image${photos.length > 1 ? "s" : ""}` : "", pieces.length ? `${pieces.length} fichier${pieces.length > 1 ? "s" : ""} (${pieces.join(", ")})` : ""].filter(Boolean).join(" · ")} joint{photos.length + pieces.length > 1 ? "s" : ""}</span>
      )}
      <label htmlFor="rf-lien" className="flex flex-col gap-1 text-[12.5px] font-semibold">Dans Mes Dossiers
        <ChoixMesDossiers id="rf-lien" valeur={lien} onChange={setLien} liste={liste} nomACreer={nomACreer} />
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={envoi || lecture} onClick={() => void lancer()} className={BOUTON_PRINCIPAL + " min-h-[38px] text-[14px] disabled:opacity-60"}>{envoi || lecture ? <Loader2 className="w-4 h-4 animate-spin" /> : <Hammer className="w-4 h-4" />} {lecture ? "Lecture du numéro…" : "Lancer la refabrication"}</button>
        <button type="button" disabled={envoi} onClick={onFermer} className={BOUTON_SECONDAIRE + " min-h-[38px] text-[14px]"}>Annuler</button>
      </div>
    </div>
  );
}

function memoriserChemin(dossierId: string, chemin: string) {
  try { const m = JSON.parse(localStorage.getItem(CLE_CHEMINS) || "{}"); m[dossierId] = chemin; localStorage.setItem(CLE_CHEMINS, JSON.stringify(m)); } catch { /* mémoire locale facultative */ }
}

/** Liste « Mes Dossiers » : un de mes dossiers, « Créer », ou « Ne pas lier » */
function ChoixMesDossiers({ id, valeur, onChange, liste, nomACreer }: { id: string; valeur: string; onChange: (v: string) => void; liste: DossierLie[]; nomACreer: string }) {
  return (
    <select id={id} value={valeur} onChange={(e) => onChange(e.target.value)} className={CHAMP + " py-2 text-[14px]"}>
      <option value="__creer">Créer « {nomACreer || "nom du dossier"} » dans Mes Dossiers</option>
      <option value="">Ne pas lier</option>
      {liste.length > 0 && <optgroup label="Mes dossiers en cours">{liste.map((d) => <option key={d.id} value={d.id}>{d.nom} · {d.statut}</option>)}</optgroup>}
    </select>
  );
}

/** Panneau Livrables : le dossier lié dans « Mes Dossiers » (l'IA y met les commentaires, propose statut et BAT envoyés) */
function LienMesDossiers({ etat }: { etat: EtatSession }) {
  const moi = useAuthStore((st) => st.profile?.id ?? null);
  const lie = etat.demande.dossier.id ?? null;
  const [d, setD] = useState<DossierLie | null>(null);
  const [liste, setListe] = useState<DossierLie[] | null>(null);
  const [choix, setChoix] = useState("");
  const [envoi, setEnvoi] = useState(false);
  useEffect(() => { if (lie) lireDossier(lie).then(setD).catch(() => setD(null)); else setD(null); }, [lie, etat.session?.maj]);
  const ouvrirChoix = async () => {
    if (!moi) return;
    const l = await mesDossiers(moi).catch(() => []); setListe(l);
    setChoix(meilleurCandidat(l, etat.demande.dossier.chemin)?.id ?? "__creer");
  };
  const lier = async () => {
    if (!moi) return;
    setEnvoi(true);
    try {
      const dossierId = choix === "__creer" ? await creerDossier(etat.demande.dossier.nom, moi) : choix || null;
      await lierDossier(etat.demande.id, dossierId);
      if (dossierId) memoriserChemin(dossierId, etat.demande.dossier.chemin);
      toast.success(dossierId ? "Dossier lié à Mes Dossiers" : "Lien retiré"); setListe(null);
    } catch (err) { toast.error(String(err instanceof Error ? err.message : err)); } finally { setEnvoi(false); }
  };
  return (
    <div className="flex flex-col gap-1.5">
      <h3 className="m-0 mb-0.5 flex items-center gap-1.5 text-[11.5px] font-bold uppercase tracking-wide text-[var(--vz-muted)]"><FolderKanban className="w-3.5 h-3.5" /> Mes Dossiers</h3>
      {liste === null ? (
        <div className="flex items-center gap-2 px-2 text-[13.5px]">
          <span className="flex-1 min-w-0 truncate">{lie ? (d ? <><strong>{d.nom}</strong> · {d.statut}</> : "Dossier lié") : <span className="text-[var(--vz-muted)]">Pas lié : DossIzy ne peut pas le tenir à jour</span>}</span>
          <button type="button" onClick={() => void ouvrirChoix()} className="shrink-0 text-[12.5px] text-[var(--vz-muted)] underline hover:text-[var(--vz-text)]">{lie ? "Changer" : "Lier"}</button>
        </div>
      ) : (
        <div className="flex flex-col gap-1.5">
          <ChoixMesDossiers id="at-lien" valeur={choix} onChange={setChoix} liste={liste} nomACreer={etat.demande.dossier.nom} />
          <div className="flex gap-2">
            <button type="button" disabled={envoi} onClick={() => void lier()} className={BOUTON_PRINCIPAL + " min-h-[32px] px-3 text-[13px]"}>{envoi ? <Loader2 className="w-4 h-4 animate-spin" /> : "Enregistrer"}</button>
            <button type="button" onClick={() => setListe(null)} className={PETIT_BOUTON + " min-h-[32px]"}>Annuler</button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Temps de travail réel de l'IA sur le dossier (hors temps de réponse de l'utilisateur), étape par étape */
function TempsClaude({ id, cle }: { id: string; cle: string }) {
  const [t, setT] = useState<TempsDossier | null>(null);
  const [ouvert, setOuvert] = useState(false);   // replié par défaut
  useEffect(() => { let vivant = true; tempsDossier(id).then((r) => { if (vivant) setT(r); }).catch(() => undefined); return () => { vivant = false; }; }, [id, cle]);
  if (!t || !t.etapes.length) return null;
  return (
    <div className="flex flex-col gap-1.5">
      <button type="button" onClick={() => setOuvert((o) => !o)} aria-expanded={ouvert}
        className={`${APPUI} flex items-center gap-1.5 rounded-lg px-1 py-1 text-left text-[11.5px] font-bold uppercase tracking-wide text-[var(--vz-muted)] hover:text-[var(--vz-text)]`}>
        <Clock className="w-3.5 h-3.5" /> Temps de DossIzy
        <span className="ml-auto normal-case font-semibold tracking-normal tabular-nums">{duree(t.total_ms)}</span>
        <ChevronDown className={`w-4 h-4 transition-transform ${ouvert ? "rotate-180" : ""}`} />
      </button>
      {ouvert && <>
      {t.etapes.map((e) => (
        <div key={e.id} className="rounded-lg px-2 py-1">
          <div className="flex items-baseline justify-between gap-2 text-[13.5px]">
            <span className="font-semibold truncate">{titreEtape(e.id)}</span>
            <span className="shrink-0 font-semibold tabular-nums">{duree(e.total_ms)}</span>
          </div>
          {e.corrections_ms > 0 && (
            <div className="text-[12px] text-[var(--vz-muted)]">1re version {duree(e.production_ms)} · corrections {duree(e.corrections_ms)} ({e.allers_retours} aller{e.allers_retours > 1 ? "s" : ""}-retour{e.allers_retours > 1 ? "s" : ""})</div>
          )}
        </div>
      ))}
      <div className="flex items-baseline justify-between gap-2 border-t border-[var(--vz-border)] px-2 pt-1.5 text-[13.5px]">
        <span className="font-bold">Total{t.en_cours ? " (en cours)" : ""}</span>
        <span className="font-bold tabular-nums">{duree(t.total_ms)}</span>
      </div>
      <p className="m-0 px-2 text-[11.5px] text-[var(--vz-muted)]">Temps où DossIzy travaille vraiment, sans tes délais de réponse{(t.attente_adobe_ms ?? 0) > 60000 ? ` ni ses ${duree(t.attente_adobe_ms ?? 0)} d'attente d'Adobe (pris par un autre dossier)` : ""}</p>
      </>}
    </div>
  );
}

// =================================================================== nouveau dossier
const taille = (o: number) => (o < 1048576 ? `${Math.max(1, Math.round(o / 1024))} Ko` : `${(o / 1048576).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} Mo`);
function IconePiece({ f }: { f: File }) {
  if (estImage(f)) return <FileImage className="w-4 h-4 shrink-0 text-[var(--vz-accent-hi)]" />;
  if (/\.eml$/i.test(f.name)) return <Mail className="w-4 h-4 shrink-0 text-[var(--vz-accent-hi)]" />;
  return <FileText className="w-4 h-4 shrink-0 text-[var(--vz-muted)]" />;
}
/** Titre de section du formulaire */
const Section = ({ n, titre, aide, children }: { n: number; titre: string; aide?: string; children: React.ReactNode }) => (
  <section className="grid gap-4 md:grid-cols-[200px_minmax(0,1fr)] py-6 border-t border-[var(--vz-border)] first:border-t-0 first:pt-0">
    <div className="flex gap-3 md:flex-col md:gap-1">
      <span className="text-[12px] font-bold text-[var(--vz-accent-hi)]">{String(n).padStart(2, "0")}</span>
      <div><h2 className="m-0 text-[15px] font-semibold">{titre}</h2>{aide && <p className="m-0 mt-1 text-[12.5px] leading-snug text-[var(--vz-muted)]">{aide}</p>}</div>
    </div>
    <div className="min-w-0 flex flex-col gap-3">{children}</div>
  </section>
);

// =================================================================== « Choisir depuis FreshProcess » (Jordan, 16/12/2026)
/** Mes tâches FreshProcess (À faire / en cours d'abord, puis Bloquées) : le projet choisi est lu dans FreshProcess et joint au
 *  dossier comme une pièce texte — plus besoin de capture. Lecture seule, avec le compte FreshProcess du navigateur de DossIzy. */
export function ChoixFreshProcess({ onFiche }: { onFiche: (f: File[]) => void }) {
  const [etat, setEtat] = useState<"charge" | "pret" | "erreur">("charge");
  const [taches, setTaches] = useState<TacheFp[]>([]);
  const [message, setMessage] = useState<{ texte: string; compte?: string } | null>(null);
  const [lu, setLu] = useState<string | null>(null);          // heure de la dernière lecture
  const [encours, setEncours] = useState<string | null>(null);
  const [joints, setJoints] = useState<string[]>([]);
  const [filtre, setFiltre] = useState("");
  const charger = useCallback(async () => {
    setEtat("charge"); setMessage(null);
    try {
      const r = await fpTaches();
      if (r.erreur_compte) { setMessage({ texte: r.erreur_compte }); setEtat("erreur"); return; }
      if (r.connexion) { setMessage({ texte: "FreshProcess demande une connexion.", compte: r.compte }); setEtat("erreur"); return; }
      if (!r.trouve) { setMessage({ texte: `Ton nom (${r.moi || "?"}) n'apparaît pas dans la page Tâches de FreshProcess : vérifie ses filtres.` }); setEtat("erreur"); return; }
      setTaches((r.taches ?? []).filter((x) => x.statut !== "Fait" && x.statut !== "Refusé"));
      setLu(new Date().toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }));
      setEtat("pret");
    } catch (e) { setMessage({ texte: String(e instanceof Error ? e.message : e) }); setEtat("erreur"); }
  }, []);
  useEffect(() => { void charger(); }, [charger]);
  const prendre = async (t: TacheFp) => {
    if (encours) return;
    setEncours(t.titre); setMessage(null);
    try {
      const p = await fpProjet(t.ref);
      if (p.connexion) { setMessage({ texte: "FreshProcess demande une connexion.", compte: p.compte }); return; }
      onFiche([ficheProjetFp(t, p), ...piecesCollecteFp(p.collecte)]);
      setJoints((j) => [...j, t.titre]);
    } catch (e) { setMessage({ texte: `Lecture du projet ${t.ref} impossible : ${String(e instanceof Error ? e.message : e)}` }); }
    finally { setEncours(null); }
  };
  const q = filtre.trim().toLowerCase();
  const visibles = taches.filter((x) => !q || x.titre.toLowerCase().includes(q));
  const groupes = [
    { titre: "À faire", liste: visibles.filter((x) => x.statut !== "Bloqué") },
    { titre: "Bloquées", liste: visibles.filter((x) => x.statut === "Bloqué") },
  ].filter((g) => g.liste.length);
  const PASTILLE: Record<string, string> = {
    "A faire": "bg-[var(--vz-surface2)] text-[var(--vz-muted)]",
    "En cours": "bg-[var(--vz-ok-bg)] text-[var(--vz-ok)]",
    "Bloqué": "bg-[var(--vz-ale-bg)] text-[var(--vz-ale)]",
  };
  return (
    <div className="rounded-xl border border-[var(--vz-border)] bg-[var(--vz-surface)] overflow-hidden">
      <div className="flex items-center gap-3 px-4 py-3 border-b border-[var(--vz-border)]">
        <FolderKanban className="w-4 h-4 shrink-0 text-[var(--vz-accent-hi)]" />
        <div className="min-w-0 flex-1">
          <div className="text-[14px] font-semibold">Mes dossiers FreshProcess</div>
          <div className="text-[12.5px] text-[var(--vz-muted)]">Choisis le dossier : DossIzy lit le projet lui-même, sans capture.</div>
        </div>
        {etat === "pret" && taches.length > 5 && (
          <label className="flex items-center gap-1.5 rounded-lg border border-[var(--vz-border)] bg-[var(--vz-surface2)] px-2 py-1">
            <Search className="w-3.5 h-3.5 text-[var(--vz-muted)]" />
            <input value={filtre} onChange={(e) => setFiltre(e.target.value)} placeholder="Filtrer" aria-label="Filtrer les dossiers"
              className="w-[120px] bg-transparent text-[13px] text-[var(--vz-text)] outline-none placeholder:text-[var(--vz-muted)]" />
          </label>
        )}
        <button type="button" onClick={() => void charger()} disabled={etat === "charge"} title={lu ? `Lu à ${lu} · recharger` : "Recharger"}
          className={`${APPUI} grid place-items-center w-8 h-8 rounded-lg text-[var(--vz-muted)] hover:text-[var(--vz-text)] hover:bg-[var(--vz-surface2)]`}>
          {etat === "charge" ? <Loader2 className="w-4 h-4 animate-spin" /> : <RotateCcw className="w-4 h-4" />}</button>
      </div>
      {etat === "charge" && !taches.length && (
        <div className="flex items-center gap-2 px-4 py-4 text-[13px] text-[var(--vz-muted)]"><Loader2 className="w-4 h-4 animate-spin" /> Lecture de tes tâches dans FreshProcess…</div>
      )}
      {etat === "pret" && !groupes.length && <div className="px-4 py-4 text-[13px] text-[var(--vz-muted)]">{q ? "Aucun dossier ne correspond." : "Aucune tâche à faire ou bloquée à ton nom."}</div>}
      {groupes.length > 0 && (
        <div className="max-h-[300px] overflow-y-auto">
          {groupes.map((g) => (
            <div key={g.titre}>
              <div className="sticky top-0 z-[1] bg-[var(--vz-surface)] px-4 pt-2.5 pb-1 text-[11px] font-bold uppercase tracking-wide text-[var(--vz-muted)]">{g.titre} · {g.liste.length}</div>
              <ul className="m-0 p-0 list-none">
                {g.liste.map((x) => {
                  const joint = joints.includes(x.titre), charge = encours === x.titre;
                  return (
                    <li key={x.titre}>
                      <button type="button" disabled={!!encours || joint} onClick={() => void prendre(x)}
                        className={`${APPUI} w-full text-left flex items-center gap-3 px-4 py-2.5 border-t border-[var(--vz-border)] ${joint ? "bg-[var(--bz-accent-bg)]" : "hover:bg-[var(--vz-surface2)]"}`}>
                        <span style={MONO} className="shrink-0 rounded-md bg-[var(--vz-surface2)] px-1.5 py-0.5 text-[11.5px] text-[var(--vz-muted)]">{x.ref}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13.5px]"><b className="font-semibold">{x.client}</b>{x.projet && <span className="text-[var(--vz-muted)]"> — {x.projet}</span>}</span>
                          <span className="block truncate text-[12px] text-[var(--vz-muted)]">{x.tache}{x.dates && x.dates !== "-" ? ` · ${x.dates}` : ""}</span>
                        </span>
                        {charge ? <Loader2 className="w-4 h-4 shrink-0 animate-spin text-[var(--vz-accent-hi)]" />
                          : joint ? <span className="flex shrink-0 items-center gap-1 text-[12px] font-semibold text-[var(--vz-accent-hi)]"><Check className="w-4 h-4" /> Joint</span>
                          : <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11.5px] font-semibold ${PASTILLE[x.statut] ?? PASTILLE["A faire"]}`}>{x.statut || "A faire"}</span>}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      )}
      {message && (
        <div className="flex flex-wrap items-center gap-2 border-t border-[var(--vz-border)] px-4 py-2.5 text-[13px] text-[var(--vz-muted)]">
          <AlertTriangle className="w-4 h-4 shrink-0 text-[var(--vz-ale)]" /> <span className="min-w-0 flex-1">{message.texte}</span>
          {message.compte && <button type="button" onClick={() => void ouvrirCompte(message.compte!).catch((e) => toast.error(String(e)))} className={PETIT_BOUTON}>Se connecter à FreshProcess</button>}
          {etat === "erreur" && <button type="button" onClick={() => void charger()} className={PETIT_BOUTON}><RotateCcw className="w-3.5 h-3.5" /> Réessayer</button>}
        </div>
      )}
    </div>
  );
}

function NouveauDossier({ prenom, onCreee, onAnnuler }: { prenom: string; onCreee: (id: string) => void; onAnnuler?: () => void }) {
  const moi = useAuthStore((st) => st.profile?.id ?? null);
  const [chemin, setChemin] = useState("");
  const [cheminManuel, setCheminManuel] = useState(false);
  const [nom, setNom] = useState("");
  const [nomManuel, setNomManuel] = useState(false);
  const [liste, setListe] = useState<DossierLie[]>([]);
  const [lien, setLien] = useState("__creer");          // dossier de Mes Dossiers : un de mes dossiers, « __creer » ou "" (ne pas lier)
  const [lienTouche, setLienTouche] = useState(false);
  useEffect(() => { if (moi) mesDossiers(moi).then(setListe).catch(() => setListe([])); }, [moi]);
  useEffect(() => { if (!lienTouche) setLien(meilleurCandidat(liste, chemin)?.id ?? "__creer"); }, [chemin, liste, lienTouche]);
  const [etapes, setEtapes] = useState<string[]>(ETAPES_ATELIER.filter((e) => e.defaut).map((e) => e.id));
  const [consignes, setConsignes] = useState("");
  const [modeles, setModeles] = useState<ModeleBat[]>(MODELES_BAT.filter((m) => m.defaut).map((m) => m.id));
  const [cree, setCree] = useState(false);
  // livrables cochés d'office d'après le devis et les tâches FP (couleur à part) ; une case touchée à la main ne bouge plus
  const [detectes, setDetectes] = useState<LivrableDetecte[] | null>(null);
  const [detection, setDetection] = useState(false);
  const [touches, setTouches] = useState<string[]>([]);
  const tourLivrables = useRef(0);

  // pièces FreshProcess (capture du dossier, mails, PDF, photos…) : lues dès qu'on les dépose
  const [pieces, setPieces] = useState<File[]>([]);
  const [survol, setSurvol] = useState(false);
  const [lecture, setLecture] = useState<LecturePieces | null>(null);
  const [lit, setLit] = useState(false);
  const [erreurLecture, setErreurLecture] = useState<string | null>(null);
  const champPieces = useRef<HTMLInputElement>(null);
  const tour = useRef(0);
  const ajouter = (l: FileList | File[] | null) => {
    const nouvelles = Array.from(l ?? []).filter((f) => !pieces.some((p) => p.name === f.name && p.size === f.size));
    if (nouvelles.length) setPieces((p) => [...p, ...nouvelles]);
  };
  // devis de la commande, lu dans Dolibarr dès que les pièces donnent la référence CO, ou à défaut PR (comme VérifIzy) : joint au dossier
  const [devis, setDevis] = useState<DevisDolibarrDossizy | null>(null);
  const refDevis = refDolibarr(lecture);
  useEffect(() => {
    if (!refDevis) { setDevis(null); return; }
    if (devis?.ref === refDevis && devis.etat !== "absent") return;
    let annule = false;
    setDevis({ etat: "recherche", ref: refDevis });
    void devisDolibarr(refDevis).then((d) => { if (!annule) setDevis(d); });
    return () => { annule = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refDevis]);
  // Ctrl+V n'importe où sur l'écran (pas seulement quand la zone de dépôt a le focus, qu'elle perd après le premier collage) :
  // chaque capture collée est jointe. Le presse-papiers la nomme toujours « image.png » : on la renomme « capture-N ».
  const collees = useRef(0);
  useEffect(() => {
    const coller = (e: ClipboardEvent) => {
      const f = Array.from(e.clipboardData?.files ?? []);
      if (!f.length) return;                                  // texte : collage normal dans le champ
      e.preventDefault();
      ajouter(f.map((x) => estImage(x) && /^image\.\w+$/i.test(x.name)
        ? new File([x], `capture-${++collees.current}.${x.name.split(".").pop()}`, { type: x.type, lastModified: x.lastModified })
        : x));
    };
    window.addEventListener("paste", coller);
    return () => window.removeEventListener("paste", coller);
  });
  useEffect(() => {
    // fiche FreshProcess (.txt) comprise : « Choisir depuis FreshProcess » ne joint aucune capture (Jordan, 16/12/2026)
    const lisibles = pieces.filter((f) => estImage(f) || /\.(eml|pdf|txt)$/i.test(f.name));
    if (!lisibles.length) { setLecture(null); return; }
    const n = ++tour.current;
    setLit(true); setErreurLecture(null);
    const t = setTimeout(() => {
      lirePieces(pieces, racineServeur()).then((l) => {
        if (n !== tour.current) return;   // une pièce a été ajoutée entre-temps : la lecture suivante fait foi
        setLecture(l);
        if (!cheminManuel && l.chemin) setChemin(l.chemin);
        if (!nomManuel && l.nom) setNom(l.nom);
        if (l.mister_enseignes) setModeles(["mister_enseignes"]);
      }).catch((e) => { if (n === tour.current) setErreurLecture(String(e)); })
        .finally(() => { if (n === tour.current) setLit(false); });
    }, 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pieces]);
  // en parallèle, plus long (devis, tâches, mails) : la création ne l'attend pas
  useEffect(() => {
    if (!pieces.length) { setDetectes(null); return; }
    const n = ++tourLivrables.current;
    setDetection(true);
    const t = setTimeout(() => {
      // le devis retrouvé dans Dolibarr compte comme une pièce : les livrables vendus y sont lus
      detecterLivrables(devis?.etat === "trouve" && devis.fichier ? [...pieces, devis.fichier] : pieces).then((l) => {
        if (n !== tourLivrables.current) return;
        setDetectes(l);
        const ids = new Set(l.map((x) => x.id as string));
        // cases pilotées par la détection : maquette, mise en situation, BAT, VT, provisoire, mairie, BAT définitif
        const pilotees = ["maquette", "mise_en_situation", "bat", "vt", "provisoire", "mairie", "bat_definitif"];
        setEtapes((av) => ETAPES_ATELIER.map((e) => e.id as string).filter((id) =>
          touches.includes(id) || !pilotees.includes(id) ? av.includes(id) : ids.has(id)));
      }).catch(() => { if (n === tourLivrables.current) setDetectes(null); })
        .finally(() => { if (n === tourLivrables.current) setDetection(false); });
    }, 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pieces, devis?.etat]);
  const nomFinal = nom.trim() || (chemin.trim() ? nomDepuisChemin(chemin.trim()) : "");
  const aCreer = !!lecture && !lecture.existe && chemin.trim() === lecture.chemin;

  const parcourir = async () => { const c = await choisirDossier({ directory: true, defaultPath: racineServeur(), title: "Dossier client" }); if (typeof c === "string") { setChemin(c); setCheminManuel(true); } };
  const lancer = async () => {
    if (!chemin.trim()) return toast.error("Indique le dossier client (dépose les pièces FreshProcess, ou Parcourir).");
    if (!modeles.length) return toast.error("Choisis un modèle de BAT.");
    setCree(true);
    try {
      const n = nomFinal || nomDepuisChemin(chemin.trim());
      const dossierId = lien === "__creer" && moi ? await creerDossier(n, moi) : lien || null;
      if (dossierId) memoriserChemin(dossierId, chemin.trim());
      const avis = aCreer ? "Nouveau client : le dossier client n'existe pas encore sur le serveur. Travaille à partir des pièces jointes ; il sera créé à ce chemin au rangement.\n" : "";
      const id = await creerSession({ chemin: chemin.trim(), nom: n, etapes, consignes: avis + consignes, par: prenom, modeles, dossier_id: dossierId });
      const doli = devis?.etat === "trouve" && devis.fichier ? devis : null;
      if (pieces.length || doli) {
        const photos: string[] = [], autres: string[] = [];
        for (const f of pieces) { if (estImage(f)) photos.push(await deposerPhoto(id, f)); else autres.push(await deposerPiece(id, f)); }
        let texteDevis = "";
        if (doli?.fichier) {
          const nomDevis = await deposerPiece(id, doli.fichier);
          const notes = [doli.notes?.publique?.trim() && `note publique :\n${texteDepuisHtml(doli.notes.publique)}`, doli.notes?.privee?.trim() && `note privée :\n${texteDepuisHtml(doli.notes.privee)}`].filter(Boolean).join("\n\n");
          texteDevis = `\n\nDevis de la commande ${doli.ref}, récupéré automatiquement dans Dolibarr : « ${nomDevis} » (dossier « pieces » de la session).${notes ? `\n\n${notes}` : ""}`;
        }
        await envoyerEntree(id, { type: "photo", photos,
          texte: `Pièces FreshProcess jointes au dossier${autres.length ? ` (dans le dossier « pieces » de la session : ${autres.join(" ; ")})` : ""}${texteDevis}` });
      }
      reveiller();
      onCreee(id);
    } catch (e) { toast.error(String(e)); } finally { setCree(false); }
  };

  return (
    <section className="flex-1 min-w-0 h-full flex flex-col">
      <header className="shrink-0 flex items-center justify-between gap-4 border-b border-[var(--vz-border)] px-8 py-4">
        <div className="min-w-0">
          <h1 style={SORA} className="m-0 font-bold text-[20px] tracking-[-0.3px]">Nouveau dossier</h1>
          <p className="m-0 text-[13px] text-[var(--vz-muted)]">Choisis ton dossier FreshProcess ou dépose ses pièces : DossIzy trouve le client et son dossier sur le serveur.</p>
        </div>
        {onAnnuler && <button type="button" onClick={onAnnuler} className={PETIT_BOUTON}><X className="w-4 h-4" /> Annuler</button>}
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="max-w-[880px] mx-auto px-8 py-8">
          <Section n={1} titre="Pièces FreshProcess" aide="Capture du dossier, mails (.eml), PDF, photos… tout ce que tu as. Elles sont jointes au dossier.">
            <ChoixFreshProcess onFiche={(f) => ajouter(f)} />
            <div className="flex items-center gap-3 text-[12px] text-[var(--vz-muted)]"><span className="h-px flex-1 bg-[var(--vz-border)]" />ou dépose les pièces (captures, mails, PDF)<span className="h-px flex-1 bg-[var(--vz-border)]" /></div>
            <div onDragOver={(e) => { e.preventDefault(); setSurvol(true); }} onDragLeave={() => setSurvol(false)}
              onDrop={(e) => { e.preventDefault(); setSurvol(false); ajouter(e.dataTransfer.files); }}
              onClick={() => champPieces.current?.click()} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); champPieces.current?.click(); } }}
              tabIndex={0} role="button" aria-label="Déposer des pièces"
              className={`cursor-pointer rounded-xl border-2 border-dashed px-5 py-6 flex flex-col items-center gap-1.5 text-center outline-none transition-colors focus-visible:border-[var(--vz-accent-hi)] ${survol ? "border-[var(--vz-accent-hi)] bg-[var(--bz-accent-bg)]" : "border-[var(--vz-border)] hover:border-[var(--vz-accent-hi)] hover:bg-[var(--vz-surface2)]"}`}>
              <input ref={champPieces} type="file" multiple className="hidden" onChange={(e) => { ajouter(e.target.files); e.target.value = ""; }} />
              <Upload className="w-5 h-5 text-[var(--vz-accent-hi)]" />
              <span className="text-[14px] font-semibold">Glisse les pièces ici</span>
              <span className="text-[12.5px] text-[var(--vz-muted)]">ou clique pour les choisir · Ctrl+V pour coller une capture (autant de fois que tu veux)</span>
            </div>
            {pieces.length > 0 && (
              <ul className="m-0 p-0 list-none rounded-xl border border-[var(--vz-border)] divide-y divide-[var(--vz-border)]">
                {pieces.map((f, i) => (
                  <li key={`${f.name}-${f.size}`} className="flex items-center gap-3 px-3 py-2 text-[13.5px]">
                    <IconePiece f={f} />
                    <span className="flex-1 min-w-0 truncate" title={f.name}>{f.name}</span>
                    <span className="shrink-0 text-[12px] text-[var(--vz-muted)]">{taille(f.size)}</span>
                    <button type="button" onClick={() => setPieces(pieces.filter((_, j) => j !== i))} aria-label={`Retirer ${f.name}`}
                      className={`${APPUI} grid place-items-center w-6 h-6 rounded-md text-[var(--vz-muted)] hover:text-[var(--vz-text)] hover:bg-[var(--vz-surface2)]`}><X className="w-3.5 h-3.5" /></button>
                  </li>
                ))}
              </ul>
            )}
            {(lit || lecture || erreurLecture) && (
              <div aria-live="polite" className={`rounded-xl border px-4 py-3 flex items-start gap-3 ${erreurLecture ? "border-[var(--vz-err-bord)] bg-[var(--vz-err-bg)]" : "border-[var(--bz-accent-bord)] bg-[var(--bz-accent-bg)]"}`}>
                {lit ? <Loader2 className="w-4 h-4 mt-0.5 shrink-0 animate-spin text-[var(--vz-accent-hi)]" /> : erreurLecture ? <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-[var(--vz-err)]" /> : <Sparkles className="w-4 h-4 mt-0.5 shrink-0 text-[var(--vz-accent-hi)]" />}
                <div className="min-w-0 flex flex-col gap-0.5">
                  {lit ? <span className="text-[13.5px]">Lecture des pièces et recherche du dossier sur le serveur…</span>
                    : erreurLecture ? <span className="text-[13.5px] text-[var(--vz-err)]">{erreurLecture}</span>
                    : lecture && <>
                      <span className="text-[13.5px] font-semibold">{[lecture.client, lecture.magasin, lecture.ville, lecture.reference].filter(Boolean).join(" · ") || "Client non trouvé dans les pièces"}</span>
                      <span className="text-[12.5px] text-[var(--vz-muted)]">{lecture.explication}</span>
                    </>}
                </div>
              </div>
            )}
            {!lit && lecture && !refDevis && (
              <div aria-live="polite" className="rounded-xl border px-4 py-3 flex items-start gap-3 border-[var(--vz-border)] bg-[var(--vz-surface2)]">
                <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-[var(--vz-muted)]" />
                <div className="min-w-0 flex flex-col gap-0.5">
                  <span className="text-[13.5px] font-semibold">Devis non recherché dans Dolibarr</span>
                  <span className="text-[12.5px] text-[var(--vz-muted)]">Aucune référence de commande (CO…) ni de devis (PR…) dans les pièces · dépose le devis avec les pièces si tu l'as</span>
                </div>
              </div>
            )}
            {devis && (
              <div aria-live="polite" className={`rounded-xl border px-4 py-3 flex items-start gap-3 ${devis.etat === "absent" ? "border-[var(--vz-border)] bg-[var(--vz-surface2)]" : "border-[var(--bz-accent-bord)] bg-[var(--bz-accent-bg)]"}`}>
                {devis.etat === "recherche" ? <Loader2 className="w-4 h-4 mt-0.5 shrink-0 animate-spin text-[var(--vz-accent-hi)]" />
                  : devis.etat === "trouve" ? <FileText className="w-4 h-4 mt-0.5 shrink-0 text-[var(--vz-ok)]" />
                  : <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-[var(--vz-muted)]" />}
                <div className="min-w-0 flex flex-col gap-0.5">
                  {devis.etat === "recherche" ? <span className="text-[13.5px]">Recherche du devis {devis.ref} dans Dolibarr…</span>
                    : devis.etat === "trouve" ? <>
                      <span className="text-[13.5px] font-semibold">Devis {devis.ref} trouvé dans Dolibarr</span>
                      <span className="text-[12.5px] text-[var(--vz-muted)]">{devis.fichier?.name} · joint au dossier à la création</span>
                    </> : <>
                      <span className="text-[13.5px] font-semibold">Devis {devis.ref} non trouvé dans Dolibarr</span>
                      <span className="text-[12.5px] text-[var(--vz-muted)]">{devis.raison} · dépose-le avec les pièces si tu l'as</span>
                    </>}
                </div>
              </div>
            )}
          </Section>

          <Section n={2} titre="Dossier" aide="Proposé d'après les pièces : vérifie avant de lancer.">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="at-nom" className="text-[13px] font-semibold">Nom</label>
              <input id="at-nom" value={nom} onChange={(e) => { setNom(e.target.value); setNomManuel(true); }} placeholder={chemin.trim() ? nomDepuisChemin(chemin.trim()) : "CLIENT - VILLE  ou  MISTER ENSEIGNES - CLIENT"} className={CHAMP + " py-2.5"} />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="at-chemin" className="text-[13px] font-semibold flex items-center gap-2">Dossier client sur le serveur
                {lecture && chemin.trim() === lecture.chemin && (lecture.existe
                  ? <span className="rounded-full px-2 py-0.5 text-[11.5px] font-semibold text-[var(--vz-ok)] bg-[var(--vz-ok-bg)]">Trouvé</span>
                  : <span className="rounded-full px-2 py-0.5 text-[11.5px] font-semibold text-[var(--vz-ale)] bg-[var(--vz-ale-bg)]">À créer au rangement</span>)}
              </label>
              <div className="flex gap-2">
                <input id="at-chemin" value={chemin} onChange={(e) => { setChemin(e.target.value); setCheminManuel(true); }} placeholder="Z:\C\CAMIF HABITAT\LOURDES" style={MONO} className={CHAMP + " py-2.5 text-[13.5px]"} />
                <button type="button" onClick={() => void parcourir()} className={BOUTON_SECONDAIRE + " shrink-0"}><FolderOpen className="w-4 h-4" /> Parcourir</button>
              </div>
              {aCreer && <span className="text-[12.5px] text-[var(--vz-muted)]">Nouveau client ou nouvelle agence : DossIzy créera ce dossier au rangement. Modifie le chemin si besoin.</span>}
              {lecture && lecture.autres.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-[12.5px]">
                  <span className="text-[var(--vz-muted)]">Autres dossiers possibles :</span>
                  {lecture.autres.map((a) => (
                    <button key={a} type="button" onClick={() => { setChemin(a); setCheminManuel(true); }} style={MONO}
                      className={`${APPUI} rounded-md border border-[var(--vz-border)] px-2 py-0.5 text-[12px] hover:border-[var(--vz-accent-hi)]`}>{a}</button>
                  ))}
                </div>
              )}
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="at-mesdossiers" className="text-[13px] font-semibold">Mes Dossiers</label>
              <ChoixMesDossiers id="at-mesdossiers" valeur={lien} onChange={(v) => { setLien(v); setLienTouche(true); }} liste={liste} nomACreer={nomFinal} />
            </div>
          </Section>

          <Section n={3} titre="Livrables et suite" aide="Livrables cochés d'office d'après le devis et les tâches FP (en bleu, « Auto »). Coche ou décoche librement.">
            {(detection || detectes) && (
              <span aria-live="polite" className="inline-flex items-center gap-2 text-[12.5px] text-[var(--vz-muted)]">
                {detection ? <><Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--vz-que)]" /> Détection des livrables dans le devis et les tâches FP… (tu peux déjà lancer)</>
                  : <><Sparkles className="w-3.5 h-3.5 text-[var(--vz-que)]" /> {detectes?.length ? `${detectes.length} livrable${detectes.length > 1 ? "s" : ""} détecté${detectes.length > 1 ? "s" : ""} : survole une case pour voir pourquoi.` : "Aucun livrable trouvé dans les pièces : choisis-les."}</>}
              </span>
            )}
            {[{ titre: null as string | null, ids: ETAPES_ATELIER.filter((e) => !estSuite(e.id) && !estCachee(e.id)) }, { titre: "La suite", ids: ETAPES_ATELIER.filter((e) => estSuite(e.id)) }].map((groupe) => (
            <div key={groupe.titre ?? "livrables"} className="flex flex-col gap-2">
            {groupe.titre && (
              <div className="mt-2 flex items-baseline gap-2">
                <h3 className="m-0 text-[13.5px] font-semibold">{groupe.titre}</h3>
                <span className="text-[12.5px] text-[var(--vz-muted)]">une fois les livrables validés (le rangement reste facultatif)</span>
              </div>
            )}
            <div className="grid sm:grid-cols-2 gap-2">
              {groupe.ids.map((e) => {
                const coche = etapes.includes(e.id), bientot = "bientot" in e && e.bientot;
                const auto = coche && !touches.includes(e.id) ? detectes?.find((x) => x.id === e.id) : undefined;
                return (
                  <label key={e.id} title={auto ? `Détecté : ${auto.raison}` : undefined}
                    className={`flex items-start gap-3 rounded-xl border px-3.5 py-2.5 transition-colors ${bientot ? "opacity-45 cursor-not-allowed" : "cursor-pointer hover:border-[var(--vz-accent-hi)]"} ${auto ? "border-[var(--vz-que-bord)] bg-[var(--vz-que-bg)]" : coche ? "border-[var(--bz-accent-bord)] bg-[var(--bz-accent-bg)]" : "border-[var(--vz-border)]"}`}>
                    <input type="checkbox" className="mt-1" style={{ accentColor: auto ? "var(--vz-que)" : "var(--vz-accent)" }} checked={coche} disabled={bientot}
                      onChange={() => { setTouches((t) => t.includes(e.id) ? t : [...t, e.id]); setEtapes(coche ? etapes.filter((x) => x !== e.id) : ETAPES_ATELIER.map((x) => x.id).filter((x) => x === e.id || etapes.includes(x))); }} />
                    <span className="flex flex-col min-w-0">
                      <span className="flex items-center gap-2 text-[14px] font-semibold">{e.titre}{auto && <span className="rounded px-1.5 py-px text-[10.5px] font-bold uppercase tracking-wide text-[var(--vz-que)] bg-[var(--vz-que-bg)] border border-[var(--vz-que-bord)]">Auto</span>}</span>
                      <span className="text-[12.5px] text-[var(--vz-muted)]">{auto ? auto.raison : e.detail}</span>
                    </span>
                  </label>
                );
              })}
            </div>
            </div>
            ))}
          </Section>

          <Section n={4} titre="Modèle de BAT">
            {/* l'un OU l'autre, jamais les deux ; couleur de chaque marque : bleu Les Enseignistes, rouge Mister Enseignes */}
            <div role="radiogroup" className="grid sm:grid-cols-2 gap-2">
              {MODELES_BAT.map((m) => {
                const coche = modeles[0] === m.id;
                return (
                  <label key={m.id} style={{ borderColor: coche ? m.couleur : undefined, background: coche ? `${m.couleur}26` : undefined }}
                    className={`flex items-center gap-3 rounded-xl border px-3.5 py-2.5 cursor-pointer transition-colors ${coche ? "" : "border-[var(--vz-border)] hover:border-[var(--vz-accent-hi)]"}`}>
                    <input type="radio" name="at-modele" style={{ accentColor: m.couleur }} checked={coche} onChange={() => setModeles([m.id])} />
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: m.couleur }} />
                    <span className="text-[14px] font-semibold">{m.titre}</span>
                  </label>
                );
              })}
            </div>
          </Section>

          <Section n={5} titre="Message à DossIzy" aide="Facultatif : ce que les pièces ne disent pas.">
            <textarea id="at-consignes" aria-label="Message à DossIzy" rows={3} value={consignes} onChange={(e) => setConsignes(e.target.value)} className={CHAMP}
              placeholder="Ex. : le client fait la VT lui-même ; drapeau à confirmer ; pose des adhésifs en intérieur…" />
          </Section>
        </div>
      </div>

      <footer className="shrink-0 border-t border-[var(--vz-border)] bg-[var(--vz-surface)] px-8 py-3">
        <div className="max-w-[880px] mx-auto flex items-center justify-between gap-4">
          <span className="min-w-0 truncate text-[13px] text-[var(--vz-muted)]">
            {nomFinal ? <><b className="text-[var(--vz-text)] font-semibold">{nomFinal}</b> · {etapes.filter((x) => !estSuite(x)).length} livrable{etapes.filter((x) => !estSuite(x)).length > 1 ? "s" : ""}</> : "Dépose les pièces ou indique le dossier client."}
          </span>
          <button type="button" disabled={cree || !chemin.trim() || !etapes.length} onClick={() => void lancer()} className={BOUTON_PRINCIPAL + " min-h-[44px] px-5 shrink-0"}>
            {cree ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Confier à DossIzy
          </button>
        </div>
      </footer>
    </section>
  );
}

// =================================================================== tableau de bord (accueil de DossIzy)
type Filtre = "actifs" | "toi" | "cours" | "client" | "archives" | "total";
const COULEUR_ETAPE: Record<StatutEtape, string> = {
  valide: "bg-[var(--vz-ok)]", a_valider: "bg-[var(--vz-ale)]", en_cours: "bg-[var(--vz-accent-hi)]", a_corriger: "bg-[var(--vz-accent-hi)]",
  a_faire: "bg-[var(--vz-border)]", ignoree: "bg-transparent",
};
/** Main : qui doit agir sur ce dossier */
function Main({ r, travaille }: { r: ResumeSession; travaille: boolean }) {
  const g = groupeDossier(r, travaille);
  const [txt, cls] = g === "archives" ? ["Archivé", "text-[var(--vz-muted)] bg-[var(--vz-surface2)]"]
    : g === "toi" ? ["Toi", "text-[var(--vz-ale)] bg-[var(--vz-ale-bg)]"]
    : g === "client" ? ["Client", "text-[var(--vz-muted)] bg-[var(--vz-surface2)]"]
    : g === "cours" && !travaille && etatGlobal(r).ton === "fini" ? ["Terminé", "text-[var(--vz-muted)] bg-[var(--vz-surface2)]"]
    : g === "archiver" ? ["À archiver", "text-[var(--vz-ok)] bg-[var(--vz-ok-bg)] border border-[var(--vz-ok)]"]
    : ["DossIzy", "text-[var(--vz-accent-hi)] bg-[var(--bz-accent-bg)]"];
  return <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[12px] font-semibold ${cls}`}>{travaille && <Loader2 className="w-3 h-3 animate-spin" />}{txt}</span>;
}

function Accueil({ prenom, sessions, occupes, onOuvrir, onNouveau, onChange }: { prenom: string; sessions: ResumeSession[]; occupes: string[]; onOuvrir: (id: string) => void; onNouveau: () => void; onChange: () => void }) {
  const [filtre, setFiltre] = useState<Filtre>("actifs");
  const [recherche, setRecherche] = useState("");
  const moi = useAuthStore((st) => st.profile?.id ?? null);
  const queryClient = useQueryClient();
  // bloc des relances repliable (on ne relance pas forcément le jour même, mais il doit rester visible) — mémorisé
  const [voirRelances, setVoirRelances] = useState(() => { try { return localStorage.getItem("dossizy_voir_relances") !== "0"; } catch { return true; } });
  const basculerRelances = () => { const v = !voirRelances; setVoirRelances(v); try { localStorage.setItem("dossizy_voir_relances", v ? "1" : "0"); } catch { /* facultatif */ } };
  const actifs = sessions.filter((r) => !r.archive);
  const groupe = (r: ResumeSession) => groupeDossier(r, occupes.includes(r.id));
  // pas de compteur « À archiver » (Jordan, 02/12/2026) : archiver est un geste à faire, ces dossiers comptent dans « À toi de jouer »
  const filtreDe = (r: ResumeSession): Filtre => { const g = groupe(r); return g === "archiver" ? "toi" : g; };
  const compte = { toi: actifs.filter((r) => filtreDe(r) === "toi").length, cours: actifs.filter((r) => filtreDe(r) === "cours").length, client: actifs.filter((r) => filtreDe(r) === "client").length };
  // relances à faire : bloc à part, au-dessus des dossiers (appel conseillé d'abord, puis le plus en retard)
  const relances = actifs.map((r) => ({ r, e: etatRelance(r) })).filter((x): x is { r: ResumeSession; e: NonNullable<ReturnType<typeof etatRelance>> } => !!x.e?.due)
    .sort((a, b) => b.e.numero - a.e.numero || b.e.jours - a.e.jours);
  const derniere = derniereActivite;
  const ordre = { toi: 0, archiver: 1, cours: 2, client: 3, archives: 4 };
  const q = recherche.trim().toLowerCase();
  // « Totaux » : actifs et archivés réunis ; les autres filtres (sauf « Archivés ») ne montrent que les actifs
  const lignes = sessions
    .filter((r) => filtre === "total" || (filtre === "actifs" ? !r.archive : filtreDe(r) === filtre))
    .filter((r) => !q || r.demande.dossier.nom.toLowerCase().includes(q) || r.demande.dossier.chemin.toLowerCase().includes(q))
    .sort((a, b) => ordre[groupe(a)] - ordre[groupe(b)] || derniere(b).localeCompare(derniere(a)));
  const TUILES: Array<{ id: Filtre; titre: string; n: number; ton: string }> = [
    { id: "toi", titre: "À toi de jouer", n: compte.toi, ton: "text-[var(--vz-ale)]" },
    // « En cours » (comme l'onglet) : ce groupe compte aussi les dossiers terminés pas encore envoyés, pas seulement l'IA au travail
    { id: "cours", titre: "En cours", n: compte.cours, ton: "text-[var(--vz-accent-hi)]" },
    { id: "client", titre: "Attente retour client", n: compte.client, ton: "text-[var(--vz-text)]" },
    { id: "archives", titre: "Archivés", n: sessions.length - actifs.length, ton: "text-[var(--vz-text)]" },
    { id: "total", titre: "Totaux", n: sessions.length, ton: "text-[var(--vz-text)]" },
  ];
  const ONGLETS: Array<{ id: Filtre; titre: string }> = [{ id: "actifs", titre: "Actifs" }, { id: "toi", titre: "À toi" }, { id: "cours", titre: "En cours" }, { id: "client", titre: "Attente client" }, { id: "archives", titre: "Archivés" }, { id: "total", titre: "Totaux" }];
  return (
    <section className="flex-1 min-w-0 h-full overflow-y-auto">
      <div className="max-w-[1120px] mx-auto px-8 py-8 flex flex-col gap-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 style={SORA} className="m-0 font-bold text-[22px] tracking-[-0.4px]">Tableau de bord</h1>
            <p className="m-0 mt-0.5 text-[13.5px] text-[var(--vz-muted)]">Bonjour {prenom}. {[compte.toi ? `${compte.toi} dossier${compte.toi > 1 ? "s attendent" : " attend"} ta décision.` : "",
              ...(() => { const m = relances.filter((x) => x.e.mairie).length, c = relances.length - m;
                return [c ? `${c} client${c > 1 ? "s" : ""} à relancer.` : "", m ? `${m} point${m > 1 ? "s" : ""} mairie à faire.` : ""]; })()].filter(Boolean).join(" ") || "Rien ne t'attend pour l'instant."}</p>
          </div>
          <button type="button" onClick={onNouveau} className={BOUTON_PRINCIPAL + " min-h-[42px] px-5"}><Plus className="w-4 h-4" /> Nouveau dossier</button>
        </div>

        <div className="grid gap-3 grid-cols-2 sm:grid-cols-3 lg:grid-cols-5">
          {TUILES.map((t) => (
            <button key={t.id} type="button" onClick={() => setFiltre(filtre === t.id ? "actifs" : t.id)} aria-pressed={filtre === t.id}
              className={`${APPUI} ${CARTE} px-4 py-3.5 text-left flex items-center justify-between gap-3 hover:border-[var(--vz-accent-hi)] ${filtre === t.id ? "border-[var(--vz-accent-hi)] bg-[var(--bz-accent-bg)]" : ""}`}>
              <span className="text-[13px] font-semibold text-[var(--vz-muted)]">{t.titre}</span>
              <span style={SORA} className={`text-[26px] font-bold leading-none ${t.n ? t.ton : "text-[var(--vz-muted)]"}`}>{t.n}</span>
            </button>
          ))}
        </div>

        {relances.length > 0 && (
          <section aria-label="Relances à faire" className={`rounded-2xl border border-[var(--vz-err-bord)] bg-[var(--vz-err-bg)] flex flex-col gap-3 ${voirRelances ? "p-4" : "px-4 py-2.5"}`}>
            <button type="button" onClick={basculerRelances} aria-expanded={voirRelances}
              className={`${APPUI} m-0 flex items-center gap-2 text-left text-[14.5px] font-bold text-[var(--vz-err)]`}>
              <Clock className="w-4 h-4" /> Relances à faire · {relances.length}
              {!voirRelances && <span className="font-normal text-[13px] text-[var(--vz-muted)] truncate">· {relances.map(({ r }) => r.demande.dossier.nom).join(", ")}</span>}
              <ChevronDown className={`ml-auto w-4 h-4 shrink-0 transition-transform ${voirRelances ? "rotate-180" : ""}`} />
            </button>
            {voirRelances && <ul className="m-0 p-0 list-none flex flex-col gap-2">
              {relances.map(({ r, e }) => (
                <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl bg-[var(--vz-surface)] border border-[var(--vz-err-bord)] px-3.5 py-2.5">
                  <button type="button" onClick={() => onOuvrir(r.id)} className={`${APPUI} flex-1 min-w-[220px] text-left`}>
                    <span className="flex flex-wrap items-center gap-2 text-[14px] font-semibold">{r.demande.dossier.nom}{e.mairie && <BadgeMairie r={r} />}</span>
                    <span className="block text-[12.5px] text-[var(--vz-muted)]">
                      {e.mairie ? "BAT mairie" : "BAT"} envoyé {envoiEnClair(e.depuis, e.jours)} jours ouvrés · <b className="text-[var(--vz-err)]">{e.mairie ? (e.numero === 1 ? "demander des nouvelles de la mairie" : `${e.numero}e point mairie`) : `${e.numero === 1 ? "1re" : `${e.numero}e`} relance`}</b>{e.appel ? " · un appel est conseillé" : ""}
                    </span>
                  </button>
                  <span className="flex flex-wrap justify-end gap-2">
                    {!(e.mairie && r.mairie === "nous") && <button type="button" onClick={() => void copierRelance(r)} className={PETIT_BOUTON}><Copy className="w-4 h-4" /> Copier le texte</button>}
                    <button type="button" onClick={() => void noterRelance(r, "mail", moi, queryClient).then(onChange)} className={PETIT_BOUTON}><Mail className="w-4 h-4" /> {e.mairie ? "Fait par mail" : "Relancé par mail"}</button>
                    <button type="button" onClick={() => void noterRelance(r, "téléphonique", moi, queryClient).then(onChange)} className={PETIT_BOUTON}><Phone className="w-4 h-4" /> {e.mairie ? "Fait par téléphone" : "Relancé par téléphone"}</button>
                    <DecalerRelance r={r} onFait={onChange} />
                  </span>
                </li>
              ))}
            </ul>}
          </section>
        )}

        <div className={`${CARTE} overflow-hidden`}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--vz-border)] px-3 py-2">
            <div role="tablist" className="flex flex-wrap gap-1">
              {ONGLETS.map((o) => (
                <button key={o.id} type="button" role="tab" aria-selected={filtre === o.id} onClick={() => setFiltre(o.id)}
                  className={`${APPUI} rounded-md px-2.5 py-1.5 text-[13px] font-semibold ${filtre === o.id ? "bg-[var(--vz-surface2)] text-[var(--vz-text)]" : "text-[var(--vz-muted)] hover:text-[var(--vz-text)]"}`}>{o.titre}</button>
              ))}
            </div>
            <label className="flex items-center gap-2 rounded-lg border border-[var(--vz-border)] bg-[var(--vz-surface2)] px-2.5 py-1.5 w-full sm:w-60">
              <Search className="w-4 h-4 text-[var(--vz-muted)]" /><span className="sr-only">Rechercher un dossier</span>
              <input value={recherche} onChange={(e) => setRecherche(e.target.value)} placeholder="Rechercher…" className="flex-1 min-w-0 bg-transparent text-[13.5px] outline-none placeholder:text-[var(--vz-muted)]" />
            </label>
          </div>
          {!lignes.length ? (
            <div className="px-6 py-12 flex flex-col items-center gap-3 text-center">
              <p className="m-0 text-[14px] text-[var(--vz-muted)]">{sessions.length ? "Aucun dossier ici." : "Aucun dossier pour l'instant."}</p>
              {!sessions.length && <button type="button" onClick={onNouveau} className={BOUTON_SECONDAIRE}><Plus className="w-4 h-4" /> Créer le premier dossier</button>}
            </div>
          ) : (
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="text-[11.5px] uppercase tracking-wide text-[var(--vz-muted)]">
                  <th className="px-4 py-2 font-semibold">Dossier</th>
                  <th className="px-4 py-2 font-semibold hidden md:table-cell w-[130px]">Livrables</th>
                  <th className="px-4 py-2 font-semibold hidden lg:table-cell">Où ça en est</th>
                  <th className="px-4 py-2 font-semibold w-[110px]">Main</th>
                  <th className="px-4 py-2 font-semibold text-right w-[90px]">Activité</th>
                </tr>
              </thead>
              <tbody>
                {lignes.map((r) => {
                  const travaille = occupes.includes(r.id);
                  // seulement les LIVRABLES (« La suite » — rangement, message — ne compte pas), versions comprises (BAT V2…)
                  const etapes = etapesOrdonnees(r.session).filter((e) => e.active && !estSuite(e.id));
                  const faits = etapes.filter((e) => e.statut === "valide").length;
                  // retour client reçu mais nouvelle version pas encore créée : surtout pas « tout est fait »
                  // (pas pour un nouveau livrable demandé après validation, ex. la FAB : ce n'est pas un retour client)
                  const retour = !r.archive && !!r.retour_client && faits === etapes.length;
                  const rl = r.archive ? null : etatRelance(r);
                  const relance = r.attente_client && !r.archive && !travaille && !rl?.due ? infoRelance(r) : null;
                  const archiver = groupe(r) === "archiver";
                  const rec = r.archive ? "Dossier archivé" : r.attente_client && !travaille ? `${rl?.mairie ? "BAT mairie" : "BAT"} envoyé ${rl ? envoiEnClair(rl.depuis, rl.jours) : ""}${!rl?.mairie && attendVisite(r.session) ? " · attente visite technique" : ""}${rl?.due ? (rl.mairie ? " · point mairie à faire" : " · relance à faire") : ""}` : retour && !travaille ? "Retour client reçu · à traiter" : archiver ? "FAB terminée · dossier à archiver" : recapDossier(r).texte;
                  return (
                    <tr key={r.id} onClick={() => onOuvrir(r.id)} className={`cursor-pointer border-t border-[var(--vz-border)] ${archiver ? "bg-[var(--vz-ok-bg)] hover:brightness-110" : "hover:bg-[var(--vz-surface2)]"}`}>
                      <td className="px-4 py-3 max-w-0 w-[34%]">
                        <button type="button" onClick={(e) => { e.stopPropagation(); onOuvrir(r.id); }} className="block w-full text-left focus-visible:outline-none focus-visible:underline">
                          <span className="block truncate text-[14px] font-semibold">{r.demande.dossier.nom}</span>
                          <span style={MONO} className="block truncate text-[11.5px] text-[var(--vz-muted)]">{r.demande.dossier.chemin}</span>
                        </button>
                      </td>
                      <td className="px-4 py-3 hidden md:table-cell">
                        <span className="flex items-center gap-2" title={etapes.map((e) => `${titreEtape(e.id)} : ${LIBELLE_STATUT[e.statut]}`).join("\n")}>
                          <span className="flex gap-1">{etapes.map((e) => <span key={e.id} className={`w-2 h-2 rounded-full ${COULEUR_ETAPE[e.statut]}`} />)}{retour && <span className="w-2 h-2 rounded-full border border-[var(--vz-ale)]" />}</span>
                          <span className={`text-[12px] whitespace-nowrap ${retour ? "text-[var(--vz-ale)] font-semibold" : "text-[var(--vz-muted)]"}`}>{retour ? "retour client" : `${faits}/${etapes.length}`}</span>
                        </span>
                      </td>
                      <td className="px-4 py-3 hidden lg:table-cell max-w-0"><span className="flex min-w-0 items-center gap-2">{rl?.mairie && !travaille && <BadgeMairie r={r} court />}<span className={`block truncate text-[13px] ${archiver ? "font-semibold text-[var(--vz-ok)]" : "text-[var(--vz-muted)]"}`}>{rec}</span></span>
                        {r.attente_client && !r.archive && <LigneReport r={r} petit />}
                        {relance && !reportEnCours(r) && <span className="flex items-center gap-1.5 min-w-0 text-[12.5px]" title={`${relance.fait} · ${relance.suite}`}><CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-[var(--vz-ok)]" /><span className="truncate"><b className="font-semibold text-[var(--vz-ok)]">{relance.fait}</b><span className="text-[var(--vz-muted)]"> · {relance.suite}</span></span></span>}</td>
                      <td className="px-4 py-3"><Main r={r} travaille={travaille} /></td>
                      <td className="px-4 py-3 text-right text-[12.5px] text-[var(--vz-muted)] whitespace-nowrap">{quand(derniere(r))}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </section>
  );
}

// =================================================================== relance décalée (Jordan, 16/12/2026)
/** « Décaler » : pas de relance avant une date, avec la raison (ex. AKENA : la cliente a répondu, le dossier est bloqué chez eux).
 *  Noté au journal du dossier et, s'il est lié, dans Mes Dossiers (« Relance décalée : … »). */
const dansJours = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
export function DecalerRelance({ r, onFait }: { r: ResumeSession; onFait: () => void }) {
  const moi = useAuthStore((s) => s.profile?.id ?? null);
  const queryClient = useQueryClient();
  const [ouvert, setOuvert] = useState(false);
  const [raison, setRaison] = useState("");
  const [jusqu, setJusqu] = useState(dansJours(14));
  const [occupe, setOccupe] = useState(false);
  if (!ouvert) return <button type="button" onClick={(e) => { e.stopPropagation(); setOuvert(true); }} className={PETIT_BOUTON}><CalendarClock className="w-4 h-4" /> Décaler</button>;
  const valider = async () => {
    setOccupe(true);
    try {
      await decalerRelance(r.id, jusqu, raison);
      const date = new Date(jusqu + "T12:00:00").toLocaleDateString("fr-FR", { day: "numeric", month: "long" });
      if (r.demande.dossier.id && moi) {
        try { await ajouterCommentaire(r.demande.dossier.id, moi, `Relance décalée au ${date} : ${raison.trim()}`); void queryClient.invalidateQueries({ queryKey: ["dossiers"] }); }
        catch { /* le report reste noté dans DossIzy */ }
      }
      toast.success(`Prochaine relance le ${date}`);
      setOuvert(false); onFait();
    } catch (e) { toast.error(String(e)); }
    setOccupe(false);
  };
  const choix: Array<[string, number]> = [["1 semaine", 7], ["2 semaines", 14], ["1 mois", 30]];
  return (
    <div onClick={(e) => e.stopPropagation()} className="basis-full flex flex-col gap-2 rounded-xl border border-[var(--vz-border)] bg-[var(--vz-surface2)] p-3">
      <label className="flex flex-col gap-1 text-[12.5px] text-[var(--vz-muted)]">Pourquoi ? (retour du client, dossier bloqué de son côté…)
        <textarea autoFocus value={raison} onChange={(e) => setRaison(e.target.value)} rows={2}
          placeholder="Ex. La cliente a répondu : leur graphiste retravaille les maquettes, ils reviennent vers nous."
          className="rounded-lg border border-[var(--vz-border)] bg-[var(--vz-surface)] px-2.5 py-2 text-[13.5px] text-[var(--vz-text)] outline-none focus:border-[var(--vz-accent-hi)]" />
      </label>
      <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-[var(--vz-muted)]">
        Prochaine relance :
        {choix.map(([l, n]) => <button key={l} type="button" onClick={() => setJusqu(dansJours(n))}
          className={`${APPUI} rounded-full border px-2.5 py-1 ${jusqu === dansJours(n) ? "border-[var(--vz-accent-hi)] text-[var(--vz-accent-hi)]" : "border-[var(--vz-border)]"}`}>{l}</button>)}
        <input type="date" value={jusqu} min={dansJours(1)} onChange={(e) => setJusqu(e.target.value)} aria-label="Date de la prochaine relance"
          className="rounded-lg border border-[var(--vz-border)] bg-[var(--vz-surface)] px-2 py-1 text-[13px] text-[var(--vz-text)]" />
        <span className="ml-auto flex gap-2">
          <button type="button" onClick={() => setOuvert(false)} className={PETIT_BOUTON}>Annuler</button>
          <button type="button" disabled={occupe || !raison.trim() || !jusqu} onClick={() => void valider()} className={BOUTON_PRINCIPAL + " min-h-[36px] px-3 text-[13.5px]"}>
            {occupe ? <Loader2 className="w-4 h-4 animate-spin" /> : <CalendarClock className="w-4 h-4" />} Décaler</button>
        </span>
      </div>
    </div>
  );
}
/** « Relance décalée au mardi 6 janvier · raison » */
export function LigneReport({ r, petit }: { r: ResumeSession; petit?: boolean }) {
  const rp = reportEnCours(r);
  if (!rp) return null;
  return <span className={`flex items-center gap-1.5 min-w-0 ${petit ? "text-[12.5px]" : "text-[13.5px]"}`} title={`Relance décalée au ${rp.date} : ${rp.raison}`}>
    <CalendarClock className={`${petit ? "w-3.5 h-3.5" : "w-4 h-4"} shrink-0 text-[var(--vz-accent-hi)]`} />
    <span className={petit ? "truncate" : ""}><b className="font-semibold text-[var(--vz-accent-hi)]">Relance décalée au {rp.date}</b><span className="text-[var(--vz-muted)]"> · {rp.raison}</span></span></span>;
}

// =================================================================== liste des dossiers
/** Relance faite : notée dans DossIzy ET dans Mes Dossiers (commentaire « [date] Relance mail », comme le bouton de relance de
 *  Mes Dossiers, ce qui remet aussi son compteur à zéro) — seulement sur mes dossiers liés */
async function noterRelance(r: ResumeSession, mode: "mail" | "téléphonique", moi: string | null, queryClient: QueryClient): Promise<void> {
  try {
    const n = await relanceFaite(r.id, mode);
    let dansMesDossiers = false;
    if (r.demande.dossier.id && moi) {
      // en mairie : « Point mairie mail » (on demande des nouvelles de la mairie, ce n'est pas une relance du client sur le BAT)
      try { await ajouterCommentaire(r.demande.dossier.id, moi, `${enMairie(r) ? "Point mairie" : "Relance"} ${mode}`); dansMesDossiers = true; void queryClient.invalidateQueries({ queryKey: ["dossiers"] }); }
      catch (e) { toast.error(`Relance notée dans DossIzy, mais pas dans Mes Dossiers : ${String(e instanceof Error ? e.message : e)}`); }
    }
    toast.success(`${enMairie(r) ? "Point mairie" : "Relance"} n°${n} (${mode}) noté${enMairie(r) ? "" : "e"}${dansMesDossiers ? " · ajouté au suivi de Mes Dossiers" : ""}`);
  } catch (e) { toast.error(String(e)); }
}

/** « En mairie » / « Pas en mairie », choisi à la main : DossIzy (relances) ET le statut de Mes Dossiers (« Mairie » / « Attente R. ») */
async function basculerMairie(r: ResumeSession, mairie: boolean, moi: string | null, queryClient: QueryClient): Promise<void> {
  try {
    await fixerMairie(r.id, mairie);
    let statut = "";
    if (r.demande.dossier.id && moi) {
      try { const s = mairie ? "Mairie" : "Attente R."; await changerStatut(r.demande.dossier.id, moi, s); statut = ` · Mes Dossiers : « ${s} »`; void queryClient.invalidateQueries({ queryKey: ["dossiers"] }); }
      catch (e) { toast.error(`Mes Dossiers non mis à jour : ${String(e instanceof Error ? e.message : e)}`); }
    }
    toast.success(`${r.demande.dossier.nom} : ${mairie ? "en attente de la mairie, relances espacées" : "en attente du client"}${statut}`);
  } catch (e) { toast.error(String(e)); }
}

/** « Attente retour client » : Mes Dossiers passe en « Attente R. » (si le BAT est parti), puis ménage du PC */
async function mettreEnAttenteClient(id: string, moi: string | null, queryClient: QueryClient, nom = "Dossier"): Promise<number | null> {
  let statut: string | null = null;
  try { statut = await envoiAvantArchive(id, moi); if (statut) void queryClient.invalidateQueries({ queryKey: ["dossiers"] }); }
  catch (err) { toast.error(`Mes Dossiers non mis à jour : ${String(err instanceof Error ? err.message : err)}`); }
  try {
    const libere = await attenteClient(id, true);
    toast.success(`${nom} : en attente du retour client${statut ? ` · Mes Dossiers : « ${statut} »` : ""}${libere > 0 ? ` · ${mo(libere)} libérés sur ce PC` : ""}`);
    return libere;
  } catch (e) { toast.error(String(e)); return null; }
}

/** Archive un dossier ; si son message FreshProcess est validé, le BAT est parti : Mes Dossiers passe d'abord en « Attente R. » */
async function archiverAvecEnvoi(id: string, moi: string | null, queryClient: QueryClient, nom = "Dossier"): Promise<number | null> {
  let statut: string | null = null;
  try { statut = await envoiAvantArchive(id, moi); if (statut) void queryClient.invalidateQueries({ queryKey: ["dossiers"] }); }
  catch (err) { toast.error(`Mes Dossiers non mis à jour : ${String(err instanceof Error ? err.message : err)}`); }
  let lien: { dossierId: string | null; chemin: string | null } | null = null, fab = false;
  try { const e = await lireSession(id); lien = { dossierId: e.demande.dossier.id ?? null, chemin: e.demande.refab?.chemin || e.demande.dossier.chemin || null }; fab = fabFaite(e); } catch { /* lien facultatif */ }
  try {
    const libere = await archiverSession(id, true);
    let verifs = 0;
    if (lien && moi) {
      try { verifs = await archiverVerifications(moi, lien.dossierId, lien.chemin, true); }
      catch (err) { toast.error(`VérifIzy non archivé : ${String(err instanceof Error ? err.message : err)}`); }
    }
    // FAB faite = dossier fini : sa ligne de Mes Dossiers est archivée aussi (avant la FAB, elle reste ouverte : le dossier vit encore)
    let ligne = false;
    if (fab && lien?.dossierId && moi) {
      try { ligne = await archiverMesDossiers(lien.dossierId, moi); if (ligne) void queryClient.invalidateQueries({ queryKey: ["dossiers"] }); }
      catch (err) { toast.error(`Mes Dossiers non archivé : ${String(err instanceof Error ? err.message : err)}`); }
    }
    if (lien) annoncer({ type: "archive", source: "dossizy", ...lien, archive: true });
    toast.success(`${nom} archivé${ligne ? " · Mes Dossiers archivé aussi" : statut ? ` · Mes Dossiers : « ${statut} »` : ""}${verifs ? " · vérification VérifIzy archivée aussi" : ""}${libere > 0 ? ` · ${mo(libere)} libérés sur ce PC` : ""}`);
    return libere;
  } catch (e) { toast.error(String(e)); return null; }
}

const GROUPES: Array<{ id: string; titre: string; tons: string[] }> = [
  { id: "toi", titre: "À toi de jouer", tons: ["valider", "question"] },
  { id: "archiver", titre: "À archiver", tons: [] },
  { id: "cours", titre: "Dossiers en cours", tons: ["travail", "attente", "fini"] },
  { id: "client", titre: "Attente retour client", tons: [] },
];

// --- VM DossIzy (Jordan, 11/12/2026) : « Bosser sur mon PC » / « Bosser sur ma VM » ---
// Sur la VM, plus aucune fenêtre Adobe ne s'ouvre devant le graphiste. Si la VM ne répond pas, DossIzy travaille sur le PC
// (repli voulu par Jordan) et l'écran le dit.
type EtatVm = { mode: "pc" | "vm"; installee: boolean; joignable: boolean; age_s: number | null; travaille: boolean };
export function InterrupteurVm() {
  const [etat, setEtat] = useState<EtatVm | null>(null);
  const [envoi, setEnvoi] = useState(false);
  useEffect(() => {
    let vivant = true;
    const lire = () => invoke<EtatVm>("atelier_vm_etat").then((e) => { if (vivant) setEtat(e); }).catch(() => { /* hors Tauri */ });
    lire(); const id = setInterval(lire, 4000);
    return () => { vivant = false; clearInterval(id); };
  }, []);
  if (!etat) return null;
  const basculer = async (vm: boolean) => {
    if (envoi || (etat.mode === "vm") === vm) return;
    setEnvoi(true);
    try {
      const e = await invoke<EtatVm>("atelier_vm_basculer", { vm }); setEtat(e);
      if (!vm) toast.success("DossIzy travaille sur ton PC");
      else if (e.joignable) toast.success("DossIzy travaille sur ta VM : plus aucune fenêtre Adobe chez toi");
      else toast.warning("VM pas joignable : DossIzy continue sur ton PC en attendant qu'elle réponde");
    } catch (err) { toast.error(String(err)); } finally { setEnvoi(false); }
  };
  const surVm = etat.mode === "vm";
  const statut = !surVm ? { ton: "text-[var(--vz-muted)]", point: "bg-[var(--vz-muted)]", texte: "Adobe s'ouvre sur ton PC" }
    : etat.joignable ? { ton: "text-[var(--vz-ok)]", point: "bg-[var(--vz-ok)]", texte: etat.travaille ? "La VM travaille" : "VM prête" }
    : { ton: "text-[var(--vz-ale)]", point: "bg-[var(--vz-ale)]", texte: "VM pas joignable : travail sur ton PC" };
  const bouton = (actif: boolean) => `${APPUI} flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[12.5px] font-semibold ${actif ? "bg-[var(--vz-surface)] text-[var(--vz-text)] shadow-sm" : "text-[var(--vz-muted)] hover:text-[var(--vz-text)]"}`;
  return (
    <div className="flex flex-col gap-1.5">
      <div role="radiogroup" aria-label="Où DossIzy fait tourner Adobe" className="flex gap-1 rounded-xl border border-[var(--vz-border)] bg-[var(--vz-surface2)] p-1">
        <button type="button" role="radio" aria-checked={!surVm} disabled={envoi} onClick={() => basculer(false)} className={bouton(!surVm)}><Laptop className="w-3.5 h-3.5" /> Mon PC</button>
        <button type="button" role="radio" aria-checked={surVm} disabled={envoi || !etat.installee} onClick={() => basculer(true)}
          title={etat.installee ? "Adobe tourne dans la VM, sans fenêtre chez toi" : "Aucune VM installée sur ce PC"} className={bouton(surVm) + (etat.installee ? "" : " opacity-50 cursor-not-allowed")}><Server className="w-3.5 h-3.5" /> Ma VM</button>
      </div>
      <p className={`m-0 px-1 flex items-center gap-1.5 text-[12px] ${statut.ton}`}><span className={`inline-block w-2 h-2 rounded-full ${statut.point}`} />{statut.texte}</p>
    </div>
  );
}

function ListeDossiers({ sessions, ouverte, onOuvrir, onNouveau, nouveau, occupes, onChange }: {
  sessions: ResumeSession[]; ouverte: string | null; onOuvrir: (id: string) => void; onNouveau: () => void; nouveau: boolean; occupes: string[]; onChange: () => void;
}) {
  const ton = (r: ResumeSession) => (occupes.includes(r.id) ? "travail" : etatGlobal(r).ton);
  const [filtre, setFiltre] = useState("");
  const [detail, setDetail] = useState<string | null>(null);   // dossier dont on voit le détail des livrables
  const [voirArchives, setVoirArchives] = useState(false);
  const [voirClient, setVoirClient] = useState(() => { try { return localStorage.getItem("dossizy_voir_attente_client") !== "0"; } catch { return true; } });
  const basculerClient = () => { const v = !voirClient; setVoirClient(v); try { localStorage.setItem("dossizy_voir_attente_client", v ? "1" : "0"); } catch { /* facultatif */ } };
  const moi = useAuthStore((st) => st.profile?.id ?? null);
  const queryClient = useQueryClient();
  const archiver = async (r: ResumeSession, archive: boolean) => {
    if (archive) { if ((await archiverAvecEnvoi(r.id, moi, queryClient, r.demande.dossier.nom)) !== null) onChange(); return; }
    try { await archiverSession(r.id, false); toast.success(`${r.demande.dossier.nom} ressorti des archives`); onChange(); }
    catch (e) { toast.error(String(e)); }
  };
  const basculerAttente = async (r: ResumeSession) => {
    if ((await mettreEnAttenteClient(r.id, moi, queryClient, r.demande.dossier.nom)) !== null) onChange();
  };
  const f = filtre.trim().toLowerCase();
  const visibles = sessions.filter((r) => !f || r.demande.dossier.nom.toLowerCase().includes(f) || r.demande.dossier.chemin.toLowerCase().includes(f));
  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="px-3 pt-4 flex flex-col gap-2.5">
        <button type="button" onClick={onNouveau} className={`${BOUTON_PRINCIPAL} min-h-[42px] text-[14px] ${nouveau ? "ring-2 ring-[var(--vz-accent-hi)] ring-offset-2 ring-offset-[var(--vz-surface)]" : ""}`}><Plus className="w-4 h-4" /> Nouveau dossier</button>
        <InterrupteurVm />
        {sessions.length > 4 && (
          <label className="flex items-center gap-2 rounded-xl border border-[var(--vz-border)] bg-[var(--vz-surface2)] px-3 py-2">
            <Search className="w-4 h-4 text-[var(--vz-muted)]" /><span className="sr-only">Rechercher un dossier</span>
            <input value={filtre} onChange={(e) => setFiltre(e.target.value)} placeholder="Rechercher…" className="flex-1 min-w-0 bg-transparent text-[14px] outline-none placeholder:text-[var(--vz-muted)]" />
          </label>
        )}
      </div>
      <nav aria-label="Dossiers" className="flex-1 min-h-0 overflow-y-auto px-3 py-3 flex flex-col gap-4">
        {!sessions.length && <p className="m-0 px-1 text-[13.5px] text-[var(--vz-muted)]">Aucun dossier pour l'instant. Commence par « Nouveau dossier ».</p>}
        {[...GROUPES, { id: "archives", titre: "Archivés", tons: [] as string[] }].map((gr) => {
          const archives = gr.id === "archives";
          // groupes repliables : « Attente retour client » (mémorisé) et « Archivés » (replié)
          const repliable = archives || gr.id === "client";
          const ouvert = archives ? voirArchives : gr.id === "client" ? voirClient : true;
          const basculer = archives ? () => setVoirArchives(!voirArchives) : basculerClient;
          // même classement que le tableau de bord (groupeDossier) : un dossier dont la FAB est faite va dans « À archiver »
          const liste = visibles.filter((r) => (archives ? r.archive : !r.archive && groupeDossier(r, occupes.includes(r.id)) === gr.id));
          if (!liste.length) return null;
          return (
            <div key={gr.id} className="flex flex-col gap-1">
              {repliable ? (
                <button type="button" onClick={basculer} aria-expanded={ouvert}
                  className={`${APPUI} flex items-center gap-1 px-1 mb-1 text-left text-[11.5px] font-bold uppercase tracking-wide text-[var(--vz-muted)] hover:text-[var(--vz-text)]`}>
                  {gr.titre} <span className="font-semibold">· {liste.length}</span><ChevronDown className={`w-3.5 h-3.5 transition-transform ${ouvert ? "rotate-180" : ""}`} />
                </button>
              ) : <h2 className="m-0 px-1 mb-1 text-[11.5px] font-bold uppercase tracking-wide text-[var(--vz-muted)]">{gr.titre} <span className="font-semibold">· {liste.length}</span></h2>}
              {ouvert && liste.map((r) => {
                const actif = r.id === ouverte, travaille = occupes.includes(r.id);
                const aArchiver = gr.id === "archiver";
                const rec = r.attente_client && !travaille ? { texte: enMairie(r) ? "BAT mairie envoyé · attente de la mairie" : attendVisite(r.session) ? "BAT envoyé · attente client et visite technique" : "BAT envoyé · attente du retour client", toi: false } : aArchiver ? { texte: "FAB terminée · à archiver", toi: false } : recapDossier(r);
                const relance = r.attente_client && !travaille && !etatRelance(r)?.due ? infoRelance(r) : null;
                const deplie = detail === r.id;
                const etapes = etapesOrdonnees(r.session).filter((e) => e.active);
                return (
                  <div key={r.id} onClick={() => onOuvrir(r.id)} className={`cursor-pointer rounded-xl border ${actif ? "border-[var(--bz-accent-bord)] bg-[var(--bz-accent-bg)]" : aArchiver ? "border-[var(--vz-ok)] bg-[var(--vz-ok-bg)] hover:brightness-110" : "border-transparent hover:bg-[var(--vz-surface2)]"}`}>
                    <button type="button" onClick={() => onOuvrir(r.id)} aria-current={actif ? "true" : undefined} className={`${APPUI} w-full text-left px-3 pt-2.5 pb-1`}>
                      <span className="flex items-center justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-1.5"><span className="text-[14px] font-semibold truncate">{r.demande.dossier.nom}</span>{r.attente_client && !travaille && enMairie(r) && <BadgeMairie r={r} court />}</span>
                        <span className="shrink-0 text-[11.5px] text-[var(--vz-muted)]">{quand(derniereActivite(r))}</span>
                      </span>
                    </button>
                    {/* récap de l'étape en cours ; « Détail » : tous les livrables du dossier et qui a la main */}
                    <div className="flex items-center gap-2 px-3 pb-2">
                      <span className={`flex-1 min-w-0 text-[12.5px] truncate ${aArchiver ? "font-semibold text-[var(--vz-ok)]" : rec.toi && !travaille ? "font-semibold text-[var(--vz-text)]" : "text-[var(--vz-muted)]"}`}>
                        {relance ? <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--vz-ok)]"><CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> {relance.fait}</span> : travaille ? <span className="inline-flex items-center gap-1.5 text-[var(--vz-accent-hi)]"><Loader2 className="w-3 h-3 animate-spin" /> {rec.texte.split(" · ")[0]} · DossIzy travaille…</span> : rec.texte}
                      </span>
                      {!travaille && rec.toi && <span className="shrink-0 w-2.5 h-2.5 rounded-full bg-[var(--vz-ale)]" title="À toi de jouer" />}
                      {(
                        <button type="button" onClick={(e) => { e.stopPropagation(); setDetail(deplie ? null : r.id); }} aria-expanded={deplie} aria-label={deplie ? "Masquer le détail des livrables" : "Voir le détail des livrables"}
                          className={`${APPUI} shrink-0 grid place-items-center w-6 h-6 rounded-md text-[var(--vz-muted)] hover:text-[var(--vz-text)] hover:bg-[var(--vz-surface2)]`}>
                          <ChevronDown className={`w-4 h-4 transition-transform ${deplie ? "rotate-180" : ""}`} />
                        </button>
                      )}
                    </div>
                    {deplie && (
                      <ul className="m-0 px-3 pb-2.5 list-none flex flex-col gap-1 border-t border-[var(--vz-border)] pt-2">
                        {etapes.map((e) => {
                          const qui = travaille && e.statut === "en_cours" ? { libelle: "DossIzy travaille", toi: false } : quiSurEtape(e.statut);
                          return (
                            <li key={e.id} className="flex items-center gap-2 text-[12.5px]">
                              <IconeStatut statut={e.statut} />
                              <span className="flex-1 min-w-0 truncate">{titreEtape(e.id)}</span>
                              <span className={`shrink-0 ${qui.toi ? "font-semibold text-[var(--vz-ale)]" : "text-[var(--vz-muted)]"}`}>{qui.toi ? "Toi" : e.statut === "valide" ? "OK" : "DossIzy"}</span>
                            </li>
                          );
                        })}
                        <li className="pt-1.5 flex flex-wrap gap-1">
                          {!r.archive && !r.attente_client && (
                            <button type="button" onClick={(e) => { e.stopPropagation(); void basculerAttente(r); }}
                              className={`${APPUI} inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 text-[12px] text-[var(--vz-muted)] hover:text-[var(--vz-text)] hover:bg-[var(--vz-surface2)]`}>
                              <Hourglass className="w-3.5 h-3.5" /> En attente du client
                            </button>
                          )}
                          <button type="button" onClick={(e) => { e.stopPropagation(); void archiver(r, !r.archive); }}
                            className={`${APPUI} inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 text-[12px] text-[var(--vz-muted)] hover:text-[var(--vz-text)] hover:bg-[var(--vz-surface2)]`}>
                            <Archive className="w-3.5 h-3.5" /> {r.archive ? "Ressortir des archives" : "Archiver ce dossier"}
                          </button>
                        </li>
                      </ul>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })}
      </nav>
    </div>
  );
}

// =================================================================== page
export default function BatizyAtelier({ actif }: { actif: boolean }) {
  const { variables, theme, basculer } = useThemeBatizy();
  const profil = useAuthStore((s) => s.profile);
  const prenom = (profil?.full_name ?? "").split(" ")[0] || "toi";
  const estAdmin = useHasPermission("manage:users");
  const [sessions, setSessions] = useState<ResumeSession[] | null>(null);
  const [ouverte, setOuverte] = useState<string | null>(null);
  const [nouveau, setNouveau] = useState(false);
  const [etat, setEtat] = useState<EtatSession | null>(null);
  const [panneau, setPanneau] = useState(false);   // livrables en tiroir sur petit écran
  const [stats, setStats] = useState(false);        // statistiques de DossIzy à la place de la conversation
  const [reglages, setReglages] = useState(false);  // réglages propres à DossIzy (Jordan, 11/12/2026)
  const [ongletReglages, setOngletReglages] = useState<OngletReglages>("compte");
  const [alerteOutils, setAlerteOutils] = useState<EtatOutils | null>(null);  // pack d'outils incomplet : fenêtre à l'ouverture
  const [alerteCompte, setAlerteCompte] = useState(false);
  const [aClasser, setAClasser] = useState(0);   // pastille du bouton Réglages : règles apprises à classer / à valider  // compte Claude du profil DossIzy pas connecté : fenêtre à l'ouverture

  // navigateur intégré : les sites ouverts par DossIzy pour LE dossier affiché (chaque dossier a les siens), réduit / scindé / plein écran
  const nav = useNavigateurIntegre(nouveau || stats || reglages ? null : ouverte);
  const [occupes, setOccupes] = useState<string[]>([]);   // dossiers sur lesquels DossIzy travaille (plusieurs en même temps)
  // boucle de l'Atelier : réveille Claude si un dossier l'attend (nouveau dossier, action de l'utilisateur), puis rafraîchit la liste
  const charger = useCallback(async () => {
    try { const t = await ticClaude(); setOccupes(t.occupes ?? (t.occupe ? [t.occupe] : [])); } catch (e) { console.error(e); }
    try { setSessions(await listerSessions()); } catch (e) { console.error(e); }
  }, []);
  // affiché : toutes les 3 s ; sur un autre onglet de GraphiDesk : toutes les 5 s (pour prévenir Jordan quand un dossier l'attend)
  useEffect(() => { void charger(); const t = setInterval(() => void charger(), actif ? 3000 : 5000); return () => clearInterval(t); }, [actif, charger]);
  // fenêtre réduite : WebView2 endort la page au bout de quelques minutes ; tant que l'IA travaille, un verrou Web Lock la garde
  // éveillée, sinon la fin de son tour (question, livrable à valider) ne serait vue qu'au retour sur GraphiDesk
  const travailEnCours = occupes.length > 0;
  useEffect(() => {
    if (!travailEnCours || !navigator.locks) return;
    let liberer = () => {};
    void navigator.locks.request(`dossizy-veille-${crypto.randomUUID()}`, () => new Promise<void>((r) => { liberer = r; }));
    return () => liberer();
  }, [travailEnCours]);
  // un dossier passe « À toi de jouer » : l'icône clignote dans la barre des tâches (jusqu'au retour sur GraphiDesk) et une
  // notification Windows donne le dossier — sauf si Jordan est déjà sur DossIzy, fenêtre au premier plan (Jordan, 26/11/2026)
  const aToi = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!sessions) return;
    const maintenant = new Set(sessions.filter((r) => groupeDossier(r, occupes.includes(r.id)) === "toi").map((r) => r.id));
    const avant = aToi.current;
    aToi.current = maintenant;
    if (!avant) return;   // premier chargement : pas d'alerte pour ce qui attendait déjà
    const nouveaux = sessions.filter((r) => maintenant.has(r.id) && !avant.has(r.id));
    if (!nouveaux.length || (actif && document.hasFocus())) return;
    void getCurrentWindow().requestUserAttention(UserAttentionType.Critical).catch(() => undefined);
    void (async () => {
      try {
        let ok = await isPermissionGranted();
        if (!ok) ok = (await requestPermission()) === "granted";
        const r = nouveaux[0];
        if (ok) sendNotification({ title: "DossIzy · à toi de jouer", body: nouveaux.length > 1 ? `${nouveaux.length} dossiers t'attendent (${nouveaux.map((x) => x.demande.dossier.nom).join(", ")})` : `${r.demande.dossier.nom} : ${recapDossier(r).texte}`, sound: "default" });
      } catch { /* hors Tauri : rien */ }
    })();
  }, [sessions, occupes, actif]);
  // en revenant sur l'onglet : le tableau de bord (Jordan, 26/11/2026) ; un nouveau dossier en cours de saisie reste ouvert
  useEffect(() => { if (actif) { setOuverte(null); setStats(false); setReglages(false); setEtat(null); setPanneau(false); } }, [actif]);
  // les règles validées de VérifIzy, copiées pour l'IA (fichiers de FAB) à chaque retour sur l'onglet
  useEffect(() => { if (actif) exporterReglesVerifizy().catch(() => { /* copie précédente gardée */ }); }, [actif]);
  // consignes communes de l'équipe (copie locale lue par l'IA) et règles que l'IA a proposées sur ce poste : en tâche de fond,
  // à l'ouverture puis chaque minute ; hors ligne, la copie précédente sert et les propositions attendent (jamais bloquant)
  useEffect(() => {
    if (!actif) return;
    const tourner = () => {
      synchroniserConsignes().catch(() => {});
      exporterPreferences().catch(() => 0);
      envoyerPropositions().catch(() => 0).then(() => compteAClasser(estAdmin)).then(setAClasser).catch(() => {});
    };
    tourner();
    const minuterie = window.setInterval(tourner, 60_000);
    return () => window.clearInterval(minuterie);
  }, [actif, estAdmin]);
  // laissez-passer du relais Street View : renouvelé chaque minute TANT QUE GraphiDesk est ouvert (même hors de l'onglet
  // DossIzy : l'IA peut travailler pendant qu'on est ailleurs) — la session du compte vaut une heure
  useEffect(() => {
    const ecrire = () => { ecrireLaissezPasser().catch(() => {}); };
    ecrire();
    const m = window.setInterval(ecrire, 60_000);
    return () => window.clearInterval(m);
  }, []);
  // pack d'outils incomplet ou à mettre à jour : fenêtre plein écran à chaque ouverture de DossIzy (fermable)
  useEffect(() => {
    if (!actif) { setAlerteOutils(null); setAlerteCompte(false); return; }
    etatOutils().then((e) => setAlerteOutils(!e.complet && !e.en_cours ? e : null)).catch(() => setAlerteOutils(null));
    etatCompte().then((c) => setAlerteCompte(c.claude_present && !c.connecte)).catch(() => setAlerteCompte(false));
  }, [actif]);
  // le BAT est parti (message FreshProcess validé, tous les livrables validés) et l'IA a fini : le dossier passe tout seul en
  // « Attente retour client » (Mes Dossiers « Attente R. », ménage du PC) — une seule fois par dossier
  const moi = useAuthStore((s) => s.profile?.id ?? null);
  const queryClient = useQueryClient();
  const misEnAttente = useRef(new Set<string>());
  // refabrication : le devis du NOUVEAU dossier est cherché tout seul dans Dolibarr (Jordan, 07/12/2026) ; tant qu'il n'y est pas
  // (devis pas encore validé par le client), on réessaie toutes les 30 min. Trouvé : joint au dossier et signalé à l'IA, une fois.
  const devisCherches = useRef(new Map<string, number>());
  useEffect(() => {
    for (const r of sessions ?? []) {
      const rf = r.demande.refab;
      if (!rf || rf.devis || r.archive) continue;
      const cle = `${r.id}|${rf.co}`, avant = devisCherches.current.get(cle);
      if (avant && Date.now() - avant < 30 * 60_000) continue;
      devisCherches.current.set(cle, Date.now());
      void (async () => {
        const d = await devisDolibarr(rf.co);
        if (d.etat !== "trouve" || !d.fichier) return;
        try {
          const nom = await deposerPiece(r.id, d.fichier);
          const notes = [d.notes?.publique?.trim() && `note publique :\n${texteDepuisHtml(d.notes.publique)}`, d.notes?.privee?.trim() && `note privée :\n${texteDepuisHtml(d.notes.privee)}`].filter(Boolean).join("\n\n");
          await noterDevisRefab(r.id, nom, `Devis de la refabrication ${d.ref}, récupéré automatiquement dans Dolibarr : « ${nom} » (dossier « pieces » de la session). C'est lui qui fait foi pour ce qu'il faut refaire.${notes ? `\n\n${notes}` : ""}`);
          void charger();
        } catch { devisCherches.current.delete(cle); }
      })();
    }
  }, [sessions, charger]);
  useEffect(() => {
    for (const r of sessions ?? []) {
      // repris (retour du client, nouvelle version en cours) : il pourra repasser en attente au prochain envoi
      if (r.non_lues > 0 || !batParti(r.session)) misEnAttente.current.delete(r.id);
      // FAB faite : le dossier est fini (« À archiver »), il ne repart jamais en attente du client
      if (fabFaite(r) || r.archive || r.attente_client || r.repris || r.non_lues > 0 || occupes.includes(r.id) || misEnAttente.current.has(r.id) || !batParti(r.session)) continue;
      // une question de l'IA attend une réponse : le dossier n'est pas fini
      if (r.session?.questions.some((q) => !q.reponse)) continue;
      misEnAttente.current.add(r.id);
      void mettreEnAttenteClient(r.id, moi, queryClient, r.demande.dossier.nom).then(() => void charger());
    }
  }, [sessions, occupes, moi, queryClient, charger]);
  // VérifIzy a jugé la FAB conforme → DossIzy prépare la tâche FreshProcess « GRAPHISME - Préparation des fichiers » (Jordan,
  // 16/12/2026 : pas avant). Vérifié toutes les minutes pour les dossiers concernés ; le signal part une fois (atelier_preparation_fp).
  const verifsFp = useRef(new Map<string, number>());
  useEffect(() => {
    if (!moi) return;
    const verifier = () => {
      for (const r of sessions ?? []) {
        if (!attendPreparationFp(r) || occupes.includes(r.id)) continue;
        const avant = verifsFp.current.get(r.id);
        if (avant && Date.now() - avant < 55_000) continue;
        verifsFp.current.set(r.id, Date.now());
        void verificationDuDossier(moi, r.demande.dossier.id ?? null, r.demande.refab?.chemin || r.demande.dossier.chemin || null).then(async (v) => {
          if (!v || v.archive || !(v.etat === "conforme" || v.etat === "corrige")) return;
          const texte = "VérifIzy a jugé la FAB conforme : prépare maintenant la tâche FreshProcess « GRAPHISME - Préparation des fichiers » avec freshprocess_preparer_tache (note = chemin du dossier FAB seul, dernier BAT en date déposé, passage en Fait). Si c'est impossible (pas de projet ou de compte FreshProcess, refus de l'outil), dis-le en une phrase.";
          if (await demanderPreparationFp(r.id, texte, validationFab(r))) void charger();
        }).catch(() => { /* réessayé à la minute suivante */ });
      }
    };
    verifier();
    const t = setInterval(verifier, 60_000);
    return () => clearInterval(t);
  }, [sessions, occupes, moi, charger]);
  // alpha : une vérification attendait la correction de DossIzy ; la FAB corrigée est représentée (nouveaux fichiers, l'IA a fini)
  // → VérifIzy reprend seul, avec les réponses de Jordan et le retour de DossIzy (Jordan, 30/11/2026)
  const attentesDossizy = useVerifizyDirect((st) => st.attentesDossizy);
  const reprises = useRef(new Set<string>());
  useEffect(() => {
    for (const a of Object.values(attentesDossizy) as AttenteDossizy[]) {
      if (reprises.current.has(a.conversationId)) continue;
      const r = sessions?.find((x) => x.id === a.sessionId);
      const fab = r?.session?.etapes.find((e) => e.id === "fab");
      if (!r || !fab || occupes.includes(r.id) || fab.statut !== "a_valider" || !fab.fichiers.some((f) => (f.t ?? "") > a.depuis)) continue;
      reprises.current.add(a.conversationId);
      void (async () => {
        let inventaire = "";
        const chemin = dossierAVerifier({ demande: r.demande, session: r.session, entrees: [], dossier: "" });
        try { inventaire = inventaireTexte(chemin, await listerDossier(chemin)); } catch { /* VérifIzy relira le dossier lui-même */ }
        const m = await moteurVerifizy();
        const res = m ? await m.reprendre(a.conversationId, a.reponses, texteRetourDossizy(fab.resume, fab.fichiers.map((f) => f.chemin), inventaire, a.precision)) : null;
        if (res?.ok) { retirerAttenteDossizy(a.conversationId); toast.success(`VérifIzy reprend la vérification de « ${r.demande.dossier.nom} » avec les corrections de DossIzy`); }
        else {
          reprises.current.delete(a.conversationId);   // réessayé au prochain passage (VérifIzy occupé, réseau…)
          if (res && "raison" in res && res.raison !== "occupe") { retirerAttenteDossizy(a.conversationId); toast.error(`VérifIzy n'a pas pu reprendre : ${res.message}`); }
        }
      })();
    }
  }, [attentesDossizy, sessions, occupes]);
  const surEtat = useCallback((e: EtatSession) => setEtat(e), []);
  // Ctrl+D dans un champ de DossIzy : dictée vocale (comme dans Claude)
  useEffect(() => {
    if (!actif) return;
    const touche = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.altKey || e.shiftKey || e.key.toLowerCase() !== "d") return;
      const el = document.activeElement as HTMLElement | null;
      if (!el || !(el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && ["text", "search", ""].includes((el as HTMLInputElement).type)))) return;
      e.preventDefault();
      void dicter();
    };
    window.addEventListener("keydown", touche);
    return () => window.removeEventListener("keydown", touche);
  }, [actif]);
  const ouvrir = (id: string) => { setNouveau(false); setStats(false); setReglages(false); setOuverte(id); setEtat(null); setPanneau(false); };
  const accueil = () => { setNouveau(false); setStats(false); setReglages(false); setOuverte(null); setEtat(null); setPanneau(false); };

  if (!estAdmin) return <div className="p-8 text-[15px]">DossIzy est en test : réservé aux administrateurs pour l'instant.</div>;
  const etatOuvert = etat && etat.demande.id === ouverte ? etat : null;
  return (
    <VersionImages.Provider value={sessions?.find((r) => r.id === ouverte)?.session?.maj ?? ""}>
    <div className="-m-6 h-[calc(100%+3rem)] flex bg-[var(--vz-bg)] text-[var(--vz-text)] overflow-hidden" style={{ ...variables, ...FIGTREE }}>
      {alerteOutils && (
        <FenetreOutils etat={alerteOutils} onFermer={() => setAlerteOutils(null)}
          onReglages={() => { setAlerteOutils(null); setOngletReglages("outils"); setReglages(true); setStats(false); setNouveau(false); setPanneau(false); }} />
      )}
      {!alerteOutils && alerteCompte && (
        <FenetreCompte onFermer={() => setAlerteCompte(false)}
          onReglages={() => { setAlerteCompte(false); setOngletReglages("compte"); setReglages(true); setStats(false); setNouveau(false); setPanneau(false); }} />
      )}
      {/* dossiers */}
      <aside className="w-[290px] shrink-0 h-full flex flex-col border-r border-[var(--vz-border)] bg-[var(--vz-surface)]">
        <div className="flex items-center gap-2.5 px-4 pt-4">
          <button type="button" onClick={accueil} title="Tableau de bord" className={`${APPUI} flex items-center gap-2.5 rounded-lg`}>
            <LogoBatizy taille={32} />
            <NomDossizy taille={19} />
          </button>
          <span className="rounded-md border border-[var(--bz-accent-bord)] bg-[var(--bz-accent-bg)] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[var(--vz-accent-hi)]">Test</span>
        </div>
        <ListeDossiers sessions={sessions ?? []} ouverte={nouveau || stats || reglages ? null : ouverte} nouveau={nouveau} occupes={occupes} onChange={() => void charger()} onOuvrir={ouvrir} onNouveau={() => { setNouveau(true); setStats(false); setReglages(false); setPanneau(false); }} />
        <div className="flex items-center justify-between gap-0.5 border-t border-[var(--vz-border)] px-2 py-2.5">
          <button type="button" onClick={accueil} aria-pressed={!stats && !reglages && !nouveau && !ouverte}
            className={`${APPUI} flex shrink-0 items-center gap-1 rounded-lg px-1.5 py-1.5 text-[12.5px] ${!stats && !reglages && !nouveau && !ouverte ? "text-[var(--vz-accent-hi)] bg-[var(--vz-surface2)]" : "text-[var(--vz-muted)] hover:text-[var(--vz-text)] hover:bg-[var(--vz-surface2)]"}`}>
            <LayoutDashboard className="w-4 h-4 shrink-0" /> <span>Accueil</span>
          </button>
          <button type="button" onClick={() => { setStats(true); setReglages(false); setNouveau(false); setPanneau(false); }} aria-pressed={stats}
            className={`${APPUI} flex shrink-0 items-center gap-1 rounded-lg px-1.5 py-1.5 text-[12.5px] ${stats ? "text-[var(--vz-accent-hi)] bg-[var(--vz-surface2)]" : "text-[var(--vz-muted)] hover:text-[var(--vz-text)] hover:bg-[var(--vz-surface2)]"}`}>
            <BarChart3 className="w-4 h-4 shrink-0" /> <span>Statistiques</span>
          </button>
          <button type="button" onClick={() => { setOngletReglages(aClasser > 0 ? "regles" : "compte"); setReglages(true); setStats(false); setNouveau(false); setPanneau(false); }} aria-pressed={reglages}
            className={`${APPUI} flex shrink-0 items-center gap-1 rounded-lg px-1.5 py-1.5 text-[12.5px] ${reglages ? "text-[var(--vz-accent-hi)] bg-[var(--vz-surface2)]" : "text-[var(--vz-muted)] hover:text-[var(--vz-text)] hover:bg-[var(--vz-surface2)]"}`}>
            <span className="relative shrink-0">
              <Settings className="w-4 h-4" />
              {aClasser > 0 && <span className="absolute -right-1.5 -top-1.5 min-w-[14px] rounded-full bg-[var(--vz-ale)] px-[3px] text-center text-[9.5px] font-bold leading-[14px] text-[var(--vz-bg)]" title="Règles apprises à classer ou à valider">{aClasser}</span>}
            </span>
            <span>Réglages</span>
          </button>
        </div>
      </aside>

      <div className="relative flex-1 min-w-0 h-full flex">
      <div className={`${nav.vues.length > 0 && nav.disposition === "plein" ? "hidden" : "flex"} flex-1 min-w-0 h-full`}>
      {reglages ? (
        <PanneauReglages key={ongletReglages} ongletInitial={ongletReglages} theme={theme} onBasculerTheme={basculer} onFermer={() => setReglages(false)} />
      ) : stats ? (
        <PanneauStatistiques onFermer={() => setStats(false)} />
      ) : nouveau ? (
        <NouveauDossier prenom={prenom} onAnnuler={() => setNouveau(false)}
          onCreee={(id) => { toast.success("Dossier confié à DossIzy"); void charger(); ouvrir(id); }} />
      ) : !ouverte ? (
        <Accueil prenom={prenom} sessions={sessions ?? []} occupes={occupes} onOuvrir={ouvrir} onNouveau={() => setNouveau(true)} onChange={() => void charger()} />
      ) : (
        <>
          <Conversation key={ouverte} id={ouverte} onCompte={() => { setOngletReglages("compte"); setReglages(true); setPanneau(false); }} onEtat={surEtat} onLivrables={() => setPanneau(true)}
            archive={!!sessions?.find((r) => r.id === ouverte)?.archive} attente={!!sessions?.find((r) => r.id === ouverte)?.attente_client} resume={sessions?.find((r) => r.id === ouverte)}
            onArchive={(retourAccueil) => { void charger(); if (retourAccueil) accueil(); }} />
          {etatOuvert && <div className="hidden xl:flex h-full"><Livrables etat={etatOuvert} /></div>}
          {etatOuvert && panneau && (
            <div className="xl:hidden fixed inset-0 z-40 flex justify-end bg-black/40" onClick={() => setPanneau(false)}>
              <div className="h-full" onClick={(e) => e.stopPropagation()}><Livrables etat={etatOuvert} onFermer={() => setPanneau(false)} /></div>
            </div>
          )}
        </>
      )}
      </div>
      {nav.vues.length > 0 && (
        <PanneauNavigateur key={nav.cle} vues={nav.vues} toutes={nav.toutes} actif={nav.actif} setActif={nav.setActif} disposition={nav.disposition}
          setDisposition={nav.setDisposition} visible={actif} onFerme={() => void nav.charger()} />
      )}
      {nav.disposition === "reduit" && <PastilleNavigateur vues={nav.vues} setDisposition={nav.setDisposition} />}
      </div>
    </div>
    </VersionImages.Provider>
  );
}
