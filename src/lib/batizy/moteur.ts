/**
 * BATizy — moteur côté GraphiDesk : conversation avec l'Edge Function `batizy`, outils de LECTURE exécutés
 * sur le poste (ceux de VérifIzy + les PSD), puis conversion du plan rendu par l'IA en données pour le
 * superviseur InDesign (assets/batizy).
 */
import { invoke } from "@tauri-apps/api/core";
import { supabase, supabaseUrl, supabaseAnonKey } from "@/lib/supabase";
import { boiteDessin, executerOutil, listerDossier, inventaireTexte, type EntreeDossier } from "@/lib/verifFab/outils";
import type { Bloc, MessageApi } from "@/lib/verifFab/conversation";

export type ActionBatizy = "lecture" | "plan" | "apprendre";
const OUTIL_FINAL: Record<ActionBatizy, string> = { lecture: "poser_questions", plan: "rendre_plan", apprendre: "proposer_regles" };

export interface QuestionsIA {
  resume: string;
  commercial?: string;
  avant_vt: boolean;
  franchise?: string;
  questions: { id: string; titre: string; resume?: string; detail?: string; contexte?: string; options: { libelle: string; source?: string; effets?: { num: string; legende: string }[] }[]; pre_remplie: number }[];
  elements: { num: string; titre: string; legende: string }[];
  alertes: { titre: string; resume?: string; detail: string }[];
}

export interface PlanIA {
  dossier: string;
  reference: string;
  commercial_prenom: string;
  lumineux: boolean;
  peinture?: boolean;
  mention_apres?: string;
  mention_legendes?: string;
  cases: { definitives: boolean; provisoires: boolean; mairie: boolean; pose: boolean; retrait: boolean; livraison: boolean };
  pages: { type: "avant" | "apres" | "vue"; titre?: string; fichier: string; page?: number; zone?: number[]; elements?: { num: string; x: number; y: number; cote?: string }[] }[];
  legendes: { num: string; texte: string }[];
}

/* ---------------------------------------------------------------- appel de l'Edge Function */
async function appeler(batId: string, action: ActionBatizy, messages: MessageApi[]): Promise<{ message: { content: Bloc[]; stop_reason: string }; cout: number }> {
  const { data } = await supabase.auth.getSession();
  const jeton = data.session?.access_token;
  if (!jeton) throw new Error("Session expirée : reconnecte-toi.");
  const rep = await fetch(`${supabaseUrl}/functions/v1/batizy`, {
    method: "POST",
    headers: { Authorization: `Bearer ${jeton}`, apikey: supabaseAnonKey, "Content-Type": "application/json" },
    body: JSON.stringify({ bat_id: batId, action, messages }),
  });
  if (!rep.ok || !rep.body) {
    let detail = `${rep.status}`;
    try { detail = (await rep.json()).erreur ?? detail; } catch { /* corps non JSON */ }
    throw new Error(`BATizy indisponible : ${detail}`);
  }
  const lecteur = rep.body.getReader();
  const dec = new TextDecoder();
  let tampon = "";
  for (;;) {
    const { value, done } = await lecteur.read();
    if (done) break;
    tampon += dec.decode(value, { stream: true });
    let i;
    while ((i = tampon.indexOf("\n\n")) >= 0) {
      const brut = tampon.slice(0, i);
      tampon = tampon.slice(i + 2);
      if (!brut.startsWith("data: ")) continue;
      const ev = JSON.parse(brut.slice(6));
      if (ev.type === "graphidesk_fin") return { message: ev.message, cout: ev.cout_usd };
      if (ev.type === "graphidesk_erreur") throw new Error(ev.erreur);
    }
  }
  throw new Error("Réponse interrompue (délai dépassé ?). Relance.");
}

/* ---------------------------------------------------------------- outils (lecture seule) */
function enBase64(octets: Uint8Array): string {
  let b = "";
  for (let i = 0; i < octets.length; i += 0x8000) b += String.fromCharCode(...octets.subarray(i, i + 0x8000));
  return btoa(b);
}
function deBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const o = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) o[i] = bin.charCodeAt(i);
  return o;
}

