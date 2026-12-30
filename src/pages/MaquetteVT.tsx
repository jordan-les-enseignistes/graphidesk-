import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { invoke } from "@tauri-apps/api/core";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  PencilRuler,
  ArrowLeft,
  Trash2,
  FolderOpen,
  Save,
  FileDown,
  ImageIcon,
  RefreshCw,
  Wand2,
  BarChart3,
} from "lucide-react";
import { StatsVt } from "@/measure/components/StatsVt";
import { useEffectiveRole } from "@/hooks/useEffectiveRole";
import { useMeasureDoc, useMeasureImage, clearDocHistory } from "@/measure/state/store";
import { savePhotoBlob, clearPhotoBlobs } from "@/measure/engine/imageStore";
import { zoneNom } from "@/measure/engine/zones";
import { clearOffscreen } from "@/measure/engine/offscreen";
import { ROUTES } from "@/lib/constants";
import {
  listProjects,
  downloadProjectPhoto,
  updateProjectVt,
  setProjectStatut,
  deleteProject,
  projectPhotos,
  type MeasureProjectRow,
  type ProjectStatut,
  type VtDims,
  type SavedPhoto,
} from "@/measure/persistence/projects";
import { buildPremaquetteSvg, downloadSvg, gdZoneName, gdProjetKey } from "@/measure/engine/svgExport";
import { ECHELLE_PAR_DEFAUT } from "@/measure/state/types";
import { roundTo5Mm } from "@/measure/engine/zones";
import { buildPhotomontagePsd, toBase64, refletVitrineActif } from "@/measure/engine/psdExport";
import { CheminPhotoshop, cheminPhotoshop } from "@/measure/components/CheminPhotoshop";
import { DEFAULT_ILLUSTRATOR_PATH } from "@/components/fabrik/types";
import type { Zone } from "@/measure/state/types";
import { formatDate } from "@/lib/utils";

const ILLUSTRATOR_PATH_KEY = "fabrik_illustrator_path";

const STATUT_BADGE: Record<ProjectStatut, { label: string; cls: string }> = {
  attente_vt: {
    label: "🟡 Attente VT",
    cls: "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300",
  },
  vt_recue: {
    label: "🟢 VT reçue",
    cls: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300",
  },
  terminee: {
    label: "✅ Terminée",
    cls: "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300",
  },
};

