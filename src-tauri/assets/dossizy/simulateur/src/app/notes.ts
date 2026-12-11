// ============================================================
// Notes des testeurs : clic droit N'IMPORTE OÙ → « Laisser une note »
// ============================================================
// - l'endroit visé est nommé tout seul (panneau › étape › champ › bouton, fenêtre,
//   barre de la scène, scène 3D et l'enseigne sous la souris…) ;
// - une capture de l'écran, avec un repère à l'endroit du clic, accompagne la note ;
// - l'onglet « Retours » liste toutes les notes (visibles par tous les testeurs) ;
//   seul le responsable des essais (lien avec ?cle=…, retenu ensuite) change les
//   statuts, répond et supprime.
// Maj + clic droit : menu habituel du navigateur (copier, coller…).
// Serveur : serveur/_worker.js (Cloudflare Pages + base D1).
import { domToCanvas } from 'modern-screenshot';

export interface BrancheNotes {
  /** Description de ce qui se trouve sous ce point de la scène 3D (pixels CSS dans la toile) */
  decrireScene(x: number, y: number): string;
  /** Image de la scène 3D telle qu'affichée (data URL), rendue à l'instant */
  imageScene(): string;
  /** Petit contexte joint à la note (étape, vue, version…) */
  contexte(): Record<string, unknown>;
}

type Statut = 'nouveau' | 'en_cours' | 'fait' | 'refuse';
interface Note {
  id: number;
  cree: string;
  cible: string;
  commentaire: string;
  contexte: Record<string, unknown>;
  statut: Statut;
  reponse: string;
  modifie: string | null;
  aImage: boolean;
}

const STATUTS: { v: Statut; libelle: string }[] = [
  { v: 'nouveau', libelle: 'Nouveau' },
  { v: 'en_cours', libelle: 'En cours' },
  { v: 'fait', libelle: 'Fait' },
  { v: 'refuse', libelle: 'Refusé' },
];
const libelleStatut = (s: Statut) => STATUTS.find((x) => x.v === s)?.libelle ?? s;

// Sur le PC (serveur de travail 5197, version figée 5199), les notes partent vers la version en ligne :
// tout le monde écrit dans le même tableau.
const EN_LIGNE = 'https://simulateur-enseigne.pages.dev';
const API = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && ['5197', '5199'].includes(location.port) ? EN_LIGNE + '/api' : '/api';
const CLE_STOCKAGE = 'simulateur-cle-retours';

function lireCle(): string {
  try {
    return localStorage.getItem(CLE_STOCKAGE) ?? '';
  } catch {
    return '';
  }
}
function ecrireCle(cle: string): void {
  try {
    if (cle) localStorage.setItem(CLE_STOCKAGE, cle);
    else localStorage.removeItem(CLE_STOCKAGE);
  } catch {
    // stockage bloqué : la clé ne sera simplement pas retenue
  }
}

function el<K extends keyof HTMLElementTagNameMap>(nom: K, props: Record<string, unknown> = {}, ...enfants: (Node | string | null | false)[]): HTMLElementTagNameMap[K] {
  const n = document.createElement(nom);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'class') n.className = String(v);
    else if (k in n && k !== 'list') (n as unknown as Record<string, unknown>)[k] = v;
    else n.setAttribute(k, String(v));
  }
  for (const e of enfants) if (e !== null && e !== false) n.append(e);
  return n;
}

const propre = (t: string | null | undefined, max = 70): string => {
  const s = (t ?? '').replace(/\s+/g, ' ').trim();
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
};

// ---------- nommer l'endroit visé ----------

const ELEMENTS = 'button, a, input, select, textarea, label, summary, [role="button"], [role="tab"], .puce, .pastille, .modele, .police, .reponse, .eclairage, .vignette, .page, img, svg, canvas, h1, h2, h3, p, li';

