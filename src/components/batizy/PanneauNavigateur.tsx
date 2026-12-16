/**
 * DossIzy — navigateur INTÉGRÉ (Jordan, 15/12/2026) : les sites ouverts par DossIzy (Pixartprinting, FreshProcess…) s'affichent
 * DANS GraphiDesk, avec trois dispositions : réduit (pastille, DossIzy continue en arrière-plan), écran scindé, plein écran.
 * La page web elle-même est une vue native placée par GraphiDesk (src-tauri/src/atelier_navigateur_vue.rs) sur la zone
 * réservée ici ; elle passe hors de l'écran (sans s'arrêter) quand une fenêtre de l'interface doit passer par-dessus.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { ArrowLeft, ArrowRight, Columns2, Globe, KeyRound, Maximize2, Minimize2, RotateCw, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { listerMesIdentifiants, lireMonMotDePasse, lireMotDePasse } from "@/lib/sitesInternet";
import { APPUI, BOUTON_SECONDAIRE } from "@/components/batizy/theme";

export interface VueNavigateur { compte: string; nom: string; dossier: string | null; adresse: string }
export type Disposition = "reduit" | "scinde" | "plein";
const CLE_LARGEUR = "dossizy_navigateur_largeur";

const CLE = "dossizy_navigateur_disposition";
const lireDisposition = (): Disposition => {
  try { const d = localStorage.getItem(CLE); return d === "reduit" || d === "plein" ? d : "scinde"; } catch { return "scinde"; }
};

/** Vues ouvertes + disposition (partagées par la page DossIzy) */
export function useNavigateurIntegre() {
  const [vues, setVues] = useState<VueNavigateur[]>([]);
  const [actif, setActif] = useState<string | null>(null);
  const [disposition, setDispositionBrute] = useState<Disposition>(lireDisposition);
  const setDisposition = useCallback((d: Disposition) => { setDispositionBrute(d); try { localStorage.setItem(CLE, d); } catch { /* sans stockage */ } }, []);
  const nbVues = useRef(0);
  const charger = useCallback(async () => {
    try {
      const v = await invoke<VueNavigateur[]>("atelier_navigateur_vues");
      nbVues.current = v.length;
      setVues((avant) => (JSON.stringify(avant) === JSON.stringify(v) ? avant : v));   // même liste : pas de nouveau placement
      setActif((a) => (a && v.some((x) => x.compte === a) ? a : v[0]?.compte ?? null)); }
    catch { /* GraphiDesk sans navigateur intégré */ }
  }, []);
  useEffect(() => {
    void charger();
    const t = window.setInterval(() => void charger(), 2000);
    const arret = listen<{ compte: string; action: string }>("dossizy-navigateur", (e) => {
      void charger();
      // DossIzy (ou « Se connecter ») ouvre un site : on le montre, sans écraser le choix « plein écran » du graphiste
      if (e.payload.action === "ouvert") { setActif(e.payload.compte); setDispositionBrute((d) => (d === "reduit" ? "scinde" : d)); }
      // ouverte par une lecture de GraphiDesk (tâches FreshProcess…) : rien ne s'ouvre à côté ; si aucun site n'était affiché,
      // le navigateur reste réduit (pastille en bas, à ouvrir d'un clic) — Jordan, 16/12/2026
      if (e.payload.action === "ouvert_discret" && nbVues.current === 0) setDispositionBrute("reduit");
    });
    return () => { window.clearInterval(t); void arret.then((f) => f()); };
  }, [charger]);
  return { vues, actif, setActif, disposition, setDisposition, charger };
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

const placer = (compte: string, x: number, y: number, l: number, h: number) =>
  invoke("atelier_navigateur_vue_placer", { compte, x: Math.round(x), y: Math.round(y), l: Math.max(0, Math.round(l)), h: Math.max(0, Math.round(h)) }).catch(() => {});
const agir = (compte: string, action: string, adresse?: string) => invoke("atelier_navigateur_vue_action", { compte, action, adresse: adresse ?? null });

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
      await invoke("atelier_navigateur_vue_remplir", { compte: vue.compte, site: fiche.url ?? "", identifiant: fiche.identifiant ?? "", motDePasse });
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

/** Panneau (écran scindé ou plein écran) ; `visible` = la page DossIzy est à l'écran */
export function PanneauNavigateur({ vues, actif, setActif, disposition, setDisposition, visible, onFerme }: {
  vues: VueNavigateur[]; actif: string | null; setActif: (c: string) => void; disposition: Disposition;
  setDisposition: (d: Disposition) => void; visible: boolean; onFerme: () => void;
}) {
  const zone = useRef<HTMLDivElement>(null);
  const recouvert = useRecouvrement();
  const vue = vues.find((v) => v.compte === actif) ?? vues[0];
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
      for (const v of vues) {
        if (v.compte !== vue?.compte || !montrer || !zone.current) { void placer(v.compte, 0, 0, 0, 0); continue; }
        const r = zone.current.getBoundingClientRect(), k = window.devicePixelRatio || 1;
        void placer(v.compte, r.left * k, r.top * k, r.width * k, r.height * k);
      }
    };
    const planifier = () => { cancelAnimationFrame(image); image = requestAnimationFrame(maj); };
    planifier();
    const ro = new ResizeObserver(planifier);
    if (zone.current) ro.observe(zone.current);
    window.addEventListener("resize", planifier);
    const t = window.setInterval(planifier, 1500);   // filet de sécurité (déplacement sans redimensionnement)
    return () => { ro.disconnect(); window.removeEventListener("resize", planifier); window.clearInterval(t); cancelAnimationFrame(image); };
  }, [vues, vue?.compte, montrer, disposition]);
  // en quittant la page : toutes les vues hors de l'écran (elles continuent de tourner)
  const toutes = useRef(vues); toutes.current = vues;
  useEffect(() => () => { for (const v of toutes.current) void placer(v.compte, 0, 0, 0, 0); }, []);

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
          <select value={vue.compte} onChange={(e) => setActif(e.target.value)} aria-label="Compte affiché"
            className="rounded-md border border-[var(--vz-border)] bg-[var(--vz-surface2)] px-1.5 py-1 text-[12.5px]">
            {vues.map((v) => <option key={v.compte} value={v.compte}>{v.nom}</option>)}
          </select>
        ) : <span className="text-[13px] font-semibold">{vue.nom}</span>}
        <button type="button" title="Page précédente" onClick={() => void agir(vue.compte, "retour")} className={B}><ArrowLeft className="w-4 h-4" /></button>
        <button type="button" title="Page suivante" onClick={() => void agir(vue.compte, "suivant")} className={B}><ArrowRight className="w-4 h-4" /></button>
        <button type="button" title="Recharger" onClick={() => void agir(vue.compte, "recharger")} className={B}><RotateCw className="w-4 h-4" /></button>
        <span title={vue.adresse} className="min-w-0 flex-1 truncate rounded-md bg-[var(--vz-surface2)] px-2 py-1 text-[12px] text-[var(--vz-muted)]">{vue.adresse}</span>
        <Identifiants vue={vue} fiches={fiches} />
        <button type="button" title="Réduire (DossIzy continue)" onClick={() => setDisposition("reduit")} className={B}><Minimize2 className="w-4 h-4" /></button>
        <button type="button" title="Écran scindé" aria-pressed={disposition === "scinde"} onClick={() => setDisposition("scinde")}
          className={`${B} ${disposition === "scinde" ? "text-[var(--vz-accent-hi)]" : ""}`}><Columns2 className="w-4 h-4" /></button>
        <button type="button" title="Plein écran" aria-pressed={disposition === "plein"} onClick={() => setDisposition("plein")}
          className={`${B} ${disposition === "plein" ? "text-[var(--vz-accent-hi)]" : ""}`}><Maximize2 className="w-4 h-4" /></button>
        <button type="button" title="Fermer ce site (les connexions restent enregistrées)" onClick={() => { void agir(vue.compte, "fermer").then(onFerme); }} className={B}><X className="w-4 h-4" /></button>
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

/** Disposition « réduit » : une pastille ; DossIzy continue de travailler dans le site, hors de l'écran */
export function PastilleNavigateur({ vues, setDisposition }: { vues: VueNavigateur[]; setDisposition: (d: Disposition) => void }) {
  if (!vues.length) return null;
  return (
    <div data-navigateur className="absolute bottom-4 right-4 z-30 flex items-center gap-2 rounded-xl border-2 border-[var(--vz-accent-hi)] bg-[var(--vz-surface)] px-3 py-2 shadow-lg">
      <Globe className="w-4 h-4 text-[var(--vz-accent-hi)]" />
      <span className="text-[13px]"><strong>Navigateur</strong> · {vues.map((v) => v.nom).join(", ")}</span>
      <button type="button" onClick={() => setDisposition("scinde")} className={`${APPUI} ${BOUTON_SECONDAIRE} min-h-[30px] px-2.5 text-[12.5px]`}><Columns2 className="w-4 h-4" /> Afficher</button>
      <button type="button" onClick={() => setDisposition("plein")} className={`${APPUI} ${BOUTON_SECONDAIRE} min-h-[30px] px-2 text-[12.5px]`} title="Plein écran"><Maximize2 className="w-4 h-4" /></button>
    </div>
  );
}
