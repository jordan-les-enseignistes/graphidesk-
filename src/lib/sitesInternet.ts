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

// ------------------------------------------------------------------ « Mes identifiants » (Jordan, 16/12/2026)
// Identifiants PERSONNELS (son FreshProcess, son Dolibarr…) : visibles par leur seul propriétaire, mot de passe dans le coffre.
export interface MonIdentifiant { id: string; nom: string; url: string | null; identifiant: string | null; a_mot_de_passe: boolean | null }
const table = () => supabase.from("mes_identifiants" as never) as unknown as ReturnType<typeof supabase.from>;

export async function listerMesIdentifiants(): Promise<MonIdentifiant[]> {
  const { data, error } = await table().select("id, nom, url, identifiant, a_mot_de_passe").order("nom");
  if (error) throw error;
  return (data ?? []) as unknown as MonIdentifiant[];
}
export async function enregistrerMonIdentifiant(f: { id?: string; nom: string; url: string; identifiant: string; motDePasse?: string }): Promise<void> {
  let id = f.id;
  if (id) {
    const { error } = await table().update({ nom: f.nom, url: f.url || null, identifiant: f.identifiant || null, updated_at: new Date().toISOString() } as never).eq("id", id);
    if (error) throw error;
  } else {
    const { data, error } = await table().insert({ nom: f.nom, url: f.url || null, identifiant: f.identifiant || null } as never).select("id").single();
    if (error) throw error;
    id = (data as unknown as { id: string }).id;
  }
  if (f.motDePasse !== undefined) {
    const { error } = await supabase.rpc("mon_identifiant_definir_mot_de_passe" as never, { p_id: id, p_mot_de_passe: f.motDePasse } as never);
    if (error) throw error;
  }
}
export async function supprimerMonIdentifiant(id: string): Promise<void> {
  const { error } = await table().delete().eq("id", id);
  if (error) throw error;
}
export async function lireMonMotDePasse(id: string): Promise<string> {
  const { data, error } = await supabase.rpc("mon_identifiant_mot_de_passe" as never, { p_id: id } as never);
  if (error) throw error;
  return (data as string | null) ?? "";
}
