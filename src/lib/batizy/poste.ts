/**
 * DossIzy — « Mon poste » : relevés en lecture seule (src-tauri/src/atelier_poste.rs) et versions d'Adobe de RÉFÉRENCE
 * de l'équipe (Jordan, 12/12/2026) : celles du poste de Jordan, mises à jour AUTOMATIQUEMENT à chaque vérification sur son
 * poste (rangées avec les consignes communes : reference/versions-adobe.json).
 */
import { invoke } from "@tauri-apps/api/core";
import { supabase } from "@/lib/supabase";

export interface LogicielAdobe { chemin: string; version: string; dossier: string }
export interface RelevePoste {
  claude: { present: boolean; version: string | null };
  adobe: { illustrator: LogicielAdobe | null; photoshop: LogicielAdobe | null; indesign: LogicielAdobe | null };
  lecteurs: Array<{ lettre: string; joignable: boolean }>;
  machine: { systeme: string; ram_go: number; logiques: number; coeurs: number; virtualisation: boolean; libre_go: number };
  vm: { possible: boolean; manques: string[] };
  vm_installee: boolean;
  rustdesk: string | null;
  dossier_travail: string;
}
export type VersionsAdobe = Partial<Record<"illustrator" | "photoshop" | "indesign", string>>;

const CHEMIN_REF = "reference/versions-adobe.json";

export const verifierPoste = () => invoke<RelevePoste>("atelier_poste_verifier");

export async function lireReference(): Promise<VersionsAdobe | null> {
  const { data } = await supabase.from("dossizy_consignes").select("contenu").eq("chemin", CHEMIN_REF).maybeSingle();
  try { return data?.contenu ? (JSON.parse(data.contenu) as VersionsAdobe) : null; } catch { return null; }
}

/** Sur le poste de Jordan : la référence suit ses versions (il met Adobe à jour → l'équipe est comparée à ses nouvelles versions) */
export async function suivreReference(r: RelevePoste, actuelle: VersionsAdobe | null): Promise<VersionsAdobe | null> {
  const v: VersionsAdobe = {};
  for (const app of ["illustrator", "photoshop", "indesign"] as const) { const x = r.adobe[app]; if (x?.version) v[app] = x.version; }
  if (Object.keys(v).length < 3) return actuelle;            // un logiciel manque chez Jordan : on ne touche pas à la référence
  if (actuelle && JSON.stringify(actuelle) === JSON.stringify(v)) return actuelle;
  const contenu = JSON.stringify(v, null, 2);
  const { error } = await supabase.from("dossizy_consignes").upsert({ chemin: CHEMIN_REF, contenu, maj_le: new Date().toISOString() });
  return error ? actuelle : v;
}

/** -1 plus ancienne, 0 identique, 1 plus récente */
export function comparerVersions(a: string, b: string): number {
  const pa = a.split(/[.\s]/).map((x) => parseInt(x, 10) || 0), pb = b.split(/[.\s]/).map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) { const d = (pa[i] ?? 0) - (pb[i] ?? 0); if (d) return d < 0 ? -1 : 1; }
  return 0;
}