export default function MaquetteVT() {
  const [projects, setProjects] = useState<MeasureProjectRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<MeasureProjectRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MeasureProjectRow | null>(null);
  const [search, setSearch] = useState("");
  const [statutFilter, setStatutFilter] = useState<"all" | ProjectStatut>("all");
  // stats de précision : réservées à l'admin (les graphistes n'en ont pas l'usage)
  const { isAdmin } = useEffectiveRole();
  const [showStats, setShowStats] = useState(false);

  const filtered = projects.filter((p) => {
    if (statutFilter !== "all" && p.statut !== statutFilter) return false;
    if (search.trim() && !p.nom.toLowerCase().includes(search.trim().toLowerCase()))
      return false;
    return true;
  });

  const countByStatut = (s: ProjectStatut) => projects.filter((p) => p.statut === s).length;

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      setProjects(await listProjects());
    } catch (err) {
      toast.error(`Chargement des projets : ${String(err)}`);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteProject(deleteTarget.id, projectPhotos(deleteTarget).map((p) => p.path));
      toast.success("Projet supprimé");
      setDeleteTarget(null);
      if (selected?.id === deleteTarget.id) setSelected(null);
      refresh();
    } catch (err) {
      toast.error(String(err));
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-100 dark:bg-emerald-900/40">
            <PencilRuler className="h-5 w-5 text-emerald-600 dark:text-emerald-300" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-gray-900 dark:text-slate-100">
              Maquette suite VT
            </h1>
            <p className="text-sm text-gray-500 dark:text-slate-400">
              Projets de mesure sauvegardés — saisis les cotes réelles et génère la maquette
              définitive
            </p>
          </div>
        </div>
        {!selected && (
          <div className="flex items-center gap-2">
            {isAdmin && (
              <Button
                variant={showStats ? "default" : "outline"}
                size="sm"
                onClick={() => setShowStats((s) => !s)}
                className="gap-1.5"
                title="Précision des mesures photo vs cotes VT (tous les graphistes)"
              >
                <BarChart3 className="h-4 w-4" />
                Stats précision
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={refresh} className="gap-1.5">
              <RefreshCw className="h-4 w-4" />
              Actualiser
            </Button>
          </div>
        )}
      </div>

      {!selected && showStats && isAdmin ? (
        <StatsVt projects={projects} />
      ) : selected ? (
        <ProjectDetail
          project={selected}
          onBack={() => {
            setSelected(null);
            refresh();
          }}
        />
      ) : (
        <>
          {/* Recherche + filtres de statut */}
          <div className="flex items-center gap-2 flex-wrap">
            <Input
              placeholder="Rechercher un projet..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="max-w-xs h-9"
            />
            <div className="flex items-center gap-1">
              {(
                [
                  ["all", `Tous (${projects.length})`],
                  ["attente_vt", `🟡 Attente VT (${countByStatut("attente_vt")})`],
                  ["vt_recue", `🟢 VT reçue (${countByStatut("vt_recue")})`],
                  ["terminee", `✅ Terminée (${countByStatut("terminee")})`],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setStatutFilter(value)}
                  className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                    statutFilter === value
                      ? "bg-blue-600 text-white"
                      : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <Card className="p-12 text-center text-gray-500 dark:text-slate-400">
              Chargement...
            </Card>
          ) : projects.length === 0 ? (
            <Card className="p-12 text-center border-2 border-dashed">
              <div className="text-5xl mb-3">📐</div>
              <p className="font-medium text-slate-700 dark:text-slate-300">
                Aucun projet sauvegardé
              </p>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                Depuis l'outil <strong>Mesure photo</strong>, utilise « Sauvegarder → attente de
                VT » pour envoyer un projet ici.
              </p>
            </Card>
          ) : filtered.length === 0 ? (
            <Card className="p-8 text-center text-gray-500 dark:text-slate-400">
              Aucun projet ne correspond à la recherche / au filtre.
            </Card>
          ) : (
            <Card className="divide-y divide-slate-100 dark:divide-slate-700/60 overflow-hidden">
              {filtered.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center gap-3 px-3 py-2 hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer group"
                  onClick={() => setSelected(p)}
                >
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium w-28 text-center ${STATUT_BADGE[p.statut].cls}`}
                  >
                    {STATUT_BADGE[p.statut].label}
                  </span>
                  <span className="font-medium text-sm dark:text-slate-100 truncate flex-1">
                    {p.nom}
                  </span>
                  <span className="text-xs text-gray-400 dark:text-slate-500 font-mono shrink-0">
                    {p.doc.zones.length} zone(s)
                  </span>
                  <span className="text-xs text-gray-400 dark:text-slate-500 shrink-0 w-20 text-right">
                    {formatDate(p.created_at)}
                  </span>
                  <div
                    className="flex items-center gap-1 shrink-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-blue-500 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/30"
                      onClick={() => setSelected(p)}
                      title="Ouvrir"
                    >
                      <FolderOpen className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-red-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/30"
                      onClick={() => setDeleteTarget(p)}
                      title="Supprimer le projet"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </Card>
          )}
        </>
      )}

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title={`Supprimer "${deleteTarget?.nom ?? ""}"`}
        description="Le projet et sa photo seront définitivement supprimés."
        confirmText="Supprimer"
        variant="danger"
        icon="delete"
        onConfirm={handleDelete}
      />
    </div>
  );
}

// ============================================================
// Détail d'un projet : photo + tableau d'édition des cotes VT
// ============================================================

function ProjectDetail({
  project,
  onBack,
}: {
  project: MeasureProjectRow;
  onBack: () => void;
}) {
  // v2 multi-faces : une "vue" par photo du projet (annotée avec SES zones)
  interface VuePhoto {
    photo: SavedPhoto;
    blob: Blob;
    canvas: HTMLCanvasElement; // canvas PROPRE (exports PSD)
    url: string; // rendu annoté (affichage)
  }
  const [vues, setVues] = useState<VuePhoto[]>([]);
  const navigate = useNavigate();

  // zone → photo porteuse (via sa face ; repli photo 1 pour les projets v1)
  const photosProjet = projectPhotos(project);
  const photoIdOfZone = (z: Zone): string => {
    const plane = project.doc.planes.find((p) => p.id === z.planeId);
    return plane?.photoId ?? photosProjet[0].id;
  };
  // Préremplissage : cotes VT déjà saisies, sinon les cotes provisoires
  // (la VT confirme souvent — il n'y a plus qu'à corriger les écarts)
  const [vtDims, setVtDims] = useState<VtDims>(() => {
    const init: VtDims = {};
    for (const z of project.doc.zones) {
      const saved = project.vt_dims?.[z.id];
      init[z.id] =
        saved && saved.widthMm > 0
          ? saved
          : { widthMm: Math.round(z.widthMm), heightMm: Math.round(z.heightMm) };
    }
    return init;
  });
  const [statut, setStatut] = useState<ProjectStatut>(project.statut);
  const [busy, setBusy] = useState(false);
  const [showPsdDialog, setShowPsdDialog] = useState(false);
  const [psdExcluded, setPsdExcluded] = useState<Set<string>>(new Set());
  const [showRecaleDialog, setShowRecaleDialog] = useState(false);
  const [recaleExcluded, setRecaleExcluded] = useState<Set<string>>(new Set());

  const togglePsdExcluded = (id: string) => {
    setPsdExcluded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // Télécharger TOUTES les photos du projet + annoter chacune avec SES zones
  useEffect(() => {
    let aborted = false;
    (async () => {
      const next: VuePhoto[] = [];
      for (const photo of projectPhotos(project)) {
        try {
          const blob = await downloadProjectPhoto(photo.path);
          const url = URL.createObjectURL(blob);
          const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const im = new window.Image();
            im.onload = () => resolve(im);
            im.onerror = reject;
            im.src = url;
          });
          URL.revokeObjectURL(url);
          if (aborted) return;

          // canvas PROPRE (exports PSD / échantillonnage couleur)
          const clean = document.createElement("canvas");
          clean.width = img.naturalWidth;
          clean.height = img.naturalHeight;
          clean.getContext("2d")?.drawImage(img, 0, 0);

          // canvas ANNOTÉ (quadrilatères + labels des zones DE CETTE photo)
          const zonesPhoto = project.doc.zones.filter(
            (z) => photoIdOfZone(z) === photo.id
          );
          const annotated = document.createElement("canvas");
          annotated.width = img.naturalWidth;
          annotated.height = img.naturalHeight;
          const ctx = annotated.getContext("2d");
          if (ctx) {
            ctx.drawImage(img, 0, 0);
            const lw = Math.max(2, img.naturalWidth / 900);
            const fontSize = Math.max(14, img.naturalWidth / 70);
            ctx.font = `bold ${fontSize}px Arial`;
            for (const z of zonesPhoto) {
              const vitrage = z.fill === "vitrage";
              ctx.beginPath();
              ctx.moveTo(z.corners[0].x, z.corners[0].y);
              for (let i = 1; i < 4; i++) ctx.lineTo(z.corners[i].x, z.corners[i].y);
              ctx.closePath();
              ctx.fillStyle = vitrage ? "rgba(67,118,186,0.25)" : "rgba(16,185,129,0.18)";
              ctx.fill();
              ctx.strokeStyle = vitrage ? "#4376ba" : "#10b981";
              ctx.lineWidth = lw;
              ctx.stroke();
              const cx = (z.corners[0].x + z.corners[1].x + z.corners[2].x + z.corners[3].x) / 4;
              const cy = (z.corners[0].y + z.corners[1].y + z.corners[2].y + z.corners[3].y) / 4;
              const text = zoneNom(z);
              const tw = ctx.measureText(text).width;
              const pad = fontSize * 0.4;
              ctx.fillStyle = "rgba(15,23,42,0.82)";
              ctx.fillRect(cx - tw / 2 - pad, cy - fontSize / 2 - pad, tw + 2 * pad, fontSize + 2 * pad);
              ctx.fillStyle = "#ffffff";
              ctx.textAlign = "center";
              ctx.textBaseline = "middle";
              ctx.fillText(text, cx, cy);
            }
          }
          next.push({
            photo,
            blob,
            canvas: clean,
            url: annotated.toDataURL("image/jpeg", 0.9),
          });
        } catch (err) {
          toast.error(`Photo « ${photo.name} » : ${String(err)}`);
        }
      }
      if (!aborted) setVues(next);
    })();
    return () => {
      aborted = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id, project.doc.zones]);

  // compat lecture : première photo (mono-photo v1, SVG de la face active...)
  const photoCanvas = vues[0]?.canvas ?? null;
  const photoBlob = vues[0]?.blob ?? null;
  const photoUrl = vues[0]?.url ?? null;

  const zones = project.doc.zones;

  const getVt = (z: Zone) => vtDims[z.id] ?? { widthMm: 0, heightMm: 0 };
  const setVt = (zoneId: string, field: "widthMm" | "heightMm", value: number) => {
    setVtDims((prev) => ({
      ...prev,
      [zoneId]: {
        widthMm: field === "widthMm" ? value : prev[zoneId]?.widthMm ?? 0,
        heightMm: field === "heightMm" ? value : prev[zoneId]?.heightMm ?? 0,
      },
    }));
  };

  /** Zones avec cotes VT substituées (fallback : cote provisoire, marquée) */
  const zonesWithVt = (): Zone[] =>
    zones.map((z) => {
      const v = vtDims[z.id];
      const confirmed = !!v && v.widthMm > 0 && v.heightMm > 0;
      return confirmed
        ? { ...z, widthMm: v.widthMm, heightMm: v.heightMm, vtConfirmed: true }
        : { ...z, vtConfirmed: false };
    });

  const handleSaveVt = async () => {
    setBusy(true);
    try {
      const next: ProjectStatut = statut === "terminee" ? "terminee" : "vt_recue";
      await updateProjectVt(project.id, vtDims, next);
      setStatut(next);
      toast.success("Cotes VT enregistrées");
    } catch (err) {
      toast.error(String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSvg = async () => {
    setBusy(true);
    try {
      // multi-faces v2 : UN SVG par face calibrée ayant des zones (cotes VT
      // substituées) → un plan de travail par face dans le même .ai
      const zonesVt = zonesWithVt();
      const faces: { svg: string; nom: string }[] = [];
      for (const p of project.doc.planes) {
        if (!p.H) continue;
        const planePhotoId = p.photoId ?? photosProjet[0].id;
        const vue = vues.find((v) => v.photo.id === planePhotoId);
        const svg = buildPremaquetteSvg(
          zonesVt,
          p,
          vue?.photo.name ?? project.doc.imageName ?? project.nom,
          vue?.canvas ?? photoCanvas,
          { vt: true, echelle: project.doc.echelle }
        );
        if (svg) faces.push({ svg, nom: p.name });
      }
      if (faces.length === 0) {
        toast.error("Impossible de générer la maquette");
        return;
      }
      const illustratorPath =
        localStorage.getItem(ILLUSTRATOR_PATH_KEY) ?? DEFAULT_ILLUSTRATOR_PATH;
      const baseNom = project.nom.replace(/[^a-zA-Z0-9]/g, "_");
      try {
        const facesParams: { svgPath: string; nom: string }[] = [];
        for (let i = 0; i < faces.length; i++) {
          const svgPath = await invoke<string>("save_temp_file", {
            fileName: `maquette_vt_${baseNom}_face_${i + 1}.svg`,
            content: faces[i].svg,
          });
          facesParams.push({ svgPath, nom: faces[i].nom });
        }
        // mono-face : script historique éprouvé ; multi : un plan par face
        if (facesParams.length === 1) {
          await invoke<string>("run_illustrator_script", {
            illustratorPath,
            scriptName: "premaquette_open.jsx",
            params: JSON.stringify({ svgPath: facesParams[0].svgPath }),
          });
        } else {
          await invoke<string>("run_illustrator_script", {
            illustratorPath,
            scriptName: "premaquette_multi_open.jsx",
            params: JSON.stringify({ faces: facesParams }),
          });
        }
        toast.success(
          faces.length > 1
            ? `Maquette VT ouverte dans Illustrator — ${faces.length} plans de travail (un par face)`
            : "Maquette VT ouverte dans Illustrator"
        );
      } catch (err) {
        toast.error(`${String(err)} — téléchargement à la place`);
        faces.forEach((f, i) => downloadSvg(f.svg, `maquette_vt_face_${i + 1}.svg`));
      }
      // génération SVG = projet terminé
      await updateProjectVt(project.id, vtDims, "terminee");
      setStatut("terminee");
    } finally {
      setBusy(false);
    }
  };

  // ---- Reprendre le projet dans Mesure photo ----
  // Recharge photo + calibration + zones dans l'outil de mesure (ajouter
  // des zones, ré-exporter une fiche...). Remplace la session en cours.
  const handleReprendre = async () => {
    if (!photoBlob) {
      toast.error("Photo non chargée — attends la fin du chargement");
      return;
    }
    const imageName = project.doc.imageName ?? project.nom;
    try {
      // v2 multi-faces : blobs de TOUTES les photos en session locale,
      // faces re-rattachées à leur photo (repli photo 1 pour les projets v1)
      await clearPhotoBlobs();
      for (const vue of vues) {
        await savePhotoBlob(vue.photo.id, vue.photo.name, vue.blob);
      }
      const premierPhotoId = photosProjet[0].id;
      const planes = project.doc.planes.map((p) => ({
        ...p,
        photoId: p.photoId ?? premierPhotoId,
      }));
      // compteur de zones : reprendre APRÈS la plus grande lettre existante
      // (sinon les prochaines zones recommenceraient à "Zone A")
      const letterIndex = (s: string) => {
        let v = 0;
        for (const c of s) {
          const d = c.charCodeAt(0) - 64; // A=1..Z=26
          if (d < 1 || d > 26) return -1;
          v = v * 26 + d;
        }
        return v - 1;
      };
      const maxIdx = project.doc.zones.reduce(
        (m, z) => Math.max(m, letterIndex(z.label.replace(/^Zone\s+/i, "").toUpperCase())),
        -1
      );
      useMeasureDoc.setState({
        photos: photosProjet.map(({ path: _path, ...meta }) => meta),
        planes,
        activePlaneId: project.doc.activePlaneId,
        zones: project.doc.zones,
        imageName,
        draftRefPts: [],
        draftZonePts: [],
        zoneCounter: maxIdx + 1,
      });
      clearDocHistory();
      // purge des images en cours dans Mesure photo (sinon la restauration
      // au montage serait sautée et les anciennes photos resteraient affichées)
      for (const img of Object.values(useMeasureImage.getState().images)) {
        URL.revokeObjectURL(img.url);
      }
      useMeasureImage.getState().clearImages();
      clearOffscreen();
      toast.success(
        `Projet "${project.nom}" rechargé dans Mesure photo (${project.doc.zones.length} zone(s) + calibration)`
      );
      navigate(ROUTES.MESURE);
    } catch (err) {
      toast.error(`Reprise impossible : ${String(err)}`);
    }
  };

  // ---- Recalage de la maquette .ai OUVERTE aux cotes VT ----
  // Les blocs générés portent des noms GD_ZONE_* qui survivent au .ai :
  // le script les retrouve et redimensionne cadres/verre (centre conservé)
  // SANS toucher au travail posé par le graphiste.
  const openRecaleDialog = () => {
    // pré-cochées : les vitrines uniquement (le reste est rarement recalé)
    setRecaleExcluded(new Set(zones.filter((z) => z.fill !== "vitrage").map((z) => z.id)));
    setShowRecaleDialog(true);
  };

  const toggleRecaleExcluded = (id: string) => {
    setRecaleExcluded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleRecale = async () => {
    const selected = zones.filter((z) => !recaleExcluded.has(z.id));
    if (selected.length === 0) {
      toast.error("Aucune zone sélectionnée");
      return;
    }
    // Le script de recalage raisonne au 1:10. Une maquette exportée à une autre
    // échelle serait recalée d'un facteur 10 — en silence. Tant que le script
    // n'est pas rendu paramétrable, on refuse plutôt que de détruire le
    // fichier du graphiste.
    const echelleProjet = project.doc.echelle ?? ECHELLE_PAR_DEFAUT;
    if (echelleProjet !== ECHELLE_PAR_DEFAUT) {
      toast.error(
        `Recalage impossible : cette maquette est au 1:${echelleProjet}, et le recalage ne sait travailler qu'au 1:${ECHELLE_PAR_DEFAUT}. ` +
          "Les cotes VT restent enregistrées — le report est à faire à la main.",
        { duration: 12000 }
      );
      return;
    }
    setShowRecaleDialog(false);
    setBusy(true);
    try {
      const zonesParams = selected.map((z) => {
        const v = vtDims[z.id];
        // base du ratio = la cote DESSINÉE dans la prémaquette (provisoire
        // arrondie au 5mm), cible = cote VT (axe sans cote VT : inchangé)
        const provW = roundTo5Mm(z.widthMm);
        const provH = roundTo5Mm(z.heightMm);
        const vtW = v && v.widthMm > 0 ? v.widthMm : null;
        const vtH = v && v.heightMm > 0 ? v.heightMm : null;
        const full = vtW !== null && vtH !== null;
        return {
          key: gdZoneName(z.label),
          label: z.label,
          provW,
          provH,
          vtW,
          vtH,
          dimsText: `${vtW ?? provW} × ${vtH ?? provH} mm${full ? " (VT)" : " (VT partielle)"}`,
        };
      });
      const illustratorPath =
        localStorage.getItem(ILLUSTRATOR_PATH_KEY) ?? DEFAULT_ILLUSTRATOR_PATH;
      await invoke<string>("run_illustrator_script", {
        illustratorPath,
        scriptName: "recale_vt.jsx",
        params: JSON.stringify({
          zones: zonesParams,
          projetKey: gdProjetKey(project.doc.imageName ?? project.nom),
        }),
      });
      // sauvegarde AUTOMATIQUE des cotes VT (deltas pour les stats de
      // précision) + le recalage clôt le projet
      try {
        await updateProjectVt(project.id, vtDims, "terminee");
        setStatut("terminee");
      } catch {
        // la sauvegarde ne doit pas masquer le succès du recalage
      }
      toast.success(
        "Recalage lancé — rapport dans Illustrator. Cotes VT enregistrées, projet terminé ✔",
        { duration: 7000 }
      );
    } catch (err) {
      toast.error(`Recalage : ${String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const handlePsd = async () => {
    if (vues.length === 0) {
      toast.error("Photos non chargées");
      return;
    }
    const selectedZones = zonesWithVt().filter((z) => !psdExcluded.has(z.id));
    if (selectedZones.length === 0) {
      toast.error("Aucune zone sélectionnée pour le PSD");
      return;
    }
    setShowPsdDialog(false);
    setBusy(true);
    try {
      // un PSD PAR PHOTO, avec les zones de toutes ses faces (règle Jordan)
      const photoshopPath = cheminPhotoshop();
      let faits = 0;
      for (let i = 0; i < vues.length; i++) {
        const vue = vues[i];
        const zonesPhoto = selectedZones.filter((z) => photoIdOfZone(z) === vue.photo.id);
        if (zonesPhoto.length === 0) continue;
        toast.info(`Génération du PSD ${vues.length > 1 ? `${i + 1}/${vues.length}` : ""}...`, {
          duration: 2500,
        });
        const psdBytes = await buildPhotomontagePsd(zonesPhoto, vue.canvas, {
          refletVitrine: refletVitrineActif(),
        });
        const suffix = vues.length > 1 ? `_${i + 1}` : "";
        const psdPath = await invoke<string>("save_temp_binary", {
          fileName: `photomontage_vt_${project.nom.replace(/[^a-zA-Z0-9]/g, "_")}${suffix}.psd`,
          contentBase64: toBase64(psdBytes),
        });
        try {
          await invoke("open_file_with", { appPath: photoshopPath, filePath: psdPath });
          faits++;
        } catch {
          toast.info(`PSD généré : ${psdPath} — ouvre-le depuis Photoshop (GraphiDesk ne l'a pas trouvé : indique son chemin dans la fenêtre « Générer le PSD »)`);
        }
      }
      if (faits > 0) toast.success(`${faits} PSD ouvert(s) dans Photoshop`);
    } catch (err) {
      toast.error(`PSD : ${String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <Button variant="outline" size="sm" onClick={onBack} className="gap-1.5">
          <ArrowLeft className="h-4 w-4" />
          Retour aux projets
        </Button>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={handleReprendre}
            disabled={!photoBlob}
            className="gap-1.5"
            title="Recharge photo + calibration + zones dans l'outil Mesure photo (remplace la session en cours) — pour ajouter des zones ou ré-exporter"
          >
            <PencilRuler className="h-4 w-4" />
            Reprendre dans Mesure photo
          </Button>
          <span
            className={`rounded-full px-3 py-1 text-xs font-medium ${STATUT_BADGE[statut].cls}`}
          >
            {STATUT_BADGE[statut].label}
          </span>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Photos (une par photo du projet, annotée avec ses zones) */}
        <Card className="p-3 space-y-3">
          <h3 className="font-medium dark:text-slate-200">{project.nom}</h3>
          {vues.length > 0 ? (
            vues.map((vue) => (
              <div key={vue.photo.id}>
                {vues.length > 1 && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 mb-1">
                    {vue.photo.name}
                    {" — faces : "}
                    {project.doc.planes
                      .filter((p) => (p.photoId ?? photosProjet[0].id) === vue.photo.id)
                      .map((p) => p.name)
                      .join(", ") || "—"}
                  </p>
                )}
                <img
                  src={vue.url}
                  alt={vue.photo.name}
                  className="w-full rounded border dark:border-slate-700"
                />
              </div>
            ))
          ) : (
            <div className="h-64 flex items-center justify-center text-gray-400">
              Chargement des photos...
            </div>
          )}
        </Card>

        {/* Tableau des cotes */}
        <Card className="p-4 space-y-3">
          <h3 className="font-medium dark:text-slate-200">Cotes réelles (visite technique)</h3>
          <div className="space-y-2">
            {zones.map((z) => {
              const v = getVt(z);
              // delta erreur mesure photo vs cote réelle
              const dW = v.widthMm > 0 ? v.widthMm - z.widthMm : 0;
              const dH = v.heightMm > 0 ? v.heightMm - z.heightMm : 0;
              const pW = z.widthMm > 0 ? (dW / z.widthMm) * 100 : 0;
              const pH = z.heightMm > 0 ? (dH / z.heightMm) * 100 : 0;
              // paliers MÉTIER en mm absolus (la tolérance de fab ne dépend
              // pas de la taille de la vitrine) : <10 vert, <50 ambre, sinon rouge
              const maxMm = Math.max(Math.abs(dW), Math.abs(dH));
              const deltaCls =
                maxMm < 10
                  ? "text-emerald-600 dark:text-emerald-400"
                  : maxMm < 50
                    ? "text-amber-600 dark:text-amber-400"
                    : "text-red-600 dark:text-red-400";
              const fmt = (d: number, p: number) =>
                `${d >= 0 ? "+" : ""}${Math.round(d)}mm (${p >= 0 ? "+" : ""}${p.toFixed(1)}%)`;
              return (
                <div
                  key={z.id}
                  className="grid grid-cols-[1fr_auto_auto] items-center gap-2 rounded border dark:border-slate-700 px-2.5 py-1.5"
                >
                  <div className="min-w-0">
                    <span className="text-sm font-medium dark:text-slate-200">{zoneNom(z)}</span>
                    <p className="text-[11px] text-gray-400 dark:text-slate-500 font-mono">
                      provisoire : ≈ {Math.round(z.widthMm)} × {Math.round(z.heightMm)} mm
                      {z.fill === "vitrage" ? " · vitrage" : ""}
                    </p>
                    {(Math.round(dW) !== 0 || Math.round(dH) !== 0) && (
                      <p className={`text-[11px] font-mono ${deltaCls}`}>
                        Δ L {fmt(dW, pW)} · H {fmt(dH, pH)}
                      </p>
                    )}
                  </div>
                  <Input
                    type="number"
                    min="1"
                    placeholder="L"
                    className="w-24 h-8 text-sm font-mono"
                    value={v.widthMm || ""}
                    onChange={(e) => setVt(z.id, "widthMm", parseFloat(e.target.value) || 0)}
                    title="Largeur réelle (mm)"
                  />
                  <Input
                    type="number"
                    min="1"
                    placeholder="H"
                    className="w-24 h-8 text-sm font-mono"
                    value={v.heightMm || ""}
                    onChange={(e) => setVt(z.id, "heightMm", parseFloat(e.target.value) || 0)}
                    title="Hauteur réelle (mm)"
                  />
                </div>
              );
            })}
          </div>

          <div className="space-y-2 pt-2 border-t dark:border-slate-700">
            <Button
              onClick={openRecaleDialog}
              disabled={busy}
              size="sm"
              className="w-full gap-1.5 bg-emerald-600 hover:bg-emerald-700"
              title="Redimensionne les vitrines de la maquette .ai OUVERTE dans Illustrator aux cotes VT — sans toucher à votre travail. Enregistre les cotes et termine le projet."
            >
              <Wand2 className="h-4 w-4" />
              Recaler la maquette ouverte (cotes VT)
            </Button>
            <p className="text-[11px] text-gray-400 dark:text-slate-500">
              💡 Enregistre aussi les cotes VT (stats d'écart) et passe le projet en « Terminé ».
              Zone non mesurée par le poseur : vide ses champs, elle restera provisoire.
            </p>
            <Button
              onClick={handleSvg}
              disabled={busy}
              variant="outline"
              size="sm"
              className="w-full gap-1.5 border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-400"
              title="Repart de zéro : nouvelle maquette propre aux cotes VT (si tu n'as pas encore travaillé sur la prémaquette)"
            >
              <FileDown className="h-4 w-4" />
              Générer une maquette VT vierge (Illustrator)
            </Button>
            <Button
              onClick={() => setShowPsdDialog(true)}
              disabled={busy}
              variant="outline"
              size="sm"
              className="w-full gap-1.5 border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-400"
            >
              <ImageIcon className="h-4 w-4" />
              Re-générer le PSD photomontage
            </Button>
            <Button
              onClick={handleSaveVt}
              disabled={busy}
              variant="ghost"
              size="sm"
              className="w-full gap-1.5 text-gray-500 dark:text-slate-400"
              title="Sauvegarde intermédiaire (saisie en plusieurs fois) — le recalage enregistre déjà tout seul"
            >
              <Save className="h-4 w-4" />
              Enregistrer les cotes sans générer
            </Button>
          </div>
        </Card>
      </div>

      {/* Sélection des zones à recaler dans la maquette Illustrator ouverte */}
      <Dialog open={showRecaleDialog} onOpenChange={setShowRecaleDialog}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 pr-8">
              <Wand2 className="h-5 w-5 text-emerald-500" />
              Zones à recaler aux cotes VT
            </DialogTitle>
          </DialogHeader>
          <p className="text-xs text-gray-500 dark:text-slate-400">
            Agit sur la maquette <strong>ouverte dans Illustrator</strong> (celle issue de la
            prémaquette de ce projet). Seuls les blocs générés par GraphiDesk sont
            redimensionnés, centre conservé — jamais vos éléments.
          </p>
          <div className="space-y-1 max-h-72 overflow-y-auto">
            {zones.map((z) => {
              const v = vtDims[z.id];
              const hasVt = !!v && (v.widthMm > 0 || v.heightMm > 0);
              return (
                <label
                  key={z.id}
                  className="flex items-center gap-3 rounded p-2 cursor-pointer hover:bg-gray-50 dark:hover:bg-slate-700/50"
                >
                  <input
                    type="checkbox"
                    checked={!recaleExcluded.has(z.id)}
                    onChange={() => toggleRecaleExcluded(z.id)}
                    className="h-4 w-4 rounded border-gray-300 dark:border-slate-600 text-emerald-600 focus:ring-emerald-500"
                  />
                  <span className="text-sm dark:text-slate-200">{zoneNom(z)}</span>
                  <span className="text-xs text-gray-500 dark:text-slate-400 font-mono ml-auto">
                    {roundTo5Mm(z.widthMm)} × {roundTo5Mm(z.heightMm)}
                    {hasVt && v
                      ? ` → ${v.widthMm > 0 ? v.widthMm : "?"} × ${v.heightMm > 0 ? v.heightMm : "?"}`
                      : " (pas de cote VT)"}
                  </span>
                </label>
              );
            })}
          </div>
          <p className="text-xs text-gray-400 dark:text-slate-500">
            ⚠ Les blocs dégroupés gardent leur nom et restent recalables ; un bloc renommé ou
            supprimé sera signalé « introuvable » dans le rapport Illustrator.
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowRecaleDialog(false)}>
              Annuler
            </Button>
            <Button onClick={handleRecale} className="bg-emerald-600 hover:bg-emerald-700">
              Recaler dans Illustrator
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Sélection des zones pour le PSD */}
      <Dialog open={showPsdDialog} onOpenChange={setShowPsdDialog}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 pr-8">
              <ImageIcon className="h-5 w-5 text-indigo-500" />
              Zones à inclure dans le PSD
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-1 max-h-72 overflow-y-auto">
            {zones.map((z) => {
              const v = vtDims[z.id];
              const dims =
                v && v.widthMm > 0
                  ? `${v.widthMm} × ${v.heightMm} mm`
                  : `≈ ${Math.round(z.widthMm)} × ${Math.round(z.heightMm)} mm`;
              return (
                <label
                  key={z.id}
                  className="flex items-center gap-3 rounded p-2 cursor-pointer hover:bg-gray-50 dark:hover:bg-slate-700/50"
                >
                  <input
                    type="checkbox"
                    checked={!psdExcluded.has(z.id)}
                    onChange={() => togglePsdExcluded(z.id)}
                    className="h-4 w-4 rounded border-gray-300 dark:border-slate-600 text-indigo-600 focus:ring-indigo-500"
                  />
                  <span className="text-sm dark:text-slate-200">{zoneNom(z)}</span>
                  <span className="text-xs text-gray-500 dark:text-slate-400 font-mono ml-auto">
                    {dims}
                  </span>
                </label>
              );
            })}
          </div>
          <p className="text-xs text-gray-400 dark:text-slate-500">
            Décoche par exemple le fond de devanture si tu ne veux que les vitrines.
          </p>
          <CheminPhotoshop />
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowPsdDialog(false)}>
              Annuler
            </Button>
            <Button onClick={handlePsd} className="bg-indigo-600 hover:bg-indigo-700">
              Générer le PSD
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
