// Edge Function : DossIzy — relais Street View (Jordan, 12/12/2026).
//
// La clé Google (secret GOOGLE_MAPS_KEY) ne quitte jamais Supabase : aucun poste ne l'a. Seuls les comptes GraphiDesk
// connectés passent (JWT), et seuls les 4 appels Street View utiles sont relayés. Compteur COMMUN à l'équipe
// (table dossizy_streetview_usage) : refus avant de sortir du gratuit (95 000 tuiles / mois par défaut).
//
// Entrée (JWT) : POST { action: "google", url, donnees? }  → réponse de Google (JSON, ou image JPEG pour une tuile)
//               POST { action: "compteur" }                → { mois, tuiles, plafond, restantes }

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const PERMIS: Array<[string, string]> = [
  ["tile.googleapis.com", "/v1/streetview/metadata"],
  ["tile.googleapis.com", "/v1/streetview/panoIds"],
  ["tile.googleapis.com", "/v1/streetview/tiles/"],
  ["maps.googleapis.com", "/maps/api/streetview/metadata"],
];
const PLAFOND = Number(Deno.env.get("DOSSIZY_SV_PLAFOND_TUILES") ?? "95000");

const json = (corps: unknown, statut = 200) =>
  new Response(JSON.stringify(corps), { status: statut, headers: { ...cors, "Content-Type": "application/json" } });
const mois = () => new Date().toISOString().slice(0, 7);

let session: { id: string; expire: number } | null = null;

/** Session des tuiles Street View (créée côté serveur, gardée tant qu'elle vaut plus d'une heure) */
async function sessionTuiles(cle: string): Promise<string> {
  if (session && session.expire - Date.now() / 1000 > 3600) return session.id;
  const r = await fetch(`https://tile.googleapis.com/v1/createSession?key=${encodeURIComponent(cle)}`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mapType: "streetview", language: "fr-FR", region: "FR" }),
  });
  if (!r.ok) throw new Error(`session Street View refusée (HTTP ${r.status})`);
  const j = await r.json();
  session = { id: j.session, expire: Number(j.expiry ?? Date.now() / 1000 + 86400) };
  return session.id;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const jeton = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: auth } = await admin.auth.getUser(jeton);
  if (!auth?.user) return json({ erreur: "compte GraphiDesk non connecté" }, 401);

  const cle = Deno.env.get("GOOGLE_MAPS_KEY");
  if (!cle) return json({ erreur: "Street View n'est pas configuré sur le serveur (clé Google absente) : prévenir Jordan." }, 503);
  const masquer = (t: string) => t.split(cle).join("<clé>");

  let entree: { action?: string; url?: string; donnees?: unknown };
  try { entree = await req.json(); } catch { return json({ erreur: "requête illisible" }, 400); }

  if (entree.action === "compteur") {
    const { data } = await admin.from("dossizy_streetview_usage").select("tuiles").eq("mois", mois()).maybeSingle();
    const tuiles = data?.tuiles ?? 0;
    return json({ mois: mois(), tuiles, plafond: PLAFOND, restantes: Math.max(0, PLAFOND - tuiles) });
  }
  if (entree.action !== "google" || !entree.url) return json({ erreur: "action inconnue" }, 400);

  let u: URL;
  try { u = new URL(entree.url); } catch { return json({ erreur: "adresse invalide" }, 400); }
  if (u.protocol !== "https:" || !PERMIS.some(([h, p]) => u.hostname === h && u.pathname.startsWith(p))) {
    return json({ erreur: "appel non autorisé par le relais Street View" }, 403);
  }
  u.searchParams.delete("key");
  u.searchParams.delete("session");
  u.searchParams.set("key", cle);
  const tuile = u.pathname.startsWith("/v1/streetview/tiles/");

  try {
    if (u.hostname === "tile.googleapis.com") u.searchParams.set("session", await sessionTuiles(cle));
    if (tuile) {
      const { data: r } = await admin.rpc("dossizy_sv_reserver", { p_mois: mois(), p_tuiles: 1, p_plafond: PLAFOND });
      if (!r?.ok) return json({ erreur: "plafond_mensuel", tuiles: r?.tuiles ?? null, plafond: PLAFOND }, 429);
    } else {
      await admin.rpc("dossizy_sv_compter_meta", { p_mois: mois() });
    }
    const g = await fetch(u.toString(), entree.donnees === undefined ? {} : {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(entree.donnees),
    });
    if (!g.ok) {
      const t = masquer(await g.text());
      let msg = t.slice(0, 300);
      try { msg = JSON.parse(t).error?.message ?? msg; } catch { /* texte brut */ }
      return json({ erreur: masquer(String(msg)), statut_google: g.status }, g.status === 429 ? 429 : 502);
    }
    const corps = new Uint8Array(await g.arrayBuffer());
    return new Response(corps, { headers: { ...cors, "Content-Type": g.headers.get("Content-Type") ?? "application/octet-stream" } });
  } catch (e) {
    return json({ erreur: masquer(String((e as Error).message ?? e)) }, 502);
  }
});
