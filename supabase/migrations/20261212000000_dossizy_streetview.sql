-- DossIzy : Street View par le serveur (Jordan, 12/12/2026). La clé Google ne vit QUE dans les secrets des fonctions
-- (GOOGLE_MAPS_KEY) ; la fonction dossizy-streetview relaie les seuls appels Street View utiles pour les comptes connectés,
-- et tient ici le compteur COMMUN à toute l'équipe (arrêt avant de sortir du gratuit : 95 000 tuiles / mois).
-- Aucun accès direct pour les comptes : seule la fonction (clé de service) lit et écrit.

create table if not exists public.dossizy_streetview_usage (
  mois text primary key check (mois ~ '^\d{4}-\d{2}$'),
  tuiles integer not null default 0,
  metadonnees integer not null default 0,
  maj timestamptz not null default now()
);
alter table public.dossizy_streetview_usage enable row level security;

-- Réserve n tuiles si le plafond du mois le permet (atomique : deux postes en même temps ne peuvent pas le dépasser)
create or replace function public.dossizy_sv_reserver(p_mois text, p_tuiles integer, p_plafond integer)
returns json language plpgsql security definer set search_path = public as $$
declare v integer;
begin
  insert into public.dossizy_streetview_usage (mois) values (p_mois) on conflict (mois) do nothing;
  update public.dossizy_streetview_usage set tuiles = tuiles + p_tuiles, maj = now()
    where mois = p_mois and tuiles + p_tuiles <= p_plafond returning tuiles into v;
  if v is null then
    return json_build_object('ok', false, 'tuiles', (select tuiles from public.dossizy_streetview_usage where mois = p_mois));
  end if;
  return json_build_object('ok', true, 'tuiles', v);
end $$;

create or replace function public.dossizy_sv_compter_meta(p_mois text)
returns void language sql security definer set search_path = public as $$
  insert into public.dossizy_streetview_usage (mois, metadonnees) values (p_mois, 1)
  on conflict (mois) do update set metadonnees = public.dossizy_streetview_usage.metadonnees + 1, maj = now();
$$;

revoke all on function public.dossizy_sv_reserver(text, integer, integer) from public, anon, authenticated;
revoke all on function public.dossizy_sv_compter_meta(text) from public, anon, authenticated;
grant execute on function public.dossizy_sv_reserver(text, integer, integer) to service_role;
grant execute on function public.dossizy_sv_compter_meta(text) to service_role;
