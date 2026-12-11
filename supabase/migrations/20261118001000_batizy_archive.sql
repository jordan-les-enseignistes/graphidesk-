-- BATizy : archiver un BAT (tous ses versions restent en base, simplement masquées de l'accueil)
alter table public.batizy_bat add column if not exists archive boolean not null default false;
