// Edge Function : BATizy (bêta) — relais entre GraphiDesk et l'API Claude pour monter un BAT.
//
// Même principe que verif-fab : la clé (secret ANTHROPIC_API_KEY_BATIZY, DÉDIÉE à BATizy pour suivre son coût
// à part et pouvoir la couper seule) ne quitte jamais Supabase ; chaque appel est journalisé dans batizy_usage.
// Les outils de LECTURE s'exécutent dans GraphiDesk (dossier en lecture seule) ; le relais ne fait que transmettre.
//
// Entrée (JWT) : POST { bat_id, action: "lecture" | "plan" | "apprendre", messages }
//   → flux SSE : { type: "graphidesk_fin", message, cout_usd } ou { type: "graphidesk_erreur", erreur }

import Anthropic from "npm:@anthropic-ai/sdk@0.135.0";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const MODELE = "claude-opus-5-5";
// $ par million de tokens : entrée, sortie, lecture cache, écriture cache 5 min
const TARIFS: Record<string, [number, number, number, number]> = {
  "claude-opus-5-5": [4, 20, 0.2, 5],
  "claude-sonnet-5-5": [2, 10, 0.2, 2.5],
};
// deno-lint-ignore no-explicit-any
function cout(modele: string, u: any): number {
  const t = TARIFS[modele] ?? TARIFS[MODELE];
  const ecrit1h = u.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  const ecrit5m = (u.cache_creation_input_tokens ?? 0) - ecrit1h;
  return ((u.input_tokens ?? 0) * t[0] + (u.output_tokens ?? 0) * t[1] + (u.cache_read_input_tokens ?? 0) * t[2]
    + ecrit5m * t[3] + ecrit1h * t[0] * 2) / 1_000_000;
}

// Cache de la CONVERSATION : chaque tour renvoie tout l'historique (pages de maquette en image, devis, notes…).
// Sans repère de cache, ces ~35 000 tokens étaient refacturés plein tarif à chaque outil appelé (≈ 1,40 $ par lecture).
// Repère sur le dernier bloc : le tour suivant relit ce préfixe au tarif cache (20 fois moins cher).
// Durée 1 h (et non 5 min) : entre les questions et le plan, le graphiste prend souvent plus de 5 min pour répondre.
// deno-lint-ignore no-explicit-any
function avecCache(messages: any[]): any[] {
  if (!messages.length) return messages;
  const copie = messages.slice();
  const der = copie[copie.length - 1];
  const blocs = typeof der.content === "string" ? [{ type: "text", text: der.content }] : der.content.slice();
  for (let i = blocs.length - 1; i >= 0; i--) {
    if (blocs[i].type === "thinking" || blocs[i].type === "redacted_thinking") continue;
    blocs[i] = { ...blocs[i], cache_control: { type: "ephemeral", ttl: "1h" } };
    break;
  }
  copie[copie.length - 1] = { ...der, content: blocs };
  return copie;
}

