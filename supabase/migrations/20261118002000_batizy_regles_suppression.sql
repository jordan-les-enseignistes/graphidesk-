-- BATizy : un graphiste peut supprimer SES règles (l'admin, toutes)
drop policy if exists batizy_regles_suppression on public.batizy_regles;
create policy batizy_regles_suppression on public.batizy_regles for delete using (auteur = auth.uid() or public.batizy_est_admin());
