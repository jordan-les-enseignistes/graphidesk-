-- DossIzy : consignes communes à toute l'équipe (Jordan, 11/12/2026 : « rien dans mon profil, des règles communes à tous »).
-- Les fichiers de consignes de l'IA (méthode, recettes de FAB, scripts) vivent ici ; GraphiDesk en garde une copie à jour sur
-- chaque poste. Lecture : tout compte connecté. Écriture : l'administrateur seulement (batizy_est_admin = Jordan).
-- Les règles APPRISES par l'IA passent par batizy_regles (statut « proposee », origine « DossIzy | <fichier> | <dossier> ») :
-- elles ne bloquent jamais le dossier du graphiste ; Jordan les valide, et la validation les ajoute au fichier visé.

create table if not exists public.dossizy_consignes (
  chemin text primary key check (chemin ~ '^[A-Za-z0-9_./-]+$' and chemin !~ '\.\.'),
  contenu text not null,
  maj_le timestamptz not null default now(),
  maj_par uuid references auth.users(id) on delete set null default auth.uid()
);

alter table public.dossizy_consignes enable row level security;

drop policy if exists dossizy_consignes_lecture on public.dossizy_consignes;
create policy dossizy_consignes_lecture on public.dossizy_consignes for select to authenticated using (true);
drop policy if exists dossizy_consignes_ecriture on public.dossizy_consignes;
create policy dossizy_consignes_ecriture on public.dossizy_consignes for all to authenticated
  using (public.batizy_est_admin()) with check (public.batizy_est_admin());

-- Validation d'une règle proposée par l'IA : ajoutée à la fin du fichier visé (section « Règles apprises »), en une seule opération.
create or replace function public.dossizy_valider_regle(p_id uuid, p_chemin text, p_texte text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_contenu text;
  v_titre constant text := E'\n\n## Règles apprises (validées par Jordan)\n';
begin
  if not public.batizy_est_admin() then raise exception 'Réservé à l''administrateur'; end if;
  if coalesce(trim(p_texte), '') = '' then raise exception 'Texte de règle vide'; end if;
  select contenu into v_contenu from public.dossizy_consignes where chemin = p_chemin for update;
  if v_contenu is null then raise exception 'Fichier de consignes introuvable : %', p_chemin; end if;
  if position(trim(v_titre) in v_contenu) = 0 then v_contenu := rtrim(v_contenu, E'\n') || v_titre; end if;
  v_contenu := rtrim(v_contenu, E'\n') || E'\n- ' || trim(p_texte) || ' (' || to_char(now() at time zone 'Europe/Paris', 'DD/MM/YYYY') || E')\n';
  update public.dossizy_consignes set contenu = v_contenu, maj_le = now(), maj_par = auth.uid() where chemin = p_chemin;
  update public.batizy_regles set statut = 'validee', texte = trim(p_texte), validee_le = now() where id = p_id;
end $$;
revoke all on function public.dossizy_valider_regle(uuid, text, text) from public;
grant execute on function public.dossizy_valider_regle(uuid, text, text) to authenticated;