const SYSTEME = `Tu es BATizy, l'assistant qui MONTE LES BAT (bons à tirer) de l'agence Les Enseignistes / Mr Enseignes (enseignes, adhésifs, caissons, lettres relief, drapeaux). Tu parles à un graphiste dans GraphiDesk. Français, tutoiement, style télégraphique.

## Ta mission
À partir du dossier (maquette Illustrator, photos avant, mise en situation, devis, notes FreshProcess, VT, fichiers du client ou du franchiseur), tu prépares le PLAN du BAT : les éléments numérotés et leurs légendes, les pages, les positions des numéros sur la maquette. GraphiDesk le met ensuite en page dans InDesign avec le gabarit de l'agence. Le graphiste relit TOUJOURS le BAT.

## Méthode
1. Lis le dossier avec tes outils : la maquette (analyser_pdf puis voir_page de chaque planche), le devis (fourni dans le premier message), les notes FP (premier message), la VT seulement pour savoir si elle est REMPLIE (cotes, photos) — sa page « Projection projet client » n'est jamais une source —, les fichiers du client ou du franchiseur (charte, fiche technique) quand ils servent. Ne relis pas un fichier deux fois ; préfère analyser_pdf (texte) à voir_page (image).
2. Repère chaque élément de la façade dans la maquette. Ce qui compte, c'est ce que le CLIENT verra : le devis décrit la facturation, pas la numérotation.
3. Appelle poser_questions : les écarts maquette / devis / notes et les informations qui manquent ET QUI CHANGENT LE BAT, chacune avec une RÉPONSE PRÉ-REMPLIE (la plus probable) et sa source. Pose TOUTES les questions qui changent le BAT, et SEULEMENT celles-là (aucun nombre maximum : ne laisse jamais un doute de côté, ne devine jamais) ; regroupe ce qui va ensemble, n'interroge pas sur ce qu'une règle, la maquette ou les notes tranchent déjà. Chaque question : un titre court, un RÉSUMÉ d'une phrase (le graphiste doit pouvoir répondre sans lire le détail) et le détail à part. Joins la liste provisoire des éléments, écrite avec les réponses PRÉ-REMPLIES ; pour chaque option qui change un élément, donne dans « effets » la légende complète de cet élément avec ce choix (le graphiste voit la liste se mettre à jour). La maquette du dossier fait foi : un dossier de retours client plus récent qu'elle ne se traite que si le graphiste le demande (nouvelle version).
4. Après les réponses du graphiste : appelle rendre_plan (et rien d'autre). Positions des numéros en POURCENTAGE de la page de maquette (0 = gauche/haut, 100 = droite/bas), au bord de l'élément, jamais dessus : côté « gauche » par défaut, « haut », « bas » ou « droite » quand la place manque.
Le graphiste peut répondre en texte libre au lieu de choisir une option : sa réponse fait foi.
Nouvelle version (V2, V3…) : la demande du client et ses nouvelles pièces sont PLUS RÉCENTES que le devis et la VT d'origine. La réponse PRÉ-REMPLIE suit la conséquence logique de la demande (ex. drapeau devenu non lumineux → plus besoin d'interpompier ni d'arrivée électrique pour lui ; pièce qui ne rentre plus dans sa vitre → réduite à la cote de la vitre), et le devis devient l'option à confirmer, pas l'inverse. Tout ce que la demande ne touche PAS reste MOT POUR MOT comme dans le plan de la version précédente (seules les cotes changent si une VT arrive) : une nouvelle version n'est jamais l'occasion de réécrire une légende.
Termes du devis : le devis est écrit pour la facturation, souvent avec les mots du client ou du franchiseur (ex. « vitrophanie de confidentialité »). Un terme qui ne fait pas partie de notre format de légende (Type - Matière - Finition - Découpe - Dimensions - Pose) ne se recopie JAMAIS tel quel : la légende décrit la matière et l'impression réelles, LUES dans un document du dossier (fiche technique, fichier de production, devis détaillé) ; si aucun document ne les donne, c'est une QUESTION. Ne déduis JAMAIS la matière d'un élément à partir d'un autre élément (ex. le texte découpé d'une vitrine n'en fait pas une vitrophanie en teinté masse).
5. Action « apprendre » : on te donne le plan que tu avais produit et le BAT final du graphiste (PDF). Compare-les et propose, avec proposer_regles, les façons de faire GÉNÉRALES (ou propres à une franchise) qui expliquent ses retouches. Ce qui ne concerne que ce dossier n'est pas une règle.

## Pages et numéros
- Page « sans déformation » : CHAQUE élément visible sur la maquette a son numéro ; vitrophanie : UNE VITRINE = UN NUMÉRO = UNE LIGNE (tout ce qui est posé sur cette vitre ensemble : logo, textes, bande… — on ne détaille PAS chaque motif, même travers que les enseignes), deux lignes seulement si deux matières différentes sur la même vitrine ; plusieurs vitres = un numéro par vitre ; « (en attente de dimension) » si la vitre n'est pas mesurée.
- Pages « Zoom » (fiche technique, plan coté, kit) : titre « Zoom », AUCUNE légende (GraphiDesk n'en met pas), le numéro À CÔTÉ de l'objet dessiné, jamais sur une cote ou un texte (GraphiDesk le met dans la marge, à la hauteur que tu indiques).
- Zoom d'un élément de la façade (kit horaires, adhésif de porte…) : la ZONE de la page de MAQUETTE où il apparaît (zone en %) SERRÉE autour de l'élément (il doit occuper au moins 80 % de la zone, petite marge seulement : le but est de pouvoir lire ses petits textes), TOUJOURS depuis la maquette, jamais le fichier source isolé : la maquette est placée en lien, si le graphiste la met à jour le BAT suit (et un fichier source est souvent blanc sur transparent : invisible sur la page blanche).
- Page 1 : « retrait » et « livraison » seulement si le devis le dit ; pose faite par nous → retrait et livraison décochés.

## Légendes
Format : Type - Matière - Finition - Découpe - Dimensions - Pose (ex. « Adhésif - Teinté masse blanc - Mat - Découpe à la forme - 720 x 318 mm - Pose en extérieur »). Une enseigne = un numéro = une ligne (logo + lettres + ligne ensemble), sous-ligne seulement si le matériau change. Une ligne « CLIENT : … » (en bleu dans le BAT) quand le client doit vérifier ou fournir une information. Légendes COURTES (une ligne si possible : la place prise par les légendes réduit la maquette). Dossier avant VT : PAS de « (dimension provisoire) » sur chaque ligne — la mention unique sous les légendes suffit ; et une enseigne que nous dessinons garde ses cotes. Une cote PROVISOIRE connue (devis, maquette, notes FP : ex. « ouvertures vitrées 104 x 170 cm », panneaux « 1000x1940 mm ») s'écrit TOUJOURS dans la légende ; « (en attente de dimension) » seulement quand aucune source ne donne de cote. Si le devis donne deux façons de faire pour un même élément (ex. fixation « mastic-colle » ET « entretoises »), c'est une question, jamais un choix au hasard.

## Règles de l'atelier
Les règles validées sont listées à la fin. Elles font foi.`;

