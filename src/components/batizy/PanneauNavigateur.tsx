/**
 * DossIzy — navigateur INTÉGRÉ (Jordan, 15/12/2026) : les sites ouverts par DossIzy (Pixartprinting, FreshProcess…) s'affichent
 * DANS GraphiDesk, avec trois dispositions : réduit (pastille, DossIzy continue en arrière-plan), écran scindé, plein écran.
 * La page web elle-même est une vue native placée par GraphiDesk (src-tauri/src/atelier_navigateur_vue.rs) sur la zone
 * réservée ici ; elle passe hors de l'écran (sans s'arrêter) quand une fenêtre de l'interface doit passer par-dessus.
 * Chaque dossier a ses propres vues (Jordan, 30/12/2026) : on ne voit que celles du dossier affiché, celles des autres continuent
 * hors de l'écran. Hors d'un dossier (accueil, réglages, nouveau dossier) : les vues sans dossier (« Se connecter »).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { ArrowLeft, ArrowRight, Columns2, Globe, GripVertical, KeyRound, Maximize2, Minimize2, RotateCw, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { listerMesIdentifiants, lireMonMotDePasse, lireMotDePasse } from "@/lib/sitesInternet";
import { APPUI, BOUTON_SECONDAIRE } from "@/components/batizy/theme";

export interface VueNavigateur { vue: string; compte: string; nom: string; dossier: string | null; adresse: string }
export type Disposition = "reduit" | "scinde" | "plein";
const CLE_LARGEUR = "dossizy_navigateur_largeur";

const CLE = "dossizy_navigateur_disposition";
const lireDisposition = (): Disposition => {
  try { const d = localStorage.getItem(CLE); return d === "reduit" || d === "plein" ? d : "scinde"; } catch { return "scinde"; }
};

/** Vues du dossier affiché (`dossier` : id de la session, null hors d'un dossier), avec SA disposition et SON site affiché */
export function useNavigateurIntegre(dossier: string | null) {
  const cle = dossier ?? "";
  const [toutes, setToutes] = useState<VueNavigateur[]>([]);
  const vues = useMemo(() => toutes.filter((v) => (v.dossier ?? "") === cle), [toutes, cle]);
  const [actifs, setActifs] = useState<Record<string, string>>({});
  const [dispositions, setDispositions] = useState<Record<string, Disposition>>({});
  const disposition = dispositions[cle] ?? lireDisposition();
  const actif = actifs[cle] ?? null;
  const setActif = useCallback((vue: string) => setActifs((a) => ({ ...a, [cle]: vue })), [cle]);
  // retenue pour ce dossier, et pour les prochains dossiers qui n'ont pas encore la leur
  const setDisposition = useCallback((d: Disposition) => {
    setDispositions((x) => ({ ...x, [cle]: d }));
    try { localStorage.setItem(CLE, d); } catch { /* sans stockage */ }
  }, [cle]);
  const nbSansDossier = useRef(0);
  const charger = useCallback(async () => {
    try {
      const v = await invoke<VueNavigateur[]>("atelier_navigateur_vues");
      nbSansDossier.current = v.filter((x) => !x.dossier).length;
      setToutes((avant) => (JSON.stringify(avant) === JSON.stringify(v) ? avant : v)); }   // même liste : pas de nouveau placement
    catch { /* GraphiDesk sans navigateur intégré */ }
  }, []);
  useEffect(() => {
    void charger();
    const t = window.setInterval(() => void charger(), 2000);
    const arret = listen<{ vue: string; action: string; dossier: string | null }>("dossizy-navigateur", (e) => {
      void charger();
      const { vue, action } = e.payload, de = e.payload.dossier ?? "";
      const disposer = (f: (d: Disposition) => Disposition) => setDispositions((x) => ({ ...x, [de]: f(x[de] ?? lireDisposition()) }));
      // DossIzy (ou « Se connecter ») ouvre un site : on le montre dans SON dossier (rien ne bouge si on est sur un autre), sans
      // écraser le choix « plein écran » du graphiste
      if (action === "ouvert") { setActifs((a) => ({ ...a, [de]: vue })); disposer((d) => (d === "reduit" ? "scinde" : d)); }
      // ouverte par une lecture de GraphiDesk (tâches FreshProcess…) : rien ne s'ouvre à côté ; si aucun site n'était affiché,
      // le navigateur reste réduit (pastille en bas, à ouvrir d'un clic) — Jordan, 16/12/2026
      if (action === "ouvert_discret" && nbSansDossier.current === 0) disposer(() => "reduit");
    });
    return () => { window.clearInterval(t); void arret.then((f) => f()); };
  }, [charger]);
  return { cle, vues, toutes, actif, setActif, disposition, setDisposition, charger };
}

