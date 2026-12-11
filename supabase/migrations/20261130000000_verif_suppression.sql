-- VérifIzy : suppression d'une vérification (Jordan, 30/11/2026 : vérifications de test ou faites sur le mauvais dossier,
-- qui faussaient les statistiques). Réservée à l'admin (manage:users). Les messages partent avec la conversation (CASCADE) ;
-- les lignes de coût (verif_usage) restent, sans conversation (l'argent a bien été dépensé).
-- Appliquée le 30/11/2026 par le MCP « supabase-graphidesk » (sans DROP : un DROP déclenche une confirmation que l'app refuse).
CREATE POLICY "verif_conv_delete" ON public.verif_conversations FOR DELETE TO authenticated
  USING (user_has_permission('manage:users'));