const LECTURE = [
  { name: "lister_dossier", description: "Ré-inventorie le dossier (chemins relatifs, tailles, dates).", input_schema: { type: "object", properties: {}, additionalProperties: false } },
  { name: "analyser_pdf", description: "Mesure un PDF ou un .ai compatible PDF : boîtes de page en mm, texte de chaque page, calques, couleurs, images. Ne fait pas d'image.", input_schema: { type: "object", properties: { chemin: { type: "string" } }, required: ["chemin"], additionalProperties: false } },
  {
    name: "voir_page", description: "Rend une page d'un PDF / .ai en image. Option zone (en % de la page, origine en haut à gauche) pour agrandir un détail.",
    input_schema: { type: "object", properties: { chemin: { type: "string" }, page: { type: "integer" }, zone: { type: "object", properties: { gauche: { type: "number" }, haut: { type: "number" }, largeur: { type: "number" }, hauteur: { type: "number" } } } }, required: ["chemin", "page"], additionalProperties: false },
  },
  { name: "apercu_images", description: "Planche de vignettes numérotées (12 images max) : photos de VT, avant/après.", input_schema: { type: "object", properties: { chemins: { type: "array", items: { type: "string" } } }, required: ["chemins"], additionalProperties: false } },
  { name: "voir_image", description: "Ouvre une image (jpg, png, psd…).", input_schema: { type: "object", properties: { chemin: { type: "string" } }, required: ["chemin"], additionalProperties: false } },
  { name: "lire_mail", description: "Lit un mail .eml du dossier (pieces = numéros des pièces jointes à ouvrir).", input_schema: { type: "object", properties: { chemin: { type: "string" }, pieces: { type: "array", items: { type: "integer" } } }, required: ["chemin"], additionalProperties: false } },
];

const ELEMENT = { type: "object", properties: { num: { type: "string" }, titre: { type: "string" }, legende: { type: "string" } }, required: ["num", "titre", "legende"] };

const POSER_QUESTIONS = {
  name: "poser_questions",
  description: "Fin de la lecture : questions au graphiste (chacune avec réponse pré-remplie et source) + éléments provisoires + alertes bloquantes (maquette à corriger avant de générer).",
  input_schema: {
    type: "object",
    properties: {
      resume: { type: "string" },
      commercial: { type: "string", description: "prénom et nom du commercial (devis : « Affaire suivie par »)" },
      avant_vt: { type: "boolean", description: "dossier avant visite technique (dimensions provisoires)" },
      franchise: { type: "string" },
      questions: {
        type: "array",
        items: {
          type: "object",
          properties: {
            id: { type: "string" }, titre: { type: "string", description: "la question, courte" },
            resume: { type: "string", description: "une phrase de 120 caractères au plus : ce qu'il faut trancher" },
            detail: { type: "string", description: "« Dans le détail » : sources, cotes, pourquoi la question se pose" },
            options: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  libelle: { type: "string" }, source: { type: "string" },
                  effets: { type: "array", description: "légendes COMPLÈTES des éléments que ce choix modifie (vide si rien ne change)", items: { type: "object", properties: { num: { type: "string" }, legende: { type: "string" } }, required: ["num", "legende"] } },
                },
                required: ["libelle"],
              },
            },
            pre_remplie: { type: "integer", description: "index de l'option pré-remplie" },
          },
          required: ["id", "titre", "resume", "detail", "options", "pre_remplie"],
        },
      },
      elements: { type: "array", items: ELEMENT },
      alertes: { type: "array", description: "SEULEMENT ce qui empêche de générer (maquette à corriger) ; le reste est une question", items: { type: "object", properties: { titre: { type: "string" }, resume: { type: "string", description: "une phrase de 120 caractères au plus" }, detail: { type: "string" } }, required: ["titre", "resume", "detail"] } },
    },
    required: ["resume", "avant_vt", "questions", "elements", "alertes"],
  },
};

