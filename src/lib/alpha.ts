/**
 * DossIzy dans la version publiée (Jordan, 12/12/2026) : l'outil part avec GraphiDesk mais n'est visible que pour
 *  - le rôle administrateur (profil `role = 'admin'`, aujourd'hui Jordan seul),
 *  - un rôle dont la case « Module DossIzy » (`access:batizy`) a été cochée par Jordan dans Paramètres → Gestion des rôles.
 * Aucun rôle ne l'a au départ : un graphiste n'en voit RIEN (ni menu, ni page, ni liaison avec VérifIzy / Mes Dossiers, ni
 * commande DossIzy lancée). La case doit être réellement enregistrée sur le rôle : ni les droits de secours d'un graphiste,
 * ni le mode « Voir comme » (qui accorde tous les accès) ne l'ouvrent ; en « Voir comme », DossIzy est donc toujours caché.
 *
 * Toute la porte passe par `useAlphaAdmin`. `ALPHA` ne sert plus qu'à la copie de test « GraphiDesk Bêta » (VITE_BETA=1).
 */
import { useAuthStore } from "@/stores/authStore";
import { useViewAsStore } from "@/stores/viewAsStore";
import { useCurrentUserPermissions } from "@/hooks/useRoles";

/** Copie de test « GraphiDesk Bêta » (tools/beta/construire-beta.ps1) : pas de mise à jour automatique, étiquette « Alpha » */
export const ALPHA = import.meta.env.VITE_BETA === "1";

/** DossIzy visible : rôle administrateur, ou case « Module DossIzy » cochée sur le rôle ; jamais en « Voir comme » */
export function useAlphaAdmin(): boolean {
  const role = useAuthStore((s) => s.profile?.role);
  const { isViewingAs } = useViewAsStore();
  const { data: permissions } = useCurrentUserPermissions();
  if (isViewingAs) return false;
  return role === "admin" || !!permissions?.has("access:batizy");
}