/** Une fenêtre de l'interface (boîte de dialogue, tiroir, visionneuse) recouvre-t-elle l'écran ? La vue native passerait devant. */
function useRecouvrement() {
  const [recouvert, setRecouvert] = useState(false);
  useEffect(() => {
    const verifier = () => setRecouvert(!!document.querySelector('[role="dialog"], [role="alertdialog"], .fixed.inset-0:not([data-navigateur])'));
    verifier();
    const o = new MutationObserver(verifier);
    o.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "role"] });
    return () => o.disconnect();
  }, []);
  return recouvert;
}

const placer = (vue: string, x: number, y: number, l: number, h: number) =>
  invoke("atelier_navigateur_vue_placer", { vue, x: Math.round(x), y: Math.round(y), l: Math.max(0, Math.round(l)), h: Math.max(0, Math.round(h)) }).catch(() => {});
const agir = (vue: string, action: string, adresse?: string) => invoke("atelier_navigateur_vue_action", { vue, action, adresse: adresse ?? null });

// ------------------------------------------------------------------ identifiants de « Sites internet » (Jordan, 15/12/2026)
// GraphiDesk PROPOSE les identifiants enregistrés pour le site affiché ; le graphiste clique « Remplir », puis « Se connecter »
// lui-même. Le mot de passe n'est lu qu'au clic et va directement de GraphiDesk à la page : l'IA ne le voit jamais.
interface FicheSite { id: string; nom: string; url: string | null; identifiant: string | null; a_mot_de_passe: boolean | null; perso?: boolean }
const hote = (a: string | null) => { try { return new URL(a && a.includes("://") ? a : "https://" + (a ?? "")).hostname.replace(/^www\./, "").toLowerCase(); } catch { return ""; } };
const memeSite = (page: string, fiche: string) => !!page && !!fiche && (page === fiche || page.endsWith("." + fiche) || fiche.endsWith("." + page));
const PAGE_CONNEXION = /(login|log-in|signin|sign-in|connexion|connect|account|compte|espace|auth|identif)/i;

// Rechargée à chaque changement de site affiché : une fiche ajoutée dans « Sites internet » pendant que le panneau est ouvert
// est proposée dès la page suivante.
function useFichesSites(site: string) {
  const [fiches, setFiches] = useState<FicheSite[]>([]);
  useEffect(() => {
    // « Mes identifiants » (personnels) d'abord, puis les fiches communes de « Sites internet »
    void Promise.all([
      listerMesIdentifiants().catch(() => []),
      supabase.from("sites_internet").select("id, nom, url, identifiant, a_mot_de_passe").then(({ data }) => (data ?? []) as FicheSite[]),
    ]).then(([perso, communs]) => setFiches([...perso.map((p) => ({ ...p, perso: true })), ...communs]));
  }, [site]);
  return fiches;
}

