// ============================================================
// Gestes sur l'image
// ============================================================
// Vue neutre  : on tourne LIBREMENT autour de l'enseigne en restant appuyé
//               (de côté, de dos), la molette zoome. Avec plusieurs enseignes,
//               on déplace celle qu'on attrape.
// Ma photo    : on déplace l'enseigne et on l'agrandit par les coins
//               (proportions conservées). Tant que le mur n'a pas été aligné
//               sur la façade, on peut aussi la faire pivoter et ORIENTER LE
//               MUR par les barres jaunes. Une fois le mur aligné par 4
//               points, l'enseigne suit le mur : il ne reste que déplacer et
//               agrandir (une poignée de rotation ferait perdre l'alignement).
// Aligner     : 4 points à poser sur un rectangle de la façade ; ils sont
//               retenus, mur par mur.
// L'enseigne reste toujours un objet rigide : jamais de déformation libre.
import type { Calque, Moteur } from '../core/scene/Moteur';

type Mode = 'orbite' | 'deplacer' | 'echelle' | 'rotation' | 'lacet' | 'tangage';
const NS = 'http://www.w3.org/2000/svg';
const XHTML = 'http://www.w3.org/1999/xhtml';

export interface CibleGestes {
  moteur: Moteur;
  calques(): Calque[];
  selection(): number;
  selectionner(id: number): void;
  rendre(): void;
  /** fin d'un geste (historique, panneau) */
  finGeste?(): void;
  /** le client vient de peindre (ou d'effacer sa peinture) : la barre doit suivre */
  peinture?(): void;
}

export interface Gestes {
  /** entre dans le mode « Aligner sur ma façade » ou en sort ; renvoie l'état */
  aligner(actif?: boolean): boolean;
  alignementActif(): boolean;
  /** pose les 4 points d'alignement (pixels de l'image) */
  poserPoints(points: { x: number; y: number }[]): boolean;
  /** entre dans le mode « Effacer une ancienne enseigne » (on la recouvre au pinceau) ou en sort */
  effacement(actif?: boolean): boolean;
  effacementActif(): boolean;
  /** règle (ou lit) le rayon du pinceau, en pixels de l'écran */
  taillePinceau(rayon?: number): number;
  /** ce que le client a peint (même cadrage que l'image), ou null s'il n'a rien peint */
  masquePeint(): HTMLCanvasElement | null;
  viderMasque(): void;
  /** un geste est-il en cours (bouton enfoncé) ? */
  enCours(): boolean;
  redessiner(): void;
}

type P2 = { x: number; y: number };

/** Remet 4 points dans l'ordre haut-gauche, haut-droit, bas-droit, bas-gauche, où qu'on les ait glissés */
function ordonner(points: P2[]): P2[] {
  const cx = points.reduce((s, q) => s + q.x, 0) / 4;
  const cy = points.reduce((s, q) => s + q.y, 0) / 4;
  const tour = [...points].sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
  // dans le sens des aiguilles d'une montre (y vers le bas) ; on part du coin le plus « en haut à gauche »
  let depart = 0;
  for (let i = 1; i < 4; i++) if (tour[i].x + tour[i].y < tour[depart].x + tour[depart].y) depart = i;
  return [0, 1, 2, 3].map((i) => tour[(depart + i) % 4]);
}

