-- « Mes identifiants » (Jordan, 16/12/2026) : identifiants PERSONNELS de chaque compte GraphiDesk (son FreshProcess, son Dolibarr…),
-- visibles par lui seul. Mot de passe dans le coffre chiffré de Supabase (Vault), jamais en clair dans la table ; lu seulement par
-- son propriétaire, à la demande (bouton « Remplir » du navigateur de DossIzy, Afficher / Copier).
CREATE TABLE IF NOT EXISTS public.mes_identifiants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  nom text NOT NULL,
  url text,
  identifiant text,
  mot_de_passe_id uuid,
  a_mot_de_passe boolean GENERATED ALWAYS AS (mot_de_passe_id IS NOT NULL) STORED,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.mes_identifiants ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Mes identifiants : le propriétaire" ON public.mes_identifiants;
CREATE POLICY "Mes identifiants : le propriétaire" ON public.mes_identifiants
  FOR ALL TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
-- le lien vers le coffre ne s'écrit que par les fonctions ci-dessous
REVOKE ALL ON public.mes_identifiants FROM anon;
REVOKE INSERT, UPDATE ON public.mes_identifiants FROM authenticated;
GRANT SELECT, DELETE ON public.mes_identifiants TO authenticated;
GRANT INSERT (nom, url, identifiant), UPDATE (nom, url, identifiant, updated_at) ON public.mes_identifiants TO authenticated;

-- enregistrer / changer / effacer (texte vide) le mot de passe d'un de MES identifiants
CREATE OR REPLACE FUNCTION public.mon_identifiant_definir_mot_de_passe(p_id uuid, p_mot_de_passe text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, vault AS $$
DECLARE v_secret uuid; v_nom text := 'mes_identifiants_' || p_id::text; v_existe boolean;
BEGIN
  SELECT true, mot_de_passe_id INTO v_existe, v_secret FROM public.mes_identifiants WHERE id = p_id AND user_id = auth.uid();
  IF v_existe IS NULL THEN RAISE EXCEPTION 'identifiant introuvable' USING ERRCODE = '42501'; END IF;
  IF coalesce(p_mot_de_passe, '') = '' THEN
    IF v_secret IS NOT NULL THEN DELETE FROM vault.secrets WHERE id = v_secret; END IF;
    UPDATE public.mes_identifiants SET mot_de_passe_id = NULL, updated_at = now() WHERE id = p_id;
  ELSIF v_secret IS NULL THEN
    DELETE FROM vault.secrets WHERE name = v_nom;
    UPDATE public.mes_identifiants SET mot_de_passe_id = vault.create_secret(p_mot_de_passe, v_nom, 'GraphiDesk — Mes identifiants'), updated_at = now() WHERE id = p_id;
  ELSE
    PERFORM vault.update_secret(v_secret, p_mot_de_passe);
    UPDATE public.mes_identifiants SET updated_at = now() WHERE id = p_id;
  END IF;
END $$;

-- lire le mot de passe d'un de MES identifiants (personne d'autre, même un administrateur)
CREATE OR REPLACE FUNCTION public.mon_identifiant_mot_de_passe(p_id uuid) RETURNS text
LANGUAGE sql SECURITY DEFINER SET search_path = public, vault AS $$
  SELECT d.decrypted_secret FROM public.mes_identifiants m
    JOIN vault.decrypted_secrets d ON d.id = m.mot_de_passe_id AND d.name = 'mes_identifiants_' || m.id::text
   WHERE m.id = p_id AND m.user_id = auth.uid();
$$;

-- identifiant supprimé : son secret aussi
CREATE OR REPLACE FUNCTION public.mes_identifiants_supprimer_secret() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, vault AS $$
BEGIN
  IF OLD.mot_de_passe_id IS NOT NULL THEN DELETE FROM vault.secrets WHERE id = OLD.mot_de_passe_id; END IF;
  RETURN OLD;
END $$;
DROP TRIGGER IF EXISTS mes_identifiants_supprimer_secret ON public.mes_identifiants;
CREATE TRIGGER mes_identifiants_supprimer_secret AFTER DELETE ON public.mes_identifiants
  FOR EACH ROW EXECUTE FUNCTION public.mes_identifiants_supprimer_secret();

REVOKE ALL ON FUNCTION public.mon_identifiant_definir_mot_de_passe(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.mon_identifiant_mot_de_passe(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.mes_identifiants_supprimer_secret() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mon_identifiant_definir_mot_de_passe(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.mon_identifiant_mot_de_passe(uuid) TO authenticated;