/**
 * Image fusionnée d'un PSD, même très lourd : lue par GraphiDesk (Rust) directement dans le fichier, sans le charger
 * en entier ni ouvrir Photoshop (batizy_apercu_psd), puis compressée en JPEG ici.
 */
async function apercuPsd(dossier: string, chemin: string): Promise<string> {
  const a = await invoke<{ largeur: number; hauteur: number; rvb: string }>("batizy_apercu_psd", { dossier, relatif: chemin, coteMax: 1200 });
  const rvb = deBase64(a.rvb);
  const c = document.createElement("canvas");
  c.width = a.largeur; c.height = a.hauteur;
  const ctx = c.getContext("2d")!;
  const img = ctx.createImageData(a.largeur, a.hauteur);
  for (let i = 0, j = 0; i < rvb.length; i += 3, j += 4) { img.data[j] = rvb[i]; img.data[j + 1] = rvb[i + 1]; img.data[j + 2] = rvb[i + 2]; img.data[j + 3] = 255; }
  ctx.putImageData(img, 0, 0);
  return c.toDataURL("image/jpeg", 0.85).split(",")[1];
}

async function executer(dossier: string, nom: string, entree: Record<string, unknown>) {
  if (nom === "voir_image" && /\.psd$/i.test(String(entree.chemin ?? ""))) {
    try {
      const data = await apercuPsd(dossier, String(entree.chemin));
      return { contenu: [{ type: "image", source: { type: "base64", media_type: "image/jpeg", data } }], erreur: false };
    } catch (e) {
      return { contenu: [{ type: "text", text: `Échec : ${(e as Error).message}` }], erreur: true };
    }
  }
  return executerOutil(dossier, nom, entree);
}

/**
 * Boucle d'outils : appelle l'IA, exécute ses lectures sur le poste, jusqu'à l'outil final de l'action
 * (poser_questions / rendre_plan / proposer_regles). Rend l'historique complet et l'entrée de l'outil final.
 */
export async function boucle(opts: {
  batId: string;
  action: ActionBatizy;
  dossier: string;
  messages: MessageApi[];
  suivi?: (etape: string) => void;
}): Promise<{ messages: MessageApi[]; final: { id: string; entree: Record<string, unknown> } | null; cout: number }> {
  const messages = opts.messages.slice();
  let cout = 0;
  for (let tour = 0; tour < 40; tour++) {
    opts.suivi?.(tour === 0 ? "L'IA commence" : "L'IA analyse ce qu'elle vient de lire");
    const { message, cout: c } = await appeler(opts.batId, opts.action, messages);
    cout += c;
    messages.push({ role: "assistant", content: message.content });
    const appels = message.content.filter((b) => b.type === "tool_use");
    const final = appels.find((b) => b.name === OUTIL_FINAL[opts.action]);
    if (final) return { messages, final: { id: final.id, entree: final.input }, cout };
    if (!appels.length) return { messages, final: null, cout };
    const resultats: Bloc[] = [];
    for (const a of appels) {
      opts.suivi?.(libelleOutil(a.name, a.input));
      const r = await executer(opts.dossier, a.name, a.input ?? {});
      resultats.push({ type: "tool_result", tool_use_id: a.id, content: r.contenu, is_error: r.erreur || undefined });
    }
    messages.push({ role: "user", content: resultats });
  }
  throw new Error("Trop d'allers-retours : la lecture du dossier ne converge pas.");
}

function libelleOutil(nom: string, e: Record<string, unknown> = {}): string {
  const f = String(e.chemin ?? "").split("/").pop();
  switch (nom) {
    case "analyser_pdf": return `Je lis ${f}`;
    case "voir_page": return `Je regarde ${f}, page ${e.page ?? 1}`;
    case "voir_image": return `Je regarde ${f}`;
    case "apercu_images": return "Je passe les photos en revue";
    case "lire_mail": return `Je lis le mail ${f}`;
    default: return "Je parcours le dossier";
  }
}

