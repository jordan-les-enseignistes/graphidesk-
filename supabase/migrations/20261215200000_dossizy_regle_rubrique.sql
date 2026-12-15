-- Règles apprises de DossIzy : rangées dans une RUBRIQUE des consignes (Jordan, 15/12/2026 : « Ajouter à SKILL.md » n'est pas
-- parlant). La règle validée est insérée à la fin de la rubrique choisie (titre « ## … » d'un fichier de consignes) au lieu d'être
-- ajoutée en bas du fichier. Rubrique absente = nouvelle rubrique créée en fin de fichier (ex. « ## Franchise AXIAL »).
-- L'ancienne fonction à 3 paramètres reste en place pour la version publiée.

-- Insère `p_ligne` à la fin de la rubrique `p_titre` (ligne de titre exacte, ex. « ## 2. Maquette à plat (.ai, 1:10, CMJN) »).
-- Garde les fins de ligne du fichier (\r\n ou \n).
CREATE OR REPLACE FUNCTION public.dossizy_inserer_dans_rubrique(p_contenu text, p_titre text, p_ligne text) RETURNS text
LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
DECLARE
  fin text := CASE WHEN position(E'\r\n' IN p_contenu) > 0 THEN E'\r\n' ELSE E'\n' END;
  l text[] := string_to_array(replace(p_contenu, E'\r\n', E'\n'), E'\n');
  titre text := trim(p_titre);
  niveau int := length(substring(trim(p_titre) FROM '^#+'));
  debut int; stop int; i int; n int := coalesce(array_length(l, 1), 0);
BEGIN
  IF titre = '' OR niveau IS NULL OR niveau = 0 THEN RAISE EXCEPTION 'Rubrique invalide : %', p_titre; END IF;
  FOR i IN 1..n LOOP
    IF trim(l[i]) = titre THEN debut := i; EXIT; END IF;
  END LOOP;
  IF debut IS NULL THEN                                            -- nouvelle rubrique, en fin de fichier
    WHILE n > 0 AND trim(l[n]) = '' LOOP n := n - 1; END LOOP;
    RETURN array_to_string(l[1:n] || ARRAY['', titre, p_ligne, ''], fin);
  END IF;
  stop := n + 1;                                                    -- prochain titre de même niveau ou plus haut
  FOR i IN debut + 1..n LOOP
    IF l[i] ~ '^#+ ' AND length(substring(l[i] FROM '^#+')) <= niveau THEN stop := i; EXIT; END IF;
  END LOOP;
  i := stop - 1;                                                    -- on remonte au-dessus des lignes vides de fin de rubrique
  WHILE i > debut AND trim(l[i]) = '' LOOP i := i - 1; END LOOP;
  RETURN array_to_string(l[1:i] || ARRAY[p_ligne] || l[i + 1:n], fin);
END $$;

CREATE OR REPLACE FUNCTION public.dossizy_valider_regle(p_id uuid, p_chemin text, p_texte text, p_rubrique text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_contenu text;
BEGIN
  IF NOT public.batizy_est_admin() THEN RAISE EXCEPTION 'Réservé à l''administrateur'; END IF;
  IF coalesce(trim(p_texte), '') = '' THEN RAISE EXCEPTION 'Texte de règle vide'; END IF;
  IF coalesce(trim(p_rubrique), '') = '' THEN PERFORM public.dossizy_valider_regle(p_id, p_chemin, p_texte); RETURN; END IF;
  SELECT contenu INTO v_contenu FROM public.dossizy_consignes WHERE chemin = p_chemin FOR UPDATE;
  IF v_contenu IS NULL THEN RAISE EXCEPTION 'Fichier de consignes introuvable : %', p_chemin; END IF;
  v_contenu := public.dossizy_inserer_dans_rubrique(v_contenu, p_rubrique,
    '- ' || trim(p_texte) || ' (règle validée par Jordan le ' || to_char(now() AT TIME ZONE 'Europe/Paris', 'DD/MM/YYYY') || ')');
  UPDATE public.dossizy_consignes SET contenu = v_contenu, maj_le = now(), maj_par = auth.uid() WHERE chemin = p_chemin;
  UPDATE public.batizy_regles SET statut = 'validee', texte = trim(p_texte), validee_le = now() WHERE id = p_id;
END $$;

REVOKE ALL ON FUNCTION public.dossizy_valider_regle(uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.dossizy_valider_regle(uuid, text, text, text) TO authenticated;
