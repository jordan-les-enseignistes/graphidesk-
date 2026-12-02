// Photos et captures jointes à un feedback : réduites avant l'envoi, supprimées du serveur dès que le feedback est traité.
import { supabase } from "@/lib/supabase";

const BUCKET = "feedbacks";
export const MAX_IMAGES = 4;
const COTE_MAX = 1600; // px : largement lisible, et léger sur le serveur

/** Chemins des images d'un feedback (colonne screenshot_url, un par ligne) */
export const cheminsImages = (v: string | null | undefined): string[] =>
  (v ?? "").split("\n").map((c) => c.trim()).filter(Boolean);
export const texteChemins = (chemins: string[]): string | null => (chemins.length ? chemins.join("\n") : null);

async function reduire(f: File): Promise<Blob> {
  const img = await createImageBitmap(f);
  const k = Math.min(1, COTE_MAX / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(img.width * k));
  c.height = Math.max(1, Math.round(img.height * k));
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("image illisible");
  ctx.fillStyle = "#fff"; // un PNG transparent deviendrait noir en JPEG
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(img, 0, 0, c.width, c.height);
  img.close();
  return new Promise((ok, ko) =>
    c.toBlob((b) => (b ? ok(b) : ko(new Error("image illisible"))), "image/jpeg", 0.85)
  );
}

/** Envoie les images ; si l'une échoue, celles déjà envoyées sont retirées */
export async function envoyerImages(fichiers: File[], uid: string): Promise<string[]> {
  const chemins: string[] = [];
  try {
    for (const f of fichiers) {
      const chemin = `${uid}/${crypto.randomUUID()}.jpg`;
      const { error } = await supabase.storage
        .from(BUCKET)
        .upload(chemin, await reduire(f), { contentType: "image/jpeg" });
      if (error) throw error;
      chemins.push(chemin);
    }
    return chemins;
  } catch (e) {
    await supprimerImages(chemins).catch(() => undefined);
    throw e;
  }
}

/** Supprime du serveur ; renvoie true si plus aucune des images n'y est */
export async function supprimerImages(chemins: string[]): Promise<boolean> {
  if (!chemins.length) return true;
  const { data, error } = await supabase.storage.from(BUCKET).remove(chemins);
  if (error) return false;
  if ((data?.length ?? 0) >= chemins.length) return true;
  // rien renvoyé pour certaines : déjà absentes, ou droits refusés sans message → on vérifie
  for (const c of chemins) {
    const { data: lien } = await supabase.storage.from(BUCKET).createSignedUrl(c, 60);
    if (lien?.signedUrl) return false;
  }
  return true;
}

export async function liensImages(chemins: string[]): Promise<{ chemin: string; url: string }[]> {
  if (!chemins.length) return [];
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrls(chemins, 3600);
  if (error) throw error;
  return (data ?? []).flatMap((d) => (d.signedUrl && d.path ? [{ chemin: d.path, url: d.signedUrl }] : []));
}