function Identifiants({ vue, fiches }: { vue: VueNavigateur; fiches: FicheSite[] }) {
  const site = hote(vue.adresse);
  const proposees = fiches.filter((f) => memeSite(site, hote(f.url)));
  const [refuse, setRefuse] = useState<string | null>(null);      // « Non » : plus de proposition automatique sur ce site
  const [ouvert, setOuvert] = useState(false);                    // rouvert par le bouton clé
  const [choix, setChoix] = useState<string>("");
  const [occupe, setOccupe] = useState(false);
  useEffect(() => { setOuvert(false); }, [site]);
  if (!proposees.length) return null;
  const auto = refuse !== site && PAGE_CONNEXION.test(vue.adresse);
  const fiche = proposees.find((f) => f.id === choix) ?? proposees[0];
  const remplir = async () => {
    setOccupe(true);
    try {
      const motDePasse = !fiche.a_mot_de_passe ? "" : fiche.perso ? await lireMonMotDePasse(fiche.id) : await lireMotDePasse(fiche.id, "Remplissage dans le navigateur de DossIzy");
      await invoke("atelier_navigateur_vue_remplir", { vue: vue.vue, site: fiche.url ?? "", identifiant: fiche.identifiant ?? "", motDePasse });
      toast.success("Identifiants remplis : clique sur « Se connecter » dans la page");
      setOuvert(false); setRefuse(site);
    } catch (e) { toast.error(String(e instanceof Error ? e.message : e)); }
    setOccupe(false);
  };
  if (!auto && !ouvert) {
    return <button type="button" title="Remplir avec un identifiant enregistré dans « Sites internet »" onClick={() => setOuvert(true)}
      className={`${APPUI} ${BOUTON_SECONDAIRE} min-h-[30px] px-2 text-[12.5px]`}><KeyRound className="w-4 h-4" /></button>;
  }
  return (
    <div className="order-last basis-full flex flex-wrap items-center gap-2 rounded-lg border border-[var(--vz-accent-hi)] bg-[var(--vz-surface2)] px-2.5 py-1.5 text-[12.5px]">
      <KeyRound className="w-4 h-4 text-[var(--vz-accent-hi)]" />
      <span>Identifiants enregistrés pour <strong>{site}</strong> :</span>
      {proposees.length > 1 ? (
        <select value={fiche.id} onChange={(e) => setChoix(e.target.value)} aria-label="Fiche à utiliser"
          className="rounded-md border border-[var(--vz-border)] bg-[var(--vz-surface)] px-1.5 py-0.5">
          {proposees.map((f) => <option key={f.id} value={f.id}>{f.perso ? "Perso · " : ""}{f.nom}{f.identifiant ? ` (${f.identifiant})` : ""}</option>)}
        </select>
      ) : <span>{fiche.perso ? "Perso · " : ""}{fiche.nom}{fiche.identifiant ? ` (${fiche.identifiant})` : ""}</span>}
      <span className="text-[var(--vz-muted)]">Les utiliser ?</span>
      <button type="button" disabled={occupe} onClick={() => void remplir()} className={`${APPUI} ${BOUTON_SECONDAIRE} min-h-[28px] px-2.5 font-semibold text-[var(--vz-accent-hi)]`}>Remplir</button>
      <button type="button" onClick={() => { setRefuse(site); setOuvert(false); }} className={`${APPUI} ${BOUTON_SECONDAIRE} min-h-[28px] px-2.5`}>Non</button>
    </div>
  );
}

/** Panneau (écran scindé ou plein écran) ; `vues` = celles du dossier affiché, `toutes` = celles de tous les dossiers ;
 *  `visible` = la page DossIzy est à l'écran */