export function installerGestes(c: CibleGestes, calqueSvg: SVGSVGElement): Gestes {
  const moteur = c.moteur;
  const toile = moteur.canvas;
  let geste: null | {
    mode: Mode;
    calque: Calque | null;
    x0: number;
    y0: number;
    xPrec: number;
    yPrec: number;
    depart: { x: number; y: number; echelle: number; rotation: number; lacet: number; tangage: number };
    decalage: { x: number; y: number };
    centre: { x: number; y: number };
    signe: number;
    bouge: boolean;
  } = null;
  let alignement: P2[] | null = null;
  let alignementValide = true;
  /** mode « effacer » : le client recouvre l'ancienne enseigne au pinceau, sur un calque posé sur l'image */
  let effacement = false;
  let voile: HTMLCanvasElement | null = null;
  let rayonPinceau = 24;
  let peint = false;
  let aPeint = false;
  let dernier: P2 | null = null;
  let curseur: P2 | null = null;
  const preparerVoile = () => {
    const r = toile.getBoundingClientRect();
    if (!voile) {
      voile = document.createElement('canvas');
      voile.id = 'voile-efface';
      toile.parentElement?.insertBefore(voile, toile.nextSibling);
    }
    if (voile.width !== Math.round(r.width) || voile.height !== Math.round(r.height)) {
      voile.width = Math.round(r.width);
      voile.height = Math.round(r.height);
      aPeint = false;
    }
    voile.style.display = '';
  };
  const peindre = (de: P2, a: P2) => {
    const ctx = voile?.getContext('2d');
    if (!ctx) return;
    ctx.strokeStyle = '#ffc42e';
    ctx.fillStyle = '#ffc42e';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = rayonPinceau * 2;
    ctx.beginPath();
    ctx.moveTo(de.x, de.y);
    ctx.lineTo(a.x, a.y);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(a.x, a.y, rayonPinceau, 0, Math.PI * 2);
    ctx.fill();
    aPeint = true;
  };
  let coinTenu = -1;
  let enAttente = false;
  const demander = () => {
    if (enAttente) return;
    enAttente = true;
    requestAnimationFrame(() => {
      enAttente = false;
      c.rendre();
    });
  };
  const selection = () => c.calques().find((k) => k.id === c.selection()) ?? null;
  const pivot = () => selection()?.placement ?? c.calques()[0]?.placement;

  function coins(k: Calque): P2[] {
    const b = k.enseigne.boite;
    const p = k.placement;
    const cos = Math.cos(p.rotation);
    const sin = Math.sin(p.rotation);
    const marge = Math.max(b.maxX - b.minX, b.maxY - b.minY) * 0.03;
    return [
      [b.minX - marge, b.minY - marge],
      [b.maxX + marge, b.minY - marge],
      [b.maxX + marge, b.maxY + marge],
      [b.minX - marge, b.maxY + marge],
    ].map(([x, y]) => ({ x: p.x + (x * cos - y * sin) * p.echelle, y: p.y + (x * sin + y * cos) * p.echelle }));
  }

  function dans(k: Calque, m: P2): boolean {
    const p = k.placement;
    const cos = Math.cos(-p.rotation);
    const sin = Math.sin(-p.rotation);
    const dx = (m.x - p.x) / p.echelle;
    const dy = (m.y - p.y) / p.echelle;
    const x = dx * cos - dy * sin;
    const y = dx * sin + dy * cos;
    const b = k.enseigne.boite;
    // une enseigne qui avance loin du mur (drapeau) s'attrape aussi par son volume
    const large = Math.max(0, (k.enseigne.profondeurMm - (b.maxX - b.minX)) / 2);
    return x >= b.minX - large && x <= b.maxX + large && y >= b.minY && y <= b.maxY;
  }

  const el = (nom: string, attrs: Record<string, string>) => {
    const e = document.createElementNS(NS, nom);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    return e;
  };

  function dessinerAlignement(pts: P2[]): void {
    const couleur = alignementValide ? '#ffc42e' : '#ff6b57';
    calqueSvg.appendChild(el('polygon', { points: pts.map((q) => q.x + ',' + q.y).join(' '), fill: alignementValide ? 'rgba(255,196,46,0.16)' : 'rgba(255,107,87,0.18)', stroke: couleur, 'stroke-width': '2' }));
    // le mode d'emploi, DANS le cadre (ou juste dessous s'il est trop petit)
    const xs = pts.map((q) => q.x);
    const ys = pts.map((q) => q.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const r = toile.getBoundingClientRect();
    const dedans = maxX - minX > 250 && maxY - minY > 120;
    const largeur = dedans ? Math.min(340, maxX - minX - 44) : Math.min(340, r.width - 24);
    const hauteur = 96;
    const cx = xs.reduce((s, v) => s + v, 0) / 4;
    const cy = ys.reduce((s, v) => s + v, 0) / 4;
    const x = Math.max(8, Math.min(r.width - largeur - 8, cx - largeur / 2));
    let y = dedans ? cy - hauteur / 2 : maxY + 22;
    if (!dedans && y + hauteur > r.height - 70) y = Math.max(8, minY - hauteur - 22);
    const cadre = el('foreignObject', { x: String(x), y: String(y), width: String(largeur), height: String(hauteur), style: 'pointer-events:none;overflow:visible' });
    const texte = document.createElementNS(XHTML, 'div');
    texte.setAttribute('class', 'mode-emploi' + (alignementValide ? '' : ' erreur'));
    const titre = document.createElementNS(XHTML, 'strong');
    titre.textContent = alignementValide ? 'Glissez les 4 points sur les 4 coins d’un rectangle de votre façade' : 'Ces 4 points ne dessinent pas un rectangle vu de face';
    const detail = document.createElementNS(XHTML, 'span');
    detail.textContent = alignementValide ? 'Une vitrine, une porte, une fenêtre, un panneau… L’enseigne prendra la même perspective.' : 'Replacez-les sur les 4 coins d’une vitrine, d’une porte ou d’une fenêtre.';
    texte.append(titre, detail);
    cadre.appendChild(texte);
    calqueSvg.appendChild(cadre);
    pts.forEach((q, i) => {
      const rond = el('circle', { cx: String(q.x), cy: String(q.y), r: '12', fill: couleur, stroke: '#14161a', 'stroke-width': '2', class: 'poignee', style: 'cursor:grab' });
      rond.dataset.coin = String(i);
      calqueSvg.appendChild(rond);
      const t = el('text', { x: String(q.x), y: String(q.y + 4), 'text-anchor': 'middle', 'font-size': '11', 'font-weight': '700', fill: '#14161a', style: 'pointer-events:none' });
      t.textContent = String(i + 1);
      calqueSvg.appendChild(t);
    });
  }

  function redessiner(): void {
    while (calqueSvg.firstChild) calqueSvg.removeChild(calqueSvg.firstChild);
    if (alignement) {
      dessinerAlignement(alignement);
      return;
    }
    if (effacement) {
      const r = toile.getBoundingClientRect();
      if (curseur) calqueSvg.appendChild(el('circle', { cx: String(curseur.x), cy: String(curseur.y), r: String(rayonPinceau), fill: 'rgba(255,196,46,0.18)', stroke: '#ffffff', 'stroke-width': '1.5', style: 'pointer-events:none;filter:drop-shadow(0 0 1px rgba(0,0,0,.9))' }));
      if (!aPeint) {
        const largeur = Math.min(380, r.width - 24);
        const cadre = el('foreignObject', { x: String((r.width - largeur) / 2), y: String(Math.max(60, r.height * 0.1)), width: String(largeur), height: '110', style: 'pointer-events:none;overflow:visible' });
        const texte = document.createElementNS(XHTML, 'div');
        texte.setAttribute('class', 'mode-emploi');
        const titre = document.createElementNS(XHTML, 'strong');
        titre.textContent = 'Passez le pinceau sur l’ancienne enseigne';
        const detail = document.createElementNS(XHTML, 'span');
        detail.textContent = 'Recouvrez-la en entier, sans déborder sur une porte ou une fenêtre. Elle sera remplacée par la matière du mur (résultat approximatif).';
        texte.append(titre, detail);
        cadre.appendChild(texte);
        calqueSvg.appendChild(cadre);
      }
      return;
    }
    const k = selection();
    const photo = moteur.enModePhoto;
    if (!k || !k.visible || (!photo && c.calques().length < 2)) return;
    if (photo) moteur.activerMur(moteur.murDe(k));
    const e = coins(k).map((q) => moteur.versEcran(q.x, q.y));
    calqueSvg.appendChild(el('polygon', { points: e.map((q) => `${q.x},${q.y}`).join(' '), fill: 'none', stroke: '#ffffff', 'stroke-width': '1.5', 'stroke-dasharray': '6 5', style: 'filter:drop-shadow(0 0 1px rgba(0,0,0,.9))' }));

    // Les poignées se posent sur un cadre d'au moins 96 × 56 px : sur une petite
    // enseigne elles ne se chevauchent plus (agrandir ne déclenche plus tourner).
    const cx = (e[0].x + e[1].x + e[2].x + e[3].x) / 4;
    const cy = (e[0].y + e[1].y + e[2].y + e[3].y) / 4;
    const norme = (v: P2) => {
      const n = Math.hypot(v.x, v.y) || 1;
      return { x: v.x / n, y: v.y / n, n };
    };
    const u = norme({ x: (e[1].x + e[2].x - e[0].x - e[3].x) / 2, y: (e[1].y + e[2].y - e[0].y - e[3].y) / 2 });
    const v = norme({ x: (e[2].x + e[3].x - e[0].x - e[1].x) / 2, y: (e[2].y + e[3].y - e[0].y - e[1].y) / 2 });
    const croix = u.x * v.y - u.y * v.x || 1e-6;
    const kx = Math.max(1, 96 / u.n);
    const ky = Math.max(1, 56 / v.n);
    const cadre = e.map((q) => {
      const d = { x: q.x - cx, y: q.y - cy };
      const a = (d.x * v.y - d.y * v.x) / croix;
      const b = (u.x * d.y - u.y * d.x) / croix;
      return { x: cx + a * kx * u.x + b * ky * v.x, y: cy + a * kx * u.y + b * ky * v.y };
    });

    const poignee = (x: number, y: number, mode: Mode, signe: number, forme: 'carre' | 'rond' | 'barre', curseur: string, titre: string) => {
      let g: SVGElement;
      if (forme === 'rond') g = el('circle', { cx: String(x), cy: String(y), r: '8' });
      else {
        const l = forme === 'barre' ? (mode === 'lacet' ? 9 : 28) : 14;
        const hh = forme === 'barre' ? (mode === 'lacet' ? 28 : 9) : 14;
        g = el('rect', { x: String(x - l / 2), y: String(y - hh / 2), width: String(l), height: String(hh), rx: forme === 'barre' ? '4.5' : '3' });
      }
      g.setAttribute('fill', forme === 'barre' ? '#ffc42e' : '#ffffff');
      g.setAttribute('stroke', '#14161a');
      g.setAttribute('stroke-width', '1.5');
      g.setAttribute('class', 'poignee');
      g.setAttribute('style', `cursor:${curseur}`);
      g.dataset.mode = mode;
      g.dataset.signe = String(signe);
      const info = el('title', {});
      info.textContent = titre;
      g.appendChild(info);
      calqueSvg.appendChild(g);
    };
    for (const q of cadre) poignee(q.x, q.y, 'echelle', 1, 'carre', 'nwse-resize', 'Agrandir ou réduire');
    // mur aligné sur la façade : l'enseigne suit le mur, elle ne se tourne plus
    if (photo && moteur.murAligne) return;
    const milieu = (a: number, b: number) => ({ x: (cadre[a].x + cadre[b].x) / 2, y: (cadre[a].y + cadre[b].y) / 2 });
    const haut = milieu(2, 3);
    const bas = milieu(0, 1);
    const droite = milieu(1, 2);
    const gauche = milieu(3, 0);
    const vers = (de: P2, a: P2, pas: number) => {
      const d = norme({ x: a.x - de.x, y: a.y - de.y });
      return { x: a.x + d.x * pas, y: a.y + d.y * pas };
    };
    const centre = { x: cx, y: cy };
    const rot = vers(centre, haut, photo ? 46 : 30);
    poignee(rot.x, rot.y, 'rotation', 1, 'rond', 'grab', 'Faire pivoter');
    if (photo) {
      const d = vers(centre, droite, 16);
      const g = vers(centre, gauche, 16);
      const h = vers(centre, haut, 16);
      const b = vers(centre, bas, 16);
      poignee(d.x, d.y, 'lacet', 1, 'barre', 'ew-resize', 'Tourner le mur comme une porte');
      poignee(g.x, g.y, 'lacet', -1, 'barre', 'ew-resize', 'Tourner le mur comme une porte');
      poignee(h.x, h.y, 'tangage', 1, 'barre', 'ns-resize', 'Incliner le mur');
      poignee(b.x, b.y, 'tangage', -1, 'barre', 'ns-resize', 'Incliner le mur');
    }
  }

  const position = (ev: { clientX: number; clientY: number }) => {
    const r = toile.getBoundingClientRect();
    return { x: ev.clientX - r.left, y: ev.clientY - r.top };
  };

  function commencer(ev: PointerEvent, mode: Mode, calque: Calque | null, signe: number): void {
    const s = position(ev);
    const p = calque?.placement ?? { x: 0, y: 0, echelle: 1, rotation: 0 };
    const m = (calque && moteur.versMur(s.x, s.y)) || { x: p.x, y: p.y };
    geste = {
      mode,
      calque,
      x0: s.x,
      y0: s.y,
      xPrec: s.x,
      yPrec: s.y,
      depart: { ...p, lacet: moteur.orientation.lacet, tangage: moteur.orientation.tangage },
      decalage: { x: m.x - p.x, y: m.y - p.y },
      centre: moteur.versEcran(p.x, p.y),
      signe,
      bouge: false,
    };
    (ev.target as Element).setPointerCapture?.(ev.pointerId);
    ev.preventDefault();
  }

  toile.addEventListener('pointerdown', (ev) => {
    if (alignement) return;
    if (effacement) {
      const s0 = position(ev);
      peint = true;
      dernier = s0;
      curseur = s0;
      peindre(s0, s0);
      toile.setPointerCapture?.(ev.pointerId);
      ev.preventDefault();
      redessiner();
      return;
    }
    const s = position(ev);
    const photo = moteur.enModePhoto;
    // l'enseigne sous le doigt : chacune est cherchée sur SON mur
    let touche: Calque | null = null;
    const liste = c.calques();
    for (let i = liste.length - 1; i >= 0; i--) {
      if (!liste[i].visible) continue;
      const m = moteur.versMur(s.x, s.y, photo ? moteur.murDe(liste[i]) : undefined);
      if (m && dans(liste[i], m)) {
        touche = liste[i];
        break;
      }
    }
    if (touche && touche.id !== c.selection()) c.selectionner(touche.id);
    if (touche && photo) moteur.activerMur(moteur.murDe(touche));
    if (photo) {
      if (touche) commencer(ev, 'deplacer', touche, 1);
    } else if (touche && c.calques().length > 1) commencer(ev, 'deplacer', touche, 1);
    else commencer(ev, 'orbite', null, 1);
    demander();
  });

  calqueSvg.addEventListener('pointerdown', (ev) => {
    const cible = ev.target as SVGElement;
    if (cible.dataset.coin !== undefined) {
      coinTenu = Number(cible.dataset.coin);
      cible.setPointerCapture?.(ev.pointerId);
      ev.preventDefault();
      return;
    }
    const k = selection();
    if (!k || !cible.dataset.mode) return;
    commencer(ev, cible.dataset.mode as Mode, k, Number(cible.dataset.signe));
  });

  window.addEventListener('pointermove', (ev) => {
    if (alignement && coinTenu >= 0) {
      alignement[coinTenu] = position(ev);
      alignementValide = moteur.orienterDepuisRectangle(ordonner(alignement), pivot());
      moteur.majPlacements();
      moteur.afficherGrille(true);
      demander();
      return;
    }
    if (effacement) {
      const r = toile.getBoundingClientRect();
      const s1 = position(ev);
      const dedans = s1.x >= 0 && s1.y >= 0 && s1.x <= r.width && s1.y <= r.height;
      curseur = dedans || peint ? s1 : null;
      if (peint && dernier) {
        peindre(dernier, s1);
        dernier = s1;
      }
      redessiner();
      return;
    }
    if (!geste) return;
    const s = position(ev);
    if (Math.hypot(s.x - geste.x0, s.y - geste.y0) > 3) geste.bouge = true;
    const d = geste.depart;
    if (geste.mode === 'orbite') {
      // la scène suit la main : glisser vers la droite fait tourner l'enseigne vers la droite
      moteur.tourner(-(s.x - geste.xPrec) * 0.0065, (s.y - geste.yPrec) * 0.005);
      geste.xPrec = s.x;
      geste.yPrec = s.y;
      demander();
      return;
    }
    const p = geste.calque!.placement;
    if (geste.mode === 'deplacer') {
      const m = moteur.versMur(s.x, s.y);
      if (!m) return;
      p.x = m.x - geste.decalage.x;
      p.y = m.y - geste.decalage.y;
    } else if (geste.mode === 'echelle') {
      // homothétique : un seul facteur, les proportions ne bougent jamais
      const avant = Math.hypot(geste.x0 - geste.centre.x, geste.y0 - geste.centre.y) || 1;
      p.echelle = Math.max(0.05, d.echelle * (Math.hypot(s.x - geste.centre.x, s.y - geste.centre.y) / avant));
    } else if (geste.mode === 'rotation') {
      const a0 = Math.atan2(geste.y0 - geste.centre.y, geste.x0 - geste.centre.x);
      const a1 = Math.atan2(s.y - geste.centre.y, s.x - geste.centre.x);
      p.rotation = d.rotation - (a1 - a0);
    } else if (geste.mode === 'lacet') {
      // tirer un côté vers l'intérieur l'éloigne : le mur tourne comme une porte
      moteur.orienter(d.lacet - geste.signe * (s.x - geste.x0) * 0.006, moteur.orientation.tangage, moteur.orientation.roulis, p);
    } else if (geste.mode === 'tangage') {
      moteur.orienter(moteur.orientation.lacet, d.tangage - geste.signe * (s.y - geste.y0) * 0.006, moteur.orientation.roulis, p);
    }
    moteur.majPlacements();
    demander();
  });

  const finir = () => {
    if (effacement) {
      if (peint) {
        peint = false;
        dernier = null;
        c.peinture?.();
      }
      return;
    }
    const actif = !!geste || coinTenu >= 0;
    geste = null;
    coinTenu = -1;
    if (actif) c.finGeste?.();
  };
  window.addEventListener('pointerup', finir);
  window.addEventListener('pointercancel', finir);

  toile.addEventListener(
    'wheel',
    (ev) => {
      if (moteur.enModePhoto) return;
      ev.preventDefault();
      moteur.zoomer(Math.exp(-ev.deltaY * 0.0012));
      demander();
    },
    { passive: false }
  );

  return {
    aligner(actif) {
      const veut = actif ?? !alignement;
      if (!veut) {
        alignement = null;
        moteur.afficherGrille(false);
      } else if (!alignement) {
        const k = selection();
        if (k) moteur.activerMur(moteur.murDe(k));
        // on retrouve les points déjà posés sur ce mur
        const connus = moteur.pointsAlignement();
        const r = toile.getBoundingClientRect();
        alignement = connus ?? [
          { x: r.width * 0.3, y: r.height * 0.3 },
          { x: r.width * 0.7, y: r.height * 0.3 },
          { x: r.width * 0.7, y: r.height * 0.6 },
          { x: r.width * 0.3, y: r.height * 0.6 },
        ];
        alignementValide = true;
        moteur.afficherGrille(true);
      }
      redessiner();
      return !!alignement;
    },
    alignementActif: () => !!alignement,
    poserPoints(points) {
      alignement = points.map((q) => ({ ...q }));
      const ok = moteur.orienterDepuisRectangle(ordonner(alignement), pivot());
      alignementValide = ok;
      moteur.majPlacements();
      redessiner();
      return ok;
    },
    effacement(actif) {
      effacement = moteur.enModePhoto && (actif ?? !effacement);
      peint = false;
      dernier = null;
      curseur = null;
      if (effacement) {
        alignement = null;
        moteur.afficherGrille(false);
        preparerVoile();
      } else if (voile) {
        voile.getContext('2d')?.clearRect(0, 0, voile.width, voile.height);
        voile.style.display = 'none';
        aPeint = false;
      }
      moteur.enseignesCachees = effacement;
      toile.style.cursor = effacement ? 'none' : '';
      redessiner();
      return effacement;
    },
    effacementActif: () => effacement,
    taillePinceau(rayon) {
      if (rayon) rayonPinceau = Math.max(4, Math.min(120, rayon));
      return rayonPinceau;
    },
    masquePeint: () => (effacement && aPeint ? voile : null),
    viderMasque() {
      voile?.getContext('2d')?.clearRect(0, 0, voile.width, voile.height);
      aPeint = false;
      redessiner();
    },
    enCours: () => !!geste || coinTenu >= 0 || peint,
    redessiner,
  };
}