function nomElement(n: Element): string {
  const h = n as HTMLElement;
  const attr = h.getAttribute('aria-label') || h.getAttribute('title');
  if (n instanceof HTMLInputElement) {
    const type = n.type;
    if (type === 'checkbox' || type === 'radio') return `Case « ${propre(n.closest('label')?.textContent || attr || n.value)} »`;
    if (type === 'range') return `Curseur${attr ? ` « ${propre(attr)} »` : ''}`;
    if (type === 'file') return 'Choix de fichier';
    if (type === 'color') return 'Choix de couleur';
    return `Zone de saisie${attr || n.placeholder ? ` « ${propre(attr || n.placeholder)} »` : ''}`;
  }
  if (n instanceof HTMLTextAreaElement) return `Zone de texte${n.placeholder ? ` « ${propre(n.placeholder)} »` : ''}`;
  if (n instanceof HTMLSelectElement) return `Liste « ${propre(n.selectedOptions[0]?.textContent || attr)} »`;
  const affiche = propre(h.innerText ?? h.textContent);
  const texte = affiche && affiche.length <= 60 ? affiche : propre(attr || affiche || (n as HTMLImageElement).alt);
  const tag = n.tagName.toLowerCase();
  if (tag === 'button' || h.getAttribute('role') === 'button' || tag === 'summary') return texte ? `Bouton « ${texte} »` : 'Bouton (icône)';
  if (tag === 'a') return `Lien « ${texte} »`;
  if (tag === 'img' || tag === 'svg' || tag === 'canvas') return texte ? `Illustration « ${texte} »` : 'Illustration';
  if (/^h[1-3]$/.test(tag)) return `Titre « ${texte} »`;
  if (tag === 'p' || tag === 'li' || tag === 'label') return texte ? `Texte « ${propre(texte, 50)} »` : 'Texte';
  return texte ? `« ${texte} »` : '';
}

function decrire(cible: Element, x: number, y: number, branche: BrancheNotes): string {
  const morceaux: string[] = [];
  const toile = document.getElementById('toile');
  if (cible.closest('#cadre') && toile && !cible.closest('button, a')) {
    const r = toile.getBoundingClientRect();
    return branche.decrireScene(x - r.left, y - r.top);
  }
  const fenetre = cible.closest('.fenetre, [role="dialog"]');
  if (fenetre && !fenetre.closest('#notes-couche')) morceaux.push(`Fenêtre « ${propre(fenetre.querySelector('h2')?.textContent || fenetre.getAttribute('aria-label') || '')} »`);
  else if (cible.closest('#notes-couche, #notes-menu')) morceaux.push('Retours');
  else if (cible.closest('#panneau')) {
    morceaux.push('Panneau');
    if (cible.closest('#panneau header')) morceaux.push('En-tête');
    else if (cible.closest('.enseignes')) morceaux.push('Liste des enseignes');
    else if (cible.closest('.etapes')) morceaux.push('Étapes');
    else if (cible.closest('footer')) morceaux.push('Bas du panneau');
    else {
      const etape = document.querySelector('#panneau section.contenu > h2')?.textContent;
      if (etape) morceaux.push(`Étape « ${propre(etape)} »`);
    }
  } else if (cible.closest('#barre')) morceaux.push('Barre sous la scène');
  else if (cible.closest('#historique')) morceaux.push('Annuler / rétablir');
  else if (cible.closest('#nouvelle-version')) morceaux.push('Bandeau « nouvelle version »');
  else if (cible.closest('#scene')) morceaux.push('Scène');
  const champ = cible.closest('.champ')?.querySelector('.titre-champ')?.textContent;
  if (champ) morceaux.push(`Réglage « ${propre(champ)} »`);
  const element = cible.closest(ELEMENTS);
  const nom = element ? nomElement(element) : '';
  if (nom && !morceaux.some((m) => m.includes(nom))) morceaux.push(nom);
  return morceaux.filter(Boolean).join(' › ') || 'Page';
}

// ---------- capture d'écran ----------