/* ---------------------------------------------------------------- premier message */
export function referenceCO(entrees: EntreeDossier[], chemin: string): string | null {
  const m = entrees.map((e) => e.chemin).concat(chemin).join(" ").match(/CO\d{4}-\d{3,6}/i);
  return m ? m[0].toUpperCase() : null;
}

export async function devisDolibarr(ref: string): Promise<{ contenu: string; fichier: string } | null> {
  try {
    const { data, error } = await supabase.functions.invoke("dolibarr-devis", { body: { ref } });
    if (error || !data?.trouve || !data.contenu) return null;
    return { contenu: data.contenu, fichier: data.fichier ?? ref };
  } catch {
    return null;
  }
}

export async function premierMessage(opts: {
  dossier: string;
  notesFP: string | null;
  devis: { contenu: string; fichier: string } | null;
  demandeClient?: string;
  planPrecedent?: PlanIA | null;
  sansVT?: boolean;
}): Promise<MessageApi> {
  const entrees = await listerDossier(opts.dossier);
  const blocs: Bloc[] = [];
  if (opts.devis) blocs.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: opts.devis.contenu }, title: `Devis ${opts.devis.fichier}` });
  const texte = [
    `Dossier : ${opts.dossier}`,
    inventaireTexte(opts.dossier, entrees),
    opts.devis ? "Le devis est joint (Dolibarr)." : "Pas de devis récupéré : cherche-le dans le dossier, sinon pose la question.",
    opts.sansVT ? "Le graphiste indique : PAS DE VISITE TECHNIQUE sur ce dossier (dimensions provisoires, en attente de la VT)." : "",
    opts.notesFP ? `Notes FreshProcess (copiées par le graphiste) :\n${opts.notesFP}` : "Le graphiste indique : aucune note FreshProcess sur ce dossier.",
    opts.demandeClient ? `NOUVELLE VERSION du BAT. La demande du client :\n${opts.demandeClient}` : "",
    opts.planPrecedent ? `Plan de la version précédente (à modifier selon la demande) :\n${JSON.stringify(opts.planPrecedent)}` : "",
  ].filter(Boolean).join("\n\n");
  blocs.push({ type: "text", text: texte });
  return { role: "user", content: blocs };
}

/** Réponses du graphiste aux questions → résultat de l'outil poser_questions */
export function reponsesEnMessage(idOutil: string, q: QuestionsIA, choix: Record<string, number>, precision: string, libres: Record<string, string> = {}, alertes: Record<string, string> = {}): MessageApi {
  const lignes = q.questions.map((x) => libres[x.id]?.trim()
    ? `- ${x.titre} → (réponse libre du graphiste) ${libres[x.id].trim()}`
    : `- ${x.titre} → ${x.options[choix[x.id] ?? x.pre_remplie]?.libelle ?? "?"}`);
  for (const [titre, decision] of Object.entries(alertes)) lignes.push(`- Alerte « ${titre} » → ${decision}`);
  return {
    role: "user",
    content: [{ type: "tool_result", tool_use_id: idOutil, content: [{ type: "text", text: `Réponses du graphiste :\n${lignes.join("\n")}${precision ? `\nPrécision : ${precision}` : ""}\nRends maintenant le plan avec rendre_plan.` }] }],
  };
}

/* ---------------------------------------------------------------- plan → données du superviseur */
const enSlash = (p: string) => p.replace(/\\/g, "/");

/**
 * Pages « Zoom » et « sans déformation » : la zone donnée par l'IA (estimée à l'œil) est resserrée sur le DESSIN réel
 * (pixels non blancs de la maquette), pour que le visuel prenne toute la place disponible. Les numéros, placés en % de
 * la zone, sont recalculés pour rester au même endroit du dessin. Fichiers PDF / AI seulement ; en cas d'échec, rien ne change.
 */