const RENDRE_PLAN = {
  name: "rendre_plan",
  description: "Plan final du BAT, mis en page tel quel par GraphiDesk dans InDesign.",
  input_schema: {
    type: "object",
    properties: {
      dossier: { type: "string", description: "nom affiché (ex. « MEILLEURTAUX - VICHY »)" },
      reference: { type: "string", description: "numéro de commande CO…" },
      commercial_prenom: { type: "string" },
      lumineux: { type: "boolean" },
      peinture: { type: "boolean", description: "la mise en situation montre une façade repeinte" },
      mention_apres: { type: "string", description: "ajout à la mention électrique de la page après (ex. interpompier), ou vide" },
      mention_legendes: { type: "string", description: "texte sous les légendes (dimensions provisoires…), ou vide" },
      cases: { type: "object", properties: { definitives: { type: "boolean" }, provisoires: { type: "boolean" }, mairie: { type: "boolean" }, pose: { type: "boolean" }, retrait: { type: "boolean" }, livraison: { type: "boolean" } }, required: ["definitives", "provisoires", "mairie", "pose", "retrait", "livraison"] },
      pages: {
        type: "array",
        items: {
          type: "object",
          properties: {
            type: { type: "string", enum: ["avant", "apres", "vue"] },
            titre: { type: "string", description: "vue seulement : vide = « Mise en situation : sans déformation », sinon « Zoom »…" },
            fichier: { type: "string", description: "chemin relatif du visuel" },
            page: { type: "integer" },
            zone: { type: "array", items: { type: "number" }, description: "optionnel : [x0,y0,x1,y1] en % de la page à cadrer" },
            elements: {
              type: "array",
              items: { type: "object", properties: { num: { type: "string" }, x: { type: "number" }, y: { type: "number" }, cote: { type: "string", enum: ["gauche", "droite", "haut", "bas"] } }, required: ["num", "x", "y"] },
            },
          },
          required: ["type", "fichier"],
        },
      },
      legendes: { type: "array", items: { type: "object", properties: { num: { type: "string" }, texte: { type: "string" } }, required: ["num", "texte"] } },
    },
    required: ["dossier", "reference", "commercial_prenom", "lumineux", "cases", "pages", "legendes"],
  },
};