async function capturer(x: number, y: number, branche: BrancheNotes): Promise<string> {
  const toile = document.getElementById('toile') as HTMLCanvasElement | null;
  // la toile 3D ne garde pas son image entre deux rendus : on la remplace, le temps de la capture,
  // par une image rendue à l'instant (sinon elle sortirait noire)
  let remplacante: HTMLImageElement | null = null;
  if (toile) {
    try {
      // posée juste après la toile, à sa place exacte : ce qui la recouvre (barre, aide…) reste devant
      remplacante = el('img', { src: branche.imageScene(), alt: '' });
      Object.assign(remplacante.style, { position: 'absolute', left: toile.offsetLeft + 'px', top: toile.offsetTop + 'px', width: toile.offsetWidth + 'px', height: toile.offsetHeight + 'px', pointerEvents: 'none' });
      await remplacante.decode();
      toile.after(remplacante);
      toile.style.visibility = 'hidden';
    } catch {
      remplacante = null;
    }
  }
  try {
    const L = window.innerWidth;
    const H = window.innerHeight;
    const echelle = Math.min(1, 1600 / L);
    const c = await domToCanvas(document.body, {
      width: L,
      height: H,
      scale: echelle,
      backgroundColor: '#101216',
      filter: (n) => !(n instanceof HTMLElement && (n.id === 'notes-menu' || n.id === 'notes-couche')),
      // la copie de la page perd ce qui a été tapé ou coché (seuls les attributs survivent) : on le réécrit
      onCloneEachNode: (n) => {
        if (n instanceof HTMLTextAreaElement) n.textContent = n.value || n.getAttribute('value') || '';
        else if (n instanceof HTMLInputElement) {
          n.setAttribute('value', n.value);
          n.toggleAttribute('checked', n.checked);
        } else if (n instanceof HTMLSelectElement) {
          const v = n.getAttribute('value') ?? n.value;
          for (const o of Array.from(n.options)) o.toggleAttribute('selected', o.value === v);
        }
      },
    });
    // repère : l'endroit exact du clic droit
    const g = c.getContext('2d')!;
    const k = c.width / L;
    g.lineWidth = 4 * k;
    g.strokeStyle = '#ffffff';
    g.beginPath();
    g.arc(x * k, y * k, 17 * k, 0, Math.PI * 2);
    g.stroke();
    g.lineWidth = 2.5 * k;
    g.strokeStyle = '#e8552d';
    g.beginPath();
    g.arc(x * k, y * k, 17 * k, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = '#e8552d';
    g.beginPath();
    g.arc(x * k, y * k, 3.5 * k, 0, Math.PI * 2);
    g.fill();
    return c.toDataURL('image/jpeg', 0.82);
  } finally {
    if (toile) toile.style.visibility = '';
    remplacante?.remove();
  }
}

// ---------- échanges avec le serveur ----------

async function appeler<T>(chemin: string, options: RequestInit = {}): Promise<T> {
  const cle = lireCle();
  const r = await fetch(API + chemin, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(cle ? { 'X-Cle': cle } : {}), ...(options.headers ?? {}) },
  });
  const corps = (await r.json().catch(() => ({}))) as T & { erreur?: string };
  if (!r.ok) throw new Error(corps.erreur || `Le serveur des notes a répondu ${r.status}.`);
  return corps;
}

// ---------- installation ----------

