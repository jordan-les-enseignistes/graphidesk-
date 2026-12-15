import { supabase } from "@/lib/supabase";

// Mots de passe de « Sites internet » : rangés dans le coffre chiffré de Supabase (Jordan, 15/12/2026). Ils ne sont jamais lus
// avec la liste des fiches : un mot de passe n'est lu qu'à la demande, par une fonction qui vérifie les droits du module et note
// la consultation (qui, quand, pourquoi).
export async function lireMotDePasse(id: string, motif: string): Promise<string> {
  const { data, error } = await supabase.rpc("site_internet_mot_de_passe" as never, { p_id: id, p_motif: motif } as never);
  if (error) throw error;
  return (data as string | null) ?? "";
}

export async function definirMotDePasse(id: string, motDePasse: string) {
  const { error } = await supabase.rpc("site_internet_definir_mot_de_passe" as never, { p_id: id, p_mot_de_passe: motDePasse } as never);
  if (error) throw error;
}