export function PanneauNavigateur({ vues, toutes, actif, setActif, disposition, setDisposition, visible, onFerme }: {
  vues: VueNavigateur[]; toutes: VueNavigateur[]; actif: string | null; setActif: (c: string) => void; disposition: Disposition;
  setDisposition: (d: Disposition) => void; visible: boolean; onFerme: () => void;
}) {
  const zone = useRef<HTMLDivElement>(null);
  const recouvert = useRecouvrement();
  const vue = vues.find((v) => v.vue === actif) ?? vues[0];
  const fiches = useFichesSites(hote(vue?.adresse ?? null));
  // largeur de l'écran scindé réglable en tirant le filet de gauche (Jordan, 16/12/2026 : pas tous les mêmes écrans) ;
  // gardée sur le poste, double-clic = largeur d'origine. Pendant le glissement la page web est masquée (elle capterait la souris).
  const [largeur, setLargeur] = useState<number | null>(() => { try { const v = Number(localStorage.getItem(CLE_LARGEUR)); return v > 0 ? v : null; } catch { return null; } });
  const [glisse, setGlisse] = useState(false);
  const section = useRef<HTMLElement>(null);
  const borner = (l: number) => Math.round(Math.min(Math.max(l, 380), Math.max(420, window.innerWidth - 420)));
  const tirer = (e: React.PointerEvent) => {
    e.preventDefault();
    const droite = section.current?.getBoundingClientRect().right ?? window.innerWidth;
    let l = largeur ?? 0;
    setGlisse(true);
    const bouge = (ev: PointerEvent) => { l = borner(droite - ev.clientX); setLargeur(l); };
    const fin = () => {
      window.removeEventListener("pointermove", bouge); window.removeEventListener("pointerup", fin);
      setGlisse(false);
      try { if (l > 0) localStorage.setItem(CLE_LARGEUR, String(l)); } catch { /* facultatif */ }
    };
    window.addEventListener("pointermove", bouge); window.addEventListener("pointerup", fin);
  };
  const reinitialiser = () => { setLargeur(null); try { localStorage.removeItem(CLE_LARGEUR); } catch { /* facultatif */ } };
  const montrer = visible && !recouvert && disposition !== "reduit" && !glisse;

  // placement de la vue native sur la zone réservée (pixels physiques), les autres vues hors de l'écran
  useEffect(() => {
    let image = 0;
    const maj = () => {
      for (const v of toutes) {
        if (v.vue !== vue?.vue || !montrer || !zone.current) { void placer(v.vue, 0, 0, 0, 0); continue; }
        const r = zone.current.getBoundingClientRect(), k = window.devicePixelRatio || 1;
        void placer(v.vue, r.left * k, r.top * k, r.width * k, r.height * k);
      }
    };
    const planifier = () => { cancelAnimationFrame(image); image = requestAnimationFrame(maj); };
    planifier();
    const ro = new ResizeObserver(planifier);
    if (zone.current) ro.observe(zone.current);
    window.addEventListener("resize", planifier);
    const t = window.setInterval(planifier, 1500);   // filet de sécurité (déplacement sans redimensionnement)
    return () => { ro.disconnect(); window.removeEventListener("resize", planifier); window.clearInterval(t); cancelAnimationFrame(image); };
  }, [toutes, vue?.vue, montrer, disposition]);
  // en quittant la page ou le dossier : toutes les vues hors de l'écran (elles continuent de tourner)
  const aCacher = useRef(toutes); aCacher.current = toutes;
  useEffect(() => () => { for (const v of aCacher.current) void placer(v.vue, 0, 0, 0, 0); }, []);

  if (!vue || disposition === "reduit") return null;
  const B = `${APPUI} ${BOUTON_SECONDAIRE} min-h-[30px] px-2 text-[12.5px]`;
  return (
    <section ref={section} data-navigateur style={disposition === "scinde" && largeur ? { width: borner(largeur) } : undefined}
      className={`${disposition === "plein" ? "flex-1" : largeur ? "" : "w-[48%] max-w-[1100px] min-w-[420px]"} relative h-full shrink-0 flex flex-col border-l-2 border-[var(--vz-accent-hi)] bg-[var(--vz-surface)]`}>
      {disposition === "scinde" && (
        <div role="separator" aria-orientation="vertical" aria-label="Largeur du navigateur (tirer ; double-clic : largeur d'origine)"
          title="Tirer pour élargir ou réduire le navigateur · double-clic : largeur d'origine" onPointerDown={tirer} onDoubleClick={reinitialiser}
          className={`absolute -left-[5px] top-0 bottom-0 z-10 w-[9px] cursor-col-resize hover:bg-[var(--vz-accent-hi)]/40 ${glisse ? "bg-[var(--vz-accent-hi)]/40" : ""}`} />
      )}
      <header className="flex flex-wrap items-center gap-1.5 border-b border-[var(--vz-border)] px-2.5 py-2">
        <Globe className="w-4 h-4 shrink-0 text-[var(--vz-accent-hi)]" />
        {vues.length > 1 ? (
          <select value={vue.vue} onChange={(e) => setActif(e.target.value)} aria-label="Compte affiché"
            className="rounded-md border border-[var(--vz-border)] bg-[var(--vz-surface2)] px-1.5 py-1 text-[12.5px]">
            {vues.map((v) => <option key={v.vue} value={v.vue}>{v.nom}</option>)}
          </select>
        ) : <span className="text-[13px] font-semibold">{vue.nom}</span>}
        <button type="button" title="Page précédente" onClick={() => void agir(vue.vue, "retour")} className={B}><ArrowLeft className="w-4 h-4" /></button>
        <button type="button" title="Page suivante" onClick={() => void agir(vue.vue, "suivant")} className={B}><ArrowRight className="w-4 h-4" /></button>
        <button type="button" title="Recharger" onClick={() => void agir(vue.vue, "recharger")} className={B}><RotateCw className="w-4 h-4" /></button>
        <span title={vue.adresse} className="min-w-0 flex-1 truncate rounded-md bg-[var(--vz-surface2)] px-2 py-1 text-[12px] text-[var(--vz-muted)]">{vue.adresse}</span>
        <Identifiants vue={vue} fiches={fiches} />
        <button type="button" title="Réduire (DossIzy continue)" onClick={() => setDisposition("reduit")} className={B}><Minimize2 className="w-4 h-4" /></button>
        <button type="button" title="Écran scindé" aria-pressed={disposition === "scinde"} onClick={() => setDisposition("scinde")}
          className={`${B} ${disposition === "scinde" ? "text-[var(--vz-accent-hi)]" : ""}`}><Columns2 className="w-4 h-4" /></button>
        <button type="button" title="Plein écran" aria-pressed={disposition === "plein"} onClick={() => setDisposition("plein")}
          className={`${B} ${disposition === "plein" ? "text-[var(--vz-accent-hi)]" : ""}`}><Maximize2 className="w-4 h-4" /></button>
        <button type="button" title="Fermer ce site (les connexions restent enregistrées)" onClick={() => { void agir(vue.vue, "fermer").then(onFerme); }} className={B}><X className="w-4 h-4" /></button>
      </header>
      <div ref={zone} className="relative flex-1 min-h-0 bg-white">
        {!montrer && visible && (
          <p className="absolute inset-0 m-0 grid place-items-center px-6 text-center text-[13px] text-[#52627A]">
            Le site réapparaît dès que la fenêtre ouverte par-dessus est fermée.
          </p>
        )}
      </div>
      <footer className="border-t border-[var(--vz-border)] px-3 py-1.5 text-[12px] text-[var(--vz-muted)]">
        Navigateur de DossIzy{vue.dossier ? ` · dossier ${vue.dossier.replace(/^\d{4}-\d{2}-\d{2}_/, "").replace(/_/g, " ")}` : ""} — c'est toi qui commandes et paies.
      </footer>
    </section>
  );
}

