/**
 * BATizy — même famille que VérifIzy (« un logiciel dans le logiciel », losange Les Enseignistes,
 * polices Sora / Figtree, thème sombre par défaut) mais une COULEUR propre, pour ne jamais confondre
 * les deux outils (demande de Jordan, 18/11/2026) : sarcelle au lieu du bleu.
 *
 * On reprend les variables de VérifIzy (--vz-*) et on ne remplace que l'accent : tous les composants
 * partagés (CARTE, BOUTON_PRINCIPAL…) prennent la couleur de BATizy sans être dupliqués.
 */
import { useThemeVerifizy, SORA } from "@/components/verifizy/theme";

export { SORA, FIGTREE, MONO, CARTE, BOUTON_PRINCIPAL, BOUTON_SECONDAIRE, NIVEAUX } from "@/components/verifizy/theme";

const ACCENT = {
  sombre: { "--vz-accent": "#0E9384", "--vz-accent-hi": "#2ED3B7", "--bz-accent-bg": "rgba(46,211,183,0.12)", "--bz-accent-bord": "rgba(46,211,183,0.40)" },
  clair: { "--vz-accent": "#0E7C73", "--vz-accent-hi": "#0E7C73", "--bz-accent-bg": "#E6F6F3", "--bz-accent-bord": "#9ED9CF" },
} as const;

export function useThemeBatizy() {
  const t = useThemeVerifizy();
  return { ...t, variables: { ...t.variables, ...ACCENT[t.theme] } as React.CSSProperties };
}

/** Le losange Les Enseignistes, en sarcelle, avec une page de BAT (coin plié) */
export function LogoBatizy({ taille = 36 }: { taille?: number }) {
  return (
    <svg width={taille} height={taille} viewBox="0 0 40 40" role="img" aria-label="BATizy">
      <rect x="8.5" y="8.5" width="23" height="23" rx="5" transform="rotate(45 20 20)" fill="#0E9384" />
      <path d="M15 11.5h7l4 4V28a.5.5 0 0 1-.5.5h-10.5a.5.5 0 0 1-.5-.5V12a.5.5 0 0 1 .5-.5z" fill="#FFFFFF" />
      <path d="M22 11.5v4h4" fill="none" stroke="#0E9384" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M17.2 22.2l2 2 3.8-4.3" fill="none" stroke="#0E9384" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** « DossIzy » : l'Atelier, qui traite un dossier de A à Z (le BAT n'est plus qu'une étape) — nom choisi par Jordan le 25/11/2026 */
export function NomDossizy({ taille = 20 }: { taille?: number }) {
  return (
    <span style={{ ...SORA, fontWeight: 800, fontSize: taille, letterSpacing: -0.5 }}>
      Doss<span className="text-[var(--vz-accent-hi)]">Izy</span>
    </span>
  );
}

export function NomBatizy({ taille = 20 }: { taille?: number }) {
  return (
    <span style={{ ...SORA, fontWeight: 800, fontSize: taille, letterSpacing: -0.5 }}>
      BAT<span className="text-[var(--vz-accent-hi)]">izy</span>
    </span>
  );
}

/** Carte cliquable : survol, appui et focus bien visibles (le clic doit se voir) */
export const CARTE_CLIQUABLE =
  "transition-all duration-150 hover:border-[var(--vz-accent-hi)] hover:bg-[var(--vz-surface2)] active:scale-[0.985] active:bg-[var(--bz-accent-bg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vz-accent-hi)]";
/** Boutons : appui visible */
export const APPUI = "transition-transform duration-100 active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vz-accent-hi)]";

/** Pastille « source » d'une réponse pré-remplie (devis, maquette, note FP…) */
export const PASTILLE_SOURCE =
  "inline-flex items-center gap-1 rounded-md border border-[var(--bz-accent-bord)] bg-[var(--bz-accent-bg)] px-2 py-0.5 text-[12px] font-semibold text-[var(--vz-accent-hi)]";
