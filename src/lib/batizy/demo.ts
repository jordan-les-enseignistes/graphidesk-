/**
 * BATizy — données de DÉMONSTRATION de l'interface (tests 8 et 9 du 18/11/2026).
 * Rien ici n'appelle l'IA ni InDesign : c'est le parcours utilisateur, branché plus tard sur le vrai moteur
 * (plan produit par l'IA → superviseur InDesign par étapes, voir tasks/todo.md « BATizy »).
 */

export type EtatSource = "trouve" | "absent" | "a_completer";
export interface SourceBat {
  cle: string;
  nom: string;
  etat: EtatSource;
  detail: string;
}

export interface OptionReponse {
  libelle: string;
  /** légendes complètes des éléments que ce choix modifie */
  effets?: { num: string; legende: string }[];
  /** d'où vient cette réponse (devis, maquette, note FP, règle…) */
  source?: string;
}
export interface QuestionBat {
  id: string;
  titre: string;
  contexte: string;
  /** une phrase : ce qu'il faut trancher (le détail est replié sous « Dans le détail ») */
  resume?: string;
  options: OptionReponse[];
  /** réponse pré-remplie (index dans options) */
  preRemplie: number;
}

export interface ElementBat {
  num: string;
  titre: string;
  legende: string;
}

export interface AlerteMaquette {
  titre: string;
  resume?: string;
  detail: string;
}

export type EtatVersion = "en_preparation" | "genere" | "envoye" | "valide";
export interface VersionBat {
  v: number;
  date: string;
  etat: EtatVersion;
  /** V2 et suivantes : ce que le client a demandé */
  demande?: string;
  pages?: number;
}

export interface DossierBat {
  id: string;
  nom: string;
  reference: string;
  chemin: string;
  commercial: string;
  avantVT: boolean;
  sources: SourceBat[];
  questions: QuestionBat[];
  elements: ElementBat[];
  alertes: AlerteMaquette[];
  pages: { titre: string; sousTitre: string }[];
  versions: VersionBat[];
}