const CLE_PASTILLE = "dossizy_navigateur_pastille";
const COIN = { x: 1, y: 1 };   // bas droite
const lirePastille = () => {
  try { const p = JSON.parse(localStorage.getItem(CLE_PASTILLE) || ""); return [p.x, p.y].every((n) => typeof n === "number" && n >= 0 && n <= 1) ? { x: p.x as number, y: p.y as number } : COIN; } catch { return COIN; }
};
/** Disposition « réduit » : une pastille ; DossIzy continue de travailler dans le site, hors de l'écran.
 *  Elle se déplace à la souris (Jordan, 30/12/2026 : elle cachait des boutons sur certains écrans). Sa place est gardée en PROPORTION
 *  de la page (0 = gauche / haut, 1 = droite / bas) : elle reste entière à l'écran quelle que soit la taille de la fenêtre. */
export function PastilleNavigateur({ vues, setDisposition }: { vues: VueNavigateur[]; setDisposition: (d: Disposition) => void }) {
  const [place, setPlace] = useState(lirePastille);
  const [glisse, setGlisse] = useState(false);
  const prise = useRef<{ x: number; y: number; libreX: number; libreY: number; de: { x: number; y: number } } | null>(null);
  if (!vues.length) return null;
  const poser = (p: { x: number; y: number }) => {
    const n = { x: Math.min(1, Math.max(0, p.x)), y: Math.min(1, Math.max(0, p.y)) };
    setPlace(n);
    try { localStorage.setItem(CLE_PASTILLE, JSON.stringify(n)); } catch { /* facultatif */ }
  };
  const lacher = () => { prise.current = null; setGlisse(false); };
  return (
    <div data-navigateur data-pastille title="Tirer pour déplacer · double-clic : en bas à droite"
      style={{ left: `calc(16px + (100% - 32px) * ${place.x})`, top: `calc(16px + (100% - 32px) * ${place.y})`, transform: `translate(${-place.x * 100}%, ${-place.y * 100}%)` }}
      onPointerDown={(e) => {
        if (e.button !== 0 || (e.target as HTMLElement).closest("button")) return;
        const parent = e.currentTarget.offsetParent, moi = e.currentTarget.getBoundingClientRect();
        if (!parent) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        prise.current = { x: e.clientX, y: e.clientY, libreX: Math.max(1, parent.clientWidth - 32 - moi.width), libreY: Math.max(1, parent.clientHeight - 32 - moi.height), de: place };
        setGlisse(true);
      }}
      onPointerMove={(e) => { const p = prise.current; if (p) poser({ x: p.de.x + (e.clientX - p.x) / p.libreX, y: p.de.y + (e.clientY - p.y) / p.libreY }); }}
      onPointerUp={lacher} onPointerCancel={lacher} onLostPointerCapture={lacher}
      onDoubleClick={(e) => { if (!(e.target as HTMLElement).closest("button")) poser(COIN); }}
      className={`absolute z-30 flex w-max max-w-[calc(100%-32px)] select-none touch-none items-center gap-2 rounded-xl border-2 border-[var(--vz-accent-hi)] bg-[var(--vz-surface)] py-2 pl-1.5 pr-3 shadow-lg ${glisse ? "cursor-grabbing" : "cursor-grab"}`}>
      <GripVertical className="w-4 h-4 shrink-0 text-[var(--vz-muted)]" />
      <Globe className="w-4 h-4 shrink-0 text-[var(--vz-accent-hi)]" />
      <span className="min-w-0 truncate text-[13px]"><strong>Navigateur</strong> · {vues.map((v) => v.nom).join(", ")}</span>
      <button type="button" onClick={() => setDisposition("scinde")} className={`${APPUI} ${BOUTON_SECONDAIRE} shrink-0 min-h-[30px] px-2.5 text-[12.5px]`}><Columns2 className="w-4 h-4" /> Afficher</button>
      <button type="button" onClick={() => setDisposition("plein")} className={`${APPUI} ${BOUTON_SECONDAIRE} shrink-0 min-h-[30px] px-2 text-[12.5px]`} title="Plein écran"><Maximize2 className="w-4 h-4" /></button>
    </div>
  );
}