export async function resserrerZones(plan: PlanIA, dossier: string): Promise<PlanIA> {
  const base = dossier.replace(/[\\/]+$/, "");
  const pages = await Promise.all(plan.pages.map(async (p) => {
    const zoom = /^zoom/i.test(p.titre ?? "");
    if (!(zoom || p.type === "vue") || !/\.(ai|pdf)$/i.test(p.fichier)) return p;
    const z = p.zone && p.zone.length === 4 ? p.zone : [0, 0, 100, 100];
    let b: Awaited<ReturnType<typeof boiteDessin>> = null;
    try {
      const rel = p.fichier.replace(/\\/g, "/").replace(new RegExp(`^${base.replace(/\\/g, "/").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/`, "i"), "");
      b = await boiteDessin(base, rel, p.page ?? 1, { gauche: z[0], haut: z[1], largeur: z[2] - z[0], hauteur: z[3] - z[1] });
    } catch { /* fichier illisible : zone de l'IA gardée */ }
    if (!b) return p;
    const n = [b.gauche, b.haut, b.gauche + b.largeur, b.haut + b.hauteur];
    const elements = (p.elements ?? []).map((e) => {
      const ax = z[0] + (e.x / 100) * (z[2] - z[0]), ay = z[1] + (e.y / 100) * (z[3] - z[1]);
      const nx = ((ax - n[0]) / (n[2] - n[0])) * 100, ny = ((ay - n[1]) / (n[3] - n[1])) * 100;
      return { ...e, x: Math.max(-5, Math.min(105, nx)), y: Math.max(-5, Math.min(105, ny)) };
    });
    return { ...p, zone: n, elements };
  }));
  return { ...plan, pages };
}

export function versDonnees(plan: PlanIA, dossier: string, gabarit: string, apercu?: string): { js: string; nbPages: number } {
  const base = enSlash(dossier).replace(/\/$/, "") + "/";
  const prenom = (plan.commercial_prenom || "").trim().split(/\s+/)[0] || "";
  const legendes: Record<string, string> = {};
  for (const l of plan.legendes) legendes[l.num] = l.texte;
  const D = {
    gabarit: enSlash(gabarit),
    dossier: plan.dossier,
    reference: plan.reference,
    pageGabaritCommercial: prenom ? `${prenom[0].toUpperCase()}-${prenom[0].toUpperCase()}${prenom.slice(1).toLowerCase()}` : "",
    lumineux: !!plan.lumineux,
    peinture: !!plan.peinture,
    mentionApres: plan.mention_apres || "",
    mentionLegendes: plan.mention_legendes || "",
    cases: plan.cases,
    coordsPct: true,
    apercu: apercu ?? "",
    pages: plan.pages.map((p) => ({
      type: p.type,
      titre: p.titre || undefined,
      fichier: base + enSlash(p.fichier).replace(/^\//, ""),
      page: p.page ?? 1,
      zone: p.zone && p.zone.length === 4 ? p.zone : null,
      elements: (p.elements ?? []).map((e) => [e.num, e.x, e.y, e.cote || "gauche"]),
    })),
    legendes,
    notes: [],
  };
  return { js: `var D = ${JSON.stringify(D, null, 1)};\n`, nbPages: D.pages.length };
}

/** Nom du BAT comme celui d'un graphiste : BAT_<DOSSIER>_<CO>.indd en V1, puis _V2, _V3… (jamais d'écrasement : voir batizy_nom_libre) */
export async function nomFichierBat(dossier: string, plan: PlanIA, version: number): Promise<string> {
  const nom = plan.dossier.toUpperCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Z0-9]+/g, "-").replace(/^-|-$/g, "");
  return `${dossier.replace(/[\\/]+$/, "")}\\BAT_${nom}_${plan.reference}${version > 1 ? `_V${version}` : ""}.indd`;
}

export { enBase64 };
