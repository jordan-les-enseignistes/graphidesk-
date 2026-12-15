-- Sites internet, étape 2 (Jordan, 15/12/2026) : les mots de passe passent dans le coffre chiffré de Supabase (Vault).
-- Cette migration n'AJOUTE que des éléments : la version publiée de GraphiDesk (qui lit encore la colonne en clair) continue de
-- fonctionner. Pendant la transition, la colonne en clair reste la porte d'entrée : un déclencheur, SEUL maître du lien vers le
-- coffre, recopie chaque mot de passe saisi (ancienne ou nouvelle version) dans le coffre, et l'efface du coffre s'il est vidé.
-- La bascule finale (colonne en clair vidée puis supprimée) se fera dans une migration à part, quand tous les postes auront la
-- nouvelle version.

-- 1) lien vers le secret du coffre + indicateur « a un mot de passe » (pour afficher •••• sans le lire)
ALTER TABLE public.sites_internet ADD COLUMN IF NOT EXISTS mot_de_passe_id uuid;
ALTER TABLE public.sites_internet ADD COLUMN IF NOT EXISTS a_mot_de_passe boolean GENERATED ALWAYS AS (mot_de_passe_id IS NOT NULL) STORED;

-- 2) journal des consultations (qui a lu quel mot de passe, quand, pour quoi) : lisible par l'administrateur seulement
CREATE TABLE IF NOT EXISTS public.sites_internet_consultations (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  site_id uuid REFERENCES public.sites_internet(id) ON DELETE CASCADE,
  user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  motif text,
  quand timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.sites_internet_consultations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Consultations : administrateur" ON public.sites_internet_consultations;
CREATE POLICY "Consultations : administrateur" ON public.sites_internet_consultations
  FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'admin'));

-- 3) synchronisation colonne -> coffre. Le lien mot_de_passe_id ne peut PAS être écrit par l'API (il repart toujours de
--    l'ancienne valeur) : personne ne peut faire pointer une fiche vers un autre secret du coffre.
CREATE OR REPLACE FUNCTION public.sites_internet_vers_coffre() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, vault AS $$
DECLARE v_nom text := 'sites_internet_' || NEW.id::text;
BEGIN
  IF TG_OP = 'INSERT' THEN NEW.mot_de_passe_id := NULL; ELSE NEW.mot_de_passe_id := OLD.mot_de_passe_id; END IF;
  IF TG_OP = 'UPDATE' AND NEW.mot_de_passe IS NOT DISTINCT FROM OLD.mot_de_passe
     AND (OLD.mot_de_passe_id IS NOT NULL OR coalesce(NEW.mot_de_passe, '') = '') THEN
    RETURN NEW;                                                      -- mot de passe inchangé et déjà dans le coffre
  END IF;
  IF coalesce(NEW.mot_de_passe, '') <> '' THEN
    IF NEW.mot_de_passe_id IS NULL THEN
      DELETE FROM vault.secrets WHERE name = v_nom;                  -- reste éventuel d'un ancien secret (nom unique)
      NEW.mot_de_passe_id := vault.create_secret(NEW.mot_de_passe, v_nom, 'GraphiDesk — Sites internet : ' || coalesce(NEW.nom, ''));
    ELSE
      PERFORM vault.update_secret(NEW.mot_de_passe_id, NEW.mot_de_passe);
    END IF;
  ELSIF NEW.mot_de_passe_id IS NOT NULL THEN                         -- mot de passe vidé : on l'efface du coffre
    DELETE FROM vault.secrets WHERE id = NEW.mot_de_passe_id;
    NEW.mot_de_passe_id := NULL;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS sites_internet_vers_coffre ON public.sites_internet;
CREATE TRIGGER sites_internet_vers_coffre BEFORE INSERT OR UPDATE ON public.sites_internet
  FOR EACH ROW EXECUTE FUNCTION public.sites_internet_vers_coffre();

-- fiche supprimée : son secret aussi
CREATE OR REPLACE FUNCTION public.sites_internet_supprimer_secret() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, vault AS $$
BEGIN
  IF OLD.mot_de_passe_id IS NOT NULL THEN DELETE FROM vault.secrets WHERE id = OLD.mot_de_passe_id; END IF;
  RETURN OLD;
END $$;
DROP TRIGGER IF EXISTS sites_internet_supprimer_secret ON public.sites_internet;
CREATE TRIGGER sites_internet_supprimer_secret AFTER DELETE ON public.sites_internet
  FOR EACH ROW EXECUTE FUNCTION public.sites_internet_supprimer_secret();

-- 4) les fiches existantes : leur mot de passe va dans le coffre (sans toucher à leur date de modification)
ALTER TABLE public.sites_internet DISABLE TRIGGER trigger_sites_internet_updated_at;
UPDATE public.sites_internet SET mot_de_passe = mot_de_passe WHERE coalesce(mot_de_passe, '') <> '' AND mot_de_passe_id IS NULL;
ALTER TABLE public.sites_internet ENABLE TRIGGER trigger_sites_internet_updated_at;

-- 5) lecture d'un mot de passe : droits du module vérifiés, consultation notée
CREATE OR REPLACE FUNCTION public.site_internet_mot_de_passe(p_id uuid, p_motif text DEFAULT NULL) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, vault AS $$
DECLARE v_mdp text;
BEGIN
  IF NOT public.user_has_permission('access:sites_internet') THEN
    RAISE EXCEPTION 'accès refusé : module « Sites internet » non autorisé' USING ERRCODE = '42501';
  END IF;
  SELECT d.decrypted_secret INTO v_mdp
    FROM public.sites_internet s JOIN vault.decrypted_secrets d ON d.id = s.mot_de_passe_id AND d.name = 'sites_internet_' || s.id::text
    WHERE s.id = p_id;
  IF v_mdp IS NULL THEN RETURN NULL; END IF;
  INSERT INTO public.sites_internet_consultations (site_id, user_id, motif) VALUES (p_id, auth.uid(), left(coalesce(p_motif, ''), 120));
  RETURN v_mdp;
END $$;

-- 6) enregistrement d'un mot de passe (transition : passe par la colonne, le déclencheur l'envoie au coffre)
CREATE OR REPLACE FUNCTION public.site_internet_definir_mot_de_passe(p_id uuid, p_mot_de_passe text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, vault AS $$
BEGIN
  IF NOT public.user_has_permission('access:sites_internet') THEN
    RAISE EXCEPTION 'accès refusé : module « Sites internet » non autorisé' USING ERRCODE = '42501';
  END IF;
  UPDATE public.sites_internet SET mot_de_passe = nullif(p_mot_de_passe, ''), updated_by = auth.uid() WHERE id = p_id;
END $$;

REVOKE ALL ON FUNCTION public.site_internet_mot_de_passe(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.site_internet_definir_mot_de_passe(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.sites_internet_vers_coffre() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sites_internet_supprimer_secret() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.site_internet_mot_de_passe(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.site_internet_definir_mot_de_passe(uuid, text) TO authenticated;