export function installerNotes(branche: BrancheNotes): void {
  let menu: HTMLElement | null = null;
  let admin = false;
  let nbNotes = 0;

  const couche = el('div', { id: 'notes-couche' });
  document.body.appendChild(couche);
  const bouton = el('button', { type: 'button', id: 'notes-bouton', title: 'Toutes les notes laissées par les testeurs', onclick: () => void ouvrirRetours() }, 'Retours');
  document.body.appendChild(bouton);
  const majBouton = () => {
    bouton.textContent = nbNotes ? `Retours (${nbNotes})` : 'Retours';
  };

  const signaler = (message: string) => {
    const t = document.getElementById('toast');
    if (!t) return;
    t.textContent = message;
    t.classList.add('visible');
    window.setTimeout(() => t.classList.remove('visible'), 4200);
  };

  // clé du responsable : arrivée par ?cle=…, retenue ensuite, retirée de l'adresse affichée
  const q = new URLSearchParams(location.search);
  if (q.has('cle')) {
    ecrireCle(q.get('cle') ?? '');
    q.delete('cle');
    const reste = q.toString();
    history.replaceState(null, '', location.pathname + (reste ? '?' + reste : '') + location.hash);
  }
  if (lireCle()) {
    appeler('/admin')
      .then(() => {
        admin = true;
        bouton.classList.add('admin');
      })
      .catch(() => ecrireCle(''));
  }
  appeler<{ notes: Note[] }>('/notes')
    .then((r) => {
      nbNotes = r.notes.length;
      majBouton();
    })
    .catch(() => undefined);

  // ---- menu du clic droit ----
  const fermerMenu = () => {
    menu?.remove();
    menu = null;
  };
  document.addEventListener(
    'contextmenu',
    (ev) => {
      if (ev.shiftKey) return; // Maj + clic droit : menu habituel
      if (couche.classList.contains('visible') && (ev.target as Element).closest('#notes-couche')) return; // dans l'onglet Retours / la fiche : menu habituel (copier…)
      ev.preventDefault();
      ev.stopPropagation();
      fermerMenu();
      const x = ev.clientX;
      const y = ev.clientY;
      const cible = decrire(ev.target as Element, x, y, branche);
      menu = el(
        'div',
        { id: 'notes-menu', role: 'menu' },
        el('div', { class: 'cible' }, cible),
        el('button', { type: 'button', role: 'menuitem', class: 'principal', onclick: () => { fermerMenu(); void nouvelleNote(cible, x, y); } }, 'Laisser une note ici'),
        el('button', { type: 'button', role: 'menuitem', onclick: () => { fermerMenu(); void ouvrirRetours(); } }, 'Voir tous les retours'),
        el('div', { class: 'astuce' }, 'Maj + clic droit : menu habituel')
      );
      document.body.appendChild(menu);
      const r = menu.getBoundingClientRect();
      menu.style.left = Math.max(6, Math.min(x, window.innerWidth - r.width - 6)) + 'px';
      menu.style.top = Math.max(6, Math.min(y, window.innerHeight - r.height - 6)) + 'px';
      (menu.querySelector('button') as HTMLButtonElement).focus();
    },
    true
  );
  document.addEventListener('pointerdown', (ev) => {
    if (menu && !(ev.target as Element).closest('#notes-menu')) fermerMenu();
  }, true);
  window.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape') return;
    if (menu) fermerMenu();
    else if (couche.classList.contains('visible')) fermerCouche();
  });
  window.addEventListener('blur', fermerMenu);

  const fermerCouche = () => {
    couche.classList.remove('visible');
    couche.replaceChildren();
  };
  couche.addEventListener('pointerdown', (ev) => {
    if (ev.target === couche) fermerCouche();
  });

  // ---- nouvelle note ----
  async function nouvelleNote(cible: string, x: number, y: number): Promise<void> {
    let image = '';
    try {
      image = await capturer(x, y, branche);
    } catch (e) {
      console.warn('NOTES capture', e);
    }
    const champCible = el('input', { type: 'text', value: cible, maxLength: 300 });
    const champTexte = el('textarea', { rows: 5, maxLength: 4000, placeholder: 'Ce qui ne va pas, ce qui manque, ce que vous attendiez…' });
    const envoyer = el('button', { type: 'button', class: 'principal' }, 'Envoyer la note');
    const statut = el('p', { class: 'statut-envoi' });
    envoyer.onclick = async () => {
      const commentaire = champTexte.value.trim();
      if (!commentaire) {
        statut.textContent = 'Écrivez votre remarque avant d’envoyer.';
        champTexte.focus();
        return;
      }
      envoyer.disabled = true;
      statut.textContent = 'Envoi…';
      try {
        await appeler('/notes', { method: 'POST', body: JSON.stringify({ cible: champCible.value, commentaire, image, contexte: branche.contexte() }) });
        nbNotes++;
        majBouton();
        fermerCouche();
        signaler('Merci, votre note est envoyée.');
      } catch (e) {
        envoyer.disabled = false;
        statut.textContent = (e instanceof Error ? e.message : String(e)) + ' Réessayez dans un instant.';
      }
    };
    couche.replaceChildren(
      el(
        'div',
        { class: 'notes-fenetre fiche', role: 'dialog', 'aria-label': 'Laisser une note' },
        el('h2', {}, 'Laisser une note'),
        el('label', { class: 'etiquette' }, 'Endroit', champCible),
        el('label', { class: 'etiquette' }, 'Votre remarque', champTexte),
        image ? el('div', { class: 'apercu' }, el('img', { src: image, alt: 'Capture de l’écran au moment du clic' }), el('span', {}, 'Capture jointe automatiquement')) : el('p', { class: 'aide' }, 'La capture d’écran n’a pas pu être faite ; la note partira sans image.'),
        statut,
        el('div', { class: 'actions' }, el('button', { type: 'button', class: 'secondaire', onclick: fermerCouche }, 'Annuler'), envoyer)
      )
    );
    couche.classList.add('visible');
    champTexte.focus();
  }

  // ---- onglet Retours ----
  let filtre: Statut | 'tous' = 'tous';
  async function ouvrirRetours(): Promise<void> {
    couche.replaceChildren(el('div', { class: 'notes-fenetre retours' }, el('p', { class: 'aide' }, 'Chargement des retours…')));
    couche.classList.add('visible');
    let notes: Note[];
    try {
      notes = (await appeler<{ notes: Note[] }>('/notes')).notes;
    } catch (e) {
      couche.replaceChildren(el('div', { class: 'notes-fenetre retours' }, el('h2', {}, 'Retours'), el('p', { class: 'aide' }, e instanceof Error ? e.message : String(e)), el('div', { class: 'actions' }, el('button', { type: 'button', class: 'secondaire', onclick: fermerCouche }, 'Fermer'))));
      return;
    }
    nbNotes = notes.length;
    majBouton();
    dessinerRetours(notes);
  }

  function dessinerRetours(notes: Note[]): void {
    const compte = (s: Statut | 'tous') => (s === 'tous' ? notes.length : notes.filter((n) => n.statut === s).length);
    const visibles = filtre === 'tous' ? notes : notes.filter((n) => n.statut === filtre);
    const filtres = el(
      'div',
      { class: 'filtres' },
      ...[{ v: 'tous' as const, libelle: 'Toutes' }, ...STATUTS].map((f) =>
        el('button', { type: 'button', class: filtre === f.v ? 'actif' : '', onclick: () => { filtre = f.v; dessinerRetours(notes); } }, `${f.libelle} (${compte(f.v)})`)
      )
    );
    const lignes = visibles.map((n) => {
      const date = new Date(n.cree);
      const quand = `${date.toLocaleDateString('fr-FR')} ${date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
      const image = n.aImage
        ? el('a', { href: `${API}/notes/${n.id}/image`, target: '_blank', rel: 'noopener', title: 'Ouvrir la capture en grand' }, el('img', { src: `${API}/notes/${n.id}/image`, alt: 'Capture', loading: 'lazy' }))
        : el('span', { class: 'aide' }, '—');
      let celluleStatut: HTMLElement;
      let celluleReponse: HTMLElement;
      if (admin) {
        const choix = el('select', { 'aria-label': 'Statut' }, ...STATUTS.map((s) => el('option', { value: s.v, selected: s.v === n.statut }, s.libelle)));
        choix.onchange = async () => {
          try {
            await appeler(`/notes/${n.id}`, { method: 'PATCH', body: JSON.stringify({ statut: choix.value }) });
            n.statut = choix.value as Statut;
            dessinerRetours(notes);
          } catch (e) {
            signaler(e instanceof Error ? e.message : String(e));
          }
        };
        celluleStatut = el('td', {}, choix);
        const reponse = el('textarea', { rows: 2, value: n.reponse, placeholder: 'Réponse (visible par tous)' });
        reponse.onchange = async () => {
          try {
            await appeler(`/notes/${n.id}`, { method: 'PATCH', body: JSON.stringify({ reponse: reponse.value }) });
            n.reponse = reponse.value;
            reponse.classList.add('enregistre');
            window.setTimeout(() => reponse.classList.remove('enregistre'), 1200);
          } catch (e) {
            signaler(e instanceof Error ? e.message : String(e));
          }
        };
        const supprimer = el('button', { type: 'button', class: 'supprimer', title: 'Supprimer définitivement cette note' }, 'Supprimer');
        supprimer.onclick = async () => {
          if (supprimer.dataset.confirmer !== '1') {
            supprimer.dataset.confirmer = '1';
            supprimer.textContent = 'Confirmer ?';
            window.setTimeout(() => { supprimer.dataset.confirmer = ''; supprimer.textContent = 'Supprimer'; }, 3000);
            return;
          }
          try {
            await appeler(`/notes/${n.id}`, { method: 'DELETE' });
            notes.splice(notes.indexOf(n), 1);
            nbNotes = notes.length;
            majBouton();
            dessinerRetours(notes);
          } catch (e) {
            signaler(e instanceof Error ? e.message : String(e));
          }
        };
        celluleReponse = el('td', {}, reponse, supprimer);
      } else {
        celluleStatut = el('td', {}, el('span', { class: `etat ${n.statut}` }, libelleStatut(n.statut)));
        celluleReponse = el('td', {}, n.reponse || el('span', { class: 'aide' }, '—'));
      }
      return el(
        'tr',
        { class: n.statut, 'data-id': n.id },
        el('td', { class: 'num' }, `#${n.id}`, el('br'), el('span', { class: 'aide' }, quand)),
        el('td', { class: 'endroit' }, n.cible),
        el('td', { class: 'remarque' }, n.commentaire),
        el('td', { class: 'capture' }, image),
        celluleStatut,
        celluleReponse
      );
    });
    const exporter = admin
      ? el('button', { type: 'button', class: 'secondaire', onclick: () => exporterCsv(notes) }, 'Exporter (tableur)')
      : null;
    couche.replaceChildren(
      el(
        'div',
        { class: 'notes-fenetre retours', role: 'dialog', 'aria-label': 'Retours des testeurs' },
        el(
          'div',
          { class: 'entete' },
          el('h2', {}, 'Retours des testeurs'),
          el('p', { class: 'aide' }, admin ? 'Vous gérez les retours : statut, réponse et suppression.' : 'Clic droit n’importe où dans le simulateur pour laisser une note.'),
          el('div', { class: 'actions' }, exporter, el('button', { type: 'button', class: 'secondaire', onclick: () => void ouvrirRetours() }, 'Actualiser'), el('button', { type: 'button', class: 'principal', onclick: fermerCouche }, 'Fermer'))
        ),
        filtres,
        visibles.length
          ? el(
              'div',
              { class: 'tableau' },
              el(
                'table',
                {},
                el('thead', {}, el('tr', {}, ...['N°', 'Endroit', 'Remarque', 'Capture', 'Statut', 'Réponse'].map((t) => el('th', {}, t)))),
                el('tbody', {}, ...lignes)
              )
            )
          : el('p', { class: 'aide vide' }, notes.length ? 'Aucune note avec ce statut.' : 'Aucune note pour l’instant. Faites un clic droit n’importe où dans le simulateur pour en laisser une.')
      )
    );
    couche.classList.add('visible');
  }

  function exporterCsv(notes: Note[]): void {
    const champ = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lignes = [['N°', 'Date', 'Endroit', 'Remarque', 'Statut', 'Réponse', 'Capture'].map(champ).join(';')];
    for (const n of notes) lignes.push([n.id, new Date(n.cree).toLocaleString('fr-FR'), n.cible, n.commentaire, libelleStatut(n.statut), n.reponse, n.aImage ? `${API.startsWith('http') ? API : location.origin + API}/notes/${n.id}/image` : ''].map(champ).join(';'));
    const blob = new Blob(['﻿' + lignes.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'retours-simulateur.csv';
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
}
