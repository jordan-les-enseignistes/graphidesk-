import { useState, useEffect } from "react";
import { useAlphaAdmin } from "@/lib/alpha";
import { NavLink, useLocation } from "react-router-dom";
import { useEffectiveRole } from "@/hooks/useEffectiveRole";
import { useCurrentUserPermissions } from "@/hooks/useRoles";
import { useMajKit } from "@/hooks/useMajKit";
import { useFeedbacksPendingCount } from "@/hooks/useFeedbacks";
import { useVerifizyNotifs } from "@/hooks/useVerifizyNotifs";
import { cn } from "@/lib/utils";
import { ROUTES, APP_CONFIG } from "@/lib/constants";
import { useAppVersion } from "@/hooks/useAppUpdate";
import { Tooltip } from "@/components/ui/tooltip";
import {
  Box,
  LayoutDashboard,
  FolderOpen,
  Folders,
  Archive,
  Building2,
  ClipboardList,
  BarChart3,
  Users,
  Settings,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Clock,
  Palmtree,
  Globe,
  BookOpen,
  UsersRound,
  Palette,
  MessageSquarePlus,
  Contact,
  Wrench,
  Calculator,
  Ruler,
  PencilRuler,
  Library,
  HardDriveDownload,
  Table2,
  ShieldCheck,
  FileCheck2,
} from "lucide-react";

interface NavItem {
  label: string;
  icon: React.ElementType;
  path: string;
  /** @deprecated utiliser `permission` à la place. Conservé pour rétro-compat. */
  adminOnly?: boolean;
  /** DossIzy : visible UNIQUEMENT pour le rôle administrateur hors « Voir comme » (lib/alpha), jamais par un droit RBAC */
  dossizy?: boolean;
  /** Clé de permission requise pour voir cet item (système RBAC). */
  permission?: string;
  badge?: number;
  /** petite étiquette texte à droite du libellé (ex. « Bêta ») */
  etiquette?: string;
}

interface NavGroup {
  label: string;
  items: NavItem[];
  defaultOpen?: boolean;
}

// Tableau de bord (seul, hors groupes)
const dashboardItem: NavItem = {
  label: "Tableau de bord",
  icon: LayoutDashboard,
  path: ROUTES.DASHBOARD,
  permission: "access:dashboard",
};

// Groupes de navigation
// Chaque item peut être conditionné par une `permission`. Si non spécifiée, l'item est
// visible par tous les utilisateurs authentifiés.
const navGroups: NavGroup[] = [
  {
    label: "Gestion de projet",
    defaultOpen: true,
    items: [
      { label: "Mes Dossiers", icon: FolderOpen, path: ROUTES.MES_DOSSIERS, permission: "access:mes_dossiers" },
      { label: "Tous les Dossiers", icon: Folders, path: ROUTES.TOUS_LES_DOSSIERS, permission: "access:dossiers_all" },
      { label: "Archives", icon: Archive, path: ROUTES.ARCHIVES, permission: "access:archives" },
      { label: "Franchises", icon: Building2, path: ROUTES.FRANCHISES, permission: "access:franchises" },
      { label: "Projets Internes", icon: ClipboardList, path: ROUTES.PROJETS_INTERNES, permission: "access:projets_internes" },
      { label: "Statistiques", icon: BarChart3, path: ROUTES.STATISTIQUES, permission: "access:statistiques" },
      { label: "Suivi VT", icon: Table2, path: ROUTES.SUIVI_VT, permission: "access:suivi_vt" },
    ],
  },
  {
    // Outils qui travaillent sur le dossier à la place du graphiste (FabRik, vérification de FAB, BAT automatique)
    label: "Automatisation",
    defaultOpen: true,
    items: [
      { label: "FabRik", icon: Wrench, path: ROUTES.FABRIK, permission: "access:fabrik" },
      { label: "VérifIzy", icon: ShieldCheck, path: ROUTES.VERIF_FAB, permission: "access:verif_fab" },
      // Réservé au rôle administrateur (lib/alpha) tant que Jordan ne l'ouvre pas aux graphistes
      { label: "DossIzy", icon: FileCheck2, path: ROUTES.BATIZY, dossizy: true, etiquette: "Alpha" },
    ],
  },
  {
    label: "Mes outils",
    defaultOpen: true,
    items: [
      // --- HEURES SUPPLÉMENTAIRES : MASQUÉ DEPUIS v1.1.12 ---
      // Le suivi des heures est désormais géré via Tiimizy (https://tiimizy.fr).
      // L'onglet est caché côté UI mais tout le code HS est conservé (page, hooks, composants, routes)
      // au cas où il faudrait le réactiver. Pour restaurer, décommenter la ligne ci-dessous :
      // { label: "Heures supplémentaires", icon: Clock, path: ROUTES.HEURES_SUPPLEMENTAIRES },
      // --- PLANNING VACANCES : MASQUÉ DEPUIS v1.1.12 ---
      // Désormais géré via Tiimizy. Pour restaurer, décommenter la ligne ci-dessous :
      // { label: "Planning vacances", icon: Palmtree, path: ROUTES.PLANNING_VACANCES },
      { label: "Sites internet", icon: Globe, path: ROUTES.SITES_INTERNET, permission: "access:sites_internet" },
      { label: "Process", icon: BookOpen, path: ROUTES.PROCESS, permission: "access:process" },
      { label: "Réunions", icon: UsersRound, path: ROUTES.REUNIONS, permission: "access:reunions" },
      { label: "Nuancier", icon: Palette, path: ROUTES.RAL_CONVERTER, permission: "access:nuancier" },
      { label: "Calculatrice", icon: Calculator, path: ROUTES.CALCULATRICE, permission: "access:calculatrice" },
      { label: "Mesure photo", icon: Ruler, path: ROUTES.MESURE, permission: "access:mesure" },
      { label: "Maquette suite VT", icon: PencilRuler, path: ROUTES.MAQUETTE_VT, permission: "access:maquette_vt" },
      { label: "Simulation 3D", icon: Box, path: ROUTES.SIMULATION_3D, permission: "access:simulation3d" },
      { label: "Bibliothèque", icon: Library, path: ROUTES.BIBLIOTHEQUE, permission: "access:bibliotheque" },
      { label: "Kit du graphiste", icon: HardDriveDownload, path: ROUTES.RESSOURCES, permission: "access:ressources" },
      // --- ANNUAIRE : MASQUÉ DEPUIS v1.1.12 ---
      // Désormais géré via Tiimizy. Pour restaurer, décommenter la ligne ci-dessous :
      // { label: "Annuaire", icon: Contact, path: ROUTES.ANNUAIRE },
      { label: "Feedbacks", icon: MessageSquarePlus, path: ROUTES.FEEDBACKS, permission: "access:feedbacks" },
    ],
  },
];

