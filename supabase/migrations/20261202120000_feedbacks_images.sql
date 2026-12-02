-- Photos et captures jointes aux feedbacks (Quentin, 23/11/2026).
-- Les chemins sont gardés dans la colonne existante feedbacks.screenshot_url (un par ligne).
-- GraphiDesk supprime les fichiers dès que le feedback est terminé, refusé ou supprimé.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('feedbacks', 'feedbacks', false, 2097152, ARRAY['image/jpeg'])
ON CONFLICT (id) DO NOTHING;

-- toute l'équipe voit les feedbacks, donc leurs images
CREATE POLICY "feedbacks_images_lecture" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'feedbacks');

-- chacun dépose dans son propre dossier
CREATE POLICY "feedbacks_images_depot" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'feedbacks' AND (storage.foldername(name))[1] = auth.uid()::text);

-- suppression : ses propres images, ou un admin (feedback traité)
CREATE POLICY "feedbacks_images_suppression" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'feedbacks' AND (
    (storage.foldername(name))[1] = auth.uid()::text
    OR EXISTS (SELECT 1 FROM public.profiles WHERE profiles.id = auth.uid() AND profiles.role = 'admin')
  ));
