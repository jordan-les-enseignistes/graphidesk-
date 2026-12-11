-- BATizy (bêta, 18/11/2026) : BAT automatiques. Uniquement des AJOUTS (aucune table existante modifiée).
--   batizy_bat     : une ligne par VERSION de BAT d'un dossier (V1, V2…), avec le plan produit par l'IA et la demande du client
--   batizy_usage   : chaque appel à l'API (clé dédiée ANTHROPIC_API_KEY_BATIZY), pour les statistiques de coût
--   batizy_regles  : règles générales / par franchise / personnelles ; proposées puis validées par l'admin

create table if not exists public.batizy_bat (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  dossier_chemin text not null,
  dossier_nom text not null,
  reference text,
  franchise text,
  version int not null default 1,
  -- en_preparation → genere → valide_tel_quel | valide_modifie | modifs_demandees
  etat text not null default 'en_preparation',
  demande_client text,
  notes_fp text,
  questions jsonb,
  reponses jsonb,
  plan jsonb,
  fichier text,
  relances int not null default 0,
  duree_generation_s int,
  conversation jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (dossier_chemin, version)
);
create index if not exists batizy_bat_user_idx on public.batizy_bat (user_id, updated_at desc);

create table if not exists public.batizy_usage (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  bat_id uuid references public.batizy_bat(id) on delete set null,
  action text not null,
  modele text not null,
  input_tokens int not null default 0,
  output_tokens int not null default 0,
  cache_read_tokens int not null default 0,
  cache_write_tokens int not null default 0,
  cout_usd numeric(10,5) not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists batizy_usage_date_idx on public.batizy_usage (created_at desc);

create table if not exists public.batizy_regles (
  id uuid primary key default gen_random_uuid(),
  -- generale | franchise | perso
  niveau text not null check (niveau in ('generale', 'franchise', 'perso')),
  franchise text,
  auteur uuid references auth.users(id) on delete set null default auth.uid(),
  texte text not null,
  origine text,
  -- proposee | validee | refusee
  statut text not null default 'proposee' check (statut in ('proposee', 'validee', 'refusee')),
  -- règle perso que son auteur propose aux autres graphistes
  partagee boolean not null default false,
  created_at timestamptz not null default now(),
  validee_le timestamptz
);

alter table public.batizy_bat enable row level security;
alter table public.batizy_usage enable row level security;
alter table public.batizy_regles enable row level security;

-- admin = même règle que VérifIzy : permission RBAC « manage:users » (ou ancien rôle « admin »)
create or replace function public.batizy_est_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select public.user_has_permission('manage:users')
      or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin')
$$;
grant execute on function public.batizy_est_admin() to authenticated;

drop policy if exists batizy_bat_lecture on public.batizy_bat;
create policy batizy_bat_lecture on public.batizy_bat for select using (user_id = auth.uid() or public.batizy_est_admin());
drop policy if exists batizy_bat_ecriture on public.batizy_bat;
create policy batizy_bat_ecriture on public.batizy_bat for all using (user_id = auth.uid() or public.batizy_est_admin())
  with check (user_id = auth.uid() or public.batizy_est_admin());

drop policy if exists batizy_usage_lecture on public.batizy_usage;
create policy batizy_usage_lecture on public.batizy_usage for select using (user_id = auth.uid() or public.batizy_est_admin());
-- écriture : seulement la fonction serveur (clé service)

drop policy if exists batizy_regles_lecture on public.batizy_regles;
create policy batizy_regles_lecture on public.batizy_regles for select using (
  statut = 'validee' and niveau <> 'perso' or auteur = auth.uid() or (niveau = 'perso' and partagee) or public.batizy_est_admin()
);
drop policy if exists batizy_regles_creation on public.batizy_regles;
create policy batizy_regles_creation on public.batizy_regles for insert with check (auteur = auth.uid());
drop policy if exists batizy_regles_maj on public.batizy_regles;
create policy batizy_regles_maj on public.batizy_regles for update using (auteur = auth.uid() or public.batizy_est_admin());

-- Règles de départ (« bible » tirée des tests 1 à 9, validées par Jordan le 18/11/2026)
insert into public.batizy_regles (niveau, franchise, texte, origine, statut, validee_le, auteur) values
 ('generale', null, 'Une enseigne = un numéro = une ligne de légende (logo + lettres + ligne ensemble). Sous-ligne seulement si le matériau change, sous le même numéro.', 'GDS Sarzeau', 'validee', now(), null),
 ('generale', null, 'Le BAT suit la MAQUETTE ; les écarts avec le devis ou les notes FP sont posés en question AVANT la génération, jamais écrits dans le BAT.', 'GDS Sarzeau', 'validee', now(), null),
 ('generale', null, 'Une page par zone : avant travaux, après travaux, sans déformation (maquette numérotée).', 'Destia / GDS', 'validee', now(), null),
 ('generale', null, 'Dossier avant visite technique : case « Dimensions provisoires » cochée en page 1, « (dimension provisoire) » dans les légendes et « Toutes les dimensions sont provisoires en attente de la visite technique » sous les légendes.', 'Meilleurtaux Vichy', 'validee', now(), null),
 ('generale', null, 'Ce qui est écrit dans les notes FreshProcess a été validé avec le client : la note l''emporte. Une note qui cite un autre dossier désigne une référence technique, pas une décision.', 'Meilleurtaux Vichy', 'validee', now(), null),
 ('generale', null, 'Texte ou logo blanc sur vitrine = « Adhésif - Teinté masse blanc - Mat - Découpe à la forme ». Adhésifs de vitrine posés en EXTÉRIEUR par défaut.', 'Meilleurtaux Vichy', 'validee', now(), null),
 ('generale', null, 'Kit horaires / kit porte : toujours demander au client de vérifier les infos (horaires, téléphone, mail, QR) ou de nous les communiquer, et ajouter un zoom du kit sur la page sans déformation.', 'GDS / Meilleurtaux', 'validee', now(), null),
 ('generale', null, 'Une page « Zoom » par fiche technique (drapeau, enseigne), la fiche au plus grand ; le plus petit texte de la fiche doit rester ≥ 6,5 pt.', 'Meilleurtaux Vichy', 'validee', now(), null),
 ('generale', null, 'Jamais d''adresse sur le BAT. La dépose peut être indiquée si elle est au devis, sans jamais garantir l''état de la façade (la page 1 le couvre). Référence = numéro de commande CO, jamais le PR du devis.', 'Beauvais / TBES', 'validee', now(), null),
 ('generale', null, 'Enseigne lumineuse : garder « Merci de bien prévoir une arrivée électrique… » ; si le devis dit « interpompier à fournir », l''ajouter.', 'Beauvais / Vichy', 'validee', now(), null),
 ('generale', null, 'La page « Projection projet client » de la VT n''est jamais une source pour les légendes : la VT sert à savoir si elle est remplie (cotes, photos).', 'Beauvais', 'validee', now(), null),
 ('franchise', 'Centre Services', 'Horaires sur le QR code, jamais imprimés. Panneaux et caissons en RAL 7016.', 'Beauvais', 'validee', now(), null),
 ('franchise', 'Générale des Services', 'Réseau franchisé : page « Kit horaire » avec la note de vérification pour le franchisé.', 'GDS Sarzeau', 'validee', now(), null)
on conflict do nothing;
