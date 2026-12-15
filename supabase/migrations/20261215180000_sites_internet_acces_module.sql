-- Sites internet : seuls les comptes qui ont le module « Sites internet » (permission access:sites_internet) lisent, ajoutent
-- et modifient les fiches (Jordan, 15/12/2026). Avant : tout compte connecté (11) pouvait lire les 14 mots de passe par l'API.
-- La suppression reste réservée à l'administrateur (règle existante inchangée).
DROP POLICY IF EXISTS "Authenticated users can view sites" ON public.sites_internet;
DROP POLICY IF EXISTS "Authenticated users can create sites" ON public.sites_internet;
DROP POLICY IF EXISTS "Authenticated users can update sites" ON public.sites_internet;

CREATE POLICY "Module Sites internet : lecture" ON public.sites_internet
  FOR SELECT TO authenticated USING (public.user_has_permission('access:sites_internet'));
CREATE POLICY "Module Sites internet : ajout" ON public.sites_internet
  FOR INSERT TO authenticated WITH CHECK (public.user_has_permission('access:sites_internet'));
CREATE POLICY "Module Sites internet : modification" ON public.sites_internet
  FOR UPDATE TO authenticated USING (public.user_has_permission('access:sites_internet'))
  WITH CHECK (public.user_has_permission('access:sites_internet'));
