/**
 * Texte de DossIzy avec ses liens cliquables (ouverts dans le navigateur par défaut) et coupés au besoin : une longue adresse
 * (Google Maps…) ne sort plus du cadre (Jordan, 27/11/2026).
 */
import { Fragment } from "react";

const URL = /https?:\/\/[^\s<>"«»]+/g;

/** La ponctuation qui suit une adresse dans une phrase n'en fait pas partie (« (lien : https://…). ») ; une parenthèse fermante
 *  reste si l'adresse en ouvre une */
function nettoyer(u: string): string {
  let s = u;
  for (;;) {
    const d = s.slice(-1);
    if (".,;:!?]'»".includes(d) || (d === ")" && (s.match(/\(/g)?.length ?? 0) < (s.match(/\)/g)?.length ?? 0))) s = s.slice(0, -1);
    else return s;
  }
}

export async function ouvrirLien(url: string) {
  try {
    const { open } = await import("@tauri-apps/plugin-shell");
    await open(url);
  } catch {
    window.open(url, "_blank", "noopener");
  }
}

export function TexteLiens({ texte }: { texte: string }) {
  const morceaux: Array<{ lien: boolean; t: string }> = [];
  let i = 0;
  for (const m of texte.matchAll(URL)) {
    const u = nettoyer(m[0]);
    const debut = m.index ?? 0;
    if (debut > i) morceaux.push({ lien: false, t: texte.slice(i, debut) });
    morceaux.push({ lien: true, t: u });
    i = debut + u.length;
  }
  if (i < texte.length) morceaux.push({ lien: false, t: texte.slice(i) });
  return (
    <>
      {morceaux.map((m, k) => m.lien ? (
        <a key={k} href={m.t} title="Ouvrir dans le navigateur" onClick={(e) => { e.preventDefault(); void ouvrirLien(m.t); }}
          className="break-all text-[var(--vz-accent-hi)] underline underline-offset-2 hover:brightness-125 cursor-pointer">{m.t}</a>
      ) : <Fragment key={k}>{m.t}</Fragment>)}
    </>
  );
}
