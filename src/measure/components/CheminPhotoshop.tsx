import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { toast } from "sonner";
import { AlertCircle, CheckCircle2, FolderOpen, RotateCcw, Settings } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const CLE = "measure_photoshop_path";
// Réglage automatique : l'année 0000 n'existe jamais, GraphiDesk prend donc la version installée la plus récente
// (adobe_installe, côté Rust).
const AUTOMATIQUE = "C:\\Program Files\\Adobe\\Adobe Photoshop 0000\\Photoshop.exe";

/** Chemin à donner à `open_file_with` : celui choisi à la main, sinon la recherche automatique */
export function cheminPhotoshop(): string {
  return localStorage.getItem(CLE)?.trim() || AUTOMATIQUE;
}

/** Ligne « Photoshop utilisé » des fenêtres « Générer le PSD », avec choix manuel du chemin (comme Illustrator dans FabRik) */
export function CheminPhotoshop() {
  const [choisi, setChoisi] = useState(() => localStorage.getItem(CLE)?.trim() ?? "");
  const [saisie, setSaisie] = useState(choisi);
  const [ouvert, setOuvert] = useState(false);
  // chemin réellement utilisé ; undefined = recherche en cours, null = introuvable
  const [trouve, setTrouve] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    let actif = true;
    setTrouve(undefined);
    invoke<string | null>("chemin_adobe", { path: choisi || AUTOMATIQUE })
      .then((c) => { if (actif) { setTrouve(c); if (!c) setOuvert(true); } })
      .catch(() => { if (actif) setTrouve(null); });
    return () => { actif = false; };
  }, [choisi]);

  const enregistrer = async (chemin: string) => {
    const propre = chemin.trim().replace(/^"|"$/g, "");
    if (propre) {
      // un chemin choisi à la main doit exister tel quel : pas de remplacement silencieux au moment du choix
      const reel = await invoke<string | null>("chemin_adobe", { path: propre }).catch(() => null);
      if (reel?.toLowerCase() !== propre.toLowerCase()) {
        toast.error("Photoshop.exe introuvable à cet emplacement");
        return;
      }
      localStorage.setItem(CLE, propre);
    } else {
      localStorage.removeItem(CLE);
    }
    setSaisie(propre);
    setChoisi(propre);
    toast.success(propre ? "Chemin de Photoshop enregistré" : "Photoshop : recherche automatique");
  };

  const parcourir = async () => {
    const f = await open({
      multiple: false,
      defaultPath: "C:\\Program Files\\Adobe",
      filters: [{ name: "Photoshop", extensions: ["exe"] }],
    });
    if (typeof f === "string") await enregistrer(f);
  };

  const nom = trouve?.match(/Adobe Photoshop[^\\/]*/i)?.[0] ?? trouve;
  return (
    <div className="rounded-lg border border-gray-200 dark:border-slate-700 p-2.5 space-y-2">
      <div className="flex items-center gap-2 text-xs">
        {trouve === null
          ? <AlertCircle className="h-4 w-4 shrink-0 text-red-500" />
          : <CheckCircle2 className={`h-4 w-4 shrink-0 ${trouve ? "text-green-600" : "text-gray-300 dark:text-slate-600"}`} />}
        <span className="min-w-0 truncate text-gray-600 dark:text-slate-300" title={trouve ?? undefined}>
          {trouve === undefined ? "Recherche de Photoshop…"
            : trouve === null ? "Photoshop introuvable : indique son chemin"
            : <><strong>{nom}</strong> ({trouve.toLowerCase() === choisi.toLowerCase() ? "choisi à la main" : "automatique"})</>}
        </span>
        <button type="button" onClick={() => setOuvert((o) => !o)} aria-expanded={ouvert}
          className="ml-auto shrink-0 inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400 hover:underline">
          <Settings className="h-3.5 w-3.5" /> {ouvert ? "Fermer" : "Modifier"}
        </button>
      </div>
      {ouvert && (
        <div className="space-y-2">
          <Input value={saisie} onChange={(e) => setSaisie(e.target.value)} aria-label="Chemin vers Photoshop.exe"
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); enregistrer(saisie); } }}
            placeholder="C:\Program Files\Adobe\Adobe Photoshop 2027\Photoshop.exe" className="font-mono text-xs" />
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={parcourir}>
              <FolderOpen className="h-4 w-4" /> Parcourir
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => enregistrer(saisie)} disabled={saisie.trim() === choisi}>
              Enregistrer
            </Button>
            {choisi && (
              <Button type="button" variant="ghost" size="sm" className="gap-1.5" onClick={() => enregistrer("")}>
                <RotateCcw className="h-4 w-4" /> Automatique
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
