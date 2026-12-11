import { useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { Sidebar } from "./Sidebar";
import { Header } from "./Header";
import { UnauthorizedDialog } from "@/components/shared/UnauthorizedDialog";
import { ROUTES } from "@/lib/constants";
import VerifFab from "@/pages/VerifFab";
import BatizyAtelier from "@/pages/BatizyAtelier";
import { useEntretienCacheVerifizy } from "@/hooks/useEntretienCacheVerifizy";
import { useAlphaAdmin } from "@/lib/alpha";
import { useVerifizyDirect } from "@/lib/verifizyDirect";

export function MainLayout() {
  const { pathname } = useLocation();
  const alphaAdmin = useAlphaAdmin();
  useEntretienCacheVerifizy();
  const surVerifizy = pathname === ROUTES.VERIF_FAB;
  // VérifIzy reste monté une fois ouvert : une analyse continue pendant qu'on va ailleurs
  const [verifizyOuvert, setVerifizyOuvert] = useState(surVerifizy);
  // Bêta : DossIzy peut lancer une vérification sans ouvrir l'onglet → VérifIzy est monté (caché) à sa demande
  const verifizyDemande = useVerifizyDirect((s) => s.monter);
  if ((surVerifizy || (alphaAdmin && verifizyDemande)) && !verifizyOuvert) setVerifizyOuvert(true);
  // BATizy aussi : une lecture, un plan ou une mise en page continue pendant qu'on va ailleurs
  const surBatizy = alphaAdmin && pathname === ROUTES.BATIZY;
  const [batizyOuvert, setBatizyOuvert] = useState(surBatizy);
  if (surBatizy && !batizyOuvert) setBatizyOuvert(true);

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-gray-50 dark:bg-slate-900">
      {/* Sidebar */}
      <Sidebar />

      {/* Main content area */}
      <div className="flex flex-1 flex-col overflow-hidden">
        {/* Header */}
        <Header />

        {/* Page content */}
        <main className="flex-1 overflow-auto p-6 dark:bg-slate-900">
          {!surVerifizy && !surBatizy && <Outlet />}
          {verifizyOuvert && (
            <div className={surVerifizy ? "contents" : "hidden"}>
              <VerifFab actif={surVerifizy} />
            </div>
          )}
          {alphaAdmin && batizyOuvert && (
            <div className={surBatizy ? "contents" : "hidden"}>
              <BatizyAtelier actif={surBatizy} />
            </div>
          )}
        </main>
      </div>

      {/* Modale d'action non autorisée (globale) */}
      <UnauthorizedDialog />
    </div>
  );
}