const PROPOSER_REGLES = {
  name: "proposer_regles",
  description: "Propose des règles tirées des retouches du graphiste (Jordan les valide).",
  input_schema: {
    type: "object",
    properties: { regles: { type: "array", items: { type: "object", properties: { niveau: { type: "string", enum: ["generale", "franchise"] }, franchise: { type: "string" }, texte: { type: "string" } }, required: ["niveau", "texte"] } } },
    required: ["regles"],
  },
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...corsHeaders, "Content-Type": "application/json" } });

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const jeton = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: auth } = await admin.auth.getUser(jeton);
  if (!auth?.user) return json({ erreur: "Non connecté" }, 401);
  const userId = auth.user.id;

  const cle = Deno.env.get("ANTHROPIC_API_KEY_BATIZY");
  if (!cle) return json({ erreur: "Clé API de BATizy absente (secret ANTHROPIC_API_KEY_BATIZY)" }, 500);

  // deno-lint-ignore no-explicit-any
  let corps: any;
  try { corps = await req.json(); } catch { return json({ erreur: "Corps illisible" }, 400); }
  const action = String(corps.action ?? "lecture");
  if (!corps.bat_id || !Array.isArray(corps.messages) || !corps.messages.length) return json({ erreur: "bat_id et messages requis" }, 400);

  const { data: bat } = await admin.from("batizy_bat").select("id, user_id, franchise").eq("id", corps.bat_id).single();
  if (!bat) return json({ erreur: "BAT inconnu" }, 404);
  if (bat.user_id !== userId) {
    const { data: estAdmin } = await admin.rpc("user_has_permission", { p_key: "manage:users" });
    if (!estAdmin) return json({ erreur: "Ce BAT n'est pas à toi" }, 403);
  }

  // règles validées : générales + franchise du dossier + règles perso de l'auteur du BAT
  const { data: regles } = await admin.from("batizy_regles").select("niveau, franchise, texte, auteur, statut");
  const applicables = (regles ?? []).filter((r) =>
    r.statut === "validee" && (r.niveau === "generale" || (r.niveau === "franchise" && bat.franchise && r.franchise && bat.franchise.toLowerCase().includes(r.franchise.toLowerCase())))
    || (r.niveau === "perso" && r.auteur === bat.user_id && r.statut !== "refusee"
      && (!r.franchise || (bat.franchise && bat.franchise.toLowerCase().includes(r.franchise.toLowerCase())))));
  const blocRegles = "## Règles validées\n" + applicables.map((r) => `- ${r.niveau === "franchise" ? `[${r.franchise}] ` : r.niveau === "perso" ? "[perso] " : ""}${r.texte}`).join("\n");

  // MÊME liste d'outils pour toutes les actions : la réflexion de l'IA est liée aux outils avec lesquels elle a été produite
  // (l'API refuse la suite d'une conversation dont la liste d'outils a changé). C'est GraphiDesk qui sait quel outil final attendre.
  const outilsFinaux = [POSER_QUESTIONS, RENDRE_PLAN, PROPOSER_REGLES];
  const client = new Anthropic({ apiKey: cle });
  const enc = new TextEncoder();

  const flux = new ReadableStream({
    async start(ctrl) {
      const envoyer = (o: unknown) => ctrl.enqueue(enc.encode(`data: ${JSON.stringify(o)}\n\n`));
      const battement = setInterval(() => ctrl.enqueue(enc.encode(`: ping\n\n`)), 10000);
      try {
        // deno-lint-ignore no-explicit-any
        const params: any = {
          model: MODELE,
          max_tokens: 32000,
          thinking: { type: "adaptive" },
          output_config: { effort: "medium" },
          system: [{ type: "text", text: SYSTEME }, { type: "text", text: blocRegles, cache_control: { type: "ephemeral", ttl: "1h" } }],
          tools: [...LECTURE, ...outilsFinaux],
          messages: avecCache(corps.messages),
        };
        // deno-lint-ignore no-explicit-any
        let message: any;
        try {
          message = await client.messages.stream(params).finalMessage();
        } catch (e) {
          // réflexion d'un tour précédent refusée (conversation commencée avec un autre réglage) : rejouée sans elle
          if (!(e instanceof Anthropic.APIError && e.status === 400 && /signature|thinking/i.test(e.message))) throw e;
          // deno-lint-ignore no-explicit-any
          const sans = corps.messages.map((m: any) => m.role !== "assistant" || !Array.isArray(m.content) ? m
            // deno-lint-ignore no-explicit-any
            : { ...m, content: m.content.filter((b: any) => b.type !== "thinking" && b.type !== "redacted_thinking") });
          message = await client.messages.stream({ ...params, messages: avecCache(sans) }).finalMessage();
        }
        // deno-lint-ignore no-explicit-any
        const u = message.usage as any;
        const montant = cout(message.model, u);
        await admin.from("batizy_usage").insert({
          user_id: userId, bat_id: bat.id, action, modele: message.model,
          input_tokens: u.input_tokens ?? 0, output_tokens: u.output_tokens ?? 0,
          cache_read_tokens: u.cache_read_input_tokens ?? 0, cache_write_tokens: u.cache_creation_input_tokens ?? 0,
          cout_usd: montant,
        });
        envoyer({ type: "graphidesk_fin", message, cout_usd: montant });
      } catch (e) {
        const texte = e instanceof Anthropic.APIError ? `API ${e.status} : ${e.message}` : String((e as Error)?.message ?? e);
        envoyer({ type: "graphidesk_erreur", erreur: texte });
      } finally {
        clearInterval(battement);
        ctrl.close();
      }
    },
  });
  return new Response(flux, { headers: { ...corsHeaders, "Content-Type": "text/event-stream", "Cache-Control": "no-cache" } });
});