export const DEMO_VICHY: DossierBat = {
  id: "vichy",
  nom: "Meilleurtaux - Vichy",
  reference: "CO2610-5843",
  chemin: "Z:\\M\\MEILLEURTAUX\\VICHY",
  commercial: "Michael Renassia",
  avantVT: true,
  sources: [
    { cle: "maquette", nom: "Maquette", etat: "trouve", detail: "MAQUETTE_MEILLEUR TAUX VICHY_10eme.ai · 3 planches (façade, drapeau, enseigne)" },
    { cle: "avant", nom: "Photo avant travaux", etat: "trouve", detail: "FP\\FACADE AVANT.JPG" },
    { cle: "apres", nom: "Mise en situation", etat: "trouve", detail: "SIMULATION_MEILLEUR TAUX VICHY.psd" },
    { cle: "devis", nom: "Devis", etat: "trouve", detail: "PR2610-00058 signé le 16/10 · récupéré dans Dolibarr" },
    { cle: "vt", nom: "Visite technique", etat: "absent", detail: "Pas encore faite : dimensions provisoires" },
    { cle: "client", nom: "Fichiers client / franchiseur", etat: "trouve", detail: "Charte Carré Noir (34 p.), kit horaires, vitrophanie, devis concurrent" },
    { cle: "notes", nom: "Notes FreshProcess", etat: "a_completer", detail: "À coller, ou « Aucune note FP »" },
  ],
  questions: [
    {
      id: "drapeau", titre: "Le drapeau est-il lumineux ?",
      contexte: "Le devis signé prévoit un caisson lumineux (ajourage, plexi diffusant). La fiche de la maquette ne parle pas d'éclairage.",
      options: [{ libelle: "Lumineux, comme le devis", source: "Devis PR2610-00058" }, { libelle: "Non lumineux", source: "Fiche de la maquette" }],
      preRemplie: 0,
    },
    {
      id: "chants", titre: "Couleur des tranches des lettres boîtier",
      contexte: "Ni le devis ni la maquette ne la donnent. Le devis concurrent du client indique RAL 9011.",
      options: [{ libelle: "RAL 9011, lisses RAL 9011", source: "Devis concurrent" }, { libelle: "Noir RAL 9005", source: "Charte du drapeau" }],
      preRemplie: 0,
    },
    {
      id: "vt", titre: "Dimensions",
      contexte: "Le dossier est avant visite technique.",
      options: [{ libelle: "Provisoires : case cochée en page 1 et mention sous les légendes", source: "Règle avant VT" }, { libelle: "Définitives" }],
      preRemplie: 0,
    },
    {
      id: "kit", titre: "Kit horaires de la porte",
      contexte: "Les horaires, le téléphone et le QR code ne sont pas encore fournis.",
      options: [{ libelle: "Demander à la cliente de les vérifier ou de nous les communiquer", source: "Règle kit horaires" }, { libelle: "Rien à demander" }],
      preRemplie: 0,
    },
    {
      id: "electricite", titre: "Électricité",
      contexte: "Enseigne lumineuse ; le devis indique « Interpompier à fournir par vos soins ».",
      options: [{ libelle: "Mention arrivée électrique + interpompier à fournir", source: "Devis" }, { libelle: "Mention arrivée électrique seule" }],
      preRemplie: 0,
    },
  ],
  elements: [
    { num: "1", titre: "Enseigne suspendue", legende: "Lettres reliefs - Boîtiers - 30 mm - Lumineuses - Éclairage face avant - Tranches laquées RAL 9011 - 2056 x 200 mm (dimension provisoire) - Sur lisses RAL 9011" },
    { num: "2", titre: "Drapeau", legende: "Caisson - Double-face - 650 x 340 mm - Épaisseur 70 mm - Lumineux - Ajourage - Plexi contrecollé - Sur potence RAL 9005" },
    { num: "3", titre: "Placement Assurance Crédit", legende: "Adhésif - Teinté masse blanc - Mat - Découpe à la forme - 720 x 318 mm - Pose en extérieur" },
    { num: "4", titre: "Kit horaires", legende: "Adhésif - Teinté masse blanc - Mat - Découpe à la forme - 500 x 490 mm - Pose en extérieur - En attente des infos horaires, tél., QR code" },
    { num: "5 à 10", titre: "Vitrophanie de confidentialité", legende: "Adhésif - Teinté masse blanc - Mat - Découpe à la forme - (en attente de dimension) - Pose en extérieur, une par vitre" },
  ],
  alertes: [],
  pages: [
    { titre: "Votre bon à tirer", sousTitre: "Page 1 · informations" },
    { titre: "Avant travaux", sousTitre: "Photo de la façade" },
    { titre: "Après travaux", sousTitre: "Mise en situation" },
    { titre: "Sans déformation", sousTitre: "Maquette numérotée · zoom du kit" },
    { titre: "Zoom", sousTitre: "Enseigne suspendue" },
    { titre: "Zoom", sousTitre: "Drapeau" },
  ],
  versions: [],
};

export const DEMO_BEAUVAIS: DossierBat = {
  ...DEMO_VICHY,
  id: "beauvais",
  nom: "Centre Services - Beauvais",
  reference: "CO2607-5511",
  chemin: "Z:\\C\\CENTRE SERVICES\\BEAUVAIS",
  avantVT: false,
  alertes: [
    { titre: "La maquette est à corriger avant de générer", detail: "La porte porte « Entreprise indépendante & franchisée », alors que l'agence est une succursale (note FP)." },
  ],
  versions: [
    { v: 1, date: "2026-08-28T10:59:00", etat: "envoye", pages: 5 },
    { v: 2, date: "2026-11-18T11:22:00", etat: "genere", pages: 7, demande: "Retirer « Jardinage » et « Bricolage », mettre « Ménage » puis « Repassage » en dessous." },
  ],
};

export const DEMO_EN_COURS: { dossier: DossierBat; maj: string }[] = [
  { dossier: DEMO_BEAUVAIS, maj: "2026-11-18T11:22:00" },
  { dossier: { ...DEMO_VICHY, versions: [{ v: 1, date: "2026-11-18T12:15:00", etat: "genere", pages: 6 }] }, maj: "2026-11-18T12:15:00" },
];

/** Étapes de génération, telles que le superviseur les annonce */
export const ETAPES_GENERATION = [
  "Gabarit et page 1",
  "Avant travaux",
  "Après travaux",
  "Sans déformation",
  "Zoom enseigne",
  "Zoom drapeau",
  "Finition et enregistrement",
];