// Items admin (groupe affiché si l'user a au moins une de ces permissions)
const adminGroup: NavGroup = {
  label: "Administration",
  defaultOpen: true,
  items: [
    { label: "Utilisateurs", icon: Users, path: ROUTES.UTILISATEURS, permission: "access:utilisateurs" },
    { label: "Paramètres", icon: Settings, path: ROUTES.PARAMETRES, permission: "access:parametres" },
  ],
};

export function Sidebar() {
  const location = useLocation();
  const { isAdmin } = useEffectiveRole();
  const appVersion = useAppVersion();
  const { data: permissions } = useCurrentUserPermissions();
  const dossizyVisible = useAlphaAdmin();

  // Fonction synchrone pour décider si un item est visible
  // Pattern super-admin : si isAdmin (et pas en mode "Voir comme"), tout est visible.
  // Sinon on applique le système granulaire de permissions.
  const canSeeItem = (item: NavItem): boolean => {
    if (item.dossizy) return dossizyVisible;
    if (!item.permission && !item.adminOnly) return true;
    if (isAdmin) return true; // super-admin
    if (item.adminOnly && !item.permission) return false; // pas admin et legacy adminOnly
    if (item.permission) {
      if (permissions) return permissions.has(item.permission);
      return false;
    }
    return false;
  };

  // Récupérer le nombre de feedbacks en attente (admin only)
  const { data: pendingFeedbacksCount } = useFeedbacksPendingCount();
  const majKit = useMajKit();
  // VérifIzy : vérifications prêtes + règles proposées à valider (admin)
  const { data: notifsVerifizy } = useVerifizyNotifs(permissions ? permissions.has("manage:users") : isAdmin);

  // Récupérer l'état depuis localStorage
  const [collapsed, setCollapsed] = useState(() => {
    const saved = localStorage.getItem("sidebar-collapsed");
    return saved === "true";
  });

  // État d'ouverture des groupes
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(() => {
    const saved = localStorage.getItem("sidebar-open-groups");
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch {
        return {};
      }
    }
    // Par défaut, tous les groupes ouverts
    return {
      "Gestion de projet": true,
      "Automatisation": true,
      "Mes outils": true,
      "Administration": true,
    };
  });

  // Sauvegarder l'état dans localStorage
  useEffect(() => {
    localStorage.setItem("sidebar-collapsed", String(collapsed));
  }, [collapsed]);

  useEffect(() => {
    localStorage.setItem("sidebar-open-groups", JSON.stringify(openGroups));
  }, [openGroups]);

  const toggleGroup = (groupLabel: string) => {
    setOpenGroups((prev) => ({
      ...prev,
      [groupLabel]: !prev[groupLabel],
    }));
  };

  const NavItemComponent = ({ item }: { item: NavItem }) => {
    const Icon = item.icon;
    const isActive = location.pathname === item.path;
    const showBadge = item.badge && item.badge > 0;

    const linkContent = (
      <NavLink
        to={item.path}
        className={cn(
          "flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors relative",
          isActive
            ? "bg-[#2470B8] text-white"
            : "text-slate-300 hover:bg-slate-700 hover:text-white"
        )}
      >
        <div className="relative">
          <Icon className="h-5 w-5 flex-shrink-0" />
          {showBadge && collapsed && (
            <span className="absolute -top-1.5 -right-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-sky-500 text-[10px] font-bold text-white">
              {item.badge! > 9 ? "9+" : item.badge}
            </span>
          )}
        </div>
        {!collapsed && (
          <>
            <span className="truncate flex-1">{item.label}</span>
            {item.etiquette && (
              <span className="rounded-md border border-teal-400/50 bg-teal-400/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-teal-300">
                {item.etiquette}
              </span>
            )}
            {showBadge && (
              <span className="flex h-5 min-w-[20px] items-center justify-center rounded-full bg-sky-500 px-1.5 text-xs font-bold text-white">
                {item.badge! > 99 ? "99+" : item.badge}
              </span>
            )}
          </>
        )}
      </NavLink>
    );

    if (collapsed) {
      return (
        <Tooltip content={showBadge ? `${item.label} (${item.badge})` : item.label} side="right">
          {linkContent}
        </Tooltip>
      );
    }

    return linkContent;
  };

  const NavGroupComponent = ({ group }: { group: NavGroup }) => {
    const filteredItems = group.items.filter(canSeeItem);

    if (filteredItems.length === 0) return null;

    const isOpen = openGroups[group.label] ?? group.defaultOpen ?? true;

    // Injecter le badge sur l'item Feedbacks pour les users qui peuvent répondre aux feedbacks
    const canRespondToFeedbacks = permissions
      ? permissions.has("manage:feedbacks_respond")
      : isAdmin; // fallback rétrocompat
    const itemsWithBadges = filteredItems.map((item) => {
      if (item.path === ROUTES.FEEDBACKS && canRespondToFeedbacks && pendingFeedbacksCount) {
        return { ...item, badge: pendingFeedbacksCount };
      }
      // Une ressource de l'atelier a changé : le graphiste doit la réinstaller.
      if (item.path === ROUTES.RESSOURCES && majKit.nombre) {
        return { ...item, badge: majKit.nombre };
      }
      if (item.path === ROUTES.VERIF_FAB && notifsVerifizy?.total) {
        return { ...item, badge: notifsVerifizy.total };
      }
      return item;
    });

    // En mode collapsed, afficher juste les icônes sans groupes
    if (collapsed) {
      return (
        <>
          {itemsWithBadges.map((item) => (
            <NavItemComponent key={item.path} item={item} />
          ))}
        </>
      );
    }

    return (
      <div className="space-y-1">
        <button
          onClick={() => toggleGroup(group.label)}
          className="flex w-full items-center justify-between px-3 py-2 text-xs font-semibold uppercase tracking-wider text-slate-400 hover:text-slate-300 transition-colors"
        >
          <span>{group.label}</span>
          <ChevronDown
            className={cn(
              "h-4 w-4 transition-transform",
              !isOpen && "-rotate-90"
            )}
          />
        </button>
        {isOpen && (
          <div className="space-y-1">
            {itemsWithBadges.map((item) => (
              <NavItemComponent key={item.path} item={item} />
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <aside
      className={cn(
        "flex flex-col bg-slate-800 dark:bg-slate-900 text-white transition-all duration-300",
        collapsed ? "w-16" : "w-64"
      )}
    >
      {/* Header */}
      <div className="flex h-16 items-center justify-between border-b border-slate-700 dark:border-slate-800 px-4">
        {!collapsed && (
          <div className="flex items-center gap-2">
            <img src="/icon.svg" alt="GraphiDesk" className="h-8 w-8" />
            <span className="font-semibold">{APP_CONFIG.name}</span>
          </div>
        )}
        {collapsed && (
          <img src="/icon.svg" alt="GraphiDesk" className="mx-auto h-8 w-8 rounded-lg" />
        )}
      </div>

      {/* Navigation */}
      <nav className="flex-1 space-y-1 overflow-y-auto p-3">
        {/* Tableau de bord (seul) */}
        <NavItemComponent item={dashboardItem} />

        {/* Séparateur */}
        <div className="my-3 border-t border-slate-700 dark:border-slate-800" />

        {/* Groupes de navigation */}
        {navGroups.map((group) => (
          <NavGroupComponent key={group.label} group={group} />
        ))}

        {/* Groupe Administration (visible si au moins un item l'est) */}
        {adminGroup.items.some(canSeeItem) && (
          <>
            <div className="my-3 border-t border-slate-700 dark:border-slate-800" />
            <NavGroupComponent group={adminGroup} />
          </>
        )}
      </nav>

      {/* Footer */}
      <div className="border-t border-slate-700 dark:border-slate-800 p-3">
        <button
          onClick={() => setCollapsed(!collapsed)}
          className="flex w-full items-center justify-center rounded-lg p-2 text-slate-400 hover:bg-slate-700 hover:text-white transition-colors"
        >
          {collapsed ? (
            <ChevronRight className="h-5 w-5" />
          ) : (
            <>
              <ChevronLeft className="h-5 w-5" />
              <span className="ml-2 text-sm">Réduire</span>
            </>
          )}
        </button>

        {!collapsed && (
          <div className="mt-2 text-center text-xs text-slate-500">
            v{appVersion}
          </div>
        )}
      </div>
    </aside>
  );
}
